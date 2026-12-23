import { getCalendar, type CalEvent } from "@/lib/sources/calendar";
import { getMacro } from "@/lib/sources/fred";
import { withActuals } from "@/lib/releases";
import { officialBetween } from "@/lib/releaseDates";
import { json, jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

const DAY = 864e5;

export async function GET() {
  try {
    // Les chiffres publiés sont un plus : sans eux, le calendrier reste servi
    const [events, macro] = await Promise.all([getCalendar(), getMacro().catch(() => null)]);
    const releases = macro?.releases ?? [];
    // Le flux s'arrête à la fin de la semaine, parfois de la suivante. Au-delà, on ajoute sur six semaines
    // les grands rendez-vous dont la date est déjà officielle, avec le dernier chiffre connu.
    const end = Math.max(Date.now(), Date.parse(`${events.at(-1)?.date.slice(0, 10)}T23:59:59Z`));
    const later = officialBetween(end, Date.now() + 42 * DAY).map<CalEvent>((o) => ({
      id: `off-${o.date}-${o.title}`, title: o.title, currency: o.currency, date: o.date, impact: "High", forecast: "",
      previous: releases.findLast((r) => r.kind === o.kind)?.display ?? "", official: true,
    }));
    return json([...withActuals(events, releases), ...later], 120);
  } catch (e) {
    return jsonError(e);
  }
}
