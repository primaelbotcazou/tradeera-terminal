"use client";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import clsx from "clsx";
import type { PineScript, VelaHandle } from "@/components/charts/VelaTerminal";
import { PINE_EXAMPLES } from "@/lib/vela/pineExamples";
import { ACCESS_COOKIE, editionOf } from "@/lib/modules";
import TradingChart from "@/components/charts/TradingChart";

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
plot(ta.sma(close, 50), "SMA 50", color=#e8b64c)`;

function loadScripts(): PineScript[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as PineScript[];
  } catch {}
  return PINE_EXAMPLES;
}

export default function ChartPage() {
  const chart = useRef<VelaHandle>(null);
  const [scripts, setScripts] = useState<PineScript[] | null>(null);
  const [symbol, setSymbol] = useState("XAUUSD");
  const [open, setOpen] = useState(false);
  // Version client : graphique de base (bougies + SMA), sans l'espace de travail Vela ni le panneau Pine
  const [proto, setProto] = useState(false);
  useEffect(() => {
    const v = document.cookie.split("; ").find((c) => c.startsWith(`${ACCESS_COOKIE}=`))?.split("=")[1];
    setProto(editionOf(v) !== "full");
  }, []);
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

  // Prototype : graphique de base (bougies + SMA), sans l'espace de travail Vela ni ses indicateurs
  if (proto) return <ProtoChart />;

  return (
    <div className="flex h-[calc(100dvh-13.5rem)] min-h-[460px] flex-col gap-3 lg:h-[calc(100dvh-7.5rem)] lg:min-h-[560px]">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1">
          {QUICK.map((q) => (
            <button key={q.s} onClick={() => go(q.s)}
              className={clsx("rounded-md border px-2.5 py-1 text-xs font-medium transition",
                symbol.replace(/^[A-Z]+:/, "") === q.s ? "border-electric bg-electric text-white" : "border-line bg-panel text-dim hover:border-line-2 hover:text-fg")}>
              {q.l}
            </button>
          ))}
        </div>
        {!proto && <button onClick={() => setOpen((o) => !o)} className={clsx("ml-auto rounded-md px-3 py-1.5 text-xs font-semibold", open ? "bg-panel-3 text-fg" : "btn-electric")}>
          {open ? "Fermer" : "Mes indicateurs"}
        </button>}
      </div>

      <div className="flex min-h-0 flex-1 gap-3">
        <div className="min-w-0 flex-1">
          {scripts && <VelaTerminal ref={chart} symbol={symbol} scripts={scripts} onSymbol={setSymbol} />}
        </div>

        {open && !proto && scripts && (
          <aside className="panel flex w-full max-w-[420px] shrink-0 flex-col overflow-hidden max-lg:absolute max-lg:inset-x-4 max-lg:bottom-4 max-lg:top-28 max-lg:z-30 max-lg:max-w-none">
            <div className="border-b border-line px-4 py-3">
              <h2 className="font-display text-[17px] text-fg">Mes indicateurs</h2>
              <p className="text-[11px] text-mute">Colle un script Pine (TradingView v5/v6) puis « Tester ». Les scripts enregistrés apparaissent aussi dans le menu Indicateurs du graphique.</p>
            </div>

            <div className="border-b border-line px-4 py-3">
              <p className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-mute">Indicateurs Olin</p>
              <div className="flex flex-wrap gap-1.5">
                {NATIVES.map((n) => (
                  <button key={n.type} onClick={() => chart.current?.addNative(n.type)} className="rounded-md border border-line bg-panel-2 px-2.5 py-1 text-xs text-dim hover:border-electric hover:text-fg">
                    + {n.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="border-b border-line px-4 py-3">
              <div className="mb-1.5 flex items-center justify-between">
                <p className="text-[10.5px] font-semibold uppercase tracking-wider text-mute">Bibliothèque Pine</p>
                <button onClick={() => pick(null)} className="text-xs text-accent hover:underline">+ Nouveau</button>
              </div>
              <ul className="max-h-36 space-y-1 overflow-y-auto">
                {scripts.map((s, i) => (
                  <li key={i} className={clsx("flex items-center gap-2 rounded-md px-2 py-1 text-xs", sel === i ? "bg-panel-3 text-fg" : "text-dim hover:bg-panel-2")}>
                    <button className="min-w-0 flex-1 truncate text-left" onClick={() => pick(i)}>{s.name}</button>
                    <button onClick={() => run(s.script)} className="shrink-0 text-accent hover:underline">Ajouter</button>
                  </li>
                ))}
                {scripts.length === 0 && <li className="text-xs text-mute">Aucun script pour l&apos;instant.</li>}
              </ul>
            </div>

            <div className="flex min-h-0 flex-1 flex-col gap-2 px-4 py-3">
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nom de l'indicateur"
                className="rounded-md border border-line bg-panel-2 px-3 py-1.5 text-sm text-fg outline-none focus:border-electric" />
              <textarea value={code} onChange={(e) => setCode(e.target.value)} spellCheck={false}
                className="num min-h-[160px] flex-1 resize-none rounded-md border border-line bg-bg px-3 py-2 font-mono text-[12px] leading-relaxed text-fg outline-none focus:border-electric" />
              {msg && <p className={clsx("text-xs", msg.ok ? "text-up" : "text-down")}>{msg.text}</p>}
              <div className="flex gap-2">
                <button disabled={busy} onClick={() => run()} className="btn-electric flex-1 rounded-md px-3 py-1.5 text-xs font-semibold disabled:opacity-50">{busy ? "Calcul…" : "Tester sur le graphique"}</button>
                <button onClick={save} className="rounded-md border border-line-2 px-3 py-1.5 text-xs text-fg hover:bg-panel-2">Enregistrer</button>
                {sel !== null && <button onClick={remove} className="rounded-md border border-line px-3 py-1.5 text-xs text-down hover:bg-panel-2">Suppr.</button>}
              </div>
            </div>
          </aside>
        )}
      </div>

    </div>
  );
}

function ProtoChart() {
  const [asset, setAsset] = useState("XAUUSD");
  const [h, setH] = useState(560);
  useEffect(() => {
    const fit = () => setH(Math.max(420, window.innerHeight - 250));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  return (
    <section className="panel fade-in min-w-0 overflow-hidden">
      <TradingChart asset={asset} onAsset={setAsset} height={h} minimal />
    </section>
  );
}
