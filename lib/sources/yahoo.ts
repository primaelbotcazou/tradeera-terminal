import { cached, fetchJson, fetchText } from "../http";

// Prix via l'API publique de Yahoo Finance.
// Yahoo limite les rafales venant des serveurs cloud (HTTP 429) : on regroupe les symboles en une seule requête
// (endpoint "spark"), on limite la concurrence, on réessaie avec pause, et on garde la dernière valeur connue.

export interface Candle { time: number; open: number; high: number; low: number; close: number; volume: number }
export interface Series { symbol: string; price: number; prevClose: number; currency?: string; gmtoffset?: number; candles: Candle[] }

interface ChartResult {
  meta: { regularMarketPrice: number; chartPreviousClose?: number; previousClose?: number; currency?: string; symbol: string; gmtoffset?: number };
  timestamp?: number[];
  indicators: { quote: Array<{ open: (number | null)[]; high: (number | null)[]; low: (number | null)[]; close: (number | null)[]; volume: (number | null)[] }> };
}
interface YahooChart { chart: { result?: ChartResult[]; error?: { description: string } | null } }

const HOSTS = ["https://query2.finance.yahoo.com", "https://query1.finance.yahoo.com"];

export const INTERVALS = ["1m", "5m", "15m", "30m", "60m", "1d", "1wk", "1mo"] as const;
export type Interval = (typeof INTERVALS)[number];

const DEFAULT_RANGE: Record<Interval, string> = {
  "1m": "1d", "5m": "5d", "15m": "1mo", "30m": "1mo", "60m": "3mo", "1d": "2y", "1wk": "10y", "1mo": "max",
};

// --- limiteur de concurrence + réessais -----------------------------------
let active = 0;
const queue: (() => void)[] = [];
const MAX_CONCURRENT = 3;
async function limited<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= MAX_CONCURRENT) await new Promise<void>((r) => queue.push(r));
  active++;
  try { return await fn(); } finally { active--; queue.shift()?.(); }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function yget<T>(path: string, ttl: number): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    const host = HOSTS[attempt % HOSTS.length];
    try {
      return await limited(() => fetchJson<T>(`${host}${path}`, ttl));
    } catch (e) {
      lastErr = e;
      if (!String((e as Error).message).includes("429") && attempt >= 1) break;
      await sleep(400 * 2 ** attempt + Math.random() * 300);
    }
  }
  throw lastErr;
}

function toCandles(res: ChartResult): Candle[] {
  const q = res.indicators.quote[0];
  const ts = res.timestamp || [];
  const out: Candle[] = [];
  for (let i = 0; i < ts.length; i++) {
    const o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i];
    if (c == null) continue;
    out.push({ time: ts[i], open: o ?? c, high: h ?? c, low: l ?? c, close: c, volume: q.volume?.[i] ?? 0 });
  }
  return out;
}

// --- Twelve Data (optionnel, clé gratuite) en secours ------------------------
const TD_SYMBOL: Record<string, string> = {
  "GC=F": "XAU/USD", "SI=F": "XAG/USD", "EURUSD=X": "EUR/USD", "GBPUSD=X": "GBP/USD", "JPY=X": "USD/JPY", "CHF=X": "USD/CHF",
  "AUDUSD=X": "AUD/USD", "NZDUSD=X": "NZD/USD", "CAD=X": "USD/CAD", "BTC-USD": "BTC/USD", "ETH-USD": "ETH/USD",
  "^GSPC": "SPX", "^NDX": "NDX", "^DJI": "DJI", "CL=F": "WTI/USD",
};
const TD_INTERVAL: Partial<Record<Interval, string>> = { "1m": "1min", "5m": "5min", "15m": "15min", "30m": "30min", "60m": "1h", "1d": "1day", "1wk": "1week", "1mo": "1month" };

