"use client";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import clsx from "clsx";
import type { PineScript, VelaHandle } from "@/components/charts/VelaTerminal";
import { PINE_EXAMPLES } from "@/lib/vela/pineExamples";
import EventRail from "@/components/widgets/EventRail";
import { Segmented } from "@/components/ui";
import { useEdition } from "@/lib/useEdition";
import { useAsset } from "@/lib/useAsset";
import TradingChart, { type Timeframe } from "@/components/charts/TradingChart";

const VelaTerminal = dynamic(() => import("@/components/charts/VelaTerminal").then((m) => m.VelaTerminal), { ssr: false });

const QUICK = [
  { s: "XAUUSD", l: "Or" }, { s: "EURUSD", l: "EUR/USD" }, { s: "GBPUSD", l: "GBP/USD" }, { s: "USDJPY", l: "USD/JPY" },
  { s: "SPX", l: "S&P 500" }, { s: "NDX", l: "Nasdaq" }, { s: "DAX", l: "DAX" }, { s: "DXY", l: "DXY" },
  { s: "WTI", l: "WTI" }, { s: "BTCUSDT", l: "BTC" }, { s: "ETHUSDT", l: "ETH" },
];
const NATIVES = [
  { type: "olin.cot-index", label: "COT Index (CFTC)" },
  { type: "olin.trend-ribbon", label: "Ruban de tendance" },
];
const KEY = "olin-pine-scripts";
const NEW_SCRIPT = `//@version=5
indicator("Mon indicateur", overlay=true)
plot(ta.sma(close, 50), "SMA 50", color=#d8a33f)`;

function loadScripts(): PineScript[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as PineScript[];
  } catch {}
  return PINE_EXAMPLES;
}

export default function ChartPage() {
  const edition = useEdition();
  const [view, setView] = useState<"events" | "pine">("events");
  if (!edition) return null;
  if (edition === "client") return <EventChart full={false} />;
  return (
    <>
      <div className="pb-3">
        <Segmented value={view} onChange={setView} options={[{ value: "events", label: "Prix et annonces" }, { value: "pine", label: "Indicateurs et Pine" }]} />
      </div>
      {view === "events" ? <EventChart full /> : <PineChart />}
    </>
  );
}

type Split = "1" | "2" | "4";
const SPLIT_KEY = "olin-chart-split";
interface Cell { asset: string; tf: Timeframe }
/** Graphiques ajoutés à côté du principal */
const SIDE: Cell[] = [{ asset: "NDX", tf: "15m" }, { asset: "EURUSD", tf: "15m" }, { asset: "BTCUSD", tf: "15m" }];

/** Dessin de la disposition : 1, 2 ou 4 zones */
function SplitIcon({ n }: { n: Split }) {
  return (
    <svg viewBox="0 0 16 12" width="20" height="15" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden>
      <rect x=".6" y=".6" width="14.8" height="10.8" />
      {n !== "1" && <path d="M8 .6v10.8" />}
      {n === "4" && <path d="M.6 6h14.8" />}
    </svg>
  );
}

