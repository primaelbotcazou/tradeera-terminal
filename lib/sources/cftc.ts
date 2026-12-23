import { cotTtl, since, weekly, YEARS_3 } from "@/lib/cotDates";
import { fmtNum } from "../format";
import { cached, fetchJson } from "../http";

// Rapport COT "Legacy – Futures Only" de la CFTC, deux fois par semaine depuis le 16 décembre 2026
// (rythme et calendrier dans lib/cotDates.ts). API Socrata publique, sans clé.
// En plus du Legacy, les rapports détaillés publiés le même jour :
//  - TFF (Traders in Financial Futures) pour devises, indices, taux, crypto : gérants d'actifs, fonds à levier, banques ;
//  - Disaggregated pour les matières premières : gestion alternative (managed money), producteurs, swap dealers.
const BASE = "https://publicreporting.cftc.gov/resource/";
const ENDPOINT = `${BASE}6dca-aqww.json`;
const TFF = `${BASE}gpe5-46if.json`;
const DIS = `${BASE}72hh-3qpy.json`;

export type ReportKind = "TFF" | "DIS";
/** Catégories du rapport détaillé, dans l'ordre de `CotPoint.cats`. La première est celle des fonds spéculatifs. */
export const DETAIL_CATS: Record<ReportKind, { label: string; short: string; fields: [string, string] }[]> = {
  TFF: [
    { label: "Fonds à levier (hedge funds, CTA)", short: "Fonds à levier", fields: ["lev_money_positions_long", "lev_money_positions_short"] },
    { label: "Gérants d'actifs (institutionnels)", short: "Gérants d'actifs", fields: ["asset_mgr_positions_long", "asset_mgr_positions_short"] },
    { label: "Banques (dealers)", short: "Banques", fields: ["dealer_positions_long_all", "dealer_positions_short_all"] },
    { label: "Autres déclarants", short: "Autres", fields: ["other_rept_positions_long", "other_rept_positions_short"] },
  ],
  DIS: [
    { label: "Gestion alternative (managed money)", short: "Fonds", fields: ["m_money_positions_long_all", "m_money_positions_short_all"] },
    { label: "Producteurs et utilisateurs", short: "Producteurs", fields: ["prod_merc_positions_long", "prod_merc_positions_short"] },
    { label: "Swap dealers (banques)", short: "Banques", fields: ["swap_positions_long_all", "swap__positions_short_all"] },
    { label: "Autres déclarants", short: "Autres", fields: ["other_rept_positions_long", "other_rept_positions_short"] },
  ],
};
export const reportOf = (m: CotMarket): ReportKind => (["Métaux", "Énergie", "Agricoles"].includes(m.group) ? "DIS" : "TFF");

export interface CotMarket { code: string; id: string; name: string; group: "Devises" | "Métaux" | "Énergie" | "Indices" | "Taux" | "Crypto" | "Agricoles" }

export const COT_MARKETS: CotMarket[] = [
  { code: "099741", id: "EUR", name: "Euro FX", group: "Devises" },
  { code: "096742", id: "GBP", name: "Livre sterling", group: "Devises" },
  { code: "097741", id: "JPY", name: "Yen japonais", group: "Devises" },
  { code: "092741", id: "CHF", name: "Franc suisse", group: "Devises" },
  { code: "090741", id: "CAD", name: "Dollar canadien", group: "Devises" },
  { code: "232741", id: "AUD", name: "Dollar australien", group: "Devises" },
  { code: "112741", id: "NZD", name: "Dollar néo-zélandais", group: "Devises" },
  { code: "095741", id: "MXN", name: "Peso mexicain", group: "Devises" },
  { code: "098662", id: "DXY", name: "Dollar Index", group: "Devises" },
  { code: "088691", id: "GOLD", name: "Or", group: "Métaux" },
  { code: "084691", id: "SILVER", name: "Argent", group: "Métaux" },
  { code: "085692", id: "COPPER", name: "Cuivre", group: "Métaux" },
  { code: "076651", id: "PLAT", name: "Platine", group: "Métaux" },
  { code: "067651", id: "WTI", name: "Pétrole WTI", group: "Énergie" },
  { code: "023651", id: "NATGAS", name: "Gaz naturel", group: "Énergie" },
  { code: "13874A", id: "ES", name: "S&P 500 E-mini", group: "Indices" },
  { code: "209742", id: "NQ", name: "Nasdaq 100 E-mini", group: "Indices" },
  { code: "124603", id: "YM", name: "Dow Jones E-mini", group: "Indices" },
  { code: "239742", id: "RTY", name: "Russell 2000 E-mini", group: "Indices" },
  { code: "1170E1", id: "VIX", name: "VIX Futures", group: "Indices" },
  { code: "043602", id: "ZN", name: "US 10 ans (T-Note)", group: "Taux" },
  { code: "020601", id: "ZB", name: "US 30 ans (T-Bond)", group: "Taux" },
  { code: "133741", id: "BTC", name: "Bitcoin (CME)", group: "Crypto" },
  { code: "002602", id: "CORN", name: "Maïs", group: "Agricoles" },
  { code: "001602", id: "WHEAT", name: "Blé", group: "Agricoles" },
  { code: "005602", id: "SOY", name: "Soja", group: "Agricoles" },
];

