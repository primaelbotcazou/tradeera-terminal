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
import { useAsset } from "@/lib/useAsset";
import { Panel, Rolling, Segmented, Skeleton, ErrorState, Sparkline, LiveDot, CenterBar, RangeMark, Ccy } from "@/components/ui";
import PriceChart, { type Candle } from "@/components/charts/PriceChart";
import AssetPicker from "@/components/widgets/AssetPicker";
import { TrumpCard, type TrumpItem } from "@/components/widgets/Trump";
import { BY_ID } from "@/lib/instruments";
import { fmtNum, fmtPct, countdown, heatColor } from "@/lib/format";
import { liveQuote, type QuoteDTO } from "@/components/QuoteStrip";
import { useChartEvents } from "@/lib/chartEvents";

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
const ROW = 36, GAP = 12;
const DEFAULT: Layouts = {
  lg: [
    { i: "quotes", x: 0, y: 0, w: 12, h: 2, minH: 2 },
    { i: "chart", x: 0, y: 2, w: 8, h: 13, minW: 4, minH: 8 },
    { i: "events", x: 8, y: 2, w: 4, h: 7, minH: 5 },
    { i: "strength", x: 8, y: 9, w: 4, h: 6, minH: 5 },
    { i: "trump", x: 0, y: 15, w: 4, h: 10, minH: 6 },
    { i: "cot", x: 4, y: 15, w: 4, h: 10, minH: 6 },
    { i: "markets", x: 8, y: 15, w: 4, h: 10, minH: 6 },
  ],
  md: [
    { i: "quotes", x: 0, y: 0, w: 6, h: 4, minH: 4 },
    { i: "chart", x: 0, y: 4, w: 6, h: 11, minH: 8 },
    { i: "events", x: 0, y: 15, w: 3, h: 7 },
    { i: "strength", x: 3, y: 15, w: 3, h: 7 },
    { i: "trump", x: 0, y: 22, w: 6, h: 9 },
    { i: "cot", x: 0, y: 31, w: 3, h: 9 },
    { i: "markets", x: 3, y: 31, w: 3, h: 9 },
  ],
  sm: [
    { i: "quotes", x: 0, y: 0, w: 1, h: 6 },
    { i: "chart", x: 0, y: 6, w: 1, h: 10 },
    { i: "events", x: 0, y: 16, w: 1, h: 7 },
    { i: "strength", x: 0, y: 23, w: 1, h: 7 },
    { i: "trump", x: 0, y: 30, w: 1, h: 10 },
    { i: "cot", x: 0, y: 40, w: 1, h: 8 },
    { i: "markets", x: 0, y: 48, w: 1, h: 9 },
  ],
};
const STORE = "olin-dashboard-v3";

