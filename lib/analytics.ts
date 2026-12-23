import { cached } from "./http";
import { INSTRUMENTS, BY_ID, type Instrument } from "./instruments";
import { getQuotes, getSeries, getSpark, type Candle } from "./sources/prices";

export interface HeatCell { id: string; name: string; cls: Instrument["cls"]; price: number; d1: number; w1: number; m1: number; m3: number; ytd: number | null; /** Tracés : 30 séances, trois mois, depuis janvier */ spark: number[]; sparkM3: number[]; sparkYtd: number[] }

/** Une trentaine de points suffit à un petit tracé */
const thin = (v: number[]) => { const n = Math.ceil(v.length / 30); return v.filter((_, i) => (v.length - 1 - i) % n === 0); };
const pct = (a: number, b: number | undefined) => (b ? ((a - b) / b) * 100 : 0);

export async function getHeatmap(): Promise<HeatCell[]> {
  return cached("heatmap", 5, async () => {
    // L'historique journalier est en cache ; le prix et la variation du jour viennent des mêmes cotations
    // que la liste des marchés, pour qu'un actif n'affiche jamais deux variations différentes
    const symbols = INSTRUMENTS.map((i) => i.yahoo);
    const [data, quotes] = await Promise.all([getSpark(symbols, "1y", "1d"), getQuotes(symbols).catch(() => ({} as Awaited<ReturnType<typeof getQuotes>>))]);
    const year = new Date().getUTCFullYear();
    return INSTRUMENTS.flatMap((ins) => {
      const d = data[ins.yahoo];
      if (!d || d.c.length < 2) return [];
      const c = d.c, t = d.t;
      const q = quotes[ins.yahoo];
      const last = q?.price ?? c.at(-1)!;
      // Dernière clôture à cette date ou avant : la crypto cote sept jours sur sept, les autres marchés cinq
      const closeBefore = (limit: number) => { let v: number | undefined; for (let k = 0; k < t.length && t[k] <= limit; k++) v = c[k]; return v; };
      const day = (n: number) => t.at(-1)! - n * 86400;
      const ytdBase = closeBefore(Date.UTC(year, 0, 1) / 1000 - 1);
      return [{
        id: ins.id, name: ins.name, cls: ins.cls, price: last,
        d1: q?.changePct ?? pct(last, c.at(-2)), w1: pct(last, closeBefore(day(7))), m1: pct(last, closeBefore(day(30))), m3: pct(last, closeBefore(day(91))), ytd: ytdBase == null ? null : pct(last, ytdBase),
        spark: c.slice(-30), sparkM3: thin(c.filter((_, k) => t[k] >= day(91))), sparkYtd: thin(c.filter((_, k) => t[k] >= Date.UTC(year, 0, 1) / 1000)),
      } satisfies HeatCell];
    });
  });
}

// Force relative des devises à partir des paires majeures contre USD
export function currencyStrength(cells: HeatCell[], key: "d1" | "w1" | "m1") {
  const vsUsd: Record<string, number> = {};
  const get = (id: string) => cells.find((c) => c.id === id)?.[key];
  const direct: [string, string][] = [["EUR", "EURUSD"], ["GBP", "GBPUSD"], ["AUD", "AUDUSD"], ["NZD", "NZDUSD"]];
  const inverse: [string, string][] = [["JPY", "USDJPY"], ["CHF", "USDCHF"], ["CAD", "USDCAD"]];
  for (const [c, id] of direct) { const v = get(id); if (v != null) vsUsd[c] = v; }
  for (const [c, id] of inverse) { const v = get(id); if (v != null) vsUsd[c] = -v; }
  const vals = Object.values(vsUsd);
  const usd = vals.length ? -vals.reduce((a, b) => a + b, 0) / vals.length : 0;
  // On recentre : chaque devise = sa perf vs USD + la force de l'USD
  const out = Object.entries(vsUsd).map(([c, v]) => ({ ccy: c, value: v + usd }));
  out.push({ ccy: "USD", value: usd });
  return out.sort((a, b) => b.value - a.value);
}

