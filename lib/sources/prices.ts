import { cached, fetchJson } from "../http";

// Cours de marché, plusieurs sources gratuites sans clé, essayées dans l'ordre :
//   1. CNBC (indices, FX, matières premières, taux) : 1 min, 5 min, journalier, hebdo
//   2. Kraken (FX majeures, or via PAXG, crypto) : 1 min → hebdo
//   3. Binance (miroir data-api.binance.vision, non bloqué aux États-Unis) : crypto, PAXG
//   4. Yahoo Finance en dernier recours (souvent HTTP 429 depuis les serveurs cloud)
//   5. Twelve Data si TWELVEDATA_API_KEY est définie
// Chaque réponse est mise en cache côté serveur ; en cas de panne, la dernière valeur connue est servie.

export interface Candle { time: number; open: number; high: number; low: number; close: number; volume: number }
export interface Series { symbol: string; price: number; prevClose: number; currency?: string; gmtoffset?: number; source?: string; candles: Candle[] }
export interface Quote { symbol: string; price: number; change: number; changePct: number; spark: number[] }

export const INTERVALS = ["1m", "3m", "5m", "15m", "30m", "60m", "4h", "1d", "1wk", "1mo"] as const;
export type Interval = (typeof INTERVALS)[number];
const MIN: Record<Interval, number> = { "1m": 1, "3m": 3, "5m": 5, "15m": 15, "30m": 30, "60m": 60, "4h": 240, "1d": 1440, "1wk": 10080, "1mo": 43200 };

// Correspondances par symbole Yahoo (clé historique des instruments)
interface Map { cnbc?: string; kraken?: string; binance?: string; td?: string }
const MAP: Record<string, Map> = {
  // Or et argent au comptant (spot XAU/USD et XAG/USD), pas les contrats à terme
  "GC=F": { cnbc: "XAU=", kraken: "PAXGUSD", binance: "PAXGUSDT", td: "XAU/USD" },
  "SI=F": { cnbc: "XAG=", td: "XAG/USD" },
  "CL=F": { cnbc: "@CL.1", td: "WTI/USD" },
  "NG=F": { cnbc: "@NG.1" },
  "HG=F": { cnbc: "@HG.1" },
  "^GSPC": { cnbc: ".SPX", td: "SPX" },
  "^NDX": { cnbc: ".NDX", td: "NDX" },
  "^DJI": { cnbc: ".DJI", td: "DJI" },
  "^GDAXI": { cnbc: ".GDAXI" },
  "^FCHI": { cnbc: ".FCHI" },
  "^FTSE": { cnbc: ".FTSE" },
  "^N225": { cnbc: ".N225" },
  "EURUSD=X": { cnbc: "EUR=", kraken: "EURUSD", td: "EUR/USD" },
  "GBPUSD=X": { cnbc: "GBP=", kraken: "GBPUSD", td: "GBP/USD" },
  "JPY=X": { cnbc: "JPY=", kraken: "USDJPY", td: "USD/JPY" },
  "CHF=X": { cnbc: "CHF=", kraken: "USDCHF", td: "USD/CHF" },
  "AUDUSD=X": { cnbc: "AUD=", kraken: "AUDUSD", td: "AUD/USD" },
  "NZDUSD=X": { cnbc: "NZD=", td: "NZD/USD" },
  "CAD=X": { cnbc: "CAD=", kraken: "USDCAD", td: "USD/CAD" },
  "DX-Y.NYB": { cnbc: ".DXY" },
  "^TNX": { cnbc: "US10Y" },
  "^VIX": { cnbc: ".VIX" },
  "BTC-USD": { binance: "BTCUSDT", kraken: "XBTUSD", cnbc: "BTC.CM=", td: "BTC/USD" },
  "ETH-USD": { binance: "ETHUSDT", kraken: "ETHUSD", cnbc: "ETH.CM=", td: "ETH/USD" },
};

const deadline = <T,>(p: Promise<T>, ms: number, label: string) =>
  Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`${label} : délai dépassé`)), ms))]);
