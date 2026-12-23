"use client";
import { useEffect, useState } from "react";
import clsx from "clsx";
import { useChartEvents, type ChartEvent } from "@/lib/chartEvents";
import { BubbleKey } from "@/components/charts/EventBubble";
import { countdown, timeAgo } from "@/lib/format";

const day = (t: number) => {
  const d = new Date(t * 1000), n = new Date();
  const diff = Math.round((new Date(d).setHours(12, 0, 0, 0) - new Date(n).setHours(12, 0, 0, 0)) / 864e5);
  return diff === 0 ? "Aujourd'hui" : diff === 1 ? "Demain" : d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
};
const hour = (t: number) => new Date(t * 1000).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

/** Colonne du graphique : prochaines publications pour l'actif, puis derniers titres. Survoler une ligne la montre sur le graphique. */
export default function EventRail({ asset, onFocus, className }: { asset: string; onFocus: (id: string | null) => void; className?: string }) {
  const all = useChartEvents(asset, 60, ALL);
  const [now, setNow] = useState(0);
  useEffect(() => { setNow(Date.now() / 1000); const t = setInterval(() => setNow(Date.now() / 1000), 1000); return () => clearInterval(t); }, []);
  const next = all.filter((e) => e.kind === "eco" && e.time > now).slice(0, 12);
  const recent = all.filter((e) => e.time <= now && (e.kind !== "eco" || (now - e.time < 4 * 86400 && !!e.actual))).reverse().slice(0, 30);
  const groups = next.reduce<[string, ChartEvent[]][]>((g, e) => { const d = day(e.time); if (g.at(-1)?.[0] === d) g.at(-1)![1].push(e); else g.push([d, [e]]); return g; }, []);
  if (!now) return <div className={className} />;

  return (
    <div className={clsx("fade-b overflow-y-auto", className)} onMouseLeave={() => onFocus(null)}>
      <section className="px-5 pb-4 pt-4">
        <h2 className="text-[16px] font-semibold">À venir</h2>
        {next[0] && <p className="num mt-0.5 text-[13px] text-gold">Prochaine publication {countdown(new Date(next[0].time * 1000).toISOString())}</p>}
        {groups.map(([d, evs]) => (
          <div key={d} className="mt-3">
            <p className="text-[13px] text-mute first-letter:uppercase">{d}</p>
            {evs.map((e) => (
              <div key={e.id} onMouseEnter={() => onFocus(e.id)} className="-mx-2 flex gap-3 rounded-md px-2 py-1.5 hover:bg-panel-2">
                <span className="num w-10 shrink-0 text-dim">{hour(e.time)}</span>
                <div className="min-w-0 flex-1">
                  <p className={clsx("leading-snug", e.impact === 3 ? "font-semibold text-fg" : "text-dim")}>{e.title}</p>
                  <p className="num text-[13px] text-mute">{[e.origin, e.forecast && `prévu ${e.forecast}`, e.previous && `précédent ${e.previous}`].filter(Boolean).join(", ")}</p>
                </div>
              </div>
            ))}
          </div>
        ))}
        {!next.length && <p className="mt-2 text-[13px] text-mute">Aucune publication importante prévue pour cet actif d&apos;ici la fin de la semaine prochaine.</p>}
      </section>
      <section className="border-t border-line px-5 pb-6 pt-4">
        <h2 className="text-[16px] font-semibold">Ce qui vient de tomber</h2>
        <ul className="mt-1">
          {recent.map((e) => (
            <li key={e.id} onMouseEnter={() => onFocus(e.id)} className="-mx-2 flex gap-2.5 rounded-md px-2 py-2 hover:bg-panel-2">
              <span className="pt-0.5"><BubbleKey kind={e.kind} impact={e.impact} tag={e.kind === "eco" ? e.tag : undefined} /></span>
              <div className="min-w-0">
              {e.link ? <a href={e.link} target="_blank" rel="noreferrer" className="line-clamp-3 leading-snug text-fg hover:underline">{e.title}</a>
                : <p className="leading-snug text-fg">{e.title}{e.actual && <span className="num font-semibold"> {e.actual}</span>}</p>}
              <p className="text-[13px] text-mute">{e.origin}, {timeAgo(new Date(e.time * 1000).toISOString())}</p>
              </div>
            </li>
          ))}
          {!recent.length && <li className="mt-1 text-[13px] text-mute">Aucun titre récent pour cet actif.</li>}
        </ul>
      </section>
    </div>
  );
}
const ALL = { eco: true, news: true, trump: true };
