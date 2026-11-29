import { cached, fetchJson } from "../http";

export interface Candle { time: number; open: number; high: number; low: number; close: number; volume: number }
export interface Series { symbol: string; price: number; prevClose: number; currency?: string; candles: Candle[]; marketState?: string }

interface YahooChart {
  chart: {
    result?: Array<{
      meta: { regularMarketPrice: number; chartPreviousClose?: number; previousClose?: number; currency?: string; symbol: string };
      timestamp?: number[];
      indicators: { quote: Array<{ open: (number | null)[]; high: (number | null)[]; low: (number | null)[]; close: (number | null)[]; volume: (number | null)[] }> };
    }>;
    error?: { description: string } | null;
  };
}

const HOSTS = ["https://query1.finance.yahoo.com", "https://query2.finance.yahoo.com"];

export const INTERVALS = ["1m", "5m", "15m", "30m", "60m", "1d", "1wk", "1mo"] as const;
export type Interval = (typeof INTERVALS)[number];

const DEFAULT_RANGE: Record<Interval, string> = {
  "1m": "1d", "5m": "5d", "15m": "1mo", "30m": "1mo", "60m": "3mo", "1d": "2y", "1wk": "10y", "1mo": "max",
};

export async function getSeries(symbol: string, interval: Interval = "1d", range?: string): Promise<Series> {
  const r = range || DEFAULT_RANGE[interval];
  const ttl = interval === "1m" || interval === "5m" ? 15 : interval.endsWith("m") ? 60 : 300;
  return cached(`y:${symbol}:${interval}:${r}`, ttl, async () => {
    let lastErr: unknown;
    for (const host of HOSTS) {
      try {
        const url = `${host}/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${interval}&range=${r}&includePrePost=false`;
        const data = await fetchJson<YahooChart>(url, ttl);
        const res = data.chart.result?.[0];
        if (!res) throw new Error(data.chart.error?.description || "Réponse Yahoo vide");
        const q = res.indicators.quote[0];
        const ts = res.timestamp || [];
        const candles: Candle[] = [];
        for (let i = 0; i < ts.length; i++) {
          const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i];
          if (o == null || h == null || l == null || c == null) continue;
          candles.push({ time: ts[i], open: o, high: h, low: l, close: c, volume: q.volume[i] ?? 0 });
        }
        return {
          symbol: res.meta.symbol,
          price: res.meta.regularMarketPrice,
          prevClose: res.meta.chartPreviousClose ?? res.meta.previousClose ?? candles.at(-2)?.close ?? res.meta.regularMarketPrice,
          currency: res.meta.currency,
          candles,
        };
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr;
  });
}

export interface Quote { symbol: string; price: number; change: number; changePct: number; spark: number[] }

export async function getQuote(symbol: string): Promise<Quote> {
  const s = await getSeries(symbol, "5m", "1d").catch(() => getSeries(symbol, "1d", "5d"));
  const daily = await getSeries(symbol, "1d", "5d").catch(() => s);
  // Clôture de la veille : dernière bougie journalière complète avant aujourd'hui
  const dc = daily.candles;
  const prev = dc.length >= 2 ? dc[dc.length - 2].close : s.prevClose;
  const price = s.candles.at(-1)?.close ?? s.price;
  return {
    symbol,
    price,
    change: price - prev,
    changePct: prev ? ((price - prev) / prev) * 100 : 0,
    spark: s.candles.slice(-60).map((c) => c.close),
  };
}