interface Row {
  report_date_as_yyyy_mm_dd: string;
  cftc_contract_market_code: string;
  open_interest_all: string;
  noncomm_positions_long_all: string;
  noncomm_positions_short_all: string;
  comm_positions_long_all: string;
  comm_positions_short_all: string;
  nonrept_positions_long_all: string;
  nonrept_positions_short_all: string;
}

export interface CotPoint {
  date: string;
  oi: number;
  specLong: number; specShort: number; specNet: number;
  commLong: number; commShort: number; commNet: number;
  smallLong: number; smallShort: number; smallNet: number;
  /** Rapport détaillé (TFF ou Disaggregated) : [long, short] par catégorie, dans l'ordre de DETAIL_CATS */
  cats?: [number, number][];
}

export interface CotDetailCat { label: string; name: string; long: number; shortPos: number; net: number; change: number; index: number }

export interface CotSummary {
  market: CotMarket;
  latest: CotPoint;
  prevDate: string | null; // rapport de comparaison, une semaine plus tôt
  weekChange: number; // variation du net spéculatif depuis ce rapport
  cotIndex: number; // 0-100 : position du net spéculatif dans sa fourchette sur 3 ans
  cotIndex26: number; // idem sur 26 semaines
  commIndex: number; // COT index des commerciaux (3 ans)
  longPct: number; // % de positions longues chez les spéculateurs
  /** Place des spéculateurs dans leur fourchette de trois ans : un constat, pas un sens de marché */
  signal: "Extrême haut" | "Haut" | "Milieu" | "Bas" | "Extrême bas";
  alerts: CotAlert[]; // signaux remarquables de la semaine
  weekZ: number; // variation hebdo en écarts-types (sur 3 ans)
  report: ReportKind | null; // rapport détaillé disponible
  detail: CotDetailCat[] | null; // dernière semaine du rapport détaillé
  fundIndex: number | null; // COT Index 3 ans des fonds (fonds à levier ou managed money)
  fundNet: number | null;
  fundChange: number | null;
  streak: number; // semaines consécutives d'achats (>0) ou de ventes (<0) des fonds (ou des spéculateurs à défaut)
  oiChange: number; // variation hebdo de l'open interest
  history: CotPoint[]; // du plus ancien au plus récent
}

export interface CotAlert { kind: "extreme_long" | "extreme_short" | "divergence" | "flow" | "flip" | "funds" | "streak"; tone: "up" | "down" | "neutral"; text: string }

const n = (s: string) => Number(s) || 0;

