"use client";
import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { useApi } from "@/lib/useApi";
import { Panel, Segmented, Badge, Skeleton, ErrorState, Gauge } from "@/components/ui";
import PriceChart, { type ChartMarker, type Candle } from "@/components/charts/PriceChart";
import AssetPicker from "@/components/widgets/AssetPicker";
import MacroWorld from "@/components/widgets/MacroWorld";
import { BY_ID } from "@/lib/instruments";
import { useEdition } from "@/lib/useEdition";
import { fmtNum, fmtPct, tone, countdown } from "@/lib/format";

type Kind = "CPI" | "NFP" | "UNRATE" | "PCE" | "GDP" | "FED";
interface Release { kind: Kind; label: string; date: string; period: string; value: number; previous: number | null; display: string; prevDisplay: string; tone: "hawkish" | "dovish" | "neutral"; estimatedDate: boolean }
interface Macro { releases: Release[]; exact: boolean; score: { total: number; inflation: number; employment: number; growth: number; policy: number; label: string } }
interface CalEvent { id: string; title: string; currency: string; date: string; impact: string; forecast: string; previous: string }

const KINDS: { kind: Kind; short: string; color: string }[] = [
  { kind: "CPI", short: "CPI", color: "#e8b64c" },
  { kind: "NFP", short: "NFP", color: "#4c8dff" },
  { kind: "UNRATE", short: "CHÔ", color: "#38bdf8" },
  { kind: "PCE", short: "PCE", color: "#f59e0b" },
  { kind: "GDP", short: "PIB", color: "#9b7bff" },
  { kind: "FED", short: "FED", color: "#f472b6" },
];
const KMAP = Object.fromEntries(KINDS.map((k) => [k.kind, k])) as Record<Kind, (typeof KINDS)[number]>;

// Titres ForexFactory correspondant à chaque indicateur (pour la prochaine publication)
const NEXT_MATCH: Record<Kind, RegExp> = {
  CPI: /^CPI (m\/m|y\/y)$/i, NFP: /Non-Farm Employment Change/i, UNRATE: /^Unemployment Rate$/i,
  PCE: /Core PCE Price Index/i, GDP: /GDP q\/q/i, FED: /Federal Funds Rate/i,
};

const toneLabel = { hawkish: "Soutien USD", dovish: "Pression USD", neutral: "Neutre" } as const;
const toneBadge = { hawkish: "up", dovish: "down", neutral: "neutral" } as const;

export default function MacroPage() {
  const [view, setView] = useState<"world" | "us">("world");
  return (
    <div className="space-y-4 fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented value={view} onChange={setView} options={[{ value: "world", label: "Par pays (G10)" }, { value: "us", label: "Publications US sur le graphique" }]} />
        <p className="text-[11px] text-mute">Inflation, emploi, croissance et banques centrales des 8 devises majeures</p>
      </div>
      {view === "world" ? <MacroWorld /> : <MacroUS />}
    </div>
  );
}