const ttlFor = (iv: Interval) => (MIN[iv] <= 5 ? 20 : MIN[iv] < 1440 ? 60 : 900);

/** Regroupe des bougies en bougies de `min` minutes (alignées sur l'heure UTC). */
function aggregate(cs: Candle[], min: number): Candle[] {
  const span = min * 60;
  const out: Candle[] = [];
  for (const c of cs) {
    const t = Math.floor(c.time / span) * span;
    const cur = out[out.length - 1];
    if (cur && cur.time === t) { cur.high = Math.max(cur.high, c.high); cur.low = Math.min(cur.low, c.low); cur.close = c.close; cur.volume += c.volume; }
    else out.push({ ...c, time: t });
  }
  return out;
}
/** Regroupe des bougies hebdo/journalières en mois calendaires. */
function monthly(cs: Candle[]): Candle[] {
  const out: Candle[] = [];
  for (const c of cs) {
    const d = new Date(c.time * 1000);
    const t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000;
    const cur = out[out.length - 1];
    if (cur && cur.time === t) { cur.high = Math.max(cur.high, c.high); cur.low = Math.min(cur.low, c.low); cur.close = c.close; cur.volume += c.volume; }
    else out.push({ ...c, time: t });
  }
  return out;
}
function finish(symbol: string, candles: Candle[], source: string, prev?: number): Series {
  candles.sort((a, b) => a.time - b.time);
  const cs = candles.filter((c, i) => isFinite(c.close) && c.close > 0 && (i === 0 || c.time !== candles[i - 1].time));
  if (!cs.length) throw new Error(`${source} : aucune bougie`);
  return { symbol, price: cs.at(-1)!.close, prevClose: prev ?? cs.at(-2)?.close ?? cs.at(-1)!.close, gmtoffset: 0, source, candles: cs };
}
const num = (v: unknown) => Number(String(v ?? "").replace(/[,%+\s]/g, ""));

// --- CNBC ----------------------------------------------------------------------------------
interface CnbcBar { open: string; high: string; low: string; close: string; volume: number | string; tradeTime: string; tradeTimeinMills?: string | number }
async function cnbcBars(sym: string, range: string, ttl: number): Promise<Candle[]> {
  const d = await fetchJson<{ barData?: { priceBars?: CnbcBar[] } }>(`https://ts-api.cnbc.com/harmony/app/charts/${range}.json?symbol=${encodeURIComponent(sym)}`, ttl, 8000);
  const bars = d.barData?.priceBars ?? [];
  return bars.map((b) => {
    const tt = String(b.tradeTime);
    const daily = tt.endsWith("000000");
    const time = !daily && b.tradeTimeinMills ? Math.floor(Number(b.tradeTimeinMills) / 1000)
      : Date.UTC(+tt.slice(0, 4), +tt.slice(4, 6) - 1, +tt.slice(6, 8), +tt.slice(8, 10), +tt.slice(10, 12)) / 1000;
    const c = num(b.close);
    return { time, open: num(b.open) || c, high: num(b.high) || c, low: num(b.low) || c, close: c, volume: Number(b.volume) || 0 };
  });
}
/** Certaines séries minute (or et argent spot) ne donnent que la clôture : on reconstruit des bougies
 *  avec l'ouverture = clôture précédente, pour obtenir de vrais corps au lieu de tirets. */
function fillFlat(cs: Candle[]): Candle[] {
  const flat = cs.filter((c) => c.open === c.high && c.high === c.low && c.low === c.close).length;
  if (cs.length < 10 || flat / cs.length < 0.6) return cs;
  return cs.map((c, i) => {
    const open = i ? cs[i - 1].close : c.open;
    return { ...c, open, high: Math.max(open, c.close, c.high), low: Math.min(open, c.close, c.low) };
  });
}

