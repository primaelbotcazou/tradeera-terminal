import { BY_ID, TICKER_IDS } from "@/lib/instruments";
import { getQuote } from "@/lib/sources/yahoo";
import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const ids = (new URL(req.url).searchParams.get("ids") || TICKER_IDS.join(",")).split(",").filter((i) => BY_ID[i]).slice(0, 40);
  const res = await Promise.allSettled(ids.map((id) => getQuote(BY_ID[id].yahoo).then((q) => ({ ...q, id, name: BY_ID[id].name, digits: BY_ID[id].digits }))));
  return json(res.flatMap((r) => (r.status === "fulfilled" ? [r.value] : [])), 10);
}