async function fetchAll(): Promise<Map<string, CotPoint[]>> {
  const codes = COT_MARKETS.map((m) => `'${m.code}'`).join(",");
  // 5 ans d'historique pour les graphiques ; les indices COT restent calculés sur 3 ans
  const from = new Date(Date.now() - 5.1 * 365 * 864e5).toISOString().slice(0, 10);
  const params = new URLSearchParams({
    $select: [
      "report_date_as_yyyy_mm_dd", "cftc_contract_market_code", "open_interest_all",
      "noncomm_positions_long_all", "noncomm_positions_short_all",
      "comm_positions_long_all", "comm_positions_short_all",
      "nonrept_positions_long_all", "nonrept_positions_short_all",
    ].join(","),
    $where: `cftc_contract_market_code in(${codes}) AND report_date_as_yyyy_mm_dd >= '${from}'`,
    $order: "report_date_as_yyyy_mm_dd ASC",
    $limit: "20000",
  });
  const [rows, ...detailed] = await Promise.all([
    fetchJson<Row[]>(`${ENDPOINT}?${params}`, cotTtl(), 25000),
    // Les rapports détaillés sont un plus : s'ils échouent, le Legacy reste servi
    fetchDetailed("TFF", from).catch(() => null),
    fetchDetailed("DIS", from).catch(() => null),
  ]);
  const map = new Map<string, CotPoint[]>();
  for (const r of rows) {
    const p: CotPoint = {
      date: r.report_date_as_yyyy_mm_dd.slice(0, 10),
      oi: n(r.open_interest_all),
      specLong: n(r.noncomm_positions_long_all), specShort: n(r.noncomm_positions_short_all), specNet: 0,
      commLong: n(r.comm_positions_long_all), commShort: n(r.comm_positions_short_all), commNet: 0,
      smallLong: n(r.nonrept_positions_long_all), smallShort: n(r.nonrept_positions_short_all), smallNet: 0,
    };
    p.specNet = p.specLong - p.specShort;
    p.commNet = p.commLong - p.commShort;
    p.smallNet = p.smallLong - p.smallShort;
    for (const d of detailed) {
      const c = d?.get(r.cftc_contract_market_code)?.get(p.date);
      if (c) p.cats = c;
    }
    const arr = map.get(r.cftc_contract_market_code) || [];
    // Certains contrats ont plusieurs lignes par date (rare) : on garde la dernière
    if (arr.at(-1)?.date === p.date) arr[arr.length - 1] = p;
    else arr.push(p);
    map.set(r.cftc_contract_market_code, arr);
  }
  return map;
}

async function fetchDetailed(kind: ReportKind, from: string): Promise<Map<string, Map<string, [number, number][]>>> {
  const cats = DETAIL_CATS[kind];
  const codes = COT_MARKETS.filter((m) => reportOf(m) === kind).map((m) => `'${m.code}'`).join(",");
  const params = new URLSearchParams({
    $select: ["report_date_as_yyyy_mm_dd", "cftc_contract_market_code", ...cats.flatMap((c) => c.fields)].join(","),
    $where: `cftc_contract_market_code in(${codes}) AND report_date_as_yyyy_mm_dd >= '${from}'`,
    $order: "report_date_as_yyyy_mm_dd ASC",
    $limit: "20000",
  });
  const rows = await fetchJson<Record<string, string>[]>(`${kind === "TFF" ? TFF : DIS}?${params}`, cotTtl(), 25000);
  const out = new Map<string, Map<string, [number, number][]>>();
  for (const r of rows) {
    const byDate = out.get(r.cftc_contract_market_code) || new Map();
    byDate.set(r.report_date_as_yyyy_mm_dd.slice(0, 10), cats.map((c) => [n(r[c.fields[0]]), n(r[c.fields[1]])] as [number, number]));
    out.set(r.cftc_contract_market_code, byDate);
  }
  return out;
}

export function rangeIndex(values: number[], v: number) {
  const min = Math.min(...values), max = Math.max(...values);
  return max === min ? 50 : ((v - min) / (max - min)) * 100;
}

