"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  createChart, createSeriesMarkers, CandlestickSeries, HistogramSeries, LineSeries, CrosshairMode, ColorType,
  type IChartApi, type ISeriesApi, type UTCTimestamp, type SeriesMarker, type Time, type ISeriesMarkersPluginApi,
} from "lightweight-charts";

export interface Candle { time: number; open: number; high: number; low: number; close: number; volume?: number }
export interface ChartMarker {
  time: number; position: "aboveBar" | "belowBar" | "inBar"; color: string; shape: "circle" | "square" | "arrowUp" | "arrowDown"; text?: string; id?: string; size?: number;
  /** Style « pastille » (rendu HTML au-dessus de la bougie) : libellé court, info-bulle et état sélectionné */
  badge?: { label: string; title?: string; active?: boolean; weight?: number };
}

const C = { up: "#1fcf8a", down: "#f2475e", grid: "rgba(120,161,245,.06)", text: "#6b778a", line: "#1a2230" };

type BadgePos = { id: string; x: number; y: number; top: number; m: ChartMarker; count: number };

// L'axe du temps de lightweight-charts est en UTC : en intraday, on décale chaque bougie de l'écart
// du fuseau du navigateur pour afficher l'heure locale (heure de Paris), comme TradingView.
const toLocal = (t: number) => t - new Date(t * 1000).getTimezoneOffset() * 60;
const fmtTime = (t: number, intraday: boolean) => {
  const d = new Date(t * 1000);
  return intraday
    ? d.toLocaleString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })
    : d.toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
};

