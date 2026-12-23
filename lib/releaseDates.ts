// Dates officielles de publication des statistiques US, relevées sur les calendriers et archives
// du BLS (CPI, emploi) et du BEA (PCE, PIB première estimation). Clé : mois ou trimestre de référence.
// Les périodes absentes n'ont pas été publiées (fermeture administrative d'octobre 2025) ou sont estimées.

const CPI = `2023-01 2023-02-14|2023-02 2023-03-14|2023-03 2023-04-12|2023-04 2023-05-10|2023-05 2023-06-13|2023-06 2023-07-12|2023-07 2023-08-10|2023-08 2023-09-13|2023-09 2023-10-12|2023-10 2023-11-14|2023-11 2023-12-12|2023-12 2024-01-11
|2024-01 2024-02-13|2024-02 2024-03-12|2024-03 2024-04-10|2024-04 2024-05-15|2024-05 2024-06-12|2024-06 2024-07-11|2024-07 2024-08-14|2024-08 2024-09-11|2024-09 2024-10-10|2024-10 2024-11-13|2024-11 2024-12-11|2024-12 2025-01-15
|2025-01 2025-02-12|2025-02 2025-03-12|2025-03 2025-04-10|2025-04 2025-05-13|2025-05 2025-06-11|2025-06 2025-07-15|2025-07 2025-08-12|2025-08 2025-09-11|2025-09 2025-10-24|2025-11 2025-12-18|2025-12 2026-01-13
|2026-01 2026-02-13|2026-02 2026-03-11|2026-03 2026-04-10|2026-04 2026-05-12|2026-05 2026-06-10|2026-06 2026-07-14|2026-07 2026-08-12|2026-08 2026-09-11|2026-09 2026-10-14|2026-10 2026-11-10|2026-11 2026-12-10|2026-12 2027-01-13
|2027-01 2027-02-11|2027-02 2027-03-10|2027-03 2027-04-13|2027-04 2027-05-12|2027-05 2027-06-10|2027-06 2027-07-14|2027-07 2027-08-11|2027-08 2027-09-14|2027-09 2027-10-14|2027-10 2027-11-10|2027-11 2027-12-10`;

const JOBS = `2023-01 2023-02-03|2023-02 2023-03-10|2023-03 2023-04-07|2023-04 2023-05-05|2023-05 2023-06-02|2023-06 2023-07-07|2023-07 2023-08-04|2023-08 2023-09-01|2023-09 2023-10-06|2023-10 2023-11-03|2023-11 2023-12-08|2023-12 2024-01-05
|2024-01 2024-02-02|2024-02 2024-03-08|2024-03 2024-04-05|2024-04 2024-05-03|2024-05 2024-06-07|2024-06 2024-07-05|2024-07 2024-08-02|2024-08 2024-09-06|2024-09 2024-10-04|2024-10 2024-11-01|2024-11 2024-12-06|2024-12 2025-01-10
|2025-01 2025-02-07|2025-02 2025-03-07|2025-03 2025-04-04|2025-04 2025-05-02|2025-05 2025-06-06|2025-06 2025-07-03|2025-07 2025-08-01|2025-08 2025-09-05|2025-09 2025-11-20|2025-11 2025-12-16|2025-12 2026-01-09
|2026-01 2026-02-11|2026-02 2026-03-06|2026-03 2026-04-03|2026-04 2026-05-08|2026-05 2026-06-05|2026-06 2026-07-02|2026-07 2026-08-07|2026-08 2026-09-04|2026-09 2026-10-02|2026-10 2026-11-06|2026-11 2026-12-04|2026-12 2027-01-08
|2027-01 2027-02-05|2027-02 2027-03-05|2027-03 2027-04-02|2027-04 2027-05-07|2027-05 2027-06-04|2027-06 2027-07-02|2027-07 2027-08-06|2027-08 2027-09-03|2027-09 2027-10-08|2027-10 2027-11-05|2027-11 2027-12-03`;

const PCE = `2025-08 2025-09-26|2025-09 2025-12-05|2025-10 2026-01-22|2025-11 2026-01-22|2025-12 2026-02-20
|2026-01 2026-03-13|2026-02 2026-04-09|2026-03 2026-04-30|2026-04 2026-05-28|2026-05 2026-06-25|2026-06 2026-07-30|2026-07 2026-08-26|2026-08 2026-09-30|2026-09 2026-10-29|2026-10 2026-11-25|2026-11 2026-12-23|2026-12 2027-01-28
|2027-01 2027-02-25|2027-02 2027-03-31|2027-03 2027-04-29|2027-04 2027-05-27|2027-05 2027-06-25|2027-06 2027-07-29|2027-07 2027-08-25|2027-08 2027-09-30|2027-09 2027-10-28|2027-10 2027-11-24|2027-11 2027-12-22`;

