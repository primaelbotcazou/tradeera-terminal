"use client";
// Ce qui s'est passé (ou va se passer) sous les bougies : publications économiques, actualités, posts de Trump.
// Une seule forme d'événement pour tous les graphiques ; PriceChart se charge de l'affichage et du survol.
import { useMemo } from "react";
import { useApi } from "./useApi";
import type { TrumpItem } from "@/components/widgets/Trump";
import type { NewsItem } from "./sources/news";

export interface ChartEvent {
  id: string;
  time: number; // secondes UTC
  kind: "eco" | "news" | "trump";
  /** 3 = fort, 2 = moyen, 1 = faible */
  impact: 1 | 2 | 3;
  title: string;
  /** Deux lettres affichées sur le graphique */
  tag: string;
  /** Devise ou média */
  origin: string;
  actual?: string;
  forecast?: string;
  previous?: string;
  reading?: { text: string; tone: "up" | "down" | "neutral" };
  link?: string;
  /** Jour ou heure de publication estimés */
  estimated?: boolean;
}

export interface CalEvent { id: string; title: string; currency: string; date: string; impact: string; forecast: string; previous: string; actual?: string }
export interface MacroRelease { kind: string; label: string; date: string; period: string; display: string; prevDisplay: string; tone: "hawkish" | "dovish" | "neutral"; estimatedDate: boolean }

/** Devises dont les publications font bouger chaque actif. */
export const ASSET_CCY: Record<string, string[]> = {
  XAUUSD: ["USD"], XAGUSD: ["USD"], WTI: ["USD"], NATGAS: ["USD"], COPPER: ["USD", "CNY"],
  SPX: ["USD"], NDX: ["USD"], DJI: ["USD"], VIX: ["USD"], US10Y: ["USD"], DXY: ["USD"],
  DAX: ["EUR", "USD"], CAC: ["EUR", "USD"], FTSE: ["GBP", "USD"], NIKKEI: ["JPY", "USD"],
  EURUSD: ["EUR", "USD"], GBPUSD: ["GBP", "USD"], USDJPY: ["USD", "JPY"], USDCHF: ["USD", "CHF"],
  AUDUSD: ["AUD", "USD"], NZDUSD: ["NZD", "USD"], USDCAD: ["USD", "CAD"], BTCUSD: ["USD"], ETHUSD: ["USD"],
};
const NEWS_TAGS: Record<string, string[]> = {
  XAUUSD: ["GOLD"], XAGUSD: ["GOLD"], WTI: ["OIL"], USDCAD: ["OIL"], SPX: ["STOCKS"], NDX: ["STOCKS"], DJI: ["STOCKS"], VIX: ["STOCKS"],
  DAX: ["STOCKS"], CAC: ["STOCKS"], BTCUSD: ["CRYPTO"], ETHUSD: ["CRYPTO"],
};
const TAG: Record<string, string> = { USD: "US", EUR: "EU", GBP: "UK", JPY: "JP", CHF: "CH", CAD: "CA", AUD: "AU", NZD: "NZ", CNY: "CN" };

/** hh:mm à New York ce jour-là, en secondes UTC (heure d'été comprise). */
export function nyTime(day: string, hh: number, mm: number): number {
  const guess = Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10), hh + 5, mm);
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hour12: false }).format(guess)) % 24;
  return (guess - (h - hh) * 3_600_000) / 1000;
}

const READING = { hawkish: { text: "Soutient le dollar", tone: "up" }, dovish: { text: "Pèse sur le dollar", tone: "down" }, neutral: { text: "Neutre pour le dollar", tone: "neutral" } } as const;

export const releaseEvent = (r: MacroRelease): ChartEvent => ({
  id: `${r.kind}|${r.date}`, time: r.kind === "FED" ? nyTime(r.date, 14, 0) : nyTime(r.date, 8, 30),
  kind: "eco", impact: 3, title: r.label, tag: "US", origin: "USD", actual: r.display, previous: r.prevDisplay, reading: READING[r.tone], estimated: r.estimatedDate,
});

// Titres du calendrier qui correspondent à un indicateur suivi dans Macro Pulse : le chiffre publié vient de là
const SAME: [RegExp, string][] = [
  [/^CPI (m\/m|y\/y)$/i, "CPI"], [/Non-Farm Employment Change/i, "NFP"], [/^Unemployment Rate$/i, "UNRATE"],
  [/Core PCE Price Index/i, "PCE"], [/GDP q\/q/i, "GDP"], [/Federal Funds Rate/i, "FED"],
];

export const calendarEvent = (e: CalEvent): ChartEvent => ({
  id: `cal-${e.id}`, time: Math.floor(new Date(e.date).getTime() / 1000), kind: "eco", impact: e.impact === "High" ? 3 : e.impact === "Medium" ? 2 : 1,
  title: e.title, tag: TAG[e.currency] ?? e.currency.slice(0, 2), origin: e.currency, actual: e.actual, forecast: e.forecast, previous: e.previous,
});

export const trumpEvent = (i: TrumpItem): ChartEvent => ({
  id: i.id, time: Math.floor(new Date(i.date).getTime() / 1000), kind: i.kind === "post" ? "trump" : "news", impact: i.score >= 50 ? 3 : i.score >= 25 ? 2 : 1,
  title: i.title, tag: i.kind === "post" ? "T" : "A", origin: i.kind === "post" ? "Donald Trump" : i.source, link: i.link,
});

