import { checkLicence } from "@/lib/copier/licence";
import { db, dbConfigured } from "@/lib/db";

export const dynamic = "force-dynamic";

// Copie par "photo" des positions : le compte maître envoie la liste complète de ses positions ouvertes
// (toutes les 1 à 2 s), les comptes suiveurs la lisent et se resynchronisent. Robuste aux pertes de messages.

interface Position { ticket: number; symbol: string; type: "buy" | "sell"; volume: number; price: number; sl: number; tp: number; time: number }

// Maître : POST { key, account, channel, secret, balance, positions: Position[] }
export async function POST(req: Request) {
  if (!dbConfigured()) return Response.json({ ok: false, reason: "Serveur non configuré" }, { status: 503 });
  const body = await req.json().catch(() => null);
  if (!body?.channel || !Array.isArray(body.positions)) return Response.json({ ok: false, reason: "Requête invalide" }, { status: 400 });
  try {
    const lic = await checkLicence(String(body.key), String(body.account), "copier");
    if (!lic.ok) return Response.json(lic, { status: 403 });
    const ch = await db<{ id: string; secret: string; master_account: string | null }[]>(`copier_channels?id=eq.${encodeURIComponent(body.channel)}&select=id,secret,master_account`);
    if (!ch[0] || ch[0].secret !== body.secret) return Response.json({ ok: false, reason: "Canal ou secret invalide" }, { status: 403 });
    if (ch[0].master_account && ch[0].master_account !== String(body.account)) return Response.json({ ok: false, reason: "Ce canal appartient à un autre compte maître" }, { status: 403 });
    const positions = (body.positions as Position[]).slice(0, 500);
    await db("copier_snapshots", {
      method: "POST", prefer: "resolution=merge-duplicates",
      body: JSON.stringify({ channel_id: body.channel, positions, balance: Number(body.balance) || null, updated_at: new Date().toISOString() }),
    });
    return Response.json({ ok: true, count: positions.length });
  } catch (e) {
    return Response.json({ ok: false, reason: (e as Error).message }, { status: 500 });
  }
}

// Suiveur : GET ?key=&account=&channel=
export async function GET(req: Request) {
  if (!dbConfigured()) return Response.json({ ok: false, reason: "Serveur non configuré" }, { status: 503 });
  const sp = new URL(req.url).searchParams;
  try {
    const lic = await checkLicence(sp.get("key") || "", sp.get("account") || "", "copier");
    if (!lic.ok) return Response.json(lic, { status: 403 });
    const rows = await db<{ positions: Position[]; balance: number | null; updated_at: string }[]>(`copier_snapshots?channel_id=eq.${encodeURIComponent(sp.get("channel") || "")}&select=positions,balance,updated_at`);
    if (!rows[0]) return Response.json({ ok: false, reason: "Aucune donnée pour ce canal" }, { status: 404 });
    const age = (Date.now() - new Date(rows[0].updated_at).getTime()) / 1000;
    return Response.json({ ok: true, stale: age > 30, age: Math.round(age), balance: rows[0].balance, positions: rows[0].positions });
  } catch (e) {
    return Response.json({ ok: false, reason: (e as Error).message }, { status: 500 });
  }
}
