import { cached, fetchJson, fetchText } from "../http";
import { fmtStat } from "../format";
import { officialRelease, releaseTtl } from "../releaseDates";

// Publications macro US (FRED / ALFRED de la Fed de St. Louis).
// Avec FRED_API_KEY (gratuite) : dates de publication exactes + valeur publiée à l'époque (1re estimation).
// Sans clé : valeurs révisées (BLS, BEA) et dates officielles relevées dans lib/releaseDates.ts.
// Le taux de la Fed vient de la Fed de New York : fourchette cible, à jour le lendemain de chaque décision.

export type MacroKind = "CPI" | "NFP" | "UNRATE" | "PCE" | "GDP" | "FED";
export type Tone = "hawkish" | "dovish" | "neutral";

export interface MacroRelease {
  kind: MacroKind;
  label: string;
  date: string; // date de publication (YYYY-MM-DD)
  period: string; // période de référence
  value: number;
  previous: number | null;
  display: string;
  prevDisplay: string;
  tone: Tone; // lecture pour le dollar : hawkish = soutien USD
  estimatedDate: boolean;
}

interface Spec { kind: MacroKind; label: string; series: string; transform: "yoy" | "mom_diff" | "level"; unit: string; higherIs: Tone; decimals: number }

export const MACRO_SPECS: Spec[] = [
  { kind: "CPI", label: "CPI (sur un an)", series: "CPIAUCSL", transform: "yoy", unit: "%", higherIs: "hawkish", decimals: 1 },
  { kind: "NFP", label: "NFP (emplois créés)", series: "PAYEMS", transform: "mom_diff", unit: "k", higherIs: "hawkish", decimals: 0 },
  { kind: "UNRATE", label: "Taux de chômage", series: "UNRATE", transform: "level", unit: "%", higherIs: "dovish", decimals: 1 },
  { kind: "PCE", label: "Core PCE (sur un an)", series: "PCEPILFE", transform: "yoy", unit: "%", higherIs: "hawkish", decimals: 1 },
  { kind: "GDP", label: "PIB (trimestriel annualisé)", series: "A191RL1Q225SBEA", transform: "level", unit: "%", higherIs: "hawkish", decimals: 1 },
  { kind: "FED", label: "Taux Fed (borne haute)", series: "DFEDTARU", transform: "level", unit: "%", higherIs: "hawkish", decimals: 2 },
];

interface Obs { date: string; value: number; released?: string }

const START = "2017-01-01";

async function fromApi(series: string, key: string): Promise<Obs[]> {
  const url =
    `https://api.stlouisfed.org/fred/series/observations?series_id=${series}&api_key=${key}&file_type=json` +
    `&observation_start=${START}&realtime_start=${START}&realtime_end=9999-12-31&output_type=4`;
  const data = await fetchJson<{ observations: { date: string; value: string; realtime_start: string }[] }>(url, 3600 * 6);
  return data.observations
    .filter((o) => o.value !== ".")
    .map((o) => ({ date: o.date, value: Number(o.value), released: o.realtime_start }));
}

async function fromApiLatest(series: string, key: string): Promise<Obs[]> {
  const url = `https://api.stlouisfed.org/fred/series/observations?series_id=${series}&api_key=${key}&file_type=json&observation_start=${START}`;
  const data = await fetchJson<{ observations: { date: string; value: string }[] }>(url, 3600 * 6);
  return data.observations.filter((o) => o.value !== ".").map((o) => ({ date: o.date, value: Number(o.value) }));
}

