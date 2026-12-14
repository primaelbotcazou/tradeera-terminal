import { cached, fetchJson } from "../http";

// Rapport COT "Legacy – Futures Only" publié par la CFTC chaque vendredi 15h30 (heure de New York),
// positions arrêtées au mardi. API Socrata publique, sans clé.
const ENDPOINT = "https://publicreporting.cftc.gov/resource/6dca-aqww.json";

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
}

export interface CotSummary {
  market: CotMarket;
  latest: CotPoint;
  weekChange: number; // variation hebdo du net spéculatif
  cotIndex: number; // 0-100 : position du net spéculatif dans sa fourchette sur 3 ans
  cotIndex26: number; // idem sur 26 semaines
  commIndex: number; // COT index des commerciaux (3 ans)
  longPct: number; // % de positions longues chez les spéculateurs
  signal: "Extrême long" | "Extrême short" | "Haussier" | "Baissier" | "Neutre";
  alerts: CotAlert[]; // signaux remarquables de la semaine
  weekZ: number; // variation hebdo en écarts-types (sur 3 ans)
  history: CotPoint[]; // du plus ancien au plus récent
}

export interface CotAlert { kind: "extreme_long" | "extreme_short" | "divergence" | "flow" | "flip"; tone: "up" | "down" | "neutral"; text: string }

const n = (s: string) => Number(s) || 0;
const WEEKS_3Y = 156;

async function fetchAll(): Promise<Map<string, CotPoint[]>> {
  const codes = COT_MARKETS.map((m) => `'${m.code}'`).join(",");
  // 5 ans d'historique pour les graphiques ; les indices COT restent calculés sur 3 ans
  const since = new Date(Date.now() - 5.1 * 365 * 864e5).toISOString().slice(0, 10);
  const params = new URLSearchParams({
    $select: [
      "report_date_as_yyyy_mm_dd", "cftc_contract_market_code", "open_interest_all",
      "noncomm_positions_long_all", "noncomm_positions_short_all",
      "comm_positions_long_all", "comm_positions_short_all",
      "nonrept_positions_long_all", "nonrept_positions_short_all",
    ].join(","),
    $where: `cftc_contract_market_code in(${codes}) AND report_date_as_yyyy_mm_dd >= '${since}'`,
    $order: "report_date_as_yyyy_mm_dd ASC",
    $limit: "20000",
  });
  const rows = await fetchJson<Row[]>(`${ENDPOINT}?${params}`, 3600, 25000);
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
    const arr = map.get(r.cftc_contract_market_code) || [];
    // Certains contrats ont plusieurs lignes par date (rare) : on garde la dernière
    if (arr.at(-1)?.date === p.date) arr[arr.length - 1] = p;
    else arr.push(p);
    map.set(r.cftc_contract_market_code, arr);
  }
  return map;
}

function rangeIndex(values: number[], v: number) {
  const min = Math.min(...values), max = Math.max(...values);
  return max === min ? 50 : ((v - min) / (max - min)) * 100;
}

export function summarize(market: CotMarket, history: CotPoint[]): CotSummary | null {
  if (!history.length) return null;
  const latest = history.at(-1)!;
  const prev = history.at(-2);
  const h3 = history.slice(-WEEKS_3Y);
  const nets = h3.map((h) => h.specNet);
  const cotIndex = rangeIndex(nets, latest.specNet);
  const cotIndex26 = rangeIndex(nets.slice(-26), latest.specNet);
  const commIndex = rangeIndex(h3.map((h) => h.commNet), latest.commNet);
  const longPct = (latest.specLong / Math.max(1, latest.specLong + latest.specShort)) * 100;
  const signal: CotSummary["signal"] =
    cotIndex >= 90 ? "Extrême long" : cotIndex <= 10 ? "Extrême short" : cotIndex >= 60 ? "Haussier" : cotIndex <= 40 ? "Baissier" : "Neutre";
  const weekChange = prev ? latest.specNet - prev.specNet : 0;
  // Variation hebdo rapportée à la volatilité habituelle des variations (écart-type sur 3 ans)
  const diffs = nets.slice(1).map((v, i) => v - nets[i]);
  const mean = diffs.reduce((a, b) => a + b, 0) / Math.max(1, diffs.length);
  const sd = Math.sqrt(diffs.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, diffs.length)) || 1;
  const weekZ = (weekChange - mean) / sd;

  const alerts: CotAlert[] = [];
  if (cotIndex >= 90) alerts.push({ kind: "extreme_long", tone: "up", text: `Spéculateurs à ${Math.round(cotIndex)}/100 de leur fourchette 3 ans : extrême long, risque de retournement` });
  if (cotIndex <= 10) alerts.push({ kind: "extreme_short", tone: "down", text: `Spéculateurs à ${Math.round(cotIndex)}/100 de leur fourchette 3 ans : extrême short, risque de rachat` });
  if ((cotIndex >= 80 && commIndex <= 20) || (cotIndex <= 20 && commIndex >= 80))
    alerts.push({ kind: "divergence", tone: commIndex >= 80 ? "up" : "down", text: `Commerciaux à contre-courant (index ${Math.round(commIndex)}) : signal de retournement ${commIndex >= 80 ? "haussier" : "baissier"} des couvertures` });
  if (Math.abs(weekZ) >= 2)
    alerts.push({ kind: "flow", tone: weekChange > 0 ? "up" : "down", text: `Mouvement inhabituel : ${weekChange > 0 ? "achats nets" : "ventes nettes"} de ${Math.abs(weekChange).toLocaleString("fr-FR")} contrats (${weekZ > 0 ? "+" : ""}${weekZ.toFixed(1)} écarts-types)` });
  if (prev && Math.sign(prev.specNet) !== Math.sign(latest.specNet) && latest.specNet !== 0)
    alerts.push({ kind: "flip", tone: latest.specNet > 0 ? "up" : "down", text: `Bascule : les spéculateurs passent net ${latest.specNet > 0 ? "acheteurs" : "vendeurs"}` });

  return { market, latest, weekChange, cotIndex, cotIndex26, commIndex, longPct, signal, alerts, weekZ, history };
}

export async function getCot(): Promise<CotSummary[]> {
  return cached("cot:all", 3600, async () => {
    const map = await fetchAll();
    return COT_MARKETS.map((m) => summarize(m, map.get(m.code) || [])).filter(Boolean) as CotSummary[];
  });
}
