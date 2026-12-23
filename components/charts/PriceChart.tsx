"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import clsx from "clsx";
import {
  createChart, CandlestickSeries, HistogramSeries, LineSeries, CrosshairMode, ColorType,
  type IChartApi, type ISeriesApi, type UTCTimestamp, type Time,
} from "lightweight-charts";
import type { ChartEvent } from "@/lib/chartEvents";
import { T, alpha } from "@/lib/theme";
import { Backdrop, sessionBands, type Level } from "@/lib/chartBackdrop";
import EventCard from "./EventCard";
import { EventGlyph, bubbleTone } from "./EventBubble";

export interface Candle { time: number; open: number; high: number; low: number; close: number; volume?: number }

/** Événements proches à l'écran, réunis sous un seul repère */
interface Cluster { id: string; kind: ChartEvent["kind"]; x: number; y: number | null; tip: number; below: boolean; items: ChartEvent[]; xs: Record<string, number>; upcoming: boolean }

// L'axe du temps de lightweight-charts est en UTC : en intraday, on décale chaque bougie de l'écart
// du fuseau du navigateur pour afficher l'heure locale (heure de Paris), comme TradingView.
const toLocal = (t: number) => t - new Date(t * 1000).getTimezoneOffset() * 60;
const fmtTime = (t: number, intraday: boolean) => {
  const d = new Date(t * 1000);
  return intraday
    ? d.toLocaleString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })
    : d.toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
};

const NO_EVENTS: ChartEvent[] = [];
const NO_LEVELS: Level[] = [];
const KIND_RANK = { eco: 2, trump: 1, news: 0 } as const;
const rank = (e: ChartEvent) => e.impact * 10 + KIND_RANK[e.kind];

/** Moyenne ajoutée par la page (Macro Pulse), à nommer dans la même couleur */
export const MA_COLOR = "#c9cfe4";

