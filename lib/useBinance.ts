"use client";
import { useEffect, useRef, useState } from "react";

export interface LiveTick { price: number; time: number }

// Flux temps réel public Binance (websocket, sans clé) — utilisé pour la crypto.
export function useBinanceTrade(symbol?: string) {
  const [tick, setTick] = useState<LiveTick | null>(null);
  const last = useRef(0);
  useEffect(() => {
    if (!symbol) return;
    let ws: WebSocket | null = null;
    let stop = false;
    let retry: ReturnType<typeof setTimeout>;
    const open = () => {
      ws = new WebSocket(`wss://stream.binance.com:9443/ws/${symbol}@aggTrade`);
      ws.onmessage = (ev) => {
        const d = JSON.parse(ev.data);
        const now = Date.now();
        if (now - last.current < 250) return; // limite à 4 mises à jour / seconde
        last.current = now;
        setTick({ price: Number(d.p), time: Math.floor(d.T / 1000) });
      };
      ws.onclose = () => { if (!stop) retry = setTimeout(open, 3000); };
    };
    open();
    return () => { stop = true; clearTimeout(retry); ws?.close(); };
  }, [symbol]);
  return tick;
}
