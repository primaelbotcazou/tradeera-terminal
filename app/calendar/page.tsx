"use client";
import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { useApi } from "@/lib/useApi";
import { Panel, Segmented, Skeleton, ErrorState, Badge } from "@/components/ui";
import { useMounted } from "@/lib/useMounted";
import { countdown, FLAGS } from "@/lib/format";

interface CalEvent { id: string; title: string; currency: string; date: string; impact: "High" | "Medium" | "Low" | "Holiday"; forecast: string; previous: string; actual?: string }

const CCYS = ["USD", "EUR", "GBP", "JPY", "CHF", "CAD", "AUD", "NZD", "CNY"];
const IMPACT = { High: { label: "Fort", cls: "bg-down", tone: "down" }, Medium: { label: "Moyen", cls: "bg-gold", tone: "gold" }, Low: { label: "Faible", cls: "bg-mute", tone: "neutral" }, Holiday: { label: "Férié", cls: "bg-blue", tone: "blue" } } as const;

export default function CalendarPage() {
  const { data, error, isLoading } = useApi<CalEvent[]>("/api/calendar", 300);
  const [ccys, setCcys] = useState<Set<string>>(new Set(CCYS));
  const [impact, setImpact] = useState<"all" | "medium" | "high">("medium");
  const mounted = useMounted();
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);

  const events = useMemo(() => (data || []).filter((e) =>
    ccys.has(e.currency) && (impact === "all" || (impact === "medium" ? e.impact === "High" || e.impact === "Medium" : e.impact === "High"))), [data, ccys, impact]);

  const days = useMemo(() => {
    const m = new Map<string, CalEvent[]>();
    for (const e of events) {
      const k = new Date(e.date).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
      (m.get(k) || m.set(k, []).get(k)!).push(e);
    }
    return [...m];
  }, [events]);

  const nextId = events.find((e) => new Date(e.date).getTime() > Date.now())?.id;
  const next = events.find((e) => e.id === nextId);
  const toggle = (c: string) => setCcys((s) => { const n = new Set(s); if (n.has(c)) n.delete(c); else n.add(c); return n; });

  return (
    <div className="grid gap-4 fade-in xl:grid-cols-[1fr_320px]">
      <Panel title="Calendrier économique" subtitle={`Heure locale${mounted ? ` (${Intl.DateTimeFormat().resolvedOptions().timeZone})` : ""} · semaine en cours et suivante`} bodyClass="p-0"
        right={<Segmented value={impact} onChange={setImpact} size="xs" options={[{ value: "all", label: "Tous" }, { value: "medium", label: "Moyen +" }, { value: "high", label: "Fort" }]} />}>
        <div className="flex flex-wrap gap-1 border-b border-line px-4 py-2">
          {CCYS.map((c) => (
            <button key={c} onClick={() => toggle(c)} className={clsx("rounded-md px-2 py-1 text-[11px] font-semibold ring-1 ring-inset", ccys.has(c) ? "bg-panel-3 text-fg ring-line-2" : "text-mute ring-transparent")}>
              {FLAGS[c]} {c}
            </button>
          ))}
        </div>
        {error ? <div className="p-4"><ErrorState error={error} /></div> : isLoading && !data ? <div className="space-y-2 p-4">{Array.from({ length: 12 }).map((_, i) => <Skeleton key={i} className="h-9" />)}</div> : (
          <div className="max-h-[calc(100vh-230px)] overflow-y-auto">
            {days.map(([day, evs]) => (
              <div key={day}>
                <div className="sticky top-0 z-10 border-b border-line bg-panel-2/95 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-accent backdrop-blur">{day}</div>
                <table className="w-full text-[12px]">
                  <tbody>
                    {evs.map((e) => {
                      const past = new Date(e.date).getTime() < Date.now();
                      return (
                        <tr key={e.id} className={clsx("border-b border-line/50", past && "opacity-50", e.id === nextId && "bg-accent/[0.08]")}>
                          <td className="num w-16 px-4 py-2 text-dim">{new Date(e.date).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</td>
                          <td className="w-16 px-1"><span className="font-semibold">{FLAGS[e.currency] || ""} {e.currency}</span></td>
                          <td className="w-10 px-1"><span className={clsx("block h-4 w-1.5 rounded-sm", IMPACT[e.impact].cls)} title={IMPACT[e.impact].label} /></td>
                          <td className="px-2 font-medium">{e.title}{e.id === nextId && <Badge tone="gold" className="ml-2">Prochain</Badge>}</td>
                          <td className="num w-20 px-2 text-right">{e.actual || ""}</td>
                          <td className="num w-20 px-2 text-right text-dim">{e.forecast || "—"}</td>
                          <td className="num w-20 px-2 text-right text-mute">{e.previous || "—"}</td>
                          <td className="num w-32 px-4 text-right text-[11px] text-gold">{past ? "" : countdown(e.date)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ))}
            {!days.length && <p className="p-6 text-center text-xs text-mute">Aucun événement pour ces filtres.</p>}
          </div>
        )}
        <div className="flex justify-end gap-6 border-t border-line px-4 py-2 text-[10px] uppercase tracking-wider text-mute"><span>Publié</span><span>Prévision</span><span>Précédent</span></div>
      </Panel>
      <div className="space-y-4">
        <Panel title="Prochain événement">
          {next ? (
            <div className="space-y-2">
              <div className="flex items-center gap-2"><span className="text-2xl">{FLAGS[next.currency]}</span><Badge tone={IMPACT[next.impact].tone}>Impact {IMPACT[next.impact].label.toLowerCase()}</Badge></div>
              <p className="text-base font-semibold">{next.title}</p>
              <p className="num text-3xl font-bold text-gold">{countdown(next.date).replace("dans ", "")}</p>
              <p className="text-[11px] text-mute">{new Date(next.date).toLocaleString("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}</p>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div className="rounded-lg bg-panel-2 p-2"><p className="text-[10px] text-mute">Prévision</p><p className="num font-bold">{next.forecast || "—"}</p></div>
                <div className="rounded-lg bg-panel-2 p-2"><p className="text-[10px] text-mute">Précédent</p><p className="num font-bold text-dim">{next.previous || "—"}</p></div>
              </div>
            </div>
          ) : <p className="text-xs text-mute">—</p>}
        </Panel>
        <Panel title="Charge de la semaine" subtitle="Événements à fort impact par devise">
          <div className="space-y-1.5">
            {CCYS.map((c) => { const n = (data || []).filter((e) => e.currency === c && e.impact === "High").length; const max = Math.max(1, ...CCYS.map((x) => (data || []).filter((e) => e.currency === x && e.impact === "High").length)); return (
              <div key={c} className="flex items-center gap-2 text-[11.5px]"><span className="w-14">{FLAGS[c]} {c}</span><div className="h-1.5 flex-1 rounded-full bg-panel-3"><div className="h-full rounded-full bg-down/80" style={{ width: `${(n / max) * 100}%` }} /></div><span className="num w-5 text-right text-mute">{n}</span></div>); })}
          </div>
        </Panel>
      </div>
    </div>
  );
}
