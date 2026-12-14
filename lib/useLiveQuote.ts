"use client";
import { useEffect, useRef, useState } from "react";
import type { LiveTick } from "./useBinance";

const base = process.env.NEXT_PUBLIC_BASE_PATH || "";

/** Cotation temps réel par interrogation rapide du serveur (actifs hors crypto). Pause quand l'onglet est caché. */
export function useLiveQuote(id: string | null, everyMs = 2000) {
  const [tick, setTick] = useState<LiveTick | null>(null);
  const last = useRef<number | null>(null);
  useEffect(() => {
    setTick(null);
    last.current = null;
    if (!id) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const run = async () => {
      if (!document.hidden) {
        try {
          const r = await fetch(`${base}/api/tick?id=${id}`, { cache: "no-store" });
          if (r.ok) {
            const t = (await r.json()) as LiveTick;
            if (!stop && t.price !== last.current) { last.current = t.price; setTick(t); }
          }
        } catch { /* réseau : on réessaie au prochain passage */ }
      }
      if (!stop) timer = setTimeout(run, everyMs);
    };
    run();
    return () => { stop = true; clearTimeout(timer); };
  }, [id, everyMs]);
  return tick;
}
