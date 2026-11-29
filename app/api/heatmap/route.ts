import { getHeatmap, currencyStrength } from "@/lib/analytics";
import { json, jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const cells = await getHeatmap();
    return json({ cells, strength: { d1: currencyStrength(cells, "d1"), w1: currencyStrength(cells, "w1"), m1: currencyStrength(cells, "m1") } }, 30);
  } catch (e) {
    return jsonError(e);
  }
}
