import { getOptions } from "@/lib/sources/options";
import { json, jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    return json(await getOptions(new URL(req.url).searchParams.get("id") || "SPY"), 120);
  } catch (e) {
    return jsonError(e);
  }
}
