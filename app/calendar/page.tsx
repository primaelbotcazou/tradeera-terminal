"use client";
import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { useApi } from "@/lib/useApi";
import { Panel, Segmented, Skeleton, ErrorState, Fact, Bar, Ccy } from "@/components/ui";
import { useMounted } from "@/lib/useMounted";
import { countdown } from "@/lib/format";

interface CalEvent { id: string; title: string; currency: string; date: string; impact: "High" | "Medium" | "Low" | "Holiday"; forecast: string; previous: string; actual?: string }

const CCYS = ["USD", "EUR", "GBP", "JPY", "CHF", "CAD", "AUD", "NZD", "CNY"];
const IMPACT = { High: { label: "Fort", level: 3 }, Medium: { label: "Moyen", level: 2 }, Low: { label: "Faible", level: 1 }, Holiday: { label: "Férié", level: 0 } } as const;

/** Trois traits, remplis selon l'impact */
function Impact({ i }: { i: CalEvent["impact"] }) {
  const n = IMPACT[i].level;
  if (!n) return <span className="text-[13px] text-mute">Férié</span>;
  return <span title={`Impact ${IMPACT[i].label.toLowerCase()}`} className="inline-flex items-end gap-0.5">{[6, 9, 12].map((h, k) => <span key={h} className={clsx("w-1", k < n ? (n === 3 ? "bg-down" : n === 2 ? "bg-gold" : "bg-mute") : "bg-panel-3")} style={{ height: h }} />)}</span>;
}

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

  const load = CCYS.map((c) => [c, (data || []).filter((e) => e.currency === c && e.impact === "High").length] as const).filter(([, n]) => n).sort((a, b) => b[1] - a[1]);

  return (
    <div className="desk xl:grid-cols-[minmax(0,1fr)_320px]">
      <section className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b border-line px-5 py-2">
          <div className="no-bar flex max-w-full gap-4 overflow-x-auto">
            {CCYS.map((c) => <button key={c} onClick={() => toggle(c)} aria-pressed={ccys.has(c)} className={clsx("py-1 font-medium", ccys.has(c) ? "text-accent" : "text-mute hover:text-dim")}>{c}</button>)}
          </div>
          <div className="sm:ml-auto"><Segmented value={impact} onChange={setImpact} size="xs" options={[{ value: "all", label: "Tout" }, { value: "medium", label: "Moyen et fort" }, { value: "high", label: "Fort" }]} /></div>
        </div>
        {error ? <div className="p-5"><ErrorState error={error} /></div> : isLoading && !data ? <div className="space-y-2 p-5">{Array.from({ length: 12 }).map((_, i) => <Skeleton key={i} className="h-9" />)}</div> : (
          <div className="overflow-x-auto">
            <table className="data">
              {days.map(([day, evs], di) => (
                <tbody key={day}>
                  <tr className="border-b border-line-2">
                    <th colSpan={4} className={clsx("!text-[16px] !font-semibold !text-fg text-left first-letter:uppercase", di && "!pt-7")}>{day}</th>
                    <th className="hidden text-right align-bottom sm:table-cell">Publié</th><th className="text-right align-bottom">Prévu</th><th className="text-right align-bottom">Précédent</th><th className="hidden sm:table-cell" />
                  </tr>
                  {evs.map((e) => {
                    const past = new Date(e.date).getTime() < Date.now();
                    return (
                      <tr key={e.id} className={clsx(past && "text-mute", e.id === nextId && "bg-electric/40")}>
                        <td className="w-14 sm:w-20">{new Date(e.date).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</td>
                        <td className="w-10 sm:w-14">{e.currency}</td>
                        <td className="w-8 sm:w-14"><Impact i={e.impact} /></td>
                        <td className={clsx(!past && e.impact === "High" && "font-semibold")}>{e.title}</td>
                        <td className="hidden w-24 text-right font-semibold sm:table-cell">{e.actual || ""}</td>
                        <td className="w-14 text-right sm:w-24">{e.forecast}</td>
                        <td className="w-14 text-right text-mute sm:w-24">{e.previous}</td>
                        <td className="hidden w-36 whitespace-nowrap text-right text-[13px] text-gold sm:table-cell">{past ? "" : countdown(e.date)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              ))}
            </table>
            {!days.length && <p className="p-5 text-dim">Aucun événement pour ces filtres.</p>}
          </div>
        )}
      </section>
      <aside className="px-5 py-5">
        <div className="xl:sticky xl:top-20">
          {next ? (
            <>
              <p className="text-[13px] text-mute">Prochaine publication</p>
              <p className="num mt-1 text-[32px] font-semibold leading-none text-gold">{countdown(next.date).replace("dans ", "")}</p>
              <p className="mt-3 text-[16px] font-semibold leading-snug">{next.title}</p>
              <p className="text-[13px] text-mute">{next.currency}, {new Date(next.date).toLocaleString("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}</p>
              <div className="mt-3 flex gap-8"><Fact label="Prévu">{next.forecast || "n.d."}</Fact><Fact label="Précédent" className="text-dim">{next.previous || "n.d."}</Fact></div>
            </>
          ) : null}
          {load.length > 0 && (
            <div className="mt-8">
              <p className="font-semibold">Publications à fort impact</p>
              <div className="mt-2 space-y-1.5">
                {load.map(([c, n]) => <div key={c} className="num flex items-center gap-3"><Ccy code={c} /><Bar value={n} max={load[0][1]} tone="neutral" /><span className="w-5 text-right">{n}</span></div>)}
              </div>
            </div>
          )}
          <p className="mt-6 text-[13px] text-mute">{mounted ? `Heures de ${Intl.DateTimeFormat().resolvedOptions().timeZone.split("/").pop()?.replace("_", " ")}. ` : ""}Semaine en cours et suivante.</p>
        </div>
      </aside>
    </div>
  );
}
