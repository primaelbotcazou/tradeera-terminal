"use client";
import clsx from "clsx";
import { Ring } from "@/components/ui";
import { fmtPct, timeAgo, tone } from "@/lib/format";
import { marketRead } from "@/lib/trumpInsights";

export interface TrumpItem {
  id: string; kind: "post" | "news"; title: string; text: string; link: string; date: string; source: string;
  themes: { id: string; label: string }[]; assets: { id: string; dir: 1 | -1 }[]; score: number; level: "Élevé" | "Modéré" | "Faible";
}

/** Score d'impact sur 100 : seul le chiffre porte la couleur */
export function Score({ score, className }: { score: number; className?: string }) {
  return <span title={`Impact estimé : ${score} sur 100`} className={clsx("num font-semibold", score >= 50 ? "text-down" : score >= 25 ? "text-gold" : "text-mute", className)}>{score}</span>;
}

/** Réaction mesurée sur les bougies : variation, délai, et sens attendu de l'actif (0 = pas d'avis) */
export interface Measure { name: string; pct: number; after: string; expected: number; ordinary: number }

function verdict(m: Measure) {
  if (Math.abs(m.pct) < m.ordinary) return { t: "mouvement ordinaire", c: "text-mute" };
  if (!m.expected) return { t: "mouvement marqué", c: "text-gold" };
  return Math.sign(m.pct) === Math.sign(m.expected) ? { t: "comme attendu", c: "text-up" } : { t: "à l'inverse de l'attendu", c: "text-gold" };
}

const DIR = (d: number) => (d > 0 ? { t: "monte", c: "text-up" } : { t: "baisse", c: "text-down" });

export function TrumpCard({ it, active, onClick, compact, repeats, withRead, measure }: {
  it: TrumpItem; active?: boolean; onClick?: () => void; compact?: boolean;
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
    <article onClick={onClick} className={clsx("flex gap-3.5 border-t border-line px-4 py-3 first:border-0", onClick && "cursor-pointer transition-colors", active ? "bg-electric/40" : onClick && "hover:bg-white/4")}>
      <Ring value={it.score} />
      <div className="min-w-0 flex-1">
        <p className={clsx("leading-snug", it.kind === "post" ? "text-[15px] font-semibold text-fg" : "text-[14px] text-fg", compact && "line-clamp-2")}>
          {/^(view image|view video)$/i.test(it.title.trim()) ? <span className="font-normal text-dim">Image ou vidéo publiée, sans texte</span> : it.title}
        </p>
        <p className="mt-0.5 text-[13px] text-mute" title={repeats?.map((r) => `${r.source} : ${r.title}`).join("\n")}>
          {it.source}, {timeAgo(it.date)}{repeats?.length ? `, repris par ${repeats.length} autre${repeats.length > 1 ? "s médias" : " média"}` : ""}
        </p>
        {read && moves.length > 0 && (
          <p className="mt-1 text-[13px] text-dim">
            En général : {moves.map(([n, d], i) => <span key={n}>{i > 0 && ", "}{n} <span className={clsx("font-semibold", DIR(d).c)}>{DIR(d).t}</span></span>)}
          </p>
        )}
        {measure && (
          <p className="num mt-1.5 inline-flex flex-wrap items-center gap-x-2 rounded-md bg-white/5 px-2 py-1 text-[13px]">
            <span className="text-dim">{measure.name}, {measure.after} après</span>
            <span className={clsx("font-semibold", tone(measure.pct))}>{fmtPct(measure.pct)}</span>
            <span className={verdict(measure).c}>{verdict(measure).t}</span>
          </p>
        )}
        {active && read && <p className="mt-1 text-[13px] leading-snug text-dim">{read.sentence}</p>}
        {active && it.link && <a href={it.link} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="mt-1 inline-block text-[13px] text-accent underline underline-offset-2">Ouvrir la source</a>}
      </div>
    </article>
  );
}