async function fromCnbc(symbol: string, iv: Interval): Promise<Series> {
  const s = MAP[symbol]?.cnbc;
  if (!s) throw new Error("CNBC : symbole non couvert");
  const ttl = ttlFor(iv);
  let cs: Candle[];
  if (iv === "1m") cs = fillFlat(await cnbcBars(s, "1D", ttl));
  else if (iv === "3m") cs = aggregate(fillFlat(await cnbcBars(s, "1D", ttl)), 3);
  else if (MIN[iv] < 1440) {
    // Les barres 5 min (plage 5D) sont publiées avec 15 à 20 min de retard : on complète la fin
    // avec les barres 1 min (plage 1D), à jour à la minute près
    const [five, one] = await Promise.all([cnbcBars(s, "5D", ttl), cnbcBars(s, "1D", ttl).then(fillFlat).catch(() => [] as Candle[])]);
    const lastT = five.at(-1)?.time ?? 0;
    cs = aggregate([...five, ...one.filter((c) => c.time >= lastT + 300)], MIN[iv]);
  }
  else if (iv === "1d") cs = await cnbcBars(s, "1Y", ttl); // ~2 ans de journalier, à jour
  else if (iv === "1wk") cs = await cnbcBars(s, "5Y", ttl); // ~10 ans d'hebdo
  else cs = monthly(await cnbcBars(s, "5Y", ttl));
  return finish(symbol, cs, "CNBC");
}

// --- Kraken --------------------------------------------------------------------------------
const KR_IV: Partial<Record<Interval, number>> = { "1m": 1, "3m": 1, "5m": 5, "15m": 15, "30m": 30, "60m": 60, "4h": 240, "1d": 1440, "1wk": 10080 };
async function fromKraken(symbol: string, iv: Interval): Promise<Series> {
  const pair = MAP[symbol]?.kraken;
  const k = KR_IV[iv] ?? (iv === "1mo" ? 10080 : undefined);
  if (!pair || !k) throw new Error("Kraken : non couvert");
  const d = await fetchJson<{ error: string[]; result?: Record<string, unknown> }>(`https://api.kraken.com/0/public/OHLC?pair=${pair}&interval=${k}`, ttlFor(iv), 8000);
  if (d.error?.length) throw new Error(`Kraken : ${d.error[0]}`);
  const key = Object.keys(d.result ?? {}).find((x) => x !== "last");
  const rows = (key ? d.result![key] : []) as [number, string, string, string, string, string, string, number][];
  let cs = rows.map((r) => ({ time: r[0], open: +r[1], high: +r[2], low: +r[3], close: +r[4], volume: +r[6] }));
  if (iv === "1mo") cs = monthly(cs);
  if (iv === "3m") cs = aggregate(cs, 3);
  return finish(symbol, cs, "Kraken");
}

// --- Binance (miroir public) ---------------------------------------------------------------
const BN_IV: Record<Interval, string> = { "1m": "1m", "3m": "3m", "5m": "5m", "15m": "15m", "30m": "30m", "60m": "1h", "4h": "4h", "1d": "1d", "1wk": "1w", "1mo": "1M" };
async function fromBinance(symbol: string, iv: Interval): Promise<Series> {
  const s = MAP[symbol]?.binance;
  if (!s) throw new Error("Binance : non couvert");
  const rows = await fetchJson<[number, string, string, string, string, string][]>(`https://data-api.binance.vision/api/v3/klines?symbol=${s}&interval=${BN_IV[iv]}&limit=1000`, ttlFor(iv), 8000);
  return finish(symbol, rows.map((k) => ({ time: Math.floor(k[0] / 1000), open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5] })), "Binance");
}

