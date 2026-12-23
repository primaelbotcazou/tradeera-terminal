"use client";
import { useState } from "react";
import clsx from "clsx";
import { useApi } from "@/lib/useApi";
import { Panel, Badge, Skeleton, ErrorState, Sparkline, Meter, CenterBar } from "@/components/ui";
import { heatColor } from "@/lib/format";

// Macro Pulse par pays : matrice pays × thème, détail d'un pays et biais macro des paires de devises.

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
  { key: "policy", label: "Banque centrale" },
];

const MAJORS = ["EURUSD", "GBPUSD", "USDJPY", "USDCHF", "AUDUSD", "NZDUSD", "USDCAD"];

const fmtPeriod = (p: string) => {
  const q = p.match(/^(\d{4})-Q(\d)$/);
  if (q) return `T${q[2]} ${q[1]}`;
  const [y, m] = p.split("-");
  return new Date(Date.UTC(+y, +m - 1, 1)).toLocaleDateString("fr-FR", { month: "short", year: "2-digit", timeZone: "UTC" });
};

function Cell({ i, digits = 1 }: { i: Indicator | null; digits?: number }) {
  if (!i) return <td className="text-right text-mute">n.d.</td>;
  const moved = i.change != null && Math.abs(i.change) >= 0.05;
  return (
    <td className={clsx("whitespace-nowrap text-right", i.stale && "text-mute")} title={`${i.source}, ${fmtPeriod(i.period)}${i.change != null ? `, ${i.change > 0 ? "+" : ""}${i.change.toFixed(2)} pt sur ${i.changeLabel}` : ""}${i.stale ? ". Donnée ancienne, exclue du score" : ""}`}>
      <span className="text-mute">{moved ? (i.change! > 0 ? "↑ " : "↓ ") : ""}</span>{i.value.toFixed(digits)} %
    </td>
  );
}

function ScoreCell({ v }: { v: number | null }) {
  return <td className="!p-0 text-center font-semibold" style={v == null ? undefined : { background: heatColor(v, 100) }}>{v == null ? <span className="text-mute">n.d.</span> : `${v > 0 ? "+" : ""}${Math.round(v)}`}</td>;
}

export default function MacroWorld() {
  const { data, error } = useApi<WorldMacro>("/api/macro/world", 3600);
  const [sel, setSel] = useState("US");
  const c = data?.countries.find((x) => x.id === sel);
  const ranked = data ? [...data.countries].sort((a, b) => b.scores.total - a.scores.total) : [];
  const majors = data ? MAJORS.map((p) => data.pairs.find((x) => x.pair === p)).filter(Boolean) as Pair[] : [];
  const crosses = data ? data.pairs.filter((p) => !MAJORS.includes(p.pair)).slice(0, 6) : [];

  return (
    <div className="desk">
      <div className="desk xl:grid-cols-[minmax(0,1fr)_320px]">
        <Panel title="Huit économies, quatre thèmes" subtitle="De −100 à +100. Au-dessus de zéro, les chiffres poussent la banque centrale à garder des taux élevés, ce qui soutient la devise." bodyClass="overflow-x-auto pt-1">
          {error ? <div className="p-5"><ErrorState error={error} /></div> : !data ? <Skeleton className="m-5 h-[360px]" /> : (
            <>
              <table className="data min-w-[860px]">
                <thead className="text-left"><tr>
                  <th>Pays</th><th className="text-right">Inflation</th><th className="text-right">Chômage</th><th className="text-right">PIB trimestre</th><th className="text-right">Taux court</th><th className="text-right">Taux 10 ans</th>
                  {THEMES.map((t) => <th key={t.key} className="w-[88px] !px-1 text-center">{t.label}</th>)}
                  <th className="text-right">Total</th>
                </tr></thead>
                <tbody>
                  {ranked.map((x) => (
                    <tr key={x.id} onClick={() => setSel(x.id)} className={clsx("cursor-pointer", sel === x.id ? "bg-electric/40" : "hover:bg-panel-2")}>
                      <td className="!py-2.5"><span className="font-medium">{x.name}</span> <span className="text-mute">{x.ccy}</span></td>
                      <Cell i={x.inflation} /><Cell i={x.unemployment} /><Cell i={x.growth} digits={2} /><Cell i={x.rate} digits={2} /><Cell i={x.yield10} digits={2} />
                      {THEMES.map((t) => <ScoreCell key={t.key} v={x.scores[t.key]} />)}
                      <td className={clsx("text-right text-[18px] font-semibold", x.scores.total >= 12 ? "text-up" : x.scores.total <= -12 ? "text-down" : "text-fg")}>{x.scores.total > 0 ? "+" : ""}{Math.round(x.scores.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="px-5 py-3 text-[13px] text-mute">
                Sources : OCDE, Eurostat, BCE, BRI. Une valeur grisée a plus de 9 mois et ne compte pas dans le score.
                {data.errors.length > 0 && <> Source indisponible : {data.errors.join(", ")}.</>}
              </p>
            </>
          )}
        </Panel>

        <section className="px-5 py-5">
          {!c ? <Skeleton className="h-72" /> : (
            <>
              <p className="text-[24px] font-semibold leading-tight">{c.name}</p>
              <p className="text-[13px] text-mute">{c.bank}</p>
              <div className="mt-4"><Meter value={c.scores.total} label="Score total" sub={c.label} /></div>
              <dl className="num mt-5">
                {([["Inflation", c.inflation], ["Chômage", c.unemployment], ["PIB trimestre", c.growth], ["Taux court", c.rate]] as const).map(([n, i]) => (
                  <div key={n} className="flex items-center justify-between gap-3 border-t border-line py-2">
                    <div><dt className="text-[13px] text-mute">{n}</dt><dd className="text-[18px] font-semibold leading-tight">{i ? `${i.value.toFixed(2)} %` : "n.d."}</dd></div>
                    {i && <Sparkline data={i.history.map((p) => p.value)} width={120} height={32} color="var(--color-accent)" />}
                  </div>
                ))}
              </dl>
            </>
          )}
        </section>
      </div>

      <div className="desk md:grid-cols-2">
        {([["Paires majeures", majors], ["Plus forts écarts entre deux devises", crosses]] as [string, Pair[]][]).map(([title, list]) => (
          <Panel key={title} title={title}>
            {!data ? <Skeleton className="h-40" /> : (
              <ul className="num">
                {list.map((p) => (
                  <li key={p.pair} className="grid grid-cols-[5rem_1fr_2.5rem_5rem] items-center gap-4 py-1.5">
                    <span className="font-medium">{p.base}/{p.quote}</span><CenterBar value={p.diff} />
                    <span className="text-right font-semibold">{p.diff > 0 ? "+" : ""}{Math.round(p.diff)}</span>
                    <Badge tone={p.bias === "Haussier" ? "up" : p.bias === "Baissier" ? "down" : "neutral"} className="justify-end">{p.bias}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        ))}
      </div>
    </div>
  );
}
