"use client";
// Indicateurs maison de l'Olin Terminal, calculés en TypeScript (aucune licence AGPL).
// Ils apparaissent dans le menu « Indicateurs » de Vela à côté des 70+ études intégrées.
import { registerNativeIndicator, stableSeriesId, type InputValue, type NativeIndicator, type NativeIndicatorContext } from "@luxalgo/vela/plugin";

const base = process.env.NEXT_PUBLIC_BASE_PATH || "";

// Instrument du graphique → marché COT (inverse = la paire cote l'USD en premier).
const COT_MAP: Record<string, { id: string; inverse?: boolean }> = {
  EURUSD: { id: "EUR" }, GBPUSD: { id: "GBP" }, AUDUSD: { id: "AUD" }, NZDUSD: { id: "NZD" },
  USDJPY: { id: "JPY", inverse: true }, USDCHF: { id: "CHF", inverse: true }, USDCAD: { id: "CAD", inverse: true },
  DXY: { id: "DXY" }, XAUUSD: { id: "GOLD" }, XAGUSD: { id: "SILVER" }, COPPER: { id: "COPPER" },
  WTI: { id: "WTI" }, NATGAS: { id: "NATGAS" }, SPX: { id: "ES" }, NDX: { id: "NQ" }, DJI: { id: "YM" },
  VIX: { id: "VIX" }, US10Y: { id: "ZN", inverse: true }, BTCUSD: { id: "BTC" }, BTCUSDT: { id: "BTC" },
};

const cotCache = new Map<string, Promise<{ t: number; net: number }[]>>();
function cotHistory(id: string) {
  if (!cotCache.has(id)) {
    cotCache.set(id, fetch(`${base}/api/cot?id=${id}`).then(async (r) => {
      if (!r.ok) throw new Error("COT indisponible");
      const d = (await r.json()) as { history: { date: string; specNet: number }[] };
      // On applique le rapport à partir de sa publication, pas de sa date d'arrêté : trois jours plus tard
      // jusqu'au 8 décembre 2026, deux jours depuis (rapports du mercredi et du vendredi).
      return d.history.map((h) => ({ t: Date.parse(h.date) + (h.date > "2026-12-08" ? 2 : 3) * 86_400_000, net: h.specNet }));
    }).catch((e) => { cotCache.delete(id); throw e; }));
  }
  return cotCache.get(id)!;
}

const sid = (type: string, title: string, kind = "line", ordinal = 0) => stableSeriesId({ instanceId: type, kind: kind as "line", title, ordinal });

// --- COT Index : position nette des spéculateurs dans sa fourchette sur N semaines (0-100)
registerNativeIndicator({
  type: "olin.cot-index",
  title: "Olin · COT Index",
  paneHint: "new",
  overlay: false,
  multiInstance: true,
  waitsForHistory: true,
  inputsSchema: () => [{ key: "weeks", title: "Fenêtre (semaines)", type: "int", defval: 156, min: 26, max: 520 }],
  defaultInputs: () => ({ weeks: 156 }),
  create: (): NativeIndicator => {
    let ctx: NativeIndicatorContext | null = null;
    let weeks = 156;
    let series: { t: number; v: number }[] = [];
    const T = "olin.cot-index";
    const read = (i: Record<string, InputValue>) => (weeks = Math.max(26, Number(i.weeks ?? 156)));
    const build = async () => {
      if (!ctx) return;
      const m = COT_MAP[ctx.symbol.replace(/^[A-Z]+:/, "").toUpperCase()];
      if (!m) { series = []; draw(); return; }
      ctx.setStatus("loading");
      try {
        const h = await cotHistory(m.id);
        series = h.map((p, i) => {
          const win = h.slice(0, i + 1).filter((x) => x.t > p.t - weeks * 7 * 86_400_000).map((x) => x.net);
          const lo = Math.min(...win), hi = Math.max(...win);
          const v = hi === lo ? 50 : ((p.net - lo) / (hi - lo)) * 100;
          return { t: p.t, v: m.inverse ? 100 - v : v };
        });
      } catch { series = []; }
      ctx?.setStatus("idle");
      draw();
    };
    const draw = () => {
      if (!ctx) return;
      const bars = ctx.bars();
      let j = -1;
      const points = bars.map((b) => {
        while (j + 1 < series.length && series[j + 1].t <= b.time) j++;
        return { time: b.time, value: j >= 0 ? series[j].v : null };
      });
      ctx.emit({
        series: [{ id: sid(T, "COT"), title: "COT", paneId: "", kind: "line", points, style: { color: "#d8a33f", width: 2, lineStyle: "solid" } }],
        priceLines: [
          { id: sid(T, "80", "hline", 0), paneId: "", price: 80, lineStyle: "dashed", width: 1, color: "#3fb68b" },
          { id: sid(T, "20", "hline", 1), paneId: "", price: 20, lineStyle: "dashed", width: 1, color: "#e5635f" },
          { id: sid(T, "50", "hline", 2), paneId: "", price: 50, lineStyle: "dotted", width: 1, color: "#8087a0" },
        ],
      } as Parameters<NativeIndicatorContext["emit"]>[0]);
    };
    return {
      start: (c, i) => { ctx = c; read(i); void build(); },
      onBars: draw,
      onViewport: () => {},
      setInputs: (i) => { read(i); void build(); },
      suspend: () => {},
      resume: draw,
      stop: () => { ctx = null; },
    };
  },
});

