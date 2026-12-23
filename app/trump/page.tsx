"use client";
import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { useApi } from "@/lib/useApi";
import { Panel, Segmented, Badge, Skeleton, ErrorState, Ring } from "@/components/ui";
import { type Candle } from "@/components/charts/PriceChart";
import TradingChart, { TIMEFRAMES, type Timeframe } from "@/components/charts/TradingChart";
import { BY_ID } from "@/lib/instruments";
import { useEdition } from "@/lib/useEdition";
import { useAsset } from "@/lib/useAsset";
import TrumpPulse from "@/components/widgets/TrumpPulse";
import ReactionStrip, { type ReactionRow } from "@/components/widgets/ReactionStrip";
import { priceReaction, trumpEvent } from "@/lib/chartEvents";
import { T } from "@/lib/theme";
import { TrumpCard, Reaction, type Measure, type TrumpItem } from "@/components/widgets/Trump";
import { countdown, fmtPct, tone, timeAgo } from "@/lib/format";
import {
  enrichAgenda, dayRisk, groupDuplicates, marketRead, dateIn, fmtClock, EVENT_META,
  type AgendaRaw, type AgendaEvent,
} from "@/lib/trumpInsights";

type Tz = "Europe/Paris" | "America/New_York";

const dayLabel = (d: string, today: string) => {
  const diff = Math.round((Date.parse(d) - Date.parse(today)) / 864e5);
  if (diff === 0) return "Aujourd'hui";
  if (diff === -1) return "Hier";
  if (diff === 1) return "Demain";
  return new Date(d + "T12:00:00Z").toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
};

