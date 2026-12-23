"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { useApi } from "@/lib/useApi";
import { Panel, Badge, Skeleton, ErrorState, Sparkline, Meter, CenterBar } from "@/components/ui";
import { countdown, fmtNum, fmtPct, heatColor } from "@/lib/format";

// Macro Pulse par pays : classement des huit devises, matrice pays × thème, détail d'un pays
// (chiffres, positions des fonds, prix de la semaine) et écart entre toutes les devises.

interface Indicator { value: number; period: string; source: string; history: { period: string; value: number }[]; change: number | null; changeLabel: string; stale: boolean }
type Theme = "inflation" | "employment" | "growth" | "policy";
interface Country {
  id: string; name: string; ccy: string; bank: string;
  inflation: Indicator | null; unemployment: Indicator | null; growth: Indicator | null; rate: Indicator | null; yield10: Indicator | null;
  scores: Record<Theme, number | null> & { total: number }; label: string;
}
interface Pair { pair: string; base: string; quote: string; diff: number; bias: "Haussier" | "Baissier" | "Neutre" }
export interface WorldMacro { countries: Country[]; pairs: Pair[]; errors: string[]; updated: string }

const THEMES: { key: Theme; label: string }[] = [
  { key: "inflation", label: "Inflation" },
  { key: "employment", label: "Emploi" },
  { key: "growth", label: "Croissance" },
  { key: "policy", label: "Politique" },
];

const MAJORS = ["EURUSD", "GBPUSD", "USDJPY", "USDCHF", "AUDUSD", "NZDUSD", "USDCAD"];

const fmtPeriod = (p: string) => {
  const q = p.match(/^(\d{4})-Q(\d)$/);
  if (q) return `T${q[2]} ${q[1]}`;
  const [y, m] = p.split("-");
  return new Date(Date.UTC(+y, +m - 1, 1)).toLocaleDateString("fr-FR", { month: "short", year: "2-digit", timeZone: "UTC" });
};

function Cell({ i, digits = 1, className }: { i: Indicator | null; digits?: number; className?: string }) {
  if (!i) return <td className={clsx("text-right text-mute", className)}>n.d.</td>;
  const moved = i.change != null && Math.abs(i.change) >= 0.05;
  return (
    <td className={clsx("whitespace-nowrap text-right", i.stale && "text-mute", className)} title={`${i.source}, ${fmtPeriod(i.period)}${i.change != null ? `, ${i.change > 0 ? "+" : ""}${fmtNum(i.change, 2)} pt sur ${i.changeLabel}` : ""}${i.stale ? ". Donnée ancienne, exclue du score" : ""}`}>
      <span className="text-mute">{moved ? (i.change! > 0 ? "↑ " : "↓ ") : ""}</span>{fmtNum(i.value, digits)} %
    </td>
  );
}

const signed = (v: number) => `${Math.round(v) > 0 ? "+" : ""}${fmtNum(v, 0)}`;

function ScoreCell({ v }: { v: number | null }) {
  return (
    <td className="!p-[3px]">
      <span className={clsx("block rounded-md py-2 text-center font-semibold xl:py-[14px]", v == null && "text-mute")} style={v == null ? undefined : { background: heatColor(v, 100) }}>{v == null ? "n.d." : signed(v)}</span>
    </td>
  );
}

type Side = 1 | 0 | -1;
const side = (v: number | null | undefined, from: number): Side => (v == null || Math.abs(v) < from ? 0 : v > 0 ? 1 : -1);
const SIDE_TEXT = { 1: "text-up", 0: "text-dim", [-1]: "text-down" } as Record<Side, string>;

