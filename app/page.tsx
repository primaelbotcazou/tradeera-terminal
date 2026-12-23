"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import clsx from "clsx";
import { Responsive, WidthProvider, type Layout, type Layouts } from "react-grid-layout";
import "react-grid-layout/css/styles.css";
import "react-resizable/css/styles.css";
import { useApi } from "@/lib/useApi";
import { useAsset } from "@/lib/useAsset";
import { Panel, Skeleton, CenterBar, RangeMark, Ccy } from "@/components/ui";
import TradingChart from "@/components/charts/TradingChart";
import { TrumpCard, type TrumpItem } from "@/components/widgets/Trump";
import { BY_ID } from "@/lib/instruments";
import { fmtPct, countdown, heatColor, timeAgo, tone } from "@/lib/format";
import { ASSET_CCY, type CalEvent } from "@/lib/chartEvents";
import { byRelease, nextRelease } from "@/lib/releases";
import { groupDuplicates } from "@/lib/trumpInsights";

const Grid = WidthProvider(Responsive);
interface CotRow { market: { id: string; name: string }; cotIndex: number; signal: string }

// --- Widgets disponibles et dispositions par défaut -------------------------------------------
type WId = "brief" | "chart" | "events" | "strength" | "trump" | "cot" | "markets";
const WIDGETS: Record<WId, string> = {
  brief: "En bref", chart: "Graphique", events: "Annonces à fort impact", strength: "Force des devises",
  trump: "Trump Monitor", cot: "Positionnement COT", markets: "Marchés du jour",
};
const ROW = 36, GAP = 12;
const DEFAULT: Layouts = {
  lg: [
    { i: "brief", x: 0, y: 0, w: 12, h: 2, minH: 2 },
    { i: "chart", x: 0, y: 2, w: 8, h: 14, minW: 5, minH: 9 },
    { i: "events", x: 8, y: 2, w: 4, h: 7, minH: 5 },
    { i: "strength", x: 8, y: 9, w: 4, h: 7, minH: 6 },
    { i: "trump", x: 0, y: 16, w: 4, h: 10, minH: 6 },
    { i: "cot", x: 4, y: 16, w: 4, h: 10, minH: 6 },
    { i: "markets", x: 8, y: 16, w: 4, h: 10, minH: 6 },
  ],
  md: [
    { i: "brief", x: 0, y: 0, w: 6, h: 2, minH: 2 },
    { i: "chart", x: 0, y: 2, w: 6, h: 13, minH: 9 },
    { i: "events", x: 0, y: 15, w: 3, h: 7 },
    { i: "strength", x: 3, y: 15, w: 3, h: 7 },
    { i: "trump", x: 0, y: 22, w: 6, h: 9 },
    { i: "cot", x: 0, y: 31, w: 3, h: 10 },
    { i: "markets", x: 3, y: 31, w: 3, h: 10 },
  ],
  sm: [
    { i: "brief", x: 0, y: 0, w: 1, h: 6 },
    { i: "chart", x: 0, y: 6, w: 1, h: 15 },
    { i: "events", x: 0, y: 21, w: 1, h: 7 },
    { i: "strength", x: 0, y: 29, w: 1, h: 7 },
    { i: "trump", x: 0, y: 36, w: 1, h: 11 },
    { i: "cot", x: 0, y: 47, w: 1, h: 10 },
    { i: "markets", x: 0, y: 57, w: 1, h: 11 },
  ],
};
const STORE = "olin-dashboard-v4";

/** Le graphique de la page Graphique, à la hauteur du bloc : on retire la place prise par ses barres d'outils. */
function ChartBlock({ asset, onAsset, tools }: { asset: string; onAsset: (id: string) => void; tools: ReactNode }) {
  const box = useRef<HTMLElement>(null);
  const [h, setH] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => {
      const bar = el.querySelector<HTMLElement>("[data-toolbar]")?.offsetHeight ?? 0;
      // Au téléphone, la ligne ouverture, haut, bas, clôture se place au-dessus du tracé
      setH(Math.max(220, el.clientHeight - bar - (el.clientWidth < 560 ? 26 : 6)));
    };
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    const bar = el.querySelector("[data-toolbar]");
    if (bar) ro.observe(bar);
    return () => ro.disconnect();
  }, []);
  return <section ref={box} className="h-full overflow-clip"><TradingChart asset={asset} onAsset={onAsset} height={h || 380} tools={tools} /></section>;
}

