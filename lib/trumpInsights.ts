// Analyses du Trump Monitor calculées côté navigateur à partir du fil et de l'agenda :
// heure réelle des événements, type d'événement, risque du jour (méthode affichée),
// lecture marché sur les marchés Olinvest (or, Nasdaq, EUR/USD) et repérage des doublons.

export interface AgendaRaw { date: string; time?: string; type: string; details: string; location?: string }
export interface FeedRaw {
  id: string; kind: "post" | "news"; title: string; text: string; link: string; date: string; source: string;
  themes: { id: string; label: string }[]; assets: { id: string; dir: 1 | -1 }[]; score: number; level: "Élevé" | "Modéré" | "Faible";
}

// --- Agenda --------------------------------------------------------------------------------

export type EventKind = "remarks" | "signing" | "diplomacy" | "briefing" | "travel" | "golf" | "internal" | "other";

export const EVENT_META: Record<EventKind, { label: string; tone: "up" | "down" | "gold" | "blue" | "violet" | "neutral"; key: boolean }> = {
  remarks: { label: "Discours", tone: "gold", key: true },
  signing: { label: "Signature", tone: "violet", key: true },
  diplomacy: { label: "Diplomatie", tone: "blue", key: true },
  briefing: { label: "Briefing", tone: "down", key: true },
  travel: { label: "Déplacement", tone: "neutral", key: false },
  golf: { label: "Golf", tone: "up", key: false },
  internal: { label: "Interne", tone: "neutral", key: false },
  other: { label: "Agenda", tone: "neutral", key: false },
};

export interface AgendaEvent extends AgendaRaw {
  kind: EventKind;
  filmed: boolean;
  /** Instant UTC (ms) si l'heure est connue */
  at: number | null;
  id: string;
}

/** Décalage (minutes) de New York par rapport à UTC à un instant donné (gère l'heure d'été). */
function nyOffset(d: Date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(d).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute);
  return Math.round((asUtc - d.getTime()) / 60000);
}

/** "1:57 PM" à New York le 2026-12-13 -> instant UTC en ms. */
export function nyToUtc(date: string, time?: string): number | null {
  const m = time?.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return null;
  let h = Number(m[1]) % 12;
  if (/pm/i.test(m[3])) h += 12;
  const naive = Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), h, Number(m[2]));
  return naive - nyOffset(new Date(naive + 5 * 3600e3)) * 60e3;
}

function classify(e: AgendaRaw): EventKind {
  const t = e.details.toLowerCase();
  if (/golf/.test(t) || /golf/i.test(e.location || "")) return "golf";
  if (/\bsigns?\b|signing|executive order|proclamation|memorandum/.test(t)) return "signing";
  if (/bilateral|meets? with|prime minister|chancellor|king|president of|summit|leaders|g20|g7|nato|delegation|ambassador/.test(t)) return "diplomacy";
  if (/remarks|speech|address|speaks|rally|interview|town hall|press conference|delivers/.test(t)) return "remarks";
  if (/briefing|press gaggle|gaggle|q&a|press availability/.test(t)) return "briefing";
  if (/departs|arrives|en route|travel|motorcade|marine one|air force one/.test(t)) return "travel";
  if (/executive time|lunch|dinner|call time|policy time|no public events|intelligence/.test(t)) return "internal";
  return "other";
}

export function enrichAgenda(rows: AgendaRaw[]): AgendaEvent[] {
  return rows.map((r, i) => {
    const kind = classify(r);
    const filmed = /open press|pool spray|on camera|livestream|live stream|press conference|remarks|rally|interview|gaggle/i.test(r.details) || kind === "remarks";
    return { ...r, kind, filmed, at: nyToUtc(r.date, r.time), id: `${r.date}-${i}` };
  }).sort((a, b) => (a.date === b.date ? (a.at ?? 0) - (b.at ?? 0) : a.date.localeCompare(b.date)));
}

/** Date (AAAA-MM-JJ) d'un instant dans un fuseau : une apparition de 22 h à New York tombe le lendemain à Paris. */
export function dateIn(tz: string, ms = Date.now()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(ms);
}

// --- Risque du jour ------------------------------------------------------------------------

export interface RiskPart { label: string; points: number }
export interface DayRisk { score: number; level: "Faible" | "Moyen" | "Élevé"; parts: RiskPart[] }

const MARKET_WORDS = /\b(tariff|tariffs|china|chinese|fed|powell|trade|rates?)\b/i;

