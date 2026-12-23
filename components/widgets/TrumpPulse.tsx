"use client";
import { useMemo, useState } from "react";
import clsx from "clsx";
import { timeAgo } from "@/lib/format";
import type { TrumpItem } from "./Trump";

const HOURS = 48;

/** Les 48 dernières heures, une barre par heure : hauteur selon le titre le plus marquant, or pour ses propres posts. */
export default function TrumpPulse({ items, onPick }: { items: TrumpItem[]; onPick: (i: TrumpItem) => void }) {
  const [hot, setHot] = useState<number | null>(null);
  const bars = useMemo(() => {
    const now = Date.now();
    const b: { top: TrumpItem | null; n: number; post: boolean }[] = Array.from({ length: HOURS }, () => ({ top: null, n: 0, post: false }));
    for (const i of items) {
      const k = HOURS - 1 - Math.floor((now - new Date(i.date).getTime()) / 36e5);
      if (k < 0 || k >= HOURS) continue;
      b[k].n++;
      b[k].post ||= i.kind === "post";
      if (!b[k].top || i.score > b[k].top!.score) b[k].top = i;
    }
    return b;
  }, [items]);
  const h = hot != null ? bars[hot] : null;
  return (
    <div onMouseLeave={() => setHot(null)}>
      <p className="truncate text-[13px] text-dim">
        {h?.top ? <><span className="text-mute">{timeAgo(h.top.date)}{h.n > 1 ? `, ${h.n} titres` : ""} : </span>{h.top.title}</> : "Ses 48 dernières heures. Choisis une barre, un post du fil ou un repère du graphique pour mesurer la réaction du marché."}
      </p>
      <div className="mt-2 flex h-14 items-end gap-0.5 border-b border-line-2">
        {bars.map((b, k) => (
          <button key={k} disabled={!b.top} onMouseEnter={() => setHot(k)} onFocus={() => setHot(k)} onClick={() => b.top && onPick(b.top)} aria-label={b.top?.title ?? "Aucun titre"} className="flex h-full min-w-0 flex-1 items-end">
            <span className={clsx("grow-y w-full rounded-t-[4px]", hot === k && b.top ? "bg-fg" : b.post ? "bg-linear-to-t from-gold/40 to-gold shadow-[0_0_12px_rgb(229_174_69/.45)]" : "bg-linear-to-t from-accent/15 to-accent/60")} style={{ height: b.top ? `${Math.max(12, b.top.score)}%` : 0 }} />
          </button>
        ))}
      </div>
      <div className="num mt-1 flex justify-between text-[12px] text-mute"><span>il y a 48 h</span><span>24 h</span><span>maintenant</span></div>
    </div>
  );
}
