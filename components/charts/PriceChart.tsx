"use client";
import { useEffect, useRef } from "react";
import {
  createChart, createSeriesMarkers, CandlestickSeries, HistogramSeries, LineSeries, CrosshairMode, ColorType,
  type IChartApi, type ISeriesApi, type UTCTimestamp, type SeriesMarker, type Time, type ISeriesMarkersPluginApi,
} from "lightweight-charts";

export interface Candle { time: number; open: number; high: number; low: number; close: number; volume?: number }
export interface ChartMarker { time: number; position: "aboveBar" | "belowBar" | "inBar"; color: string; shape: "circle" | "square" | "arrowUp" | "arrowDown"; text?: string; id?: string; size?: number }

const C = { up: "#1fcf8a", down: "#f2475e", grid: "#0f151f", text: "#6b778a", line: "#1a2230" };

const fmtTime = (t: number, intraday: boolean) => {
  const d = new Date(t * 1000);
  return intraday
    ? d.toLocaleString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" });
};

export default function PriceChart({
  candles, markers = [], height = 420, digits = 2, live, showVolume = true, intraday = false, onMarkerClick, line = false, overlay,
}: {
  candles: Candle[];
  markers?: ChartMarker[];
  height?: number;
  digits?: number;
  live?: { price: number; time: number } | null;
  showVolume?: boolean;
  intraday?: boolean;
  onMarkerClick?: (id: string) => void;
  line?: boolean;
  overlay?: { time: number; value: number }[]; // ex : moyenne mobile
}) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const main = useRef<ISeriesApi<"Candlestick"> | ISeriesApi<"Line"> | null>(null);
  const vol = useRef<ISeriesApi<"Histogram"> | null>(null);
  const ma = useRef<ISeriesApi<"Line"> | null>(null);
  const mk = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const lastBar = useRef<Candle | null>(null);
  const clickCb = useRef(onMarkerClick);
  clickCb.current = onMarkerClick;

  // Création du graphique
  useEffect(() => {
    if (!el.current) return;
    const c = createChart(el.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: C.text, fontFamily: "JetBrains Mono Variable, monospace", fontSize: 10, attributionLogo: false },
      grid: { vertLines: { color: C.grid }, horzLines: { color: C.grid } },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: "#3a475c", labelBackgroundColor: "#1a2230" }, horzLine: { color: "#3a475c", labelBackgroundColor: "#1a2230" } },
      rightPriceScale: { borderColor: C.line, scaleMargins: { top: 0.08, bottom: showVolume ? 0.22 : 0.06 } },
      timeScale: { borderColor: C.line, timeVisible: intraday, secondsVisible: false, rightOffset: 6, barSpacing: 7 },
      localization: { locale: "fr-FR", timeFormatter: (t: Time) => fmtTime(t as number, intraday), priceFormatter: (p: number) => p.toFixed(digits) },
    });
    chart.current = c;
    main.current = line
      ? c.addSeries(LineSeries, { color: "#e8b64c", lineWidth: 2, priceLineColor: "#e8b64c" })
      : c.addSeries(CandlestickSeries, {
          upColor: C.up, downColor: C.down, borderUpColor: C.up, borderDownColor: C.down, wickUpColor: C.up, wickDownColor: C.down,
          priceFormat: { type: "price", precision: digits, minMove: 1 / 10 ** digits },
        });
    if (showVolume) {
      vol.current = c.addSeries(HistogramSeries, { priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
      c.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    }
    ma.current = c.addSeries(LineSeries, { color: "rgba(76,141,255,.8)", lineWidth: 1, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
    mk.current = createSeriesMarkers(main.current as ISeriesApi<"Candlestick">, []);
    c.subscribeClick((p) => {
      const id = p.hoveredObjectId;
      if (id && clickCb.current) clickCb.current(String(id));
    });
    return () => { c.remove(); chart.current = null; };
  }, [digits, intraday, line, showVolume]);

  // Données
  useEffect(() => {
    if (!main.current || !candles.length) return;
    const data = candles.map((c) => ({ ...c, time: c.time as UTCTimestamp }));
    if (line) (main.current as ISeriesApi<"Line">).setData(data.map((d) => ({ time: d.time, value: d.close })));
    else (main.current as ISeriesApi<"Candlestick">).setData(data);
    vol.current?.setData(data.map((d) => ({ time: d.time, value: d.volume || 0, color: d.close >= d.open ? "rgba(31,207,138,.28)" : "rgba(242,71,94,.28)" })));
    lastBar.current = { ...candles[candles.length - 1] };
  }, [candles, line]);

  useEffect(() => {
    ma.current?.setData((overlay || []).map((o) => ({ time: o.time as UTCTimestamp, value: o.value })));
  }, [overlay]);

  useEffect(() => {
    if (!mk.current) return;
    // Les marqueurs doivent tomber sur une bougie existante : on les recale sur la bougie qui contient l'instant
    const sorted = candles.map((c) => c.time);
    const snap = (t: number) => {
      let lo = 0, hi = sorted.length - 1;
      while (lo < hi) { const m = (lo + hi + 1) >> 1; if (sorted[m] <= t) lo = m; else hi = m - 1; }
      return sorted[lo];
    };
    const ms = markers
      .filter((m) => sorted.length && m.time >= sorted[0] && m.time <= sorted[sorted.length - 1] + 86400 * 3)
      .map((m) => ({ ...m, time: snap(m.time) as UTCTimestamp }))
      .sort((a, b) => a.time - b.time) as SeriesMarker<Time>[];
    mk.current.setMarkers(ms);
  }, [markers, candles]);

  // Mise à jour temps réel de la dernière bougie
  useEffect(() => {
    if (!live || !main.current || !lastBar.current) return;
    const b = lastBar.current;
    const bar = { ...b, close: live.price, high: Math.max(b.high, live.price), low: Math.min(b.low, live.price) };
    lastBar.current = bar;
    if (line) (main.current as ISeriesApi<"Line">).update({ time: bar.time as UTCTimestamp, value: bar.close });
    else (main.current as ISeriesApi<"Candlestick">).update({ ...bar, time: bar.time as UTCTimestamp });
  }, [live, line]);

  return <div ref={el} style={{ height }} className="w-full" />;
}
