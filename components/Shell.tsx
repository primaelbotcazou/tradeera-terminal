"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { useEffect, useState, type ReactNode } from "react";
import TickerTape from "./TickerTape";
import AlertCenter from "@/components/AlertCenter";
import { ACCESS_COOKIE, BRANDS, editionOf, isModuleOpen, type Edition } from "@/lib/modules";
import CommandPalette from "./CommandPalette";

const NAV = [
  { href: "/", label: "Vue d'ensemble", icon: "M3 13h8V3H3v10Zm0 8h8v-6H3v6Zm10 0h8V11h-8v10Zm0-18v6h8V3h-8Z" },
  { href: "/chart", label: "Graphique", icon: "M4 4v16h16M8 15l3-4 3 2 5-7" },
  { href: "/cot", label: "COT Positioning", icon: "M4 19V9m5 10V5m5 14v-7m5 7V3" },
  { href: "/macro", label: "Macro Pulse", icon: "M3 17l5-6 4 4 5-8 4 5M3 21h18" },
  { href: "/trump", label: "Trump Monitor", icon: "M4 5h16v10H8l-4 4V5Zm4 4h8m-8 3h5" },
  { href: "/calendar", label: "Calendrier éco", icon: "M7 3v3m10-3v3M4 8h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm3 7h2m4 0h2m-8 4h2m4 0h2" },
  { href: "/heatmap", label: "Heatmap macro", icon: "M3 3h8v8H3V3Zm10 0h8v5h-8V3Zm0 7h8v11h-8V10ZM3 13h8v8H3v-8Z" },
  { href: "/seasonality", label: "Saisonnalité", icon: "M12 3a9 9 0 1 0 9 9M12 3v9h9M12 3a9 9 0 0 1 9 9" },
  { href: "/options", label: "Options Flow", icon: "M4 20 10 8l4 6 6-10M14 4h6v6" },
  { href: "/copier", label: "Trade Copier", icon: "M8 8h10v12H8zM6 16H4V4h12v2" },
];

