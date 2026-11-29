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

    useImperativeHandle(ref, () => ({
      get ws() { return wsRef.current; },
      setSymbol: (s) => { void wsRef.current?.chart.setMarket({ symbol: s }); },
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
            import("@luxalgo/vela-pinets"), // AGPL-3.0 : module isolé, retirable (voir README)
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
            timeframe: "60",
            live: true,
            locale: "fr",
            theme,
            upColor: OLIN.up,
            downColor: OLIN.down,
            persist: "olin-terminal-chart",
            providers: {
              olin: () => olinProvider,
              binance: () => new BinanceProvider(),
            },
            engines: { pine: () => new pine.PineWorkerEngine() },
            indicators: scripts.map((s) => ({ name: s.name, script: s.script, language: "pine", enabled: false })),
          });
          wsRef.current = ws;
          ws.chart.on("market:changed", (m: { symbol?: string }) => { if (m?.symbol) onSymbol?.(m.symbol); });
          await ws.chart.ready();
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
        <div ref={host} className="absolute inset-0" />
        {state === "loading" && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-mute">Chargement du graphique…</div>
        )}
        {state === "error" && (
          <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-down">Le graphique n&apos;a pas pu démarrer : {err}</div>
        )}
      </div>
    );
  },
);
