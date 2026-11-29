import { getAgenda } from "@/lib/sources/trump";
import { json, jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return json(await getAgenda(), 1800);
  } catch (e) {
    return jsonError(e);
  }
}
