"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import clsx from "clsx";
import { Responsive, WidthProvider, type Layout, type Layouts } from "react-grid-layout";
import "react-grid-layout/css/styles.css";
import "react-resizable/css/styles.css";
import { useApi } from "@/lib/useApi";
import { useBinanceTrade } from "@/lib/useBinance";
import { useFlash } from "@/lib/useFlash";
import { Panel, Segmented, Skeleton, ErrorState, Sparkline, LiveDot, Badge } from "@/components/ui";
import PriceChart, { type Candle } from "@/components/charts/PriceChart";
import AssetPicker from "@/components/widgets/AssetPicker";
import { TrumpCard, type TrumpItem } from "@/components/widgets/Trump";
import { BY_ID } from "@/lib/instruments";
import { fmtNum, fmtPct, countdown, FLAGS, heatColor } from "@/lib/format";
import type { QuoteDTO } from "@/components/TickerTape";

const Grid = WidthProvider(Responsive);
const KEY = ["XAUUSD", "SPX", "NDX", "EURUSD", "DXY", "BTCUSD"];
type IV = "5m" | "15m" | "60m" | "1d";
const RANGE: Record<IV, string> = { "5m": "5d", "15m": "1mo", "60m": "3mo", "1d": "2y" };

// --- Widgets disponibles et dispositions par défaut -------------------------------------------
type WId = "quotes" | "chart" | "events" | "strength" | "trump" | "cot" | "markets";
const WIDGETS: Record<WId, string> = {
  quotes: "Cotations clés", chart: "Graphique", events: "Annonces à fort impact", strength: "Force des devises",
  trump: "Trump Monitor", cot: "Positionnement COT", markets: "Marchés du jour",
};
const ROW = 30, GAP = 16;
const DEFAULT: Layouts = {
  lg: [
    { i: "quotes", x: 0, y: 0, w: 12, h: 3, minH: 3 },
    { i: "chart", x: 0, y: 3, w: 8, h: 14, minW: 4, minH: 8 },
    { i: "events", x: 8, y: 3, w: 4, h: 7, minH: 5 },
    { i: "strength", x: 8, y: 10, w: 4, h: 7, minH: 5 },
    { i: "trump", x: 0, y: 17, w: 4, h: 11, minH: 6 },
    { i: "cot", x: 4, y: 17, w: 4, h: 11, minH: 6 },
    { i: "markets", x: 8, y: 17, w: 4, h: 11, minH: 6 },
  ],
  md: [
    { i: "quotes", x: 0, y: 0, w: 6, h: 5, minH: 5 },
    { i: "chart", x: 0, y: 5, w: 6, h: 13, minH: 8 },
    { i: "events", x: 0, y: 18, w: 3, h: 8 },
    { i: "strength", x: 3, y: 18, w: 3, h: 8 },
    { i: "trump", x: 0, y: 26, w: 6, h: 10 },
    { i: "cot", x: 0, y: 36, w: 3, h: 9 },
    { i: "markets", x: 3, y: 36, w: 3, h: 9 },
  ],
  sm: [
    { i: "quotes", x: 0, y: 0, w: 1, h: 7 },
    { i: "chart", x: 0, y: 7, w: 1, h: 11 },
    { i: "events", x: 0, y: 18, w: 1, h: 8 },
    { i: "strength", x: 0, y: 26, w: 1, h: 8 },
    { i: "trump", x: 0, y: 34, w: 1, h: 11 },
    { i: "cot", x: 0, y: 45, w: 1, h: 9 },
    { i: "markets", x: 0, y: 54, w: 1, h: 10 },
  ],
};
const STORE = "olin-dashboard-v1";

function QuoteCard({ q, live }: { q: QuoteDTO; live?: number }) {
  const price = live ?? q.price;
  const prev = q.price - q.change;
  const pct = prev ? ((price - prev) / prev) * 100 : q.changePct;
  const flash = useFlash(price);
  return (
    <div className={clsx("panel halo relative flex h-full items-center justify-between gap-2 overflow-hidden px-4 py-3", pct >= 0 ? "halo-up" : "halo-down")}>
      <div className="min-w-0">
        <p className="truncate text-[11px] font-semibold text-dim">{q.name}</p>
        <p className={clsx("num rounded text-lg font-bold transition-colors", flash)}>{fmtNum(price, Math.min(q.digits, 4))}</p>
        <p className={clsx("num text-[11.5px] font-semibold", pct >= 0 ? "text-up" : "text-down")}>{fmtPct(pct)}</p>
      </div>
      <div className="shrink-0 max-sm:absolute max-sm:bottom-1 max-sm:right-1 max-sm:opacity-50"><Sparkline data={q.spark} width={84} height={34} /></div>
    </div>
  );
}

