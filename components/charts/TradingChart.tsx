"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { useApi } from "@/lib/useApi";
import { useRealtime, type RealtimeState } from "@/lib/useRealtime";
import { BY_ID } from "@/lib/instruments";
import { fmtNum, fmtPct } from "@/lib/format";
import { Skeleton, ErrorState } from "@/components/ui";
import AssetPicker from "@/components/widgets/AssetPicker";
import PriceChart, { type Candle, type ChartMarker } from "./PriceChart";

// Graphique complet : choix de l'actif, 9 unités de temps, moyennes mobiles, légende OHLC
// et statut de fraîcheur de la donnée (en direct, différé, marché fermé).

export const TIMEFRAMES = [
  { id: "1m", label: "1m", min: 1 },
  { id: "3m", label: "3m", min: 3 },
  { id: "5m", label: "5m", min: 5 },
  { id: "15m", label: "15m", min: 15 },
  { id: "30m", label: "30m", min: 30 },
  { id: "60m", label: "1H", min: 60 },
  { id: "4h", label: "4H", min: 240 },
  { id: "1d", label: "1J", min: 1440 },
  { id: "1wk", label: "1S", min: 10080 },
] as const;
export type Timeframe = (typeof TIMEFRAMES)[number]["id"];

/** Marchés suivis en priorité par Olinvest, en accès direct. */
export const FAVORITES = ["XAUUSD", "NDX", "EURUSD", "SPX", "WTI", "BTCUSD"];

const MAS = [
  { id: "ema20", label: "MME 20", n: 20, color: "rgba(232,182,76,.9)" },
  { id: "ema50", label: "MME 50", n: 50, color: "rgba(120,161,245,.9)" },
  { id: "ema200", label: "MME 200", n: 200, color: "rgba(176,132,255,.85)" },
];

const SMA_PERIODS = [9, 20, 50, 100, 200];
const SMA_COLORS = ["rgba(232,182,76,.95)", "rgba(120,161,245,.95)", "rgba(176,132,255,.9)"];

function sma(cs: Candle[], n: number) {
  const out: { time: number; value: number }[] = [];
  let sum = 0;
  cs.forEach((c, i) => {
    sum += c.close;
    if (i >= n) sum -= cs[i - n].close;
    if (i >= n - 1) out.push({ time: c.time, value: sum / n });
  });
  return out;
}

function ema(cs: Candle[], n: number) {
  const k = 2 / (n + 1);
  const out: { time: number; value: number }[] = [];
  let e = 0;
  cs.forEach((c, i) => {
    e = i === 0 ? c.close : c.close * k + e * (1 - k);
    if (i >= n - 1) out.push({ time: c.time, value: e });
  });
  return out;
}

/** Statut de fraîcheur, d'après l'âge de la dernière bougie. */
export function freshness(lastTime: number | undefined, tfMin: number, live: boolean) {
  if (live) return { label: "En direct", tone: "up" as const };
  if (!lastTime) return { label: "Non connecté", tone: "down" as const };
  const age = (Date.now() / 1000 - lastTime) / 60;
  if (tfMin >= 1440) return age < 4 * 1440 ? { label: "Données du jour", tone: "up" as const } : { label: "Ancien", tone: "down" as const };
  if (age <= tfMin + 3) return { label: "En direct", tone: "up" as const };
  if (age <= tfMin + 25) return { label: `Différé ${Math.round(age - tfMin)} min`, tone: "gold" as const };
  const d = new Date(lastTime * 1000);
  return { label: `Marché fermé · ${d.toLocaleString("fr-FR", { weekday: "short", hour: "2-digit", minute: "2-digit" })}`, tone: "neutral" as const };
}

/** Sens de la dernière variation, pendant un court instant (prix qui clignote vert ou rouge) */
function useFlash(v?: number) {
  const prev = useRef(v);
  const [dir, setDir] = useState<"up" | "down" | null>(null);
  useEffect(() => {
    const p = prev.current;
    prev.current = v;
    if (v == null || p == null || p === v) return;
    setDir(v > p ? "up" : "down");
    const t = setTimeout(() => setDir(null), 450);
    return () => clearTimeout(t);
  }, [v]);
  return dir;
}

const clock = (ms: number) => {
  const d = new Date(ms);
  return `${d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}.${String(d.getMilliseconds()).padStart(3, "0")}`;
};

/** Qualité du flux : tick par tick ou cotation chaque seconde, débit et horodatage du dernier tick */
function StreamInfo({ rt, history }: { rt: RealtimeState; history?: string }) {
  if (rt.mode === "off" || !rt.tick) return null;
  return (
    <span className="num hidden items-center gap-1.5 text-mute sm:flex" title={`Flux temps réel : ${rt.source}${history ? `\nHistorique : ${history}` : ""}`}>
      <span className={clsx("flex items-center gap-1 rounded px-1.5 py-px font-semibold ring-1 ring-inset",
        rt.mode === "tick" ? "bg-electric/15 text-accent ring-electric-2/40" : "bg-panel-3 text-dim ring-line-2")}>
        {rt.mode === "tick" ? (
          <svg viewBox="0 0 24 24" width="10" height="10" fill="currentColor"><path d="M13 2 4 14h7l-1 8 9-12h-7z" /></svg>
        ) : null}
        {rt.mode === "tick" ? "Tick par tick" : "Chaque seconde"}
      </span>
      {rt.live && <span><b className="font-semibold text-dim">{rt.tps}</b> {rt.mode === "tick" ? "ticks/s" : "maj/s"}</span>}
      <span className="text-mute/80">{clock(rt.tick.ms)}</span>
    </span>
  );
}