export function summarize(market: CotMarket, history: CotPoint[]): CotSummary | null {
  if (!history.length) return null;
  const latest = history.at(-1)!;
  // Une semaine d'écart, même quand deux rapports sortent dans la semaine
  const steps = weekly(history);
  const prev = steps.at(-2);
  const h3 = since(history, YEARS_3);
  const nets = h3.map((h) => h.specNet);
  const cotIndex = rangeIndex(nets, latest.specNet);
  const cotIndex26 = rangeIndex(since(history, 182).map((h) => h.specNet), latest.specNet);
  const commIndex = rangeIndex(h3.map((h) => h.commNet), latest.commNet);
  const longPct = (latest.specLong / Math.max(1, latest.specLong + latest.specShort)) * 100;
  const signal: CotSummary["signal"] =
    cotIndex >= 90 ? "Extrême haut" : cotIndex <= 10 ? "Extrême bas" : cotIndex >= 60 ? "Haut" : cotIndex <= 40 ? "Bas" : "Milieu";
  const weekChange = prev ? latest.specNet - prev.specNet : 0;
  // Variation hebdo rapportée à la volatilité habituelle des variations (écart-type sur 3 ans)
  const weekNets = since(steps, YEARS_3).map((h) => h.specNet);
  const diffs = weekNets.slice(1).map((v, i) => v - weekNets[i]);
  const mean = diffs.reduce((a, b) => a + b, 0) / Math.max(1, diffs.length);
  const sd = Math.sqrt(diffs.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, diffs.length)) || 1;
  const weekZ = (weekChange - mean) / sd;

  const alerts: CotAlert[] = [];
  if (cotIndex >= 90) alerts.push({ kind: "extreme_long", tone: "up", text: `Spéculateurs à ${Math.round(cotIndex)}/100 de leur fourchette 3 ans : extrême long, risque de retournement` });
  if (cotIndex <= 10) alerts.push({ kind: "extreme_short", tone: "down", text: `Spéculateurs à ${Math.round(cotIndex)}/100 de leur fourchette 3 ans : extrême short, risque de rachat` });
  if ((cotIndex >= 80 && commIndex <= 20) || (cotIndex <= 20 && commIndex >= 80))
    alerts.push({ kind: "divergence", tone: commIndex >= 80 ? "up" : "down", text: `Commerciaux à contre-courant (index ${Math.round(commIndex)}) : signal de retournement ${commIndex >= 80 ? "haussier" : "baissier"} des couvertures` });
  if (Math.abs(weekZ) >= 2)
    alerts.push({ kind: "flow", tone: weekChange > 0 ? "up" : "down", text: `Mouvement inhabituel : ${weekChange > 0 ? "achats nets" : "ventes nettes"} de ${Math.round(Math.abs(weekChange)).toLocaleString("fr-FR")} contrats (${weekZ > 0 ? "+" : ""}${fmtNum(weekZ, 1)} écarts-types)` });
  if (prev && Math.sign(prev.specNet) !== Math.sign(latest.specNet) && latest.specNet !== 0)
    alerts.push({ kind: "flip", tone: latest.specNet > 0 ? "up" : "down", text: `Bascule : les spéculateurs passent net ${latest.specNet > 0 ? "acheteurs" : "vendeurs"}` });

  // Rapport détaillé : index 3 ans par catégorie, la première étant celle des fonds spéculatifs
  const report = reportOf(market);
  const withCats = h3.filter((h) => h.cats);
  let detail: CotDetailCat[] | null = null;
  if (latest.cats && withCats.length >= 26) {
    const prevCats = weekly(withCats).at(-2)?.cats;
    detail = DETAIL_CATS[report].map((c, i) => {
      const [l, s] = latest.cats![i];
      const nets = withCats.map((h) => h.cats![i][0] - h.cats![i][1]);
      return {
        label: c.label, name: c.short, long: l, shortPos: s, net: l - s,
        change: prevCats ? l - s - (prevCats[i][0] - prevCats[i][1]) : 0,
        index: rangeIndex(nets, l - s),
      };
    });
    const f = detail[0];
    if (f.index >= 95 || f.index <= 5)
      alerts.push({ kind: "funds", tone: f.index >= 95 ? "up" : "down", text: `${f.name} au ${f.index >= 95 ? "plus long" : "plus court"} de leurs 3 ans (index ${Math.round(f.index)}, net ${f.net > 0 ? "+" : ""}${fmtNum(f.net, 0)} contrats)` });
  }

  // Série de semaines dans le même sens : fonds du rapport détaillé si disponible, sinon spéculateurs Legacy
  const main = steps.map((h) => (detail && h.cats ? h.cats[0][0] - h.cats[0][1] : h.specNet));
  let streak = 0;
  for (let i = main.length - 1; i > 0; i--) {
    const d = Math.sign(main[i] - main[i - 1]);
    if (!d || (streak && Math.sign(streak) !== d)) break;
    streak += d;
  }
  if (Math.abs(streak) >= 4)
    alerts.push({ kind: "streak", tone: streak > 0 ? "up" : "down", text: `${Math.abs(streak)}e semaine consécutive ${streak > 0 ? "d'achats" : "de ventes"} des ${detail ? detail[0].name.toLowerCase() : "spéculateurs"}` });
  const oiChange = prev ? latest.oi - prev.oi : 0;

  return {
    streak, oiChange,
    market, latest, prevDate: prev?.date ?? null, weekChange, cotIndex, cotIndex26, commIndex, longPct, signal, alerts, weekZ,
    report: detail ? report : null, detail,
    fundIndex: detail?.[0].index ?? null, fundNet: detail?.[0].net ?? null, fundChange: detail?.[0].change ?? null,
    history,
  };
}

export async function getCot(): Promise<CotSummary[]> {
  return cached("cot:all", cotTtl(), async () => {
    const map = await fetchAll();
    return COT_MARKETS.map((m) => summarize(m, map.get(m.code) || [])).filter(Boolean) as CotSummary[];
  });
}
