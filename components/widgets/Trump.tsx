"use client";
import clsx from "clsx";
import { Badge } from "@/components/ui";
import { BY_ID } from "@/lib/instruments";
import { timeAgo } from "@/lib/format";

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

export function TrumpCard({ it, active, onClick, compact }: { it: TrumpItem; active?: boolean; onClick?: () => void; compact?: boolean }) {
  return (
    <article onClick={onClick} className={clsx("group cursor-pointer border-b border-line/60 px-4 py-3 transition-colors hover:bg-panel-2", active && "bg-accent/[0.07]")}>
      <div className="flex gap-3">
        <ScoreRing score={it.score} />
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-center gap-2 text-[10.5px]">
            {it.kind === "post" ? <Badge tone="gold">POST</Badge> : <Badge tone="blue">ACTU</Badge>}
            <span className="truncate font-semibold text-dim">{it.source}</span>
            <span className="text-mute">· {timeAgo(it.date)}</span>
            <Badge tone={levelTone[it.level]} className="ml-auto">{it.level}</Badge>
          </div>
          <p className={clsx("text-[12.5px] leading-snug text-fg", compact && "line-clamp-2")}>{it.title}</p>
          {!compact && it.text && it.kind === "post" && it.text !== it.title && <p className="mt-1 line-clamp-3 text-[11.5px] text-dim">{it.text}</p>}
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