/** Graphique avec les publications et les titres sous les bougies, et la colonne des annonces à venir */
function EventChart({ full }: { full: boolean }) {
  const [asset, setShared] = useAsset();
  const [focus, setFocus] = useState<string | null>(null);
  const [room, setRoom] = useState(640); // hauteur disponible sous la barre du haut
  const [bar, setBar] = useState(88); // hauteur de la barre d'outils du graphique, selon la largeur
  const [wide, setWide] = useState(true);
  const [split, setSplitState] = useState<Split>("1");
  const [side, setSide] = useState<Cell[]>(SIDE);
  const [active, setActive] = useState(0); // graphique dont la colonne de droite montre les annonces
  const [zoomed, setZoomed] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const setAsset = (a: string) => { setShared(a); setFocus(null); };

  useEffect(() => { const a = new URLSearchParams(location.search).get("s")?.toUpperCase(); if (a) setShared(a); }, [setShared]);
  useEffect(() => { const u = new URL(location.href); if (u.searchParams.get("s") !== asset) { u.searchParams.set("s", asset); history.replaceState(null, "", u); } }, [asset]);
  useEffect(() => {
    if (!full) return;
    try { const v = JSON.parse(localStorage.getItem(SPLIT_KEY) || "null"); if (["1", "2", "4"].includes(v?.split)) setSplitState(v.split); if (v?.side?.length === 3) setSide(v.side); } catch {}
  }, [full]);
  const save = (sp: Split, si: Cell[]) => { try { localStorage.setItem(SPLIT_KEY, JSON.stringify({ split: sp, side: si })); } catch {} };
  const setSplit = (n: Split) => { setSplitState(n); setActive(0); save(n, side); };
  const setCell = (i: number, c: Partial<Cell>) => { const n = side.map((x, k) => (k === i ? { ...x, ...c } : x)); setSide(n); save(split, n); };

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => {
      setWide(window.innerWidth >= 1024);
      setZoomed(document.fullscreenElement === el);
      setRoom(window.innerHeight - 12 - (document.fullscreenElement === el ? 12 : el.getBoundingClientRect().top + window.scrollY));
      setBar(el.querySelector<HTMLElement>("[data-toolbar]")?.offsetHeight ?? 88);
    };
    fit();
    const ro = new ResizeObserver(fit);
    const tb = el.querySelector("[data-toolbar]");
    if (tb) ro.observe(tb);
    window.addEventListener("resize", fit);
    document.addEventListener("fullscreenchange", fit);
    return () => { ro.disconnect(); window.removeEventListener("resize", fit); document.removeEventListener("fullscreenchange", fit); };
  }, []);
  const zoom = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void box.current?.requestFullscreen?.(); };
  // F : plein écran
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (e.key.toLowerCase() === "f" && !e.metaKey && !e.ctrlKey && !e.altKey && !/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) zoom(); };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  const n = full && wide ? split : "1";
  const rows = n === "4" ? 2 : 1;
  const mainH = wide ? Math.max(rows === 2 ? 200 : 420, Math.floor((room - 12 * (rows - 1)) / rows) - bar - 2) : Math.max(360, window.innerHeight * 0.58);
  const cellBar = 50;
  const cellH = Math.max(200, Math.floor((room - 12 * (rows - 1)) / rows) - cellBar - 2);
  const railAsset = active === 0 ? asset : side[active - 1].asset;

  const tools = wide && (
    <div className="flex items-center gap-1 text-mute">
      {full && (["1", "2", "4"] as Split[]).map((k) => (
        <button key={k} onClick={() => setSplit(k)} aria-pressed={split === k} aria-label={k === "1" ? "Un graphique" : `${k} graphiques`} title={k === "1" ? "Un graphique" : `${k} graphiques côte à côte`}
          className={clsx("p-1.5 hover:text-fg", split === k && "text-accent")}><SplitIcon n={k} /></button>
      ))}
      <button onClick={zoom} aria-label={zoomed ? "Quitter le plein écran" : "Plein écran"} title={zoomed ? "Quitter le plein écran (F)" : "Plein écran (F)"} className="-mr-1.5 p-1.5 hover:text-fg">
        <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4">{zoomed ? <path d="M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4" /> : <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" />}</svg>
      </button>
    </div>
  );

  return (
    <div ref={box} className="desk xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className={clsx("desk", n !== "1" && "grid-cols-2")}>
        <div className="relative" onPointerDown={() => setActive(0)}>
          {n !== "1" && active === 0 && <span className="lit absolute inset-x-0 top-0 z-10 h-[3px]" />}
          <TradingChart asset={asset} onAsset={setAsset} height={mainH} focusId={active === 0 ? focus : null} minimal={!full} tools={tools} />
        </div>
        {n !== "1" && side.slice(0, Number(n) - 1).map((c, i) => (
          <div key={i} className="relative" onPointerDown={() => setActive(i + 1)}>
            {active === i + 1 && <span className="lit absolute inset-x-0 top-0 z-10 h-[3px]" />}
            <TradingChart compact asset={c.asset} onAsset={(a) => setCell(i, { asset: a })} tf={c.tf} onTf={(tf) => setCell(i, { tf })} height={cellH} focusId={active === i + 1 ? focus : null} />
          </div>
        ))}
      </div>
      <div className="relative">
        <EventRail asset={railAsset} onFocus={setFocus} className="xl:absolute xl:inset-0" />
      </div>
    </div>
  );
}

