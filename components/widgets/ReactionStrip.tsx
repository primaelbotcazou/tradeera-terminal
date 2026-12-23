"use client";
import { useState } from "react";
import clsx from "clsx";
import { T, alpha } from "@/lib/theme";
import { fmtNum, fmtPct, tone } from "@/lib/format";

export interface ReactionPoint { id: string; date: string; display: string; pct: number; side: "hawkish" | "dovish" | "neutral"; when?: string }
export interface ReactionRow { kind: string; label: string; next?: string; amplitude: number | null; hawk: number | null; dove: number | null; hawkN?: number; doveN?: number; points: ReactionPoint[] }

type Sides = Record<ReactionPoint["side"], { color: string; label: string }>;
const SIDE: Sides = { hawkish: { color: T.accent, label: "Chiffre pro-dollar" }, dovish: { color: "#c58bd6", label: "Chiffre anti-dollar" }, neutral: { color: T.mute, label: "Inchangé" } };

/** Chaque publication est un point, placé selon ce que le prix a fait ce jour-là. La bande grise est une journée ordinaire. */
export default function ReactionStrip({ rows, ordinary, selected, onSelect, sides = SIDE, cols = ["Pro-dollar", "Anti-dollar"] }: {
  rows: ReactionRow[]; ordinary: number | null; selected?: string | null; onSelect: (id: string) => void;
  /** Sens des couleurs et des deux moyennes de droite */
  sides?: Sides; cols?: [string, string];
}) {
  const [hot, setHot] = useState<string | null>(null);
  const max = Math.max(ordinary ?? 0, ...rows.flatMap((r) => r.points.map((p) => Math.abs(p.pct)))) * 1.06 || 1;
  const at = (v: number) => `${50 + (v / max) * 50}%`;
  const step = [2, 1, 0.5, 0.2, 0.1, 0.05, 0.02].find((x) => max / x >= 1.6) ?? 0.01;
  const ticks = Array.from({ length: Math.floor(max / step) * 2 + 1 }, (_, i) => (i - Math.floor(max / step)) * step);
  const both = [rows.some((r) => r.hawk != null), rows.some((r) => r.dove != null)];
  const grid = clsx("grid grid-cols-[1fr_auto] gap-x-5 items-center px-5", both[0] && both[1] ? "sm:grid-cols-[14.5rem_1fr_7rem_7rem]" : both[0] || both[1] ? "sm:grid-cols-[14.5rem_1fr_7rem]" : "sm:grid-cols-[14.5rem_1fr]");
  // Une moyenne qui tient dans la bande ordinaire n'est pas un signal : elle reste grise
  const avg = (v: number | null, n?: number) => (
    <span className={clsx("hidden text-right font-semibold leading-tight sm:block", v == null || Math.abs(v) < (ordinary ?? 0) ? "text-dim" : tone(v))}>{fmtPct(v)}{!!n && <span className="block text-[12px] font-normal text-mute">{n} fois</span>}</span>
  );
  const point = rows.flatMap((r) => r.points.map((p) => ({ p, r }))).find((x) => x.p.id === (hot ?? selected));

  return (
    <div className="num">
      <div className="flex min-h-9 flex-wrap items-center gap-x-5 gap-y-1 px-5 pb-1 text-[13px] text-mute">
        {point ? (
          <p className="text-fg">{point.r.label}, {point.p.when ?? new Date(point.p.date).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })} : {point.p.display}, <span className={clsx("font-semibold", tone(point.p.pct))}>{fmtPct(point.p.pct)}</span> <span className="text-mute">({sides[point.p.side].label.toLowerCase()})</span></p>
        ) : (["hawkish", "dovish", "neutral"] as const).map((s) => (
          <span key={s} className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: sides[s].color }} />{sides[s].label}</span>
        ))}
      </div>
      <div className={clsx(grid, "pb-1 text-[12.5px] text-mute")}>
        <span className="max-sm:hidden" /><span className="max-sm:hidden" />{both[0] && <span className="hidden text-right sm:block">{cols[0]}</span>}{both[1] && <span className="hidden text-right sm:block">{cols[1]}</span>}
      </div>
      {rows.map((r) => (
        <div key={r.kind} className={clsx(grid, "border-t border-line py-1.5")}>
          <div className="min-w-0">
            <p className="truncate leading-snug">{r.label}</p>
            <p className="truncate text-[12.5px] text-mute">{r.amplitude != null ? `${fmtNum(r.amplitude, 2)} % en moyenne` : ""}{r.next ? `, ${r.next}` : ""}</p>
            {/* Au téléphone, les deux moyennes passent sous le nom */}
            <p className="text-[12.5px] text-dim sm:hidden">{([[cols[0], r.hawk], [cols[1], r.dove]] as const).filter(([, v]) => v != null).map(([n, v], i) => <span key={n}>{i > 0 && ", "}{n.toLowerCase()} <span className={clsx("font-semibold", Math.abs(v!) < (ordinary ?? 0) ? "text-dim" : tone(v))}>{fmtPct(v)}</span></span>)}</p>
          </div>
          <div className="relative h-9 max-sm:order-last max-sm:col-span-2" onMouseLeave={() => setHot(null)}>
            {ordinary != null && <span className="absolute inset-y-0 rounded-md bg-white/5" style={{ left: at(-ordinary), right: `calc(100% - ${at(ordinary)})` }} />}
            <span className="absolute inset-y-0 left-1/2 w-px bg-line-2" />
            {r.points.map((p) => {
              const on = p.id === hot || p.id === selected;
              return (
                <button key={p.id} aria-label={`${r.label}, ${p.date}, ${fmtPct(p.pct)}`} onMouseEnter={() => setHot(p.id)} onFocus={() => setHot(p.id)} onClick={() => onSelect(p.id)}
                  className={clsx("absolute top-1/2 grid h-5 w-3 -translate-x-1/2 -translate-y-1/2 place-items-center", on && "z-10")} style={{ left: at(p.pct) }}>
                  <span className={clsx("rounded-full", on ? "h-3 w-3" : "h-2 w-2")} style={{ background: on ? T.fg : alpha(sides[p.side].color, 0.8) }} />
                </button>
              );
            })}
          </div>
          {both[0] && avg(r.hawk, r.hawkN)}
          {both[1] && avg(r.dove, r.doveN)}
        </div>
      ))}
      <div className={clsx(grid, "border-t border-line pt-1 text-[12px] text-mute")}>
        <span className="max-sm:hidden" />
        <div className="relative h-5 max-sm:col-span-2">{ticks.map((t) => <span key={t} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: at(t) }}>{t > 0 ? "+" : ""}{fmtNum(t, step < 0.1 ? 2 : step < 1 ? 1 : 0)} %</span>)}</div>
      </div>
    </div>
  );
}
