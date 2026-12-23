"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { useEffect, useState, type ReactNode } from "react";
import QuoteStrip from "./QuoteStrip";
import Watchlist from "./Watchlist";
import SourceStatus from "@/components/SourceStatus";
import AlertCenter from "@/components/AlertCenter";
import { ACCESS_COOKIE, editionOf, isModuleOpen, type Edition } from "@/lib/modules";
import CommandPalette from "./CommandPalette";
import { useApi } from "@/lib/useApi";
import { nextRelease } from "@/lib/releases";
import { countdown } from "@/lib/format";
import { useAsset } from "@/lib/useAsset";
import { ASSET_CCY } from "@/lib/chartEvents";

const GROUPS: { title: string; items: { href: string; label: string; short?: string; code: string }[] }[] = [
  { title: "Marchés", items: [
    { href: "/", label: "Vue d'ensemble", short: "Accueil", code: "ACC" },
    { href: "/chart", label: "Graphique", code: "GP" },
    { href: "/heatmap", label: "Heatmap macro", short: "Heatmap", code: "HM" },
    { href: "/seasonality", label: "Saisonnalité", code: "SAI" },
  ] },
  { title: "Positionnement", items: [
    { href: "/cot", label: "COT Positioning", short: "COT", code: "COT" },
    { href: "/options", label: "Options Flow", short: "Options", code: "OPT" },
  ] },
  { title: "Actualité", items: [
    { href: "/macro", label: "Macro Pulse", short: "Macro", code: "MAC" },
    { href: "/calendar", label: "Calendrier éco", code: "CAL" },
    { href: "/trump", label: "Trump Monitor", short: "Trump", code: "TRU" },
  ] },
  { title: "Exécution", items: [{ href: "/copier", label: "Trade Copier", code: "TC" }] },
];
const NAV = GROUPS.flatMap((g) => g.items);
/** Onglets du bas sur téléphone */
const MOBILE: Record<Edition, string[]> = { full: ["/", "/chart", "/cot", "/trump"], client: ["/chart", "/cot", "/macro", "/trump"] };

const SESSIONS = [
  { name: "Paris", tz: "Europe/Paris", open: 0, close: 24 },
  { name: "Sydney", tz: "Australia/Sydney", open: 7, close: 16 },
  { name: "Tokyo", tz: "Asia/Tokyo", open: 9, close: 18 },
  { name: "Londres", tz: "Europe/London", open: 8, close: 17 },
  { name: "New York", tz: "America/New_York", open: 8, close: 17 },
];

/** Heure des grandes places ; celles qui sont ouvertes ressortent, et restent seules si la place manque */
function Sessions({ tight }: { tight?: boolean }) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 5000);
    return () => clearInterval(t);
  }, []);
  if (!now) return null;
  return (
    <div className="num hidden items-center gap-5 whitespace-nowrap text-[13px] xl:flex">
      {SESSIONS.map((s) => {
        const parts = new Intl.DateTimeFormat("fr-FR", { timeZone: s.tz, hour: "2-digit", minute: "2-digit", weekday: "short", hour12: false }).formatToParts(now);
        const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
        const home = s.name === "Paris", open = home || !/sam|dim/i.test(get("weekday")) && Number(get("hour")) >= s.open && Number(get("hour")) < s.close;
        return (
          <span key={s.name} className={open ? "text-fg" : clsx("text-mute", tight && "max-[1720px]:hidden")} title={home ? "Heure affichée sur les graphiques" : open ? "Séance ouverte" : "Séance fermée"}>
            {s.name} <span className={open ? "font-semibold" : ""}>{get("hour")}:{get("minute")}</span>
          </span>
        );
      })}
    </div>
  );
}

