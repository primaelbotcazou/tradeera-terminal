import { releaseTtl } from "../releaseDates";
import { cached, fetchJson, fetchText } from "../http";

// Macro Pulse par pays : 8 économies du G10 (devises majeures).
// Sources officielles, gratuites et sans clé :
//  - OCDE, indicateurs économiques clés (inflation, chômage, taux courts, taux 10 ans) : une seule requête
//  - OCDE, comptes nationaux trimestriels (croissance du PIB) : une seule requête
//  - Eurostat (inflation zone euro et Suisse, chômage et PIB zone euro), plus à jour que l'OCDE pour ces zones
//  - BRI : taux directeur des huit banques centrales (jour par jour) et inflation mensuelle
//  - Fed de New York : borne haute de la Fed. BCE (taux de dépôt) via DBnomics en secours
// Pour chaque indicateur, la série la plus récente parmi les sources disponibles est retenue.

export type Theme = "inflation" | "employment" | "growth" | "policy";

export interface Point { period: string; value: number }
export interface Indicator { value: number; period: string; source: string; history: Point[]; change: number | null; changeLabel: string; stale: boolean }

export interface CountryMacro {
  id: string;
  name: string;
  ccy: string;
  bank: string;
  inflation: Indicator | null;
  unemployment: Indicator | null;
  growth: Indicator | null;
  rate: Indicator | null;
  yield10: Indicator | null;
  scores: Record<Theme, number | null> & { total: number };
  label: string;
}

export interface PairBias { pair: string; base: string; quote: string; diff: number; bias: "Haussier" | "Baissier" | "Neutre" }
export interface WorldMacro { countries: CountryMacro[]; pairs: PairBias[]; errors: string[]; updated: string }

interface Country { id: string; oecd: string; name: string; ccy: string; bank: string }
export const COUNTRIES: Country[] = [
  { id: "US", oecd: "USA", name: "États-Unis", ccy: "USD", bank: "Fed" },
  { id: "EA", oecd: "EA20", name: "Zone euro", ccy: "EUR", bank: "BCE" },
  { id: "GB", oecd: "GBR", name: "Royaume-Uni", ccy: "GBP", bank: "BoE" },
  { id: "JP", oecd: "JPN", name: "Japon", ccy: "JPY", bank: "BoJ" },
  { id: "CA", oecd: "CAN", name: "Canada", ccy: "CAD", bank: "BoC" },
  { id: "AU", oecd: "AUS", name: "Australie", ccy: "AUD", bank: "RBA" },
  { id: "CH", oecd: "CHE", name: "Suisse", ccy: "CHF", bank: "BNS" },
  { id: "NZ", oecd: "NZL", name: "Nouvelle-Zélande", ccy: "NZD", bank: "RBNZ" },
];

type Series = { points: Point[]; freq: "M" | "Q" | "D"; source: string };
type Bag = Record<string, Partial<Record<"cpi" | "unemp" | "gdp" | "rate" | "policy" | "y10", Series[]>>>;

const TTL = 3600 * 6;
const start = (yearsBack: number) => `${new Date().getUTCFullYear() - yearsBack}-01`;

// --- Parseurs ------------------------------------------------------------------

function parseCsv(text: string): Record<string, string>[] {
  const lines = text.trim().split(/\r?\n/);
  const head = lines[0].split(",");
  return lines.slice(1).map((l) => {
    const cells = l.split(",");
    return Object.fromEntries(head.map((h, i) => [h, cells[i] ?? ""]));
  });
}

/** Eurostat JSON-stat : renvoie { geo -> points } pour une requête à une seule série par pays. */
function parseJsonStat(d: { id: string[]; size: number[]; value: Record<string, number>; dimension: Record<string, { category: { index: Record<string, number> } }> }) {
  const times = Object.keys(d.dimension.time.category.index);
  const geos = Object.keys(d.dimension.geo.category.index);
  const nt = times.length;
  const out: Record<string, Point[]> = {};
  for (const [k, v] of Object.entries(d.value)) {
    const i = Number(k);
    const geo = geos[Math.floor(i / nt) % geos.length];
    (out[geo] ??= []).push({ period: times[i % nt], value: v });
  }
  for (const g of Object.keys(out)) out[g].sort((a, b) => a.period.localeCompare(b.period));
  return out;
}