async function fromTwelveData(symbol: string, interval: Interval): Promise<Series> {
  const key = process.env.TWELVEDATA_API_KEY;
  const td = TD_SYMBOL[symbol];
  if (!key || !td) throw new Error("pas de secours Twelve Data");
  const url = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(td)}&interval=${TD_INTERVAL[interval]}&outputsize=1000&order=ASC&apikey=${key}`;
  const d = await fetchJson<{ values?: { datetime: string; open: string; high: string; low: string; close: string; volume?: string }[]; message?: string }>(url, 60);
  if (!d.values?.length) throw new Error(d.message || "Twelve Data vide");
  const candles = d.values.map((v) => ({
    time: Math.floor(new Date(v.datetime.length === 10 ? v.datetime + "T00:00:00Z" : v.datetime.replace(" ", "T") + "Z").getTime() / 1000),
    open: +v.open, high: +v.high, low: +v.low, close: +v.close, volume: +(v.volume || 0),
  }));
  return { symbol, price: candles.at(-1)!.close, prevClose: candles.at(-2)?.close ?? candles.at(-1)!.close, candles };
}

// Secours gratuit (sans clé) pour le journalier / hebdo / mensuel : CSV Stooq.
const STOOQ: Record<string, string> = {
  "GC=F": "xauusd", "SI=F": "xagusd", "CL=F": "cl.f", "NG=F": "ng.f", "HG=F": "hg.f",
  "^GSPC": "^spx", "^NDX": "^ndx", "^DJI": "^dji", "^GDAXI": "^dax", "^FCHI": "^cac", "^FTSE": "^ukx", "^N225": "^nkx",
  "EURUSD=X": "eurusd", "GBPUSD=X": "gbpusd", "JPY=X": "usdjpy", "CHF=X": "usdchf", "AUDUSD=X": "audusd",
  "NZDUSD=X": "nzdusd", "CAD=X": "usdcad", "DX-Y.NYB": "dx.f", "^TNX": "10usy.b", "BTC-USD": "btcusd", "ETH-USD": "ethusd",
};
async function fromStooq(symbol: string, interval: Interval): Promise<Series> {
  const st = STOOQ[symbol];
  const i = interval === "1d" ? "d" : interval === "1wk" ? "w" : interval === "1mo" ? "m" : null;
  if (!st || !i) throw new Error("pas de secours Stooq");
  const csv = await fetchText(`https://stooq.com/q/d/l/?s=${encodeURIComponent(st)}&i=${i}`, 600);
  const rows = csv.trim().split("\n").slice(1).map((l) => l.split(","));
  const candles = rows
    .filter((r) => r.length >= 5 && !isNaN(+r[4]))
    .map((r) => ({ time: Math.floor(Date.parse(r[0] + "T00:00:00Z") / 1000), open: +r[1], high: +r[2], low: +r[3], close: +r[4], volume: +(r[5] || 0) }));
  if (!candles.length) throw new Error("Stooq vide");
  return { symbol, price: candles.at(-1)!.close, prevClose: candles.at(-2)?.close ?? candles.at(-1)!.close, gmtoffset: 0, candles };
}

const deadline = <T,>(p: Promise<T>, ms: number, label: string) =>
  Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`${label} : délai dépassé`)), ms))]);

export async function getSeries(symbol: string, interval: Interval = "1d", range?: string): Promise<Series> {
  const r = range || DEFAULT_RANGE[interval];
  const ttl = interval === "1m" || interval === "5m" ? 20 : interval.endsWith("m") ? 60 : 600;
  return cached(`y:${symbol}:${interval}:${r}`, ttl, async () => {
    const yahoo = deadline((async () => {
      const data = await yget<YahooChart>(`/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${interval}&range=${r}&includePrePost=false`, ttl);
      const res = data.chart.result?.[0];
      if (!res) throw new Error(data.chart.error?.description || "Réponse Yahoo vide");
      const candles = toCandles(res);
      if (!candles.length) throw new Error("Yahoo : aucune bougie");
      return {
        symbol: res.meta.symbol,
        price: res.meta.regularMarketPrice,
        prevClose: res.meta.chartPreviousClose ?? res.meta.previousClose ?? candles.at(-2)?.close ?? res.meta.regularMarketPrice,
        currency: res.meta.currency,
        gmtoffset: res.meta.gmtoffset,
        candles,
      } as Series;
    })(), 7000, "Yahoo");
    // Toutes les sources en parallèle : la première qui répond gagne (Yahoo d'abord s'il est rapide).
    const backups: Promise<Series>[] = [deadline(fromTwelveData(symbol, interval), 7000, "Twelve Data")];
    if (STOOQ[symbol] && !interval.endsWith("m")) backups.push(deadline(fromStooq(symbol, interval), 7000, "Stooq"));
    try {
      return await Promise.any([yahoo, ...backups]);
    } catch (e) {
      const errs = (e as AggregateError).errors?.map((x: Error) => x.message).join(" · ");
      throw new Error(errs || "Sources de prix indisponibles");
    }
  });
}

