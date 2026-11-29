import { checkLicence } from "@/lib/copier/licence";
import { dbConfigured } from "@/lib/db";

export const dynamic = "force-dynamic";

// Appelée par les EA au démarrage et par la page Trade Copier.
export async function POST(req: Request) {
  if (!dbConfigured()) return Response.json({ ok: false, reason: "Serveur de licences non configuré" }, { status: 503 });
  const { key, account, product } = await req.json().catch(() => ({}));
  try {
    const r = await checkLicence(String(key || ""), String(account || ""), product || "copier");
    return Response.json(r.ok ? { ok: true, expiresAt: r.expiresAt, accounts: r.licence.accounts.length, maxAccounts: r.licence.max_accounts } : r, { status: r.ok ? 200 : 403 });
  } catch (e) {
    return Response.json({ ok: false, reason: (e as Error).message }, { status: 500 });
  }
}