function PineChart() {
  const chart = useRef<VelaHandle>(null);
  const [scripts, setScripts] = useState<PineScript[] | null>(null);
  const [symbol, setSymbol] = useState("XAUUSD");
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState<number | null>(null);
  const [name, setName] = useState("Mon indicateur");
  const [code, setCode] = useState(NEW_SCRIPT);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setScripts(loadScripts());
    const a = new URLSearchParams(location.search).get("s");
    if (a) setSymbol(a.toUpperCase());
  }, []);

  const persist = (next: PineScript[]) => {
    setScripts(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch {}
  };

  const pick = (i: number | null) => {
    setSel(i);
    setMsg(null);
    if (i === null) { setName("Mon indicateur"); setCode(NEW_SCRIPT); }
    else if (scripts?.[i]) { setName(scripts[i].name); setCode(scripts[i].script); }
  };

  const run = async (source = code) => {
    setBusy(true);
    setMsg(null);
    const r = (await chart.current?.runPine(source)) ?? { ok: false, error: "Graphique pas encore prêt" };
    setBusy(false);
    setMsg(r.ok ? { ok: true, text: "Ajouté au graphique." } : { ok: false, text: r.error || "Erreur" });
  };

  const save = () => {
    if (!scripts) return;
    const entry = { name: name.trim() || "Sans nom", script: code };
    const next = [...scripts];
    if (sel === null) { next.push(entry); setSel(next.length - 1); } else next[sel] = entry;
    persist(next);
    setMsg({ ok: true, text: "Enregistré dans ta bibliothèque (ce navigateur)." });
  };

  const remove = () => {
    if (!scripts || sel === null) return;
    persist(scripts.filter((_, i) => i !== sel));
    pick(null);
  };

  const go = (s: string) => { setSymbol(s); chart.current?.setSymbol(s); };

  return (
    <div className="flex h-[calc(100dvh-13rem)] min-h-[460px] flex-col overflow-clip rounded-xl border border-accent/11 bg-panel lg:h-[calc(100dvh-8.6rem)]">
      <div className="flex flex-wrap items-center gap-4 border-b border-line px-5 py-2">
        <div className="flex flex-wrap gap-x-4">
          {QUICK.map((q) => (
            <button key={q.s} onClick={() => go(q.s)}
              className={clsx("py-1 text-[14px]", symbol.replace(/^[A-Z]+:/, "") === q.s ? "font-semibold text-accent" : "text-dim hover:text-fg")}>
              {q.l}
            </button>
          ))}
        </div>
        <button onClick={() => setOpen((o) => !o)} className={clsx("ml-auto rounded-md px-3 py-1.5 text-[13px] font-semibold", open ? "bg-panel-3 text-fg" : "btn-electric")}>
          {open ? "Fermer" : "Mes indicateurs"}
        </button>
      </div>

      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1">
          {scripts && <VelaTerminal ref={chart} symbol={symbol} scripts={scripts} onSymbol={setSymbol} />}
        </div>

        {open && scripts && (
          <aside className="panel border-l border-line flex w-full max-w-[420px] shrink-0 flex-col overflow-hidden max-lg:absolute max-lg:inset-x-4 max-lg:bottom-4 max-lg:top-28 max-lg:z-30 max-lg:max-w-none">
            <div className="border-b border-line px-4 py-3">
              <h2 className="font-display text-[17px] text-fg">Mes indicateurs</h2>
              <p className="text-[13px] text-mute">Colle un script Pine (TradingView v5/v6) puis « Tester ». Les scripts enregistrés apparaissent aussi dans le menu Indicateurs du graphique.</p>
            </div>

            <div className="border-b border-line px-4 py-3">
              <p className="mb-1.5 text-[13px] font-semibold text-mute">Indicateurs Olin</p>
              <div className="flex flex-wrap gap-1.5">
                {NATIVES.map((n) => (
                  <button key={n.type} onClick={() => chart.current?.addNative(n.type)} className="rounded-md border border-line bg-panel-2 px-2.5 py-1 text-[13px] text-dim hover:border-electric hover:text-fg">
                    + {n.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="border-b border-line px-4 py-3">
              <div className="mb-1.5 flex items-center justify-between">
                <p className="text-[13px] font-semibold text-mute">Bibliothèque Pine</p>
                <button onClick={() => pick(null)} className="text-[13px] text-accent hover:underline">+ Nouveau</button>
              </div>
              <ul className="max-h-36 space-y-1 overflow-y-auto">
                {scripts.map((s, i) => (
                  <li key={i} className={clsx("flex items-center gap-2 rounded-md px-2 py-1 text-[13px]", sel === i ? "bg-panel-3 text-fg" : "text-dim hover:bg-panel-2")}>
                    <button className="min-w-0 flex-1 truncate text-left" onClick={() => pick(i)}>{s.name}</button>
                    <button onClick={() => run(s.script)} className="shrink-0 text-accent hover:underline">Ajouter</button>
                  </li>
                ))}
                {scripts.length === 0 && <li className="text-[13px] text-mute">Aucun script pour l&apos;instant.</li>}
              </ul>
            </div>

            <div className="flex min-h-0 flex-1 flex-col gap-2 px-4 py-3">
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nom de l'indicateur"
                className="rounded-md border border-line bg-panel-2 px-3 py-1.5 text-[14px] text-fg outline-none focus:border-electric" />
              <textarea value={code} onChange={(e) => setCode(e.target.value)} spellCheck={false}
                className="num min-h-[160px] flex-1 resize-none rounded-md border border-line bg-bg px-3 py-2 font-mono text-[14px] leading-relaxed text-fg outline-none focus:border-electric" />
              {msg && <p className={clsx("text-[13px]", msg.ok ? "text-up" : "text-down")}>{msg.text}</p>}
              <div className="flex gap-2">
                <button disabled={busy} onClick={() => run()} className="btn-electric flex-1 rounded-md px-3 py-1.5 text-[13px] font-semibold disabled:opacity-50">{busy ? "Calcul…" : "Tester sur le graphique"}</button>
                <button onClick={save} className="rounded-md border border-line-2 px-3 py-1.5 text-[13px] text-fg hover:bg-panel-2">Enregistrer</button>
                {sel !== null && <button onClick={remove} className="rounded-md border border-line px-3 py-1.5 text-[13px] text-down hover:bg-panel-2">Suppr.</button>}
              </div>
            </div>
          </aside>
        )}
      </div>

    </div>
  );
}
