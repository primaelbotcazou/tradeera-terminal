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

  return (
    <div className="grid gap-4 fade-in xl:grid-cols-[1.3fr_1fr]">
      <div className="space-y-4">
        <Panel title="Olin Trade Copier" subtitle="Copie de trades MetaTrader 5 entre un compte maître et des comptes clients, protégée par licence"
          right={status ? <Badge tone={status.configured ? "up" : "gold"}>{status.configured ? "Serveur actif" : "Base à connecter"}</Badge> : null}>
          <div className="relative overflow-hidden rounded-xl border border-line bg-panel-2 p-5">
            <div className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-electric/30 blur-3xl" />
            <div className="relative grid grid-cols-[1fr_auto_1fr] items-center gap-4 text-center">
              <div className="rounded-xl border border-electric-2/50 bg-electric/20 p-4"><p className="font-display text-xl">Compte maître</p><p className="text-[11px] text-dim">OlinCopierMaster</p></div>
              <div className="flex flex-col items-center gap-1 text-accent"><span className="font-display text-sm">Olin Terminal</span><span className="text-2xl">⇄</span><span className="text-[10.5px] text-mute">licence + photo des positions</span></div>
              <div className="space-y-2">
                {["Client A", "Client B", "Client C"].map((c) => <div key={c} className="rounded-lg border border-line-2 bg-panel-3 px-3 py-1.5 text-[12px]">{c} <span className="text-mute">· OlinCopierSlave</span></div>)}
              </div>
            </div>
          </div>
          <ol className="mt-4 space-y-3">
            {STEPS.map((s, i) => (
              <li key={s.t} className="flex gap-3">
                <span className="btn-electric grid h-6 w-6 shrink-0 place-items-center text-[12px] font-bold">{i + 1}</span>
                <div><p className="text-[13px] font-semibold">{s.t}</p><p className="text-[12px] leading-relaxed text-dim">{s.d}</p></div>
              </li>
            ))}
          </ol>
        </Panel>
        <Panel title="Télécharger les EA" subtitle="MetaTrader 5 · code source MQL5 à compiler dans MetaEditor">
          <div className="grid gap-3 sm:grid-cols-2">
            {[["OlinCopierMaster.mq5", "Compte qui émet les trades"], ["OlinCopierSlave.mq5", "Comptes qui copient"]].map(([f, d]) => (
              <a key={f} href={`${base}/${f}`} download className="group flex items-center justify-between rounded-xl border border-line bg-panel-2 p-4 transition hover:border-electric-2/60">
                <div><p className="text-[13px] font-semibold">{f}</p><p className="text-[11px] text-mute">{d}</p></div>
                <span className="btn-electric px-3 py-1.5 text-[12px] font-semibold">Télécharger</span>
              </a>
            ))}
          </div>
        </Panel>
      </div>
      <div className="space-y-4">
        <Panel title="Vérifier une licence" subtitle="Même contrôle que celui fait par les EA au démarrage">
          <div className="space-y-3">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-mute">Clé de licence
              <input value={key} onChange={(e) => setKey(e.target.value)} placeholder="OLIN-XXXX-XXXX" className="mt-1 w-full rounded-lg border border-line bg-panel-2 px-3 py-2 text-[13px] text-fg outline-none focus:border-electric-2" />
            </label>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-mute">Numéro de compte MT5
              <input value={account} onChange={(e) => setAccount(e.target.value)} placeholder="12345678" className="mt-1 w-full rounded-lg border border-line bg-panel-2 px-3 py-2 text-[13px] text-fg outline-none focus:border-electric-2" />
            </label>
            <button onClick={verify} disabled={busy || !key || !account} className="btn-electric w-full py-2 text-[13px] font-semibold disabled:opacity-40">{busy ? "Vérification…" : "Vérifier"}</button>
            {res && (
              <div className={clsx("rounded-lg border p-3 text-[12px] fade-in", res.ok ? "border-up/30 bg-up/10 text-up" : "border-down/30 bg-down/10 text-down")}>
                {res.ok ? <>Licence valide{res.expiresAt ? ` jusqu'au ${new Date(res.expiresAt).toLocaleDateString("fr-FR")}` : " (sans expiration)"} · {res.accounts}/{res.maxAccounts} comptes</> : res.reason}
              </div>
            )}
          </div>
        </Panel>
        <Panel title="Mise en service" subtitle="À faire une fois">
          <ul className="space-y-2 text-[12px] leading-relaxed text-dim">
            <li>• Exécuter <code className="text-accent">supabase/schema.sql</code> dans le projet Supabase.</li>
            <li>• Ajouter <code className="text-accent">SUPABASE_URL</code> et <code className="text-accent">SUPABASE_SERVICE_ROLE_KEY</code> dans Vercel.</li>
            <li>• Créer les licences et les canaux (ou les importer depuis le Trade Manager Olinvest).</li>
            <li>• Paiement Stripe → création automatique de licence : prochaine étape.</li>
          </ul>
        </Panel>
      </div>
    </div>
  );
}
