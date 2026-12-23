import { cached, fetchJson, fetchText } from "../http";
import { parseFeed, type FeedItem } from "./rss";

// Suivi des déclarations de Donald Trump et des actualités qui font bouger les marchés.
// Sources publiques et gratuites : archive RSS des posts Truth Social, Google News, agenda public Factba.se.

export interface Theme { id: string; label: string; keywords: RegExp; assets: { id: string; dir: 1 | -1 }[]; weight: number }

// dir : effet "typique" observé si la nouvelle est un durcissement (ex : droits de douane => or ↑, indices ↓)
export const THEMES: Theme[] = [
  { id: "tariffs", label: "Droits de douane", weight: 30, keywords: /\b(tariff|tariffs|duties|trade war|trade deal|import tax|reciprocal)\b/i,
    assets: [{ id: "SPX", dir: -1 }, { id: "XAUUSD", dir: 1 }, { id: "USDCAD", dir: 1 }, { id: "DXY", dir: 1 }] },
  { id: "china", label: "Chine", weight: 20, keywords: /\b(china|chinese|beijing|xi jinping|xi)\b/i,
    assets: [{ id: "NDX", dir: -1 }, { id: "COPPER", dir: -1 }, { id: "AUDUSD", dir: -1 }] },
  { id: "fed", label: "Fed & taux", weight: 25, keywords: /\b(fed|federal reserve|powell|interest rate|rates|rate cut|warsh|hassett)\b/i,
    assets: [{ id: "DXY", dir: -1 }, { id: "XAUUSD", dir: 1 }, { id: "US10Y", dir: -1 }, { id: "NDX", dir: 1 }] },
  { id: "energy", label: "Pétrole & énergie", weight: 20, keywords: /\b(oil|opec|drill|gasoline|energy|saudi|iran|venezuela|pipeline|lng)\b/i,
    assets: [{ id: "WTI", dir: 1 }, { id: "USDCAD", dir: -1 }] },
  { id: "crypto", label: "Crypto", weight: 15, keywords: /\b(bitcoin|crypto|btc|stablecoin|digital asset|strategic reserve)\b/i,
    assets: [{ id: "BTCUSD", dir: 1 }, { id: "ETHUSD", dir: 1 }] },
  { id: "geopolitics", label: "Géopolitique", weight: 25, keywords: /\b(war|russia|putin|ukraine|israel|gaza|missile|military|strike|nato|sanction|sanctions|north korea)\b/i,
    assets: [{ id: "XAUUSD", dir: 1 }, { id: "WTI", dir: 1 }, { id: "SPX", dir: -1 }, { id: "USDJPY", dir: -1 }] },
  { id: "dollar", label: "Dollar & dette", weight: 15, keywords: /\b(dollar|debt|deficit|treasury|bonds|budget|shutdown|debt ceiling)\b/i,
    assets: [{ id: "DXY", dir: -1 }, { id: "US10Y", dir: 1 }, { id: "XAUUSD", dir: 1 }] },
  { id: "stocks", label: "Bourse & entreprises", weight: 15, keywords: /\b(stock market|dow|nasdaq|s&p|stocks|apple|tesla|nvidia|intel|chips|semiconductor)\b/i,
    assets: [{ id: "SPX", dir: 1 }, { id: "NDX", dir: 1 }] },
  { id: "europe", label: "Europe", weight: 15, keywords: /\b(europe|european union|\beu\b|germany|france|brussels)\b/i,
    assets: [{ id: "EURUSD", dir: -1 }, { id: "DAX", dir: -1 }] },
  { id: "taxes", label: "Fiscalité & relance", weight: 10, keywords: /\b(tax cut|taxes|stimulus|big beautiful bill|irs|rebate)\b/i,
    assets: [{ id: "SPX", dir: 1 }, { id: "US10Y", dir: 1 }] },
];

const URGENT = /\b(immediately|effective|today|tonight|announce|announcing|executive order|signed|will impose|breaking|massive|100%|50%|25%)\b/i;

export interface TrumpItem {
  id: string;
  kind: "post" | "news";
  title: string;
  text: string;
  link: string;
  date: string;
  source: string;
  themes: { id: string; label: string }[];
  assets: { id: string; dir: 1 | -1 }[];
  score: number; // 0-100 : potentiel d'impact marché
  level: "Élevé" | "Modéré" | "Faible";
}

