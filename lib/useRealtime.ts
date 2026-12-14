"use client";
import { useEffect, useRef, useState } from "react";
import { BY_ID } from "./instruments";

// Flux de prix temps réel pour le graphique, par ordre de qualité :
//  1. Finnhub (si NEXT_PUBLIC_FINNHUB_KEY est défini) : ticks OANDA du forex et des métaux, sans recalage ;
//  2. Binance (websocket public, chaque transaction horodatée à la milliseconde) : crypto en direct ;
//     or via PAXG et EUR/USD via EUR/USDT (meilleurs prix acheteur / vendeur), recalés en continu sur le spot ;
//  3. Cotation serveur chaque seconde pour le reste (indices, autres paires).
// Les flux recalés sont coupés hors des heures d'ouverture du marché au comptant (week-end).

export interface RealtimeTick { price: number; time: number; ms: number; id: string }
export interface RealtimeState {
  tick: RealtimeTick | null;
  /** tick = chaque transaction, poll = cotation chaque seconde */
  mode: "tick" | "poll" | "off";
  source: string;
  /** Transactions (ou variations de cotation) reçues pendant la dernière seconde */
  tps: number;
  /** Le prix a bougé récemment : marché ouvert et flux actif */
  live: boolean;
}

const base = process.env.NEXT_PUBLIC_BASE_PATH || "";
const FINNHUB_KEY = process.env.NEXT_PUBLIC_FINNHUB_KEY;

/** Carnets d'ordres qui suivent le marché au comptant : on lit le milieu de fourchette en continu,
 *  puis on le recale sur le spot (l'écart résiduel est mesuré à chaque nouvelle cotation spot). */
interface Proxy { label: string; url: string; subscribe?: string; mid: (d: unknown) => number | null }
const binanceBook = (sym: string, label: string): Proxy => ({
  label, url: `wss://stream.binance.com:9443/ws/${sym}@bookTicker`,
  mid: (d) => { const m = d as { b?: string; a?: string }; return m.b && m.a ? (Number(m.b) + Number(m.a)) / 2 : null; },
});
const krakenBook = (pair: string): Proxy => ({
  label: `Kraken ${pair} recalé sur le spot`, url: "wss://ws.kraken.com/v2",
  subscribe: JSON.stringify({ method: "subscribe", params: { channel: "ticker", symbol: [pair], event_trigger: "bbo" } }),
  mid: (d) => {
    const m = d as { channel?: string; data?: { bid?: number; ask?: number }[] };
    const x = m.channel === "ticker" ? m.data?.[0] : undefined;
    return x?.bid && x?.ask ? (x.bid + x.ask) / 2 : null;
  },
});
const PROXY: Record<string, Proxy> = {
  XAUUSD: binanceBook("paxgusdt", "PAXG recalé sur l'or spot"),
  EURUSD: binanceBook("eurusdt", "EUR/USDT recalé sur l'EUR/USD"),
  GBPUSD: krakenBook("GBP/USD"), USDJPY: krakenBook("USD/JPY"), USDCHF: krakenBook("USD/CHF"),
  AUDUSD: krakenBook("AUD/USD"), USDCAD: krakenBook("USD/CAD"),
};
const FINNHUB: Record<string, string> = {
  XAUUSD: "OANDA:XAU_USD", XAGUSD: "OANDA:XAG_USD", EURUSD: "OANDA:EUR_USD", GBPUSD: "OANDA:GBP_USD", USDJPY: "OANDA:USD_JPY",
  USDCHF: "OANDA:USD_CHF", AUDUSD: "OANDA:AUD_USD", NZDUSD: "OANDA:NZD_USD", USDCAD: "OANDA:USD_CAD",
};

/** Marché au comptant (or, forex) ouvert : du dimanche 22 h au vendredi 22 h UTC, hors pause quotidienne de l'or. */
export function spotOpen(id: string, d = new Date()) {
  const day = d.getUTCDay(), h = d.getUTCHours();
  if (day === 6) return false;
  if (day === 5 && h >= 22) return false;
  if (day === 0 && h < 22) return false;
  if ((id === "XAUUSD" || id === "XAGUSD") && h === 22) return false; // pause de 23 h à minuit (Paris)
  return true;
}

