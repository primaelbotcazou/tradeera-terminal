"use client";
// Annonces économiques à fort impact (« 3 étoiles ») posées sur le graphique Vela
// sous forme d'étiquettes, filtrées selon les devises de l'actif affiché.
// Sources : calendrier de la semaine (ForexFactory, toutes devises) + historique US (FRED).
import type { TimelineMark } from "@luxalgo/vela";
import { ASSET_CCY, nyTime, type CalEvent, type MacroRelease } from "@/lib/chartEvents";
import { T } from "@/lib/theme";

const base = process.env.NEXT_PUBLIC_BASE_PATH || "";


const once = new Map<string, Promise<unknown>>();
function get<T>(url: string): Promise<T> {
  if (!once.has(url)) once.set(url, fetch(base + url).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))).catch((e) => { once.delete(url); throw e; }));
  return once.get(url) as Promise<T>;
}
setInterval(() => once.clear(), 10 * 60_000);

const fmt = (t: number) => new Date(t).toLocaleString("fr-FR", { weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

export async function ecoMarks(symbol: string): Promise<TimelineMark[]> {
  const id = symbol.replace(/^[A-Z]+:/i, "").toUpperCase();
  const ccys = ASSET_CCY[id.replace(/USDT$/, "USD")] ?? ["USD"];
  const [cal, macro] = await Promise.all([
    get<CalEvent[]>("/api/calendar").catch(() => [] as CalEvent[]),
    ccys.includes("USD") ? get<{ releases: MacroRelease[] }>("/api/macro").catch(() => ({ releases: [] as MacroRelease[] })) : Promise.resolve({ releases: [] as MacroRelease[] }),
  ]);
  const marks: TimelineMark[] = [];
  const now = Date.now();

  for (const e of cal) {
    if (e.impact !== "High" || !ccys.includes(e.currency)) continue;
    const t = new Date(e.date).getTime();
    const upcoming = t > now;
    marks.push({
      id: `cal-${e.id}`,
      time: t,
      title: `${e.currency} · ${e.title}`,
      group: "eco",
      glyph: { shape: upcoming ? "pin" : "circle", color: upcoming ? T.gold : T.electric2, letter: e.currency.slice(0, 2) },
      tooltip: `${e.currency} · ${e.title} — ${fmt(t)}`,
      content: {
        panel: {
          items: [
            { type: "field", label: "Date", value: fmt(t) },
            { type: "field", label: "Impact", value: "Fort" },
            ...(e.actual ? [{ type: "field" as const, label: "Publié", value: e.actual }] : []),
            { type: "field", label: "Prévision", value: e.forecast || "—" },
            { type: "field", label: "Précédent", value: e.previous || "—" },
          ],
        },
      },
    } as TimelineMark);
  }

  // Historique US (FRED) : CPI, NFP, chômage, PCE, PIB à 08:30 NY ; Fed à 14:00 NY.
  const calTimes = new Set(marks.map((m) => Math.round(m.time / 3_600_000)));
  for (const r of macro.releases) {
    const t = (r.kind === "FED" ? nyTime(r.date, 14, 0) : nyTime(r.date, 8, 30)) * 1000;
    if (calTimes.has(Math.round(t / 3_600_000))) continue; // déjà présent via le calendrier
    // Une seule couleur : vert et rouge diraient le sens du dollar sur un graphique d'or
    marks.push({
      id: `fred-${r.kind}-${r.date}`,
      time: t,
      title: `USD · ${r.label}`,
      group: "eco",
      glyph: { shape: "circle", color: T.electric2, letter: "US" },
      tooltip: `USD · ${r.label} (${r.period}) : ${r.display}`,
      content: {
        panel: {
          items: [
            { type: "field", label: "Publication", value: fmt(t) + (r.estimatedDate ? " (date estimée)" : "") },
            { type: "field", label: "Période", value: r.period },
            { type: "field", label: "Publié", value: r.display },
            { type: "field", label: "Précédent", value: r.prevDisplay },
            { type: "field", label: "Lecture USD", value: r.tone === "hawkish" ? "Soutien du dollar" : r.tone === "dovish" ? "Pèse sur le dollar" : "Neutre" },
          ],
        },
      },
    } as TimelineMark);
  }
  return marks;
}
