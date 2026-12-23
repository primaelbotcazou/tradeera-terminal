import { fmtStat } from "../format";
import { cached, fetchJson } from "../http";

// Calendrier économique de la semaine (flux public ForexFactory / Fair Economy, sans clé, mis à jour plusieurs fois par heure).
export interface CalEvent {
  id: string;
  title: string;
  currency: string;
  date: string; // ISO
  impact: "High" | "Medium" | "Low" | "Holiday";
  forecast: string;
  previous: string;
  actual?: string;
  /** Date officielle ajoutée au-delà du flux : pas encore de prévision */
  official?: boolean;
}

interface FFRow { title: string; country: string; date: string; impact: CalEvent["impact"]; forecast: string; previous: string; actual?: string }

const FEEDS = [
  "https://nfs.faireconomy.media/ff_calendar_thisweek.json",
  "https://nfs.faireconomy.media/ff_calendar_nextweek.json",
];

export async function getCalendar(): Promise<CalEvent[]> {
  return cached("cal:ff", 600, async () => {
    const results = await Promise.allSettled(FEEDS.map((u) => fetchJson<FFRow[]>(u, 600)));
    const rows = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
    if (!rows.length) {
      const err = results.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
      throw err?.reason || new Error("Calendrier indisponible");
    }
    const seen = new Set<string>();
    return rows
      .map((r) => ({
        id: `${r.date}-${r.country}-${r.title}`,
        title: r.title,
        currency: r.country,
        date: new Date(r.date).toISOString(),
        impact: r.impact,
        forecast: fmtStat(r.forecast || ""),
        previous: fmtStat(r.previous || ""),
        actual: r.actual ? fmtStat(r.actual) : undefined,
      }))
      .filter((e) => (seen.has(e.id) ? false : (seen.add(e.id), true)))
      .sort((a, b) => a.date.localeCompare(b.date));
  });
}