/** Prochaine publication à fort impact, toutes devises : toujours visible, en rouge dans les cinq dernières minutes */
function NextRelease({ href }: { href: string }) {
  const { data } = useApi<{ id: string; title: string; currency: string; date: string; impact: string; forecast: string }[]>("/api/calendar", 300);
  const [now, setNow] = useState(0);
  useEffect(() => { setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const [asset] = useAsset();
  const found = now ? nextRelease(data ?? [], ASSET_CCY[asset] ?? [], now) : null;
  if (!found) return null;
  const { next, others } = found;
  const soon = new Date(next.date).getTime() - now < 5 * 60e3;
  return (
    <Link href={href} className="num hidden min-w-0 items-baseline gap-2 text-[13px] text-dim hover:text-fg md:flex" title={next.forecast ? `Prévu ${next.forecast}` : undefined}>
      <span className="truncate">{next.title} ({next.currency}){others > 0 && <span className="max-2xl:hidden">{` et ${others} autre${others > 1 ? "s" : ""}`}</span>}</span>
      <span className={clsx("whitespace-nowrap font-semibold", "text-gold", soon && "animate-pulse")}>{countdown(next.date)}</span>
    </Link>
  );
}

function Brand({ logo }: { logo: string | null }) {
  return (
    <div className="lit relative m-3 mb-1 flex h-12 shrink-0 items-center gap-3 overflow-clip rounded-xl px-4">
      <span aria-hidden className="absolute inset-y-0 left-0 w-16 bg-linear-to-r from-transparent via-white/25 to-transparent" style={{ animation: "sheen 7s ease-in-out infinite" }} />
      {/* Logo Olinvest : déposer le fichier dans public/logo.png pour l'afficher */}
      {logo && <img src={logo} alt="Olinvest" className="h-8 w-8 object-contain" />}
      <p className="font-display relative text-[24px] leading-none">Olin Terminal</p>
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
  // Reflet qui suit la souris sur les plaques
  useEffect(() => {
    if (!window.matchMedia("(hover: hover)").matches) return;
    const on = (e: PointerEvent) => {
      const el = (e.target as HTMLElement).closest?.<HTMLElement>(".desk > :not(.desk), .dash .react-grid-item > section");
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty("--mx", `${e.clientX - r.left}px`);
      el.style.setProperty("--my", `${e.clientY - r.top}px`);
    };
    window.addEventListener("pointermove", on, { passive: true });
    return () => window.removeEventListener("pointermove", on);
  }, []);
  const full = edition === "full";
  const groups = edition ? GROUPS.map((g) => ({ ...g, items: g.items.filter((n) => isModuleOpen(n.href, edition)) })).filter((g) => g.items.length) : [];
  const nav = groups.flatMap((g) => g.items);
  const current = NAV.find((n) => (n.href === "/" ? path === "/" : path.startsWith(n.href)));
  const tabs = edition ? MOBILE[edition] : [];

  return (
    <div className="flex min-h-screen">
      <aside className={clsx("fixed inset-y-0 left-0 z-40 flex w-60 flex-col border-r border-white/6 bg-linear-to-b from-[#10143a] to-[#080a1c] transition-transform duration-300 lg:translate-x-0", open ? "translate-x-0" : "-translate-x-full")}>
        <Brand logo={logo} />
        <nav className={clsx("shrink-0", full ? "pb-3" : "py-3")}>
          {groups.map((g) => (
            <div key={g.title} className={full ? "pt-2" : ""}>
              {full && <p className="px-6 pb-0.5 text-[12px] text-mute">{g.title}</p>}
              {g.items.map((n) => (
                <Link key={n.href} href={n.href} onClick={() => setOpen(false)} aria-current={n === current ? "page" : undefined}
                  className={clsx("mx-3 block rounded-lg px-3 font-medium transition-colors", full ? "py-[3px] text-[14px]" : "py-2 text-[15px]", n === current ? "lit" : "text-dim hover:bg-white/6 hover:text-fg")}>
                  {n.label}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className={clsx("fade-b min-h-0 flex-1 overflow-y-auto border-t border-white/6 pt-2", full && "tight")}>
          {edition && <Watchlist onPick={() => setOpen(false)} />}
        </div>
        <p className="border-t border-white/6 px-6 py-2 text-[12px] leading-snug text-mute">Pas un conseil en investissement.</p>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-black/60 lg:hidden" onClick={() => setOpen(false)} />}

      <div className="flex min-w-0 flex-1 flex-col lg:pl-60">
        <header className="sticky top-0 z-20 border-b border-white/6 bg-[#0a0d2e]/70 backdrop-blur-xl">
          <div className="flex h-14 items-center gap-5 px-5">
            <button className="-ml-2 p-2 text-dim lg:hidden" onClick={() => setOpen(true)} aria-label="Menu">
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
            </button>
            <h1 className="font-display shrink-0 whitespace-nowrap text-[26px] leading-none text-fg">{edition ? (current && isModuleOpen(current.href, edition) ? <><span className="max-sm:hidden">{current.label}</span><span className="sm:hidden">{current.short ?? current.label}</span></> : "Olin Terminal") : ""}</h1>
            <div className="ml-auto flex min-w-0 items-center gap-6">
              {edition && <NextRelease href={full ? "/calendar" : "/chart"} />}
              <Sessions tight={full} />
              {full && (
                <button onClick={() => window.dispatchEvent(new Event("open-palette"))} className="hidden items-center gap-2 text-[13px] text-dim hover:text-fg md:flex">
                  Rechercher <kbd>⌘K</kbd>
                </button>
              )}
              {edition && <SourceStatus />}
              {full && <AlertCenter />}
            </div>
          </div>
          {full && path !== "/" && <div className="lg:hidden"><QuoteStrip /></div>}
        </header>
        <main className="flex-1 p-3 pb-20 lg:pb-3">{children}</main>
        {/* Téléphone : onglets en bas */}
        <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-white/8 bg-[#0a0d24]/85 backdrop-blur-xl lg:hidden">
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
