"use client";
import { useState } from "react";
import clsx from "clsx";
import { useApi } from "@/lib/useApi";
import { Panel, Badge } from "@/components/ui";

const base = process.env.NEXT_PUBLIC_BASE_PATH || "";

const STEPS = [
  { t: "Licence", d: "Chaque client reçoit une clé (table licences). Elle fixe le produit, la date d'expiration et le nombre de comptes MT5 autorisés ; les comptes se rattachent automatiquement à la première connexion." },
  { t: "Compte maître", d: "Installer OlinCopierMaster sur le compte qui trade. Il envoie la liste de ses positions ouvertes au serveur chaque seconde." },
  { t: "Comptes suiveurs", d: "Installer OlinCopierSlave sur chaque compte client. Il lit les positions du maître et se resynchronise : ouvertures, fermetures, SL/TP, avec multiplicateur ou lot fixe." },
  { t: "MT5", d: "Dans MetaTrader 5 : Outils > Options > Expert Advisors > cocher « Autoriser WebRequest » et ajouter l'adresse du terminal." },
];

export default function CopierPage() {
  const { data: status } = useApi<{ configured: boolean }>("/api/copier/status");
  const [key, setKey] = useState("");
  const [account, setAccount] = useState("");
  const [res, setRes] = useState<{ ok: boolean; reason?: string; expiresAt?: string | null; accounts?: number; maxAccounts?: number } | null>(null);
  const [busy, setBusy] = useState(false);

  const verify = async () => {
    setBusy(true);
    try {
      const r = await fetch(`${base}/api/licence/verify`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, account }) });
      setRes(await r.json());
    } catch (e) {
      setRes({ ok: false, reason: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const field = "mt-1 block w-full rounded-md bg-panel-2 px-3 py-2 text-[15px] text-fg placeholder:text-mute";
  return (
    <div className="desk xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <Panel title="Copier un compte MetaTrader 5 sur d'autres" subtitle="Un compte maître émet, les comptes suiveurs reproduisent. Chaque client a sa licence."
        right={status ? <Badge tone={status.configured ? "up" : "gold"}>{status.configured ? "Serveur actif" : "Base à connecter"}</Badge> : null}>
        <ol className="max-w-[70ch]">
          {STEPS.map((x, i) => (
            <li key={x.t} className="grid grid-cols-[2rem_1fr] border-t border-line py-4 first:border-0">
              <span className="num text-[18px] font-semibold text-accent">{i + 1}</span>
              <div><p className="text-[16px] font-semibold">{x.t}</p><p className="mt-0.5 leading-relaxed text-dim">{x.d}</p></div>
            </li>
          ))}
        </ol>
        <h3 className="mt-4 border-t border-line pt-5 text-[16px] font-semibold">Fichiers à installer</h3>
        <p className="text-[13px] text-mute">Code source MQL5, à compiler dans MetaEditor.</p>
        {[["OlinCopierMaster.mq5", "Compte qui émet les trades"], ["OlinCopierSlave.mq5", "Comptes qui copient"]].map(([f, d]) => (
          <div key={f} className="flex items-center justify-between gap-4 border-t border-line py-3 first-of-type:mt-3">
            <div><p className="font-medium">{f}</p><p className="text-[13px] text-mute">{d}</p></div>
            <a href={`${base}/${f}`} download className="btn-electric px-4 py-2 font-medium">Télécharger</a>
          </div>
        ))}
      </Panel>
      <div className="desk content-stretch">
        <Panel title="Vérifier une licence" subtitle="Le même contrôle que les EA au démarrage">
          <div className="space-y-4">
            <label className="block text-dim">Clé de licence<input value={key} onChange={(e) => setKey(e.target.value)} placeholder="OLIN-XXXX-XXXX" className={field} /></label>
            <label className="block text-dim">Numéro de compte MT5<input value={account} onChange={(e) => setAccount(e.target.value)} placeholder="12345678" className={field} /></label>
            <button onClick={verify} disabled={busy || !key || !account} className="btn-electric px-5 py-2 font-medium disabled:opacity-40">{busy ? "Vérification…" : "Vérifier"}</button>
            {res && <p className={clsx("font-medium", res.ok ? "text-up" : "text-down")}>{res.ok ? <>Licence valide{res.expiresAt ? ` jusqu'au ${new Date(res.expiresAt).toLocaleDateString("fr-FR")}` : ", sans expiration"}, {res.accounts} comptes sur {res.maxAccounts}</> : res.reason}</p>}
          </div>
        </Panel>
        <Panel title="Mise en service" subtitle="À faire une fois">
          <ul className="list-disc space-y-2 pl-4 leading-relaxed text-dim marker:text-mute">
            <li>Exécuter <code className="text-fg">supabase/schema.sql</code> dans le projet Supabase.</li>
            <li>Ajouter <code className="text-fg">SUPABASE_URL</code> et <code className="text-fg">SUPABASE_SERVICE_ROLE_KEY</code> dans Vercel.</li>
            <li>Créer les licences et les canaux, ou les importer depuis le Trade Manager Olinvest.</li>
            <li>Prochaine étape : un paiement Stripe crée la licence.</li>
          </ul>
        </Panel>
      </div>
    </div>
  );
}
