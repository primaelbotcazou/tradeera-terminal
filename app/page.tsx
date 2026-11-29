"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { useApi } from "@/lib/useApi";
import { useBinanceTrade } from "@/lib/useBinance";
import { Panel, Segmented, Skeleton, ErrorState, Sparkline, LiveDot, Badge } from "@/components/ui";
import PriceChart, { type Candle } from "@/components/charts/PriceChart";
import AssetPicker from "@/components/widgets/AssetPicker";
import { TrumpCard, type TrumpItem } from "@/components/widgets/Trump";
import { BY_ID } from "@/lib/instruments";
import { fmtNum, fmtPct, countdown, FLAGS, heatColor } from "@/lib/format";
import type { QuoteDTO } from "@/components/TickerTape";

const KEY = ["XAUUSD", "SPX", "NDX", "EURUSD", "DXY", "BTCUSD"];
type IV = "5m" | "15m" | "60m" | "1d";
const RANGE: Record<IV, string> = { "5m": "5d", "15m": "1mo", "60m": "3mo", "1d": "2y" };

function QuoteCard({ q, live }: { q: QuoteDTO; live?: number }) {
  const price = live ?? q.price;
  const prev = q.price - q.change;
  const pct = prev ? ((price - prev) / prev) * 100 : q.changePct;
  return (
    <div className={clsx("panel flex items-center justify-between gap-2 px-4 py-3", pct >= 0 ? "glow-up" : "glow-down")}>
      <div className="min-w-0">
        <p className="truncate text-[11px] font-semibold text-dim">{q.name}</p>
        <p className="num text-lg font-bold">{fmtNum(price, Math.min(q.digits, 4))}</p>
        <p className={clsx("num text-[11.5px] font-semibold", pct >= 0 ? "text-up" : "text-down")}>{fmtPct(pct)}</p>
      </div>
      <Sparkline data={q.spark} width={84} height={34} />
    </div>
  );
}

