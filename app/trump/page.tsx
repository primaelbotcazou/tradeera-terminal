"use client";
import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { useApi } from "@/lib/useApi";
import { Panel, Segmented, Badge, Skeleton, ErrorState, CenterBar, Ring } from "@/components/ui";
import { type Candle } from "@/components/charts/PriceChart";
import TradingChart, { FreshDot, TIMEFRAMES, type Timeframe } from "@/components/charts/TradingChart";
import { BY_ID } from "@/lib/instruments";
import { useEdition } from "@/lib/useEdition";
import { useAsset } from "@/lib/useAsset";
import TrumpPulse from "@/components/widgets/TrumpPulse";
import ReactionStrip, { type ReactionRow } from "@/components/widgets/ReactionStrip";
import { priceReaction, trumpEvent } from "@/lib/chartEvents";
import { T } from "@/lib/theme";
import { TrumpCard, type Measure, type TrumpItem } from "@/components/widgets/Trump";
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

export default function TrumpPage() {
  const full = useEdition() === "full";
  const { data, error, isLoading } = useApi<{ items: TrumpItem[]; errors: string[] }>("/api/trump", 60);
  const { data: agendaRaw, error: aErr } = useApi<AgendaRaw[]>("/api/agenda", 600);
  const [kind, setKind] = useState<"all" | "post" | "high">("all");
  const [sel, setSel] = useState<TrumpItem | null>(null);
  const [asset, setAsset] = useAsset();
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

  // Réaction mesurée de l'actif suivi après chaque titre, toujours sur les bougies 15 minutes
  const { data: px15 } = useApi<{ candles: Candle[] }>(`/api/candles?id=${asset}&interval=15m`, 30);
  const measures = useMemo(() => {
    const cs = px15?.candles ?? [], out = new Map<string, Measure>();
    if (cs.length < 20) return { out, ordinary: null };
    // Mouvement ordinaire : variation médiane sur une heure
    const hours = cs.slice(4).map((c, i) => Math.abs(c.close / cs[i].close - 1) * 100).sort((a, b) => a - b);
    const ordinary = hours[hours.length >> 1];
    for (const { main } of groups) {
      const moves = priceReaction(cs, new Date(main.date).getTime() / 1000, 900);
      const m = moves.find((x) => x.label === "1 h") ?? moves[0];
      const dir = main.assets.find((a) => a.id === asset)?.dir ?? 0;
      if (m) out.set(main.id, { name: ins.name, pct: m.pct, after: m.label, expected: dir, ordinary: m.label === "1 h" ? ordinary : ordinary / 2 });
    }
    return { out, ordinary };
  }, [px15, groups, asset, ins]);

  // Les mêmes mesures rangées par thème : un point par titre
  const themes = useMemo<ReactionRow[]>(() => {
    const m = new Map<string, ReactionRow>();
    for (const { main } of groups) {
      const r = measures.out.get(main.id);
      if (!r || r.after !== "1 h") continue;
      for (const t of main.themes) {
        const row = m.get(t.id) ?? { kind: t.id, label: t.label, amplitude: null, hawk: null, dove: null, points: [] };
        row.points.push({ id: main.id, date: main.date, when: timeAgo(main.date), display: main.title.length > 70 ? main.title.slice(0, 68) + "…" : main.title, pct: r.pct, side: r.expected > 0 ? "hawkish" : r.expected < 0 ? "dovish" : "neutral" });
        m.set(t.id, row);
      }
    }
    const avg = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
    return [...m.values()].map((r) => ({
      ...r, next: `${r.points.length} titre${r.points.length > 1 ? "s" : ""}`,
      amplitude: avg(r.points.map((p) => Math.abs(p.pct))),
      hawk: avg(r.points.filter((p) => p.side === "hawkish").map((p) => p.pct)), dove: avg(r.points.filter((p) => p.side === "dovish").map((p) => p.pct)),
    })).sort((a, b) => b.points.length - a.points.length).slice(0, 6);
  }, [groups, measures]);

  // Sur le graphique : posts et actualités à fort impact seulement
  const events = useMemo(() => all.filter((i) => (i.kind === "post" ? i.score >= 25 : i.score >= 50) || i.id === sel?.id).map(trumpEvent), [all, sel]);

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

  const riskTone = risk.level === "Élevé" ? "text-down" : risk.level === "Moyen" ? "text-gold" : "text-up";

  return (
    <div className="desk">
      {/* Situation du moment */}
      <div className="desk lg:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))]">
        <section className="px-5 py-5">
          {lastPost ? (
            <button onClick={() => pick(lastPost)} className="flex w-full items-center gap-5 text-left hover:text-accent">
              <Ring value={lastPost.score} size={84} />
              <span className="min-w-0">
                <span className="block text-[13px] text-mute">Dernier post, {timeAgo(lastPost.date)}</span>
                <span className="mt-1 line-clamp-3 text-[18px] font-semibold leading-snug">{lastPost.title}</span>
              </span>
            </button>
          ) : <Skeleton className="h-20" />}
        </section>
        <section className="px-5 py-5">
          <p className="text-[13px] text-mute">Prochaine apparition</p>
          {!agendaRaw ? <Skeleton className="mt-2 h-14" /> : nextEvent?.at ? (
            <>
              <p className="num mt-1 text-[19px] font-semibold leading-snug">{untilLabel(nextEvent.at)}</p>
              <p className="line-clamp-2 text-[13px] text-dim">{nextEvent.details.replace(/^TBD:\s*/, "")}</p>
              <p className="num mt-0.5 text-[13px] text-mute">{fmtClock(nextEvent.at, "Europe/Paris")} à Paris, {fmtClock(nextEvent.at, "America/New_York")} à New York</p>
            </>
          ) : <p className="mt-1 text-dim">Rien d&apos;horodaté dans l&apos;agenda publié.</p>}
        </section>
        <section className="px-5 py-5">
          <p className="text-[13px] text-mute">Où il se trouve</p>
          {!agendaRaw ? <Skeleton className="mt-2 h-14" /> : lastPlace?.at ? (
            <>
              <p className="mt-1 line-clamp-2 text-[19px] font-semibold leading-snug">{lastPlace.location}</p>
              <p className="num mt-0.5 text-[13px] text-mute">Signalé {dayLabel(lastPlace.date, today).toLowerCase()} à {fmtClock(lastPlace.at, "Europe/Paris")}</p>
            </>
          ) : <p className="mt-1 text-dim">Lieu non communiqué.</p>}
        </section>
        <section className="px-5 py-5">
          <p className="text-[13px] text-mute">Risque de titres aujourd&apos;hui</p>
          <div className="mt-1.5 flex items-center gap-3">
            <Ring value={risk.score} size={56} tone={risk.level === "Élevé" ? "down" : risk.level === "Moyen" ? "gold" : "up"} />
            <p className={clsx("text-[19px] font-semibold leading-snug", riskTone)}>{risk.level}</p>
          </div>
          {full && showMethod && (
            <ul className="mt-1 text-[13px] text-dim">
              {risk.parts.length ? risk.parts.map((p) => <li key={p.label} className="num flex justify-between gap-2"><span className="truncate">{p.label}</span><span className="text-fg">+{p.points}</span></li>) : <li>Aucun facteur aujourd&apos;hui.</li>}
            </ul>
          )}
          {!showMethod && <p className="mt-1.5 text-[13px] leading-snug text-mute">Selon l&apos;agenda et les titres des dernières 24 h.</p>}
          {full && <button onClick={() => setShowMethod((v) => !v)} className="mt-0.5 text-[13px] text-accent hover:underline">{showMethod ? "Masquer le calcul" : "Voir le calcul"}</button>}
        </section>
      </div>

      {/* Graphique et fil */}
      <div className="desk xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="desk grid-rows-[auto_1fr]">
          <TradingChart asset={asset} onAsset={setAsset} tf={tf} onTf={setTf} events={events} selectedId={sel?.id} height={480} minimal={!full}
            onEventClick={(e) => { const it = all.find((x) => x.id === e.id); if (it) setSel(it); }} />
          <section className="px-5 py-4">
            {sel && reaction ? (
              <>
                <div className="flex items-baseline justify-between gap-4">
                  <p className="min-w-0 truncate text-dim">{ins.name} après « {sel.title} »</p>
                  <button onClick={() => setSel(null)} className="shrink-0 text-[13px] text-mute hover:text-fg">Fermer</button>
                </div>
                <dl className="num mt-2 flex flex-wrap gap-x-12 gap-y-2">
                  {([["Après 1 h", reaction.h1], ["Après 4 h", reaction.h4], ["Après 24 h", reaction.d1], ["Jusqu'à maintenant", reaction.now]] as [string, number | string][]).map(([l, v]) => (
                    <div key={l}><dt className="text-[13px] text-mute">{l}</dt><dd className={clsx("font-semibold", typeof v === "string" ? "text-[15px] leading-8 text-dim" : clsx("text-[22px]", tone(v)))}>{typeof v === "string" ? v : fmtPct(v)}</dd></div>
                  ))}
                </dl>
              </>
            ) : sel ? <p className="text-dim">Cet élément est hors de la période affichée : choisis une unité de temps plus longue (1H, 4H ou 1J).</p>
              : <TrumpPulse items={all} onPick={pick} />}
          </section>
        </div>

        {/* Sur grand écran, le fil prend exactement la hauteur de la colonne graphique */}
        <div className="relative min-w-0">
          <section className="flex flex-col xl:absolute xl:inset-0">
            <header className="flex items-center justify-between gap-3 border-b border-line px-4 pb-3 pt-4">
              <Segmented size="xs" value={kind} onChange={setKind} options={[{ value: "all", label: "Tout" }, { value: "post", label: "Ses posts" }, { value: "high", label: "Fort impact" }]} />
              <span className="px-2"><FreshDot {...feedFresh} /></span>
            </header>
            <div className="max-h-[640px] min-h-0 flex-1 overflow-y-auto xl:max-h-none">
              {error ? <div className="p-5"><ErrorState error={error} /></div> : isLoading && !data ? (
                <div className="space-y-3 p-5">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-16" />)}</div>
              ) : feed.length ? feed.map(({ main, repeats }) => (
                <TrumpCard key={main.id} it={main} repeats={repeats} withRead measure={measures.out.get(main.id)} active={sel?.id === main.id} onClick={() => pick(main)} />
              )) : <p className="p-5 text-dim">Rien pour ce filtre.</p>}
              {data?.errors?.map((e) => <p key={e} className="px-5 py-2 text-[13px] text-mute">{e}</p>)}
            </div>
          </section>
        </div>
      </div>

      {full && themes.length > 0 && (
        <Panel title={`${ins.name} : réaction à ses mots`} subtitle={`Un point par titre récent, placé selon la variation une heure après. Bande grise : une heure ordinaire (${measures.ordinary!.toFixed(2).replace(".", ",")} %).`} bodyClass="pb-4 pt-1">
          <ReactionStrip rows={themes} ordinary={measures.ordinary} selected={sel?.id} onSelect={(id) => { const it = all.find((x) => x.id === id); if (it) setSel(it); }}
            cols={["Attendu ↑", "Attendu ↓"]} sides={{ hawkish: { color: T.up, label: "Hausse attendue" }, dovish: { color: T.down, label: "Baisse attendue" }, neutral: { color: T.mute, label: "Pas d'effet attendu" } }} />
        </Panel>
      )}

      {/* Agenda et biais */}
      <div className="desk xl:grid-cols-[minmax(0,1fr)_400px]">
        <Panel title="Agenda du président" bodyClass=""
          right={<>
            <Segmented value={keyOnly} onChange={setKeyOnly} size="xs" options={[{ value: "key", label: "Moments clés" }, { value: "all", label: "Tout" }]} />
            <Segmented value={tz} onChange={setTz} size="xs" options={[{ value: "Europe/Paris", label: "Paris" }, { value: "America/New_York", label: "New York" }]} />
          </>}>
          <div className="no-bar flex gap-5 overflow-x-auto px-5 pb-1 text-[13px]">
            {days.map((d) => (
              <button key={d} onClick={() => setDay(d)} className={clsx("whitespace-nowrap py-1", d === curDay ? "font-semibold text-accent" : "text-dim hover:text-fg")}>{dayLabel(d, today)}</button>
            ))}
          </div>
          {aErr ? <div className="p-5"><ErrorState error={aErr} hint="Le reste de la page fonctionne sans l'agenda." /></div> : !agendaRaw ? <Skeleton className="m-5 h-40" /> : (
            <ol className="max-h-[400px] overflow-y-auto px-5 pb-4">
              {dayEvents.length ? dayEvents.map((e: AgendaEvent) => (
                <li key={e.id} className={clsx("flex gap-5 border-t border-line py-2.5 first:border-0", e.at != null && e.at < now && "opacity-55")}>
                  <span className="num w-12 shrink-0 font-semibold">{e.at ? fmtClock(e.at, tz) : ""}</span>
                  <div className="min-w-0">
                    <p className="leading-snug">{e.details.replace(/^TBD:\s*/, "")}</p>
                    <p className="text-[13px] text-mute">{[EVENT_META[e.kind].label, e.filmed && "filmé", e.location].filter(Boolean).join(", ")}</p>
                  </div>
                </li>
              )) : <li className="py-4 text-dim">{keyOnly === "key" ? "Aucun moment clé ce jour-là. « Tout » affiche aussi les déplacements." : "Rien de publié ce jour-là."}</li>}
            </ol>
          )}
        </Panel>

        <div className="desk content-stretch">
          <Panel title="Biais sur 24 h" subtitle={`Effet typique des ${bias.n} titres marquants, pondéré par leur impact`}>
            <div className="space-y-3">
              {([["Or", bias.gold, "XAUUSD"], ["Nasdaq 100", bias.nasdaq, "NDX"], ["EUR/USD", bias.eurusd, "EURUSD"]] as [string, number, string][]).map(([n, v, id]) => (
                <button key={n} onClick={() => setAsset(id)} className="block w-full text-left">
                  <span className="mb-1.5 flex justify-between">
                    <span>{n}</span>
                    <span className="num"><Badge tone={v > 15 ? "up" : v < -15 ? "down" : "neutral"}>{v > 15 ? "Haussier" : v < -15 ? "Baissier" : "Neutre"}</Badge> <span className="text-dim">{v > 0 ? "+" : ""}{Math.round(v)}</span></span>
                  </span>
                  <CenterBar value={v} />
                </button>
              ))}
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
