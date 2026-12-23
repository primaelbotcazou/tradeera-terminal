import { cached, fetchJson } from "../http";

// Chaînes d'options, trois sources gratuites sans clé :
//   1. Deribit pour le bitcoin et l'ether : en direct, première bourse d'options crypto
//   2. CBOE pour les actifs américains (différé de 15 minutes)
//   3. Nasdaq si le CBOE refuse l'accès au serveur : prix, volumes et positions ; volatilité et gamma recalculés ici
// À partir de la chaîne : flux inhabituel, ratio put/call, exposition gamma des teneurs de marché (GEX), max pain.

export const OPTION_UNDERLYINGS: { id: string; name: string; cboe?: string; nasdaq?: "etf" | "stocks" | "index"; deribit?: string }[] = [
  { id: "BTC", deribit: "BTC", name: "Bitcoin (Deribit)" },
  { id: "ETH", deribit: "ETH", name: "Ethereum (Deribit)" },
  { id: "SPX", cboe: "_SPX", nasdaq: "index", name: "S&P 500 (indice)" },
  { id: "SPY", cboe: "SPY", nasdaq: "etf", name: "S&P 500 (SPY)" },
  { id: "NDX", cboe: "_NDX", nasdaq: "index", name: "Nasdaq 100 (indice)" },
  { id: "QQQ", cboe: "QQQ", nasdaq: "etf", name: "Nasdaq 100 (QQQ)" },
  { id: "IWM", cboe: "IWM", nasdaq: "etf", name: "Russell 2000 (IWM)" },
  { id: "VIX", cboe: "_VIX", nasdaq: "index", name: "VIX" },
  { id: "GLD", cboe: "GLD", nasdaq: "etf", name: "Or (GLD)" },
  { id: "SLV", cboe: "SLV", nasdaq: "etf", name: "Argent (SLV)" },
  { id: "USO", cboe: "USO", nasdaq: "etf", name: "Pétrole (USO)" },
  { id: "TLT", cboe: "TLT", nasdaq: "etf", name: "Obligations US 20 ans (TLT)" },
  { id: "FXE", cboe: "FXE", nasdaq: "etf", name: "Euro (FXE)" },
  { id: "UUP", cboe: "UUP", nasdaq: "etf", name: "Dollar (UUP)" },
  { id: "IBIT", cboe: "IBIT", nasdaq: "etf", name: "Bitcoin (IBIT)" },
  { id: "NVDA", cboe: "NVDA", nasdaq: "stocks", name: "Nvidia" },
  { id: "TSLA", cboe: "TSLA", nasdaq: "stocks", name: "Tesla" },
  { id: "AAPL", cboe: "AAPL", nasdaq: "stocks", name: "Apple" },
];

interface RawOption {
  option: string; bid: number; ask: number; iv: number; open_interest: number; volume: number;
  delta: number; gamma: number; last_trade_price: number; last_trade_time?: string | null;
}
interface RawChain { timestamp?: string; data: { current_price: number; close?: number; iv30?: number; options: RawOption[] } }

export interface FlowRow {
  contract: string; expiry: string; type: "C" | "P"; strike: number; volume: number; oi: number; last: number;
  premium: number; iv: number; delta: number; side: "Achat" | "Vente" | "Milieu"; sentiment: "Haussier" | "Baissier" | "Neutre"; ratio: number; dte: number;
}

export interface OptionsSummary {
  id: string; name: string; source: string; delay: string; spot: number; asOf: string; iv30?: number;
  pcVolume: number; pcOI: number; callVolume: number; putVolume: number; callPremium: number; putPremium: number;
  totalGex: number; // en $ par mouvement de 1 %
  gammaFlip: number | null; callWall: number | null; putWall: number | null; maxPain: number | null; maxPainExpiry: string | null;
  gexByStrike: { strike: number; call: number; put: number }[];
  byExpiry: { expiry: string; call: number; put: number }[];
  flow: FlowRow[];
}

/** Une option, quelle que soit la source. Prix en dollars, volatilité en fraction (0,2 = 20 %). */
interface Row { contract: string; expiry: string; dte: number; type: "C" | "P"; strike: number; bid: number; ask: number; last: number; volume: number; oi: number; iv: number; gamma: number; delta: number }
interface Chain { spot: number; asOf: string; iv30?: number; source: string; delay: string; rows: Row[]; /** Taille d'un contrat */ size: number; /** Écart au prix affiché sur le graphique des strikes */ width: number; minVolume: number; /** Prime à partir de laquelle un échange est signalé, en dollars */ minPremium: number }

