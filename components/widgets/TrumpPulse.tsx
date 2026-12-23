"use client";
import { useMemo, useState } from "react";
import clsx from "clsx";
import { timeAgo } from "@/lib/format";
import type { TrumpItem } from "./Trump";

const HOUR = 36e5;

/** Les dernières heures du fil, 24 au plus : hauteur selon le titre le plus marquant, or pour ses propres posts.
 *  La bande commence au plus ancien titre reçu, pour ne jamais laisser une moitié vide. */
export default function TrumpPulse({ items, onPick }: { items: TrumpItem[]; onPick: (i: TrumpItem) => void }) {
  const [hot, setHot] = useState<number | null>(null);
  const { bars, hours } = useMemo(() => {
    const now = Date.now();
    const oldest = Math.max(0, ...items.map((i) => now - new Date(i.date).getTime()));
    const hours = Math.min(24, Math.max(6, Math.ceil(oldest / HOUR)));
    // Une barre par demi-heure quand la période est courte
    const width = hours <= 12 ? HOUR / 2 : HOUR, n = Math.round((hours * HOUR) / width);
    const bars: { top: TrumpItem | null; n: number; post: boolean }[] = Array.from({ length: n }, () => ({ top: null, n: 0, post: false }));
    for (const i of items) {
      const k = n - 1 - Math.floor((now - new Date(i.date).getTime()) / width);
      if (k < 0 || k >= n) continue;
      const b = bars[k];
      b.n++;
      b.post ||= i.kind === "post";
      if (!b.top || i.score > b.top.score) b.top = i;
    }
    return { bars, hours };
  }, [items]);
  const h = hot != null ? bars[hot] : null;
  return (
    <div onMouseLeave={() => setHot(null)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-1">
        <h2 className="text-[16px] font-semibold">Ses dernières heures</h2>
        <p className="flex items-center gap-x-4 text-[13px] text-mute">
          <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-[3px] bg-gold" />Ses posts</span>
          <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-[3px] bg-accent/60" />La presse</span>
        </p>
      </div>
      <p className="mt-0.5 line-clamp-2 min-h-5 text-[13px] text-dim sm:line-clamp-1">
        {h?.top ? <><span className="text-mute">{timeAgo(h.top.date)}{h.n > 1 ? `, ${h.n} titres` : ""} : </span>{h.top.title}</> : "Plus la barre est haute, plus le titre compte. Touche une barre pour voir la réaction."}
      </p>
      <div className="mt-2 flex h-16 items-end gap-[3px] border-b border-line-2">
        {bars.map((b, k) => (
          <button key={k} disabled={!b.top} onMouseEnter={() => setHot(k)} onFocus={() => setHot(k)} onClick={() => b.top && onPick(b.top)} aria-label={b.top?.title ?? "Aucun titre"} className="flex h-full min-w-0 flex-1 items-end">
            <span className={clsx("grow-y w-full rounded-t-[4px]", hot === k && b.top ? "bg-fg" : b.post ? "bg-linear-to-t from-gold/40 to-gold shadow-[0_0_12px_rgb(229_174_69/.45)]" : "bg-linear-to-t from-accent/15 to-accent/60")} style={{ height: b.top ? `${Math.max(12, b.top.score)}%` : 0 }} />
          </button>
        ))}
      </div>
      <div className="num mt-1 flex justify-between text-[12px] text-mute"><span>il y a {hours} h</span>{hours >= 10 && <span>{Math.round(hours / 2)} h</span>}<span>maintenant</span></div>
    </div>
  );
}