// L'API OCDE renvoie du CSV via l'en-tête Accept. Elle répond 500 à l'en-tête Accept-Language « * »
// envoyé par défaut par fetch côté serveur : on fixe donc la langue.
const OECD_HEADERS = { Accept: "application/vnd.sdmx.data+csv; charset=utf-8", "Accept-Language": "en", "User-Agent": "olin-terminal/1.0" };
const areas = COUNTRIES.map((c) => c.oecd).join("+");
const oecdCsv = async (url: string) => parseCsv(await fetchText(url, TTL, 30000, OECD_HEADERS));

// --- Sources -------------------------------------------------------------------

async function oecdKei(bag: Bag) {
  const rows = await oecdCsv(`https://sdmx.oecd.org/public/rest/data/OECD.SDD.STES,DSD_KEI@DF_KEI,4.0/${areas}.M+Q.CP+UNEMP+IRSTCI+IRLT.....?startPeriod=${start(4)}`);
  const groups = new Map<string, Series>();
  for (const r of rows) {
    const c = COUNTRIES.find((x) => x.oecd === r.REF_AREA);
    if (!c || r.OBS_VALUE === "") continue;
    let key: keyof Bag[string] | null = null;
    if (r.MEASURE === "CP" && r.UNIT_MEASURE === "GR" && r.TRANSFORMATION === "GY") key = "cpi";
    else if (r.MEASURE === "UNEMP" && r.ADJUSTMENT === "Y") key = "unemp";
    else if (r.MEASURE === "IRSTCI") key = "rate";
    else if (r.MEASURE === "IRLT") key = "y10";
    if (!key) continue;
    const gk = `${c.id}|${key}|${r.FREQ}`;
    if (!groups.has(gk)) {
      const s: Series = { points: [], freq: r.FREQ as "M" | "Q", source: "OCDE" };
      groups.set(gk, s);
      ((bag[c.id] ??= {})[key] ??= []).push(s);
    }
    groups.get(gk)!.points.push({ period: r.TIME_PERIOD, value: Number(r.OBS_VALUE) });
  }
  for (const s of groups.values()) s.points.sort((a, b) => a.period.localeCompare(b.period));
}

async function oecdGdp(bag: Bag) {
  const rows = await oecdCsv(`https://sdmx.oecd.org/public/rest/data/OECD.SDD.NAD,DSD_NAMAIN1@DF_QNA_EXPENDITURE_GROWTH_OECD,/Q..${areas}.S1..B1GQ......G1.?startPeriod=${new Date().getUTCFullYear() - 4}-Q1`);
  const by: Record<string, Point[]> = {};
  for (const r of rows) {
    const c = COUNTRIES.find((x) => x.oecd === r.REF_AREA);
    if (!c || r.OBS_VALUE === "" || r.ADJUSTMENT !== "Y") continue;
    (by[c.id] ??= []).push({ period: r.TIME_PERIOD, value: Number(r.OBS_VALUE) });
  }
  for (const [id, pts] of Object.entries(by)) {
    pts.sort((a, b) => a.period.localeCompare(b.period));
    ((bag[id] ??= {}).gdp ??= []).push({ points: pts, freq: "Q", source: "OCDE" });
  }
}

const EUROSTAT = "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data";

