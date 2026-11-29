import { BY_ID } from "@/lib/instruments";
import { getSeries, INTERVALS, type Interval } from "@/lib/sources/yahoo";
import { json, jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const ins = BY_ID[sp.get("id") || ""];
  if (!ins) return jsonError("Instrument inconnu", 400);
  const interval = (INTERVALS as readonly string[]).includes(sp.get("interval") || "") ? (sp.get("interval") as Interval) : "1d";
  try {
    const s = await getSeries(ins.yahoo, interval, /^(\d{1,2}(d|mo|y)|max|ytd)$/.test(sp.get("range") || "") ? sp.get("range")! : undefined);
    return json({ id: ins.id, name: ins.name, digits: ins.digits, interval, ...s }, interval.endsWith("m") ? 10 : 120);
  } catch (e) {
    return jsonError(e);
  }
}
