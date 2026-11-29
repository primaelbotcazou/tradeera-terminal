import { getMacro } from "@/lib/sources/fred";
import { json, jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return json(await getMacro(), 3600);
  } catch (e) {
    return jsonError(e);
  }
}