// --- Requêtes groupées (une seule requête pour plusieurs symboles) -----------
interface SparkEntry { symbol: string; timestamp?: number[]; close?: (number | null)[]; chartPreviousClose?: number; previousClose?: number }

export async function getSpark(symbols: string[], range: string, interval: string): Promise<Record<string, { t: number[]; c: number[]; prev?: number }>> {
  const ttl = interval === "1d" ? 300 : 20;
  return cached(`spark:${symbols.join(",")}:${range}:${interval}`, ttl, async () => {
    const out: Record<string, { t: number[]; c: number[]; prev?: number }> = {};
    for (let i = 0; i < symbols.length; i += 20) {
      const chunk = symbols.slice(i, i + 20);
      const raw = await yget<Record<string, unknown>>(
        `/v8/finance/spark?symbols=${chunk.map(encodeURIComponent).join(",")}&range=${range}&interval=${interval}`, ttl,
      );
      const v7 = (raw as { spark?: { result?: { symbol: string; response: ChartResult[] }[] } }).spark?.result;
      if (v7) {
        for (const r of v7) {
          const res = r.response?.[0];
          if (!res) continue;
          const cs = toCandles(res);
          out[r.symbol] = { t: cs.map((c) => c.time), c: cs.map((c) => c.close), prev: res.meta.chartPreviousClose ?? res.meta.previousClose };
        }
      } else {
        for (const [sym, e] of Object.entries(raw as unknown as Record<string, SparkEntry>)) {
          const t: number[] = [], c: number[] = [];
          (e.timestamp || []).forEach((ts, k) => { const v = e.close?.[k]; if (v != null) { t.push(ts); c.push(v); } });
          out[sym] = { t, c, prev: e.chartPreviousClose ?? e.previousClose };
        }
      }
    }
    return out;
  });
}

export interface Quote { symbol: string; price: number; change: number; changePct: number; spark: number[] }

export async function getQuotes(symbols: string[]): Promise<Record<string, Quote>> {
  const res: Record<string, Quote> = {};
  let intraday: Awaited<ReturnType<typeof getSpark>> = {};
  let daily: Awaited<ReturnType<typeof getSpark>> = {};
  [intraday, daily] = await Promise.all([
    deadline(getSpark(symbols, "1d", "5m"), 7000, "Yahoo").catch(() => ({})),
    deadline(getSpark(symbols, "5d", "1d"), 7000, "Yahoo").catch(() => ({})),
  ]);
  for (const s of symbols) {
    const d = daily[s], i = intraday[s];
    const price = i?.c.at(-1) ?? d?.c.at(-1);
    if (price == null) continue;
    const prev = d && d.c.length >= 2 ? d.c[d.c.length - 2] : i?.prev ?? price;
    res[s] = { symbol: s, price, change: price - prev, changePct: prev ? ((price - prev) / prev) * 100 : 0, spark: (i?.c.length ? i.c : d?.c || []).slice(-60) };
  }
  // Secours Stooq pour les symboles que Yahoo n'a pas servis (prix + clôture précédente).
  const missing = symbols.filter((s) => !res[s] && STOOQ[s]);
  if (missing.length) {
    try {
      const csv = await deadline(fetchText(`https://stooq.com/q/l/?s=${missing.map((s) => STOOQ[s]).join("+")}&f=sd2t2ohlcp&h&e=csv`, 30), 6000, "Stooq");
      const back = Object.fromEntries(missing.map((s) => [STOOQ[s].toUpperCase(), s]));
      for (const line of csv.trim().split("\n").slice(1)) {
        const [sym, , , o, , , c, p] = line.split(",");
        const s = back[sym?.toUpperCase()];
        const price = Number(c), prev = Number(p) || Number(o);
        if (!s || !isFinite(price) || !price) continue;
        res[s] = { symbol: s, price, change: price - prev, changePct: prev ? ((price - prev) / prev) * 100 : 0, spark: [prev, price] };
      }
    } catch {}
  }
  return res;
}
