"use client";
import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { useFeeds, type FeedState } from "@/lib/feeds";
import { PulseDot } from "@/components/ui";

const DOT: Record<FeedState, string> = { live: "bg-up", wait: "bg-mute", late: "bg-gold", down: "bg-down" };
const WORD: Record<FeedState, string> = { live: "à jour", wait: "connexion", late: "en retard", down: "ne répond pas" };

const age = (at: number) => {
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  return s < 60 ? `il y a ${s} s` : s < 3600 ? `il y a ${Math.floor(s / 60)} min` : `il y a ${Math.floor(s / 3600)} h`;
};

/** Voyant de l'en-tête : toutes les sources de la page répondent-elles ? Un clic donne le détail. */
export default function SourceStatus() {
  const feeds = useFeeds();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), open ? 1000 : 5000); return () => clearInterval(t); }, [open]);
  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", out);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", out); document.removeEventListener("keydown", esc); };
  }, [open]);
  if (!feeds.length) return null;
  const down = feeds.filter((f) => f.state === "down").length, late = feeds.filter((f) => f.state === "late").length, wait = feeds.some((f) => f.state === "wait");
  const all: FeedState = down ? "down" : late ? "late" : wait ? "wait" : "live";
  const text = down ? `${down} source${down > 1 ? "s" : ""} en panne` : late ? `${late} source${late > 1 ? "s" : ""} en retard` : wait ? "Connexion" : "Sources à jour";
  return (
    <div ref={box} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} title="État des sources de cette page" className="flex items-center gap-2 whitespace-nowrap rounded-full max-lg:min-h-10 bg-white/6 px-3 py-1.5 text-[13px] text-dim transition-colors hover:bg-white/10 hover:text-fg">
        <PulseDot className={DOT[all]} still />{text}
      </button>
      {open && (
        <div className="float card-in absolute right-0 top-full z-50 mt-2 w-[380px] max-w-[calc(100vw-1.5rem)] py-2 max-sm:fixed max-sm:inset-x-3 max-sm:top-14 max-sm:w-auto">
          <p className="px-4 pb-1 pt-1 text-[14px] font-semibold">D&apos;où viennent les données de cette page</p>
          <ul className="num">
            {feeds.map((f) => (
              <li key={f.label} className="flex items-start gap-3 px-4 py-2">
                <span className="pt-[5px]"><PulseDot className={DOT[f.state]} still={f.state !== "live" || !/continu|minute/.test(f.rhythm)} /></span>
                <span className="min-w-0 flex-1 text-[13px] leading-snug"><span className="block font-medium text-fg">{f.label}</span><span className="text-mute">{f.source}, {f.rhythm}</span></span>
                <span className={clsx("shrink-0 text-right text-[13px]", f.state === "down" ? "text-down" : f.state === "late" ? "text-gold" : "text-dim")}>{f.at && f.state !== "down" ? age(f.at) : WORD[f.state]}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