/** Les huit devises posées sur une même échelle : à droite les chiffres soutiennent la devise, à gauche ils la fragilisent. */
function Ranking({ countries, sel, onSelect }: { countries: Country[]; sel: string; onSelect: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  const max = Math.max(40, Math.ceil(Math.max(...countries.map((c) => Math.abs(c.scores.total))) / 20) * 20);
  const PILL = 64, LANE = 40;
  // Deux devises proches ne se recouvrent pas : la seconde monte d'un étage
  const ends: number[] = [];
  const pills = [...countries].sort((a, b) => a.scores.total - b.scores.total).map((c) => {
    const x = Math.max(PILL / 2, Math.min(width - PILL / 2, (0.5 + c.scores.total / max / 2) * width));
    let lane = ends.findIndex((e) => x - PILL / 2 > e + 4);
    if (lane < 0) lane = ends.length;
    ends[lane] = x + PILL / 2;
    return { c, x, lane };
  });
  const height = Math.max(1, ends.length) * LANE + 22;
  return (
    <div ref={box} className="num relative" style={{ height: height + 34 }}>
      {width > 0 && pills.map(({ c, x, lane }, i) => {
        const s = side(c.scores.total, 12), top = height - 22 - (lane + 1) * LANE;
        return (
          <button key={c.id} onClick={() => onSelect(c.id)} aria-pressed={sel === c.id} title={c.name} className="group absolute top-0 -translate-x-1/2" style={{ left: x, height, width: PILL, zIndex: ends.length - lane + (sel === c.id ? 10 : 0) }}>
            <span className={clsx("absolute left-1/2 w-px -translate-x-1/2", s > 0 ? "bg-up/50" : s < 0 ? "bg-down/50" : "bg-line-2")} style={{ top: top + 32, bottom: 0 }} />
            <span className={clsx("pop absolute inset-x-0 flex h-8 items-center justify-center gap-1.5 rounded-full text-[12.5px] font-semibold transition-transform group-hover:scale-108",
              sel === c.id ? "pill-on" : s > 0 ? "pill-up" : s < 0 ? "pill-down" : "pill-flat")} style={{ top, animationDelay: `${i * 60}ms` }}>
              {c.ccy}<span className="opacity-80">{signed(c.scores.total)}</span>
            </span>
          </button>
        );
      })}
      <span className="absolute inset-x-0 h-2 rounded-full bg-linear-to-r from-down via-[#1d2247] to-up opacity-80" style={{ top: height }} />
      <span className="absolute left-1/2 h-4 w-0.5 -translate-x-1/2 rounded-full bg-fg" style={{ top: height - 4 }} />
      <p className="absolute inset-x-0 flex justify-between text-[12px] text-mute" style={{ top: height + 14 }}><span>−{max}, devise fragilisée</span><span className="max-sm:hidden">0</span><span>devise soutenue, +{max}</span></p>
    </div>
  );
}

/** Écart de score entre toutes les devises : ligne contre colonne */
function Matrix({ countries, sel, onSelect }: { countries: Country[]; sel: string; onSelect: (id: string) => void }) {
  const [hot, setHot] = useState<[number, number] | null>(null);
  const best = useMemo(() => {
    let m = 0;
    for (const a of countries) for (const b of countries) m = Math.max(m, a.scores.total - b.scores.total);
    return m || 1;
  }, [countries]);
  const h = hot && hot[0] !== hot[1] ? { a: countries[hot[0]], b: countries[hot[1]] } : null;
  const d = h ? h.a.scores.total - h.b.scores.total : 0;
  return (
    <div onMouseLeave={() => setHot(null)}>
      <p className="mb-2 min-h-5 text-[13px] text-dim">
        {h ? <>{h.a.ccy} contre {h.b.ccy} : <span className={clsx("font-semibold", SIDE_TEXT[side(d, 0.5)])}>{signed(d)}</span>. {Math.abs(d) < 15 ? "Pas d'avantage net." : `Les chiffres favorisent ${d > 0 ? h.a.ccy : h.b.ccy}.`}</> : "Une case verte : la devise de la ligne a de meilleurs chiffres que celle de la colonne."}
      </p>
      <div className="num grid grid-cols-[2.6rem_repeat(8,minmax(0,1fr))] gap-[3px] text-center text-[13px]">
        <span />
        {countries.map((b, j) => <span key={b.id} className={clsx("pb-1 text-[12px] font-semibold", hot?.[1] === j ? "text-fg" : "text-mute")}>{b.ccy}</span>)}
        {countries.map((a, i) => [
          <button key={a.id} onClick={() => onSelect(a.id)} className={clsx("self-center text-left text-[13px] font-semibold", hot?.[0] === i || sel === a.id ? "text-fg" : "text-mute hover:text-fg")}>{a.ccy}</button>,
          ...countries.map((b, j) => {
            const v = a.scores.total - b.scores.total;
            return i === j ? <span key={b.id + a.id} className="rounded-[5px] bg-white/3" /> : (
              <span key={b.id + a.id} onMouseEnter={() => setHot([i, j])} className={clsx("rounded-[5px] py-[7px] font-medium transition-[outline-color] duration-150", hot?.[0] === i && hot[1] === j ? "outline-2 outline-fg" : "outline-2 outline-transparent", Math.abs(v) < 15 && "text-dim")} style={{ background: heatColor(v, best) }}>{signed(v)}</span>
            );
          }),
        ])}
      </div>
    </div>
  );
}

interface CotRow { market: { id: string }; cotIndex: number }
interface Release { id: string; title: string; currency: string; date: string; impact: string; forecast: string }

/** Trois regards sur la même devise : les chiffres du pays, les positions des fonds et le prix de la semaine */
function Signals({ c, cot, week }: { c: Country; cot?: number; week?: number }) {
  const rows = [
    { name: "Chiffres du pays", v: c.scores.total, text: signed(c.scores.total), s: side(c.scores.total, 12) },
    { name: "Position des fonds", v: cot == null ? null : (cot - 50) * 2, text: cot == null ? "n.d." : `${Math.round(cot)}/100`, s: side(cot == null ? null : cot - 50, 10) },
    { name: "Prix cette semaine", v: week == null ? null : Math.max(-100, Math.min(100, week * 50)), text: week == null ? "n.d." : fmtPct(week), s: side(week, 0.15) },
  ];
  const up = rows.filter((r) => r.s > 0).length, down = rows.filter((r) => r.s < 0).length;
  const verdict = up === 3 ? { t: "Les trois signaux soutiennent la devise.", c: "text-up" }
    : down === 3 ? { t: "Les trois signaux pèsent sur la devise.", c: "text-down" }
    : up && down ? { t: "Les signaux se contredisent.", c: "text-gold" }
    : up === 2 ? { t: "Deux signaux sur trois soutiennent la devise.", c: "text-up" }
    : down === 2 ? { t: "Deux signaux sur trois pèsent sur la devise.", c: "text-down" }
    : { t: "Pas de tendance nette.", c: "text-dim" };
  return (
    <div className="num">
      <p className={clsx("mb-3 font-semibold", verdict.c)}>{verdict.t}</p>
      {rows.map((r) => (
        <div key={r.name} className="grid grid-cols-[7.6rem_1fr_3.6rem] items-center gap-3 py-1.5 text-[13px]">
          <span className="text-dim">{r.name}</span><CenterBar value={r.v ?? 0} /><span className={clsx("text-right font-semibold", SIDE_TEXT[r.s])}>{r.text}</span>
        </div>
      ))}
    </div>
  );
}

export default function MacroWorld() {
  const { data, error } = useApi<WorldMacro>("/api/macro/world", 900);
  const { data: cot } = useApi<CotRow[]>("/api/cot", 900);
  const { data: heat } = useApi<{ strength: { w1: { ccy: string; value: number }[] } }>("/api/heatmap", 60);
  const { data: cal } = useApi<Release[]>("/api/calendar", 300);
  const [sel, setSel] = useState("US");
  const ranked = useMemo(() => (data ? [...data.countries].sort((a, b) => b.scores.total - a.scores.total) : []), [data]);
  const c = ranked.find((x) => x.id === sel) ?? ranked[0];
  const majors = data ? MAJORS.map((p) => data.pairs.find((x) => x.pair === p)).filter(Boolean) as Pair[] : [];
  const top = ranked[0], low = ranked.at(-1);
  const wide = data ? [...data.pairs].sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))[0] : undefined;
  const next = c && (cal ?? []).filter((e) => e.currency === c.ccy && (e.impact === "High" || e.impact === "Medium") && new Date(e.date).getTime() > Date.now()).slice(0, 2);

  if (error && !data) return <div className="desk"><section className="p-5"><ErrorState error={error} /></section></div>;

  return (
    <div className="desk">
      <div className="desk xl:grid-cols-[minmax(0,1fr)_340px]">
        <Panel title="Quelle devise a les meilleurs chiffres ?" subtitle="Inflation, emploi, croissance et banque centrale réunis en un score. Choisis une devise pour la détailler.">
          {!data ? <Skeleton className="h-44" /> : <Ranking countries={data.countries} sel={c?.id ?? ""} onSelect={setSel} />}
        </Panel>
        <section className="grid content-center gap-4 px-5 py-5">
          {!top || !low ? <Skeleton className="h-36" /> : (
            <>
              <button onClick={() => setSel(top.id)} className="flex items-baseline justify-between gap-3 text-left hover:text-accent"><span><span className="block text-[13px] text-mute">La mieux soutenue</span><span className="text-[17px] font-semibold">{top.name}</span></span><span className="num text-[26px] font-semibold leading-none text-up">{top.ccy} {signed(top.scores.total)}</span></button>
              <button onClick={() => setSel(low.id)} className="flex items-baseline justify-between gap-3 text-left hover:text-accent"><span><span className="block text-[13px] text-mute">La plus fragile</span><span className="text-[17px] font-semibold">{low.name}</span></span><span className="num text-[26px] font-semibold leading-none text-down">{low.ccy} {signed(low.scores.total)}</span></button>
              {wide && <p className="border-t border-line pt-3 text-[13px] text-dim">Plus grand écart suivi : <span className="font-semibold text-fg">{wide.base}/{wide.quote}</span>, {signed(wide.diff)}. Les chiffres jouent pour {wide.diff > 0 ? wide.base : wide.quote}.</p>}
            </>
          )}
        </section>
      </div>

      <div className="desk xl:grid-cols-[minmax(0,1fr)_340px]">
        <Panel title="Le détail par pays" subtitle="De −100 à +100. Au-dessus de zéro, les chiffres poussent la banque centrale à garder des taux élevés, ce qui soutient la devise." bodyClass="overflow-x-auto pt-1">
          {!data ? <Skeleton className="m-5 h-[360px]" /> : (
            <>
              <table className="data min-w-[760px]">
                <thead className="text-left"><tr>
                  <th>Pays</th><th className="text-right">Total</th><th className="text-right">Inflation</th><th className="text-right">Chômage</th><th className="text-right">PIB trimestre</th><th className="text-right">Taux directeur</th><th className="hidden text-right 2xl:table-cell">Taux 10 ans</th>
                  {THEMES.map((t) => <th key={t.key} className="w-[84px] !px-1 text-center">{t.label}</th>)}
                </tr></thead>
                <tbody>
                  {ranked.map((x) => (
                    <tr key={x.id} onClick={() => setSel(x.id)} className={clsx("cursor-pointer transition-colors", c?.id === x.id ? "bg-electric/40" : "hover:bg-white/4")}>
                      <td className="whitespace-nowrap !py-2"><span className="font-medium">{x.name}</span> <span className="text-mute">{x.ccy}</span></td>
                      <td className={clsx("text-right text-[18px] font-semibold", SIDE_TEXT[side(x.scores.total, 12)])}>{signed(x.scores.total)}</td>
                      <Cell i={x.inflation} /><Cell i={x.unemployment} /><Cell i={x.growth} digits={2} /><Cell i={x.rate} digits={2} /><Cell i={x.yield10} digits={2} className="hidden 2xl:table-cell" />
                      {THEMES.map((t) => <ScoreCell key={t.key} v={x.scores[t.key]} />)}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="px-5 py-3 text-[13px] text-mute">
                Sources : OCDE, Eurostat, Banque des règlements internationaux, Fed de New York. Une valeur grisée a plus de 9 mois et ne compte pas dans le score.
                {data.errors.length > 0 && <> Source indisponible : {data.errors.join(", ")}.</>}
              </p>
            </>
          )}
        </Panel>

        <section className="px-5 py-5">
          {!c ? <Skeleton className="h-72" /> : (
            <>
              <div className="flex items-baseline justify-between gap-3"><p className="text-[22px] font-semibold leading-tight">{c.name}</p><span className="font-display text-[22px] leading-none text-accent">{c.ccy}</span></div>
              <p className="text-[13px] text-mute">{c.bank}</p>
              <div className="mt-4"><Meter value={c.scores.total} label="Score des chiffres" sub={c.label} /></div>
              <div className="mt-5 border-t border-line pt-4">
                <Signals c={c} cot={cot?.find((x) => x.market.id === (c.ccy === "USD" ? "DXY" : c.ccy))?.cotIndex} week={heat?.strength?.w1?.find((x) => x.ccy === c.ccy)?.value} />
              </div>
              <dl className="num mt-4">
                {([["Inflation", c.inflation], ["Chômage", c.unemployment], ["Taux directeur", c.rate]] as const).map(([n, i]) => (
                  <div key={n} className="flex items-center justify-between gap-3 border-t border-line py-1.5">
                    <div><dt className="text-[13px] text-mute">{n}</dt><dd className="text-[17px] font-semibold leading-tight">{i ? `${fmtNum(i.value, 2)} %` : "n.d."}</dd></div>
                    {i && <Sparkline data={i.history.map((p) => p.value)} width={120} height={30} color="var(--color-accent)" />}
                  </div>
                ))}
              </dl>
              {next && next.length > 0 && (
                <div className="border-t border-line pt-3 text-[13px]">
                  {next.map((e) => <p key={e.id} className="flex justify-between gap-3 py-0.5"><span className="truncate text-dim">{e.title}</span><span className="num shrink-0 text-gold">{countdown(e.date)}</span></p>)}
                </div>
              )}
            </>
          )}
        </section>
      </div>

      <div className="desk lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Panel title="Chaque devise contre les autres">
          {!data ? <Skeleton className="h-64" /> : <Matrix countries={ranked} sel={c?.id ?? ""} onSelect={setSel} />}
        </Panel>
        <Panel title="Paires majeures" subtitle="Biais des chiffres seulement, pas un signal d'achat ou de vente">
          {!data ? <Skeleton className="h-40" /> : (
            <ul className="num">
              {majors.map((p) => (
                <li key={p.pair} className="grid grid-cols-[4.6rem_1fr_2.5rem_4.6rem] items-center gap-3 border-t border-line py-[9px] first:border-0">
                  <span className="font-medium">{p.base}/{p.quote}</span><CenterBar value={p.diff} />
                  <span className="text-right font-semibold">{signed(p.diff)}</span>
                  <Badge tone={p.bias === "Haussier" ? "up" : p.bias === "Baissier" ? "down" : "neutral"} className="justify-end">{p.bias}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