const MOBILE_NAV = ["/", "/chart", "/cot", "/trump"];
const SHORT: Record<string, string> = { "/": "Accueil", "/chart": "Graphique", "/cot": "COT", "/trump": "Trump" };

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
  // Logo affiché seulement s'il existe dans public/logo.png
  const [logo, setLogo] = useState<string | null>(null);
  useEffect(() => {
    const src = `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/logo.png`;
    const img = new Image();
    img.onload = () => setLogo(src);
    img.src = src;
  }, []);
  // Version présentation : seuls les modules ouverts apparaissent dans la navigation
  // L'édition est lue dans le cookie après le premier rendu : la marque et le menu restent masqués
  // jusque-là, pour ne jamais montrer un instant ceux d'une autre édition
  const [edition, setEdition] = useState<Edition>("full");
  const [known, setKnown] = useState(false);
  useEffect(() => {
    const v = document.cookie.split("; ").find((c) => c.startsWith(`${ACCESS_COOKIE}=`))?.split("=")[1];
    setEdition(editionOf(v));
    setKnown(true);
  }, [path]);
  const full = edition === "full";
  const proto = edition === "proto";
  const brand = BRANDS[edition];
  useEffect(() => { if (proto) document.title = brand.title; }, [proto, brand, path]);
  const nav = NAV.filter((n) => isModuleOpen(n.href, edition));
  const current = NAV.find((n) => (n.href === "/" ? path === "/" : path.startsWith(n.href)));
  return (
    <div className="flex min-h-screen">
      <aside className={clsx(
        "fixed inset-y-0 left-0 z-40 flex w-60 flex-col border-r border-line bg-[#05071c]/95 backdrop-blur transition-transform lg:translate-x-0",
        open ? "translate-x-0" : "-translate-x-full",
      )}>
        <div className={clsx("flex h-14 items-center gap-2.5 border-b border-line px-5 transition-opacity", known ? "opacity-100" : "opacity-0")}>
          <div className="brand-grad relative grid h-9 w-9 place-items-center overflow-hidden rounded-lg ring-1 ring-electric-2/50 shadow-[0_0_24px_-4px_rgba(52,50,199,.9)]">
            <span className="font-display text-[20px] text-white">{brand.letter}</span>
            {/* Logo Olinvest : déposer le fichier dans public/logo.png pour l'afficher */}
            {logo && !proto && <img src={logo} alt="Olinvest" className="absolute inset-0 h-full w-full bg-[#0a0d2e] object-contain p-1" />}
          </div>
          <div>
            <p className="font-display text-[22px] leading-none text-white">{brand.name}</p>
            <p className="-mt-0.5 mt-0.5 text-[10px] font-semibold uppercase tracking-[0.28em] text-accent">{brand.sub}</p>
          </div>
        </div>
        <nav className={clsx("flex-1 space-y-0.5 p-3 transition-opacity", known ? "opacity-100" : "opacity-0")}>
          <p className="px-3 pb-2 pt-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-mute">Modules</p>
          {nav.map((n) => {
            const active = n === current;
            return (
              <Link key={n.href} href={n.href} onClick={() => setOpen(false)}
                className={clsx(
                  "group flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors",
                  active ? "bg-electric/25 text-white ring-1 ring-inset ring-electric-2/60 shadow-[0_0_18px_-8px_rgba(52,50,199,1)]" : "text-dim hover:bg-panel-2 hover:text-fg",
                )}>
                <svg viewBox="0 0 24 24" className={clsx("h-4 w-4 shrink-0", active ? "text-accent" : "text-mute group-hover:text-dim")} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d={n.icon} />
                </svg>
                {n.label}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-line p-4 text-[10.5px] leading-relaxed text-mute">
          {proto ? <>Prototype v0.1 · en développement.<br />Prochains modules : positionnement COT, macro, calendrier économique.</> : "Données : CFTC, FRED, CBOE, Yahoo Finance, Binance, ForexFactory, Truth Social, Google News."}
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
            <h1 className="font-display text-[24px] leading-none text-white">{current && isModuleOpen(current.href, edition) ? current.label : brand.title}</h1>
            {proto && <span className="rounded-md bg-gold/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-gold ring-1 ring-inset ring-gold/25">Prototype</span>}
            <button onClick={() => window.dispatchEvent(new Event("open-palette"))}
              className="ml-4 hidden items-center gap-2 rounded-lg border border-line bg-panel-2/70 px-3 py-1.5 text-[12px] text-mute transition hover:border-line-2 hover:text-dim md:flex">
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              Rechercher<span className="ml-6 flex gap-0.5"><kbd>⌘</kbd><kbd>K</kbd></span>
            </button>
            <div className="ml-auto flex items-center gap-3"><Sessions />{full && <AlertCenter />}</div>
          </div>
          {known && full && <TickerTape />}
        </header>
        <main className="flex-1 p-4 pb-24 lg:p-6 lg:pb-6">{children}</main>
        {/* Mobile : navigation basse façon application */}
        <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-line bg-bg/90 backdrop-blur-xl lg:hidden">
          <div className="flex [&>*]:flex-1">
            {MOBILE_NAV.filter((h) => isModuleOpen(h, edition)).map((href) => {
              const n = NAV.find((x) => x.href === href)!;
              const active = n === current;
              return (
                <Link key={href} href={href} className={clsx("flex flex-col items-center gap-0.5 py-2 text-[10px] font-medium transition-colors", active ? "text-white" : "text-mute")}>
                  <span className={clsx("grid h-7 w-11 place-items-center rounded-full transition-colors", active && "bg-electric/40 shadow-[0_0_16px_-4px_rgba(74,72,224,.9)]")}>
                    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={n.icon} /></svg>
                  </span>
                  {SHORT[href] ?? n.label}
                </Link>
              );
            })}
            <button onClick={() => setOpen(true)} className={clsx("flex flex-col items-center gap-0.5 py-2 text-[10px] font-medium", !MOBILE_NAV.includes(current?.href ?? "") ? "text-white" : "text-mute")}>
              <span className={clsx("grid h-7 w-11 place-items-center rounded-full", !MOBILE_NAV.includes(current?.href ?? "") && "bg-electric/40")}>
                <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="5" cy="12" r="1.4" /><circle cx="12" cy="12" r="1.4" /><circle cx="19" cy="12" r="1.4" /></svg>
              </span>
              Plus
            </button>
          </div>
        </nav>
        <CommandPalette nav={nav} />
      </div>
    </div>
  );
}
