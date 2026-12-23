"use client";
// Fournisseur de données Vela pour les instruments de l'Olin Terminal (indices, FX,
// matières premières, taux) : il lit /api/candles (Yahoo + repli Twelve Data).
// La crypto passe par le fournisseur Binance intégré à Vela (temps réel natif).
import { DataUnavailableError, type DataProvider, type OHLCV, type SymbolDescriptor, type SymbolInfo } from "@luxalgo/vela";
import { INSTRUMENTS, BY_ID, type AssetClass } from "@/lib/instruments";

const base = process.env.NEXT_PUBLIC_BASE_PATH || "";
const DAY = 86_400_000;

// Intervalles servis par la source, en minutes (D = 1440, W = 10080, M = 43200).
const SOURCES = [
  { min: 1, iv: "1m", range: "5d" },
  { min: 5, iv: "5m", range: "1mo" },
  { min: 15, iv: "15m", range: "1mo" },
  { min: 30, iv: "30m", range: "1mo" },
  { min: 60, iv: "60m", range: "1y" },
  { min: 240, iv: "4h", range: "1y" },
  { min: 1440, iv: "1d", range: "20y" },
  { min: 10080, iv: "1wk", range: "max" },
  { min: 43200, iv: "1mo", range: "max" },
] as const;

/** Convertit un intervalle Vela ('1', '60', '240', 'D', '1D', 'W', 'M', '15m', '1h'…) en minutes. */
export function toMinutes(tf: string): number | null {
  const s = String(tf).trim();
  const m = s.match(/^(\d*)\s*([a-zA-Z]*)$/);
  if (!m) return null;
  const n = m[1] ? Number(m[1]) : 1;
  const u = m[2];
  if (u === "" ) return n; // nombre nu = minutes
  if (u === "m") return n; // alias '15m'
  if (u === "h" || u === "H") return n * 60;
  if (u === "D" || u === "d") return n * 1440;
  if (u === "W" || u === "w") return n * 10080;
  if (u === "M") return n * 43200; // M = mois chez Vela
  return null;
}

type Raw = { candles: { time: number; open: number; high: number; low: number; close: number; volume: number }[]; gmtoffset?: number; currency?: string };
const memo = new Map<string, { at: number; p: Promise<OHLCV[]> }>();

let quotes: { at: number; p: Promise<{ id: string; price: number }[]> } | null = null;
/** Dernier prix de la liste de marchés, relu au plus toutes les 5 secondes */
async function quoteOf(id: string): Promise<number | undefined> {
  if (!quotes || Date.now() - quotes.at > 5000) quotes = { at: Date.now(), p: fetch(`${base}/api/quotes`, { signal: AbortSignal.timeout(4000) }).then((r) => (r.ok ? r.json() : [])).catch(() => []) };
  return (await quotes.p).find((q) => q.id === id)?.price;
}

async function load(id: string, src: (typeof SOURCES)[number]): Promise<OHLCV[]> {
  const key = `${id}:${src.iv}`;
  const ttl = src.min < 60 ? 15_000 : src.min < 1440 ? 60_000 : 300_000;
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.p;
  const p = (async () => {
    let last: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        // 2e tentative : plage par défaut du serveur (plus courte, plus sûre). 10 s max par essai.
        const rq = attempt === 0 ? `&range=${src.range}` : "";
        const r = await fetch(`${base}/api/candles?id=${encodeURIComponent(id)}&interval=${src.iv}${rq}`, { signal: AbortSignal.timeout(10_000) });
        const d = (await r.json()) as Raw & { error?: string };
        if (!r.ok) throw new Error(d.error || `Erreur ${r.status}`);
        const off = (d.gmtoffset ?? 0) * 1000;
        const bars: OHLCV[] = d.candles.map((c) => {
          let t = c.time * 1000;
          // Barres journalières et plus : ouverture à 00:00 UTC du jour de cotation local.
          if (src.min >= 1440) t = Math.floor((t + off) / DAY) * DAY;
          return { time: t, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume };
        });
        bars.sort((a, b) => a.time - b.time);
        if (!bars.length) throw new Error("Aucune donnée");
        // La dernière bougie suit la cotation de la liste de marchés : un seul prix à l'écran
        const price = await quoteOf(id);
        if (price) {
          const b = bars[bars.length - 1];
          b.close = price; b.high = Math.max(b.high, price); b.low = Math.min(b.low, price);
        }
        return bars.filter((b, i) => i === 0 || b.time !== bars[i - 1].time);
      } catch (e) {
        last = e;
        await new Promise((res) => setTimeout(res, 400));
      }
    }
    // Secours temps réel : équivalent coté sur Binance (ex. PAXG ≈ once d'or).
    const proxy = PROXY[id];
    if (proxy) {
      try {
        const bars = await binanceKlines(proxy.symbol, src.min);
        window.dispatchEvent(new CustomEvent("olin-data-proxy", { detail: { id, label: proxy.label } }));
        return bars;
      } catch {}
    }
    memo.delete(key);
    // Prévient la page pour afficher un message clair au lieu d'un graphique vide.
    window.dispatchEvent(new CustomEvent("olin-data-error", { detail: { id, message: last instanceof Error ? last.message : String(last) } }));
    throw last;
  })();
  memo.set(key, { at: Date.now(), p });
  return p;
}