export interface Layers { eco: boolean; news: boolean; trump: boolean }

/** Événements à poser sur le graphique d'un actif, selon l'unité de temps. */
export function useChartEvents(asset: string, tfMin: number, layers: Layers) {
  const { data: cal } = useApi<CalEvent[]>("/api/calendar", 300);
  const { data: macro } = useApi<{ releases: MacroRelease[] }>("/api/macro", 3600);
  const { data: news } = useApi<{ items: NewsItem[] }>(layers.news ? "/api/news" : null, 180);
  const { data: trump } = useApi<{ items: TrumpItem[] }>(layers.trump ? "/api/trump" : null, 120);

  return useMemo<ChartEvent[]>(() => {
    const ccys = ASSET_CCY[asset] ?? ["USD"];
    const out: ChartEvent[] = [];
    if (layers.eco) {
      const releases = ccys.includes("USD") ? macro?.releases ?? [] : [];
      const used = new Set<string>();
      const dated = new Map<string, number[]>(); // indicateurs déjà datés à la minute par le calendrier
      for (const e of cal ?? []) {
        if (!ccys.includes(e.currency) || !(e.impact === "High" || (e.impact === "Medium" && tfMin <= 60))) continue;
        const ev = calendarEvent(e);
        // Chiffre publié, quand Macro Pulse suit le même indicateur à la même date
        const kind = e.currency === "USD" ? SAME.find(([re]) => re.test(e.title))?.[1] : undefined;
        if (kind) dated.set(kind, [...(dated.get(kind) ?? []), ev.time]);
        const rel = kind && releases.find((r) => r.kind === kind && Math.abs(releaseEvent(r).time - ev.time) < 86400);
        if (rel && ev.time < Date.now() / 1000) {
          used.add(`${rel.kind}|${rel.date}`);
          // CPI m/m et y/y partagent la même ligne : on ne recopie que la lecture, pas un chiffre d'une autre unité
          if (!/m\/m/i.test(e.title)) ev.actual ||= rel.display;
          ev.reading = READING[rel.tone];
        }
        out.push(ev);
      }
      for (const r of releases) {
        const ev = releaseEvent(r);
        // Une date estimée ne doit pas doubler la vraie date donnée par le calendrier
        if (used.has(ev.id) || (dated.get(r.kind) ?? []).some((t) => Math.abs(t - ev.time) < (r.estimatedDate ? 10 : 1) * 86400)) continue;
        out.push(ev);
      }
    }
    // Sur une bougie journalière ou plus, les titres se comptent par dizaines : on garde les publications
    if (layers.news && tfMin <= 240) {
      const tags = new Set([...ccys, ...(NEWS_TAGS[asset] ?? [])]);
      for (const n of news?.items ?? []) {
        if (!n.tags.some((t) => tags.has(t)) || n.weight < (tfMin <= 30 ? 3 : 4)) continue;
        out.push({ id: n.id, time: Math.floor(new Date(n.date).getTime() / 1000), kind: "news", impact: n.weight >= 5 ? 2 : 1, title: n.title, tag: "A", origin: n.source, link: n.link });
      }
    }
    if (layers.trump && tfMin <= 240) for (const i of trump?.items ?? []) if (i.kind === "post" && i.score >= 25) out.push(trumpEvent(i));
    return out.sort((a, b) => a.time - b.time);
  }, [asset, tfMin, layers.eco, layers.news, layers.trump, cal, macro, news, trump]);
}

/** Variation du prix après un événement, sur les bougies affichées. null si la bougie n'existe pas (marché fermé, pas encore passé). */
export function priceReaction(candles: { time: number; open: number; close: number }[], t: number, barSec: number): { label: string; pct: number }[] {
  if (!candles.length || t < candles[0].time) return [];
  let i = -1; // bougie qui contient l'événement
  for (let lo = 0, hi = candles.length - 1; lo <= hi;) { const m = (lo + hi) >> 1; if (candles[m].time <= t) { i = m; lo = m + 1; } else hi = m - 1; }
  const daily = barSec >= 86400;
  if (i < 0 || (daily ? t >= candles[i].time + barSec * 1.5 : t >= candles[i].time + barSec)) return []; // publié marché fermé
  const base = i > 0 ? candles[i - 1].close : candles[i].open;
  if (daily) {
    const steps: [string, number][] = barSec > 86400 ? [["Semaine", 0], ["4 semaines", 3]] : [["Séance", 0], ["5 séances", 4]];
    return steps.flatMap(([label, k]) => (candles[i + k] ? [{ label, pct: (candles[i + k].close / base - 1) * 100 }] : []));
  }
  const steps: [string, number][] = barSec <= 900 ? [["15 min", 900], ["1 h", 3600], ["4 h", 14400]] : barSec <= 3600 ? [["1 h", 3600], ["4 h", 14400], ["24 h", 86400]] : [["4 h", 14400], ["24 h", 86400]];
  return steps.flatMap(([label, s]) => {
    const end = t + s;
    if (end > Date.now() / 1000) return [];
    let v: number | null = null;
    for (let k = i; k < candles.length && candles[k].time < end; k++) if (candles[k].time + barSec > end - barSec) v = candles[k].close;
    return v == null ? [] : [{ label, pct: (v / base - 1) * 100 }];
  });
}
