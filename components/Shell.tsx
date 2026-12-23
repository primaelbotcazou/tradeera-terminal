"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { useEffect, useState, type ReactNode } from "react";
import QuoteStrip from "./QuoteStrip";
import AlertCenter from "@/components/AlertCenter";
import { ACCESS_COOKIE, editionOf, isModuleOpen, type Edition } from "@/lib/modules";
import CommandPalette from "./CommandPalette";

const GROUPS: { title: string; items: { href: string; label: string; short?: string }[] }[] = [
  { title: "Marchés", items: [
    { href: "/", label: "Vue d'ensemble", short: "Accueil" },
    { href: "/chart", label: "Graphique" },
    { href: "/heatmap", label: "Heatmap macro" },
    { href: "/seasonality", label: "Saisonnalité" },
  ] },
  { title: "Positionnement", items: [
    { href: "/cot", label: "COT Positioning", short: "COT" },
    { href: "/options", label: "Options Flow" },
  ] },
  { title: "Actualité", items: [
    { href: "/macro", label: "Macro Pulse", short: "Macro" },
    { href: "/calendar", label: "Calendrier éco" },
    { href: "/trump", label: "Trump Monitor", short: "Trump" },
  ] },
  { title: "Exécution", items: [{ href: "/copier", label: "Trade Copier" }] },
];
const NAV = GROUPS.flatMap((g) => g.items);
/** Onglets du bas sur téléphone */
const MOBILE: Record<Edition, string[]> = { full: ["/", "/chart", "/cot", "/trump"], client: ["/chart", "/cot", "/macro", "/trump"] };

const SESSIONS = [
  { name: "Sydney", tz: "Australia/Sydney", open: 7, close: 16 },
  { name: "Tokyo", tz: "Asia/Tokyo", open: 9, close: 18 },
  { name: "Londres", tz: "Europe/London", open: 8, close: 17 },
  { name: "New York", tz: "America/New_York", open: 8, close: 17 },
];

/** Heure des grandes places ; celles qui sont ouvertes ressortent */
function Sessions() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 5000);
    return () => clearInterval(t);
  }, []);
  if (!now) return null;
  return (
    <div className="num hidden items-center gap-5 text-[13px] xl:flex">
      {SESSIONS.map((s) => {
        const parts = new Intl.DateTimeFormat("fr-FR", { timeZone: s.tz, hour: "2-digit", minute: "2-digit", weekday: "short", hour12: false }).formatToParts(now);
        const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
        const open = !/sam|dim/i.test(get("weekday")) && Number(get("hour")) >= s.open && Number(get("hour")) < s.close;
        return (
          <span key={s.name} className={open ? "text-fg" : "text-mute"} title={open ? "Séance ouverte" : "Séance fermée"}>
            {s.name} <span className={open ? "font-semibold" : ""}>{get("hour")}:{get("minute")}</span>
          </span>
        );
      })}
    </div>
  );
}

function Brand({ logo }: { logo: string | null }) {
  return (
    <div className="flex h-14 items-center gap-3 bg-electric px-5 text-white">
      {/* Logo Olinvest : déposer le fichier dans public/logo.png pour l'afficher */}
      {logo && <img src={logo} alt="Olinvest" className="h-8 w-8 object-contain" />}
      <p className="font-display text-[25px] leading-none">Olin Terminal</p>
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
  // L'édition est lue dans le cookie après le premier rendu : le menu reste vide jusque-là,
  // pour ne jamais montrer un instant celui d'une autre édition
  const [edition, setEdition] = useState<Edition | null>(null);
  useEffect(() => {
    setEdition(editionOf(document.cookie.split("; ").find((c) => c.startsWith(`${ACCESS_COOKIE}=`))?.split("=")[1]));
  }, [path]);
  const full = edition === "full";
  const groups = edition ? GROUPS.map((g) => ({ ...g, items: g.items.filter((n) => isModuleOpen(n.href, edition)) })).filter((g) => g.items.length) : [];
  const nav = groups.flatMap((g) => g.items);
  const current = NAV.find((n) => (n.href === "/" ? path === "/" : path.startsWith(n.href)));
  const tabs = edition ? MOBILE[edition] : [];

  return (
    <div className="flex min-h-screen">
      <aside className={clsx("fixed inset-y-0 left-0 z-40 flex w-56 flex-col border-r border-line bg-rail lg:translate-x-0", open ? "translate-x-0" : "-translate-x-full")}>
        <Brand logo={logo} />
        <nav className="flex-1 overflow-y-auto pb-6 pt-1 lg:pt-3">
          {groups.map((g) => (
            <div key={g.title} className={full ? "pt-5" : ""}>
              {full && <p className="px-5 pb-1 text-[13px] text-mute">{g.title}</p>}
              {g.items.map((n) => (
                <Link key={n.href} href={n.href} onClick={() => setOpen(false)} aria-current={n === current ? "page" : undefined}
                  className={clsx("block px-5 py-2 text-[15px] font-medium", n === current ? "bg-electric text-white" : "text-dim hover:bg-panel-2 hover:text-fg")}>
                  {n.label}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <p className="px-5 py-4 text-[12px] leading-relaxed text-mute">Informations indicatives, pas un conseil en investissement.</p>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-black/60 lg:hidden" onClick={() => setOpen(false)} />}

      <div className="flex min-w-0 flex-1 flex-col lg:pl-56">
        <header className="sticky top-0 z-20 border-b border-line bg-bg">
          <div className="flex h-14 items-center gap-5 px-5">
            <button className="-ml-2 p-2 text-dim lg:hidden" onClick={() => setOpen(true)} aria-label="Menu">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
            </button>
            <h1 className="font-display truncate text-[26px] leading-none text-fg">{edition ? (current && isModuleOpen(current.href, edition) ? current.label : "Olin Terminal") : ""}</h1>
            <div className="ml-auto flex items-center gap-6">
              <Sessions />
              {full && (
                <button onClick={() => window.dispatchEvent(new Event("open-palette"))} className="hidden items-center gap-2 text-[13px] text-dim hover:text-fg md:flex">
                  Rechercher <kbd>⌘K</kbd>
                </button>
              )}
              {full && <AlertCenter />}
            </div>
          </div>
          {full && <QuoteStrip />}
        </header>
        <main className="flex-1 pb-16 lg:pb-0">{children}</main>
        {/* Téléphone : onglets en bas */}
        <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-line bg-rail lg:hidden">
          <div className="flex">
            {tabs.map((href) => {
              const n = NAV.find((x) => x.href === href)!;
              return (
                <Link key={href} href={href} aria-current={n === current ? "page" : undefined}
                  className={clsx("flex-1 border-t-2 py-3.5 text-center text-[13px] font-medium", n === current ? "border-electric-2 text-fg" : "border-transparent text-mute")}>
                  {n.short ?? n.label}
                </Link>
              );
            })}
            {full && <button onClick={() => setOpen(true)} className={clsx("flex-1 border-t-2 py-3.5 text-[13px] font-medium", current && !tabs.includes(current.href) ? "border-electric-2 text-fg" : "border-transparent text-mute")}>Plus</button>}
          </div>
        </nav>
        {full && <CommandPalette nav={nav} />}
      </div>
    </div>
  );
}