const PROXY: Record<string, { symbol: string; label: string }> = {
  XAUUSD: { symbol: "PAXGUSDT", label: "PAXG/USDT (Binance), adossé à l'once d'or" },
  EURUSD: { symbol: "EURUSDT", label: "EUR/USDT (Binance)" },
};
const BN_IV: Record<number, string> = { 1: "1m", 5: "5m", 15: "15m", 30: "30m", 60: "1h", 1440: "1d", 10080: "1w", 43200: "1M" };
async function binanceKlines(symbol: string, min: number): Promise<OHLCV[]> {
  const iv = BN_IV[min];
  if (!iv) throw new Error("intervalle non servi");
  const r = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${symbol}&interval=${iv}&limit=1000`, { signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`Binance ${r.status}`);
  const rows = (await r.json()) as [number, string, string, string, string, string][];
  return rows.map((k) => ({ time: k[0], open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5] }));
}

/** Regroupe des barres de base en barres de `min` minutes (ex. 60 → 240). */
function aggregate(bars: OHLCV[], min: number): OHLCV[] {
  const span = min * 60_000;
  const out: OHLCV[] = [];
  for (const b of bars) {
    const t = Math.floor(b.time / span) * span;
    const cur = out[out.length - 1];
    if (cur && cur.time === t) {
      cur.high = Math.max(cur.high, b.high);
      cur.low = Math.min(cur.low, b.low);
      cur.close = b.close;
      cur.volume = (cur.volume ?? 0) + (b.volume ?? 0);
    } else out.push({ ...b, time: t });
  }
  return out;
}

const TYPE: Record<AssetClass, string> = { fx: "forex", index: "index", commodity: "commodity", crypto: "crypto", rates: "bond" };

export const olinProvider: DataProvider = {
  async getBars(ticker, timeframe, range) {
    const id = ticker.replace(/^OLIN:/i, "").toUpperCase();
    if (!BY_ID[id]) return [];
    const min = toMinutes(timeframe);
    if (!min) return [];
    // La source exacte si elle existe, sinon la plus fine qui divise l'intervalle demandé.
    const exact = SOURCES.find((s) => s.min === min);
    const src = exact ?? [...SOURCES].reverse().find((s) => s.min < min && min % s.min === 0 && s.min < 1440);
    if (!src) return [];
    let bars: OHLCV[];
    try {
      bars = await load(id, src);
    } catch (e) {
      // Intraday indisponible (source limitée) : on bascule le graphique en journalier.
      if (src.min < 1440) throw new DataUnavailableError({ reason: "timeframe", finest: "1D", default: "1D" });
      throw e;
    }
    if (!exact) bars = aggregate(bars, min);
    // Fenêtre demandée (historique profond par pages : vide = fin de l'historique).
    if (range.to != null) bars = bars.filter((b) => b.time <= range.to!);
    if (range.from != null) bars = bars.filter((b) => b.time >= range.from!);
    if (range.limit != null && bars.length > range.limit) bars = bars.slice(-range.limit);
    return bars.map((b) => ({ ...b }));
  },

  async listSymbols(): Promise<SymbolDescriptor[]> {
    return INSTRUMENTS.filter((i) => i.cls !== "crypto").map((i) => ({ ticker: i.id, description: i.name, type: TYPE[i.cls], prefix: "OLIN" }));
  },

  async getSymbolInfo(ticker): Promise<SymbolInfo> {
    const ins = BY_ID[ticker.replace(/^OLIN:/i, "").toUpperCase()];
    return {
      ticker,
      description: ins?.name ?? ticker,
      type: ins ? TYPE[ins.cls] : "index",
      mintick: ins ? 10 ** -ins.digits : 0.01,
      timeframes: { finest: "1", list: ["1", "5", "15", "30", "60", "120", "240", "1D", "W", "1M"] },
      volume: !!ins && (ins.cls === "commodity" || ins.cls === "index") && ins.id !== "VIX",
    } as SymbolInfo;
  },
};
