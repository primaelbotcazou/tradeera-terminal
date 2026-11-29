import { getSeasonality } from "@/lib/analytics";
import { json, jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const years = Math.min(30, Math.max(3, Number(sp.get("years")) || 15));
  try {
    return json(await getSeasonality(sp.get("id") || "XAUUSD", years), 3600);
  } catch (e) {
    return jsonError(e, 400);
  }
}
