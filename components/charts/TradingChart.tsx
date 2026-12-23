"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { useApi } from "@/lib/useApi";
import { useRealtime, type RealtimeState } from "@/lib/useRealtime";
import { BY_ID } from "@/lib/instruments";
import { fmtMove, fmtNum, fmtPct, fmtPrice, tone } from "@/lib/format";
import { PulseDot, Rolling, ScrollX, Segmented, Skeleton, ErrorState } from "@/components/ui";
import AssetPicker from "@/components/widgets/AssetPicker";
import { useChartEvents, type ChartEvent, type Layers } from "@/lib/chartEvents";
import { T } from "@/lib/theme";
import { BubbleKey } from "./EventBubble";
import PriceChart, { type Candle } from "./PriceChart";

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
  { id: "ema20", label: "MME 20", n: 20, color: "#c9cfe4" },
  { id: "ema50", label: "MME 50", n: 50, color: "#7d85a8" },
  { id: "ema200", label: "MME 200", n: 200, color: "#c58bd6" },
];

const SMA_PERIODS = [9, 20, 50, 100, 200];
const SMA_COLORS = MAS.map((m) => m.color);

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

/** État du flux : une phrase courte, le détail (source, débit) en info-bulle */
function StreamInfo({ rt, history, fr }: { rt: RealtimeState; history?: string; fr: { label: string; tone: "up" | "gold" | "down" | "neutral" } }) {
  const detail = [
    rt.mode !== "off" && rt.tick ? `Flux : ${rt.source}, ${rt.mode === "tick" ? "chaque transaction" : "une cotation par seconde"}` : null,
    history ? `Historique : ${history}` : null,
  ].filter(Boolean).join("\n");
  return <span title={detail}><FreshDot {...fr} /></span>;
}

export function FreshDot({ label, tone }: { label: string; tone: "up" | "gold" | "down" | "neutral" }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] text-dim">
      <PulseDot still={tone !== "up"} className={tone === "up" ? "bg-up" : tone === "gold" ? "bg-gold" : tone === "down" ? "bg-down" : "bg-mute"} />
      {label}
    </span>
  );
}

const VIEW_KEY = "olin-chart-view";
interface View { sessions: boolean; levels: boolean }

/** Menu déroulant, fermé au clic à l'extérieur ou avec Échap */
export function Menu({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("pointerdown", out);
    window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("pointerdown", out); window.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div ref={box} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className={clsx("flex items-center gap-1.5 whitespace-nowrap py-1", open ? "text-fg" : "text-dim hover:text-fg")}>
        {label}
        <svg viewBox="0 0 12 12" width="11" height="11" className="text-mute" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="m2.5 4.5 3.5 3.5 3.5-3.5" /></svg>
      </button>
      {open && <div className="absolute right-0 top-full z-30 mt-1.5 w-max min-w-48 float card-in px-4 py-2.5">{children}</div>}
    </div>
  );
}

/** Où se trouve le prix entre le plus bas et le plus haut du jour, et si la journée bouge plus que d'habitude */
function DayRange({ price, day, digits, roomy }: { roomy: boolean; price: number; day: { low: number; high: number; ratio: number | null }; digits: number }) {
  const low = Math.min(day.low, price), high = Math.max(day.high, price);
  const at = high > low ? ((price - low) / (high - low)) * 100 : 50;
  return (
    <div className={clsx("num hidden items-center gap-2.5 text-[13px] text-dim", roomy ? "@min-[740px]:flex" : "@min-[830px]:flex")} title={day.ratio ? `Amplitude du jour : ${fmtNum(day.ratio * 100, 0)} % de la moyenne des 14 dernières séances` : undefined}>
      <span>{fmtNum(low, digits)}</span>
      <span className="groove relative h-1.5 w-24">
        <span className="absolute inset-0 rounded-full bg-linear-to-r from-down/70 via-white/10 to-up/70" />
        <span className="knob absolute -inset-y-0.5 w-1.5 transition-all duration-500" style={{ left: `calc(${at}% - 3px)` }} />
      </span>
      <span>{fmtNum(high, digits)}</span>
    </div>
  );
}

const LAYERS: { id: keyof Layers; label: string }[] = [{ id: "eco", label: "Publications" }, { id: "news", label: "Actualités" }, { id: "trump", label: "Trump" }];
const LAYER_KEY = "olin-chart-layers";