// --- Black-Scholes : volatilité implicite et grecques quand la source ne les donne pas -------
const RATE = 0.04, YEAR = 365 * 864e5;
const cdf = (x: number) => {
  const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = Math.exp((-x * x) / 2) / Math.sqrt(2 * Math.PI);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x > 0 ? 1 - p : p;
};
function greeks(S: number, K: number, T: number, iv: number, type: "C" | "P", r = RATE) {
  if (!(iv > 0) || !(T > 0) || !(S > 0)) return { price: 0, gamma: 0, delta: 0 };
  const sq = iv * Math.sqrt(T), d1 = (Math.log(S / K) + (r + (iv * iv) / 2) * T) / sq, d2 = d1 - sq, df = Math.exp(-r * T);
  const call = S * cdf(d1) - K * df * cdf(d2);
  return { price: type === "C" ? call : call - S + K * df, gamma: Math.exp((-d1 * d1) / 2) / Math.sqrt(2 * Math.PI) / (S * sq), delta: type === "C" ? cdf(d1) : cdf(d1) - 1 };
}
function impliedVol(S: number, K: number, T: number, price: number, type: "C" | "P"): number {
  const floor = Math.max(0, type === "C" ? S - K : K - S);
  if (!(price > floor + 0.005) || !(T > 0)) return 0;
  let lo = 0.01, hi = 4;
  if (greeks(S, K, T, hi, type).price < price) return 0;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (greeks(S, K, T, m, type).price < price) lo = m; else hi = m; }
  return (lo + hi) / 2;
}
const daysTo = (close: number) => Math.max(0, Math.round((close - Date.now()) / 864e5));

