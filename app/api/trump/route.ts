import { getTrumpFeed } from "@/lib/sources/trump";
import { json, jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return json(await getTrumpFeed(), 60);
  } catch (e) {
    return jsonError(e);
  }
}
