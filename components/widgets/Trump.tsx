"use client";
import clsx from "clsx";
import { Ring } from "@/components/ui";
import { fmtPct, timeAgo, tone } from "@/lib/format";
import { marketRead } from "@/lib/trumpInsights";

export interface TrumpItem {
  id: string; kind: "post" | "news"; title: string; text: string; link: string; date: string; source: string;
  themes: { id: string; label: string }[]; assets: { id: string; dir: 1 | -1 }[]; score: number; level: "Élevé" | "Modéré" | "Faible";
}

/** Réaction mesurée sur les bougies : variation, délai, et sens attendu de l'actif (0 = pas d'avis) */
export interface Measure { name: string; pct: number; after: string; expected: number; ordinary: number }

/** Le mouvement sort-il de l'ordinaire, et va-t-il dans le sens attendu ? */
function verdict(m: Measure) {
  const size = Math.abs(m.pct) / (m.ordinary || 1);
  if (size < 1) return "mouvement ordinaire";
  if (!m.expected) return size >= 2 ? "mouvement marqué" : "un peu plus que d'habitude";
  return Math.sign(m.pct) === Math.sign(m.expected) ? "comme attendu" : "à l'inverse de l'attendu";
}

export function Reaction({ m }: { m: Measure }) {
  return (
    <span className="num mt-1.5 inline-flex flex-wrap items-center gap-x-2 rounded-md bg-white/5 px-2 py-1 text-[13px]">
      <span className="text-dim">{m.name}, {m.after} après</span>
      <span className={clsx("font-semibold", tone(m.pct))}>{fmtPct(m.pct)}</span>
      <span className="text-mute">{verdict(m)}</span>
    </span>
  );
}

const DIR = (d: number) => (d > 0 ? { t: "monte", c: "text-up" } : { t: "baisse", c: "text-down" });

export function TrumpCard({ it, active, onClick, compact, repeats, withRead, measure, className }: {
  it: TrumpItem; className?: string; active?: boolean; onClick?: () => void; /** Bloc étroit : nombre de lignes gardées pour le titre */
  compact?: 2 | 3;
  /** Autres médias qui rapportent la même information */
  repeats?: TrumpItem[];
  /** Effet typique sur l'or, le Nasdaq et l'EUR/USD */
  withRead?: boolean;
  /** Ce que l'actif suivi a vraiment fait après le titre */
  measure?: Measure | null;
}) {
  const read = withRead ? marketRead(it) : null;
  const moves = read ? ([["Or", read.gold], ["Nasdaq", read.nasdaq], ["EUR/USD", read.eurusd]] as const).filter(([, d]) => d) : [];
  return (
    <article onClick={onClick} className={clsx("flex gap-3.5 border-t border-line px-4 py-3 first:border-0", onClick && "cursor-pointer transition-colors", active ? "bg-electric/40" : onClick && "hover:bg-white/4", className)}>
      {/* Sous 25, le titre ne concerne pas les marchés : un simple chiffre */}
      {it.score >= 25 ? <Ring value={it.score} /> : <span className="num w-[42px] shrink-0 pt-0.5 text-center text-[14px] text-mute" title="Impact estimé sur 100">{it.score}</span>}
      <div className="min-w-0 flex-1">
        <p className={clsx("leading-snug", it.kind === "post" && it.score >= 25 ? "text-[15px] font-semibold text-fg" : it.score >= 25 ? "text-[14px] text-fg" : "text-[14px] text-dim", compact === 3 ? "line-clamp-3" : (compact || (it.score < 25 && !active)) && "line-clamp-2")}>
          {it.title}
        </p>
        <p className="mt-0.5 text-[13px] text-mute" title={repeats?.map((r) => `${r.source} : ${r.title}`).join("\n")}>
          {it.source}, {timeAgo(it.date)}{repeats?.length ? `, repris par ${repeats.length} autre${repeats.length > 1 ? "s médias" : " média"}` : ""}
        </p>
        {read && moves.length > 0 && (
          <p className="mt-1 text-[13px] text-dim">
            En général : {moves.map(([n, d], i) => <span key={n}>{i > 0 && ", "}{n} <span className={clsx("font-semibold", DIR(d).c)}>{DIR(d).t}</span></span>)}
          </p>
        )}
        {measure && <Reaction m={measure} />}
        {active && read && <p className="mt-1 text-[13px] leading-snug text-dim">{read.sentence}</p>}
        {active && it.link && <a href={it.link} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="mt-1 inline-block text-[13px] text-accent underline underline-offset-2">Ouvrir la source</a>}
      </div>
    </article>
  );
}
