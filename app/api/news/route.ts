import { getNews } from "@/lib/sources/news";
import { json, jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return json(await getNews(), 180);
  } catch (e) {
    return jsonError(e);
  }
}