/** Mesure la hauteur disponible pour adapter le graphique à la taille du widget. */
function useHeight<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [h, setH] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setH(Math.floor(e.contentRect.height)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, h] as const;
}

function ChartBody({ asset, iv }: { asset: string; iv: IV }) {
  const ins = BY_ID[asset];
  const { data: px, error } = useApi<{ candles: Candle[] }>(`/api/candles?id=${asset}&interval=${iv}&range=${RANGE[iv]}`, iv === "1d" ? 60 : 15);
  const live = useBinanceTrade(ins.binance);
  const [ref, h] = useHeight<HTMLDivElement>();
  const candles = px?.candles || [];
  return (
    <div ref={ref} className="h-full min-h-0">
      {error ? <div className="p-4"><ErrorState error={error} /></div>
        : !candles.length || !h ? <Skeleton className="m-4 h-[calc(100%-2rem)]" />
        : <PriceChart key={`${asset}-${iv}`} candles={candles} height={h} intraday={iv !== "1d"} digits={Math.min(ins.digits, 4)} live={live} />}
    </div>
  );
}

const more = (href: string, label: string) => <Link href={href} className="text-[11px] text-accent hover:underline">{label}</Link>;

export default function Home() {
  const { data: quotes } = useApi<QuoteDTO[]>(`/api/quotes?ids=${KEY.join(",")}`, 15);
  const btc = useBinanceTrade("btcusdt");
  const [asset, setAsset] = useState("XAUUSD");
  const [iv, setIv] = useState<IV>("15m");
  const [edit, setEdit] = useState(false);
  const [layouts, setLayouts] = useState<Layouts>(DEFAULT);
  const [hidden, setHidden] = useState<WId[]>([]);
  const [bp, setBp] = useState("lg");

  // Disposition sauvegardée (navigateur de l'utilisateur)
  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(STORE) || "null");
      if (s?.layouts) setLayouts(s.layouts);
      if (Array.isArray(s?.hidden)) setHidden(s.hidden);
    } catch {}
  }, []);
  const save = useCallback((l: Layouts, h: WId[]) => {
    try { localStorage.setItem(STORE, JSON.stringify({ layouts: l, hidden: h })); } catch {}
  }, []);

  // Sélection d'un actif depuis la palette de recherche (?a=ID)
  useEffect(() => {
    const a = new URLSearchParams(window.location.search).get("a");
    if (a && BY_ID[a]) setAsset(a);
    const on = (e: Event) => { const id = (e as CustomEvent<string>).detail; if (BY_ID[id]) setAsset(id); };
    window.addEventListener("select-asset", on);
    return () => window.removeEventListener("select-asset", on);
  }, []);
  const ins = BY_ID[asset];
  const { data: cal } = useApi<{ id: string; title: string; currency: string; date: string; impact: string; forecast: string }[]>("/api/calendar", 300);
  const { data: trump } = useApi<{ items: TrumpItem[] }>("/api/trump", 60);
  const { data: cot } = useApi<{ market: { id: string; name: string }; cotIndex: number; signal: string }[]>("/api/cot", 3600);
  const { data: heat } = useApi<{ cells: { id: string; name: string; d1: number }[]; strength: { d1: { ccy: string; value: number }[] } }>("/api/heatmap", 30);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);

  const events = useMemo(() => (cal || []).filter((e) => e.impact === "High" && new Date(e.date).getTime() > Date.now()).slice(0, 8), [cal]);
  const topTrump = useMemo(() => [...(trump?.items || [])].filter((i) => Date.now() - new Date(i.date).getTime() < 48 * 3600e3).sort((a, b) => b.score - a.score).slice(0, 6), [trump]);
  const cotExtremes = useMemo(() => [...(cot || [])].sort((a, b) => Math.abs(b.cotIndex - 50) - Math.abs(a.cotIndex - 50)).slice(0, 8), [cot]);
  const strength = heat?.strength.d1 || [];
  const usdUp = (strength.find((s) => s.ccy === "USD")?.value ?? 0) >= 0;
  const trumpHot = topTrump[0]?.score >= 70;

  const body = (id: WId): ReactNode => {
    const close = edit && (
      <button onClick={() => { const h = [...hidden, id]; setHidden(h); save(layouts, h); }} className="rounded-md px-1.5 text-mute hover:bg-panel-3 hover:text-down" title="Masquer">✕</button>
    );
    switch (id) {
      case "quotes":
        return (
          <div className="grid h-full grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(170px,1fr))]">
            {quotes ? KEY.map((k) => quotes.find((q) => q.id === k)).filter(Boolean).map((q) => <QuoteCard key={q!.id} q={q!} live={q!.id === "BTCUSD" ? btc?.price : undefined} />)
              : KEY.map((k) => <Skeleton key={k} className="h-full min-h-[84px]" />)}
          </div>
        );
      case "chart":
        return (
          <Panel className="h-full" halo="electric" title={<span className="flex items-center gap-2">{ins.name} <LiveDot /></span>} subtitle={ins.binance ? "Temps réel (Binance)" : "Rafraîchi toutes les 15 s"} bodyClass="p-0"
            right={<><Segmented value={iv} onChange={setIv} size="xs" options={[{ value: "5m", label: "5m" }, { value: "15m", label: "15m" }, { value: "60m", label: "1H" }, { value: "1d", label: "1J" }]} /><AssetPicker value={asset} onChange={setAsset} />{close}</>}>
            <ChartBody asset={asset} iv={iv} />
          </Panel>
        );
      case "events":
        return (
          <Panel className="h-full" halo={events.length && new Date(events[0].date).getTime() - Date.now() < 3600e3 ? "gold" : undefined} title="Publications à fort impact" subtitle="Prochaines annonces ★★★" right={<>{more("/calendar", "Calendrier →")}{close}</>} bodyClass="overflow-y-auto p-0">
            <ul className="divide-y divide-line/60">
              {cal ? events.length ? events.map((e) => (
                <li key={e.id} className="flex items-center gap-3 px-4 py-2.5">
                  <span className="text-base">{FLAGS[e.currency] || "🌐"}</span>
                  <div className="min-w-0 flex-1"><p className="truncate text-[12.5px] font-medium">{e.title}</p><p className="text-[10.5px] text-mute">{new Date(e.date).toLocaleString("fr-FR", { weekday: "short", hour: "2-digit", minute: "2-digit" })} · prév. {e.forecast || "—"}</p></div>
                  <span className="num whitespace-nowrap text-[11px] text-gold">{countdown(e.date)}</span>
                </li>
              )) : <li className="px-4 py-6 text-center text-xs text-mute">Aucune annonce majeure à venir.</li> : <li className="p-4"><Skeleton className="h-40" /></li>}
            </ul>
          </Panel>
        );
      case "strength":
        return (
          <Panel className="h-full" halo={strength.length ? (usdUp ? "up" : "down") : undefined} title="Force des devises" subtitle="Aujourd'hui" right={<>{more("/heatmap", "Heatmap →")}{close}</>} bodyClass="overflow-y-auto p-4">
            <div className="space-y-1.5">
              {strength.map((s) => {
                const max = Math.max(0.01, ...strength.map((x) => Math.abs(x.value)));
                return (
                  <div key={s.ccy} className="flex items-center gap-2 text-[11.5px]">
                    <span className="w-14">{FLAGS[s.ccy]} {s.ccy}</span>
                    <div className="relative h-2 flex-1 rounded-full bg-panel-3">
                      <div className={clsx("absolute top-0 h-full rounded-full transition-[width] duration-700", s.value >= 0 ? "left-1/2 bg-up" : "right-1/2 bg-down")} style={{ width: `${(Math.abs(s.value) / max) * 50}%` }} />
                    </div>
                    <span className={clsx("num w-14 text-right", s.value >= 0 ? "text-up" : "text-down")}>{fmtPct(s.value)}</span>
                  </div>
                );
              })}
              {!heat && <Skeleton className="h-40" />}
            </div>
          </Panel>
        );
      case "trump":
        return (
          <Panel className="h-full" halo={trumpHot ? "down" : undefined} title="Trump Monitor" subtitle="Éléments les plus impactants (48 h)" right={<>{more("/trump", "Ouvrir →")}{close}</>} bodyClass="overflow-y-auto p-0">
            {trump ? topTrump.map((i) => <TrumpCard key={i.id} it={i} compact />) : <div className="p-4"><Skeleton className="h-60" /></div>}
            {trump && !topTrump.length && <p className="p-6 text-center text-xs text-mute">Rien de notable sur 48 h.</p>}
          </Panel>
        );
      case "cot":
        return (
          <Panel className="h-full" halo="gold" title="Positionnement extrême (COT)" subtitle="Marchés les plus éloignés de la neutralité" right={<>{more("/cot", "COT →")}{close}</>} bodyClass="overflow-y-auto p-4">
            <div className="space-y-2.5">
              {cotExtremes.map((c) => (
                <div key={c.market.id} className="flex items-center gap-3 text-[12px]">
                  <span className="w-32 truncate">{c.market.name}</span>
                  <div className="relative h-1.5 flex-1 rounded-full bg-gradient-to-r from-down/40 via-panel-3 to-up/40">
                    <span className="absolute top-1/2 h-3 w-1 -translate-y-1/2 rounded-sm bg-fg shadow-[0_0_8px_rgba(255,255,255,.6)] transition-[left] duration-700" style={{ left: `calc(${c.cotIndex}% - 2px)` }} />
                  </div>
                  <Badge tone={c.cotIndex >= 60 ? "up" : c.cotIndex <= 40 ? "down" : "neutral"}>{Math.round(c.cotIndex)}</Badge>
                </div>
              ))}
              {!cot && <Skeleton className="h-48" />}
            </div>
          </Panel>
        );
      case "markets":
        return (
          <Panel className="h-full" title="Marchés du jour" subtitle="Variation sur 1 jour" right={<>{more("/heatmap", "Tout voir →")}{close}</>} bodyClass="overflow-y-auto p-4">
            <div className="grid grid-cols-3 gap-1.5">
              {(heat?.cells || []).slice(0, 18).map((c) => (
                <div key={c.id} className="rounded-lg px-2 py-2 transition-transform hover:scale-[1.03]" style={{ background: heatColor(c.d1, 2) }}>
                  <p className="truncate text-[10.5px] font-semibold text-white/90">{c.name}</p>
                  <p className="num text-[12px] font-bold text-white">{fmtPct(c.d1)}</p>
                </div>
              ))}
              {!heat && <Skeleton className="col-span-3 h-48" />}
            </div>
          </Panel>
        );
    }
  };

  const visible = (Object.keys(WIDGETS) as WId[]).filter((w) => !hidden.includes(w));
  const mobile = bp === "sm";

  return (
    <div className={clsx("space-y-3", edit && "dash-editing")}>
      <div className="-mt-1 flex flex-wrap items-center justify-end gap-2 lg:-mt-3">
        {edit && hidden.map((w) => (
          <button key={w} onClick={() => { const h = hidden.filter((x) => x !== w); setHidden(h); save(layouts, h); }}
            className="rounded-md border border-dashed border-line-2 px-2.5 py-1 text-[11px] text-dim hover:border-accent hover:text-fg">+ {WIDGETS[w]}</button>
        ))}
        {edit && (
          <button onClick={() => { setLayouts(DEFAULT); setHidden([]); save(DEFAULT, []); }} className="rounded-md px-2.5 py-1 text-[11px] text-mute hover:text-fg">Réinitialiser</button>
        )}
        {!mobile && (
          <button onClick={() => setEdit((e) => !e)} className={clsx("rounded-md px-3 py-1.5 text-[11.5px] font-semibold", edit ? "btn-electric" : "border border-line bg-panel-2/70 text-dim hover:text-fg")}>
            {edit ? "Terminer" : "Personnaliser"}
          </button>
        )}
      </div>
      {edit && <p className="text-[11px] text-mute">Glisse les blocs pour les déplacer, tire le coin en bas à droite pour les redimensionner. Ta disposition est sauvegardée sur cet appareil.</p>}
      <Grid
        containerPadding={[0, 0]}
        layouts={layouts}
        breakpoints={{ lg: 1200, md: 760, sm: 0 }}
        cols={{ lg: 12, md: 6, sm: 1 }}
        rowHeight={ROW}
        margin={[GAP, GAP]}
        isDraggable={edit && !mobile}
        isResizable={edit && !mobile}
        draggableCancel="a,button,input,select,canvas,.no-drag"
        onBreakpointChange={(b) => setBp(b)}
        onLayoutChange={(_: Layout[], all: Layouts) => { if (edit) { setLayouts(all); save(all, hidden); } }}
      >
        {visible.map((id) => <div key={id}>{body(id)}</div>)}
      </Grid>
    </div>
  );
}