// --- Ruban de tendance : EMA 21 / 55 / 200 sur les bougies
function ema(values: number[], len: number): (number | null)[] {
  const k = 2 / (len + 1);
  let e: number | null = null;
  return values.map((v, i) => {
    e = e === null ? v : v * k + e * (1 - k);
    return i < len - 1 ? null : e;
  });
}

registerNativeIndicator({
  type: "olin.trend-ribbon",
  title: "Olin · Ruban de tendance",
  paneHint: "price",
  overlay: true,
  multiInstance: false,
  waitsForHistory: true,
  inputsSchema: () => [
    { key: "fast", title: "EMA rapide", type: "int", defval: 21, min: 2, max: 400 },
    { key: "mid", title: "EMA moyenne", type: "int", defval: 55, min: 2, max: 400 },
    { key: "slow", title: "EMA lente", type: "int", defval: 200, min: 2, max: 800 },
  ],
  defaultInputs: () => ({ fast: 21, mid: 55, slow: 200 }),
  create: (): NativeIndicator => {
    let ctx: NativeIndicatorContext | null = null;
    let len = { fast: 21, mid: 55, slow: 200 };
    const T = "olin.trend-ribbon";
    const read = (i: Record<string, InputValue>) => (len = { fast: Number(i.fast ?? 21), mid: Number(i.mid ?? 55), slow: Number(i.slow ?? 200) });
    const compute = () => {
      if (!ctx) return;
      const bars = ctx.bars();
      const closes = bars.map((b) => b.close);
      const mk = (title: string, vals: (number | null)[], color: string, width: number, ordinal: number) => ({
        id: sid(T, title, "line", ordinal), title, paneId: "", kind: "line" as const,
        points: bars.map((b, i) => ({ time: b.time, value: vals[i] })),
        style: { color, width, lineStyle: "solid" as const },
      });
      ctx.emit({
        series: [
          mk(`EMA ${len.fast}`, ema(closes, len.fast), "#8fb0f7", 1, 0),
          mk(`EMA ${len.mid}`, ema(closes, len.mid), "#4a48e0", 2, 1),
          mk(`EMA ${len.slow}`, ema(closes, len.slow), "#d8a33f", 2, 2),
        ],
      } as Parameters<NativeIndicatorContext["emit"]>[0]);
    };
    return {
      start: (c, i) => { ctx = c; read(i); compute(); },
      onBars: compute,
      onViewport: () => {},
      setInputs: (i) => { read(i); compute(); },
      suspend: () => {},
      resume: compute,
      stop: () => { ctx = null; },
    };
  },
});

export const OLIN_NATIVE = ["olin.cot-index", "olin.trend-ribbon"] as const;
