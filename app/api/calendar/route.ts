import { getCalendar } from "@/lib/sources/calendar";
import { json, jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return json(await getCalendar(), 300);
  } catch (e) {
    return jsonError(e);
  }
}