export function useRealtime(id: string): RealtimeState {
  const [tick, setTick] = useState<RealtimeTick | null>(null);
  const [mode, setMode] = useState<RealtimeState["mode"]>("off");
  const [source, setSource] = useState("");
  const [tps, setTps] = useState(0);
  const [live, setLive] = useState(false);

  useEffect(() => {
    setTick(null); setTps(0); setLive(false);
    const ins = BY_ID[id];
    if (!ins) { setMode("off"); setSource(""); return; }
    let stop = false;
    let ws: WebSocket | null = null;
    let count = 0, lastMove = 0;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const later = (fn: () => void, ms: number) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };

    // Tous les ticks sont comptés ; l'écran est rafraîchi au plus 20 fois par seconde avec le dernier
    let pending: RealtimeTick | null = null, scheduled = false, lastEmit = 0;
    const flush = () => { scheduled = false; if (pending && !stop) { setTick(pending); pending = null; lastEmit = performance.now(); } };
    const emit = (price: number, ms: number, moved: boolean) => {
      if (moved) { count++; lastMove = Date.now(); }
      pending = { price, time: Math.floor(ms / 1000), ms, id };
      const wait = 50 - (performance.now() - lastEmit);
      if (wait <= 0) flush();
      else if (!scheduled) { scheduled = true; later(flush, wait); }
    };
    const liveWindow = ins.binance ? 30_000 : 120_000;
    let everySecond: (() => void) | null = null;
    const rate = setInterval(() => {
      setTps(count); count = 0;
      setLive(lastMove > 0 && Date.now() - lastMove < liveWindow);
      everySecond?.();
    }, 1000);

    const poll = (onPrice: (p: number) => void, every: number | (() => number)) => {
      const run = async () => {
        if (stop) return;
        if (!document.hidden) {
          try {
            const r = await fetch(`${base}/api/tick?id=${id}`, { cache: "no-store" });
            if (r.ok && !stop) onPrice(((await r.json()) as { price: number }).price);
          } catch { /* réseau : on réessaie au prochain passage */ }
        }
        later(run, typeof every === "number" ? every : every());
      };
      run();
    };

    const openWs = (url: string, onOpen: (w: WebSocket) => void, onMsg: (d: unknown) => void) => {
      const connect = () => {
        if (stop) return;
        const w = new WebSocket(url);
        ws = w;
        w.onopen = () => onOpen(w);
        w.onmessage = (ev) => { try { onMsg(JSON.parse(ev.data)); } catch { /* message ignoré */ } };
        w.onclose = () => { if (!stop) later(connect, 3000); };
      };
      connect();
    };

    if (FINNHUB_KEY && FINNHUB[id]) {
      // 1. Finnhub : ticks réels du marché au comptant
      setMode("tick"); setSource("Finnhub · OANDA");
      openWs(`wss://ws.finnhub.io?token=${FINNHUB_KEY}`,
        (w) => w.send(JSON.stringify({ type: "subscribe", symbol: FINNHUB[id] })),
        (d) => {
          const m = d as { type?: string; data?: { p: number; t: number }[] };
          if (m.type === "trade" && m.data?.length) for (const x of m.data) emit(x.p, x.t, true);
        });
    } else if (ins.binance) {
      // 2a. Crypto : chaque transaction Binance
      setMode("tick"); setSource("Binance");
      openWs(`wss://stream.binance.com:9443/ws/${ins.binance}@trade`, () => {}, (d) => {
        const m = d as { p: string; T: number };
        emit(Number(m.p), m.T, true);
      });
    } else if (PROXY[id]) {
      // 2b. Or, EUR/USD et forex : carnet d'ordres recalé sur le spot. Si le websocket ne passe pas
      // (réseau d'entreprise) ou que le proxy est silencieux, on revient à la cotation chaque seconde.
      const px = PROXY[id], proxyLabel = px.label;
      setMode("poll"); setSource("Cotation chaque seconde");
      let offset: number | null = null, lastProxy: number | null = null, lastProxyAt = 0, spot: number | null = null;
      const proxyOn = () => offset != null && Date.now() - lastProxyAt < 15_000 && spotOpen(id);
      everySecond = () => {
        const on = proxyOn();
        setMode(on ? "tick" : "poll");
        setSource(on ? proxyLabel : "Cotation chaque seconde");
      };
      poll((p) => {
        const prev = spot;
        spot = p;
        // L'écart proxy / spot est mesuré à chaque nouvelle cotation spot (une cotation inchangée
        // n'apporte pas d'information et freinerait les mouvements du flux), puis lissé
        if (lastProxy != null && (offset == null || p !== prev)) {
          const o = p - lastProxy;
          offset = offset == null ? o : offset * 0.7 + o * 0.3;
        }
        // Sans transaction récente sur le proxy (ou marché fermé), on affiche directement le spot
        if (offset == null || !spotOpen(id) || Date.now() - lastProxyAt > 5000) emit(p, Date.now(), prev != null && p !== prev);
      }, () => (proxyOn() ? 5000 : 1000));
      // Meilleur acheteur / vendeur en temps réel (comme un tick forex) : on suit le milieu de fourchette
      openWs(px.url, (w) => { if (px.subscribe) w.send(px.subscribe); }, (d) => {
        const mid = px.mid(d);
        if (mid == null || !isFinite(mid) || mid <= 0) return;
        lastProxyAt = Date.now();
        if (mid === lastProxy) return;
        lastProxy = mid;
        if (offset == null || spot == null || !spotOpen(id)) return;
        const v = mid + offset;
        // Garde-fou : plus de 0,5 % d'écart avec le dernier spot signale un décrochage du proxy
        if (Math.abs(v - spot) / spot > 0.005) return;
        emit(v, Date.now(), true);
      });
    } else {
      // 3. Cotation serveur chaque seconde
      setMode("poll"); setSource("Cotation chaque seconde");
      let last: number | null = null;
      poll((p) => { if (p !== last) { emit(p, Date.now(), last != null); last = p; } }, 1000);
    }

    return () => { stop = true; clearInterval(rate); timers.forEach(clearTimeout); ws?.close(); };
  }, [id]);

  // Juste après un changement d'actif, l'ancien tick ne doit jamais s'afficher sur le nouveau
  return { tick: tick?.id === id ? tick : null, mode, source, tps, live };
}