// --- Yahoo (dernier recours) ---------------------------------------------------------------
const Y_RANGE: Record<Interval, string> = { "1m": "1d", "3m": "1d", "5m": "5d", "15m": "1mo", "30m": "1mo", "60m": "3mo", "4h": "3mo", "1d": "3y", "1wk": "10y", "1mo": "max" };
interface YRes { meta: { regularMarketPrice: number; chartPreviousClose?: number }; timestamp?: number[]; indicators: { quote: { open: (number | null)[]; high: (number | null)[]; low: (number | null)[]; close: (number | null)[]; volume: (number | null)[] }[] } }
async function fromYahoo(symbol: string, iv: Interval): Promise<Series> {
  const yiv = iv === "3m" ? "1m" : iv === "4h" ? "60m" : iv;
  const d = await fetchJson<{ chart: { result?: YRes[] } }>(`https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${yiv}&range=${Y_RANGE[iv]}`, ttlFor(iv), 5000);
  const r = d.chart.result?.[0];
  if (!r) throw new Error("Yahoo : réponse vide");
  const q = r.indicators.quote[0];
  const cs: Candle[] = [];
  (r.timestamp ?? []).forEach((t, i) => { const c = q.close[i]; if (c != null) cs.push({ time: t, open: q.open[i] ?? c, high: q.high[i] ?? c, low: q.low[i] ?? c, close: c, volume: q.volume[i] ?? 0 }); });
  return finish(symbol, iv === "3m" || iv === "4h" ? aggregate(cs, MIN[iv]) : cs, "Yahoo", r.meta.chartPreviousClose);
}

// --- Twelve Data (si clé) ------------------------------------------------------------------
const TD_IV: Record<Interval, string> = { "1m": "1min", "3m": "1min", "5m": "5min", "15m": "15min", "30m": "30min", "60m": "1h", "4h": "4h", "1d": "1day", "1wk": "1week", "1mo": "1month" };
async function fromTwelveData(symbol: string, iv: Interval): Promise<Series> {
  const key = process.env.TWELVEDATA_API_KEY, td = MAP[symbol]?.td;
  if (!key || !td) throw new Error("Twelve Data : non configuré");
  const d = await fetchJson<{ values?: { datetime: string; open: string; high: string; low: string; close: string; volume?: string }[]; message?: string }>(
    `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(td)}&interval=${TD_IV[iv]}&outputsize=1000&order=ASC&apikey=${key}`, ttlFor(iv));
  if (!d.values?.length) throw new Error(d.message || "Twelve Data vide");
  const tdc = d.values.map((v) => ({
    time: Math.floor(new Date(v.datetime.length === 10 ? v.datetime + "T00:00:00Z" : v.datetime.replace(" ", "T") + "Z").getTime() / 1000),
    open: +v.open, high: +v.high, low: +v.low, close: +v.close, volume: +(v.volume || 0),
  }));
  return finish(symbol, iv === "3m" ? aggregate(tdc, 3) : tdc, "Twelve Data");
}

/** Bougies d'un instrument, première source disponible (ordre selon l'actif). */
export async function getSeries(symbol: string, interval: Interval = "1d"): Promise<Series> {
  return cached(`px:${symbol}:${interval}`, ttlFor(interval), async () => {
    const crypto = symbol.endsWith("-USD");
    const order = crypto ? [fromBinance, fromKraken, fromCnbc, fromYahoo, fromTwelveData] : [fromCnbc, fromKraken, fromBinance, fromTwelveData, fromYahoo];
    const errors: string[] = [];
    for (const src of order) {
      try { return await deadline(src(symbol, interval), 9000, src.name.replace("from", "")); }
      catch (e) { const m = (e as Error).message; if (!/non couvert|non configuré/.test(m)) errors.push(m); }
    }
    throw new Error(errors.length ? `Sources de prix indisponibles (${errors.join(" · ")})` : "Aucune source de prix pour cet actif");
  });
}

/** Séries de clôtures pour plusieurs symboles (heatmap : 1 an de journalier). */
export async function getSpark(symbols: string[], _range = "1y", interval: Interval = "1d"): Promise<Record<string, { t: number[]; c: number[]; prev?: number }>> {
  const out: Record<string, { t: number[]; c: number[]; prev?: number }> = {};
  const res = await Promise.allSettled(symbols.map((s) => getSeries(s, interval)));
  res.forEach((r, i) => {
    if (r.status !== "fulfilled") return;
    const cs = r.value.candles.slice(-260);
    out[symbols[i]] = { t: cs.map((c) => c.time), c: cs.map((c) => c.close), prev: r.value.prevClose };
  });
  return out;
}

