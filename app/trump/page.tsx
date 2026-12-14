"use client";
import { useMemo, useState } from "react";
import clsx from "clsx";
import { useApi } from "@/lib/useApi";
import { Panel, Segmented, Badge, Skeleton, ErrorState, Gauge, LiveDot } from "@/components/ui";
import PriceChart, { type ChartMarker, type Candle } from "@/components/charts/PriceChart";
import AssetPicker from "@/components/widgets/AssetPicker";
import { BY_ID } from "@/lib/instruments";
import { TrumpCard, type TrumpItem } from "@/components/widgets/Trump";
import { fmtPct, tone } from "@/lib/format";
import { useBinanceTrade } from "@/lib/useBinance";

interface Agenda { date: string; time?: string; type: string; details: string; location?: string }

export default function TrumpPage() {
  const { data, error, isLoading } = useApi<{ items: TrumpItem[]; errors: string[] }>("/api/trump", 60);
  const { data: agenda, error: aErr } = useApi<Agenda[]>("/api/agenda", 1800);
  const [kind, setKind] = useState<"all" | "post" | "news">("all");
  const [minLevel, setMinLevel] = useState<"0" | "25" | "50">("0");
  const [sel, setSel] = useState<TrumpItem | null>(null);
  const [asset, setAsset] = useState("SPX");
  const [iv, setIv] = useState<"15m" | "60m">("15m");
  const ins = BY_ID[asset];
  const { data: px } = useApi<{ candles: Candle[] }>(`/api/candles?id=${asset}&interval=${iv}&range=${iv === "15m" ? "5d" : "1mo"}`, 30);
  const live = useBinanceTrade(ins.binance);
  const candles = useMemo(() => px?.candles || [], [px]);

  const items = useMemo(() => (data?.items || []).filter((i) => (kind === "all" || i.kind === kind) && i.score >= Number(minLevel)), [data, kind, minLevel]);

  // Graphique lisible : seulement les posts de Trump à impact modéré ou plus, et les actualités à fort impact
  const markers = useMemo<ChartMarker[]>(() => (data?.items || []).filter((i) => (i.kind === "post" ? i.score >= 25 : i.score >= 50) || i.id === sel?.id).map((i) => ({
    id: i.id, time: Math.floor(new Date(i.date).getTime() / 1000), position: "aboveBar", shape: "circle",
    color: i.score >= 50 ? "#f2475e" : "#e8b64c",
    // Pastille : T = post de Trump, A = actualité ; info-bulle avec l'heure et le titre
    badge: {
      label: i.kind === "post" ? "T" : "A",
      title: `${new Date(i.date).toLocaleString("fr-FR", { weekday: "short", hour: "2-digit", minute: "2-digit" })} · ${i.title.slice(0, 120)}`,
      active: sel?.id === i.id,
      weight: i.score + (i.kind === "post" ? 5 : 0),
    },
  })), [data, sel]);

  const risk = useMemo(() => {
    const recent = (data?.items || []).filter((i) => Date.now() - new Date(i.date).getTime() < 24 * 3600e3);
    if (!recent.length) return { value: 0, count: 0, high: 0 };
    const top = [...recent].sort((a, b) => b.score - a.score).slice(0, 10);
    return { value: top.reduce((s, i) => s + i.score, 0) / top.length, count: recent.length, high: recent.filter((i) => i.score >= 50).length };
  }, [data]);

  const themes = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of data?.items || []) for (const t of i.themes) m.set(t.label, (m.get(t.label) || 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [data]);

  const reaction = useMemo(() => {
    if (!sel || !candles.length) return null;
    const t = new Date(sel.date).getTime() / 1000;
    const at = (tt: number) => { let v: number | null = null; for (const c of candles) { if (c.time <= tt) v = c.close; else break; } return v; };
    const p0 = at(t);
    if (p0 == null) return null;
    const lastT = candles.at(-1)!.time;
    // Horizon pas encore atteint : on affiche le temps restant plutôt qu'un tiret
    const mv = (h: number): number | string | null => {
      const target = t + h * 3600;
      if (target <= lastT) return ((at(target)! - p0) / p0) * 100;
      const left = target - Date.now() / 1000;
      if (left > 0) return left >= 3600 ? `dans ${Math.ceil(left / 3600)} h` : `dans ${Math.ceil(left / 60)} min`;
      return "marché fermé";
    };
    return { h1: mv(1), h4: mv(4), d1: mv(24), now: ((candles.at(-1)!.close - p0) / p0) * 100 };
  }, [sel, candles]);

  const pick = (i: TrumpItem) => { setSel(i); if (i.assets[0] && BY_ID[i.assets[0].id]) setAsset(i.assets[0].id); };

  return (
    <div className="grid gap-4 fade-in xl:grid-cols-[440px_1fr]">
      <Panel
        title={<span className="flex items-center gap-2">Fil Trump <LiveDot /></span>}
        subtitle="Posts Truth Social et actualités, scorés selon leur potentiel d'impact"
        bodyClass="p-0"
        className="xl:max-h-[calc(100vh-130px)]"
      >
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2">
          <Segmented value={kind} onChange={setKind} size="xs" options={[{ value: "all", label: "Tout" }, { value: "post", label: "Posts" }, { value: "news", label: "Actus" }]} />
          <Segmented value={minLevel} onChange={setMinLevel} size="xs" options={[{ value: "0", label: "Tous" }, { value: "25", label: "Modéré +" }, { value: "50", label: "Élevé" }]} />
        </div>
        <div className="max-h-[calc(100vh-240px)] min-h-[400px] overflow-y-auto">
          {error ? <div className="p-4"><ErrorState error={error} /></div> : isLoading && !data ? (
            <div className="space-y-3 p-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div>
          ) : items.length ? items.map((i) => <TrumpCard key={i.id} it={i} active={sel?.id === i.id} onClick={() => pick(i)} />) : (
            <p className="p-6 text-center text-xs text-mute">Aucun élément pour ces filtres.</p>
          )}
          {data?.errors?.map((e) => <p key={e} className="px-4 py-2 text-[10.5px] text-down">{e}</p>)}
        </div>
      </Panel>

      <div className="space-y-4">
        <div className="grid gap-4 lg:grid-cols-[260px_1fr_1fr]">
          <Panel halo={risk.value >= 50 ? "down" : risk.value >= 25 ? "gold" : "up"} title="Indice de risque Trump" subtitle="24 dernières heures">
            <Gauge value={risk.value} min={0} max={100} size={170} label={risk.value >= 50 ? "Risque élevé" : risk.value >= 25 ? "Risque modéré" : "Calme"} sub={`${risk.count} éléments · ${risk.high} à fort impact`} />
          </Panel>
          <Panel title="Thèmes dominants" subtitle="Sur le fil en cours">
            <div className="space-y-1.5">
              {themes.map(([t, n]) => (
                <div key={t} className="flex items-center gap-2 text-[11.5px]">
                  <span className="w-36 truncate text-dim">{t}</span>
                  <div className="h-1.5 flex-1 rounded-full bg-panel-3"><div className="h-full rounded-full bg-gold/80" style={{ width: `${(n / (themes[0]?.[1] || 1)) * 100}%` }} /></div>
                  <span className="num w-6 text-right text-mute">{n}</span>
                </div>
              ))}
              {!themes.length && <p className="text-xs text-mute">—</p>}
            </div>
          </Panel>
          <Panel title="Réaction du marché" subtitle={sel ? `${ins.name} après l'élément sélectionné` : "Sélectionnez un élément du fil"}>
            {sel && reaction ? (
              <div className="grid grid-cols-2 gap-2">
                {([["+1 h", reaction.h1], ["+4 h", reaction.h4], ["+24 h", reaction.d1], ["Depuis", reaction.now]] as [string, number | string | null][]).map(([l, v]) => (
                  <div key={l} className="rounded-lg bg-panel-2 p-2">
                    <p className="text-[10px] text-mute">{l}</p>
                    {typeof v === "string" ? (
                      <p className="flex items-center gap-1 pt-1 text-[11.5px] font-semibold text-gold"><span className="live-dot h-1.5 w-1.5 rounded-full bg-gold" />{v}</p>
                    ) : <p className={clsx("num text-base font-bold", tone(v))}>{v == null ? "—" : fmtPct(v)}</p>}
                  </div>
                ))}
              </div>
            ) : <p className="text-xs text-mute">{sel ? "Élément hors de la période du graphique." : "Le graphique marque les posts de Trump (T) et les actualités à fort impact (A). Jaune = impact modéré, rouge = élevé, un chiffre = plusieurs éléments au même moment."}</p>}
          </Panel>
        </div>

        <Panel
          title={`${ins.name} · impact des déclarations`}
          subtitle={sel ? sel.title : "Pastilles : posts de Trump (T) et actualités à fort impact (A)"}
          bodyClass="p-0"
          right={<><Segmented value={iv} onChange={setIv} size="xs" options={[{ value: "15m", label: "15 min" }, { value: "60m", label: "1 h" }]} /><AssetPicker value={asset} onChange={setAsset} /></>}
        >
          {!candles.length ? <Skeleton className="m-4 h-[420px]" /> : (
            <PriceChart candles={candles} markers={markers} height={440} intraday digits={Math.min(ins.digits, 4)} live={live}
              onMarkerClick={(id) => { const it = data?.items.find((x) => x.id === id); if (it) setSel(it); }} />
          )}
        </Panel>

        <Panel title="Agenda public du président" subtitle="Source : Factba.se (agenda officiel compilé)" bodyClass="p-0">
          {aErr ? <div className="p-4"><ErrorState error={aErr} hint="L'agenda est une source complémentaire : le reste du module fonctionne." /></div> : !agenda ? <Skeleton className="m-4 h-32" /> : (
            <ul className="max-h-72 divide-y divide-line/60 overflow-y-auto">
              {agenda.length ? agenda.map((a, i) => (
                <li key={i} className="flex gap-4 px-4 py-2.5 text-[12px]">
                  <span className="num w-28 shrink-0 text-dim">{new Date(a.date + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" })} {a.time && <span className="text-mute">{a.time}</span>}</span>
                  <span className="flex-1">{a.details}</span>
                  {a.location && <span className="hidden text-mute md:block">{a.location}</span>}
                </li>
              )) : <li className="p-4 text-xs text-mute">Pas d&apos;événement public annoncé.</li>}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