function MacroUS() {
  const edition = useEdition();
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

  const markers = useMemo<ChartMarker[]>(() => releases.map((r) => ({
    id: `${r.kind}|${r.date}`,
    time: Math.floor(new Date(r.date + "T14:00:00Z").getTime() / 1000),
    position: r.tone === "dovish" ? "belowBar" : "aboveBar",
    shape: r.tone === "hawkish" ? "arrowDown" : r.tone === "dovish" ? "arrowUp" : "circle",
    color: KMAP[r.kind].color,
    text: KMAP[r.kind].short,
    size: r.kind === "FED" ? 1.4 : 1,
  })), [releases]);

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
        kind: k.kind, color: k.color,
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

  return (
    <div className="space-y-4 fade-in">
      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <Panel
          title={`${ins.name} · publications macro US`}
          subtitle={macro ? (macro.exact ? "Dates de publication exactes (FRED/ALFRED)" : `Dates de publication estimées${edition === "full" ? " · ajoutez une clé FRED gratuite pour les dates exactes" : ""}`) : "Chargement…"}
          bodyClass="p-0"
          right={<AssetPicker value={asset} onChange={setAsset} />}
        >
          <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-4 py-2">
            {KINDS.map((k) => (
              <button key={k.kind} onClick={() => toggle(k.kind)}
                className={clsx("flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-semibold ring-1 ring-inset transition", active.has(k.kind) ? "bg-panel-3 text-fg ring-line-2" : "text-mute ring-transparent hover:text-dim")}>
                <span className="h-2 w-2 rounded-full" style={{ background: active.has(k.kind) ? k.color : "#3a475c" }} />{k.short === "CHÔ" ? "Chômage" : k.short}
              </button>
            ))}
            <span className="ml-auto text-[10.5px] text-mute">▼ au-dessus : lecture hawkish (soutien USD) · ▲ en dessous : dovish · Cliquez un marqueur</span>
          </div>
          {pErr ? <div className="p-4"><ErrorState error={pErr} /></div> : !candles.length ? <Skeleton className="m-4 h-[480px]" /> : (
            <PriceChart candles={candles} markers={markers} height={500} digits={Math.min(ins.digits, 4)} overlay={ma}
              onMarkerClick={(id) => { const [k, d] = id.split("|"); setSelected(macro?.releases.find((r) => r.kind === k && r.date === d) || null); }} />
          )}
        </Panel>

        <div className="space-y-4">
          <Panel halo={!s ? undefined : s.total >= 20 ? "up" : s.total <= -20 ? "down" : "gold"} title="Macro Score USD" subtitle="Synthèse inflation, emploi, croissance, politique monétaire">
            {mErr ? <ErrorState error={mErr} /> : !s ? <Skeleton className="h-56" /> : (
              <>
                <Gauge value={s.total} label={s.label} size={200} />
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {[["Inflation", s.inflation], ["Emploi", s.employment], ["Croissance", s.growth], ["Fed", s.policy]].map(([n, v]) => (
                    <div key={n as string} className="rounded-lg border border-line bg-panel-2 px-3 py-2">
                      <p className="text-[10.5px] uppercase tracking-wider text-mute">{n}</p>
                      <p className={clsx("num text-lg font-bold", tone(v as number))}>{(v as number) > 0 ? "+" : ""}{Math.round(v as number)}</p>
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-[10.5px] leading-relaxed text-mute">Score de −100 à +100. Positif = données qui poussent la Fed à rester restrictive (soutien du dollar, pression sur l&apos;or et les indices). Modèle indicatif.</p>
              </>
            )}
          </Panel>
          <Panel title="Publication sélectionnée">
            {selected ? (() => { const re = reaction(selected); return (
              <div className="space-y-2 fade-in">
                <div className="flex items-center justify-between"><p className="text-sm font-semibold">{selected.label}</p><Badge tone={toneBadge[selected.tone]}>{toneLabel[selected.tone]}</Badge></div>
                <p className="text-[11px] text-mute">Publié le {new Date(selected.date).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}{selected.estimatedDate && " (date estimée)"} · période {selected.period.slice(0, 7)}</p>
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-lg bg-panel-2 p-2"><p className="text-[10px] text-mute">Publié</p><p className="num text-base font-bold">{selected.display}</p></div>
                  <div className="rounded-lg bg-panel-2 p-2"><p className="text-[10px] text-mute">Précédent</p><p className="num text-base font-bold text-dim">{selected.prevDisplay}</p></div>
                  <div className="rounded-lg bg-panel-2 p-2"><p className="text-[10px] text-mute">{ins.name} le jour J</p><p className={clsx("num text-base font-bold", tone(re?.day))}>{fmtPct(re?.day)}</p></div>
                  <div className="rounded-lg bg-panel-2 p-2"><p className="text-[10px] text-mute">Sur 5 séances</p><p className={clsx("num text-base font-bold", tone(re?.week))}>{fmtPct(re?.week)}</p></div>
                </div>
              </div>); })() : <p className="text-xs text-mute">Cliquez sur un marqueur du graphique ou une ligne du tableau pour voir le chiffre et la réaction du marché.</p>}
          </Panel>
        </div>
      </div>

      <Panel
        title={`Comment ${ins.name} réagit aux publications US`}
        subtitle={`Variation le jour de la publication sur 2 ans, selon la lecture du chiffre${avgDay ? ` · journée ordinaire : ${fmtNum(avgDay, 2)} % en moyenne` : ""}`}
        bodyClass="p-0"
      >
        {!stats.length ? <Skeleton className="m-4 h-32" /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]">
              <thead className="text-[10.5px] uppercase tracking-wider text-mute">
                <tr className="border-b border-line">
                  <th className="px-4 py-2 text-left">Indicateur</th>
                  <th className="px-2 text-right">Publications</th>
                  <th className="px-2 text-right" title="Variation absolue moyenne le jour J">Amplitude moy.</th>
                  <th className="px-2 text-right" title="Comparée à une journée ordinaire">vs journée ordinaire</th>
                  <th className="px-2 text-right text-up">Soutien USD : var. moy.</th>
                  <th className="px-2 text-right text-up">% hausse</th>
                  <th className="px-2 text-right text-down">Pression USD : var. moy.</th>
                  <th className="px-2 text-right text-down">% hausse</th>
                  <th className="px-4 text-right">Prochaine</th>
                </tr>
              </thead>
              <tbody className="num">
                {stats.map((x) => (
                  <tr key={x.kind} className="border-b border-line/60">
                    <td className="px-4 py-2 font-sans"><span className="mr-2 inline-block h-2 w-2 rounded-full" style={{ background: x.color }} />{x.label}</td>
                    <td className="px-2 text-right text-dim">{x.n}</td>
                    <td className="px-2 text-right font-semibold">{x.absMove == null ? "—" : `${fmtNum(x.absMove, 2)} %`}</td>
                    <td className={clsx("px-2 text-right", avgDay && x.absMove && x.absMove > avgDay * 1.2 ? "text-gold" : "text-dim")}>{avgDay && x.absMove ? `×${fmtNum(x.absMove / avgDay, 1)}` : "—"}</td>
                    <td className={clsx("px-2 text-right", tone(x.hawk.avg))}>{x.hawk.n ? fmtPct(x.hawk.avg) : "—"} <span className="text-[10px] text-mute">({x.hawk.n})</span></td>
                    <td className="px-2 text-right text-dim">{x.hawk.up == null ? "—" : `${Math.round(x.hawk.up)} %`}</td>
                    <td className={clsx("px-2 text-right", tone(x.dove.avg))}>{x.dove.n ? fmtPct(x.dove.avg) : "—"} <span className="text-[10px] text-mute">({x.dove.n})</span></td>
                    <td className="px-2 text-right text-dim">{x.dove.up == null ? "—" : `${Math.round(x.dove.up)} %`}</td>
                    <td className="whitespace-nowrap px-4 text-right font-sans text-[11px]" title={x.next ? `${x.next.title} · prévision ${x.next.forecast || "—"} · précédent ${x.next.previous || "—"}` : "Hors des 2 semaines couvertes par le calendrier"}>
                      {x.next ? <span className="text-gold">{new Date(x.next.date).toLocaleString("fr-FR", { weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</span> : <span className="text-mute">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="px-4 py-2 text-[10.5px] text-mute">Lecture : « Soutien USD » = chiffre plus fort que le précédent pour l&apos;inflation, l&apos;emploi et la croissance (ou chômage en baisse, hausse de taux). « % hausse » = part des publications où {ins.name} a fini la journée en hausse. Statistique indicative, sans valeur de prévision garantie.</p>
          </div>
        )}
      </Panel>

      <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
        <Panel title="Historique des publications et réaction du marché" subtitle={`Variation de ${ins.name} le jour de la publication et sur 5 séances`} bodyClass="p-0">
          <div className="max-h-[420px] overflow-auto">
            <table className="w-full text-[12px]">
              <thead className="sticky top-0 bg-panel text-[10.5px] uppercase tracking-wider text-mute">
                <tr className="border-b border-line"><th className="px-4 py-2 text-left">Date</th><th className="px-2 text-left">Indicateur</th><th className="px-2 text-right">Publié</th><th className="px-2 text-right">Précédent</th><th className="px-2 text-left">Lecture</th><th className="px-2 text-right">Jour J</th><th className="px-4 text-right">5 séances</th></tr>
              </thead>
              <tbody>
                {table.map((r) => { const re = reaction(r); return (
                  <tr key={r.kind + r.date} onClick={() => setSelected(r)} className="cursor-pointer border-b border-line/60 hover:bg-panel-2">
                    <td className="num px-4 py-2 text-dim">{new Date(r.date).toLocaleDateString("fr-FR")}{r.estimatedDate && <span className="text-mute">*</span>}</td>
                    <td className="px-2"><span className="mr-2 inline-block h-2 w-2 rounded-full" style={{ background: KMAP[r.kind].color }} />{r.label}</td>
                    <td className="num px-2 text-right font-semibold">{r.display}</td>
                    <td className="num px-2 text-right text-dim">{r.prevDisplay}</td>
                    <td className="px-2"><Badge tone={toneBadge[r.tone]}>{toneLabel[r.tone]}</Badge></td>
                    <td className={clsx("num px-2 text-right", tone(re?.day))}>{fmtPct(re?.day)}</td>
                    <td className={clsx("num px-4 text-right", tone(re?.week))}>{fmtPct(re?.week)}</td>
                  </tr>); })}
              </tbody>
            </table>
          </div>
        </Panel>
        <Panel title="Prochaines publications US" subtitle="Impact moyen et fort" bodyClass="p-0">
          <ul className="divide-y divide-line/60">
            {upcoming.length ? upcoming.map((e) => (
              <li key={e.id} className="flex items-center gap-3 px-4 py-2.5">
                <span className={clsx("h-6 w-1 rounded", e.impact === "High" ? "bg-down" : "bg-gold")} />
                <div className="min-w-0 flex-1"><p className="truncate text-[12.5px] font-medium">{e.title}</p><p className="text-[10.5px] text-mute">{new Date(e.date).toLocaleString("fr-FR", { weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })} · Prév. {e.forecast || "—"} · Préc. {e.previous || "—"}</p></div>
                <span className="num whitespace-nowrap text-[11px] text-gold">{countdown(e.date)}</span>
              </li>
            )) : <li className="px-4 py-6 text-center text-xs text-mute">Aucune publication majeure à venir cette semaine.</li>}
          </ul>
        </Panel>
      </div>
      <p className="text-[10.5px] text-mute">* date de publication estimée. Sources : Bureau of Labor Statistics, BEA, Réserve fédérale (FRED). {fmtNum(releases.length, 0)} publications affichées.</p>
    </div>
  );
}
