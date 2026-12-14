import { getWorldMacro } from "@/lib/sources/macroWorld";
import { json, jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET() {
  try {
    return json(await getWorldMacro(), 3600);
  } catch (e) {
    return jsonError(e);
  }
}
