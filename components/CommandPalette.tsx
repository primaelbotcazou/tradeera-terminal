"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { INSTRUMENTS, CLASS_LABEL } from "@/lib/instruments";

export interface NavItem { href: string; label: string }

// Palette de recherche (⌘K / Ctrl+K) : modules et actifs
export default function CommandPalette({ nav }: { nav: NavItem[] }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen((o) => !o); }
      if (e.key === "Escape") setOpen(false);
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("open-palette", onOpen);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("open-palette", onOpen); };
  }, []);
  useEffect(() => { if (open) { setQ(""); setI(0); setTimeout(() => input.current?.focus(), 10); } }, [open]);

  const items = useMemo(() => {
    const all = [
      ...nav.map((n) => ({ key: n.href, label: n.label, sub: "Module", href: n.href })),
      ...INSTRUMENTS.map((x) => ({ key: x.id, label: x.name, sub: CLASS_LABEL[x.cls], href: `/chart?s=${x.id}` })),
    ];
    const s = q.trim().toLowerCase();
    return s ? all.filter((x) => `${x.label} ${x.sub} ${x.key}`.toLowerCase().includes(s)) : all;
  }, [q, nav]);

  const go = (href: string) => {
    setOpen(false);
    // Déjà sur le graphique : on recharge la page avec le nouvel actif
    if (href.startsWith("/chart?") && window.location.pathname.endsWith("/chart")) window.location.search = href.slice(href.indexOf("?"));
    else router.push(href);
  };

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-4 pt-[12vh]" onClick={() => setOpen(false)}>
      <div className="w-full max-w-lg rounded-md border border-line-2 bg-panel overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-line px-4">
          <svg viewBox="0 0 24 24" className="h-4 w-4 text-mute" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input ref={input} value={q} onChange={(e) => { setQ(e.target.value); setI(0); }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => Math.min(items.length - 1, x + 1)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
              if (e.key === "Enter" && items[i]) go(items[i].href);
            }}
            placeholder="Rechercher un module ou un actif…" className="h-12 flex-1 bg-transparent text-[14px] outline-none placeholder:text-mute" />
          <kbd>Esc</kbd>
        </div>
        <ul className="max-h-80 overflow-y-auto p-1.5">
          {items.map((x, k) => (
            <li key={x.key}>
              <button onMouseEnter={() => setI(k)} onClick={() => go(x.href)}
                className={clsx("flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-[14px]", k === i ? "bg-electric text-white" : "text-dim")}>
                <span>{x.label}</span><span className="text-[13px] opacity-70">{x.sub}</span>
              </button>
            </li>
          ))}
          {!items.length && <li className="px-3 py-6 text-center text-[13px] text-mute">Aucun résultat</li>}
        </ul>
      </div>
    </div>
  );
}
