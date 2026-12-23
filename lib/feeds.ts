"use client";
import { useSyncExternalStore } from "react";

// État des sources utilisées par la page ouverte : dernière réponse, retard, panne.
// Alimenté par useApi, lu par le voyant de l'en-tête (components/SourceStatus.tsx).

interface Entry { url: string; users: number; refresh: number; since: number; at: number | null; error: string | null }

/** Ce que chaque adresse interne va chercher, et à quel rythme la source publie. */
const CATALOG: { match: RegExp; label: string; source: string; rhythm: string }[] = [
  { match: /^\/api\/quotes/, label: "Cours des marchés", source: "CNBC, Binance pour la crypto", rhythm: "en continu" },
  { match: /^\/api\/candles/, label: "Bougies", source: "CNBC, Kraken, Binance", rhythm: "en continu" },
  { match: /^\/api\/heatmap/, label: "Performances et force des devises", source: "Calculées sur les cours", rhythm: "en continu" },
  { match: /^\/api\/trump/, label: "Posts et titres sur Trump", source: "Truth Social, Google News", rhythm: "chaque minute" },
  { match: /^\/api\/news/, label: "Actualités économiques", source: "Google News, presse française", rhythm: "toutes les 3 minutes" },
  { match: /^\/api\/agenda/, label: "Agenda du président", source: "Factba.se", rhythm: "plusieurs fois par jour" },
  { match: /^\/api\/calendar/, label: "Calendrier économique", source: "ForexFactory", rhythm: "plusieurs fois par heure" },
  { match: /^\/api\/macro\/world/, label: "Chiffres par pays", source: "OCDE, Eurostat, BRI, Fed de New York", rhythm: "à chaque publication" },
  { match: /^\/api\/macro/, label: "Statistiques américaines", source: "BLS, BEA, Fed de New York", rhythm: "à chaque publication" },
  { match: /^\/api\/cot/, label: "Positions des fonds", source: "CFTC", rhythm: "le mercredi et le vendredi, 15 h 30 à New York" },
  { match: /^\/api\/options/, label: "Options", source: "Deribit, CBOE, Nasdaq", rhythm: "chaque minute" },
  { match: /^\/api\/seasonality/, label: "Saisonnalité", source: "Calculée sur l'historique des cours", rhythm: "chaque jour" },
];

const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
let snapshot: Entry[] = [];
const emit = () => { snapshot = [...entries.values()].filter((e) => e.users > 0).map((e) => ({ ...e })); listeners.forEach((f) => f()); };
const entry = (url: string) => {
  let e = entries.get(url);
  if (!e) entries.set(url, (e = { url, users: 0, refresh: 0, since: Date.now(), at: null, error: null }));
  return e;
};

export function watchFeed(url: string, refresh: number) {
  const e = entry(url);
  if (!e.users) e.since = Date.now();
  e.users++;
  e.refresh = refresh;
  emit();
  return () => { e.users--; emit(); };
}
export function feedOk(url: string) { const e = entry(url); e.at = Date.now(); e.error = null; emit(); }
export function feedFailed(url: string, message: string) { entry(url).error = message; emit(); }

export type FeedState = "live" | "late" | "down" | "wait";
export interface FeedStatus { label: string; source: string; rhythm: string; at: number | null; state: FeedState }

function stateOf(e: Entry, now: number): FeedState {
  if (e.error) return e.at ? "late" : "down";
  if (!e.at) return now - e.since > 20_000 ? "down" : "wait";
  // En retard après trois actualisations manquées (l'onglet en arrière-plan ne s'actualise pas)
  return e.refresh && now - e.at > Math.max(30_000, e.refresh * 3000) ? "late" : "live";
}

const RANK: FeedState[] = ["live", "wait", "late", "down"];
const EMPTY: Entry[] = [];

/** Une ligne par source utilisée sur la page, la moins bonne réponse l'emporte. */
export function useFeeds(): FeedStatus[] {
  const list = useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f); }; }, () => snapshot, () => EMPTY);
  const now = Date.now();
  return CATALOG.flatMap((c, i) => {
    const mine = list.filter((e) => CATALOG.findIndex((x) => x.match.test(e.url)) === i);
    if (!mine.length) return [];
    const state = mine.map((e) => stateOf(e, now)).sort((a, b) => RANK.indexOf(b) - RANK.indexOf(a))[0];
    const at = mine.reduce<number | null>((m, e) => (e.at && (!m || e.at > m) ? e.at : m), null);
    return [{ label: c.label, source: c.source, rhythm: c.rhythm, at, state }];
  });
}