export default function PriceChart({
  candles, markers = [], height = 420, digits = 2, live, showVolume = true, intraday = false, onMarkerClick, line = false, overlay, overlays, onCrosshair, barSeconds, countdown = false, onBar,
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
  overlays?: { id: string; color: string; data: { time: number; value: number }[] }[]; // plusieurs moyennes mobiles
  onCrosshair?: (bar: Candle | null) => void; // bougie survolée (null = sortie du graphique)
  barSeconds?: number; // durée d'une bougie : le flux temps réel ouvre une nouvelle bougie à chaque période
  countdown?: boolean; // compte à rebours de clôture de la bougie, sous l'étiquette du dernier prix
  onBar?: (bar: Candle) => void; // bougie en cours, après chaque tick (légende OHLC)
}) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const main = useRef<ISeriesApi<"Candlestick"> | ISeriesApi<"Line"> | null>(null);
  const vol = useRef<ISeriesApi<"Histogram"> | null>(null);
  const ma = useRef<ISeriesApi<"Line"> | null>(null);
  const extra = useRef(new Map<string, ISeriesApi<"Line">>());
  const hoverCb = useRef(onCrosshair);
  hoverCb.current = onCrosshair;
  const barCb = useRef(onBar);
  barCb.current = onBar;
  const mk = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const lastBar = useRef<Candle | null>(null);
  const clickCb = useRef(onMarkerClick);
  clickCb.current = onMarkerClick;
  const shown = useRef<Candle[]>([]);
  // Heure affichée (décalée) → heure réelle de la bougie, pour la légende OHLC au survol
  const realOf = useRef(new Map<number, number>());
  const tx = useCallback((t: number) => (intraday ? toLocal(t) : t), [intraday]);
  const fitted = useRef(false);
  const markersRef = useRef(markers);
  markersRef.current = markers;
  const [badges, setBadges] = useState<BadgePos[]>([]);
  // Échelle de prix libre (l'utilisateur a déplacé le graphique) : bouton « Recentrer » affiché
  const [free, setFree] = useState(false);
  const pressed = useRef<{ x: number; y: number } | null>(null);
  // L'échelle se libère dès que l'utilisateur fait glisser le graphique (un simple clic ne change rien)
  // Comme sur TradingView : un glissement horizontal garde l'échelle automatique, seul un glissement
  // vertical marqué la libère
  const onDrag = (e: React.PointerEvent) => {
    if (!pressed.current) return;
    requestAnimationFrame(layoutBadges);
    const dx = Math.abs(e.clientX - pressed.current.x), dy = Math.abs(e.clientY - pressed.current.y);
    if (!free && dy > 14 && dy > dx * 1.2) {
      chart.current?.priceScale("right").applyOptions({ autoScale: false });
      setFree(true);
    }
  };
  const recenter = () => {
    chart.current?.priceScale("right").applyOptions({ autoScale: true });
    chart.current?.timeScale().scrollToRealTime();
    setFree(false);
    requestAnimationFrame(() => layoutBadges());
  };

  // Position des pastilles à l'écran (recalculée au zoom, au défilement et au redimensionnement)
  const layoutBadges = useCallback(() => {
    const c = chart.current, s = main.current, bars = shown.current;
    const list = markersRef.current.filter((m) => m.badge);
    if (!c || !s || !bars.length || !list.length) { setBadges((b) => (b.length ? [] : b)); return; }
    const times = bars.map((b) => b.time);
    const snapIdx = (t: number) => { let lo = 0, hi = times.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (times[m] <= t) lo = m; else hi = m - 1; } return lo; };
    // Regroupement : les éléments qui tombent à moins de 36 px l'un de l'autre forment une seule pastille
    // (chiffre = nombre d'éléments, couleur et clic = le plus important, info-bulle = la liste)
    const groups: { x: number; y: number; items: ChartMarker[] }[] = [];
    for (const m of [...list].sort((a, b) => a.time - b.time)) {
      if (m.time < times[0] || m.time > times[times.length - 1] + 86400 * 3) continue;
      const bar = bars[snapIdx(m.time)];
      const x = c.timeScale().timeToCoordinate(tx(bar.time) as UTCTimestamp);
      const y = s.priceToCoordinate(bar.high);
      if (x == null || y == null) continue;
      const g = groups.find((o) => Math.abs(o.x - x) < 36);
      if (g) { g.items.push(m); g.y = Math.min(g.y, y); } else groups.push({ x, y, items: [m] });
    }
    setBadges(groups.map((g) => {
      const top = [...g.items].sort((a, b) => Number(!!b.badge?.active) - Number(!!a.badge?.active) || (b.badge?.weight ?? 0) - (a.badge?.weight ?? 0))[0];
      const title = g.items.length > 1 ? g.items.map((i) => i.badge?.title).filter(Boolean).slice(0, 8).join("\n") + (g.items.length > 8 ? `\n… et ${g.items.length - 8} autres` : "") : top.badge?.title;
      const m: ChartMarker = { ...top, badge: { ...top.badge!, title, active: g.items.some((i) => i.badge?.active) } };
      return { id: top.id || String(top.time), x: g.x, y: g.y, top: Math.max(4, g.y - 34), m, count: g.items.length };
    }));
  }, [tx]);

  // Création du graphique
  useEffect(() => {
    if (!el.current) return;
    const c = createChart(el.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: C.text, fontFamily: "JetBrains Mono Variable, monospace", fontSize: 10, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { color: C.grid } },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: "rgba(120,161,245,.35)", width: 1, style: 3, labelBackgroundColor: "#1b2350" },
        horzLine: { color: "rgba(120,161,245,.35)", width: 1, style: 3, labelBackgroundColor: "#1b2350" },
      },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.14, bottom: showVolume ? 0.2 : 0.06 } },
      timeScale: { borderVisible: false, timeVisible: intraday, secondsVisible: false, rightOffset: 10, barSpacing: 8, minBarSpacing: 0.5, shiftVisibleRangeOnNewBar: true },
      kineticScroll: { mouse: true, touch: true },
      // Déplacement libre : glisser dans le graphique (horizontal et vertical), molette pour zoomer,
      // glisser sur l'échelle de prix pour étirer, double-clic sur une échelle pour la réinitialiser
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true },
      handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: { time: true, price: true }, axisDoubleClickReset: { time: true, price: true } },
      localization: { locale: "fr-FR", timeFormatter: (t: Time) => fmtTime(t as number, intraday), priceFormatter: (p: number) => p.toFixed(digits) },
    });
    chart.current = c;
    main.current = line
      ? c.addSeries(LineSeries, { color: "#e8b64c", lineWidth: 2, priceLineColor: "#e8b64c" })
      : c.addSeries(CandlestickSeries, {
          // Corps pleins et francs, mèches plus discrètes : rendu type terminal pro
          upColor: C.up, downColor: C.down, borderUpColor: C.up, borderDownColor: C.down,
          wickUpColor: "rgba(31,207,138,.75)", wickDownColor: "rgba(242,71,94,.75)",
          priceLineStyle: 2, priceLineWidth: 1,
          priceFormat: { type: "price", precision: digits, minMove: 1 / 10 ** digits },
        });
    if (showVolume) {
      vol.current = c.addSeries(HistogramSeries, { priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
      c.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    }
    ma.current = c.addSeries(LineSeries, { color: "rgba(76,141,255,.8)", lineWidth: 1, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
    mk.current = createSeriesMarkers(main.current as ISeriesApi<"Candlestick">, []);
    c.timeScale().subscribeVisibleLogicalRangeChange(() => requestAnimationFrame(layoutBadges));
    const ro = new ResizeObserver(() => requestAnimationFrame(layoutBadges));
    ro.observe(el.current);
    c.subscribeCrosshairMove((p) => {
      if (!hoverCb.current) return;
      const d = p.time != null && main.current ? p.seriesData.get(main.current) as { open?: number; high?: number; low?: number; close?: number; value?: number } | undefined : undefined;
      if (!d) return hoverCb.current(null);
      const close = d.close ?? d.value ?? 0;
      hoverCb.current({ time: realOf.current.get(p.time as number) ?? (p.time as number), open: d.open ?? close, high: d.high ?? close, low: d.low ?? close, close });
    });
    extra.current = new Map();
    c.subscribeClick((p) => {
      const id = p.hoveredObjectId;
      if (id && clickCb.current) clickCb.current(String(id));
    });
    fitted.current = false;
    return () => { ro.disconnect(); c.remove(); chart.current = null; };
  }, [digits, intraday, line, showVolume, layoutBadges]);

  // Données
  useEffect(() => {
    if (!main.current || !candles.length) return;
    // En intraday, les barres « plates » (marché fermé, O = H = B = C) font des tirets parasites : on les retire
    const src = intraday ? candles.filter((c, i) => i === candles.length - 1 || !(c.open === c.high && c.high === c.low && c.low === c.close)) : [...candles];
    const real = src.map((c) => ({ ...c }));
    // La bougie en cours a été construite tick par tick : on garde ses extrêmes au rechargement,
    // et on conserve une bougie ouverte par le flux que la source n'a pas encore publiée
    const prev = lastBar.current, tail = real[real.length - 1];
    if (prev && tail && !line) {
      if (prev.time === tail.time) Object.assign(tail, { high: Math.max(tail.high, prev.high), low: Math.min(tail.low, prev.low) });
      else if (barSeconds && prev.time > tail.time && prev.time - tail.time <= barSeconds * 2) { real.push({ ...prev }); src.push(prev); }
    }
    shown.current = src;
    // Heure locale à l'écran (une heure en double au passage à l'heure d'hiver est écartée)
    const map = new Map<number, number>();
    const data: (Candle & { time: UTCTimestamp })[] = [];
    for (const c of real) {
      const t = tx(c.time);
      if (data.length && t <= data[data.length - 1].time) continue;
      map.set(t, c.time);
      data.push({ ...c, time: t as UTCTimestamp });
    }
    realOf.current = map;
    const hasVol = data.some((d) => (d.volume || 0) > 0);
    chart.current?.priceScale("right").applyOptions({ scaleMargins: { top: 0.14, bottom: showVolume && hasVol ? 0.2 : 0.06 } });
    if (line) (main.current as ISeriesApi<"Line">).setData(data.map((d) => ({ time: d.time, value: d.close })));
    else (main.current as ISeriesApi<"Candlestick">).setData(data);
    vol.current?.setData(data.map((d) => ({ time: d.time, value: d.volume || 0, color: d.close >= d.open ? "rgba(31,207,138,.28)" : "rgba(242,71,94,.28)" })));
    lastBar.current = { ...real[real.length - 1] };
    // Après un rechargement des bougies, on réapplique la dernière cotation temps réel si elle est plus récente
    if (liveRef.current) applyLive(liveRef.current);
    // Cadrage initial seulement : les rechargements suivants (toutes les 10 à 30 s) ne touchent plus
    // au zoom ni au défilement choisis par l'utilisateur
    if (!fitted.current) {
      fitted.current = true;
      const ts = chart.current?.timeScale();
      if (data.length < 90) ts?.fitContent();
      else ts?.setVisibleLogicalRange({ from: data.length - 150, to: data.length + 10 });
    }
    layoutBadges();
  }, [candles, line, intraday, showVolume, tx]);

  useEffect(() => {
    ma.current?.setData((overlay || []).map((o) => ({ time: tx(o.time) as UTCTimestamp, value: o.value })));
  }, [overlay, tx]);

  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    const want = new Set((overlays || []).map((o) => o.id));
    for (const [id, s] of extra.current) if (!want.has(id)) { c.removeSeries(s); extra.current.delete(id); }
    for (const o of overlays || []) {
      let s = extra.current.get(o.id);
      if (!s) {
        s = c.addSeries(LineSeries, { color: o.color, lineWidth: 2, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
        extra.current.set(o.id, s);
      }
      let last = -Infinity;
      s.setData(o.data.flatMap((d) => { const t = tx(d.time); if (t <= last) return []; last = t; return [{ time: t as UTCTimestamp, value: d.value }]; }));
    }
  }, [overlays, digits, intraday, line, showVolume, tx]);

  useEffect(() => {
    if (!mk.current) return;
    // Les marqueurs doivent tomber sur une bougie existante : on les recale sur la bougie qui contient l'instant
    const sorted = shown.current.map((c) => c.time);
    const snap = (t: number) => {
      let lo = 0, hi = sorted.length - 1;
      while (lo < hi) { const m = (lo + hi + 1) >> 1; if (sorted[m] <= t) lo = m; else hi = m - 1; }
      return sorted[lo];
    };
    const ms = markers
      .filter((m) => !m.badge)
      .filter((m) => sorted.length && m.time >= sorted[0] && m.time <= sorted[sorted.length - 1] + 86400 * 3)
      .map((m) => ({ ...m, time: tx(snap(m.time)) as UTCTimestamp }))
      .sort((a, b) => a.time - b.time) as SeriesMarker<Time>[];
    mk.current.setMarkers(ms);
    layoutBadges();
  }, [markers, candles, tx]);

  // Mise à jour temps réel : la bougie en cours bouge à chaque cotation, et une nouvelle bougie
  // s'ouvre quand la période est écoulée (unités intraday jusqu'à 4 h)
  const applyLive = useCallback((t: { price: number; time: number }) => {
    if (!main.current || !lastBar.current) return;
    const b = lastBar.current;
    if (t.time < b.time) return;
    let bar: Candle;
    if (barSeconds && barSeconds <= 4 * 3600 && t.time >= b.time + barSeconds) {
      // Marché fermé (week-end, nuit) : une cotation identique n'ouvre pas de bougie plate
      if (t.price === b.close) return;
      const start = b.time + Math.floor((t.time - b.time) / barSeconds) * barSeconds;
      bar = { time: start, open: b.close, high: Math.max(b.close, t.price), low: Math.min(b.close, t.price), close: t.price, volume: 0 };
    } else {
      bar = { ...b, close: t.price, high: Math.max(b.high, t.price), low: Math.min(b.low, t.price) };
    }
    lastBar.current = bar;
    barCb.current?.(bar);
    const at = tx(bar.time);
    realOf.current.set(at, bar.time);
    try {
      if (line) (main.current as ISeriesApi<"Line">).update({ time: at as UTCTimestamp, value: bar.close });
      else (main.current as ISeriesApi<"Candlestick">).update({ ...bar, time: at as UTCTimestamp });
    } catch { /* bougie plus ancienne que la dernière affichée (changement d'heure) : ignorée */ }
  }, [barSeconds, line, tx]);
  const liveRef = useRef(live);
  liveRef.current = live;
  useEffect(() => { if (live) applyLive(live); }, [live, applyLive]);

  // Compte à rebours de clôture : collé sous l'étiquette du dernier prix, suit le prix à chaque image
  const cdEl = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!countdown || !barSeconds || barSeconds > 4 * 3600 || line) return;
    let raf = 0, lastText = "", lastKey = "";
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const node = cdEl.current, c = chart.current, s = main.current, b = lastBar.current;
      if (!node || !c || !s || !b) return;
      const y = s.priceToCoordinate(b.close);
      const w = c.priceScale("right").width();
      if (y == null || y < 8 || y > height - 40 || !w) { if (node.style.opacity !== "0") node.style.opacity = "0"; return; }
      const now = Date.now() / 1000;
      const left = Math.max(0, Math.ceil(b.time + barSeconds - now));
      const rem = left > 0 ? left : barSeconds - Math.floor((now - b.time) % barSeconds);
      const h = Math.floor(rem / 3600), m = Math.floor((rem % 3600) / 60), sec = rem % 60;
      const text = h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
      if (text !== lastText) { node.textContent = text; lastText = text; }
      const key = `${Math.round(y)}|${w}|${b.close >= b.open}`;
      if (key !== lastKey) {
        lastKey = key;
        node.style.transform = `translateY(${Math.round(y) + 9}px)`;
        node.style.width = `${w}px`;
        node.style.background = b.close >= b.open ? "#0f5c42" : "#7a2433";
        node.style.color = "#fff";
      }
      if (node.style.opacity !== "1") node.style.opacity = "1";
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [countdown, barSeconds, height, line]);

  return (
    <div className="relative w-full" style={{ height }}>
      <div ref={el} className="absolute inset-0 cursor-grab active:cursor-grabbing"
        onPointerDown={(e) => { pressed.current = { x: e.clientX, y: e.clientY }; }}
        onPointerUp={() => { pressed.current = null; }}
        onPointerLeave={() => { pressed.current = null; }}
        onPointerMove={onDrag}
        onWheel={() => requestAnimationFrame(layoutBadges)}
        onDoubleClick={recenter} />
      {countdown && <div ref={cdEl} className="num pointer-events-none absolute right-0 top-0 z-10 h-[15px] text-center text-[10px] font-semibold leading-[15px] opacity-0" title="Temps restant avant la clôture de la bougie" />}
      {free && (
        <button onClick={recenter}
          className="absolute bottom-9 right-[72px] z-10 flex items-center gap-1.5 rounded-lg border border-electric-2/60 bg-[#0a0d2e]/90 px-2.5 py-1 text-[11px] font-semibold text-accent shadow-[0_0_16px_-4px_rgba(52,50,199,.9)] backdrop-blur transition hover:text-white">
          <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M4 12a8 8 0 1 0 2.3-5.6M4 4v4h4" /></svg>
          Recentrer
        </button>
      )}
      {/* Pastilles HTML : tige pointillée jusqu'au plus haut de la bougie + pastille cliquable */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {badges.map((b) => {
          const active = b.m.badge?.active;
          return (
            <div key={b.id} className="absolute" style={{ left: b.x, top: b.top, transform: "translateX(-50%)" }}>
              <div className="absolute left-1/2 top-full w-px -translate-x-1/2" style={{ height: Math.max(0, b.y - b.top - (active ? 24 : 19) - 3), background: `linear-gradient(${b.m.color}, transparent)`, opacity: active ? 0.9 : 0.5 }} />
              <button
                title={b.m.badge?.title}
                onClick={() => b.m.id && clickCb.current?.(b.m.id)}
                className="pointer-events-auto grid place-items-center rounded-full font-display leading-none text-white transition-transform hover:scale-110"
                style={{
                  width: active ? 24 : 19, height: active ? 24 : 19, fontSize: active ? 13 : 11,
                  background: `radial-gradient(circle at 35% 30%, ${b.m.color}, ${b.m.color}cc 60%, ${b.m.color}88)`,
                  boxShadow: `0 0 0 2px #05071c, 0 0 ${active ? 18 : 10}px ${b.m.color}${active ? "" : "99"}`,
                }}
              >{b.count > 1 ? b.count : b.m.badge?.label}</button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
