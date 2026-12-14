import { BY_ID } from "@/lib/instruments";
import { getTick } from "@/lib/sources/prices";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

// Dernier prix d'un actif, interrogé toutes les 2 s par le graphique pour animer la bougie en cours.
export async function GET(req: Request) {
  const ins = BY_ID[new URL(req.url).searchParams.get("id") || ""];
  if (!ins) return jsonError("Instrument inconnu", 400);
  try {
    const t = await getTick(ins.yahoo);
    if (!t) return jsonError("Pas de cotation temps réel pour cet actif", 404);
    return Response.json(t, { headers: { "Cache-Control": "public, s-maxage=2, stale-while-revalidate=4" } });
  } catch (e) {
    return jsonError(e);
  }
}
