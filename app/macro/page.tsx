"use client";
import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { useApi } from "@/lib/useApi";
import { Panel, Segmented, Badge, Skeleton, ErrorState, Meter, Fact, CenterBar } from "@/components/ui";
import { releaseEvent, type ChartEvent } from "@/lib/chartEvents";
import PriceChart, { type Candle } from "@/components/charts/PriceChart";
import AssetPicker from "@/components/widgets/AssetPicker";
import MacroWorld from "@/components/widgets/MacroWorld";
import { BY_ID } from "@/lib/instruments";
import { useEdition } from "@/lib/useEdition";
import { fmtNum, fmtPct, tone, countdown } from "@/lib/format";

type Kind = "CPI" | "NFP" | "UNRATE" | "PCE" | "GDP" | "FED";
interface Release { kind: Kind; label: string; date: string; period: string; value: number; previous: number | null; display: string; prevDisplay: string; tone: "hawkish" | "dovish" | "neutral"; estimatedDate: boolean }
interface Macro { releases: Release[]; exact: boolean; score: { total: number; inflation: number; employment: number; growth: number; policy: number; label: string } }
interface CalEvent { id: string; title: string; currency: string; date: string; impact: string; forecast: string; previous: string }

const KINDS: { kind: Kind; short: string }[] = [
  { kind: "CPI", short: "CPI" }, { kind: "NFP", short: "NFP" }, { kind: "UNRATE", short: "Chômage" },
  { kind: "PCE", short: "PCE" }, { kind: "GDP", short: "PIB" }, { kind: "FED", short: "Fed" },
];

// Titres ForexFactory correspondant à chaque indicateur (pour la prochaine publication)
const NEXT_MATCH: Record<Kind, RegExp> = {
  CPI: /^CPI (m\/m|y\/y)$/i, NFP: /Non-Farm Employment Change/i, UNRATE: /^Unemployment Rate$/i,
  PCE: /Core PCE Price Index/i, GDP: /GDP q\/q/i, FED: /Federal Funds Rate/i,
};

const toneLabel = { hawkish: "Soutient le dollar", dovish: "Pèse sur le dollar", neutral: "Neutre" } as const;
const toneBadge = { hawkish: "up", dovish: "down", neutral: "neutral" } as const;

export default function MacroPage() {
  const [view, setView] = useState<"world" | "us">("us");
  return (
    <div>
      <div className="border-b border-line px-3">
        <Segmented value={view} onChange={setView} options={[{ value: "us", label: "Publications US et prix" }, { value: "world", label: "Comparaison des pays" }]} />
      </div>
      {view === "world" ? <MacroWorld /> : <MacroUS />}
    </div>
  );
}