/** Trois faits à connaître en ouvrant la page */
function Brief({ cal, trump, cot, asset }: { cal?: CalEvent[]; trump?: TrumpItem; cot?: CotRow; asset: string }) {
  const found = cal ? nextRelease(cal, ASSET_CCY[asset] ?? []) : null;
  const cell = "flex min-w-0 flex-col justify-center rounded-xl px-5 py-1 transition-colors hover:bg-white/4";
  const label = "truncate text-[13px] text-mute", big = "mt-0.5 truncate text-[17px] font-semibold leading-snug";
  return (
    <section className="grid h-full grid-cols-[minmax(0,1fr)] md:grid-cols-[repeat(3,minmax(0,1fr))]">
      <Link href="/calendar" className={cell}>
        <p className={label}>Prochaine publication à fort impact</p>
        {found ? <>
          <p className={big}>{found.next.title}</p>
          <p className="num truncate text-[14px] text-dim">{found.next.currency}, <span className="text-gold">{countdown(found.next.date)}</span>{found.next.forecast && `, prévu ${found.next.forecast}`}{found.others > 0 && `, et ${found.others} autre${found.others > 1 ? "s" : ""}`}</p>
        </> : cal ? <p className="text-dim">Rien de majeur d&apos;annoncé.</p> : <Skeleton className="mt-1 h-11" />}
      </Link>
      <Link href="/trump" className={cell}>
        <p className={clsx(label, "num")}>{trump ? <>Trump, {timeAgo(trump.date)}, impact <span className="font-semibold text-gold">{trump.score}</span> sur 100</> : "Trump"}</p>
        {trump ? <p className="mt-0.5 line-clamp-2 text-[15px] font-semibold leading-[1.35] max-md:line-clamp-4" title={trump.title}>{trump.title}</p> : <p className="text-dim">Rien de notable depuis 24 h.</p>}
      </Link>
      <Link href={cot ? `/cot?m=${cot.market.id}` : "/cot"} className={cell}>
        <p className={label}>Position la plus tendue</p>
        {cot ? <>
          <p className={big}>{cot.market.name}</p>
          <p className="num truncate text-[14px] text-dim">Spéculateurs <span className="font-semibold text-fg">{cot.cotIndex >= 90 ? "au plus haut" : cot.cotIndex <= 10 ? "au plus bas" : cot.cotIndex >= 50 ? "en haut" : "en bas"}</span> de 3 ans, index {Math.round(cot.cotIndex)} sur 100</p>
        </> : <Skeleton className="mt-1 h-11" />}
      </Link>
    </section>
  );
}

const more = (href: string, label: string) => <Link href={href} className="text-[13px] text-accent hover:underline">{label}</Link>;