async function eurostat(bag: Bag) {
  type JS = Parameters<typeof parseJsonStat>[0];
  const [hicp, une, gdp] = await Promise.allSettled([
    fetchJson<JS>(`${EUROSTAT}/prc_hicp_minr?geo=EA&geo=CH&unit=RCH_A&coicop18=TOTAL&sinceTimePeriod=${start(4)}`, TTL, 20000),
    fetchJson<JS>(`${EUROSTAT}/une_rt_m?geo=EA21&geo=EA20&s_adj=SA&age=TOTAL&sex=T&unit=PC_ACT&sinceTimePeriod=${start(4)}`, TTL, 20000),
    fetchJson<JS>(`${EUROSTAT}/namq_10_gdp?geo=EA21&geo=EA20&unit=CLV_PCH_PRE&s_adj=SCA&na_item=B1GQ&sinceTimePeriod=${new Date().getUTCFullYear() - 4}-Q1`, TTL, 20000),
  ]);
  const add = (id: string, key: keyof Bag[string], points: Point[] | undefined, freq: Series["freq"]) => {
    if (points?.length) ((bag[id] ??= {})[key] ??= []).push({ points, freq, source: "Eurostat" });
  };
  if (hicp.status === "fulfilled") {
    const g = parseJsonStat(hicp.value);
    add("EA", "cpi", g.EA, "M");
    add("CH", "cpi", g.CH, "M");
  }
  // Zone euro : on prend la composition la plus récente qui a des données (EA21 depuis 2026)
  const freshest = (g: Record<string, Point[]>) => Object.values(g).sort((a, b) => (b.at(-1)?.period ?? "").localeCompare(a.at(-1)?.period ?? ""))[0];
  if (une.status === "fulfilled") add("EA", "unemp", freshest(parseJsonStat(une.value)), "M");
  if (gdp.status === "fulfilled") add("EA", "gdp", freshest(parseJsonStat(gdp.value)), "Q");
  const failed = [hicp, une, gdp].find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
  if (failed) throw failed.reason;
}

const BIS_AREA: Record<string, string> = { US: "US", XM: "EA", GB: "GB", JP: "JP", CA: "CA", AU: "AU", CH: "CH", NZ: "NZ" };

/** Séries de la BRI (`detail=dataonly` retire les notes, qui contiennent des virgules et des retours à la ligne). */
async function bisSeries(flow: string, key: string, from: string): Promise<Record<string, Point[]>> {
  const rows = parseCsv(await fetchText(`https://stats.bis.org/api/v1/data/${flow}/${key}?startPeriod=${from}&detail=dataonly&format=csv`, TTL, 20000));
  const out: Record<string, Point[]> = {};
  for (const r of rows) {
    const id = BIS_AREA[r.REF_AREA], value = Number(r.OBS_VALUE);
    if (id && /^\d{4}-\d{2}/.test(r.TIME_PERIOD ?? "") && r.OBS_VALUE !== "" && isFinite(value)) (out[id] ??= []).push({ period: r.TIME_PERIOD, value });
  }
  for (const pts of Object.values(out)) pts.sort((a, b) => a.period.localeCompare(b.period));
  if (!Object.keys(out).length) throw new Error("BRI : réponse vide");
  return out;
}

async function bis(bag: Bag) {
  const areas = Object.keys(BIS_AREA).join("+");
  const recent = new Date(Date.now() - 75 * 864e5).toISOString().slice(0, 10);
  const [monthly, daily, cpi, fed] = await Promise.allSettled([
    bisSeries("WS_CBPOL", `M.${areas}`, start(4)), bisSeries("WS_CBPOL", `D.${areas}`, recent), bisSeries("WS_LONG_CPI", `M.${areas}.771`, start(4)), fedUpper(),
  ]);
  if (cpi.status === "fulfilled") for (const [id, points] of Object.entries(cpi.value)) ((bag[id] ??= {}).cpi ??= []).push({ points, freq: "M", source: "BRI" });
  if (monthly.status === "fulfilled") for (const c of COUNTRIES) {
    // Mois clos, puis le dernier relevé journalier : une décision de ce mois-ci se voit tout de suite
    const m = new Map((monthly.value[c.id] ?? []).map((p) => [p.period, p.value]));
    if (daily.status === "fulfilled") for (const p of daily.value[c.id] ?? []) m.set(p.period.slice(0, 7), p.value);
    // La BRI donne le milieu de la fourchette de la Fed ; on affiche la borne haute, comme tout le monde
    if (c.id === "US") { for (const [k, v] of m) m.set(k, v + 0.125); if (fed.status === "fulfilled") m.set(fed.value.period, fed.value.value); }
    if (m.size) (bag[c.id] ??= {}).policy = [{ points: [...m].sort(([a], [b]) => a.localeCompare(b)).map(([period, value]) => ({ period, value })), freq: "M", source: "BRI" }];
  }
  const failed = [monthly, cpi].find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
  if (failed) throw failed.reason;
}