// --- Sources ---------------------------------------------------------------------------------
const RE = /^([A-Z]+\d?)(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/;
async function fromCboe(symbol: string): Promise<Chain> {
  const raw = await fetchJson<RawChain>(`https://cdn.cboe.com/api/global/delayed_quotes/options/${symbol}.json`, 300, 12000);
  const rows = raw.data.options.flatMap((o): Row[] => {
    const m = o.option.match(RE);
    if (!m) return [];
    const expiry = `20${m[2]}-${m[3]}-${m[4]}`;
    return [{ contract: o.option, expiry, dte: daysTo(Date.parse(`${expiry}T21:00:00Z`)), type: m[5] as "C" | "P", strike: Number(m[6]) / 1000,
      bid: o.bid, ask: o.ask, last: o.last_trade_price, volume: o.volume, oi: o.open_interest, iv: o.iv, gamma: o.gamma, delta: o.delta }];
  });
  return { spot: raw.data.current_price || raw.data.close || 0, asOf: raw.timestamp || new Date().toISOString(), iv30: raw.data.iv30, source: "CBOE", delay: "différé de 15 min", rows, size: 100, width: 0.12, minVolume: 100, minPremium: 1_000_000 };
}

type NasdaqRow = Record<string, string | null>;
async function fromNasdaq(id: string, cls: string): Promise<Chain> {
  const d = await fetchJson<{ data?: { lastTrade?: string; table?: { rows?: NasdaqRow[] } } }>(
    `https://api.nasdaq.com/api/quote/${id}/option-chain?assetclass=${cls}&limit=5000&fromdate=all&todate=undefined&excode=oprac&callput=callput&money=all&type=all`, 300, 15000);
  const last = d.data?.lastTrade ?? "", n = (v: string | null | undefined) => Number(String(v ?? "").replace(/[$,]/g, "")) || 0;
  const spot = n(last.match(/\$([\d.,]+)/)?.[1]);
  if (!spot || !d.data?.table?.rows?.length) throw new Error("Nasdaq : chaîne d'options vide");
  const rows: Row[] = [];
  let expiry = "";
  for (const r of d.data.table.rows) {
    if (r.expirygroup) { const t = Date.parse(`${r.expirygroup} UTC`); expiry = isFinite(t) ? new Date(t).toISOString().slice(0, 10) : ""; continue; }
    const strike = n(r.strike), close = Date.parse(`${expiry}T21:00:00Z`), T = (close - Date.now()) / YEAR;
    if (!strike || !(T > 0)) continue;
    for (const type of ["C", "P"] as const) {
      const k = type.toLowerCase(), bid = n(r[`${k}_Bid`]), ask = n(r[`${k}_Ask`]), px = n(r[`${k}_Last`]);
      const iv = impliedVol(spot, strike, T, bid && ask ? (bid + ask) / 2 : px, type), g = greeks(spot, strike, T, iv, type);
      rows.push({ contract: `${id}-${expiry}-${type}${strike}`, expiry, dte: daysTo(close), type, strike, bid, ask, last: px, volume: n(r[`${k}_Volume`]), oi: n(r[`${k}_Openinterest`]), iv, gamma: g.gamma, delta: g.delta });
    }
  }
  const day = Date.parse(`${last.match(/AS OF ([^)]+)\)/)?.[1] ?? ""} UTC`);
  return { spot, asOf: isFinite(day) ? new Date(day + 21 * 36e5).toISOString() : new Date().toISOString(), source: "Nasdaq", delay: "dernière séance", rows, size: 100, width: 0.12, minVolume: 100, minPremium: 1_000_000 };
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
interface DeribitRow { instrument_name: string; underlying_price: number; mark_iv: number; mark_price: number; bid_price: number | null; ask_price: number | null; last: number | null; volume: number; open_interest: number }
async function fromDeribit(ccy: string): Promise<Chain> {
  const d = await fetchJson<{ result: DeribitRow[]; usOut?: number }>(`https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=${ccy}&kind=option`, 60, 12000);
  const spotRow = await fetchJson<{ result: { index_price: number } }>(`https://www.deribit.com/api/v2/public/get_index_price?index_name=${ccy.toLowerCase()}_usd`, 60, 8000).catch(() => null);
  const spot = spotRow?.result.index_price ?? d.result[0]?.underlying_price ?? 0;
  const rows = d.result.flatMap((o): Row[] => {
    const m = o.instrument_name.match(/^\w+-(\d{1,2})([A-Z]{3})(\d{2})-(\d+)-([CP])$/);
    if (!m) return [];
    const expiry = `20${m[3]}-${String(MONTHS.indexOf(m[2]) + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    const close = Date.parse(`${expiry}T08:00:00Z`), type = m[5] as "C" | "P", strike = Number(m[4]), S = o.underlying_price, iv = o.mark_iv / 100;
    // Les primes Deribit sont cotées en crypto : on les ramène en dollars
    const g = greeks(S, strike, (close - Date.now()) / YEAR, iv, type, 0);
    return [{ contract: o.instrument_name, expiry, dte: daysTo(close), type, strike, bid: (o.bid_price ?? 0) * S, ask: (o.ask_price ?? 0) * S, last: (o.last ?? o.mark_price) * S, volume: o.volume, oi: o.open_interest, iv, gamma: g.gamma, delta: g.delta }];
  });
  if (!spot || !rows.length) throw new Error("Deribit : chaîne d'options vide");
  return { spot, asOf: new Date(d.usOut ? d.usOut / 1000 : Date.now()).toISOString(), source: "Deribit", delay: "en direct", rows, size: 1, width: 0.35, minVolume: 1, minPremium: 50_000 };
}

/** Volatilité implicite à la monnaie de l'échéance la plus proche de 30 jours, en % */
function atmIv(c: Chain): number | undefined {
  const live = c.rows.filter((r) => r.iv > 0 && r.dte > 3);
  if (!live.length) return undefined;
  const dte = live.reduce((b, r) => (Math.abs(r.dte - 30) < Math.abs(b - 30) ? r.dte : b), live[0].dte);
  const near = live.filter((r) => r.dte === dte).sort((a, b) => Math.abs(a.strike - c.spot) - Math.abs(b.strike - c.spot)).slice(0, 4);
  return (near.reduce((s, r) => s + r.iv, 0) / near.length) * 100;
}

export async function getOptions(id: string): Promise<OptionsSummary> {
  const u = OPTION_UNDERLYINGS.find((x) => x.id === id);
  if (!u) throw new Error(`Sous-jacent inconnu : ${id}`);
  return cached(`opt:${id}`, u.deribit ? 60 : 300, async () => {
    const c = u.deribit ? await fromDeribit(u.deribit)
      : await fromCboe(u.cboe!).catch((e: Error) => fromNasdaq(id, u.nasdaq!).catch((n: Error) => { throw new Error(`Chaîne d'options indisponible (${e.message} ; ${n.message})`); }));
    const { spot, rows, size } = c;
    const today = new Date();

    let callVolume = 0, putVolume = 0, callOI = 0, putOI = 0, callPremium = 0, putPremium = 0;
    const gex = new Map<number, { call: number; put: number }>();
    const exp = new Map<string, { call: number; put: number }>();
    for (const r of rows) {
      const mid = r.bid && r.ask ? (r.bid + r.ask) / 2 : r.last || 0;
      const prem = r.volume * mid * size;
      if (r.type === "C") { callVolume += r.volume; callOI += r.oi; callPremium += prem; }
      else { putVolume += r.volume; putOI += r.oi; putPremium += prem; }
      // GEX : convention habituelle, teneurs de marché longs les calls, courts les puts
      const g = (r.gamma || 0) * r.oi * size * spot * spot * 0.01;
      const cur = gex.get(r.strike) || { call: 0, put: 0 };
      if (r.type === "C") cur.call += g; else cur.put -= g;
      gex.set(r.strike, cur);
      const e = exp.get(r.expiry) || { call: 0, put: 0 };
      if (r.type === "C") e.call += r.volume; else e.put += r.volume;
      exp.set(r.expiry, e);
    }

    const strikes = [...gex.entries()].sort((a, b) => a[0] - b[0]);
    const near = strikes.filter(([k]) => Math.abs(k / spot - 1) < c.width);
    const gexByStrike = near.map(([strike, v]) => ({ strike, call: v.call, put: v.put }));
    const totalGex = strikes.reduce((s, [, v]) => s + v.call + v.put, 0);
    let gammaFlip: number | null = null, cum = 0;
    for (const [k, v] of near) { const prev = cum; cum += v.call + v.put; if (prev < 0 && cum >= 0) gammaFlip = k; }
    const callWall = near.length ? near.reduce((b, x) => (x[1].call > b[1].call ? x : b))[0] : null;
    const putWall = near.length ? near.reduce((b, x) => (x[1].put < b[1].put ? x : b))[0] : null;

    // Max pain sur la prochaine échéance significative
    const expiries = [...exp.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    const target = expiries.find(([e, v]) => e >= today.toISOString().slice(0, 10) && v.call + v.put > 0)?.[0] ?? null;
    let maxPain: number | null = null;
    if (target) {
      const chain = rows.filter((r) => r.expiry === target);
      const ks = [...new Set(chain.map((r) => r.strike))].sort((a, b) => a - b);
      let best = Infinity;
      for (const k of ks) {
        let pain = 0;
        for (const r of chain) pain += r.oi * (r.type === "C" ? Math.max(0, k - r.strike) : Math.max(0, r.strike - k));
        if (pain < best) { best = pain; maxPain = k; }
      }
    }

    const flow: FlowRow[] = rows
      .filter((r) => r.volume >= c.minVolume)
      .map((r) => {
        const mid = r.bid && r.ask ? (r.bid + r.ask) / 2 : r.last;
        const last = r.last || mid;
        const side: FlowRow["side"] = r.ask && last >= r.ask - (r.ask - r.bid) * 0.25 ? "Achat" : r.bid && last <= r.bid + (r.ask - r.bid) * 0.25 ? "Vente" : "Milieu";
        const bullish = (r.type === "C" && side === "Achat") || (r.type === "P" && side === "Vente");
        const bearish = (r.type === "P" && side === "Achat") || (r.type === "C" && side === "Vente");
        return {
          contract: r.contract, expiry: r.expiry, type: r.type, strike: r.strike, volume: r.volume, oi: r.oi, last,
          premium: r.volume * last * size, iv: r.iv, delta: r.delta, side,
          sentiment: (bullish ? "Haussier" : bearish ? "Baissier" : "Neutre") as FlowRow["sentiment"],
          ratio: r.oi ? r.volume / r.oi : r.volume, dte: r.dte,
        };
      })
      .filter((r) => r.ratio >= 1 || r.premium >= c.minPremium)
      .sort((a, b) => b.premium - a.premium)
      .slice(0, 60);

    return {
      id, name: u.name, spot, source: c.source, delay: c.delay, asOf: c.asOf, iv30: c.iv30 || atmIv(c),
      pcVolume: callVolume ? putVolume / callVolume : 0, pcOI: callOI ? putOI / callOI : 0,
      callVolume, putVolume, callPremium, putPremium, totalGex, gammaFlip, callWall, putWall, maxPain, maxPainExpiry: target,
      gexByStrike, byExpiry: expiries.slice(0, 14).map(([expiry, v]) => ({ expiry, ...v })), flow,
    };
  });
}