export default function Home() {
  const [asset, setAsset] = useAsset();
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
  const { data: cal } = useApi<CalEvent[]>("/api/calendar", 300);
  const { data: trump } = useApi<{ items: TrumpItem[] }>("/api/trump", 60);
  const { data: cot } = useApi<CotRow[]>("/api/cot", 900);
  const { data: heat } = useApi<{ cells: { id: string; name: string; d1: number }[]; strength: { d1: { ccy: string; value: number }[] } }>("/api/heatmap", 10);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);

  const events = useMemo(() => (cal || []).filter((e) => e.impact === "High" && new Date(e.date).getTime() > Date.now()).sort(byRelease(ASSET_CCY[asset] ?? [])).slice(0, 8), [cal, asset]);
  // Une même information reprise par plusieurs médias ne compte qu'une fois
  const topTrump = useMemo(() => groupDuplicates((trump?.items || []).filter((i) => Date.now() - new Date(i.date).getTime() < 48 * 3600e3)).sort((a, b) => b.main.score - a.main.score).slice(0, 6), [trump]);
  const strongest = topTrump.find((g) => Date.now() - new Date(g.main.date).getTime() < 24 * 3600e3)?.main;
  const cotExtremes = useMemo(() => [...(cot || [])].sort((a, b) => Math.abs(b.cotIndex - 50) - Math.abs(a.cotIndex - 50)).slice(0, 10), [cot]);
  const strength = heat?.strength.d1 || [];

  const body = (id: WId): ReactNode => {
    const close = edit && (
      <button onClick={() => { const h = [...hidden, id]; setHidden(h); save(layouts, h); }} className="rounded-md px-1.5 text-mute hover:text-fg" title="Masquer ce bloc">Masquer</button>
    );
    switch (id) {
      case "brief":
        return <Brief cal={cal} trump={strongest} cot={cotExtremes[0]} asset={asset} />;
      case "chart":
        return <ChartBlock asset={asset} onAsset={setAsset} tools={<span className="flex items-center gap-3">{more(`/chart?s=${asset}`, "Agrandir")}{close}</span>} />;
      case "events":
        return (
          <Panel className="h-full" title="Publications à fort impact" right={<>{more("/calendar", "Calendrier")}{close}</>} bodyClass="fade-b overflow-y-auto px-5">
            <ul>
              {cal ? events.length ? events.map((e, k) => (
                <li key={e.id} className="flex gap-3 border-t border-line py-2 first:border-0">
                  <Ccy code={e.currency} />
                  <div className="min-w-0 flex-1"><p className="font-medium leading-snug max-sm:line-clamp-2 sm:truncate">{e.title}</p><p className="num text-[13px] text-mute">{new Date(e.date).toLocaleString("fr-FR", { ...(Date.parse(e.date) - Date.now() < 6 * 864e5 ? { weekday: "short" } : { day: "numeric", month: "short" }), hour: "2-digit", minute: "2-digit" })}{e.forecast && `, prévu ${e.forecast}`}</p></div>
                  {e.date !== events[k - 1]?.date && <span className="num whitespace-nowrap text-[13px] text-gold">{countdown(e.date)}</span>}
                </li>
              )) : <li className="text-dim">Rien de majeur d&apos;annoncé.</li> : <li><Skeleton className="h-40" /></li>}
            </ul>
          </Panel>
        );
      case "strength": {
        const max = Math.max(0.01, ...strength.map((x) => Math.abs(x.value)));
        return (
          <Panel className="h-full" title="Force des devises aujourd'hui" right={<>{more("/heatmap", "Heatmap")}{close}</>} bodyClass="flex flex-col justify-around overflow-y-auto px-5 pb-4 pt-1">
            {strength.map((s) => (
              <div key={s.ccy} className="num flex items-center gap-3 py-[3px]">
                <Ccy code={s.ccy} /><CenterBar value={s.value} max={max} /><span className={clsx("w-16 shrink-0 text-right", tone(s.value))}>{fmtPct(s.value)}</span>
              </div>
            ))}
            {!heat && <Skeleton className="h-40" />}
          </Panel>
        );
      }
      case "trump":
        return (
          <Panel className="h-full" title="Trump, les titres marquants" right={<>{more("/trump", "Ouvrir")}{close}</>} bodyClass="fade-b overflow-y-auto">
            {trump ? topTrump.map(({ main, repeats }, k) => <TrumpCard key={main.id} it={main} repeats={repeats} compact={k ? 2 : 3} />) : <div className="p-5"><Skeleton className="h-60" /></div>}
            {trump && !topTrump.length && <p className="px-5 text-dim">Rien de notable depuis 48 h.</p>}
          </Panel>
        );
      case "cot":
        return (
          <Panel className="h-full" title="Positions les plus tendues" right={<>{more("/cot", "COT")}{close}</>} bodyClass="flex flex-col justify-between overflow-y-auto px-5 pb-4 pt-1">
            {cotExtremes.map((c) => (
              <Link href={`/cot?m=${c.market.id}`} key={c.market.id} className="num flex items-center gap-4 py-1.5 hover:text-accent">
                <span className="w-36 shrink-0 truncate">{c.market.name}</span><RangeMark value={c.cotIndex} /><span className={clsx("w-8 shrink-0 text-right font-semibold", c.cotIndex >= 90 || c.cotIndex <= 10 ? "text-fg" : "text-dim")}>{Math.round(c.cotIndex)}</span>
              </Link>
            ))}
            {cot && <p className="mt-2 text-[13px] text-mute">COT Index sur 3 ans, de 0, le plus bas, à 100, le plus haut.</p>}
            {!cot && <Skeleton className="h-48" />}
          </Panel>
        );
      case "markets":
        return (
          <Panel className="h-full" title="Marchés du jour" right={<>{more("/heatmap", "Tout voir")}{close}</>} bodyClass="overflow-y-auto pt-1">
            <div className="num grid h-full auto-rows-fr grid-cols-3 gap-1 px-3 pb-3">
              {(heat?.cells || []).slice(0, 18).map((c) => (
                <div key={c.id} className="tile flex flex-col justify-center rounded-md px-3 py-1.5" style={{ background: heatColor(c.d1, 2) }}>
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