export default function TrumpPage() {
  const full = useEdition() === "full";
  const { data, error, isLoading } = useApi<{ items: TrumpItem[]; media?: number; errors: string[] }>("/api/trump", 60);
  const { data: agendaRaw, error: aErr } = useApi<AgendaRaw[]>("/api/agenda", 600);
  const [kind, setKind] = useState<"all" | "post" | "high">("all");
  const [sel, setSel] = useState<TrumpItem | null>(null);
  const [asset, setAsset] = useAsset();
  const [tf, setTf] = useState<Timeframe>("15m");
  const [tz, setTz] = useState<Tz>("Europe/Paris");
  const [keyOnly, setKeyOnly] = useState<"key" | "all">("key");
  const [showMethod, setShowMethod] = useState(false);
  const [more, setMore] = useState(false);
  const [, tick] = useState(0);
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
  // Chaque événement est rangé à sa date dans le fuseau choisi
  const today = dateIn(tz);
  const dayOf = (e: AgendaEvent) => (e.at != null ? dateIn(tz, e.at) : e.date);

  const now = Date.now();
  const nextEvent = agenda.find((e) => e.at != null && e.at > now && (EVENT_META[e.kind].key || e.filmed)) ?? agenda.find((e) => e.at != null && e.at > now);
  const lastPlace = [...agenda].reverse().find((e) => e.at != null && e.at <= now && e.location);
  // Une seule liste : ce qui vient d'abord, puis ce qui est passé, du plus récent au plus ancien
  const schedule = (() => {
    const kept = agenda.filter((e) => keyOnly === "all" || EVENT_META[e.kind].key || e.filmed);
    const isAhead = (e: AgendaEvent) => (e.at != null ? e.at > now : dayOf(e) >= today);
    const byDay = (list: AgendaEvent[]) => { const m = new Map<string, AgendaEvent[]>(); for (const e of list) m.set(dayOf(e), [...(m.get(dayOf(e)) ?? []), e]); return [...m]; };
    return { ahead: byDay(kept.filter(isAhead)), past: byDay(kept.filter((e) => !isAhead(e)).reverse()) };
  })();
  const risk = useMemo(() => dayRisk(agenda, all), [agenda, all]);

  // En tête : ce qu'il a dit de plus important pour les marchés depuis 24 h, à défaut la nouvelle la plus forte
  const headline = useMemo(() => {
    const fresh = groups.map((g) => g.main).filter((i) => Date.now() - new Date(i.date).getTime() < 24 * 3600e3).sort((a, b) => b.score - a.score);
    return fresh.find((i) => i.kind === "post" && i.score >= 25) ?? fresh.find((i) => i.score >= 50) ?? null;
  }, [groups]);
  const lastPost = all.find((i) => i.kind === "post");

  // Sur 24 h, pour chaque marché suivi : combien de titres marquants jouent dans chaque sens
  const bias = useMemo(() => {
    const since = Date.now() - 24 * 3600e3;
    const count = { gold: [0, 0], nasdaq: [0, 0], eurusd: [0, 0] };
    for (const { main } of groups) {
      if (new Date(main.date).getTime() < since || main.score < 25) continue;
      const r = marketRead(main);
      for (const k of ["gold", "nasdaq", "eurusd"] as const) if (r[k]) count[k][r[k] > 0 ? 0 : 1]++;
    }
    return count;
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
      if (main.score < 25) continue; // un titre sans rapport avec les marchés n'explique pas un mouvement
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

  return (
    <div className="desk">
      {/* Ce qu'il faut savoir en arrivant */}
      <div>
        <div className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
          <div className="px-5 py-5">
            {!data ? <Skeleton className="h-24" /> : headline ? (
              <button onClick={() => pick(headline)} className="flex w-full items-center gap-4 text-left sm:gap-5">
                <span className="sm:hidden"><Ring value={headline.score} size={60} /></span><span className="max-sm:hidden"><Ring value={headline.score} size={76} /></span>
                <span className="min-w-0">
                  <span className="block text-[13px] text-mute">Le plus marquant depuis 24 h, {headline.kind === "post" ? "son post" : headline.source} {timeAgo(headline.date)}</span>
                  <span className="mt-1 line-clamp-6 text-[17px] font-semibold leading-snug hover:text-accent sm:line-clamp-3 sm:text-[20px]">{headline.title}</span>
                  {measures.out.get(headline.id) && <Reaction m={measures.out.get(headline.id)!} />}
                </span>
              </button>
            ) : <p className="text-[20px] font-semibold">Rien qui touche les marchés depuis 24 h.</p>}
            {lastPost && lastPost.id !== headline?.id && (
              <button onClick={() => pick(lastPost)} className="mt-4 block w-full truncate text-left text-[13px] text-mute hover:text-fg">Dernier post, {timeAgo(lastPost.date)} : <span className="text-dim">{lastPost.title}</span></button>
            )}
          </div>
          <dl className="num grid content-center divide-y divide-line border-line px-5 max-lg:border-t lg:my-3 lg:border-l">
            <div className="flex items-baseline justify-between gap-4 py-2.5">
              <dt className="text-[13px] text-mute">Risque de titres, prochaines 24 h</dt>
              <dd className="text-right">
                <span className="text-[17px] font-semibold">{risk.level}</span> <span className="text-[13px] text-gold">{risk.score} sur 100</span>
                {full && <button onClick={() => setShowMethod((v) => !v)} className="ml-3 text-[13px] text-accent hover:underline">{showMethod ? "Masquer" : "Calcul"}</button>}
              </dd>
            </div>
            {full && showMethod && (
              <div className="py-2 text-[13px] text-dim">
                {risk.parts.length ? risk.parts.map((p) => <p key={p.label} className="flex justify-between gap-2"><span className="truncate">{p.label}</span><span className="text-fg">+{p.points}</span></p>) : <p>Aucun facteur pour les prochaines 24 h.</p>}
              </div>
            )}
            <div className="flex items-baseline justify-between gap-4 py-2.5">
              <dt className="shrink-0 text-[13px] text-mute">Prochaine apparition</dt>
              <dd className="min-w-0 text-right">
                {!agendaRaw ? <Skeleton className="h-6 w-40" /> : nextEvent?.at ? (
                  <><span className="text-[17px] font-semibold">{countdown(new Date(nextEvent.at).toISOString())}</span><span className="block truncate text-[13px] text-dim" title={nextEvent.details}>{fmtClock(nextEvent.at, "Europe/Paris")} à Paris, {EVENT_META[nextEvent.kind].label.toLowerCase()}</span></>
                ) : <span className="text-dim">Rien d&apos;annoncé</span>}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 py-2.5">
              <dt className="text-[13px] text-mute">Où il se trouve</dt>
              <dd className="min-w-0 text-right">
                {!agendaRaw ? <Skeleton className="h-6 w-40" /> : lastPlace?.at ? (
                  <><span className="block truncate text-[17px] font-semibold">{lastPlace.location}</span><span className="text-[13px] text-dim">vu {dayLabel(dateIn("Europe/Paris", lastPlace.at), dateIn("Europe/Paris")).toLowerCase()} à {fmtClock(lastPlace.at, "Europe/Paris")}</span></>
                ) : <span className="text-dim">Non communiqué</span>}
              </dd>
            </div>
          </dl>
        </div>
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
        <div className="relative min-w-0 max-xl:order-first">
          <section className="flex flex-col xl:absolute xl:inset-0">
            <header className="flex items-center justify-between gap-3 border-b border-line px-4 pb-3 pt-4">
              <Segmented size="xs" value={kind} onChange={setKind} options={[{ value: "all", label: "Tout" }, { value: "post", label: "Ses posts" }, { value: "high", label: "Fort impact" }]} />
              <span className="px-1 text-[13px] text-mute">Impact sur 100</span>
            </header>
            <div className="fade-b min-h-0 flex-1 xl:overflow-y-auto">
              {error ? <div className="p-5"><ErrorState error={error} /></div> : isLoading && !data ? (
                <div className="space-y-3 p-5">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-16" />)}</div>
              ) : feed.length ? feed.map(({ main, repeats }, k) => (
                <TrumpCard key={main.id} className={!more && k >= 8 ? "max-xl:hidden" : undefined} it={main} repeats={repeats} withRead measure={measures.out.get(main.id)} active={sel?.id === main.id} onClick={() => pick(main)} />
              )) : <p className="p-5 text-dim">Rien pour ce filtre.</p>}
              {!more && feed.length > 8 && <button onClick={() => setMore(true)} className="w-full border-t border-line py-3 text-[14px] font-medium text-accent xl:hidden">Voir la suite, {feed.length - 8} titres</button>}
              {!!data?.media && kind !== "high" && <p className="px-5 py-3 text-[13px] text-mute">{data.media} publications sans texte (images, vidéos, partages) ne sont pas affichées.</p>}
              {data?.errors?.map((e) => <p key={e} className="px-5 py-2 text-[13px] text-mute">{e}</p>)}
            </div>
          </section>
        </div>
      </div>

      {full && themes.length > 0 && (
        <Panel title={`${ins.name} : réaction à ses mots`} subtitle={`Un point par titre récent, placé selon la variation une heure après. Bande grise : une heure ordinaire (${measures.ordinary!.toFixed(2).replace(".", ",")} %).`} bodyClass="pb-4 pt-1">
          <ReactionStrip rows={themes} ordinary={measures.ordinary} selected={sel?.id} onSelect={(id) => { const it = all.find((x) => x.id === id); if (it) setSel(it); }}
            cols={["Hausse attendue", "Baisse attendue"]} sides={{ hawkish: { color: T.up, label: "Hausse attendue" }, dovish: { color: T.down, label: "Baisse attendue" }, neutral: { color: T.mute, label: "Pas d'effet attendu" } }} />
        </Panel>
      )}

      {/* Agenda et biais */}
      <div className="desk xl:grid-cols-[minmax(0,1fr)_400px]">
        <Panel title="Agenda du président" className="flex flex-col" bodyClass="relative min-h-0 flex-1"
          right={<>
            <Segmented value={keyOnly} onChange={setKeyOnly} size="xs" options={[{ value: "key", label: "Moments clés" }, { value: "all", label: "Tout" }]} />
            <Segmented value={tz} onChange={setTz} size="xs" options={[{ value: "Europe/Paris", label: "Paris" }, { value: "America/New_York", label: "New York" }]} />
          </>}>
          {aErr ? <div className="p-5"><ErrorState error={aErr} hint="Le reste de la page fonctionne sans l'agenda." /></div> : !agendaRaw ? <Skeleton className="m-5 h-40" /> : (
            <div className="fade-b max-h-[440px] overflow-y-auto px-5 xl:absolute xl:inset-0 xl:max-h-none">
              {!schedule.ahead.length && <p className="pb-3 text-dim">Rien d&apos;annoncé pour la suite{keyOnly === "key" ? " parmi les moments clés" : ""}.</p>}
              {[...schedule.ahead, ...schedule.past].map(([d, list], g) => {
                const past = g >= schedule.ahead.length;
                return (
                  <section key={`${d}${past}`} className={clsx(g > 0 && "mt-3")}>
                    <h3 className={clsx("border-b border-line-2 pb-1.5 text-[13px] font-semibold", past ? "text-mute" : "text-fg")}>{past && d === today ? "Plus tôt aujourd'hui" : dayLabel(d, today).replace(/^./, (c) => c.toUpperCase())}</h3>
                    <ol>
                      {list.map((e) => (
                        <li key={e.id} className={clsx("flex gap-5 border-t border-line py-2.5 first:border-0", past && "text-mute")}>
                          <span className="num w-12 shrink-0 font-semibold">{e.at ? fmtClock(e.at, tz) : ""}</span>
                          <div className="min-w-0 flex-1">
                            <p className="leading-snug">{e.details.replace(/^TBD:\s*/, "")}</p>
                            <p className="text-[13px] text-mute">{[EVENT_META[e.kind].label, e.filmed && "filmé", e.location].filter(Boolean).join(", ")}</p>
                          </div>
                          {!past && e.at != null && <span className="num shrink-0 text-[13px] text-gold">{countdown(new Date(e.at).toISOString())}</span>}
                        </li>
                      ))}
                    </ol>
                  </section>
                );
              })}
            </div>
          )}
        </Panel>

        <div className="desk content-stretch">
          <Panel title="Dans quel sens poussent ses titres" subtitle="Titres notés 25 et plus depuis 24 h, selon leur effet habituel">
            <div className="num space-y-4 pt-1">
              {([["Or", bias.gold, "XAUUSD"], ["Nasdaq 100", bias.nasdaq, "NDX"], ["EUR/USD", bias.eurusd, "EURUSD"]] as [string, number[], string][]).map(([n, [up, down], id]) => (
                <button key={n} onClick={() => setAsset(id)} className="block w-full text-left">
                  <span className="mb-1.5 flex justify-between gap-3">
                    <span className="font-medium">{n}</span>
                    <Badge tone={up > down ? "up" : down > up ? "down" : "neutral"}>{!up && !down ? "Aucun signal" : up > down ? "Haussier" : down > up ? "Baissier" : "Partagé"}</Badge>
                  </span>
                  <span className="groove flex h-2 gap-0.5 overflow-clip">{up > 0 && <span className="fill-up grow-x origin-left" style={{ flex: up }} />}{down > 0 && <span className="fill-down grow-x origin-right" style={{ flex: down }} />}</span>
                  <span className="mt-1 block text-[13px] text-mute">{up} pour la hausse, {down} pour la baisse</span>
                </button>
              ))}
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