export function FreshDot({ label, tone }: { label: string; tone: "up" | "gold" | "down" | "neutral" }) {
  return (
    <span className={clsx("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset",
      tone === "up" ? "bg-up/10 text-up ring-up/25" : tone === "gold" ? "bg-gold/10 text-gold ring-gold/25" : tone === "down" ? "bg-down/10 text-down ring-down/25" : "bg-panel-3 text-dim ring-line-2")}>
      <span className={clsx("h-1.5 w-1.5 rounded-full", tone === "up" ? "live-dot bg-up" : tone === "gold" ? "bg-gold" : tone === "down" ? "bg-down" : "bg-mute")} />
      {label}
    </span>
  );
}

export default function TradingChart({
  asset, onAsset, tf: tfProp, onTf, markers, onMarkerClick, height = 460, title, favorites = FAVORITES, defaultMas = ["ema20", "ema50"], minimal = false,
}: {
  asset: string;
  onAsset: (id: string) => void;
  tf?: Timeframe;
  onTf?: (tf: Timeframe) => void;
  markers?: ChartMarker[];
  onMarkerClick?: (id: string) => void;
  height?: number;
  title?: React.ReactNode;
  favorites?: string[];
  defaultMas?: string[];
  /** Version épurée (prototype) : pas d'indicateurs ni de volume, seulement des SMA à ajouter */
  minimal?: boolean;
}) {
  const [tfState, setTfState] = useState<Timeframe>(tfProp ?? "15m");
  const tf = tfProp ?? tfState;
  const setTf = (t: Timeframe) => { setTfState(t); onTf?.(t); };
  const [mas, setMas] = useState<Set<string>>(new Set(defaultMas));
  const [hover, setHover] = useState<Candle | null>(null);
  const [liveBar, setLiveBar] = useState<Candle | null>(null);
  useEffect(() => setLiveBar(null), [asset, tf]);
  const ins = BY_ID[asset];
  const tfMin = TIMEFRAMES.find((t) => t.id === tf)!.min;
  const { data: raw, error } = useApi<{ id?: string; interval?: string; candles: Candle[]; source?: string }>(`/api/candles?id=${asset}&interval=${tf}`, tfMin <= 5 ? 10 : tfMin < 1440 ? 30 : 120);
  // Temps réel : chaque transaction (crypto, or et EUR/USD recalés sur le spot), sinon cotation chaque seconde
  const rt = useRealtime(asset);
  const live = rt.tick;
  // Pendant le chargement d'un autre actif ou d'une autre unité, on n'affiche pas les anciennes bougies
  const data = raw && raw.id === asset && raw.interval === tf ? raw : undefined;
  const candles = useMemo(() => data?.candles || [], [data]);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 30_000); return () => clearInterval(t); }, []);

  const [smas, setSmas] = useState<number[]>([]);
  const overlays = useMemo(() => minimal
    ? smas.map((n, i) => ({ id: `sma${i}-${n}`, color: SMA_COLORS[i % SMA_COLORS.length], data: candles.length > n ? sma(candles, n) : [] }))
    : MAS.filter((m) => mas.has(m.id) && candles.length > m.n).map((m) => ({ id: m.id, color: m.color, data: ema(candles, m.n) })), [candles, mas, smas, minimal]);
  const last = candles.at(-1);
  const bar = hover ?? (liveBar && last && liveBar.time >= last.time ? liveBar : last ?? null);
  const prevClose = useMemo(() => {
    if (!bar) return null;
    const i = candles.findIndex((c) => c.time === bar.time);
    if (i > 0) return candles[i - 1].close;
    // Bougie ouverte par le flux temps réel, pas encore dans l'historique
    return i < 0 && last && bar.time > last.time ? last.close : bar.open;
  }, [bar, candles, last]);
  const rawChg = bar && prevClose ? ((bar.close - prevClose) / prevClose) * 100 : null;
  const chg = rawChg != null && Math.abs(rawChg) < 0.005 ? 0 : rawChg; // pas de « -0,00 % »
  const digits = Math.min(ins?.digits ?? 2, 5);
  const fr = freshness(last?.time, tfMin, rt.live);
  const flash = useFlash(hover ? undefined : live?.price);

  return (
    <div className="flex min-w-0 flex-col">
      {/* Barre d'outils */}
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        {title}
        <div className="flex flex-wrap items-center gap-1">
          {favorites.map((id) => (
            <button key={id} onClick={() => onAsset(id)}
              className={clsx("rounded-md px-2 py-1 text-[11.5px] font-semibold transition-colors",
                id === asset ? "bg-electric/30 text-white ring-1 ring-inset ring-electric-2/60" : "text-dim hover:bg-panel-2 hover:text-fg")}>
              {BY_ID[id]?.name}
            </button>
          ))}
          <AssetPicker value={asset} onChange={onAsset} />
        </div>
        <div className="ml-auto flex items-center gap-2">
          <div className="flex max-w-full overflow-x-auto rounded-lg border border-line bg-panel-2 p-0.5">
            {TIMEFRAMES.map((t) => (
              <button key={t.id} onClick={() => setTf(t.id)}
                className={clsx("num rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors", t.id === tf ? "bg-electric text-white shadow-[0_0_12px_-2px_rgba(52,50,199,.9)]" : "text-mute hover:text-fg")}>
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Légende OHLC + moyennes + statut */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 pt-2 text-[11px]">
        <span className="font-display text-[15px] text-fg">{ins?.name}</span>
        {!hover && (live?.price ?? last?.close) != null && (
          <span className={clsx("num -my-0.5 rounded px-1.5 py-0.5 text-[15px] font-semibold transition-colors duration-300",
            flash === "up" ? "bg-up/20 text-up" : flash === "down" ? "bg-down/20 text-down" : "text-fg")}>
            {fmtNum(live?.price ?? last!.close, digits)}
          </span>
        )}
        {bar && (
          <span className="num flex flex-wrap gap-x-2.5 text-mute">
            <span>O <b className="font-semibold text-dim">{fmtNum(bar.open, digits)}</b></span>
            <span>H <b className="font-semibold text-dim">{fmtNum(bar.high, digits)}</b></span>
            <span>B <b className="font-semibold text-dim">{fmtNum(bar.low, digits)}</b></span>
            <span>C <b className={clsx("font-semibold", (chg ?? 0) >= 0 ? "text-up" : "text-down")}>{fmtNum(bar.close, digits)}</b></span>
            {chg != null && <b className={clsx("font-semibold", chg >= 0 ? "text-up" : "text-down")}>{fmtPct(chg)}</b>}
          </span>
        )}
        {minimal ? (
          <span className="flex flex-wrap items-center gap-1">
            {smas.map((n, i) => (
              <span key={i} className="flex items-center gap-1 rounded-md border border-line bg-panel-2 py-0.5 pl-1.5 pr-1 font-semibold">
                <span className="h-0.5 w-3 rounded" style={{ background: SMA_COLORS[i % SMA_COLORS.length] }} />SMA
                <select value={n} onChange={(e) => setSmas((l) => l.map((x, j) => (j === i ? Number(e.target.value) : x)))}
                  className="num bg-transparent text-fg outline-none">
                  {SMA_PERIODS.map((p) => <option key={p} value={p} className="bg-panel">{p}</option>)}
                </select>
                <button onClick={() => setSmas((l) => l.filter((_, j) => j !== i))} className="px-0.5 text-mute hover:text-down" aria-label="Retirer">×</button>
              </span>
            ))}
            {smas.length < 3 && (
              <button onClick={() => setSmas((l) => [...l, SMA_PERIODS.find((p) => !l.includes(p) && p >= 20) ?? 20])}
                className="rounded-md border border-dashed border-line-2 px-2 py-0.5 font-semibold text-dim transition hover:border-accent hover:text-fg">+ SMA</button>
            )}
          </span>
        ) : (
        <span className="flex items-center gap-1">
          {MAS.map((m) => (
            <button key={m.id} onClick={() => setMas((s) => { const n = new Set(s); if (n.has(m.id)) n.delete(m.id); else n.add(m.id); return n; })}
              className={clsx("flex items-center gap-1 rounded px-1.5 py-0.5 font-semibold transition-colors", mas.has(m.id) ? "text-fg" : "text-mute/70 line-through")}>
              <span className="h-0.5 w-3 rounded" style={{ background: m.color }} />{m.label}
            </button>
          ))}
        </span>
        )}
        <span className="ml-auto flex items-center gap-2">
          <StreamInfo rt={rt} history={data?.source} />
          <FreshDot {...fr} />
        </span>
      </div>

      {error ? <div className="p-4"><ErrorState error={error} hint="Essaie une autre unité de temps : certaines sources n'ont pas tout l'historique intraday." /></div>
        : !candles.length ? <div style={{ height }} className="p-4"><Skeleton className="h-full" /></div>
        : (
          <PriceChart key={`${asset}-${tf}`} candles={candles} markers={markers} height={height} intraday={tfMin < 1440}
            digits={Math.min(digits, 4)} live={live} overlays={overlays} showVolume={!minimal} onCrosshair={setHover} onMarkerClick={onMarkerClick} barSeconds={tfMin * 60} countdown={rt.live} onBar={setLiveBar} />
        )}
    </div>
  );
}