function MacroUS() {
  const full = useEdition() === "full";
  const [asset, setAssetState] = useState("XAUUSD");
  // Actif dans l'adresse (?a=EURUSD) : lien partageable
  useEffect(() => { const a = new URLSearchParams(window.location.search).get("a"); if (a && BY_ID[a]) setAssetState(a); }, []);
  const setAsset = (a: string) => { setAssetState(a); const u = new URL(window.location.href); u.searchParams.set("a", a); window.history.replaceState(null, "", u); };
  const [active, setActive] = useState<Set<Kind>>(new Set(["CPI", "NFP", "FED", "PCE", "GDP"]));
  const [selected, setSelected] = useState<Release | null>(null);
  const ins = BY_ID[asset];
  const { data: macro, error: mErr } = useApi<Macro>("/api/macro", 3600);
  const { data: px, error: pErr } = useApi<{ candles: Candle[] }>(`/api/candles?id=${asset}&interval=1d&range=2y`, 60);
  const { data: cal } = useApi<CalEvent[]>("/api/calendar", 300);

  const candles = useMemo(() => px?.candles || [], [px]);
  const releases = useMemo(() => (macro?.releases || []).filter((r) => active.has(r.kind)), [macro, active]);

  // Lettres courtes sur le graphique : CPI, NFP, PIB…
  const events = useMemo<ChartEvent[]>(() => releases.map((r) => ({ ...releaseEvent(r), tag: KINDS.find((k) => k.kind === r.kind)!.short })), [releases]);

  // Moyenne mobile 50 jours
  const ma = useMemo(() => candles.map((c, i) => i < 49 ? null : { time: c.time, value: candles.slice(i - 49, i + 1).reduce((s, x) => s + x.close, 0) / 50 }).filter(Boolean) as { time: number; value: number }[], [candles]);

  // Réaction du marché à chaque publication
  const reaction = (r: Release) => {
    const t = new Date(r.date + "T23:59:59Z").getTime() / 1000;
    let i = -1;
    for (let k = 0; k < candles.length; k++) if (candles[k].time <= t) i = k; else break;
    if (i < 1) return null;
    const day = ((candles[i].close - candles[i - 1].close) / candles[i - 1].close) * 100;
    const week = candles[i + 5] ? ((candles[i + 5].close - candles[i - 1].close) / candles[i - 1].close) * 100 : null;
    return { day, week };
  };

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
        next: (cal || []).filter((e) => e.currency === "USD" && NEXT_MATCH[k.kind].test(e.title) && new Date(e.date).getTime() > Date.now()).sort((a, b) => a.date.localeCompare(b.date))[0] || null, label: macro?.releases.find((r) => r.kind === k.kind)?.label || k.short, n: rs.length,
        absMove: rs.length ? rs.reduce((a, y) => a + Math.abs(y.re.day), 0) / rs.length : null,
        hawk: side("hawkish"), dove: side("dovish"),
      };
    }).filter((x) => x.n > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candles, releases, active, macro, cal]);
  const avgDay = useMemo(() => {
    if (candles.length < 30) return null;
    const ch = candles.slice(1).map((c, i) => Math.abs((c.close - candles[i].close) / candles[i].close) * 100);
    return ch.reduce((a, b) => a + b, 0) / ch.length;
  }, [candles]);

  const upcoming = useMemo(() => (cal || []).filter((e) => e.currency === "USD" && (e.impact === "High" || e.impact === "Medium") && new Date(e.date).getTime() > Date.now() - 3600e3).slice(0, 10), [cal]);
  const table = useMemo(() => [...releases].reverse().slice(0, 30), [releases]);

  const toggle = (k: Kind) => setActive((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const s = macro?.score;
  const re = selected ? reaction(selected) : null;

  return (
    <div className="desk">
      <div className="desk xl:grid-cols-[minmax(0,1fr)_320px]">
        <section className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1 px-5 pb-2 pt-3">
            <AssetPicker value={asset} onChange={setAsset} large />
            <div className="no-bar flex max-w-full gap-4 overflow-x-auto text-[13px]">
              {KINDS.map((k) => (
                <button key={k.kind} onClick={() => toggle(k.kind)} aria-pressed={active.has(k.kind)} className={clsx("whitespace-nowrap py-1", active.has(k.kind) ? "font-semibold text-accent" : "text-mute hover:text-dim")}>{k.short}</button>
              ))}
            </div>
            <span className="text-[13px] text-mute sm:ml-auto">{macro ? (macro.exact ? "Dates de publication exactes" : full ? "Dates estimées, une clé FRED gratuite donne les dates exactes" : "Dates de publication estimées") : ""}</span>
          </div>
          {pErr ? <div className="p-5"><ErrorState error={pErr} /></div> : !candles.length ? <Skeleton className="m-5 h-[480px]" /> : (
            <PriceChart candles={candles} events={events} selectedId={selected ? `${selected.kind}|${selected.date}` : null} assetName={ins.name} height={520} digits={Math.min(ins.digits, 4)} overlay={ma}
              onEventClick={(e) => setSelected(macro?.releases.find((r) => `${r.kind}|${r.date}` === e.id) || null)} />
          )}
        </section>

        <div className="desk content-stretch">
          <section className="px-5 py-5">
            {mErr ? <ErrorState error={mErr} /> : !s ? <Skeleton className="h-56" /> : (
              <>
                <Meter value={s.total} label="Score macro du dollar" sub={s.label} />
                <dl className="num mt-5 space-y-2">
                  {([["Inflation", s.inflation], ["Emploi", s.employment], ["Croissance", s.growth], ["Fed", s.policy]] as [string, number][]).map(([n, v]) => (
                    <div key={n} className="grid grid-cols-[6rem_1fr_2.5rem] items-center gap-3"><dt className="text-dim">{n}</dt><dd><CenterBar value={v} /></dd><dd className={clsx("text-right font-semibold", tone(v))}>{v > 0 ? "+" : ""}{Math.round(v)}</dd></div>
                  ))}
                </dl>
                <p className="mt-4 text-[13px] leading-snug text-mute">Au-dessus de zéro, les chiffres poussent la Fed à garder des taux élevés : le dollar est soutenu, l&apos;or et les indices sont freinés.</p>
              </>
            )}
          </section>
          <section className="px-5 py-5">
            {selected ? (
              <>
                <p className="text-[13px] text-mute">{new Date(selected.date).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}{selected.estimatedDate && " (date estimée)"}</p>
                <p className="mt-0.5 text-[16px] font-semibold">{selected.label}</p>
                <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3">
                  <Fact label="Publié">{selected.display}</Fact>
                  <Fact label="Précédent" className="text-dim">{selected.prevDisplay}</Fact>
                  <Fact label={`${ins.name}, ce jour-là`} className={tone(re?.day)}>{fmtPct(re?.day)}</Fact>
                  <Fact label="Sur 5 séances" className={tone(re?.week)}>{fmtPct(re?.week)}</Fact>
                </div>
                <p className="mt-3"><Badge tone={toneBadge[selected.tone]}>{toneLabel[selected.tone]}</Badge></p>
              </>
            ) : <p className="text-dim">Survole ou touche un repère du graphique pour lire le chiffre et la réaction du prix. Un clic le garde ici.</p>}
          </section>
        </div>
      </div>

      <div className="desk xl:grid-cols-[minmax(0,1fr)_320px]">
        <Panel title={`${ins.name} : réaction aux publications`} subtitle={`Variation le jour de la publication, sur 2 ans.${avgDay ? ` Une journée ordinaire bouge de ${fmtNum(avgDay, 2)} %.` : ""}`} bodyClass="overflow-x-auto pt-1">
          {!stats.length ? <Skeleton className="m-5 h-32" /> : (
            <table className="data">
              <thead className="text-left"><tr>
                <th>Indicateur</th><th className="text-right">Amplitude</th><th className="hidden text-right sm:table-cell" title="Comparée à une journée ordinaire">Contre un jour ordinaire</th>
                <th className="text-right"><span className="hidden sm:inline">Chiffre pro</span><span className="sm:hidden">Pro</span>-dollar</th><th className="text-right"><span className="hidden sm:inline">Chiffre anti</span><span className="sm:hidden">Anti</span>-dollar</th><th className="hidden text-right sm:table-cell">Prochaine</th>
              </tr></thead>
              <tbody>
                {stats.map((x) => (
                  <tr key={x.kind}>
                    <td title={`${x.n} publications`}>{x.label}</td>
                    <td className="text-right font-semibold">{x.absMove == null ? "" : `${fmtNum(x.absMove, 2)} %`}</td>
                    <td className={clsx("hidden text-right sm:table-cell", avgDay && x.absMove && x.absMove > avgDay * 1.2 ? "font-semibold text-gold" : "text-dim")}>{avgDay && x.absMove ? `×${fmtNum(x.absMove / avgDay, 1)}` : ""}</td>
                    <td className={clsx("text-right", tone(x.hawk.avg))} title={x.hawk.n ? `${x.hawk.n} fois, dont ${Math.round(x.hawk.up ?? 0)} % en hausse` : undefined}>{x.hawk.n ? fmtPct(x.hawk.avg) : ""}</td>
                    <td className={clsx("text-right", tone(x.dove.avg))} title={x.dove.n ? `${x.dove.n} fois, dont ${Math.round(x.dove.up ?? 0)} % en hausse` : undefined}>{x.dove.n ? fmtPct(x.dove.avg) : ""}</td>
                    <td className="hidden whitespace-nowrap text-right text-dim sm:table-cell" title={x.next ? `${x.next.title}, prévu ${x.next.forecast || "?"}, précédent ${x.next.previous || "?"}` : "Au-delà des deux semaines du calendrier"}>
                      {x.next ? new Date(x.next.date).toLocaleString("fr-FR", { weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="px-5 py-3 text-[13px] text-mute">Pro-dollar : inflation, emploi ou croissance au-dessus du chiffre précédent, chômage en baisse, hausse de taux. Les moyennes passées ne garantissent rien pour la suite.</p>
        </Panel>
        <Panel title="Prochaines publications US">
          <ul>
            {upcoming.length ? upcoming.map((e) => (
              <li key={e.id} className="border-t border-line py-2 first:border-0">
                <p className={clsx("leading-snug", e.impact === "High" ? "font-semibold" : "text-dim")}>{e.title}</p>
                <p className="num flex justify-between gap-3 text-[13px] text-mute"><span>{new Date(e.date).toLocaleString("fr-FR", { weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}{e.forecast && `, prévu ${e.forecast}`}</span><span className="text-gold">{countdown(e.date)}</span></p>
              </li>
            )) : <li className="text-dim">Rien d&apos;important d&apos;ici la fin de la semaine prochaine.</li>}
          </ul>
        </Panel>
      </div>

      {full && (
        <Panel title="Historique des publications" bodyClass="">
          <div className="max-h-[460px] overflow-auto">
            <table className="data">
              <thead className="sticky top-0 bg-panel text-left"><tr><th>Date</th><th>Indicateur</th><th className="text-right">Publié</th><th className="hidden text-right sm:table-cell">Précédent</th><th>Lecture</th><th className="text-right">{ins.name}, ce jour-là</th><th className="text-right">5 séances</th></tr></thead>
              <tbody>
                {table.map((r) => { const x = reaction(r); return (
                  <tr key={r.kind + r.date} onClick={() => setSelected(r)} className={clsx("cursor-pointer", selected === r ? "bg-electric/40" : "hover:bg-panel-2")}>
                    <td className="text-dim">{new Date(r.date).toLocaleDateString("fr-FR")}</td>
                    <td>{r.label}</td>
                    <td className="text-right font-semibold">{r.display}</td>
                    <td className="hidden text-right text-dim sm:table-cell">{r.prevDisplay}</td>
                    <td><Badge tone={toneBadge[r.tone]}>{toneLabel[r.tone]}</Badge></td>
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
