import { BY_ID, TICKER_IDS } from "@/lib/instruments";
import { getQuotes } from "@/lib/sources/prices";
import { json, jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const ids = (new URL(req.url).searchParams.get("ids") || TICKER_IDS.join(",")).split(",").filter((i) => BY_ID[i]).slice(0, 40);
  try {
    const q = await getQuotes(ids.map((id) => BY_ID[id].yahoo));
    const out = ids.flatMap((id) => { const x = q[BY_ID[id].yahoo]; return x ? [{ ...x, id, name: BY_ID[id].name, digits: BY_ID[id].digits }] : []; });
    return json(out, 15);
  } catch (e) {
    return jsonError(e);
  }
}
