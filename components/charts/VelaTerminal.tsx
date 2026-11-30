"use client";
// Espace graphique complet (style TradingView) propulsé par Vela™ de LuxAlgo.
// Chargé uniquement côté navigateur : Vela dessine en WebGL/Canvas.
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { VelaWorkspace } from "@luxalgo/vela/workspace";

export interface PineScript { name: string; script: string }
export interface VelaHandle {
  ws: VelaWorkspace | null;
  setSymbol: (symbol: string) => void;
  runPine: (source: string) => Promise<{ ok: boolean; error?: string }>;
  addNative: (type: string) => void;
}

const OLIN = {
  bg: "#05071c", panel: "#0a0d2e", panel2: "#10143a", line: "#1c2152", fg: "#e8ecf4", dim: "#a3b0c4",
  electric: "#4a48e0", up: "#1fcf8a", down: "#f2475e",
};

export const VelaTerminal = forwardRef<VelaHandle, { symbol: string; scripts: PineScript[]; onSymbol?: (s: string) => void }>(
  function VelaTerminal({ symbol, scripts, onSymbol }, ref) {
    const host = useRef<HTMLDivElement>(null);
    const wsRef = useRef<VelaWorkspace | null>(null);
    const [state, setState] = useState<"loading" | "ready" | "error">("loading");
    const [err, setErr] = useState("");
    const [dataErr, setDataErr] = useState<string | null>(null);
    const [proxyNote, setProxyNote] = useState<string | null>(null);

    useEffect(() => {
      const on = (e: Event) => setDataErr((e as CustomEvent<{ id: string }>).detail.id);
      const px = (e: Event) => setProxyNote((e as CustomEvent<{ label: string }>).detail.label);
      window.addEventListener("olin-data-error", on);
      window.addEventListener("olin-data-proxy", px);
      return () => { window.removeEventListener("olin-data-error", on); window.removeEventListener("olin-data-proxy", px); };
    }, []);

    useImperativeHandle(ref, () => ({
      get ws() { return wsRef.current; },
      setSymbol: (s) => { setDataErr(null); setProxyNote(null); void wsRef.current?.chart.setMarket({ symbol: s }); },
      runPine: async (source) => {
        const chart = wsRef.current?.chart;
        if (!chart) return { ok: false, error: "Graphique pas encore prêt" };
        const r = await chart.runIndicator(source, { language: "pine" });
        return r.ok ? { ok: true } : { ok: false, error: String((r as { error?: unknown }).error ?? "Erreur de script") };
      },
      addNative: (type) => { wsRef.current?.chart.addNativeIndicator(type); },
    }), []);

    useEffect(() => {
      let disposed = false;
      (async () => {
        try {
          const [{ VelaWorkspace }, { createTheme }, { BinanceProvider }, { registerLocale }, fr, pine, { olinProvider }] = await Promise.all([
            import("@luxalgo/vela/workspace"),
            import("@luxalgo/vela"),
            import("@luxalgo/vela/providers/binance"),
            import("@luxalgo/vela/plugin"),
            import("@luxalgo/vela/locales/fr"),
            // AGPL-3.0 : module isolé, retirable (voir README). Non bloquant s'il échoue.
            import("@luxalgo/vela-pinets").catch((e) => { console.warn("Moteur Pine indisponible", e); return null; }),
            import("@/lib/vela/olinProvider"),
            import("@/lib/vela/indicators"),
          ]);
          if (disposed || !host.current) return;
          registerLocale(fr.default);
          const theme = createTheme({
            base: "dark",
            accent: OLIN.electric,
            radius: "md",
            font: "Inter, system-ui, sans-serif",
            colors: { background: OLIN.bg },
            tokens: { "surface-elev": OLIN.panel2 },
          });
          const ws = new VelaWorkspace(host.current, {
            layout: false,
            symbol,
            timeframe: "D",
            live: true,
            locale: "fr",
            theme,
            upColor: OLIN.up,
            downColor: OLIN.down,
            persist: "olin-terminal-chart-v2",
            providers: {
              olin: () => olinProvider,
              binance: () => new BinanceProvider(),
            },
            ...(pine ? { engines: { pine: () => new pine.PineWorkerEngine() } } : {}),
            indicators: scripts.map((s) => ({ name: s.name, script: s.script, language: "pine", enabled: false })),
          });
          wsRef.current = ws;
          // Pas de filigrane Vela sur le graphique : l'attribution figure en pied de page.
          const noMark = () => { for (const c of ws.cells()) c.chart?.renderer.set("attribution", false); ws.chart.renderer.set("attribution", false); };
          noMark();
          ws.chart.on("market:changed", noMark);
          // Annonces éco à fort impact en étiquettes sur l'axe du temps.
          const { ecoMarks } = await import("@/lib/vela/ecoMarks");
          const eco = ws.chart.marks.defineGroup({ id: "eco", label: "Annonces éco ★★★" });
          const loadMarks = () => { const sym = ws.chart.market?.symbol ?? symbol; void ecoMarks(sym).then((m) => { if (!disposed) eco.set(m); }).catch(() => {}); };
          loadMarks();
          ws.chart.on("market:changed", loadMarks);
          // Le graphique peut rester sans données (source indisponible) : on retire l'écran de chargement.
          setTimeout(() => { if (!disposed) setState((st) => (st === "loading" ? "ready" : st)); }, 12000);
          ws.chart.on("market:changed", (m: { symbol?: string }) => { if (m?.symbol) onSymbol?.(m.symbol); });
          await ws.chart.ready();
          noMark();
          if (!disposed) setState("ready");
        } catch (e) {
          console.error(e);
          if (!disposed) { setErr(e instanceof Error ? e.message : String(e)); setState("error"); }
        }
      })();
      return () => { disposed = true; wsRef.current?.destroy(); wsRef.current = null; };
      // Le workspace est créé une seule fois ; symbole et scripts changent ensuite via le handle.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return (
      <div className="relative h-full w-full overflow-hidden rounded-xl border border-line bg-bg">
        <div ref={host} className="olin-vela absolute inset-0" />
        {state === "loading" && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-mute">Chargement du graphique…</div>
        )}
        {dataErr && state !== "error" && (
          <div className="absolute left-1/2 top-16 z-10 -translate-x-1/2 rounded-lg border border-down/40 bg-panel px-4 py-2.5 text-center text-xs text-dim shadow-xl">
            Données momentanément indisponibles pour <b className="text-fg">{dataErr}</b> (source de prix saturée).
            <button onClick={() => { setDataErr(null); void wsRef.current?.chart.setMarket({ symbol: "BTCUSDT" }); }} className="ml-2 text-accent hover:underline">Voir le Bitcoin</button>
            <button onClick={() => setDataErr(null)} className="ml-2 text-mute hover:text-fg">✕</button>
          </div>
        )}
        {proxyNote && !dataErr && (
          <div className="absolute bottom-12 left-1/2 z-10 -translate-x-1/2 rounded-md border border-line bg-panel/90 px-3 py-1.5 text-[11px] text-dim">
            Source principale lente : prix affichés via {proxyNote}.
            <button onClick={() => setProxyNote(null)} className="ml-2 text-mute hover:text-fg">✕</button>
          </div>
        )}
        {state === "error" && (
          <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-down">Le graphique n&apos;a pas pu démarrer : {err}</div>
        )}
      </div>
    );
  },
);