/** Risque de titres pour les prochaines 24 h, transparent : points par apparition prévue et par titre à fort impact récent. */
export function dayRisk(agenda: AgendaEvent[], feed: FeedRaw[]): DayRisk {
  const now = Date.now(), today = agenda.filter((e) => e.at != null && e.at > now && e.at < now + 24 * 3600e3);
  const parts: RiskPart[] = [];
  const add = (label: string, n: number, each: number, cap: number) => { if (n > 0) parts.push({ label: `${label} × ${n}`, points: Math.min(cap, n * each) }); };
  add("Apparitions filmées", today.filter((e) => e.filmed).length, 12, 36);
  add("Signatures", today.filter((e) => e.kind === "signing").length, 12, 24);
  add("Rencontres diplomatiques", today.filter((e) => e.kind === "diplomacy").length, 10, 20);
  const since = Date.now() - 24 * 3600e3;
  const recent = feed.filter((f) => new Date(f.date).getTime() >= since);
  add("Titres à fort impact (24 h)", recent.filter((f) => f.score >= 50).length, 4, 24);
  const postsMarket = recent.filter((f) => f.kind === "post" && MARKET_WORDS.test(`${f.title} ${f.text}`)).length;
  add("Posts sur tarifs, Chine, Fed ou commerce", postsMarket, 8, 16);
  const score = Math.min(100, parts.reduce((s, p) => s + p.points, 0));
  return { score, level: score >= 55 ? "Élevé" : score >= 25 ? "Moyen" : "Faible", parts };
}

// --- Lecture marché (or, Nasdaq, EUR/USD) --------------------------------------------------

export interface MarketRead { catalyst: boolean; gold: number; nasdaq: number; eurusd: number; sentence: string }

const word = (d: number, name: string) => (d > 0 ? `haussier pour ${name}` : `baissier pour ${name}`);

export function marketRead(it: FeedRaw): MarketRead {
  const dir = (id: string) => it.assets.find((a) => a.id === id)?.dir ?? 0;
  const gold = dir("XAUUSD");
  const nasdaq = dir("NDX") || dir("SPX");
  const eurusd = dir("EURUSD") || -dir("DXY");
  const catalyst = it.score >= 40 && (gold !== 0 || nasdaq !== 0 || eurusd !== 0);
  const moves = [gold && word(gold, "l'or"), nasdaq && word(nasdaq, "le Nasdaq"), eurusd && word(eurusd, "l'EUR/USD")].filter(Boolean) as string[];
  let sentence: string;
  if (!moves.length) sentence = "Bruit de fond : pas d'effet direct attendu sur l'or, le Nasdaq ou l'EUR/USD.";
  else if (!catalyst) sentence = `Effet limité, plutôt ${moves.join(", ")}.`;
  else sentence = `Catalyseur possible : ${moves.join(", ")}.`;
  return { catalyst, gold, nasdaq, eurusd, sentence: sentence.charAt(0).toUpperCase() + sentence.slice(1) };
}

// --- Doublons -------------------------------------------------------------------------------

const STOP = new Set("the a an of to in on for and or with at by from as is are be after over says said trump trump's president us u.s. new amid".split(" "));
const tokens = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)));

export interface FeedGroup { main: FeedRaw; repeats: FeedRaw[] }

/** Regroupe les actualités qui racontent la même histoire (titres proches à moins de 48 h). */
export function groupDuplicates(items: FeedRaw[]): FeedGroup[] {
  const groups: (FeedGroup & { tk: Set<string>; t: number })[] = [];
  for (const it of items) {
    const tk = tokens(it.title);
    const t = new Date(it.date).getTime();
    const g = it.kind === "news" && tk.size >= 3 ? groups.find((g) => {
      if (g.main.kind !== "news" || Math.abs(g.t - t) > 48 * 3600e3) return false;
      let inter = 0;
      for (const w of tk) if (g.tk.has(w)) inter++;
      return inter / Math.min(tk.size, g.tk.size) >= 0.6;
    }) : undefined;
    if (g) g.repeats.push(it);
    else groups.push({ main: it, repeats: [], tk, t });
  }
  return groups.map(({ main, repeats }) => ({ main, repeats }));
}

// --- Formats --------------------------------------------------------------------------------

export function fmtClock(ms: number, tz: "Europe/Paris" | "America/New_York") {
  return new Date(ms).toLocaleTimeString("fr-FR", { timeZone: tz, hour: "2-digit", minute: "2-digit" });
}

export function untilLabel(ms: number) {
  const s = Math.round((ms - Date.now()) / 1000);
  if (s <= 0) return "en cours ou passé";
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `dans ${h} h ${String(m).padStart(2, "0")}` : `dans ${m} min`;
}
