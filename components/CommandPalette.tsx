"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { selectAsset } from "@/lib/useAsset";
import { BY_ID, INSTRUMENTS, CLASS_LABEL } from "@/lib/instruments";

export interface NavItem { href: string; label: string; code: string }
interface Entry { key: string; label: string; sub: string; code: string; href: string; asset?: string }

/** Pages qui suivent l'actif choisi : « COT OR » ouvre la page sur cet actif. */
const PER_ASSET = ["/chart", "/cot", "/macro", "/trump", "/seasonality"];
const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f/]/g, "");

// Barre de commande (⌘K, Ctrl+K ou la touche ` ) : pages, actifs, ou les deux avec un code court (« GP EURUSD »)
export default function CommandPalette({ nav }: { nav: NavItem[] }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen((o) => !o); }
      const typing = (e.target as HTMLElement).closest?.("input, textarea, select, [contenteditable]");
      if (e.key === "`" && !typing) { e.preventDefault(); setOpen(true); }
      if (e.key === "Escape") setOpen(false);
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("open-palette", onOpen);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("open-palette", onOpen); };
  }, []);
  useEffect(() => { if (open) { setQ(""); setI(0); setTimeout(() => input.current?.focus(), 10); } }, [open]);

  const items = useMemo(() => {
    const pages: Entry[] = nav.map((n) => ({ key: n.href, label: n.label, sub: "Page", code: n.code, href: n.href }));
    const onPage = (n: NavItem): Entry[] => INSTRUMENTS.map((x) => ({ key: `${n.href}:${x.id}`, label: x.name, sub: n.label, code: `${n.code} ${x.id}`, href: n.href, asset: x.id }));
    const words = plain(q).split(/\s+/).filter(Boolean);
    const page = nav.find((n) => PER_ASSET.includes(n.href) && plain(n.code) === words[0]);
    const chart = nav.find((n) => n.href === "/chart");
    const pool = page && words.length > 1 ? onPage(page) : [...pages, ...(chart ? onPage(chart).map((x) => ({ ...x, sub: CLASS_LABEL[BY_ID[x.asset!].cls] })) : [])];
    const rest = page && words.length > 1 ? words.slice(1) : words;
    // Le nom ou le code qui commence par la saisie passe devant
    const rank = (x: Entry) => (rest.length && (plain(x.label).startsWith(rest[0]) || plain(x.asset ?? x.code).startsWith(rest[0])) ? 0 : 1);
    return pool.filter((x) => rest.every((w) => plain(`${x.label} ${x.sub} ${x.code}`).includes(w))).sort((x, y) => rank(x) - rank(y));
  }, [q, nav]);

  const go = (x: Entry) => {
    setOpen(false);
    if (x.asset) selectAsset(x.asset);
    if (window.location.pathname !== x.href) router.push(x.href);
  };

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-[#060817]/70 backdrop-blur-sm p-4 pt-[12vh]" onClick={() => setOpen(false)}>
      <div className="w-full max-w-lg float card-in overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-line px-4">
          <svg viewBox="0 0 24 24" className="h-4 w-4 text-mute" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input ref={input} value={q} onChange={(e) => { setQ(e.target.value); setI(0); }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => Math.min(items.length - 1, x + 1)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
              if (e.key === "Enter" && items[i]) go(items[i]);
            }}
            placeholder="Une page, un actif, ou COT OR, GP EURUSD…" className="h-12 flex-1 bg-transparent text-[14px] outline-none placeholder:text-mute" />
          <kbd>Esc</kbd>
        </div>
        <ul className="max-h-80 overflow-y-auto p-1.5">
          {items.map((x, k) => (
            <li key={x.key}>
              <button onMouseEnter={() => setI(k)} onClick={() => go(x)}
                className={clsx("flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-[14px]", k === i ? "lit" : "text-dim")}>
                <span>{x.label} <span className="ml-1 text-[13px] opacity-70">{x.sub}</span></span><span className="num text-[12px] font-semibold tracking-wide opacity-70">{x.code}</span>
              </button>
            </li>
          ))}
          {!items.length && <li className="px-3 py-6 text-center text-[13px] text-mute">Aucun résultat</li>}
        </ul>
      </div>
    </div>
  );
}
