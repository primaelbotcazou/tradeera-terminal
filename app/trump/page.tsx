"use client";
import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { useApi } from "@/lib/useApi";
import { Panel, Segmented, Badge, Skeleton, ErrorState, Gauge, LiveDot } from "@/components/ui";
import { type ChartMarker, type Candle } from "@/components/charts/PriceChart";
import TradingChart, { FreshDot, TIMEFRAMES, type Timeframe } from "@/components/charts/TradingChart";
import { BY_ID } from "@/lib/instruments";
import { useEdition } from "@/lib/useEdition";
import { TrumpCard, ScoreRing, type TrumpItem } from "@/components/widgets/Trump";
import { fmtPct, tone, timeAgo } from "@/lib/format";
import {
  enrichAgenda, dayRisk, groupDuplicates, marketRead, nyToday, fmtClock, untilLabel, EVENT_META,
  type AgendaRaw, type AgendaEvent,
} from "@/lib/trumpInsights";

type Tz = "Europe/Paris" | "America/New_York";
const IMAGE_ONLY = /^(view image|view video|\[?image\]?|\[?video\]?|)$/i;

const dayLabel = (d: string, today: string) => {
  const diff = Math.round((Date.parse(d) - Date.parse(today)) / 864e5);
  if (diff === 0) return "Aujourd'hui";
  if (diff === -1) return "Hier";
  if (diff === 1) return "Demain";
  return new Date(d + "T12:00:00Z").toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
};

function StatCard({ label, children, foot, accent }: { label: string; children: React.ReactNode; foot?: React.ReactNode; accent?: "up" | "down" | "gold" | "electric" }) {
  return (
    <section className={clsx("panel relative flex min-h-[118px] flex-col justify-between overflow-hidden px-4 py-3", accent && `halo halo-${accent}`)}>
      <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-mute">{label}</p>
      <div className="mt-1 min-w-0 flex-1">{children}</div>
      {foot && <div className="mt-1.5 text-[10.5px] text-mute">{foot}</div>}
    </section>
  );
}

