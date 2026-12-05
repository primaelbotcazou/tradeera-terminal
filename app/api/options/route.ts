import { getOptions } from "@/lib/sources/options";
import { json, jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    return json(await getOptions(new URL(req.url).searchParams.get("id") || "SPY"), 120);
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    return jsonError(/cboe/i.test(m) ? new Error("Chaîne d’options CBOE inaccessible depuis le serveur : une source d’options dédiée est prévue au planning.") : e);
  }
}
