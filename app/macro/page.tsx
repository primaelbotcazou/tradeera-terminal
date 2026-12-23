"use client";
import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { useApi } from "@/lib/useApi";
import { Panel, Segmented, Check, Skeleton, ErrorState, Meter, Fact, CenterBar } from "@/components/ui";
import { releaseEvent, type ChartEvent } from "@/lib/chartEvents";
import PriceChart, { MA_COLOR, type Candle } from "@/components/charts/PriceChart";
import AssetPicker from "@/components/widgets/AssetPicker";
import ReactionStrip from "@/components/widgets/ReactionStrip";
import MacroWorld, { type WorldMacro } from "@/components/widgets/MacroWorld";
import { BY_ID, RISES_WITH_USD, withArticle } from "@/lib/instruments";
import { useEdition } from "@/lib/useEdition";
import { useAsset } from "@/lib/useAsset";
import { fmtNum, fmtPct, tone, countdown } from "@/lib/format";
import { dayReaction, kindOf, ordinaryDay, type Kind, type Release } from "@/lib/releases";

interface Macro { releases: Release[]; exact: boolean; score: { total: number; inflation: number; employment: number; growth: number; policy: number; label: string } }
interface CalEvent { id: string; title: string; currency: string; date: string; impact: string; forecast: string; previous: string }

const KINDS: { kind: Kind; short: string }[] = [
  { kind: "CPI", short: "CPI" }, { kind: "NFP", short: "NFP" }, { kind: "UNRATE", short: "Chômage" },
  { kind: "PCE", short: "PCE" }, { kind: "GDP", short: "PIB" }, { kind: "FED", short: "Fed" },
];

const toneLabel = { hawkish: "Soutient le dollar", dovish: "Pèse sur le dollar", neutral: "Neutre" } as const;

/** Ce que le score du dollar veut dire pour l'actif suivi */
function effect(asset: string, total: number) {
  if (Math.abs(total) < 15) return { text: `Sans effet net sur ${withArticle(asset)}`, side: 0 };
  const side = Math.sign(total) * (RISES_WITH_USD.includes(asset) ? 1 : -1);
  return { text: side > 0 ? `Soutient ${withArticle(asset)}` : `Pèse sur ${withArticle(asset)}`, side };
}

export default function MacroPage() {
  const [view, setView] = useState<"world" | "us">("us");
  return (
    <div>
      <div className="pb-3">
        <Segmented value={view} onChange={setView} options={[{ value: "us", label: "Publications US et prix" }, { value: "world", label: "Comparaison des pays" }]} />
      </div>
      {view === "world" ? <MacroWorld /> : <MacroUS />}
    </div>
  );
}