/** Case à cocher sous forme de texte, avec l'échantillon de couleur de la série */
function Toggle({ on, onClick, color, bubble, children }: { on: boolean; onClick: () => void; color?: string; bubble?: ChartEvent["kind"]; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-pressed={on} className={clsx("flex items-center gap-1.5 whitespace-nowrap py-1 max-lg:min-h-10", on ? "text-fg" : "text-mute hover:text-dim")}>
      {bubble ? <BubbleKey kind={bubble} off={!on} /> : color ? <span className="h-0.5 w-3" style={{ background: on ? color : T.line2 }} />
        : <span className={clsx("grid h-3.5 w-3.5 place-items-center rounded-xs border", on ? "border-electric-2 bg-electric-2" : "border-line-2")}>
          {on && <svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="#fff" strokeWidth="2"><path d="m2.5 6 2.5 2.5 4.5-5" /></svg>}
        </span>}
      {children}
    </button>
  );
}

export default function TradingChart({
  asset, onAsset, tf: tfProp, onTf, events: ownEvents, selectedId, focusId, onEventClick, height = 460, favorites = FAVORITES, defaultMas = ["ema20", "ema50"], minimal = false, tools, compact = false,
}: {
  asset: string;
  onAsset: (id: string) => void;
  tf?: Timeframe;
  onTf?: (tf: Timeframe) => void;
  /** Événements imposés par la page ; sinon publications, actualités et posts de Trump, au choix de l'utilisateur */
  events?: ChartEvent[];
  selectedId?: string | null;
  focusId?: string | null;
  onEventClick?: (e: ChartEvent) => void;
  height?: number;
  favorites?: string[];
  defaultMas?: string[];
  /** Version épurée (client) : pas de volume ni de MME, seulement des SMA à ajouter */
  minimal?: boolean;
  /** Boutons ajoutés à droite de la barre (disposition, plein écran) */
  tools?: React.ReactNode;
  /** Petit graphique d'une disposition à plusieurs : une seule ligne d'outils */
  compact?: boolean;
}) {
  const [tfState, setTfState] = useState<Timeframe>(tfProp ?? "15m");
  const tf = tfProp ?? tfState;
  const setTf = (t: Timeframe) => { setTfState(t); onTf?.(t); };
  const [mas, setMas] = useState<Set<string>>(new Set(defaultMas));
  // Au téléphone, les bougies seules : la place manque pour nommer les moyennes
  useEffect(() => { if (window.matchMedia("(max-width: 639px)").matches) setMas(new Set()); }, []);
  const [hover, setHover] = useState<Candle | null>(null);
  const [liveBar, setLiveBar] = useState<Candle | null>(null);
  useEffect(() => setLiveBar(null), [asset, tf]);
  const ins = BY_ID[asset];
  const tfMin = TIMEFRAMES.find((t) => t.id === tf)!.min;
  const [layers, setLayers] = useState<Layers>({ eco: true, news: true, trump: true });
  useEffect(() => { try { const v = JSON.parse(localStorage.getItem(LAYER_KEY) || "null"); if (v) setLayers((l) => ({ ...l, ...v })); } catch {} }, []);
  const toggleLayer = (id: keyof Layers) => setLayers((l) => { const n = { ...l, [id]: !l[id] }; try { localStorage.setItem(LAYER_KEY, JSON.stringify(n)); } catch {} return n; });
  const [view, setView] = useState<View>({ sessions: true, levels: true });
  useEffect(() => { try { const v = JSON.parse(localStorage.getItem(VIEW_KEY) || "null"); if (v) setView((l) => ({ ...l, ...v })); } catch {} }, []);
  const toggleView = (id: keyof View) => setView((l) => { const n = { ...l, [id]: !l[id] }; try { localStorage.setItem(VIEW_KEY, JSON.stringify(n)); } catch {} return n; });
  // Bougies journalières : variation du jour, plus haut et plus bas, niveaux de la veille
  const { data: dailyRaw } = useApi<{ id?: string; candles: Candle[] }>(`/api/candles?id=${asset}&interval=1d`, 60);
  const { data: quotes } = useApi<{ id: string; price: number; change: number }[]>("/api/quotes", 5);
  const day = useMemo(() => {
    const d = dailyRaw?.id === asset ? dailyRaw.candles : [];
    if (d.length < 16) return null;
    const cur = d[d.length - 1], prev = d[d.length - 2];
    const range = (c: Candle) => (c.high - c.low) / c.close;
    const avg = d.slice(-15, -1).reduce((a, c) => a + range(c), 0) / 14;
    return { low: cur.low, high: cur.high, prev, ratio: avg ? range(cur) / avg : null };
  }, [dailyRaw, asset]);
  // Clôture de la veille : celle qui sert à la variation affichée en tête et dans la liste de marchés
  const quote = quotes?.find((q) => q.id === asset);
  const ref = quote ? quote.price - quote.change : day?.prev.close;
  const levels = useMemo(() => (view.levels && day && tfMin < 1440 ? [
    { price: day.prev.high, label: "Haut veille" }, { price: day.prev.low, label: "Bas veille" }, { price: Number((ref ?? day.prev.close).toFixed(6)), label: "Clôture veille" },
  ] : []), [view.levels, day, tfMin, ref]);
  const allEvents = useChartEvents(asset, tfMin, layers);
  const events = ownEvents ?? allEvents;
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
  // Sans flux continu, la dernière bougie suit la cotation relevée toutes les 5 secondes : un seul prix à l'écran
  const quoted = useMemo(() => (quote && last ? { price: quote.price, time: Math.min(Math.floor(Date.now() / 1000), last.time + tfMin * 60 - 1) } : null), [quote?.price, last?.time, tfMin]); // eslint-disable-line react-hooks/exhaustive-deps
  const digits = Math.min(ins?.digits ?? 2, 5);
  const fr = freshness(last?.time, tfMin, rt.live);
  const flash = useFlash(hover ? undefined : live?.price);

  const price = live?.price ?? quote?.price ?? last?.close;
  const dayPct = price != null && ref ? (price / ref - 1) * 100 : null;

  // Touches 1 à 9 : unité de temps
  useEffect(() => {
    if (compact) return;
    const on = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) return;
      const t = TIMEFRAMES[Number(e.key) - 1];
      if (t) setTf(t.id);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  });

  const display = (
    <Menu label="Affichage">
      {tfMin < 1440 && <Toggle on={view.sessions} onClick={() => toggleView("sessions")}>Séances de Tokyo, Londres et New York</Toggle>}
      {tfMin < 1440 && <Toggle on={view.levels} onClick={() => toggleView("levels")}>Niveaux de la veille</Toggle>}
      {minimal ? (
        <>
          {smas.map((n, i) => (
            <span key={i} className="flex items-center gap-1.5 whitespace-nowrap py-1">
              <span className="h-0.5 w-3" style={{ background: SMA_COLORS[i % SMA_COLORS.length] }} />
              <label>Moyenne <select value={n} onChange={(e) => setSmas((l) => l.map((x, j) => (j === i ? Number(e.target.value) : x)))} className="num bg-transparent text-fg">
                {SMA_PERIODS.map((p) => <option key={p} value={p} className="bg-panel-2">{p}</option>)}
              </select></label>
              <button onClick={() => setSmas((l) => l.filter((_, j) => j !== i))} className="ml-auto text-mute hover:text-fg">Retirer</button>
            </span>
          ))}
          {smas.length < 3 && (
            <button onClick={() => setSmas((l) => [...l, SMA_PERIODS.find((p) => !l.includes(p) && p >= 20) ?? 20])} className="whitespace-nowrap py-1 text-accent hover:underline">Ajouter une moyenne mobile</button>
          )}
        </>
      ) : MAS.map((m) => (
        <Toggle key={m.id} color={m.color} on={mas.has(m.id)} onClick={() => setMas((s) => { const n = new Set(s); if (n.has(m.id)) n.delete(m.id); else n.add(m.id); return n; })}>{m.label}</Toggle>
      ))}
    </Menu>
  );
  const frames = compact ? TIMEFRAMES.filter((t) => ["5m", "15m", "60m", "4h", "1d"].includes(t.id)) : TIMEFRAMES;

  return (
    <div className="flex min-w-0 flex-col">
      <div data-toolbar className="@container pb-2">
        {compact ? (
          <div className="flex items-center gap-3 px-3 py-1">
            <AssetPicker value={asset} onChange={onAsset} />
            {price != null && <span className="num font-semibold">{fmtNum(price, digits)}</span>}
            {dayPct != null && <span className={clsx("num text-[13px]", dayPct >= 0 ? "text-up" : "text-down")}>{fmtMove(asset, dayPct, price!)}</span>}
            <div className="ml-auto"><Segmented value={tf} onChange={setTf} size="xs" options={frames.map((t) => ({ value: t.id, label: t.label }))} /></div>
          </div>
        ) : (
          <>
            {/* Actif, prix, journée */}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 px-5 pt-3">
              <AssetPicker value={asset} onChange={onAsset} large />
              {price != null && (
                <span className="num flex items-center gap-3">
                  <Rolling className={clsx("text-[30px] font-semibold transition-colors duration-300", flash === "up" ? "text-up" : flash === "down" ? "text-down" : "text-fg")}>{fmtPrice(asset, price, digits)}</Rolling>
                  {dayPct != null && <span className={clsx("rounded-md px-2 py-0.5 text-[15px] font-semibold", tone(dayPct), dayPct >= 0 ? "bg-up/14" : "bg-down/14")}>{fmtMove(asset, dayPct, price!)}</span>}
                </span>
              )}
              {price != null && day && <DayRange price={price} day={day} digits={digits} roomy={!tools} />}
              <span className="sm:ml-auto"><StreamInfo rt={rt} history={data?.source} fr={fr} /></span>
              <span className="ml-auto text-[13px] sm:hidden">{display}</span>
              {tools}
            </div>

            {/* Sur téléphone, où la liste de marchés est repliée : marchés favoris */}
            <div className="px-5 pt-1 text-[13px] lg:hidden"><ScrollX active={asset}><div className="flex w-max gap-4">
              {favorites.map((id) => (
                <button key={id} onClick={() => onAsset(id)} aria-pressed={id === asset} className={clsx("whitespace-nowrap py-1 max-lg:min-h-10", id === asset ? "font-semibold text-accent" : "text-dim hover:text-fg")}>{BY_ID[id]?.name}</button>
              ))}
            </div></ScrollX></div>

            {/* Unité de temps, annonces, affichage */}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 px-5 pt-2 text-[13px]">
              <div className="max-w-full" title="Touches 1 à 9 du clavier">
                <Segmented scroll value={tf} onChange={setTf} size="xs" options={frames.map((t) => ({ value: t.id, label: t.label }))} />
              </div>
              <div className="flex flex-wrap items-center gap-x-4 sm:ml-auto">
                {!ownEvents && LAYERS.map((l) => <Toggle key={l.id} bubble={l.id} on={layers[l.id]} onClick={() => toggleLayer(l.id)}>{l.label}</Toggle>)}
                <span className="max-sm:hidden">{display}</span>
              </div>
            </div>
          </>
        )}
      </div>

      {error ? <div className="p-5"><ErrorState error={error} hint="Essaie une autre unité de temps : certaines sources n'ont pas tout l'historique intraday." /></div>
        : !candles.length ? <div style={{ height }} className="p-5"><Skeleton className="h-full" /></div>
        : (
          <div className="relative">
            {bar && (
              <p className="num pointer-events-none flex flex-wrap gap-x-3 px-5 text-[13px] text-mute sm:absolute sm:left-5 sm:top-2.5 sm:z-10 sm:px-0">
                <span className="hidden sm:inline">O <span className="text-dim">{fmtNum(bar.open, digits)}</span></span>
                <span>H <span className="text-dim">{fmtNum(bar.high, digits)}</span></span>
                <span>B <span className="text-dim">{fmtNum(bar.low, digits)}</span></span>
                <span>C <span className="text-dim">{fmtNum(bar.close, digits)}</span></span>
                {chg != null && <span className={clsx("font-semibold", tone(chg))}>{fmtPct(chg)}</span>}
                {!minimal && MAS.filter((m) => mas.has(m.id)).map((m) => <span key={m.id} className="hidden sm:inline" style={{ color: m.color }}>{m.label}</span>)}
                {minimal && smas.map((n, i) => <span key={i} className="hidden sm:inline" style={{ color: SMA_COLORS[i % SMA_COLORS.length] }}>Moyenne {n}</span>)}
              </p>
            )}
            <PriceChart key={`${asset}-${tf}`} candles={candles} events={events} selectedId={selectedId} focusId={focusId} onEventClick={onEventClick} assetName={ins?.name} height={height} intraday={tfMin < 1440}
              digits={Math.min(digits, 4)} live={live ?? quoted} still={!live} overlays={overlays} showVolume={!minimal && !compact} onCrosshair={setHover} barSeconds={tfMin * 60} countdown={rt.live} onBar={setLiveBar} sessions={view.sessions} levels={levels} dayUp={dayPct == null ? undefined : dayPct >= 0} />
          </div>
        )}
    </div>
  );
}
