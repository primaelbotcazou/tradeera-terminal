import { db } from "../db";

export interface Licence {
  key: string; owner_email: string | null; product: string; max_accounts: number; accounts: string[];
  expires_at: string | null; active: boolean;
}

export type LicenceCheck =
  | { ok: true; licence: Licence; expiresAt: string | null }
  | { ok: false; reason: string };

// Vérifie une licence et rattache le compte de trading s'il reste de la place.
// Le format des licences reprend celui du Trade Manager Olinvest dès qu'on y aura accès (adapter ici).
export async function checkLicence(key: string, account: string, product = "copier"): Promise<LicenceCheck> {
  if (!key || !account) return { ok: false, reason: "Clé de licence et numéro de compte requis" };
  const rows = await db<Licence[]>(`licences?key=eq.${encodeURIComponent(key)}&select=*`);
  const lic = rows[0];
  if (!lic) return { ok: false, reason: "Licence inconnue" };
  if (!lic.active) return { ok: false, reason: "Licence désactivée" };
  if (lic.product !== product && lic.product !== "all") return { ok: false, reason: "Licence non valable pour ce produit" };
  if (lic.expires_at && new Date(lic.expires_at) < new Date()) return { ok: false, reason: "Licence expirée" };
  const accounts = lic.accounts || [];
  if (!accounts.includes(account)) {
    if (accounts.length >= lic.max_accounts) return { ok: false, reason: `Nombre maximal de comptes atteint (${lic.max_accounts})` };
    const next = [...accounts, account];
    await db(`licences?key=eq.${encodeURIComponent(key)}`, { method: "PATCH", body: JSON.stringify({ accounts: next }) });
    lic.accounts = next;
  }
  return { ok: true, licence: lic, expiresAt: lic.expires_at };
}
