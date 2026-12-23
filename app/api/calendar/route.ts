import { getCalendar } from "@/lib/sources/calendar";
import { getMacro } from "@/lib/sources/fred";
import { withActuals } from "@/lib/releases";
import { json, jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    // Les chiffres publiés sont un plus : sans eux, le calendrier reste servi
    const [events, macro] = await Promise.all([getCalendar(), getMacro().catch(() => null)]);
    return json(withActuals(events, macro?.releases ?? []), 120);
  } catch (e) {
    return jsonError(e);
  }
}