export interface Seasonality {
  id: string;
  name: string;
  years: number[];
  monthly: { month: number; avg: number; median: number; winRate: number; best: number; worst: number }[];
  path: { day: number; avg: number }[]; // trajectoire moyenne cumulée (en %) selon le jour de l'année
  current: { day: number; value: number }[]; // trajectoire de l'année en cours
  yearly: { year: number; ret: number }[];
  /** Années complètes que la source garde en mémoire pour cet actif */
  available: number;
}

const dayOfYear = (t: number) => {
  const d = new Date(t * 1000);
  return Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5) + 1;
};

export async function getSeasonality(id: string, nYears = 15): Promise<Seasonality> {
  const ins = BY_ID[id];
  if (!ins) throw new Error(`Instrument inconnu : ${id}`);
  return cached(`season:${id}:${nYears}`, 3600 * 6, async () => {
    const s = await getSeries(ins.yahoo, "1wk");
    const thisYear = new Date().getUTCFullYear();
    const byYear = new Map<number, Candle[]>();
    for (const c of s.candles) {
      const y = new Date(c.time * 1000).getUTCFullYear();
      if (y < thisYear - nYears) continue;
      (byYear.get(y) || byYear.set(y, []).get(y)!).push(c);
    }
    const years = [...byYear.keys()].filter((y) => y < thisYear).sort();
    // Rendements mensuels
    const monthRets: number[][] = Array.from({ length: 12 }, () => []);
    const yearly: { year: number; ret: number }[] = [];
    let prevClose: number | undefined;
    for (const y of [...years, thisYear]) {
      const cs = byYear.get(y) || [];
      if (!cs.length) continue;
      const startClose = prevClose ?? cs[0].open;
      for (let m = 0; m < 12; m++) {
        const inMonth = cs.filter((c) => new Date(c.time * 1000).getUTCMonth() === m);
        if (!inMonth.length) continue;
        const before = cs.filter((c) => new Date(c.time * 1000).getUTCMonth() < m).at(-1)?.close ?? startClose;
        if (y !== thisYear || m < new Date().getUTCMonth()) monthRets[m].push(pct(inMonth.at(-1)!.close, before));
      }
      if (y !== thisYear) yearly.push({ year: y, ret: pct(cs.at(-1)!.close, startClose) });
      prevClose = cs.at(-1)!.close;
    }
    const monthly = monthRets.map((r, month) => {
      const sorted = [...r].sort((a, b) => a - b);
      return {
        month,
        avg: r.length ? r.reduce((a, b) => a + b, 0) / r.length : 0,
        median: sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0,
        winRate: r.length ? (r.filter((x) => x > 0).length / r.length) * 100 : 0,
        best: sorted.at(-1) ?? 0,
        worst: sorted[0] ?? 0,
      };
    });
    // Trajectoire saisonnière moyenne
    const sums = new Array(367).fill(0), counts = new Array(367).fill(0);
    for (const y of years) {
      const cs = byYear.get(y)!;
      const base = cs[0].open;
      let last = 0, lastDay = 0;
      for (const c of cs) {
        const d = dayOfYear(c.time);
        const v = pct(c.close, base);
        for (let k = lastDay + 1; k < d; k++) { sums[k] += last; counts[k]++; } // jours fériés/week-end : on prolonge
        sums[d] += v; counts[d]++; last = v; lastDay = d;
      }
    }
    const path = [];
    for (let d = 1; d <= 366; d++) if (counts[d]) path.push({ day: d, avg: sums[d] / counts[d] });
    const cur = byYear.get(thisYear) || [];
    const current = cur.map((c) => ({ day: dayOfYear(c.time), value: pct(c.close, cur[0].open) }));
    const available = new Set(s.candles.map((c) => new Date(c.time * 1000).getUTCFullYear()).filter((y) => y < thisYear)).size;
    return { id, name: ins.name, years, monthly, path, current, yearly, available };
  });
}