export function analyze(text: string) {
  const themes = THEMES.filter((t) => t.keywords.test(text));
  let score = themes.reduce((s, t) => s + t.weight, 0);
  // Le ton n'ajoute de l'impact que si le sujet touche un marché : une nomination n'est pas un titre de marché
  if (themes.length && URGENT.test(text)) score += 20;
  if (themes.length && /[A-Z]{6,}/.test(text)) score += 5; // posts en majuscules
  score = Math.min(100, score);
  const assets = new Map<string, 1 | -1>();
  for (const t of themes) for (const a of t.assets) if (!assets.has(a.id)) assets.set(a.id, a.dir);
  return {
    themes: themes.map((t) => ({ id: t.id, label: t.label })),
    assets: [...assets].map(([id, dir]) => ({ id, dir })),
    score,
    level: (score >= 50 ? "Élevé" : score >= 25 ? "Modéré" : "Faible") as TrumpItem["level"],
  };
}

const POSTS_FEED = "https://trumpstruth.org/feed";
const NEWS_QUERY =
  "https://news.google.com/rss/search?hl=en-US&gl=US&ceid=US:en&q=" +
  encodeURIComponent("Trump (tariff OR tariffs OR Fed OR Powell OR China OR oil OR bitcoin OR sanctions OR markets) when:3d");

/** Texte utile d'un post : sans liens, mentions d'image, citations vides ni signature. */
export const cleanPost = (s: string) => s
  .replace(/https?:\/\/\s*\S+(\s+\S*\/\S*)*/g, " ")
  .replace(/\bQuoted Donald J\. Trump\b/g, " ").replace(/\bView (image|video)\b/gi, " ")
  .replace(/^\s*RT\s*(:|@ ?\w+)\s*/i, "")
  .replace(/\s*(\bPresident\s+)?(DONALD J\. TRUMP|\bDJT\b)\s*$/, "")
  .replace(/\s+/g, " ").replace(/[\s:]+$/, "").trim();

function toItem(it: FeedItem, kind: TrumpItem["kind"], fallbackSource: string): TrumpItem {
  // Google News met la source à la fin du titre : "Titre - Reuters"
  let title = it.title;
  let source = it.source || fallbackSource;
  if (kind === "news") {
    const m = title.match(/^(.*) - ([^-]+)$/);
    if (m) { title = m[1]; source = it.source || m[2].trim(); }
  }
  const text = kind === "post" ? cleanPost(it.description || it.title) : title;
  const a = analyze(kind === "post" ? text : `${title} ${it.description}`);
  return {
    id: `${kind}:${it.link || it.title}`,
    kind,
    title: kind === "post" ? (text.length > 220 ? text.slice(0, text.lastIndexOf(" ", 217)) + "…" : text) : title,
    text: kind === "post" ? text : it.description && it.description !== title ? it.description : "",
    link: it.link,
    date: it.date,
    source,
    ...a,
  };
}

export async function getTrumpFeed(): Promise<{ items: TrumpItem[]; media: number; errors: string[] }> {
  return cached("trump:feed", 120, async () => {
    const errors: string[] = [];
    const [posts, news] = await Promise.all([
      fetchText(POSTS_FEED, 120).then(parseFeed).catch((e) => (errors.push(`Posts Truth Social : ${e.message}`), [] as FeedItem[])),
      fetchText(NEWS_QUERY, 300).then(parseFeed).catch((e) => (errors.push(`Actualités : ${e.message}`), [] as FeedItem[])),
    ]);
    // Une image ou une vidéo sans texte n'apprend rien au marché : on les compte, on ne les liste pas
    const all = posts.map((p) => toItem(p, "post", "Truth Social"));
    const seen = new Set<string>();
    const written = all.filter((p) => { const k = p.text.slice(0, 80).toLowerCase(); return p.text.length > 12 && !seen.has(k) && seen.add(k); });
    const items = [
      ...written,
      ...news.slice(0, 60).map((n) => toItem(n, "news", "Google News")),
    ].sort((a, b) => b.date.localeCompare(a.date));
    if (!items.length && errors.length) throw new Error(errors.join(" · "));
    return { items, media: all.length - written.length, errors };
  });
}

export interface AgendaItem { date: string; time?: string; type: string; details: string; location?: string }

// Agenda public de la Maison Blanche compilé par Factba.se (best-effort : la source peut changer de format).
export async function getAgenda(): Promise<AgendaItem[]> {
  return cached("trump:agenda", 1800, async () => {
    const rows = await fetchJson<Array<Record<string, string>>>("https://media-cdn.factba.se/rss/json/trump/calendar-full.json", 1800);
    const today = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
    return rows
      .filter((r) => (r.date || "") >= today)
      .slice(0, 40)
      .map((r) => ({ date: r.date, time: r.time_formatted || r.time || undefined, type: r.type || "", details: r.details || "", location: r.location || undefined }))
      .sort((a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")));
  });
}