function QuoteCell({ q, live }: { q: QuoteDTO; live?: number }) {
  const { price, pct } = liveQuote(q, live);
  return (
    <div className="num flex items-center justify-between gap-2 px-4 py-2">
      <div className="min-w-0">
        <p className="truncate text-[13px] text-dim">{q.name}</p>
        <p className={clsx("text-[20px] font-semibold leading-tight", useFlash(price))}><Rolling>{fmtNum(price, Math.min(q.digits, 4))}</Rolling></p>
        <p className={clsx("text-[13px]", pct >= 0 ? "text-up" : "text-down")}>{fmtPct(pct)}</p>
      </div>
      <Sparkline data={q.spark} width={52} height={30} color={pct >= 0 ? "var(--color-up)" : "var(--color-down)"} />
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

const LAYERS = { eco: true, news: true, trump: true };

function ChartBody({ asset, iv }: { asset: string; iv: IV }) {
  const ins = BY_ID[asset];
  const { data: px, error } = useApi<{ candles: Candle[] }>(`/api/candles?id=${asset}&interval=${iv}&range=${RANGE[iv]}`, iv === "1d" ? 60 : 15);
  const live = useBinanceTrade(ins.binance);
  const [ref, h] = useHeight<HTMLDivElement>();
  const candles = px?.candles || [];
  const min = iv === "1d" ? 1440 : parseInt(iv);
  const events = useChartEvents(asset, min, LAYERS);
  return (
    <div ref={ref} className="h-full min-h-0">
      {error ? <div className="p-4"><ErrorState error={error} /></div>
        : !candles.length || !h ? <Skeleton className="m-4 h-[calc(100%-2rem)]" />
        : <PriceChart key={`${asset}-${iv}`} candles={candles} height={h} events={events} assetName={ins.name} barSeconds={min * 60} intraday={iv !== "1d"} digits={Math.min(ins.digits, 4)} live={live} />}
    </div>
  );
}

const more = (href: string, label: string) => <Link href={href} className="text-[13px] text-accent hover:underline">{label}</Link>;

export default function Home() {
  const { data: quotes } = useApi<QuoteDTO[]>(`/api/quotes?ids=${KEY.join(",")}`, 15);
  const btc = useBinanceTrade("btcusdt");
  const [asset, setAsset] = useAsset();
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

  const body = (id: WId): ReactNode => {
    const close = edit && (
      <button onClick={() => { const h = [...hidden, id]; setHidden(h); save(layouts, h); }} className="rounded-md px-1.5 text-mute hover:text-fg" title="Masquer ce bloc">Masquer</button>
    );
    switch (id) {
      case "quotes":
        return (
          <section className="desk h-full grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
            {quotes ? KEY.map((k) => quotes.find((q) => q.id === k)).filter(Boolean).map((q) => <QuoteCell key={q!.id} q={q!} live={q!.id === "BTCUSD" ? btc?.price : undefined} />)
              : KEY.map((k) => <div key={k} className="p-4"><Skeleton className="h-full min-h-14" /></div>)}
          </section>
        );
      case "chart":
        return (
          <Panel className="h-full" title={<AssetPicker value={asset} onChange={setAsset} large />} bodyClass=""
            right={<><Segmented value={iv} onChange={setIv} size="xs" options={[{ value: "5m", label: "5m" }, { value: "15m", label: "15m" }, { value: "60m", label: "1H" }, { value: "1d", label: "1J" }]} />{ins.binance && <LiveDot />}{more(`/chart?s=${asset}`, "Agrandir")}{close}</>}>
            <ChartBody asset={asset} iv={iv} />
          </Panel>
        );
      case "events":
        return (
          <Panel className="h-full" title="Publications à fort impact" right={<>{more("/calendar", "Calendrier")}{close}</>} bodyClass="overflow-y-auto px-5 pb-3">
            <ul>
              {cal ? events.length ? events.map((e) => (
                <li key={e.id} className="flex gap-3 border-t border-line py-2 first:border-0">
                  <Ccy code={e.currency} />
                  <div className="min-w-0 flex-1"><p className="truncate font-medium">{e.title}</p><p className="num text-[13px] text-mute">{new Date(e.date).toLocaleString("fr-FR", { weekday: "short", hour: "2-digit", minute: "2-digit" })}{e.forecast && `, prévu ${e.forecast}`}</p></div>
                  <span className="num whitespace-nowrap text-[13px] text-gold">{countdown(e.date)}</span>
                </li>
              )) : <li className="text-dim">Rien de majeur d&apos;ici la fin de la semaine prochaine.</li> : <li><Skeleton className="h-40" /></li>}
            </ul>
          </Panel>
        );
      case "strength": {
        const max = Math.max(0.01, ...strength.map((x) => Math.abs(x.value)));
        return (
          <Panel className="h-full" title="Force des devises aujourd'hui" right={<>{more("/heatmap", "Heatmap")}{close}</>} bodyClass="overflow-y-auto px-5 pb-4 pt-1">
            {strength.map((s) => (
              <div key={s.ccy} className="num flex items-center gap-3 py-1">
                <Ccy code={s.ccy} /><CenterBar value={s.value} max={max} /><span className={clsx("w-16 shrink-0 text-right", s.value >= 0 ? "text-up" : "text-down")}>{fmtPct(s.value)}</span>
              </div>
            ))}
            {!heat && <Skeleton className="h-40" />}
          </Panel>
        );
      }
      case "trump":
        return (
          <Panel className="h-full" title="Trump, les titres marquants" right={<>{more("/trump", "Ouvrir")}{close}</>} bodyClass="overflow-y-auto">
            {trump ? topTrump.map((i) => <TrumpCard key={i.id} it={i} compact />) : <div className="p-5"><Skeleton className="h-60" /></div>}
            {trump && !topTrump.length && <p className="px-5 text-dim">Rien de notable depuis 48 h.</p>}
          </Panel>
        );
      case "cot":
        return (
          <Panel className="h-full" title="Positions les plus tendues" right={<>{more("/cot", "COT")}{close}</>} bodyClass="overflow-y-auto px-5 pb-4 pt-1">
            {cotExtremes.map((c) => (
              <Link href={`/cot?m=${c.market.id}`} key={c.market.id} className="num flex items-center gap-4 py-1.5 hover:text-accent">
                <span className="w-32 shrink-0 truncate">{c.market.name}</span><RangeMark value={c.cotIndex} /><span className={clsx("w-8 shrink-0 text-right font-semibold", c.cotIndex >= 90 ? "text-up" : c.cotIndex <= 10 ? "text-down" : "text-fg")}>{Math.round(c.cotIndex)}</span>
              </Link>
            ))}
            {cot && <p className="mt-2 text-[13px] text-mute">COT Index sur 3 ans, de 0 (vendeur) à 100 (acheteur).</p>}
            {!cot && <Skeleton className="h-48" />}
          </Panel>
        );
      case "markets":
        return (
          <Panel className="h-full" title="Marchés du jour" right={<>{more("/heatmap", "Tout voir")}{close}</>} bodyClass="overflow-y-auto pt-1">
            <div className="num grid grid-cols-3 gap-1 px-3 pb-3">
              {(heat?.cells || []).slice(0, 18).map((c) => (
                <div key={c.id} className="tile rounded-md px-3 py-2" style={{ background: heatColor(c.d1, 2) }}>
                  <p className="truncate text-[13px]">{c.name}</p><p className="font-semibold">{fmtPct(c.d1)}</p>
                </div>
              ))}
              {!heat && <Skeleton className="col-span-3 m-5 h-48" />}
            </div>
          </Panel>
        );
    }
  };

  const visible = (Object.keys(WIDGETS) as WId[]).filter((w) => !hidden.includes(w));
  const mobile = bp === "sm";

  return (
    <div className={clsx("relative flex flex-col overflow-x-clip", edit && "dash-editing")}>
      {!mobile && (
        <div className={clsx("flex flex-wrap items-center gap-4 px-2 text-[13px]", edit ? "pb-3" : "order-last justify-end pt-2")}>
          {edit && <p className="mr-auto text-dim">Glisse les blocs pour les déplacer, tire le coin en bas à droite pour les agrandir. La disposition reste sur cet appareil.</p>}
          {edit && hidden.map((w) => (
            <button key={w} onClick={() => { const h = hidden.filter((x) => x !== w); setHidden(h); save(layouts, h); }} className="text-accent hover:underline">Afficher {WIDGETS[w].toLowerCase()}</button>
          ))}
          {edit && <button onClick={() => { setLayouts(DEFAULT); setHidden([]); save(DEFAULT, []); }} className="text-dim hover:text-fg">Réinitialiser</button>}
          <button onClick={() => setEdit((e) => !e)} className={edit ? "btn-electric px-3 py-1 font-medium" : "text-dim hover:text-fg"}>{edit ? "Terminer" : "Personnaliser la page"}</button>
        </div>
      )}
      <Grid className="dash"
        containerPadding={[0, 0]}
        layouts={layouts}
        breakpoints={{ lg: 1100, md: 760, sm: 0 }}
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
