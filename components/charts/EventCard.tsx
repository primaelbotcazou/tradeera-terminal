"use client";
import type { CSSProperties } from "react";
import clsx from "clsx";
import { priceReaction, type ChartEvent } from "@/lib/chartEvents";
import { BubbleKey } from "./EventBubble";
import { countdown, fmtPct, tone } from "@/lib/format";

const IMPACT = { 3: "impact fort", 2: "impact moyen", 1: "impact faible" } as const;

const when = (e: ChartEvent, daily: boolean) => new Date(e.time * 1000).toLocaleString("fr-FR", {
  weekday: "short", day: "numeric", month: "short", ...(daily && e.estimated ? { year: "numeric" } : daily ? { year: "numeric", hour: "2-digit", minute: "2-digit" } : { hour: "2-digit", minute: "2-digit" }),
});

/** Détail affiché au survol du graphique : l'événement, ses chiffres, et ce que le prix a fait ensuite. */
export default function EventCard({ items, candles, barSeconds, assetName, interactive, style }: {
  items: ChartEvent[]; candles: { time: number; open: number; close: number }[]; barSeconds: number; assetName?: string;
  /** Épinglé par un clic : les liens deviennent cliquables */
  interactive?: boolean; style?: CSSProperties;
}) {
  const [e, ...rest] = items;
  const daily = barSeconds >= 86400;
  const ahead = e.time * 1000 > Date.now();
  const moves = ahead ? [] : priceReaction(candles, e.time, barSeconds);
  const figures = ([["Publié", e.actual], ["Prévu", e.forecast], ["Précédent", e.previous]] as const).filter(([, v]) => v);

  return (
    <div style={style} className={clsx("float card-in absolute z-20 text-left", !interactive && "pointer-events-none")}>
      <div className="px-4 pb-3 pt-3">
        <p className="flex items-center gap-2 text-[13px] text-dim">
          <BubbleKey kind={e.kind} impact={e.impact} tag={e.kind === "eco" ? e.tag : undefined} />
          <span className="mr-auto">{when(e, daily)}{e.estimated && <span className="text-mute"> (date estimée)</span>}</span>
          {ahead && <span className="num font-semibold text-gold">{countdown(new Date(e.time * 1000).toISOString())}</span>}
        </p>
        <p className="mt-1.5 line-clamp-4 text-[15px] font-semibold leading-snug text-fg">{e.title}</p>
        <p className="mt-0.5 text-[13px] text-mute">{e.origin}, {IMPACT[e.impact]}</p>

        {figures.length > 0 && (
          <dl className="num mt-3 flex gap-6">
            {figures.map(([l, v]) => (
              <div key={l}><dt className="text-[12px] text-mute">{l}</dt><dd className={clsx("text-[18px] font-semibold leading-tight", l === "Publié" ? "text-fg" : "text-dim")}>{v}</dd></div>
            ))}
          </dl>
        )}
        {e.reading && <p className={clsx("mt-2 text-[13px] font-medium", e.reading.tone === "up" ? "text-up" : e.reading.tone === "down" ? "text-down" : "text-dim")}>{e.reading.text}</p>}
        {interactive && e.link && <a href={e.link} target="_blank" rel="noreferrer" className="mt-2 inline-block text-[13px] text-accent underline underline-offset-2">Lire l&apos;article</a>}
      </div>

      {moves.length > 0 && (
        <div className="num border-t border-white/10 px-4 py-2.5">
          <p className="text-[12px] text-mute">{assetName ?? "Prix"}, ensuite</p>
          <p className="mt-0.5 flex flex-wrap gap-x-5 text-[13px] text-dim">
            {moves.map((m) => <span key={m.label} className="whitespace-nowrap">{m.label} <b className={clsx("font-semibold", tone(m.pct))}>{fmtPct(m.pct)}</b></span>)}
          </p>
        </div>
      )}

      {rest.length > 0 && (
        <ul className="border-t border-white/10 px-4 py-2 text-[13px]">
          {rest.slice(0, 4).map((r) => (
            <li key={r.id} className="flex gap-2 py-0.5">
              <span className="flex w-8 shrink-0 items-center"><BubbleKey kind={r.kind} impact={r.impact} tag={r.kind === "eco" ? r.tag : undefined} /></span>
              <span className="min-w-0 flex-1 truncate text-fg">{r.title}</span>
              {(r.actual || r.forecast) && <span className="num shrink-0 text-dim">{r.actual || r.forecast}</span>}
            </li>
          ))}
          {rest.length > 4 && <li className="py-0.5 text-mute">et {rest.length - 4} autres au même moment</li>}
        </ul>
      )}
    </div>
  );
}