function MacroUS() {
  const full = useEdition() === "full";
  const [asset, setShared] = useAsset();
  // Actif dans l'adresse (?a=EURUSD) : lien partageable
  useEffect(() => { const a = new URLSearchParams(window.location.search).get("a"); if (a) setShared(a); }, [setShared]);
  const setAsset = (a: string) => { setShared(a); const u = new URL(window.location.href); u.searchParams.set("a", a); window.history.replaceState(null, "", u); };
  const [active, setActive] = useState<Set<Kind>>(new Set(["CPI", "NFP", "FED", "PCE", "GDP"]));
  const [selected, setSelected] = useState<Release | null>(null);
  const ins = BY_ID[asset];
  const { data: macro, error: mErr } = useApi<Macro>("/api/macro", 300);
  const { data: px, error: pErr } = useApi<{ candles: Candle[] }>(`/api/candles?id=${asset}&interval=1d&range=2y`, 60);
  const { data: cal } = useApi<CalEvent[]>("/api/calendar", 300);
  const { data: world, error: wErr } = useApi<WorldMacro>("/api/macro/world", 900);
  const { data: quotes } = useApi<{ id: string; price: number }[]>("/api/quotes", 5);

  const candles = useMemo(() => px?.candles || [], [px]);
  const releases = useMemo(() => (macro?.releases || []).filter((r) => active.has(r.kind)), [macro, active]);

  // La bougie du jour suit la cotation de la liste de marchés
  const price = quotes?.find((q) => q.id === asset)?.price, lastTime = candles.at(-1)?.time;
  const live = useMemo(() => (price && lastTime ? { price, time: lastTime } : null), [price, lastTime]);

  // Lettres courtes sur le graphique : CPI, NFP, PIB…
  const events = useMemo<ChartEvent[]>(() => releases.map(releaseEvent), [releases]);

  // Moyenne mobile 50 jours
  const ma = useMemo(() => candles.map((c, i) => i < 49 ? null : { time: c.time, value: candles.slice(i - 49, i + 1).reduce((s, x) => s + x.close, 0) / 50 }).filter(Boolean) as { time: number; value: number }[], [candles]);

  const reaction = (r: Release) => dayReaction(candles, r.date);

  // Statistiques de réaction par indicateur sur l'historique affiché (2 ans de bougies journalières)
  const stats = useMemo(() => {
    if (!candles.length) return [];
    const first = candles[0].time;
    return KINDS.filter((k) => active.has(k.kind)).map((k) => {
      const rs = releases.filter((r) => r.kind === k.kind && new Date(r.date).getTime() / 1000 > first + 86400)
        .map((r) => ({ r, re: reaction(r) })).filter((x) => x.re) as { r: Release; re: { day: number; week: number | null } }[];
      const side = (t: Release["tone"]) => {
        const x = rs.filter((y) => y.r.tone === t);
        return { n: x.length, avg: x.length ? x.reduce((a, y) => a + y.re.day, 0) / x.length : null, up: x.length ? (x.filter((y) => y.re.day > 0).length / x.length) * 100 : null };
      };
      return {
        kind: k.kind,
        next: (cal || []).filter((e) => kindOf(e) === k.kind && new Date(e.date).getTime() > Date.now()).sort((a, b) => a.date.localeCompare(b.date))[0] || null, label: macro?.releases.find((r) => r.kind === k.kind)?.label || k.short, n: rs.length,
        absMove: rs.length ? rs.reduce((a, y) => a + Math.abs(y.re.day), 0) / rs.length : null,
        hawk: side("hawkish"), dove: side("dovish"),
        points: rs.map(({ r, re }) => ({ id: `${r.kind}|${r.date}`, date: r.date, display: r.display, pct: re.day, side: r.tone })),
      };
    }).filter((x) => x.n > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candles, releases, active, macro, cal]);
  const avgDay = useMemo(() => ordinaryDay(candles), [candles]);

  const upcoming = useMemo(() => (cal || []).filter((e) => e.currency === "USD" && (e.impact === "High" || e.impact === "Medium") && new Date(e.date).getTime() > Date.now() - 3600e3).slice(0, 14), [cal]);
  const table = useMemo(() => [...releases].reverse().slice(0, 30), [releases]);

  const toggle = (k: Kind) => setActive((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  // La même note que la comparaison des pays ; le calcul sur les seules publications américaines ne sert qu'en secours
  const us = world?.countries.find((c) => c.id === "US")?.scores;
  const backup = !us && !!wErr;
  const s = us ? { total: us.total, inflation: us.inflation, employment: us.employment, growth: us.growth, policy: us.policy } : backup ? macro?.score : undefined;
  // Sans choix de l'utilisateur, la dernière publication connue
  const shown = selected ?? releases.at(-1) ?? null;
  const re = shown ? reaction(shown) : null;
  const eff = s ? effect(asset, s.total) : null;

  return (
    <div className="desk">
      <div className="desk xl:grid-cols-[minmax(0,1fr)_320px]">
        <section className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1 px-5 pb-2 pt-3">
            <AssetPicker value={asset} onChange={setAsset} large />
            <div className="flex flex-wrap gap-x-4">
              {KINDS.map((k) => <Check key={k.kind} on={active.has(k.kind)} onClick={() => toggle(k.kind)}>{k.short}</Check>)}
            </div>
            <span className="flex items-center gap-2 text-[13px] text-dim sm:ml-auto"><i className="h-0.5 w-4 rounded-full" style={{ background: MA_COLOR }} />Moyenne 50 jours</span>
            <span className="text-[13px] text-mute">{macro && !macro.exact ? (full ? "Dates estimées, une clé FRED gratuite donne les dates exactes" : "Dates de publication estimées") : ""}</span>
          </div>
          {pErr ? <div className="p-5"><ErrorState error={pErr} /></div> : !candles.length ? <Skeleton className="m-5 h-[480px]" /> : (
            <PriceChart candles={candles} events={events} selectedId={selected ? `${selected.kind}|${selected.date}` : null} assetName={ins.name} height={520} digits={Math.min(ins.digits, 4)} overlay={ma} live={live} still
              onEventClick={(e) => setSelected(macro?.releases.find((r) => `${r.kind}|${r.date}` === e.id) || null)} />
          )}
          {shown && (
            <dl className="num grid grid-cols-2 items-end gap-x-6 gap-y-3 border-t border-line px-5 py-4 md:grid-cols-[minmax(0,1.6fr)_repeat(4,minmax(0,1fr))]" title="Clique un repère du graphique pour afficher une autre publication">
              <div className="max-md:col-span-2">
                <dt className="text-[13px] text-mute">{selected ? "Publication choisie" : "Dernière publication"}, {new Date(shown.date).toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: "UTC", ...(shown.date.slice(0, 4) === String(new Date().getFullYear()) ? {} : { year: "numeric" }) })}{shown.estimatedDate && " (date estimée)"}</dt>
                <dd className="mt-0.5 text-[18px] font-semibold leading-tight">{shown.label}</dd>
              </div>
              <Fact label="Publié">{shown.display}</Fact>
              <Fact label="Avant" className="text-dim">{shown.prevDisplay}</Fact>
              <Fact label={`${ins.name}, ce jour-là`} className={tone(re?.day)}>{fmtPct(re?.day)}</Fact>
              <Fact label="Après 5 séances" className={tone(re?.week)}>{re?.week == null ? <span className="text-dim">En cours</span> : fmtPct(re.week)}</Fact>
            </dl>
          )}
        </section>

        <div className="desk content-stretch xl:grid-rows-[auto_minmax(0,1fr)]">
          <section className="px-5 py-5">
            {mErr ? <ErrorState error={mErr} /> : !s ? <Skeleton className="h-56" /> : (
              <>
                <Meter value={s.total} label="Score macro du dollar" sub={s.total > 35 ? "Chiffres américains solides" : s.total < -35 ? "Chiffres américains en perte de vitesse" : "Chiffres américains mitigés"} />
                <p className={clsx("mt-3 text-[16px] font-semibold", eff!.side > 0 ? "text-up" : eff!.side < 0 ? "text-down" : "text-dim")}>{eff!.text}</p>
                <dl className="num mt-4 space-y-2">
                  {([["Inflation", s.inflation], ["Emploi", s.employment], ["Croissance", s.growth], ["Fed", s.policy]] as [string, number | null][]).map(([n, v]) => (
                    <div key={n} className="grid grid-cols-[6rem_1fr_2.5rem] items-center gap-3"><dt className="text-dim">{n}</dt><dd><CenterBar value={v ?? 0} /></dd><dd className={clsx("text-right font-semibold", tone(v))}>{v == null ? "n.d." : `${v > 0 ? "+" : ""}${fmtNum(v, 0)}`}</dd></div>
                  ))}
                </dl>
                <p className="mt-4 text-[13px] leading-snug text-mute">Au-dessus de zéro, les chiffres poussent la Fed à garder des taux élevés : le dollar est soutenu.{backup && " Comparaison des pays indisponible : note calculée sur les seules publications américaines."}</p>
              </>
            )}
          </section>
          <section className="relative flex min-h-72 flex-col">
            <h2 className="px-5 pb-1 pt-4 text-[16px] font-semibold">Prochaines publications US</h2>
            <div className="fade-b px-5 pb-6 xl:absolute xl:inset-x-0 xl:bottom-0 xl:top-12 xl:overflow-y-auto">
              <ul className="xl:flex xl:min-h-full xl:flex-col">
                {upcoming.length ? upcoming.map((e, i) => (
                  <li key={e.id} className="flex flex-col justify-center border-t border-line py-2 first:border-0 xl:max-h-[76px] xl:grow">
                    <p className={clsx("leading-snug", e.impact === "High" ? "font-semibold" : "text-dim")}>{e.title}</p>
                    <p className="num flex justify-between gap-3 text-[13px] text-mute"><span>{new Date(e.date).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}{e.forecast && `, prévu ${e.forecast}`}</span>{e.date !== upcoming[i - 1]?.date && <span className="whitespace-nowrap text-gold">{countdown(e.date)}</span>}</p>
                  </li>
                )) : <li className="text-dim">Rien d&apos;important d&apos;annoncé.</li>}
              </ul>
            </div>
          </section>
        </div>
      </div>

      <Panel title={`${ins.name} : réaction aux publications`} subtitle={`Un point par publication, sur 2 ans, placé selon la variation du jour.${avgDay ? ` Bande grise : une journée ordinaire (${fmtNum(avgDay, 2)} %).` : ""}`} bodyClass="">
        {!stats.length ? <Skeleton className="m-5 h-32" /> : (
          <ReactionStrip rows={stats.map((x) => ({
            kind: x.kind, label: x.label, amplitude: x.absMove, hawk: x.hawk.avg, dove: x.dove.avg, hawkN: x.hawk.n, doveN: x.dove.n, points: x.points,
            next: x.next ? `prochaine le ${new Date(x.next.date).toLocaleString("fr-FR", { day: "numeric", month: "short" }).replace(/ /g, "\u00a0")}` : undefined,
          }))} ordinary={avgDay} selected={selected ? `${selected.kind}|${selected.date}` : null}
            onSelect={(id) => setSelected(macro?.releases.find((r) => `${r.kind}|${r.date}` === id) || null)} />
        )}
        <p className="px-5 py-3 text-[13px] text-mute">Pro-dollar : inflation, emploi ou croissance au-dessus du chiffre précédent, chômage en baisse, hausse de taux. Les moyennes passées ne garantissent rien pour la suite.</p>
      </Panel>

      {full && (
        <Panel title="Historique des publications" bodyClass="">
          <div className="max-h-[460px] overflow-auto">
            <table className="data">
              <thead className="sticky top-0 z-[2] bg-panel text-left"><tr><th>Date</th><th>Indicateur</th><th className="text-right">Publié</th><th className="hidden text-right sm:table-cell">Précédent</th><th>Lecture</th><th className="text-right">{ins.name}, ce jour-là</th><th className="text-right">5 séances</th></tr></thead>
              <tbody>
                {table.map((r) => { const x = reaction(r); return (
                  <tr key={r.kind + r.date} onClick={() => setSelected(r)} className={clsx("cursor-pointer", shown === r ? "bg-electric/40" : "hover:bg-panel-2")}>
                    <td className="text-dim">{new Date(r.date).toLocaleDateString("fr-FR")}</td>
                    <td>{r.label}</td>
                    <td className="text-right font-semibold">{r.display}</td>
                    <td className="hidden text-right text-dim sm:table-cell">{r.prevDisplay}</td>
                    <td className="text-dim">{toneLabel[r.tone]}</td>
                    <td className={clsx("text-right", tone(x?.day))}>{fmtPct(x?.day)}</td>
                    <td className={clsx("text-right", tone(x?.week))}>{fmtPct(x?.week)}</td>
                  </tr>); })}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </div>
  );
}
