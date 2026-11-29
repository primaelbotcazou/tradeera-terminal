import { getCot } from "@/lib/sources/cftc";
import { json, jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  try {
    const all = await getCot();
    if (id) {
      const one = all.find((s) => s.market.id === id);
      return one ? json(one, 3600) : jsonError("Marché inconnu", 404);
    }
    // Vue d'ensemble : historique allégé (52 dernières semaines du net spéculatif)
    return json(all.map(({ history, ...rest }) => ({ ...rest, spark: history.slice(-52).map((h) => h.specNet) })), 3600);
  } catch (e) {
    return jsonError(e);
  }
}