async function fromCsv(series: string): Promise<Obs[]> {
  const csv = await fetchText(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${series}&cosd=${START}`, 3600 * 6);
  return csv
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((l) => l.split(","))
    .filter(([, v]) => v && v !== ".")
    .map(([d, v]) => ({ date: d, value: Number(v) }));
}

// Secours sans clé : BLS (API publique officielle) et DBnomics (miroir BEA / Fed).
const ALT: Record<string, { bls?: string; dbn?: string; ceil25?: boolean }> = {
  CPIAUCSL: { bls: "CUSR0000SA0" },
  PAYEMS: { bls: "CES0000000001" },
  UNRATE: { bls: "LNS14000000" },
  PCEPILFE: { dbn: "BEA/NIPA-T20804/DPCCRG-M" },
  A191RL1Q225SBEA: { dbn: "BEA/NIPA-T10101/A191RL-Q" },
  DFEDTARU: { dbn: "FED/H15/RIFSPFF_N.M", ceil25: true }, // taux effectif arrondi au quart de point supérieur ≈ borne haute
};
let blsBatch: Promise<Record<string, Obs[]>> | null = null;
async function blsAll(): Promise<Record<string, Obs[]>> {
  // Une seule requête pour toutes les séries BLS (limite quotidienne de l'API publique)
  return cached("bls:all", releaseTtl(3600 * 6, 900), async () => {
    const ids = Object.values(ALT).flatMap((a) => (a.bls ? [a.bls] : []));
    const y = new Date().getUTCFullYear();
    const res = await fetch("https://api.bls.gov/publicAPI/v2/timeseries/data/", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seriesid: ids, startyear: String(y - 9), endyear: String(y) }),
      signal: AbortSignal.timeout(15000),
    });
    const d = (await res.json()) as { status: string; message?: string[]; Results?: { series: { seriesID: string; data: { year: string; period: string; value: string }[] }[] } };
    if (d.status !== "REQUEST_SUCCEEDED" || !d.Results) throw new Error(`BLS : ${d.message?.[0] ?? d.status}`);
    return Object.fromEntries(d.Results.series.map((sr) => [sr.seriesID, sr.data
      .filter((o) => /^M\d\d$/.test(o.period) && o.period !== "M13" && o.value !== "-")
      .map((o) => ({ date: `${o.year}-${o.period.slice(1)}-01`, value: Number(o.value) }))
      .sort((a, b) => a.date.localeCompare(b.date))]));
  });
}
async function fromAlt(series: string): Promise<Obs[]> {
  const a = ALT[series];
  if (!a) throw new Error("pas de source de secours");
  if (a.bls) {
    blsBatch ??= blsAll().finally(() => { setTimeout(() => (blsBatch = null), 60_000); });
    const all = await blsBatch;
    if (!all[a.bls]?.length) throw new Error("BLS : série vide");
    return all[a.bls];
  }
  const d = await fetchJson<{ series: { docs: { period: string[]; value: (number | string)[] }[] } }>(`https://api.db.nomics.world/v22/series/${a.dbn}?observations=1&format=json`, 3600 * 6, 15000);
  const doc = d.series.docs[0];
  return doc.period.map((p, i) => {
    const date = /Q\d$/.test(p) ? `${p.slice(0, 4)}-${String((+p.slice(-1) - 1) * 3 + 1).padStart(2, "0")}-01` : p.length === 7 ? `${p}-01` : p;
    const v = Number(doc.value[i]);
    return { date, value: a.ceil25 ? Math.ceil(v * 4 - 1e-9) / 4 : v };
  }).filter((o) => o.date >= START && isFinite(o.value));
}

/** Fourchette cible de la Fed, jour par jour (Fed de New York, sans clé) : borne haute. */
async function fromNyFed(): Promise<Obs[]> {
  const end = new Date().toISOString().slice(0, 10);
  const d = await fetchJson<{ refRates: { effectiveDate: string; targetRateTo?: number }[] }>(
    `https://markets.newyorkfed.org/api/rates/unsecured/effr/search.json?startDate=${START}&endDate=${end}&type=rate`, 3600, 15000);
  const obs = d.refRates.flatMap((r) => (r.targetRateTo == null ? [] : [{ date: r.effectiveDate, value: Number(r.targetRateTo) }]));
  if (!obs.length) throw new Error("Fed de New York : réponse vide");
  return obs.sort((a, b) => a.date.localeCompare(b.date));
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
function weekday(d: Date) {
  const x = new Date(d);
  while (x.getUTCDay() === 0 || x.getUTCDay() === 6) x.setUTCDate(x.getUTCDate() + 1);
  return x;
}
function firstFriday(y: number, m: number) {
  const d = new Date(Date.UTC(y, m, 1));
  while (d.getUTCDay() !== 5) d.setUTCDate(d.getUTCDate() + 1);
  return d;
}

function estimateRelease(kind: MacroKind, period: string): string {
  const [y, m] = period.split("-").map(Number);
  switch (kind) {
    case "NFP":
    case "UNRATE":
      return iso(firstFriday(y, m)); // mois suivant (m est 1-indexé => index du mois suivant)
    case "CPI":
      return iso(weekday(new Date(Date.UTC(y, m, 12))));
    case "PCE":
      return iso(weekday(new Date(Date.UTC(y, m, 27))));
    case "GDP":
      return iso(weekday(new Date(Date.UTC(y, m - 1 + 3, 28))));
    default:
      return period;
  }
}

function fmt(v: number, s: Spec) {
  return fmtStat(`${v > 0 && s.transform === "mom_diff" ? "+" : ""}${v.toFixed(s.decimals)}${s.unit}`).replace(/(\d)k$/, "$1\u00a0k");
}

function buildReleases(spec: Spec, obs: Obs[], exact: boolean): MacroRelease[] {
  const out: MacroRelease[] = [];
  if (spec.kind === "FED") {
    // On ne garde que les changements de taux (décisions FOMC)
    for (let i = 1; i < obs.length; i++) {
      if (obs[i].value === obs[i - 1].value) continue;
      const d = new Date(obs[i].date + "T00:00:00Z");
      d.setUTCDate(d.getUTCDate() - 1); // la décision précède la date d'effet
      const v = obs[i].value, p = obs[i - 1].value;
      out.push({
        kind: "FED", label: spec.label, date: iso(d), period: obs[i].date, value: v, previous: p,
        display: fmt(v, spec), prevDisplay: fmt(p, spec), tone: v > p ? "hawkish" : "dovish", estimatedDate: false,
      });
    }
    return out;
  }
  const vals: { period: string; value: number; released?: string }[] = [];
  for (let i = 0; i < obs.length; i++) {
    let v: number | null = obs[i].value;
    if (spec.transform === "yoy") v = i >= 12 ? ((obs[i].value / obs[i - 12].value) - 1) * 100 : null;
    if (spec.transform === "mom_diff") v = i >= 1 ? obs[i].value - obs[i - 1].value : null;
    if (v != null && isFinite(v)) vals.push({ period: obs[i].date, value: v, released: obs[i].released });
  }
  for (let i = 1; i < vals.length; i++) {
    const cur = vals[i], prev = vals[i - 1];
    const diff = cur.value - prev.value;
    const eps = spec.kind === "NFP" ? 25 : 0.05;
    const up = spec.higherIs;
    const down: Tone = up === "hawkish" ? "dovish" : "hawkish";
    const known = exact && cur.released ? cur.released : officialRelease(spec.kind, cur.period);
    out.push({
      kind: spec.kind, label: spec.label,
      date: known ?? estimateRelease(spec.kind, cur.period),
      period: cur.period, value: cur.value, previous: prev.value,
      display: fmt(cur.value, spec), prevDisplay: fmt(prev.value, spec),
      tone: Math.abs(diff) < eps ? "neutral" : diff > 0 ? up : down,
      estimatedDate: !known,
    });
  }
  return out;
}

export interface MacroScore { total: number; inflation: number; employment: number; growth: number; policy: number; label: string }

const clamp = (x: number) => Math.max(-100, Math.min(100, x));
const squash = (x: number) => clamp(Math.tanh(x) * 100);

export function macroScore(rel: MacroRelease[]): MacroScore {
  const last = (k: MacroKind, n = 1) => rel.filter((r) => r.kind === k).slice(-n);
  const cpi = last("CPI", 4), pce = last("PCE", 4), nfp = last("NFP", 12), un = last("UNRATE", 4), gdp = last("GDP", 4), fed = last("FED", 3);
  const trend = (a: MacroRelease[]) => (a.length >= 2 ? a.at(-1)!.value - a[0].value : 0);
  const inflation = squash((trend(cpi) + trend(pce)) / 0.6 + ((cpi.at(-1)?.value ?? 2) - 2) / 2);
  const nfp3 = nfp.slice(-3).reduce((s, r) => s + r.value, 0) / Math.max(1, Math.min(3, nfp.length));
  const nfp12 = nfp.reduce((s, r) => s + r.value, 0) / Math.max(1, nfp.length);
  const employment = squash((nfp3 - nfp12) / 80 + (nfp3 - 100) / 150 - trend(un) / 0.3);
  const growth = squash(((gdp.at(-1)?.value ?? 2) - 2) / 1.5 + trend(gdp) / 3);
  const lastFed = fed.at(-1);
  const recent = lastFed && Date.now() - new Date(lastFed.date).getTime() < 200 * 864e5;
  const policy = recent ? (lastFed!.tone === "hawkish" ? 60 : -60) : 0;
  const total = clamp(inflation * 0.3 + employment * 0.3 + growth * 0.2 + policy * 0.2);
  const label = total > 35 ? "Macro US solide : biais haussier USD" : total < -35 ? "Macro US en ralentissement : biais baissier USD" : "Macro US mitigée : biais neutre";
  return { total, inflation, employment, growth, policy, label };
}

export async function getMacro(): Promise<{ releases: MacroRelease[]; exact: boolean; score: MacroScore }> {
  const key = process.env.FRED_API_KEY;
  return cached(`macro:${key ? "api" : "csv"}`, releaseTtl(3600, 300), async () => {
    const results = await Promise.allSettled(
      MACRO_SPECS.map(async (s) => {
        const exact = Boolean(key) && s.kind !== "FED";
        const obs = s.kind === "FED"
          ? await fromNyFed().catch(() => (key ? fromApiLatest(s.series, key) : fromCsv(s.series))).catch(() => fromAlt(s.series))
          : key
            ? await fromApi(s.series, key).catch(() => fromCsv(s.series)).catch(() => fromAlt(s.series))
          : await fromCsv(s.series).catch(() => fromAlt(s.series));
        return buildReleases(s, obs, exact && obs.some((o) => o.released));
      }),
    );
    const releases = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
    if (!releases.length) {
      const reason = (results[0] as PromiseRejectedResult).reason as Error;
      throw new Error(key ? reason.message : `${reason.message}. Ajoutez une clé gratuite FRED_API_KEY dans Vercel pour utiliser l'API officielle.`);
    }
    releases.sort((a, b) => a.date.localeCompare(b.date));
    // « Exact » : aucune date estimée sur les deux dernières années, celles que montrent le graphique et les statistiques
    const since = iso(new Date(Date.now() - 730 * 864e5));
    return { releases, exact: releases.every((r) => !r.estimatedDate || r.date < since), score: macroScore(releases) };
  });
}
