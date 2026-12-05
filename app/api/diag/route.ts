// Diagnostic des sources de données vues depuis le serveur (statut HTTP + extrait).
export const dynamic = "force-dynamic";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
const PROBES: Record<string, string> = {
  yahoo1: "https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=15m&range=5d",
  yahoo2: "https://query2.finance.yahoo.com/v8/finance/chart/GC=F?interval=15m&range=5d",
  stooqDaily: "https://stooq.com/q/d/l/?s=xauusd&i=d",
  stooqIntra: "https://stooq.com/q/d/l/?s=xauusd&i=5",
  stooqQuote: "https://stooq.com/q/l/?s=xauusd+^spx+eurusd&f=sd2t2ohlcp&h&e=csv",
  kraken: "https://api.kraken.com/0/public/OHLC?pair=EURUSD&interval=15",
  krakenPaxg: "https://api.kraken.com/0/public/OHLC?pair=PAXGUSD&interval=15",
  binance: "https://api.binance.com/api/v3/klines?symbol=PAXGUSDT&interval=15m&limit=5",
  binanceVision: "https://data-api.binance.vision/api/v3/klines?symbol=PAXGUSDT&interval=15m&limit=5",
  cnbcQuote: "https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=.SPX%7C.NDX%7C%40GC.1%7CEUR%3D&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json&events=1",
  cnbcChart: "https://ts-api.cnbc.com/harmony/app/charts/5D.json?symbol=.SPX",
  cnbcChart1Y: "https://ts-api.cnbc.com/harmony/app/charts/1Y.json?symbol=%40GC.1",
  fredCsv: "https://fred.stlouisfed.org/graph/fredgraph.csv?id=CPIAUCSL",
  cboe: "https://cdn.cboe.com/api/global/delayed_quotes/options/SPY.json",
  cftc: "https://publicreporting.cftc.gov/resource/6dca-aqww.json?$limit=1",
  ff: "https://nfs.faireconomy.media/ff_calendar_thisweek.json",
  trump: "https://trumpstruth.org/feed",
  fredAlt: "https://fred.stlouisfed.org/graph/fredgraph.csv?id=PAYEMS&cosd=2020-01-01",
  dbn: "https://api.db.nomics.world/v22/series/BLS/cu/CUSR0000SA0?observations=1&format=json",
  cboeSpx: "https://cdn.cboe.com/api/global/delayed_quotes/options/_SPX.json",
};
async function cnbc(sym: string, range: string) {
  const r = await fetch(`https://ts-api.cnbc.com/harmony/app/charts/${range}.json?symbol=${encodeURIComponent(sym)}`, { headers: { "User-Agent": UA }, cache: "no-store" });
  const d = await r.json();
  const b = d.barData?.priceBars ?? [];
  return { status: r.status, n: b.length, first: b[0]?.tradeTime, second: b[1]?.tradeTime, last: b.at(-1)?.tradeTime, lastClose: b.at(-1)?.close, keys: Object.keys(d.barData ?? {}) };
}
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  if (sp.get("cnbc")) {
    const sym = sp.get("cnbc")!;
    const ranges = ["1D", "5D", "1M", "3M", "6M", "YTD", "1Y", "5Y", "ALL"];
    const res = await Promise.all(ranges.map((r) => cnbc(sym, r).catch((e) => ({ error: String(e) }))));
    return Response.json(Object.fromEntries(ranges.map((r, i) => [r, res[i]])));
  }
  if (sp.get("macro")) {
    const t: Record<string, unknown> = {};
    const tries: [string, string, RequestInit][] = [
      ["fredNoUA", "https://fred.stlouisfed.org/graph/fredgraph.csv?id=UNRATE", {}],
      ["fredCurl", "https://fred.stlouisfed.org/graph/fredgraph.csv?id=UNRATE", { headers: { "User-Agent": "curl/8.5.0", Accept: "*/*" } }],
      ["fredTxt", "https://fred.stlouisfed.org/data/UNRATE.txt", { headers: { "User-Agent": UA } }],
      ["blsV1", "https://api.bls.gov/publicAPI/v1/timeseries/data/LNS14000000", { headers: { "User-Agent": UA } }],
      ["blsV2", "https://api.bls.gov/publicAPI/v2/timeseries/data/LNS14000000", { headers: { "User-Agent": UA } }],
    ];
    for (const [k, u, init] of tries) {
      try { const r = await fetch(u, { ...init, cache: "no-store", signal: AbortSignal.timeout(9000) }); const x = await r.text(); t[k] = { status: r.status, head: x.slice(0, 200) }; }
      catch (e) { const err = e as Error & { cause?: { code?: string } }; t[k] = { error: err.cause?.code || err.message }; }
    }
    return Response.json(t);
  }
  if (sp.get("check")) {
    const { getSeries, getQuotes } = await import("@/lib/sources/prices");
    const { INSTRUMENTS } = await import("@/lib/instruments");
    const ivs = ["5m", "60m", "1d", "1wk"] as const;
    const q = await getQuotes(INSTRUMENTS.map((i) => i.yahoo)).catch((e) => ({ err: String(e) }));
    const rows = await Promise.all(INSTRUMENTS.map(async (i) => [i.id, Object.fromEntries(await Promise.all(ivs.map(async (iv) => {
      try { const s = await getSeries(i.yahoo, iv); return [iv, `${s.source} ${s.candles.length} ${s.price}`]; } catch (e) { return [iv, "ERR " + (e as Error).message.slice(0, 80)]; }
    })))]));
    return Response.json({ quotes: Object.fromEntries(Object.entries(q).map(([k, v]) => [k, typeof v === "string" ? v : (v as { price: number; changePct: number }).price + " " + (v as { changePct: number }).changePct.toFixed(2) + "%"])), series: Object.fromEntries(rows) });
  }
  if (sp.get("cboe")) {
    const out: Record<string, unknown> = {};
    for (const [k, h] of Object.entries<Record<string, string>>({ plain: {}, lang: { Accept: "application/json, text/plain, */*", "Accept-Language": "en-US,en;q=0.9" } })) {
      const r = await fetch("https://cdn.cboe.com/api/global/delayed_quotes/options/SPY.json", { headers: { "User-Agent": UA, ...h }, cache: "no-store" });
      out[k] = r.status;
    }
    return Response.json(out);
  }
  const out = await Promise.all(Object.entries(PROBES).map(async ([k, url]) => {
    const t0 = Date.now();
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "*/*" }, signal: AbortSignal.timeout(9000), cache: "no-store" });
      const txt = await r.text();
      return [k, { status: r.status, ms: Date.now() - t0, len: txt.length, head: txt.slice(0, 160) }];
    } catch (e) {
      const err = e as Error & { cause?: { code?: string } };
      return [k, { status: 0, ms: Date.now() - t0, error: err.cause?.code || err.message }];
    }
  }));
  return Response.json({ region: process.env.VERCEL_REGION ?? null, at: new Date().toISOString(), probes: Object.fromEntries(out) });
}