// --- Cotations instantanées (CNBC groupé, sinon dernière bougie) --------------------------
interface CnbcQuote { symbol: string; last?: string; change?: string; change_pct?: string; previous_day_closing?: string; ExtendedMktQuote?: unknown }
async function cnbcQuotes(syms: string[], ttl = 15): Promise<Record<string, { price: number; prev: number }>> {
  return cached(`cq:${ttl}:${syms.join("|")}`, ttl, async () => {
    const out: Record<string, { price: number; prev: number }> = {};
    for (let i = 0; i < syms.length; i += 25) {
      const chunk = syms.slice(i, i + 25);
      const d = await fetchJson<{ FormattedQuoteResult?: { FormattedQuote?: CnbcQuote[] } }>(
        `https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=${encodeURIComponent(chunk.join("|"))}&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json&events=1`, ttl, 8000);
      for (const q of d.FormattedQuoteResult?.FormattedQuote ?? []) {
        const price = num(q.last), chg = num(q.change);
        const prev = num(q.previous_day_closing) || price - chg;
        if (isFinite(price) && price > 0) out[q.symbol] = { price, prev };
      }
    }
    return out;
  });
}

export async function getQuotes(symbols: string[]): Promise<Record<string, Quote>> {
  const res: Record<string, Quote> = {};
  const withCnbc = symbols.filter((s) => MAP[s]?.cnbc && !s.endsWith("-USD"));
  const cq = await cnbcQuotes(withCnbc.map((s) => MAP[s].cnbc!)).catch(() => ({} as Record<string, { price: number; prev: number }>));
  const wantSpark = symbols.length <= 8;
  await Promise.all(symbols.map(async (s) => {
    const q = MAP[s]?.cnbc ? cq[MAP[s].cnbc!] : undefined;
    let spark: number[] = [];
    let price = q?.price, prev = q?.prev;
    if (wantSpark || price == null || s.endsWith("-USD")) {
      try {
        const intra = await getSeries(s, "5m");
        spark = intra.candles.slice(-78).map((c) => c.close);
        if (price == null || s.endsWith("-USD")) {
          price = intra.price;
          // clôture de la veille : dernière bougie journalière précédente
          const daily = await getSeries(s, "1d").catch(() => null);
          prev = daily && daily.candles.length >= 2 ? daily.candles.at(-2)!.close : intra.candles[0]?.open ?? price;
        }
      } catch {
        if (price == null) {
          const daily = await getSeries(s, "1d").catch(() => null);
          if (daily) { price = daily.price; prev = daily.candles.at(-2)?.close ?? price; spark = daily.candles.slice(-30).map((c) => c.close); }
        }
      }
    }
    if (price == null || !isFinite(price)) return;
    // Variation nulle (ex. forex le week-end chez CNBC) : clôture de la veille depuis le journalier
    if (!prev || Math.abs(price - prev) < 1e-12) {
      const daily = await getSeries(s, "1d").catch(() => null);
      const cs = daily?.candles ?? [];
      if (cs.length >= 2) prev = Math.abs(cs.at(-1)!.close - price) / price < 0.002 ? cs.at(-2)!.close : cs.at(-1)!.close;
    }
    prev = prev || price;
    res[s] = { symbol: s, price, change: price - prev, changePct: prev ? ((price - prev) / prev) * 100 : 0, spark };
  }));
  return res;
}

/** Dernier prix en temps réel (cache de 2 s) pour faire vivre la dernière bougie. */
export async function getTick(symbol: string): Promise<{ price: number; time: number } | null> {
  const c = MAP[symbol]?.cnbc;
  if (!c) return null;
  const q = (await cnbcQuotes([c], 1))[c];
  return q ? { price: q.price, time: Math.floor(Date.now() / 1000) } : null;
}
