// Rythme du rapport COT de la CFTC. Depuis le 16 décembre 2026 il sort deux fois par semaine, à 15 h 30
// à New York : le mercredi (positions du lundi) et le vendredi (positions du mercredi). Avant cette date,
// un seul rapport par semaine, arrêté le mardi. Les comparaisons se font donc sur des dates, jamais sur
// un nombre de rapports.

const DAY = 864e5;
const ms = (d: string) => Date.parse(`${d.slice(0, 10)}T00:00:00Z`);

/** Calendrier officiel des publications (cftc.gov, ReleaseSchedule), jours fériés compris. */
const RELEASES = [
  "2026-12-23", "2026-12-30",
  ...Object.entries({
    "01": "04 06 08 13 15 20 22 27 29", "02": "03 05 10 12 17 19 24 26", "03": "03 05 10 12 17 19 24 26 31",
    "04": "02 07 09 14 16 21 23 28 30", "05": "05 07 12 14 19 21 26 28", "06": "02 04 09 11 16 21 23 25 30",
    "07": "02 07 09 14 16 21 23 28 30", "08": "04 06 11 13 18 20 25 27", "09": "01 03 08 10 15 17 22 24 29",
    "10": "01 06 08 13 15 20 22 27 29", "11": "03 05 10 15 17 19 24 29", "12": "01 03 08 10 15 17 22 27 29",
  }).sort(([a], [b]) => a.localeCompare(b)).flatMap(([m, days]) => days.split(" ").map((d) => `2027-${m}-${d}`)),
];

/** 15 h 30 à New York ce jour-là, heure d'été ou d'hiver */
function at1530(day: string) {
  const noon = new Date(`${day}T12:00:00Z`);
  const ny = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hour12: false }).format(noon));
  return Date.parse(`${day}T15:30:00Z`) + (12 - ny) * 36e5;
}

/** Prochaine publication, ou null au-delà du calendrier connu. */
export function nextCotRelease(now = Date.now()): string | null {
  for (const d of RELEASES) {
    if (ms(d) < now - 2 * DAY) continue;
    const t = at1530(d);
    if (t > now) return new Date(t).toISOString();
  }
  return null;
}

/** Durée de cache en secondes : deux minutes dans les trois heures qui suivent une publication, et jamais au-delà de la suivante. */
export function cotTtl(now = Date.now()) {
  if (RELEASES.some((d) => { const age = now - at1530(d); return age >= 0 && age < 3 * 36e5; })) return 120;
  const next = nextCotRelease(now);
  return next ? Math.max(60, Math.min(3600, (Date.parse(next) - now) / 1000 + 30)) : 3600;
}

/** Points d'une série situés dans les `days` jours qui précèdent le dernier, lui compris. */
export function since<T extends { date: string }>(h: T[], days: number): T[] {
  if (!h.length) return h;
  const from = ms(h.at(-1)!.date) - days * DAY;
  return h.filter((x) => ms(x.date) >= from);
}

/** Un point par semaine en remontant depuis le dernier rapport : à chaque pas, le rapport le plus proche de sept jours plus tôt. */
export function weekly<T extends { date: string }>(h: T[]): T[] {
  const out: T[] = [];
  let i = h.length - 1;
  while (i >= 0) {
    out.push(h[i]);
    const goal = ms(h[i].date) - 7 * DAY;
    let k = i - 1;
    while (k > 0 && Math.abs(ms(h[k - 1].date) - goal) <= Math.abs(ms(h[k].date) - goal)) k--;
    i = k;
  }
  return out.reverse();
}

export const YEARS_3 = 3 * 365;