export default function Home() {
  const { data: quotes } = useApi<QuoteDTO[]>(`/api/quotes?ids=${KEY.join(",")}`, 15);
  const btc = useBinanceTrade("btcusdt");
  const [asset, setAsset] = useState("XAUUSD");
  const [iv, setIv] = useState<IV>("15m");
  // Sélection d'un actif depuis la palette de recherche (?a=ID)
  useEffect(() => {
    const a = new URLSearchParams(window.location.search).get("a");
    if (a && BY_ID[a]) setAsset(a);
    const on = (e: Event) => { const id = (e as CustomEvent<string>).detail; if (BY_ID[id]) setAsset(id); };
    window.addEventListener("select-asset", on);
    return () => window.removeEventListener("select-asset", on);
  }, []);
  const ins = BY_ID[asset];
  const { data: px, error: pxErr } = useApi<{ candles: Candle[] }>(`/api/candles?id=${asset}&interval=${iv}&range=${RANGE[iv]}`, iv === "1d" ? 60 : 15);
  const live = useBinanceTrade(ins.binance);
  const { data: cal } = useApi<{ id: string; title: string; currency: string; date: string; impact: string; forecast: string }[]>("/api/calendar", 300);
  const { data: trump } = useApi<{ items: TrumpItem[] }>("/api/trump", 60);
  const { data: cot } = useApi<{ market: { id: string; name: string }; cotIndex: number; signal: string }[]>("/api/cot", 3600);
  const { data: heat } = useApi<{ cells: { id: string; name: string; d1: number }[]; strength: { d1: { ccy: string; value: number }[] } }>("/api/heatmap", 30);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);

  const events = useMemo(() => (cal || []).filter((e) => e.impact === "High" && new Date(e.date).getTime() > Date.now()).slice(0, 6), [cal]);
  const topTrump = useMemo(() => [...(trump?.items || [])].filter((i) => Date.now() - new Date(i.date).getTime() < 48 * 3600e3).sort((a, b) => b.score - a.score).slice(0, 4), [trump]);
  const cotExtremes = useMemo(() => [...(cot || [])].sort((a, b) => Math.abs(b.cotIndex - 50) - Math.abs(a.cotIndex - 50)).slice(0, 6), [cot]);
  const candles = px?.candles || [];

  return (
    <div className="space-y-4 fade-in">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
        {quotes ? KEY.map((id) => quotes.find((q) => q.id === id)).filter(Boolean).map((q) => <QuoteCard key={q!.id} q={q!} live={q!.id === "BTCUSD" ? btc?.price : undefined} />)
          : KEY.map((k) => <Skeleton key={k} className="h-[84px]" />)}
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
        <Panel title={<span className="flex items-center gap-2">{ins.name} <LiveDot /></span>} subtitle={ins.binance ? "Temps réel (Binance)" : "Rafraîchi toutes les 15 s"} bodyClass="p-0"
          right={<><Segmented value={iv} onChange={setIv} size="xs" options={[{ value: "5m", label: "5m" }, { value: "15m", label: "15m" }, { value: "60m", label: "1H" }, { value: "1d", label: "1J" }]} /><AssetPicker value={asset} onChange={setAsset} /></>}>
          {pxErr ? <div className="p-4"><ErrorState error={pxErr} /></div> : !candles.length ? <Skeleton className="m-4 h-[440px]" /> : (
            <PriceChart key={`${asset}-${iv}`} candles={candles} height={460} intraday={iv !== "1d"} digits={Math.min(ins.digits, 4)} live={live} />
          )}
        </Panel>
        <div className="space-y-4">
          <Panel title="Publications à fort impact" subtitle="Prochaines annonces" right={<Link href="/calendar" className="text-[11px] text-accent hover:underline">Calendrier →</Link>} bodyClass="p-0">
            <ul className="divide-y divide-line/60">
              {cal ? events.length ? events.map((e) => (
                <li key={e.id} className="flex items-center gap-3 px-4 py-2.5">
                  <span className="text-base">{FLAGS[e.currency] || "🌐"}</span>
                  <div className="min-w-0 flex-1"><p className="truncate text-[12.5px] font-medium">{e.title}</p><p className="text-[10.5px] text-mute">{new Date(e.date).toLocaleString("fr-FR", { weekday: "short", hour: "2-digit", minute: "2-digit" })} · prév. {e.forecast || "—"}</p></div>
                  <span className="num whitespace-nowrap text-[11px] text-gold">{countdown(e.date)}</span>
                </li>
              )) : <li className="px-4 py-6 text-center text-xs text-mute">Aucune annonce majeure à venir.</li> : <li className="p-4"><Skeleton className="h-40" /></li>}
            </ul>
          </Panel>
          <Panel title="Force des devises" subtitle="Aujourd'hui" right={<Link href="/heatmap" className="text-[11px] text-accent hover:underline">Heatmap →</Link>}>
            <div className="space-y-1.5">
              {(heat?.strength.d1 || []).map((s) => {
                const max = Math.max(0.01, ...(heat?.strength.d1 || []).map((x) => Math.abs(x.value)));
                return (
                  <div key={s.ccy} className="flex items-center gap-2 text-[11.5px]">
                    <span className="w-14">{FLAGS[s.ccy]} {s.ccy}</span>
                    <div className="relative h-2 flex-1 rounded-full bg-panel-3">
                      <div className={clsx("absolute top-0 h-full rounded-full", s.value >= 0 ? "left-1/2 bg-up" : "right-1/2 bg-down")} style={{ width: `${(Math.abs(s.value) / max) * 50}%` }} />
                    </div>
                    <span className={clsx("num w-14 text-right", s.value >= 0 ? "text-up" : "text-down")}>{fmtPct(s.value)}</span>
                  </div>
                );
              })}
              {!heat && <Skeleton className="h-40" />}
            </div>
          </Panel>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel title="Trump Monitor" subtitle="Éléments les plus impactants (48 h)" right={<Link href="/trump" className="text-[11px] text-accent hover:underline">Ouvrir →</Link>} bodyClass="p-0">
          {trump ? topTrump.map((i) => <TrumpCard key={i.id} it={i} compact />) : <div className="p-4"><Skeleton className="h-60" /></div>}
          {trump && !topTrump.length && <p className="p-6 text-center text-xs text-mute">Rien de notable sur 48 h.</p>}
        </Panel>
        <Panel title="Positionnement extrême (COT)" subtitle="Marchés les plus éloignés de la neutralité" right={<Link href="/cot" className="text-[11px] text-accent hover:underline">COT →</Link>}>
          <div className="space-y-2.5">
            {cotExtremes.map((c) => (
              <div key={c.market.id} className="flex items-center gap-3 text-[12px]">
                <span className="w-32 truncate">{c.market.name}</span>
                <div className="relative h-1.5 flex-1 rounded-full bg-gradient-to-r from-down/40 via-panel-3 to-up/40">
                  <span className="absolute top-1/2 h-3 w-1 -translate-y-1/2 rounded-sm bg-fg" style={{ left: `calc(${c.cotIndex}% - 2px)` }} />
                </div>
                <Badge tone={c.cotIndex >= 60 ? "up" : c.cotIndex <= 40 ? "down" : "neutral"}>{Math.round(c.cotIndex)}</Badge>
              </div>
            ))}
            {!cot && <Skeleton className="h-48" />}
          </div>
        </Panel>
        <Panel title="Marchés du jour" subtitle="Variation sur 1 jour" right={<Link href="/heatmap" className="text-[11px] text-accent hover:underline">Tout voir →</Link>}>
          <div className="grid grid-cols-3 gap-1.5">
            {(heat?.cells || []).slice(0, 18).map((c) => (
              <div key={c.id} className="rounded-lg px-2 py-2" style={{ background: heatColor(c.d1, 2) }}>
                <p className="truncate text-[10.5px] font-semibold text-white/90">{c.name}</p>
                <p className="num text-[12px] font-bold text-white">{fmtPct(c.d1)}</p>
              </div>
            ))}
            {!heat && <Skeleton className="col-span-3 h-48" />}
          </div>
        </Panel>
      </div>
    </div>
  );
}