const GDP = `2025-07 2025-12-23|2025-10 2026-02-20|2026-01 2026-04-30|2026-04 2026-07-30|2026-07 2026-10-29|2026-10 2027-01-28`;

const parse = (s: string) => new Map(s.replace(/\n/g, "").split("|").map((x) => x.trim().split(" ") as [string, string]));
const TABLE: Record<string, Map<string, string>> = { CPI: parse(CPI), NFP: parse(JOBS), UNRATE: parse(JOBS), PCE: parse(PCE), GDP: parse(GDP) };

/** Date officielle de publication, ou undefined si elle n'est pas dans le relevé. */
export const officialRelease = (kind: string, period: string) => TABLE[kind]?.get(period.slice(0, 7));

/** Durée de cache d'une statistique : normale en temps ordinaire, courte dans les heures qui suivent
 *  une publication officielle (8 h 30 à New York), pour que le nouveau chiffre arrive vite. */
export function releaseTtl(normal: number, hot: number, now = new Date()) {
  const day = now.toISOString().slice(0, 10), h = now.getUTCHours() + now.getUTCMinutes() / 60;
  return h >= 12.5 && h < 17 && Object.values(TABLE).some((m) => [...m.values()].includes(day)) ? hot : normal;
}

// Décisions de politique monétaire 2027, relevées sur les calendriers officiels : Fed (communiqué du 12 novembre 2026,
// pas de décision à la réunion d'octobre, consacrée à la stratégie), BCE, Banque d'Angleterre, Banque du Japon.
const FED = "2027-01-27 2027-03-17 2027-04-28 2027-06-09 2027-07-28 2027-09-15 2027-11-17";
const ECB = "2027-02-04 2027-03-18 2027-04-29 2027-06-10 2027-07-22 2027-09-09 2027-10-28 2027-12-16";
const BOE = "2027-02-04 2027-03-18 2027-04-29 2027-06-17 2027-07-29 2027-09-16 2027-11-04 2027-12-16";
const BOJ = "2027-01-22 2027-03-18 2027-04-28 2027-06-11 2027-07-22 2027-09-22 2027-10-29 2027-12-17";

/** Heure locale d'une place, en date ISO (heure d'été comprise) */
function zoned(day: string, hh: number, mm: number, timeZone: string) {
  const guess = Date.parse(`${day}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00Z`);
  const local = Date.parse(`${new Date(guess).toLocaleString("sv-SE", { timeZone }).replace(" ", "T")}Z`);
  return new Date(guess - (local - guess)).toISOString();
}

export interface OfficialDate { title: string; currency: string; date: string; kind?: string }

const NY = "America/New_York";
const dates = (s: string) => s.split(" ");
const OFFICIAL: OfficialDate[] = [
  ...[...TABLE.CPI.values()].map((d) => ({ title: "CPI y/y", currency: "USD", date: zoned(d, 8, 30, NY), kind: "CPI" })),
  ...[...TABLE.NFP.values()].flatMap((d) => [
    { title: "Non-Farm Employment Change", currency: "USD", date: zoned(d, 8, 30, NY), kind: "NFP" },
    { title: "Unemployment Rate", currency: "USD", date: zoned(d, 8, 30, NY), kind: "UNRATE" },
  ]),
  ...[...TABLE.PCE.values()].map((d) => ({ title: "Core PCE Price Index y/y", currency: "USD", date: zoned(d, 8, 30, NY), kind: "PCE" })),
  ...[...TABLE.GDP.values()].map((d) => ({ title: "Advance GDP q/q", currency: "USD", date: zoned(d, 8, 30, NY), kind: "GDP" })),
  ...dates(FED).map((d) => ({ title: "Federal Funds Rate", currency: "USD", date: zoned(d, 14, 0, NY), kind: "FED" })),
  ...dates(ECB).map((d) => ({ title: "Main Refinancing Rate", currency: "EUR", date: zoned(d, 14, 15, "Europe/Berlin") })),
  ...dates(BOE).map((d) => ({ title: "Official Bank Rate", currency: "GBP", date: zoned(d, 12, 0, "Europe/London") })),
  // Pas d'heure fixe : la décision tombe en général vers midi à Tokyo
  ...dates(BOJ).map((d) => ({ title: "BOJ Policy Rate, heure indicative", currency: "JPY", date: zoned(d, 12, 0, "Asia/Tokyo") })),
];

/** Grands rendez-vous dont la date est déjà officielle, entre deux instants */
export const officialBetween = (from: number, to: number) =>
  OFFICIAL.filter((o) => { const t = Date.parse(o.date); return t > from && t <= to; }).sort((a, b) => a.date.localeCompare(b.date));
