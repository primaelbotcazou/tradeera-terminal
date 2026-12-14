"use client";
import { useState } from "react";
import clsx from "clsx";
import { useApi } from "@/lib/useApi";
import { Panel, Badge, Skeleton, ErrorState, Sparkline, Gauge } from "@/components/ui";
import { FLAGS, heatColor, tone } from "@/lib/format";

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

function Cell({ i, unit = "%", digits = 1, invert = false }: { i: Indicator | null; unit?: string; digits?: number; invert?: boolean }) {
  if (!i) return <td className="px-2 text-right text-mute">—</td>;
  const ch = i.change == null ? null : invert ? -i.change : i.change;
  return (
    <td className="px-2 text-right" title={`${i.source} · ${fmtPeriod(i.period)}${i.change != null ? ` · ${i.change > 0 ? "+" : ""}${i.change.toFixed(2)} pt sur ${i.changeLabel}` : ""}${i.stale ? " · donnée ancienne, exclue du score" : ""}`}>
      <span className={clsx("num font-semibold", i.stale && "text-mute line-through decoration-mute/40")}>{i.value.toFixed(digits)}{unit}</span>
      {ch != null && Math.abs(i.change!) >= 0.05 && <span className={clsx("num ml-1 text-[10px]", tone(ch))}>{i.change! > 0 ? "▲" : "▼"}</span>}
      <span className="block text-[9.5px] text-mute">{fmtPeriod(i.period)}</span>
    </td>
  );
}

function ScoreCell({ v }: { v: number | null }) {
  if (v == null) return <td className="px-1 text-center text-mute">—</td>;
  return (
    <td className="px-1 py-1">
      <div className="num rounded-md py-1.5 text-center text-[12px] font-bold text-fg" style={{ background: heatColor(v, 100) }}>
        {v > 0 ? "+" : ""}{Math.round(v)}
      </div>
    </td>
  );
}

