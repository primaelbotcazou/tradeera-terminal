"use client";
import { useMemo, useState } from "react";
import clsx from "clsx";
import { Panel, Skeleton } from "@/components/ui";
import { T, alpha } from "@/lib/theme";

interface MapRow { market: { id: string; name: string; group: string }; cotIndex: number; trail?: number[]; dates?: string[] }

/** 50 = fond de page ; plus la position est tendue, plus la couleur est franche */
const color = (v: number) => {
  const d = Math.abs(v - 50) / 50;
  return alpha(v >= 50 ? T.up : T.down, 0.05 + d ** 1.6 * 0.9);
};
const week = (d: string) => new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

/** Un an de COT Index, une ligne par marché et une case par semaine : on voit d'un coup d'œil
 *  depuis quand une position est tendue et où elle vient de basculer. */
export default function CotMap({ rows, sel, onSelect }: { rows?: MapRow[]; sel: string; onSelect: (id: string) => void }) {
  const [hot, setHot] = useState<{ id: string; k: number } | null>(null);
  const list = useMemo(() => (rows ?? []).filter((r) => r.trail?.length), [rows]);
  const dates = useMemo(() => list.reduce<string[]>((a, r) => (r.dates && r.dates.length > a.length ? r.dates : a), []), [list]);
  if (rows && !list.length) return null;
  const h = hot && list.find((r) => r.market.id === hot.id);
  // Un repère de mois par changement de mois, quand il a la place de s'écrire
  const months = dates.map((d, i) => (i > 0 && d.slice(0, 7) !== dates[i - 1].slice(0, 7) ? new Date(d).toLocaleDateString("fr-FR", { month: "short" }) : ""));

  return (
    <Panel title="Un an de positionnement"
      subtitle={h && h.dates ? `${h.market.name}, rapport du ${week(h.dates[hot!.k])} : index ${h.trail![hot!.k]}` : "COT Index des spéculateurs, semaine par semaine. Survole une case pour lire la valeur."}
      right={<div className="num flex items-center gap-2 text-[13px] text-mute"><span>Vendeurs</span><span className="flex h-2.5 w-32">{Array.from({ length: 16 }, (_, i) => <span key={i} className="flex-1" style={{ background: color((i / 15) * 100) }} />)}</span><span>Acheteurs</span></div>}>
      {!rows ? <Skeleton className="h-96" /> : (
        <div onMouseLeave={() => setHot(null)}>
          {list.map((r, i) => (
            <button key={r.market.id} onClick={() => onSelect(r.market.id)}
              className={clsx("num grid w-full grid-cols-[7.5rem_1fr_1.8rem] items-center gap-3 text-left text-[13px] sm:grid-cols-[9.5rem_1fr_2rem]", i > 0 && list[i - 1].market.group !== r.market.group && "mt-2.5")}>
              <span className={clsx("truncate", sel === r.market.id ? "font-semibold text-accent" : "text-dim")}>{r.market.name}</span>
              <span className="reveal flex h-[19px] gap-[2px] py-px" style={{ animationDelay: `${i * 25}ms` }}>
                {r.trail!.map((v, k) => (
                  <span key={k} onMouseEnter={() => setHot({ id: r.market.id, k })} className={clsx("min-w-0 flex-1 rounded-[3px]", k < r.trail!.length - 26 && "max-sm:hidden", hot?.id === r.market.id && hot.k === k && "outline outline-1 outline-fg")} style={{ background: color(v) }} />
                ))}
              </span>
              <span className={clsx("text-right font-semibold", r.cotIndex >= 90 ? "text-up" : r.cotIndex <= 10 ? "text-down" : "text-dim")}>{Math.round(r.cotIndex)}</span>
            </button>
          ))}
          <div className="mt-1 hidden grid-cols-[9.5rem_1fr_2rem] gap-3 text-[12px] text-mute sm:grid">
            <span /><span className="flex gap-[2px]">{months.map((m, k) => <span key={k} className="w-0 flex-1 overflow-visible whitespace-nowrap">{m}</span>)}</span><span />
          </div>
        </div>
      )}
    </Panel>
  );
}
