"use client";
import clsx from "clsx";
import { Badge } from "@/components/ui";
import { BY_ID } from "@/lib/instruments";
import { timeAgo } from "@/lib/format";
import { marketRead } from "@/lib/trumpInsights";

export interface TrumpItem {
  id: string; kind: "post" | "news"; title: string; text: string; link: string; date: string; source: string;
  themes: { id: string; label: string }[]; assets: { id: string; dir: 1 | -1 }[]; score: number; level: "Élevé" | "Modéré" | "Faible";
}

const levelTone = { "Élevé": "down", "Modéré": "gold", "Faible": "neutral" } as const;

export function ScoreRing({ score }: { score: number }) {
  const c = score >= 50 ? "var(--color-down)" : score >= 25 ? "var(--color-gold)" : "var(--color-mute)";
  const r = 15, L = 2 * Math.PI * r;
  return (
    <svg width="40" height="40" viewBox="0 0 40 40" className="shrink-0">
      <circle cx="20" cy="20" r={r} fill="none" stroke="var(--color-panel-3)" strokeWidth="3.5" />
      <circle cx="20" cy="20" r={r} fill="none" stroke={c} strokeWidth="3.5" strokeLinecap="round" strokeDasharray={`${(score / 100) * L} ${L}`} transform="rotate(-90 20 20)" />
      <text x="20" y="24" textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--color-fg)" className="num">{score}</text>
    </svg>
  );
}

const ARROW = (d: number) => (d > 0 ? "▲" : d < 0 ? "▼" : "•");
const DIR_CLS = (d: number) => (d > 0 ? "text-up" : d < 0 ? "text-down" : "text-mute");

export function TrumpCard({ it, active, onClick, compact, repeats, withRead }: {
  it: TrumpItem; active?: boolean; onClick?: () => void; compact?: boolean;
  /** Autres médias qui rapportent la même information */
  repeats?: TrumpItem[];
  /** Ligne « lecture marché » sur l'or, le Nasdaq et l'EUR/USD */
  withRead?: boolean;
}) {
  const read = withRead ? marketRead(it) : null;
  return (
    <article onClick={onClick} className={clsx("group relative cursor-pointer border-b border-line/60 px-4 py-3 transition-colors hover:bg-panel-2", active && "bg-electric/[0.12]")}>
      {active && <span className="absolute inset-y-2 left-0 w-0.5 rounded-r bg-accent shadow-[0_0_10px_var(--color-accent)]" />}
      <div className="flex gap-3">
        <ScoreRing score={it.score} />
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-center gap-2 text-[10.5px]">
            {it.kind === "post" ? <Badge tone="gold">POST</Badge> : <Badge tone="blue">ACTU</Badge>}
            <span className="truncate font-semibold text-dim">{it.source}</span>
            <span className="text-mute">· {timeAgo(it.date)}</span>
            <Badge tone={levelTone[it.level]} className="ml-auto">{it.level}</Badge>
          </div>
          <p className={clsx("text-[12.5px] leading-snug text-fg", compact && "line-clamp-2")}>
            {/^(view image|view video)$/i.test(it.title.trim()) ? <span className="italic text-dim">Image ou vidéo publiée, sans texte</span> : it.title}
          </p>
          {!compact && it.text && it.kind === "post" && it.text !== it.title && <p className="mt-1 line-clamp-3 text-[11.5px] text-dim">{it.text}</p>}
          {read && (
            <div className={clsx("mt-2 rounded-md border px-2.5 py-1.5 text-[11px] leading-snug", read.catalyst ? "border-gold/30 bg-gold/[0.06]" : "border-line bg-panel-2/60")}>
              <div className="mb-0.5 flex items-center gap-2">
                <span className={clsx("text-[9.5px] font-bold uppercase tracking-wider", read.catalyst ? "text-gold" : "text-mute")}>{read.catalyst ? "Catalyseur" : "Lecture marché"}</span>
                <span className="num ml-auto flex gap-2 text-[10px] font-semibold">
                  <span className={DIR_CLS(read.gold)}>Or {ARROW(read.gold)}</span>
                  <span className={DIR_CLS(read.nasdaq)}>Nasdaq {ARROW(read.nasdaq)}</span>
                  <span className={DIR_CLS(read.eurusd)}>EUR/USD {ARROW(read.eurusd)}</span>
                </span>
              </div>
              <p className="text-dim">{read.sentence}</p>
            </div>
          )}
          {repeats && repeats.length > 0 && (
            <p className="mt-1.5 text-[10.5px] text-mute" title={repeats.map((r) => `${r.source} : ${r.title}`).join("\n")}>
              ↻ Même information reprise par {repeats.length} autre{repeats.length > 1 ? "s" : ""} média{repeats.length > 1 ? "s" : ""} ({[...new Set(repeats.map((r) => r.source))].slice(0, 3).join(", ")}{repeats.length > 3 ? "…" : ""})
            </p>
          )}
          {(it.themes.length > 0 || it.assets.length > 0) && (
            <div className="mt-2 flex flex-wrap items-center gap-1">
              {it.themes.map((t) => <span key={t.id} className="rounded bg-panel-3 px-1.5 py-0.5 text-[10px] text-dim">{t.label}</span>)}
              {!compact && it.assets.slice(0, 5).map((a) => (
                <span key={a.id} className={clsx("num rounded px-1.5 py-0.5 text-[10px] font-semibold", a.dir > 0 ? "bg-up/10 text-up" : "bg-down/10 text-down")}>
                  {a.dir > 0 ? "▲" : "▼"} {BY_ID[a.id]?.name || a.id}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