async function fedUpper(): Promise<Point> {
  const d = await fetchJson<{ refRates: { effectiveDate: string; targetRateTo: number }[] }>("https://markets.newyorkfed.org/api/rates/unsecured/effr/last/1.json", 3600, 10000);
  return { period: d.refRates[0].effectiveDate.slice(0, 7), value: d.refRates[0].targetRateTo };
}

async function dbnomics(bag: Bag) {
  type D = { series: { docs: { period: string[]; value: (number | string)[] }[] } };
  const one = async (code: string) => {
    const d = await fetchJson<D>(`https://api.db.nomics.world/v22/series/${code}?observations=1&format=json`, TTL, 20000);
    const doc = d.series.docs[0];
    return doc.period.map((p, i) => ({ period: p, value: Number(doc.value[i]) })).filter((p) => isFinite(p.value));
  };
  const [ecb, jp] = await Promise.allSettled([one("ECB/FM/D.U2.EUR.4F.KR.DFR.LEV"), one("BIS/WS_LONG_CPI/M.JP.771")]);
  if (ecb.status === "fulfilled") {
    // Taux journalier -> mensuel (dernière valeur du mois), sur 4 ans
    const m = new Map<string, number>();
    for (const p of ecb.value) if (p.period >= start(4)) m.set(p.period.slice(0, 7), p.value);
    ((bag.EA ??= {}).rate ??= []).push({ points: [...m].map(([period, value]) => ({ period, value })), freq: "M", source: "BCE" });
  }
  if (jp.status === "fulfilled") {
    ((bag.JP ??= {}).cpi ??= []).push({ points: jp.value.filter((p) => p.period >= start(4)), freq: "M", source: "BRI" });
  }
}

// --- Indicateurs et scores -----------------------------------------------------

/** Clé de tri commune aux périodes mensuelles (2026-10) et trimestrielles (2026-Q3) : fin de période. */
const periodEnd = (p: string) => {
  const q = p.match(/^(\d{4})-Q(\d)$/);
  return q ? `${q[1]}-${String(Number(q[2]) * 3).padStart(2, "0")}` : p.slice(0, 7);
};

const monthsSince = (ym: string) => {
  const now = new Date();
  const [y, m] = ym.split("-").map(Number);
  return (now.getUTCFullYear() - y) * 12 + (now.getUTCMonth() + 1 - m);
};

function pick(list: Series[] | undefined, monthsBack: number): Indicator | null {
  // Série la plus récente ; à fraîcheur égale, la mensuelle (plus fine) l'emporte
  const s = (list || []).filter((x) => x.points.length)
    .sort((a, b) => periodEnd(b.points.at(-1)!.period).localeCompare(periodEnd(a.points.at(-1)!.period)) || (a.freq === "M" ? -1 : 1))[0];
  if (!s) return null;
  const pts = s.points;
  const last = pts.at(-1)!;
  const back = s.freq === "Q" ? Math.max(1, Math.round(monthsBack / 3)) : monthsBack;
  const ref = pts[pts.length - 1 - back];
  return {
    value: last.value,
    period: last.period,
    source: s.source,
    history: pts.slice(-(s.freq === "Q" ? 12 : 36)),
    change: ref ? last.value - ref.value : null,
    changeLabel: s.freq === "Q" ? `${back} trim.` : `${back} mois`,
    // Donnée de plus de 9 mois : affichée mais exclue du score
    stale: monthsSince(periodEnd(last.period)) > 9,
  };
}

const clamp = (x: number) => Math.max(-100, Math.min(100, x));
// Échelle douce : un écart « typique » donne environ ±45, seuls les cas extrêmes approchent ±100
const squash = (x: number) => clamp(Math.tanh(x / 2) * 100);

