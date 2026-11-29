"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { useEffect, useState, type ReactNode } from "react";
import TickerTape from "./TickerTape";

const NAV = [
  { href: "/", label: "Vue d'ensemble", icon: "M3 13h8V3H3v10Zm0 8h8v-6H3v6Zm10 0h8V11h-8v10Zm0-18v6h8V3h-8Z" },
  { href: "/cot", label: "COT Positioning", icon: "M4 19V9m5 10V5m5 14v-7m5 7V3" },
  { href: "/macro", label: "Macro Pulse", icon: "M3 17l5-6 4 4 5-8 4 5M3 21h18" },
  { href: "/trump", label: "Trump Monitor", icon: "M4 5h16v10H8l-4 4V5Zm4 4h8m-8 3h5" },
  { href: "/calendar", label: "Calendrier éco", icon: "M7 3v3m10-3v3M4 8h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm3 7h2m4 0h2m-8 4h2m4 0h2" },
  { href: "/heatmap", label: "Heatmap macro", icon: "M3 3h8v8H3V3Zm10 0h8v5h-8V3Zm0 7h8v11h-8V10ZM3 13h8v8H3v-8Z" },
  { href: "/seasonality", label: "Saisonnalité", icon: "M12 3a9 9 0 1 0 9 9M12 3v9h9M12 3a9 9 0 0 1 9 9" },
];

const SESSIONS = [
  { name: "Sydney", tz: "Australia/Sydney", open: 7, close: 16 },
  { name: "Tokyo", tz: "Asia/Tokyo", open: 9, close: 18 },
  { name: "Londres", tz: "Europe/London", open: 8, close: 17 },
  { name: "New York", tz: "America/New_York", open: 8, close: 17 },
];

function Sessions() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!now) return <div className="h-5 w-72" />;
  return (
    <div className="hidden items-center gap-4 xl:flex">
      {SESSIONS.map((s) => {
        const parts = new Intl.DateTimeFormat("fr-FR", { timeZone: s.tz, hour: "2-digit", minute: "2-digit", weekday: "short", hour12: false }).formatToParts(now);
        const h = Number(parts.find((p) => p.type === "hour")?.value);
        const wd = parts.find((p) => p.type === "weekday")?.value || "";
        const weekend = /sam|dim/i.test(wd);
        const open = !weekend && h >= s.open && h < s.close;
        return (
          <div key={s.name} className="flex items-center gap-1.5 text-[11px]">
            <span className={clsx("h-1.5 w-1.5 rounded-full", open ? "bg-up live-dot" : "bg-mute")} />
            <span className={open ? "text-fg" : "text-mute"}>{s.name}</span>
            <span className="num text-mute">{new Intl.DateTimeFormat("fr-FR", { timeZone: s.tz, hour: "2-digit", minute: "2-digit" }).format(now)}</span>
          </div>
        );
      })}
      <span className="num text-[11px] text-dim">{now.toLocaleTimeString("fr-FR")}</span>
    </div>
  );
}

export default function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const current = NAV.find((n) => (n.href === "/" ? path === "/" : path.startsWith(n.href)));
  return (
    <div className="flex min-h-screen">
      <aside className={clsx(
        "fixed inset-y-0 left-0 z-40 flex w-60 flex-col border-r border-line bg-[#070a0f]/95 backdrop-blur transition-transform lg:translate-x-0",
        open ? "translate-x-0" : "-translate-x-full",
      )}>
        <div className="flex h-14 items-center gap-2.5 border-b border-line px-5">
          <div className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-gold to-[#b9802a] text-[13px] font-black text-black shadow-[0_0_20px_-4px_rgba(232,182,76,.6)]">TE</div>
          <div>
            <p className="text-sm font-bold tracking-tight">TradeEra</p>
            <p className="-mt-0.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-gold">Terminal</p>
          </div>
        </div>
        <nav className="flex-1 space-y-0.5 p-3">
          <p className="px-3 pb-2 pt-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-mute">Modules</p>
          {NAV.map((n) => {
            const active = n === current;
            return (
              <Link key={n.href} href={n.href} onClick={() => setOpen(false)}
                className={clsx(
                  "group flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors",
                  active ? "bg-gold/10 text-fg ring-1 ring-inset ring-gold/20" : "text-dim hover:bg-panel-2 hover:text-fg",
                )}>
                <svg viewBox="0 0 24 24" className={clsx("h-4 w-4 shrink-0", active ? "text-gold" : "text-mute group-hover:text-dim")} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d={n.icon} />
                </svg>
                {n.label}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-line p-4 text-[10.5px] leading-relaxed text-mute">
          Données : CFTC, FRED, Yahoo Finance, Binance, ForexFactory, Truth Social, Google News.
          <br />Informations à titre indicatif, pas un conseil en investissement.
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-black/60 lg:hidden" onClick={() => setOpen(false)} />}

      <div className="flex min-w-0 flex-1 flex-col lg:pl-60">
        <header className="sticky top-0 z-20 border-b border-line bg-bg/85 backdrop-blur-xl">
          <div className="flex h-14 items-center gap-4 px-4 lg:px-6">
            <button className="rounded-md p-1.5 text-dim hover:bg-panel-2 lg:hidden" onClick={() => setOpen(true)} aria-label="Menu">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
            </button>
            <h1 className="text-[15px] font-semibold tracking-tight">{current?.label}</h1>
            <div className="ml-auto"><Sessions /></div>
          </div>
          <TickerTape />
        </header>
        <main className="flex-1 p-4 lg:p-6">{children}</main>
      </div>
    </div>
  );
}
