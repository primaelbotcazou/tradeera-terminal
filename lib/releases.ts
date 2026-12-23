// Lien entre le calendrier économique et les indicateurs américains suivis dans Macro Pulse.
import type { Candle } from "@/components/charts/PriceChart";

export type Kind = "CPI" | "NFP" | "UNRATE" | "PCE" | "GDP" | "FED";
export interface Release { kind: Kind; label: string; date: string; period: string; value: number; previous: number | null; display: string; prevDisplay: string; tone: "hawkish" | "dovish" | "neutral"; estimatedDate: boolean }

const SAME: [RegExp, Kind][] = [
  [/^CPI (m\/m|y\/y)$/i, "CPI"], [/Non-Farm Employment Change/i, "NFP"], [/^Unemployment Rate$/i, "UNRATE"],
  [/Core PCE Price Index/i, "PCE"], [/GDP q\/q/i, "GDP"], [/Federal Funds Rate/i, "FED"],
];

/** Indicateur suivi qui correspond à une ligne du calendrier */
export const kindOf = (e: { currency: string; title: string }) => (e.currency === "USD" ? SAME.find(([re]) => re.test(e.title))?.[1] : undefined);

/** Le calendrier gratuit ne donne pas les chiffres publiés : on reprend ceux de la source officielle,
 *  quand l'indicateur est le même, dans la même unité (jamais une variation annuelle sur une ligne mensuelle). */
export function withActuals<E extends { currency: string; title: string; date: string; actual?: string }>(events: E[], releases: Release[], now = Date.now()): E[] {
  return events.map((e) => {
    if (e.actual || Date.parse(e.date) > now || /m\/m/i.test(e.title)) return e;
    const kind = kindOf(e), day = e.date.slice(0, 10);
    // La Fed annonce la veille de l'entrée en vigueur du taux
    const r = kind && releases.find((x) => x.kind === kind && !x.estimatedDate && Math.abs(Date.parse(x.date) - Date.parse(day)) <= (kind === "FED" ? 864e5 : 0));
    return r ? { ...e, actual: r.display } : e;
  });
}

/** Ordre d'une liste d'annonces : par heure, et à la même minute d'abord les devises de l'actif suivi, puis le dollar, puis le reste */
export const byRelease = (ccys: string[]) => {
  const order = (c: string) => (ccys.includes(c) ? ccys.indexOf(c) : c === "USD" ? 8 : 9);
  return <E extends { currency: string; date: string }>(a: E, b: E) => a.date.localeCompare(b.date) || order(a.currency) - order(b.currency);
};

export function nextRelease<E extends { currency: string; date: string; impact: string }>(events: E[], ccys: string[], now = Date.now()): { next: E; others: number } | null {
  const ahead = events.filter((e) => e.impact === "High" && Date.parse(e.date) > now).sort(byRelease(ccys));
  return ahead.length ? { next: ahead[0], others: ahead.filter((e) => e.date === ahead[0].date).length - 1 } : null;
}

/** Variation de l'actif le jour d'une publication, puis cinq séances plus tard, sur bougies journalières */
export function dayReaction(candles: Candle[], date: string) {
  const t = Date.parse(`${date}T23:59:59Z`) / 1000;
  let i = -1;
  for (let k = 0; k < candles.length && candles[k].time <= t; k++) i = k;
  if (i < 1) return null;
  const base = candles[i - 1].close;
  return { day: (candles[i].close / base - 1) * 100, week: candles[i + 5] ? (candles[i + 5].close / base - 1) * 100 : null };
}

/** Amplitude moyenne d'une journée ordinaire, en % */
export function ordinaryDay(candles: Candle[]) {
  if (candles.length < 30) return null;
  let sum = 0;
  for (let i = 1; i < candles.length; i++) sum += Math.abs(candles[i].close / candles[i - 1].close - 1) * 100;
  return sum / (candles.length - 1);
}
