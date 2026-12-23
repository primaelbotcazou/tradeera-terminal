import { getCot, rangeIndex } from "@/lib/sources/cftc";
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
    // Carte du positionnement : COT Index (3 ans glissants) de chacune des 52 dernières semaines
    const trail = (h: { specNet: number }[]) => {
      const nets = h.map((x) => x.specNet), from = Math.max(0, nets.length - 52);
      return nets.slice(from).map((v, k) => Math.round(rangeIndex(nets.slice(Math.max(0, from + k - 155), from + k + 1), v)));
    };
    // Vue d'ensemble : historique allégé (52 dernières semaines du net spéculatif)
    return json(all.map(({ history, ...rest }) => ({ ...rest, trail: trail(history), dates: history.slice(-52).map((h) => h.date), spark: history.slice(-52).map((h) => h.specNet) })), 3600);
  } catch (e) {
    return jsonError(e);
  }
}
