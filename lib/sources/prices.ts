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

// --- Séances et fuseaux horaires ---------------------------------------------------------
// Pour coller à TradingView, les bougies de 1 h, 4 h et journalières suivent la séance de chaque
// marché (et non minuit UTC) : forex à 17 h New York, or, argent et pétrole à 18 h New York,
// actions US à 9 h 30 New York, indices européens et japonais à l'ouverture locale.
interface Session { tz: string; h: number; m: number; /** journalier : la séance commence la veille (marchés 24 h) */ overnight: boolean }
const FX_S: Session = { tz: "America/New_York", h: 17, m: 0, overnight: true };
const METAL_S: Session = { tz: "America/New_York", h: 18, m: 0, overnight: true };
const US_S: Session = { tz: "America/New_York", h: 9, m: 30, overnight: false };
const EU_S: Session = { tz: "Europe/Paris", h: 9, m: 0, overnight: false };
const UTC_S: Session = { tz: "UTC", h: 0, m: 0, overnight: false };
const SESSION: Record<string, Session> = {
  "GC=F": METAL_S, "SI=F": METAL_S, "CL=F": METAL_S, "NG=F": METAL_S, "HG=F": METAL_S,
  "^GSPC": US_S, "^NDX": US_S, "^DJI": US_S, "^VIX": US_S,
  "^GDAXI": EU_S, "^FCHI": EU_S, "^FTSE": { tz: "Europe/London", h: 8, m: 0, overnight: false },
  "^N225": { tz: "Asia/Tokyo", h: 9, m: 0, overnight: false },
};
const sessionOf = (symbol: string): Session => SESSION[symbol] ?? (symbol.endsWith("-USD") ? UTC_S : FX_S);

const offCache = new Map<string, number>();
/** Décalage (secondes) du fuseau `tz` par rapport à UTC à l'instant t, heure d'été comprise. */
function tzOffset(tz: string, t: number): number {
  if (tz === "UTC") return 0;
  const hourKey = `${tz}:${Math.floor(t / 3600)}`;
  const hit = offCache.get(hourKey);
  if (hit != null) return hit;
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
    .formatToParts(new Date(t * 1000)).map((x) => [x.type, Number(x.value)]));
  const off = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) / 1000 - Math.floor(t);
  if (offCache.size > 5000) offCache.clear();
  offCache.set(hourKey, off);
  return off;
}

/** Début de la bougie de `min` minutes qui contient t, calée sur l'ouverture de séance. */
function bucketStart(t: number, min: number, s: Session): number {
  const span = min * 60, off = tzOffset(s.tz, t), local = t + off;
  const anchor = min >= 60 ? s.h * 3600 + s.m * 60 : 0;
  return Math.floor((local - anchor) / span) * span + anchor - off;
}
/** Date (00:00 UTC) de la séance qui contient t : pour le forex et l'or, la séance qui commence
 *  à 17 h / 18 h New York porte la date du lendemain, comme sur TradingView. */
function sessionDay(t: number, s: Session): number {
  const local = t + tzOffset(s.tz, t) + (s.overnight ? 86400 - (s.h * 3600 + s.m * 60) : 0);
  return Math.floor(local / 86400) * 86400;
}

function merge(out: Candle[], c: Candle, t: number) {
  const cur = out[out.length - 1];
  if (cur && cur.time === t) { cur.high = Math.max(cur.high, c.high); cur.low = Math.min(cur.low, c.low); cur.close = c.close; cur.volume += c.volume; }
  else out.push({ ...c, time: t });
}
/** Regroupe des bougies en bougies de `min` minutes, calées sur la séance du marché. */
function aggregate(cs: Candle[], min: number, s: Session = UTC_S): Candle[] {
  const out: Candle[] = [];
  for (const c of cs) merge(out, c, bucketStart(c.time, min, s));
  return out;
}
/** Bougies journalières (une par séance) à partir de bougies intraday. */
function dailyFrom(cs: Candle[], s: Session): Candle[] {
  const out: Candle[] = [];
  for (const c of cs) merge(out, c, sessionDay(c.time, s));
  return out;
}
/** Semaines commençant le lundi, à partir de bougies journalières. */
function weekly(cs: Candle[]): Candle[] {
  const out: Candle[] = [];
  for (const c of cs) { const dow = (new Date(c.time * 1000).getUTCDay() + 6) % 7; merge(out, c, c.time - dow * 86400); }
  return out;
}
/** Regroupe des bougies hebdo/journalières en mois calendaires. */
function monthly(cs: Candle[]): Candle[] {
  const out: Candle[] = [];
  for (const c of cs) { const d = new Date(c.time * 1000); merge(out, c, Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000); }
  return out;
}
/** Journalier sans les samedis et dimanches (barres plates que TradingView n'affiche pas). */
const weekdays = (cs: Candle[]) => cs.filter((c) => { const d = new Date(c.time * 1000).getUTCDay(); return d !== 0 && d !== 6; });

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