export default function MacroWorld() {
  const { data, error } = useApi<WorldMacro>("/api/macro/world", 3600);
  const [sel, setSel] = useState("US");
  const c = data?.countries.find((x) => x.id === sel);
  const ranked = data ? [...data.countries].sort((a, b) => b.scores.total - a.scores.total) : [];
  const majors = data ? MAJORS.map((p) => data.pairs.find((x) => x.pair === p)).filter(Boolean) as Pair[] : [];
  const crosses = data ? data.pairs.filter((p) => !MAJORS.includes(p.pair)).slice(0, 6) : [];

  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <Panel
          title="Macro par pays · G10"
          subtitle="Score de −100 à +100 par thème. Positif = données qui poussent la banque centrale à rester restrictive (soutien de la devise)."
          bodyClass="p-0"
        >
          {error ? <div className="p-4"><ErrorState error={error} /></div> : !data ? <Skeleton className="m-4 h-[360px]" /> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-[12px]">
                <thead className="text-[10.5px] uppercase tracking-wider text-mute">
                  <tr className="border-b border-line">
                    <th className="px-4 py-2 text-left">Pays</th>
                    <th className="px-2 text-right">Inflation</th>
                    <th className="px-2 text-right">Chômage</th>
                    <th className="px-2 text-right">PIB t/t</th>
                    <th className="px-2 text-right">Taux court</th>
                    <th className="px-2 text-right">10 ans</th>
                    {THEMES.map((t) => <th key={t.key} className="w-[74px] px-1 text-center">{t.label}</th>)}
                    <th className="w-[84px] px-3 text-center">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {ranked.map((x) => (
                    <tr key={x.id} onClick={() => setSel(x.id)}
                      className={clsx("cursor-pointer border-b border-line/60 transition-colors hover:bg-panel-2", sel === x.id && "bg-panel-2")}>
                      <td className="px-4 py-2">
                        <div className="flex items-center gap-2">
                          <span className="text-base leading-none">{FLAGS[x.ccy]}</span>
                          <div><p className="font-semibold">{x.name}</p><p className="text-[10px] text-mute">{x.ccy} · {x.bank}</p></div>
                        </div>
                      </td>
                      <Cell i={x.inflation} />
                      <Cell i={x.unemployment} invert />
                      <Cell i={x.growth} digits={2} />
                      <Cell i={x.rate} digits={2} />
                      <Cell i={x.yield10} digits={2} />
                      {THEMES.map((t) => <ScoreCell key={t.key} v={x.scores[t.key]} />)}
                      <td className="px-3 py-1">
                        <div className={clsx("num rounded-md py-1.5 text-center text-[13px] font-bold ring-1 ring-inset", x.scores.total >= 12 ? "text-up ring-up/40" : x.scores.total <= -12 ? "text-down ring-down/40" : "text-gold ring-gold/40")}
                          style={{ background: heatColor(x.scores.total, 80) }}>
                          {x.scores.total > 0 ? "+" : ""}{Math.round(x.scores.total)}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="px-4 py-2 text-[10.5px] text-mute">
                Sources : OCDE, Eurostat, BCE, BRI. Survolez une valeur pour sa source et sa variation. Une donnée barrée a plus de 9 mois et n&apos;entre pas dans le score.
                {data.errors.length > 0 && <span className="text-gold"> Source indisponible : {data.errors.join(" · ")}.</span>}
              </p>
            </div>
          )}
        </Panel>

        <Panel halo={!c ? undefined : c.scores.total >= 12 ? "up" : c.scores.total <= -12 ? "down" : "gold"}
          title={c ? `${FLAGS[c.ccy]} ${c.name}` : "Pays"} subtitle={c ? `${c.ccy} · ${c.bank}` : undefined}>
          {!c ? <Skeleton className="h-72" /> : (
            <div className="fade-in space-y-3">
              <Gauge value={c.scores.total} label={c.label} size={190} />
              <div className="space-y-2">
                {([["Inflation", c.inflation, "%"], ["Chômage", c.unemployment, "%"], ["PIB t/t", c.growth, "%"], ["Taux court", c.rate, "%"]] as const).map(([n, i]) => (
                  <div key={n} className="flex items-center justify-between gap-2 rounded-lg border border-line bg-panel-2 px-3 py-1.5">
                    <div>
                      <p className="text-[10.5px] uppercase tracking-wider text-mute">{n}</p>
                      <p className="num text-sm font-bold">{i ? `${i.value.toFixed(2)}%` : "—"}</p>
                    </div>
                    {i && <Sparkline data={i.history.map((p) => p.value)} width={110} height={30} color={n === "Chômage" ? (i.history.at(-1)!.value > i.history[0].value ? "var(--color-down)" : "var(--color-up)") : undefined} />}
                  </div>
                ))}
              </div>
            </div>
          )}
        </Panel>
      </div>

      <Panel title="Biais macro des paires" subtitle="Écart de score entre la devise de base et la devise de cotation · indicatif, à croiser avec le COT et le prix" bodyClass="p-0">
        {!data ? <Skeleton className="m-4 h-40" /> : (
          <div className="grid gap-0 md:grid-cols-2">
            {[["Paires majeures", majors], ["Plus forts écarts (croisées)", crosses]].map(([title, list]) => (
              <div key={title as string} className="border-line md:odd:border-r">
                <p className="border-b border-line px-4 py-2 text-[10.5px] uppercase tracking-wider text-mute">{title as string}</p>
                <ul className="divide-y divide-line/60">
                  {(list as Pair[]).map((p) => (
                    <li key={p.pair} className="flex items-center gap-3 px-4 py-2">
                      <span className="w-16 text-[12.5px] font-semibold">{p.base}/{p.quote}</span>
                      <div className="relative h-1.5 flex-1 rounded-full bg-panel-3">
                        <span className="absolute left-1/2 top-[-3px] h-3 w-px bg-line-2" />
                        <span className={clsx("bar-grow absolute top-0 h-full rounded-full", p.diff >= 0 ? "left-1/2 bg-up" : "right-1/2 bg-down")}
                          style={{ width: `${Math.min(50, Math.abs(p.diff) / 2)}%` }} />
                      </div>
                      <span className={clsx("num w-10 text-right text-[12px] font-bold", tone(p.diff))}>{p.diff > 0 ? "+" : ""}{Math.round(p.diff)}</span>
                      <Badge tone={p.bias === "Haussier" ? "up" : p.bias === "Baissier" ? "down" : "neutral"} className="w-[72px] justify-center">{p.bias}</Badge>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
