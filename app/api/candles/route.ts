import { BY_ID } from "@/lib/instruments";
import { getSeries, INTERVALS, type Interval } from "@/lib/sources/prices";
import { json, jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const ins = BY_ID[sp.get("id") || ""];
  if (!ins) return jsonError("Instrument inconnu", 400);
  const interval = (INTERVALS as readonly string[]).includes(sp.get("interval") || "") ? (sp.get("interval") as Interval) : "1d";
  try {
    const s = await getSeries(ins.yahoo, interval);
    // Intraday : au plus ~15 s de retard côté CDN (la bougie en cours est animée par le flux temps réel)
    return interval.endsWith("m") || interval === "4h" ? json({ id: ins.id, name: ins.name, digits: ins.digits, interval, ...s }, 5, 10)
      : json({ id: ins.id, name: ins.name, digits: ins.digits, interval, ...s }, 120);
  } catch (e) {
    return jsonError(e);
  }
}