function score(c: Pick<CountryMacro, "inflation" | "unemployment" | "growth" | "rate">) {
  const fresh = (i: Indicator | null) => (i && !i.stale ? i : null);
  const inf = fresh(c.inflation), un = fresh(c.unemployment), gdp = fresh(c.growth), rate = fresh(c.rate);
  // Positif = données qui poussent la banque centrale à rester restrictive = soutien de la devise
  const inflation = inf ? squash((inf.value - 2) / 1.5 + (inf.change ?? 0) / 0.6) : null;
  const avgUn = un ? un.history.reduce((s, p) => s + p.value, 0) / un.history.length : 0;
  const employment = un ? squash(-(un.change ?? 0) / 0.3 - (un.value - avgUn) / 0.8) : null;
  const growth = gdp ? squash((gdp.value - 0.4) / 0.4 + (gdp.change ?? 0) / 0.6) : null;
  const policy = rate ? squash((rate.change ?? 0) / 0.5 * 0.7 + (inf ? (rate.value - inf.value) / 2 : 0) * 0.5) : null;
  const parts: [number | null, number][] = [[inflation, 0.3], [employment, 0.25], [growth, 0.2], [policy, 0.25]];
  const w = parts.reduce((s, [v, k]) => s + (v == null ? 0 : k), 0);
  const total = w ? clamp(parts.reduce((s, [v, k]) => s + (v ?? 0) * k, 0) / w) : 0;
  return { inflation, employment, growth, policy, total };
}

function labelFor(total: number, ccy: string) {
  if (total >= 35) return `Macro solide : biais haussier ${ccy}`;
  if (total >= 12) return `Macro plutôt ferme : léger soutien ${ccy}`;
  if (total <= -35) return `Macro en ralentissement : biais baissier ${ccy}`;
  if (total <= -12) return `Macro plutôt molle : légère pression ${ccy}`;
  return `Macro mitigée : biais neutre ${ccy}`;
}

// Ordre de cotation usuel des devises (la plus « forte » en base)
const RANK = ["EUR", "GBP", "AUD", "NZD", "USD", "CAD", "CHF", "JPY"];

function pairs(countries: CountryMacro[]): PairBias[] {
  const out: PairBias[] = [];
  for (const a of countries) for (const b of countries) {
    if (RANK.indexOf(a.ccy) >= RANK.indexOf(b.ccy)) continue;
    const diff = a.scores.total - b.scores.total;
    out.push({ pair: a.ccy + b.ccy, base: a.ccy, quote: b.ccy, diff, bias: diff >= 25 ? "Haussier" : diff <= -25 ? "Baissier" : "Neutre" });
  }
  return out.sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff));
}

export async function getWorldMacro(): Promise<WorldMacro> {
  return cached("macro:world", releaseTtl(3600, 600), async () => {
    const bag: Bag = {};
    const jobs: [string, (b: Bag) => Promise<void>][] = [["OCDE indicateurs", oecdKei], ["OCDE PIB", oecdGdp], ["Eurostat", eurostat], ["BRI", bis], ["DBnomics", dbnomics]];
    const res = await Promise.allSettled(jobs.map(([, f]) => f(bag)));
    const errors = res.flatMap((r, i) => (r.status === "rejected" ? [`${jobs[i][0]} : ${(r.reason as Error).message}`] : []));
    const countries: CountryMacro[] = COUNTRIES.map((c) => {
      const b = bag[c.id] || {};
      const ind = {
        inflation: pick(b.cpi, 3),
        unemployment: pick(b.unemp, 6),
        growth: pick(b.gdp, 3),
        rate: pick(b.policy, 6) ?? pick(b.rate, 6),
        yield10: pick(b.y10, 3),
      };
      const scores = score(ind);
      return { id: c.id, name: c.name, ccy: c.ccy, bank: c.bank, ...ind, scores, label: labelFor(scores.total, c.ccy) };
    });
    if (countries.every((c) => !c.inflation && !c.unemployment && !c.growth && !c.rate)) {
      throw new Error(`Aucune source macro internationale disponible (${errors.join(" · ")})`);
    }
    return { countries, pairs: pairs(countries), errors, updated: new Date().toISOString() };
  });
}