export default function TrumpPage() {
  const proto = useEdition() === "proto";
  const { data, error, isLoading } = useApi<{ items: TrumpItem[]; errors: string[] }>("/api/trump", 60);
  const { data: agendaRaw, error: aErr } = useApi<AgendaRaw[]>("/api/agenda", 600);
  const [kind, setKind] = useState<"all" | "post" | "high">("all");
  const [sel, setSel] = useState<TrumpItem | null>(null);
  const [asset, setAsset] = useState("XAUUSD");
  const [tf, setTf] = useState<Timeframe>("15m");
  const [tz, setTz] = useState<Tz>("Europe/Paris");
  const [keyOnly, setKeyOnly] = useState<"key" | "all">("key");
  const [showMethod, setShowMethod] = useState(false);
  const [updated, setUpdated] = useState<number | null>(null);
  const [, tick] = useState(0);
  useEffect(() => { if (data) setUpdated(Date.now()); }, [data]);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 30_000); return () => clearInterval(t); }, []);

  // Mêmes bougies que le graphique (même adresse : la requête est partagée)
  const tfMin = TIMEFRAMES.find((t) => t.id === tf)!.min;
  const { data: px } = useApi<{ candles: Candle[] }>(`/api/candles?id=${asset}&interval=${tf}`, tfMin <= 5 ? 10 : tfMin < 1440 ? 30 : 120);
  const candles = useMemo(() => px?.candles || [], [px]);
  const ins = BY_ID[asset];

  const all = useMemo(() => data?.items || [], [data]);
  const groups = useMemo(() => groupDuplicates(all), [all]);
  const feed = useMemo(() => groups.filter(({ main }) => kind === "all" || (kind === "post" ? main.kind === "post" : main.score >= 50)), [groups, kind]);

  const agenda = useMemo(() => enrichAgenda(agendaRaw || []), [agendaRaw]);
  const today = nyToday();
  const days = useMemo(() => [...new Set(agenda.map((e) => e.date))].sort(), [agenda]);
  const [day, setDay] = useState<string | null>(null);
  const curDay = day ?? (days.includes(today) ? today : days.at(-1) ?? today);
  const dayEvents = agenda.filter((e) => e.date === curDay && (keyOnly === "all" || EVENT_META[e.kind].key || e.filmed));

  const now = Date.now();
  // Dernier post avec du texte (les posts « image seule » n'apportent rien au bandeau)
  const lastPost = all.find((i) => i.kind === "post" && !IMAGE_ONLY.test(i.title.trim()));
  const nextEvent = agenda.find((e) => e.at != null && e.at > now && (EVENT_META[e.kind].key || e.filmed)) ?? agenda.find((e) => e.at != null && e.at > now);
  const lastPlace = [...agenda].reverse().find((e) => e.at != null && e.at <= now && e.location);
  const risk = useMemo(() => dayRisk(agenda, all, today), [agenda, all, today]);

  // Biais Trump sur 24 h pour les marchés Olinvest : somme des directions pondérées par l'impact
  const bias = useMemo(() => {
    const since = Date.now() - 24 * 3600e3;
    // Pour chaque marché : moyenne des directions pondérée par le score, sur les titres qui le concernent
    // (+100 = tous les titres poussent dans le même sens, 0 = signaux contradictoires ou absents)
    const acc = { gold: [0, 0], nasdaq: [0, 0], eurusd: [0, 0], n: 0 };
    for (const { main } of groups) {
      if (new Date(main.date).getTime() < since || main.score < 25) continue;
      const r = marketRead(main);
      for (const k of ["gold", "nasdaq", "eurusd"] as const) if (r[k]) { acc[k][0] += r[k] * main.score; acc[k][1] += main.score; }
      acc.n++;
    }
    const norm = ([s, w]: number[]) => (w ? (s / w) * 100 : 0);
    return { gold: norm(acc.gold), nasdaq: norm(acc.nasdaq), eurusd: norm(acc.eurusd), n: acc.n };
  }, [groups]);

  const themes = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of all) for (const t of i.themes) m.set(t.label, (m.get(t.label) || 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]).slice(0, 7);
  }, [all]);

  // Pastilles du graphique : posts de Trump et actualités à fort impact seulement
  const markers = useMemo<ChartMarker[]>(() => all.filter((i) => (i.kind === "post" ? i.score >= 25 : i.score >= 50) || i.id === sel?.id).map((i) => ({
    id: i.id, time: Math.floor(new Date(i.date).getTime() / 1000), position: "aboveBar", shape: "circle",
    color: i.score >= 50 ? "#f2475e" : "#e8b64c",
    badge: {
      label: i.kind === "post" ? "T" : "A",
      title: `${new Date(i.date).toLocaleString("fr-FR", { weekday: "short", hour: "2-digit", minute: "2-digit" })} · ${i.title.slice(0, 120)}`,
      active: sel?.id === i.id,
      weight: i.score + (i.kind === "post" ? 5 : 0),
    },
  })), [all, sel]);

  const reaction = useMemo(() => {
    if (!sel || !candles.length) return null;
    const t = new Date(sel.date).getTime() / 1000;
    const at = (tt: number) => { let v: number | null = null; for (const c of candles) { if (c.time <= tt) v = c.close; else break; } return v; };
    const p0 = at(t);
    if (p0 == null) return null;
    const lastT = candles.at(-1)!.time;
    const mv = (h: number): number | string => {
      const target = t + h * 3600;
      if (target <= lastT) return ((at(target)! - p0) / p0) * 100;
      const left = target - Date.now() / 1000;
      return left > 0 ? (left >= 3600 ? `dans ${Math.ceil(left / 3600)} h` : `dans ${Math.ceil(left / 60)} min`) : "marché fermé";
    };
    return { h1: mv(1), h4: mv(4), d1: mv(24), now: ((candles.at(-1)!.close - p0) / p0) * 100 };
  }, [sel, candles]);

  const pick = (i: TrumpItem) => {
    setSel(i);
    // Bascule sur le marché Olinvest le plus concerné, en restant sur l'actif courant s'il l'est
    if (!i.assets.some((a) => a.id === asset)) {
      const r = marketRead(i);
      const target = r.gold ? "XAUUSD" : r.nasdaq ? "NDX" : r.eurusd ? "EURUSD" : i.assets[0]?.id;
      if (target && BY_ID[target]) setAsset(target);
    }
  };

  const feedFresh = updated ? (Date.now() - updated < 3 * 60e3 ? { label: "En direct", tone: "up" as const } : { label: `Mis à jour ${timeAgo(new Date(updated).toISOString())}`, tone: "gold" as const }) : { label: "Connexion…", tone: "neutral" as const };

  return (
    <div className="space-y-4 fade-in">
      {/* Bandeau d'état */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Dernier post Truth Social" accent={lastPost && lastPost.score >= 50 ? "down" : "electric"}
          foot={lastPost ? <span className="flex items-center gap-2"><LiveDot label={timeAgo(lastPost.date)} tone={Date.now() - new Date(lastPost.date).getTime() < 3600e3 ? "up" : "gold"} /></span> : null}>
          {lastPost ? (
            <button onClick={() => pick(lastPost)} className="flex w-full items-start gap-3 text-left">
              <ScoreRing score={lastPost.score} />
              <p className="line-clamp-3 text-[12.5px] leading-snug text-fg">{lastPost.title}</p>
            </button>
          ) : <Skeleton className="h-12" />}
        </StatCard>

        <StatCard label="Prochaine apparition" accent="gold"
          foot={nextEvent?.at ? <span className="num">{fmtClock(nextEvent.at, "Europe/Paris")} à Paris · {fmtClock(nextEvent.at, "America/New_York")} à New York</span> : "Selon l'agenda public de la Maison Blanche"}>
          {!agendaRaw ? <Skeleton className="h-12" /> : nextEvent?.at ? (
            <div>
              <p className="font-display text-[24px] leading-none text-gold">{untilLabel(nextEvent.at)}</p>
              <p className="mt-1 line-clamp-2 text-[12px] text-dim">
                <Badge tone={EVENT_META[nextEvent.kind].tone} className="mr-1.5">{EVENT_META[nextEvent.kind].label}</Badge>
                {nextEvent.filmed && <Badge tone="down" className="mr-1.5">● Filmé</Badge>}
                {nextEvent.details.replace(/^TBD:\s*/, "")}
              </p>
            </div>
          ) : <p className="text-[12.5px] text-dim">Aucune apparition horodatée à venir dans l&apos;agenda publié.</p>}
        </StatCard>

        <StatCard label="Où est le président" accent="electric"
          foot={lastPlace?.at ? <span className="num">Dernier signalement {fmtClock(lastPlace.at, "Europe/Paris")} (Paris) · {dayLabel(lastPlace.date, today).toLowerCase()}</span> : null}>
          {!agendaRaw ? <Skeleton className="h-12" /> : lastPlace ? (
            <div className="flex items-start gap-3">
              <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-electric/25 ring-1 ring-electric-2/50">
                <svg viewBox="0 0 24 24" className="h-4.5 w-4.5 text-accent" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11Z" /><circle cx="12" cy="10" r="2.5" /></svg>
              </span>
              <div className="min-w-0">
                <p className="line-clamp-2 text-[14px] font-semibold leading-snug text-fg">{lastPlace.location}</p>
                <p className="mt-0.5 line-clamp-1 text-[11px] text-mute">{lastPlace.details}</p>
              </div>
            </div>
          ) : <p className="text-[12.5px] text-dim">Lieu non communiqué.</p>}
        </StatCard>

        <StatCard label="Risque titres du jour" accent={risk.level === "Élevé" ? "down" : risk.level === "Moyen" ? "gold" : "up"}
          foot={<button onClick={() => setShowMethod((v) => !v)} className="text-accent hover:underline">{showMethod ? "Masquer la méthode" : "Voir la méthode de calcul"}</button>}>
          <div className="flex items-center gap-3">
            <div className="-my-2 shrink-0"><Gauge value={risk.score} min={0} max={100} size={112} /></div>
            <div className="min-w-0">
              <p className={clsx("font-display text-[24px] leading-none", risk.level === "Élevé" ? "text-down" : risk.level === "Moyen" ? "text-gold" : "text-up")}>{risk.level}</p>
              {showMethod ? (
                <ul className="mt-1 space-y-0.5 text-[10.5px] text-dim">
                  {risk.parts.length ? risk.parts.map((p) => <li key={p.label} className="flex justify-between gap-2"><span className="truncate">{p.label}</span><span className="num text-fg">+{p.points}</span></li>) : <li>Aucun facteur aujourd&apos;hui.</li>}
                </ul>
              ) : <p className="mt-1 text-[11px] text-mute">Agenda filmé, signatures, diplomatie et titres à fort impact des 24 dernières heures.</p>}
            </div>
          </div>
        </StatCard>
      </div>

      {/* Graphique + fil */}
      <div className="grid gap-4 xl:grid-cols-[1fr_420px]">
        <div className="min-w-0 space-y-4">
          <Panel bodyClass="p-0">
            <TradingChart asset={asset} onAsset={setAsset} tf={tf} onTf={setTf} markers={markers} height={480} minimal={proto}
              onMarkerClick={(id) => { const it = all.find((x) => x.id === id); if (it) setSel(it); }} />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-4 py-2 text-[10.5px] text-mute">
              <span className="flex items-center gap-1.5"><span className="grid h-3.5 w-3.5 place-items-center rounded-full bg-gold text-[8px] font-bold text-white">T</span>Post de Trump</span>
              <span className="flex items-center gap-1.5"><span className="grid h-3.5 w-3.5 place-items-center rounded-full bg-down text-[8px] font-bold text-white">A</span>Actualité à fort impact</span>
              <span>Jaune = impact modéré · rouge = élevé · un chiffre = plusieurs éléments au même moment</span>
            </div>
          </Panel>

          <Panel title="Réaction du marché" subtitle={sel ? `${ins.name} après : ${sel.title}` : "Clique un élément du fil ou une pastille du graphique"}
            right={sel && <button onClick={() => setSel(null)} className="text-[11px] text-mute hover:text-fg">Effacer</button>}>
            {sel && reaction ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {([["+1 h", reaction.h1], ["+4 h", reaction.h4], ["+24 h", reaction.d1], ["Depuis", reaction.now]] as [string, number | string][]).map(([l, v]) => (
                  <div key={l} className="rounded-xl border border-line bg-panel-2 px-3 py-2.5">
                    <p className="text-[10px] uppercase tracking-wider text-mute">{l}</p>
                    {typeof v === "string"
                      ? <p className="flex items-center gap-1.5 pt-1.5 text-[12px] font-semibold text-gold"><span className="live-dot h-1.5 w-1.5 rounded-full bg-gold" />{v}</p>
                      : <p className={clsx("num text-xl font-bold", tone(v))}>{fmtPct(v)}</p>}
                  </div>
                ))}
              </div>
            ) : <p className="text-xs text-mute">{sel ? "Cet élément est hors de la période affichée : choisis une unité de temps plus longue (1H, 4H ou 1J)." : "La réaction se mesure sur l'actif affiché, à +1 h, +4 h et +24 h après la publication."}</p>}
          </Panel>
        </div>

        {/* Sur grand écran, le fil prend exactement la hauteur de la colonne graphique */}
        <div className="relative min-w-0 xl:min-h-0">
        <Panel
          title={<span className="flex items-center gap-2">Fil Trump <LiveDot /></span>}
          subtitle="Posts Truth Social et actualités, scorés selon leur potentiel d'impact"
          right={<FreshDot {...feedFresh} />}
          bodyClass="p-0"
          className="xl:absolute xl:inset-0"
        >
          <div className="flex items-center gap-2 border-b border-line px-4 py-2">
            <Segmented value={kind} onChange={setKind} size="xs" options={[{ value: "all", label: "Tout" }, { value: "post", label: "Ses posts" }, { value: "high", label: "Fort impact" }]} />
            <span className="ml-auto text-[10.5px] text-mute">{feed.length} éléments</span>
          </div>
          <div className="max-h-[640px] overflow-y-auto xl:h-[calc(100%-41px)] xl:max-h-none">
            {error ? <div className="p-4"><ErrorState error={error} /></div> : isLoading && !data ? (
              <div className="space-y-3 p-4">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-24" />)}</div>
            ) : feed.length ? feed.map(({ main, repeats }) => (
              <TrumpCard key={main.id} it={main} repeats={repeats} withRead active={sel?.id === main.id} onClick={() => pick(main)} />
            )) : <p className="p-6 text-center text-xs text-mute">Aucun élément pour ce filtre.</p>}
            {data?.errors?.map((e) => <p key={e} className="px-4 py-2 text-[10.5px] text-down">{e}</p>)}
          </div>
        </Panel>
        </div>
      </div>

      {/* Agenda + biais */}
      <div className="grid gap-4 xl:grid-cols-[1fr_420px]">
        <Panel
          title="Agenda du président"
          subtitle="Agenda public de la Maison Blanche et pool reports, compilés par Factba.se"
          bodyClass="p-0"
          right={<>
            <Segmented value={keyOnly} onChange={setKeyOnly} size="xs" options={[{ value: "key", label: "Moments clés" }, { value: "all", label: "Tout" }]} />
            <Segmented value={tz} onChange={setTz} size="xs" options={[{ value: "Europe/Paris", label: "Paris" }, { value: "America/New_York", label: "New York" }]} />
          </>}
        >
          <div className="flex gap-1 overflow-x-auto border-b border-line px-3 py-2">
            {days.map((d) => (
              <button key={d} onClick={() => setDay(d)}
                className={clsx("whitespace-nowrap rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors", d === curDay ? "bg-electric/30 text-white ring-1 ring-inset ring-electric-2/60" : "text-mute hover:text-fg")}>
                {dayLabel(d, today)}
              </button>
            ))}
          </div>
          {aErr ? <div className="p-4"><ErrorState error={aErr} hint="L'agenda est une source complémentaire : le reste du module fonctionne." /></div> : !agendaRaw ? <Skeleton className="m-4 h-40" /> : (
            <ol className="relative max-h-[360px] overflow-y-auto px-4 py-3">
              {dayEvents.length ? dayEvents.map((e: AgendaEvent) => {
                const past = e.at != null && e.at < now;
                return (
                  <li key={e.id} className={clsx("relative flex gap-4 pb-3 pl-5", past && "opacity-60")}>
                    <span className="absolute left-[5px] top-2 h-full w-px bg-line-2" />
                    <span className={clsx("absolute left-0 top-1.5 h-[11px] w-[11px] rounded-full border-2 border-bg", e.filmed ? "bg-down shadow-[0_0_8px_var(--color-down)]" : EVENT_META[e.kind].key ? "bg-gold" : "bg-mute")} />
                    <span className="num w-14 shrink-0 pt-0.5 text-[12px] font-semibold text-dim">{e.at ? fmtClock(e.at, tz) : "—"}</span>
                    <div className="min-w-0 flex-1">
                      <div className="mb-0.5 flex flex-wrap items-center gap-1.5">
                        <Badge tone={EVENT_META[e.kind].tone}>{EVENT_META[e.kind].label}</Badge>
                        {e.filmed && <Badge tone="down">● Filmé</Badge>}
                        {e.location && <span className="truncate text-[10.5px] text-mute">{e.location}</span>}
                      </div>
                      <p className="text-[12.5px] leading-snug text-fg">{e.details.replace(/^TBD:\s*/, "")}</p>
                    </div>
                  </li>
                );
              }) : <li className="py-6 text-center text-xs text-mute">{keyOnly === "key" ? "Aucun moment clé ce jour-là. Passe sur « Tout » pour voir les déplacements." : "Pas d'événement publié ce jour-là."}</li>}
            </ol>
          )}
        </Panel>

        <div className="min-w-0 space-y-4">
          <Panel title="Biais Trump sur 24 h" subtitle={`Marchés Olinvest · ${bias.n} éléments à impact modéré ou plus`}>
            <div className="space-y-3">
              {([["Or", bias.gold, "XAUUSD"], ["Nasdaq 100", bias.nasdaq, "NDX"], ["EUR/USD", bias.eurusd, "EURUSD"]] as [string, number, string][]).map(([n, v, id]) => (
                <button key={n} onClick={() => setAsset(id)} className="block w-full text-left">
                  <div className="mb-1 flex items-center justify-between text-[12px]">
                    <span className="font-semibold">{n}</span>
                    <span className={clsx("num font-bold", tone(v))}>{v > 15 ? "Haussier" : v < -15 ? "Baissier" : "Neutre"} · {v > 0 ? "+" : ""}{Math.round(v)}</span>
                  </div>
                  <div className="relative h-2 rounded-full bg-panel-3">
                    <span className="absolute left-1/2 top-[-3px] h-[14px] w-px bg-line-2" />
                    <span className={clsx("bar-grow absolute top-0 h-full rounded-full", v >= 0 ? "left-1/2 bg-up" : "right-1/2 bg-down")} style={{ width: `${Math.abs(v) / 2}%` }} />
                  </div>
                </button>
              ))}
              <p className="text-[10.5px] leading-relaxed text-mute">Somme des effets typiques de chaque titre, pondérés par son score d&apos;impact. Indicatif : à croiser avec le prix et le COT.</p>
            </div>
          </Panel>
          <Panel title="Thèmes dominants" subtitle="Sur le fil en cours">
            <div className="space-y-1.5">
              {themes.map(([t, n]) => (
                <div key={t} className="flex items-center gap-2 text-[11.5px]">
                  <span className="w-36 truncate text-dim">{t}</span>
                  <div className="h-1.5 flex-1 rounded-full bg-panel-3"><div className="bar-grow h-full rounded-full bg-gradient-to-r from-gold/60 to-gold" style={{ width: `${(n / (themes[0]?.[1] || 1)) * 100}%` }} /></div>
                  <span className="num w-6 text-right text-mute">{n}</span>
                </div>
              ))}
              {!themes.length && <p className="text-xs text-mute">—</p>}
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