// L'or et l'argent au comptant chez CNBC ne sont que des relevés de prix à la minute (pas de vrais
// plus hauts / plus bas), horodatés avec environ 2 minutes de retard (mesuré le 17/12/2026 en
// comparant au flux PAXG de Binance : corrélation maximale à +2 min). On recale l'heure, puis on
// reconstruit des bougies continues : ouverture = clôture précédente, comme sur TradingView.
const SNAPSHOT_LAG: Record<string, number> = { "XAU=": 120, "XAG=": 120 };

/** Bougies d'un marché continu : l'ouverture reprend la clôture précédente (sauf trou de cotation). */
function chain(cs: Candle[], maxGap: number): Candle[] {
  return cs.map((c, i) => {
    const p = cs[i - 1];
    if (!p || c.time - p.time > maxGap) return c;
    const open = p.close;
    return { ...c, open, high: Math.max(open, c.high), low: Math.min(open, c.low) };
  });
}
/** Séries minute qui ne donnent que la clôture : vrais corps au lieu de tirets. */
function fillFlat(cs: Candle[], force = false): Candle[] {
  const flat = cs.filter((c) => c.open === c.high && c.high === c.low && c.low === c.close).length;
  if (!force && (cs.length < 10 || flat / cs.length < 0.6)) return cs;
  return chain(cs, 600);
}

/** Minute (2 derniers jours) et 5 minutes (10 jours) de CNBC, recousues en une seule série. */
async function cnbcIntraday(sym: string, ttl: number): Promise<{ one: Candle[]; all: Candle[] }> {
  const lag = SNAPSHOT_LAG[sym] ?? 0;
  const [five, oneRaw] = await Promise.all([cnbcBars(sym, "5D", ttl), cnbcBars(sym, "1D", ttl).catch(() => [] as Candle[])]);
  const one = fillFlat(oneRaw.map((c) => ({ ...c, time: c.time - lag })), lag > 0);
  // Les barres 5 min sont publiées avec 15 à 20 min de retard : la minute prend le relais dès qu'elle existe
  const from = one[0]?.time ?? Infinity;
  const old = five.filter((c) => c.time + 300 <= from);
  return { one, all: [...(lag ? chain(old, 900) : old), ...one] };
}

async function fromCnbc(symbol: string, iv: Interval): Promise<Series> {
  const s = MAP[symbol]?.cnbc;
  if (!s) throw new Error("CNBC : symbole non couvert");
  const ttl = ttlFor(iv), ses = sessionOf(symbol);
  let cs: Candle[];
  if (iv === "1m") cs = (await cnbcIntraday(s, ttl)).one;
  else if (iv === "3m") cs = aggregate((await cnbcIntraday(s, ttl)).one, 3, ses);
  else if (MIN[iv] < 1440) cs = aggregate((await cnbcIntraday(s, ttl)).all, MIN[iv], ses);
  else {
    // Journalier CNBC (souvent en retard d'un à deux jours) complété par les séances reconstruites
    // depuis l'intraday ; samedis et dimanches retirés
    const [daily, intra] = await Promise.all([cnbcBars(s, "1Y", ttl), cnbcIntraday(s, 60).catch(() => null)]);
    let d = weekdays(daily);
    if (intra?.all.length) {
      const recent = weekdays(dailyFrom(intra.all.slice(1), ses));
      const lastT = d.at(-1)?.time ?? 0;
      // La dernière séance CNBC peut être incomplète : on la remplace par la version intraday
      d = [...d.filter((c) => c.time < lastT || !recent.some((r) => r.time === c.time)), ...recent.filter((c) => c.time >= lastT)];
    }
    if (iv === "1d") cs = d;
    else {
      // Hebdo / mensuel : historique CNBC long, puis semaines recalculées depuis le journalier à jour
      const long = (await cnbcBars(s, "5Y", ttl)).map((c) => ({ ...c, time: c.time + (new Date(c.time * 1000).getUTCDay() === 0 ? 86400 : 0) }));
      const wk = weekly(d), first = wk[0]?.time ?? Infinity;
      const all = [...long.filter((c) => c.time < first), ...wk];
      cs = iv === "1wk" ? all : monthly([...long.filter((c) => c.time < (d[0]?.time ?? Infinity)), ...d]);
    }
  }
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
