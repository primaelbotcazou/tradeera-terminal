import { getCot, rangeIndex } from "@/lib/sources/cftc";
import { cotTtl, since, weekly, YEARS_3 } from "@/lib/cotDates";
import { json, jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  try {
    const all = await getCot();
    if (id) {
      const one = all.find((s) => s.market.id === id);
      return one ? json(one, Math.min(600, cotTtl())) : jsonError("Marché inconnu", 404);
    }
    // Carte du positionnement : COT Index (3 ans glissants) de chacune des 52 dernières semaines
    const year = all.map(({ history, ...rest }) => {
      const steps = weekly(history).slice(-52);
      const trail = steps.map((s) => Math.round(rangeIndex(since(history.filter((h) => h.date <= s.date), YEARS_3).map((h) => h.specNet), s.specNet)));
      // Vue d'ensemble : historique allégé, un point par semaine sur un an
      return { ...rest, trail, dates: steps.map((h) => h.date), spark: steps.map((h) => h.specNet) };
    });
    return json(year, Math.min(600, cotTtl()));
  } catch (e) {
    return jsonError(e);
  }
}