export default function PriceChart({
  candles, events = NO_EVENTS, selectedId, focusId, assetName, height = 420, digits = 2, live, still = false, showVolume = true, intraday = false, onEventClick, line = false, overlay, overlays, onCrosshair, barSeconds, countdown = false, onBar, sessions = false, levels = NO_LEVELS, dayUp,
}: {
  candles: Candle[];
  /** Publications, actualités et posts à poser sous les bougies ; le détail s'ouvre au survol */
  events?: ChartEvent[];
  selectedId?: string | null; // repère mis en avant
  focusId?: string | null; // repère dont on ouvre le détail depuis l'extérieur (survol d'une liste)
  assetName?: string;
  height?: number;
  digits?: number;
  live?: { price: number; time: number } | null;
  /** Le prix en direct vient d'une cotation relevée, pas d'un flux continu : pas de point qui bat */
  still?: boolean;
  showVolume?: boolean;
  intraday?: boolean;
  onEventClick?: (e: ChartEvent) => void;
  line?: boolean;
  overlay?: { time: number; value: number }[]; // ex : moyenne mobile
  overlays?: { id: string; color: string; data: { time: number; value: number }[] }[]; // plusieurs moyennes mobiles
  onCrosshair?: (bar: Candle | null) => void; // bougie survolée (null = sortie du graphique)
  barSeconds?: number; // durée d'une bougie : le flux temps réel ouvre une nouvelle bougie à chaque période
  countdown?: boolean; // compte à rebours de clôture de la bougie, sous l'étiquette du dernier prix
  sessions?: boolean; // séances de Tokyo, Londres et New York en fond (intraday)
  levels?: Level[]; // niveaux de référence, en pointillés sous les bougies
  dayUp?: boolean; // sens de la journée : couleur de l'étiquette du dernier prix
  onBar?: (bar: Candle) => void; // bougie en cours, après chaque tick (légende OHLC)
}) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const main = useRef<ISeriesApi<"Candlestick"> | ISeriesApi<"Line"> | null>(null);
  const vol = useRef<ISeriesApi<"Histogram"> | null>(null);
  const ma = useRef<ISeriesApi<"Line"> | null>(null);
  const back = useRef<Backdrop | null>(null);
  const extra = useRef(new Map<string, ISeriesApi<"Line">>());
  const hoverCb = useRef(onCrosshair);
  hoverCb.current = onCrosshair;
  const barCb = useRef(onBar);
  barCb.current = onBar;
  const lastBar = useRef<Candle | null>(null);
  const shown = useRef<Candle[]>([]);
  // Heure affichée (décalée) → heure réelle de la bougie, pour la légende OHLC au survol
  const realOf = useRef(new Map<number, number>());
  const tx = useCallback((t: number) => (intraday ? toLocal(t) : t), [intraday]);
  const fitted = useRef(false);
  const eventsRef = useRef(events);
  eventsRef.current = events;
  const step = barSeconds ?? 86400;
  const [clusters, setClusters] = useState<Cluster[]>([]);
  const [now, setNow] = useState<{ x: number; y: number; up: boolean } | null>(null); // dernier prix à l'écran
  const [frame, setFrame] = useState({ width: 0, axisW: 60, axisH: 26 });
  // Repère visé par la souris : sur le repère lui-même, ou sur les bougies au-dessus
  const [hotMark, setHotMark] = useState<string | null>(null);
  const [hotX, setHotX] = useState<number | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  // Échelle de prix libre (l'utilisateur a déplacé le graphique) : bouton « Recentrer » affiché
  const [free, setFree] = useState(false);
  const pressed = useRef<{ x: number; y: number } | null>(null);
  // L'échelle se libère dès que l'utilisateur fait glisser le graphique (un simple clic ne change rien)
  // Comme sur TradingView : un glissement horizontal garde l'échelle automatique, seul un glissement
  // vertical marqué la libère
  const onDrag = (e: React.PointerEvent) => {
    if (!pressed.current) return;
    requestAnimationFrame(layoutEvents);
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
    requestAnimationFrame(() => layoutEvents());
  };

  // Position des repères à l'écran (recalculée au zoom, au défilement et au redimensionnement)
  const layoutEvents = useCallback(() => {
    const c = chart.current, bars = shown.current;
    if (!c || !bars.length || !el.current) return;
    const ts = c.timeScale();
    const width = el.current.clientWidth, axisW = c.priceScale("right").width(), axisH = ts.height();
    setFrame((f) => (f.width === width && f.axisW === axisW && f.axisH === axisH ? f : { width, axisW, axisH }));
    const lb = lastBar.current;
    const nx = lb ? ts.timeToCoordinate(tx(lb.time) as UTCTimestamp) : null, ny = lb ? main.current?.priceToCoordinate(lb.close) ?? null : null;
    setNow((p) => (nx == null || ny == null || nx < 0 || nx > width - axisW ? null : p && p.x === nx && p.y === ny ? p : { x: nx, y: ny, up: lb!.close >= lb!.open }));
    const first = bars[0].time, last = bars[bars.length - 1].time;
    const indexAt = (t: number) => { let lo = 0, hi = bars.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (bars[m].time <= t) lo = m; else hi = m - 1; } return lo; };
    const snap = (t: number) => bars[indexAt(t)].time;
    const out: Cluster[] = [];
    // Un titre sorti marché fermé se pose sur la dernière bougie ; seul ce qui n'est pas encore paru va à droite
    const isAhead = (e: ChartEvent) => e.time >= last + step && e.time * 1000 > Date.now();
    for (const e of [...eventsRef.current].sort((a, b) => a.time - b.time)) {
      if (e.time < first) continue;
      let x: number | null;
      const ahead = isAhead(e);
      if (!ahead) x = ts.timeToCoordinate(tx(snap(e.time)) as UTCTimestamp);
      else {
        // À venir : dans l'espace libre à droite de la dernière bougie
        const lastX = ts.timeToCoordinate(tx(last) as UTCTimestamp);
        const spacing = ts.options().barSpacing;
        x = lastX == null ? null : lastX + ((e.time - last) / step) * spacing;
      }
      if (x == null || x < 14 || x > width - axisW - 8) continue;
      // Une bulle dit toujours de quoi elle parle : on réunit les mêmes annonces, ou celles sorties à la même minute.
      // Tout le reste s'empile, sauf quand les bougies sont trop serrées ou que rien n'est encore paru.
      const near = (k: Cluster) => x - k.x < 16 + 8 * k.items[0].tag.length;
      const crowded = ahead || ts.options().barSpacing < 3;
      const g = out.findLast((k) => k.kind === e.kind && near(k) && (crowded || k.items[0].tag === e.tag || (intraday && k.items[0].time === e.time)));
      if (g) { g.items.push(e); g.xs[e.id] = x; g.upcoming &&= e.time * 1000 > Date.now(); }
      else out.push({ id: e.id, kind: e.kind, x, y: null, tip: 0, below: false, items: [e], xs: { [e.id]: x }, upcoming: e.time * 1000 > Date.now() });
    }
    // La bulle se pose au-dessus de la bougie de l'événement principal (en dessous si le haut de l'écran est trop près)
    const spacing = ts.options().barSpacing, reach = Math.ceil(13 / spacing);
    const yOf = (p: number) => main.current?.priceToCoordinate(p) ?? null;
    const placed: Cluster[] = [];
    // Bas du tracé laissé aux noms des séances
    const floor = c.paneSize().height - 44 - 24;
    for (const g of out) {
      g.items.sort((a, b) => rank(b) - rank(a) || b.time - a.time);
      g.id = g.items[0].id;
      if (isAhead(g.items[0])) continue; // à venir : pas encore de bougie
      g.x = g.xs[g.id];
      const i = indexAt(g.items[0].time);
      const near = bars.slice(Math.max(0, i - reach), i + reach + 1);
      const top = yOf(Math.max(...near.map((b) => b.high))), low = yOf(Math.min(...near.map((b) => b.low)));
      const tipTop = yOf(bars[i].high), tipLow = yOf(bars[i].low);
      if (top == null || low == null || tipTop == null || tipLow == null) continue;
      g.below = top - 34 < 66 && low + 12 < floor;
      g.tip = g.below ? tipLow : tipTop;
      g.y = g.below ? low + 12 : Math.max(30, top - 34);
      // Deux bulles voisines ne se touchent jamais : la seconde s'écarte d'un cran, autant de fois qu'il faut
      const room = (k: Cluster) => (k.items.length > 1 ? 36 : 28);
      for (let n = 0; n < 6; n++) {
        const hit = placed.find((k) => Math.abs(k.x - g.x) < (room(k) + room(g)) / 2 && Math.abs(k.y! - g.y!) < 25);
        if (!hit) break;
        g.y = g.below ? hit.y! + 26 : hit.y! - 26;
        if (g.below && g.y > floor) { g.below = false; g.tip = tipTop; g.y = Math.max(30, top - 34); }
      }
      placed.push(g);
    }
    setClusters(out);
  }, [tx, step, intraday]);

  // Création du graphique
  useEffect(() => {
    if (!el.current) return;
    const c = createChart(el.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: T.mute, fontFamily: T.font, fontSize: 12, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { color: alpha(T.line, 0.7) } },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: T.line2, width: 1, style: 0, labelBackgroundColor: T.line2 },
        horzLine: { color: T.line2, width: 1, style: 0, labelBackgroundColor: T.line2 },
      },
      rightPriceScale: { borderVisible: false, entireTextOnly: true, scaleMargins: { top: 0.2, bottom: showVolume ? 0.24 : 0.1 } },
      timeScale: { borderVisible: false, timeVisible: intraday, secondsVisible: false, rightOffset: 10, barSpacing: 8, minBarSpacing: 0.5, shiftVisibleRangeOnNewBar: true },
      kineticScroll: { mouse: true, touch: true },
      // Déplacement libre : glisser dans le graphique (horizontal et vertical), molette pour zoomer,
      // glisser sur l'échelle de prix pour étirer, double-clic sur une échelle pour la réinitialiser
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true },
      handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: { time: true, price: true }, axisDoubleClickReset: { time: true, price: true } },
      localization: { locale: "fr-FR", timeFormatter: (t: Time) => fmtTime(t as number, intraday), priceFormatter: (p: number) => p.toLocaleString("fr-FR", { minimumFractionDigits: digits, maximumFractionDigits: digits }) },
    });
    chart.current = c;
    main.current = line
      ? c.addSeries(LineSeries, { color: T.accent, lineWidth: 2, priceLineColor: T.accent })
      : c.addSeries(CandlestickSeries, {
          upColor: T.up, downColor: T.down, borderVisible: false, wickUpColor: T.up, wickDownColor: T.down,
          priceLineStyle: 2, priceLineWidth: 1,
          priceFormat: { type: "price", precision: digits, minMove: 1 / 10 ** digits },
        });
    back.current = new Backdrop();
    main.current.attachPrimitive(back.current);
    if (showVolume) {
      vol.current = c.addSeries(HistogramSeries, { priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
      c.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0.07 } });
    }
    ma.current = c.addSeries(LineSeries, { color: MA_COLOR, lineWidth: 1, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
    c.timeScale().subscribeVisibleLogicalRangeChange(() => requestAnimationFrame(layoutEvents));
    const ro = new ResizeObserver(() => requestAnimationFrame(layoutEvents));
    ro.observe(el.current);
    c.subscribeCrosshairMove((p) => {
      setHotX(p.point ? p.point.x : null);
      if (!hoverCb.current) return;
      const d = p.time != null && main.current ? p.seriesData.get(main.current) as { open?: number; high?: number; low?: number; close?: number; value?: number } | undefined : undefined;
      if (!d) return hoverCb.current(null);
      const close = d.close ?? d.value ?? 0;
      hoverCb.current({ time: realOf.current.get(p.time as number) ?? (p.time as number), open: d.open ?? close, high: d.high ?? close, low: d.low ?? close, close });
    });
    extra.current = new Map();
    c.subscribeClick(() => setPinned(null));
    fitted.current = false;
    return () => { ro.disconnect(); c.remove(); chart.current = null; };
  }, [digits, intraday, line, showVolume, layoutEvents]);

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
    chart.current?.priceScale("right").applyOptions({ scaleMargins: { top: 0.2, bottom: showVolume && hasVol ? 0.24 : 0.12 } });
    if (line) (main.current as ISeriesApi<"Line">).setData(data.map((d) => ({ time: d.time, value: d.close })));
    else (main.current as ISeriesApi<"Candlestick">).setData(data);
    vol.current?.setData(!hasVol ? [] : data.map((d) => ({ time: d.time, value: d.volume || 0, color: d.close >= d.open ? alpha(T.up, 0.28) : alpha(T.down, 0.28) })));
    lastBar.current = { ...real[real.length - 1] };
    // Après un rechargement des bougies, on réapplique la dernière cotation temps réel si elle est plus récente
    if (liveRef.current) applyLive(liveRef.current);
    // Cadrage initial seulement : les rechargements suivants (toutes les 10 à 30 s) ne touchent plus
    // au zoom ni au défilement choisis par l'utilisateur
    if (!fitted.current) {
      fitted.current = true;
      const ts = chart.current?.timeScale();
      if (data.length < 90) ts?.fitContent();
      else {
        // Sur téléphone, moins de bougies pour qu'elles restent lisibles. À droite, la place d'un nom de niveau.
        const w = (el.current?.clientWidth ?? 999) - 70, bars = w < 450 ? 66 : 150;
        ts?.setVisibleLogicalRange({ from: data.length - bars, to: data.length + Math.ceil((bars * 88) / Math.max(200, w - 88)) });
      }
    }
    layoutEvents();
  }, [candles, line, intraday, showVolume, tx]);

  useEffect(() => {
    // Seulement aux heures des bougies affichées : un point de plus décalerait les séances du fond
    ma.current?.setData((overlay || []).flatMap((o) => { const t = tx(o.time); return realOf.current.has(t) ? [{ time: t as UTCTimestamp, value: o.value }] : []; }));
  }, [overlay, tx, candles]);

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
      s.setData(o.data.flatMap((d) => { const t = tx(d.time); if (t <= last || (realOf.current.size && !realOf.current.has(t))) return []; last = t; return [{ time: t as UTCTimestamp, value: d.value }]; }));
    }
  }, [overlays, digits, intraday, line, showVolume, tx, candles]);

  // L'étiquette du dernier prix a la couleur de la journée, comme la variation affichée en tête
  const dayUpRef = useRef(dayUp);
  dayUpRef.current = dayUp;
  useEffect(() => {
    if (!line && dayUp != null) main.current?.applyOptions({ priceLineColor: dayUp ? T.up : T.down });
  }, [dayUp, digits, intraday, line, showVolume]);

  // L'échelle des prix se recalcule à l'image suivante : les bulles se posent juste après
  useEffect(() => { layoutEvents(); const t = setTimeout(layoutEvents, 60); return () => clearTimeout(t); }, [events, candles, height, layoutEvents]);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (settle.current) clearTimeout(settle.current); }, []);

  // Fond : séances (recalculées quand une bougie s'ajoute) et niveaux de la veille
  useEffect(() => {
    back.current?.set({ bands: sessions && intraday && step <= 3600 ? sessionBands([...realOf.current.values()]) : [], levels, name: assetName ?? "", closes: shown.current.map((c) => c.close) });
  }, [assetName, sessions, levels, candles, intraday, step, digits, line, showVolume]);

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
      settle.current ??= setTimeout(() => { settle.current = null; layoutEvents(); }, 200);
    } catch { /* bougie plus ancienne que la dernière affichée (changement d'heure) : ignorée */ }
  }, [barSeconds, line, tx, layoutEvents]);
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
      const up = dayUpRef.current ?? b.close >= b.open;
      const key = `${Math.round(y)}|${w}|${up}`;
      if (key !== lastKey) {
        lastKey = key;
        node.style.transform = `translateY(${Math.round(y) + 9}px)`;
        node.style.width = `${w}px`;
        node.style.background = up ? alpha(T.up, 0.45) : alpha(T.down, 0.45);
        node.style.color = "#fff";
      }
      if (node.style.opacity !== "1") node.style.opacity = "1";
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [countdown, barSeconds, height, line]);

  const spacing = chart.current?.timeScale().options().barSpacing ?? 8;
  // Un repère peut réunir des événements de bougies voisines : on vise la bougie la plus proche de la souris
  const reach = (k: Cluster) => Math.min(...Object.values(k.xs).map((x) => Math.abs(x - (hotX ?? 0))));
  const under = hotX == null ? null : clusters.reduce<Cluster | null>((best, k) => {
    return reach(k) <= Math.max(9, spacing / 2 + 1) && (!best || reach(k) < reach(best)) ? k : best;
  }, null);
  const has = (id?: string | null) => (id ? clusters.find((k) => k.items.some((i) => i.id === id)) ?? null : null);
  const open = has(hotMark) ?? under ?? has(focusId) ?? has(pinned);
  const marked = has(selectedId);
  const plotW = frame.width - frame.axisW;
  const cardW = Math.min(330, plotW - 16);
  const items = !open ? []
    : open === under && !hotMark ? [...open.items].sort((a, b) => Math.abs(open.xs[a.id] - hotX!) - Math.abs(open.xs[b.id] - hotX!))
      : focusId && !hotMark && open.items.some((i) => i.id === focusId) ? [...open.items].sort((a, b) => Number(b.id === focusId) - Number(a.id === focusId)) : open.items;
  const openX = open ? open.xs[items[0].id] : 0;
  // La fiche s'ouvre à gauche de la bougie, à hauteur de la bulle ; sans place à gauche, elle va au bord droit.
  // Dans les deux cas, ce que le prix a fait juste après reste visible
  const cardLeft = openX - 20 - cardW >= 8 ? openX - 20 - cardW : Math.max(8, plotW - cardW - 8);
  const cardTop = open?.y != null ? Math.max(34, Math.min(open.y - 8, height - frame.axisH - 270)) : null;

  return (
    <div className="relative w-full" style={{ height }} onMouseLeave={() => { setHotX(null); setHotMark(null); }}>
      <div ref={el} className="absolute inset-0 cursor-crosshair"
        onPointerDown={(e) => { pressed.current = { x: e.clientX, y: e.clientY }; }}
        onPointerUp={() => { pressed.current = null; }}
        onPointerLeave={() => { pressed.current = null; }}
        onPointerMove={onDrag}
        onWheel={() => requestAnimationFrame(layoutEvents)}
        onDoubleClick={recenter} />
      {countdown && <div ref={cdEl} className="num pointer-events-none absolute right-0 top-0 z-10 h-[17px] text-center text-[12px] font-medium leading-[17px] opacity-0" title="Temps restant avant la clôture de la bougie" />}
      {free && (
        <button onClick={recenter} style={{ right: frame.axisW + 10, bottom: frame.axisH + 34 }}
          className="btn-electric card-in absolute z-10 px-3 py-1.5 text-[13px] font-medium">
          Recentrer
        </button>
      )}

      {now && live && !still && (
        <span className="pointer-events-none absolute z-[4] h-2 w-2 transition-all duration-200" style={{ left: now.x - 4, top: now.y - 4 }}>
          <span className={clsx("ping-soft absolute inset-0 rounded-full", now.up ? "bg-up" : "bg-down")} />
          <span className={clsx("absolute inset-0 rounded-full ring-2 ring-white/80", now.up ? "bg-up" : "bg-down")} />
        </span>
      )}

      {/* Bulles posées sur les bougies ; ce qui est à venir attend sur l'axe du temps */}
      <div className="pointer-events-none absolute inset-0 z-[5] overflow-hidden" style={{ right: frame.axisW }}>
        {/* Tous les fils d'abord, entre la bulle et la mèche : aucun ne passe devant une bulle */}
        {clusters.map((k) => k.y != null && (
          <span key={k.id} className={clsx("absolute w-px", k === open || k === marked ? "bg-fg" : "bg-line-2")} style={{ left: k.x, top: k.below ? k.tip + 2 : k.y + 28, height: Math.max(0, k.below ? k.y - k.tip - 8 : k.tip - k.y - 30) }} />
        ))}
        {clusters.map((k) => {
          const on = k === open || k === marked, e = k.items[0], more = k.items.length - 1;
          // Un nombre seul compte des annonces du même nom ; « +2 » en annonce d'autres
          const count = k.items.some((i) => i.tag !== e.tag) ? `+${more}` : `${k.items.length}`;
          const label = `${e.title}${more ? ` et ${more} autres` : ""}`;
          const act = {
            "aria-label": label, onMouseEnter: () => setHotMark(k.id), onMouseLeave: () => setHotMark(null), onFocus: () => setHotMark(k.id), onBlur: () => setHotMark(null),
            onClick: () => { setPinned((p) => (p === k.id ? null : k.id)); onEventClick?.(e); },
          };
          if (k.y == null) return (
            <div key={k.id}>
              {(on || e.impact === 3) && <span className={clsx("absolute top-0 w-px", on ? "bg-accent" : "border-l border-dashed border-line-2")} style={{ left: k === open ? openX : k.x, bottom: frame.axisH + 24 }} />}
              <button {...act} className={clsx("pointer-events-auto absolute flex h-5 -translate-x-1/2 items-center rounded-full px-1.5 text-[11px] font-semibold leading-none ring-1 ring-inset", on ? "z-10 bg-fg text-bg ring-fg" : e.kind === "eco" ? "bg-bg text-accent ring-electric-2" : clsx("ring-transparent", bubbleTone(e.kind, e.impact)))}
                style={{ left: k.x, bottom: frame.axisH + 3 }}><EventGlyph kind={e.kind} tag={e.tag} />{more > 0 && <span className="ml-1 font-normal opacity-75">{count}</span>}</button>
            </div>
          );
          const color = on ? "bubble-on" : bubbleTone(e.kind, e.impact);
          const fresh = !on && Date.now() / 1000 - e.time < 3600;
          return (
            <div key={k.id}>
              {on && <span className="absolute inset-y-0 w-px bg-accent/50" style={{ left: k === open ? openX : k.x, bottom: frame.axisH }} />}
              <button {...act} className="pointer-events-auto absolute -translate-x-1/2 transition-transform duration-200 hover:scale-115" style={{ left: k.x, top: k.y, zIndex: on ? 10 : undefined }}>
                {/* Moins d'une heure : la bulle émet une onde */}
                {fresh && <span className={clsx("ping-soft absolute inset-0 rounded-full opacity-60", color)} />}
                <span className={clsx("pop relative flex h-[22px] min-w-[22px] items-center justify-center rounded-full text-[11px] font-bold leading-none", (e.kind === "eco" || more > 0) && "px-1.5", color)}>
                <svg viewBox="0 0 10 6" width="10" height="6" className={clsx("absolute left-1/2 -translate-x-1/2", k.below ? "-top-[5px] rotate-180" : "-bottom-[5px]")} aria-hidden><path d="M0 0h10L5 6z" fill="var(--tip)" /></svg>
                <EventGlyph kind={e.kind} tag={e.tag} />
                {more > 0 && <span className="num pl-1 text-[11px]">{count}</span>}
                </span>
              </button>
            </div>
          );
        })}
      </div>

      {open && plotW > 0 && (
        <EventCard items={items} candles={shown.current} barSeconds={step} assetName={assetName} interactive={has(pinned) === open}
          style={{ width: cardW, left: cardLeft, ...(cardTop != null ? { top: cardTop } : { bottom: frame.axisH + 32 }) }} />
      )}
    </div>
  );
}
