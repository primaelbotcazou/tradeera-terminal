import { cached, fetchJson } from "../http";

// Chaînes d'options complètes publiées gratuitement par le CBOE (différé de 15 minutes, sans clé).
// À partir de la chaîne : flux inhabituel, ratio put/call, exposition gamma des teneurs de marché (GEX), max pain.

export const OPTION_UNDERLYINGS = [
  { id: "SPX", cboe: "_SPX", name: "S&P 500 (indice)" },
  { id: "SPY", cboe: "SPY", name: "S&P 500 (SPY)" },
  { id: "NDX", cboe: "_NDX", name: "Nasdaq 100 (indice)" },
  { id: "QQQ", cboe: "QQQ", name: "Nasdaq 100 (QQQ)" },
  { id: "IWM", cboe: "IWM", name: "Russell 2000 (IWM)" },
  { id: "VIX", cboe: "_VIX", name: "VIX" },
  { id: "GLD", cboe: "GLD", name: "Or (GLD)" },
  { id: "SLV", cboe: "SLV", name: "Argent (SLV)" },
  { id: "USO", cboe: "USO", name: "Pétrole (USO)" },
  { id: "TLT", cboe: "TLT", name: "Obligations US 20 ans (TLT)" },
  { id: "FXE", cboe: "FXE", name: "Euro (FXE)" },
  { id: "UUP", cboe: "UUP", name: "Dollar (UUP)" },
  { id: "IBIT", cboe: "IBIT", name: "Bitcoin (IBIT)" },
  { id: "NVDA", cboe: "NVDA", name: "Nvidia" },
  { id: "TSLA", cboe: "TSLA", name: "Tesla" },
  { id: "AAPL", cboe: "AAPL", name: "Apple" },
] as const;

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
  id: string; name: string; spot: number; asOf: string; iv30?: number;
  pcVolume: number; pcOI: number; callVolume: number; putVolume: number; callPremium: number; putPremium: number;
  totalGex: number; // en $ par mouvement de 1 %
  gammaFlip: number | null; callWall: number | null; putWall: number | null; maxPain: number | null; maxPainExpiry: string | null;
  gexByStrike: { strike: number; call: number; put: number }[];
  byExpiry: { expiry: string; call: number; put: number }[];
  flow: FlowRow[];
}

const RE = /^([A-Z]+\d?)(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/;

export async function getOptions(id: string): Promise<OptionsSummary> {
  const u = OPTION_UNDERLYINGS.find((x) => x.id === id);
  if (!u) throw new Error(`Sous-jacent inconnu : ${id}`);
  return cached(`opt:${id}`, 300, async () => {
    const raw = await fetchJson<RawChain>(`https://cdn.cboe.com/api/global/delayed_quotes/options/${u.cboe}.json`, 300, 25000);
    const spot = raw.data.current_price || raw.data.close || 0;
    const today = new Date();
    const rows = raw.data.options.flatMap((o) => {
      const m = o.option.match(RE);
      if (!m) return [];
      const expiry = `20${m[2]}-${m[3]}-${m[4]}`;
      const dte = Math.max(0, Math.round((new Date(expiry + "T21:00:00Z").getTime() - today.getTime()) / 864e5));
      return [{ ...o, expiry, dte, type: m[5] as "C" | "P", strike: Number(m[6]) / 1000 }];
    });

    let callVolume = 0, putVolume = 0, callOI = 0, putOI = 0, callPremium = 0, putPremium = 0;
    const gex = new Map<number, { call: number; put: number }>();
    const exp = new Map<string, { call: number; put: number }>();
    for (const r of rows) {
      const mid = r.bid && r.ask ? (r.bid + r.ask) / 2 : r.last_trade_price || 0;
      const prem = r.volume * mid * 100;
      if (r.type === "C") { callVolume += r.volume; callOI += r.open_interest; callPremium += prem; }
      else { putVolume += r.volume; putOI += r.open_interest; putPremium += prem; }
      // GEX : convention habituelle, teneurs de marché longs les calls, courts les puts
      const g = (r.gamma || 0) * r.open_interest * 100 * spot * spot * 0.01;
      const cur = gex.get(r.strike) || { call: 0, put: 0 };
      if (r.type === "C") cur.call += g; else cur.put -= g;
      gex.set(r.strike, cur);
      const e = exp.get(r.expiry) || { call: 0, put: 0 };
      if (r.type === "C") e.call += r.volume; else e.put += r.volume;
      exp.set(r.expiry, e);
    }

    const strikes = [...gex.entries()].sort((a, b) => a[0] - b[0]);
    const near = strikes.filter(([k]) => Math.abs(k / spot - 1) < 0.12);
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
        for (const r of chain) pain += r.open_interest * (r.type === "C" ? Math.max(0, k - r.strike) : Math.max(0, r.strike - k));
        if (pain < best) { best = pain; maxPain = k; }
      }
    }

    const flow: FlowRow[] = rows
      .filter((r) => r.volume >= 100)
      .map((r) => {
        const mid = r.bid && r.ask ? (r.bid + r.ask) / 2 : r.last_trade_price;
        const last = r.last_trade_price || mid;
        const side: FlowRow["side"] = r.ask && last >= r.ask - (r.ask - r.bid) * 0.25 ? "Achat" : r.bid && last <= r.bid + (r.ask - r.bid) * 0.25 ? "Vente" : "Milieu";
        const bullish = (r.type === "C" && side === "Achat") || (r.type === "P" && side === "Vente");
        const bearish = (r.type === "P" && side === "Achat") || (r.type === "C" && side === "Vente");
        return {
          contract: r.option, expiry: r.expiry, type: r.type, strike: r.strike, volume: r.volume, oi: r.open_interest, last,
          premium: r.volume * last * 100, iv: r.iv, delta: r.delta, side,
          sentiment: (bullish ? "Haussier" : bearish ? "Baissier" : "Neutre") as FlowRow["sentiment"],
          ratio: r.open_interest ? r.volume / r.open_interest : r.volume, dte: r.dte,
        };
      })
      .filter((r) => r.ratio >= 1 || r.premium >= 1_000_000)
      .sort((a, b) => b.premium - a.premium)
      .slice(0, 60);

    return {
      id, name: u.name, spot, asOf: raw.timestamp || new Date().toISOString(), iv30: raw.data.iv30,
      pcVolume: callVolume ? putVolume / callVolume : 0, pcOI: callOI ? putOI / callOI : 0,
      callVolume, putVolume, callPremium, putPremium, totalGex, gammaFlip, callWall, putWall, maxPain, maxPainExpiry: target,
      gexByStrike, byExpiry: expiries.slice(0, 14).map(([expiry, v]) => ({ expiry, ...v })), flow,
    };
  });
}
