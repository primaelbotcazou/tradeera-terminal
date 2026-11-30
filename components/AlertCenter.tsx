"use client";
// Centre d'alertes : nouvelles publications Trump à fort impact et annonces éco ★★★
// (5 minutes avant puis à l'heure). Notification à l'écran, son discret optionnel,
// notification système si l'onglet est en arrière-plan et que l'utilisateur l'a autorisée.
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { useApi } from "@/lib/useApi";
import { FLAGS } from "@/lib/format";
import type { TrumpItem } from "@/components/widgets/Trump";

interface Alert { id: string; kind: "trump" | "eco"; title: string; body: string; at: number; href: string; tone: "down" | "gold" | "accent" }
interface CalEvent { id: string; title: string; currency: string; date: string; impact: string; forecast: string; previous: string }

const PREFS = "olin-alert-prefs";
const SEEN = "olin-alert-seen";
const TRUMP_MIN_SCORE = 60;

function chime() {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const now = ctx.currentTime;
    [880, 1320].forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, now + i * 0.12);
      g.gain.exponentialRampToValueAtTime(0.06, now + i * 0.12 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.12 + 0.35);
      o.connect(g).connect(ctx.destination);
      o.start(now + i * 0.12);
      o.stop(now + i * 0.12 + 0.4);
    });
    setTimeout(() => ctx.close(), 1000);
  } catch {}
}

function load<T>(k: string, d: T): T { try { return JSON.parse(localStorage.getItem(k) || "null") ?? d; } catch { return d; } }
function store(k: string, v: unknown) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }

export default function AlertCenter() {
  const [prefs, setPrefs] = useState({ enabled: true, sound: true, trump: true, eco: true });
  const [list, setList] = useState<Alert[]>([]);
  const [toasts, setToasts] = useState<Alert[]>([]);
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const seen = useRef<Set<string>>(new Set());
  const primedTrump = useRef(false);
  const primedEco = useRef(false);

  useEffect(() => {
    setPrefs((p) => ({ ...p, ...load(PREFS, {}) }));
    seen.current = new Set(load<string[]>(SEEN, []));
  }, []);
  const setPref = (k: keyof typeof prefs, v: boolean) => setPrefs((p) => { const n = { ...p, [k]: v }; store(PREFS, n); return n; });

  const push = useCallback((a: Alert, silent: boolean) => {
    if (seen.current.has(a.id)) return;
    seen.current.add(a.id);
    store(SEEN, [...seen.current].slice(-400));
    setList((l) => [a, ...l].slice(0, 30));
    if (silent) return; // au premier chargement on n'affiche pas l'historique en rafale
    setUnread((u) => u + 1);
    setToasts((t) => [a, ...t].slice(0, 3));
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== a.id)), 9000);
    if (prefs.sound) chime();
    if (document.hidden && "Notification" in window && Notification.permission === "granted") {
      try { new Notification(a.title, { body: a.body, tag: a.id }); } catch {}
    }
  }, [prefs.sound]);

  const { data: trump } = useApi<{ items: TrumpItem[] }>(prefs.enabled && prefs.trump ? "/api/trump" : null, 60);
  const { data: cal } = useApi<CalEvent[]>(prefs.enabled && prefs.eco ? "/api/calendar" : null, 300);

  useEffect(() => {
    if (!trump) return;
    for (const it of trump.items) {
      if (it.score < TRUMP_MIN_SCORE || Date.now() - new Date(it.date).getTime() > 6 * 3600e3) continue;
      push({
        id: `t-${it.id}`, kind: "trump", tone: "down", href: "/trump", at: new Date(it.date).getTime(),
        title: `Trump · impact ${it.level.toLowerCase()} (${it.score}/100)`,
        body: it.title.slice(0, 160),
      }, !primedTrump.current);
    }
    primedTrump.current = true;
  }, [trump, push]);

  // Annonces éco : vérification chaque 20 s (5 min avant, puis à l'heure de publication)
  useEffect(() => {
    if (!cal) return;
    const check = () => {
      const now = Date.now();
      for (const e of cal) {
        if (e.impact !== "High") continue;
        const t = new Date(e.date).getTime();
        const flag = FLAGS[e.currency] || "🌐";
        if (t - now <= 5 * 60e3 && t - now > 0) {
          push({ id: `e5-${e.id}`, kind: "eco", tone: "gold", href: "/calendar", at: now, title: `${flag} ${e.currency} · ${e.title} dans 5 min`, body: `Prévision ${e.forecast || "—"} · précédent ${e.previous || "—"}` }, false);
        }
        if (now >= t && now - t < 10 * 60e3) {
          push({ id: `e0-${e.id}`, kind: "eco", tone: "accent", href: "/calendar", at: now, title: `${flag} ${e.currency} · ${e.title} publié`, body: `Prévision ${e.forecast || "—"} · précédent ${e.previous || "—"}` }, !primedEco.current && now - t > 60e3);
        }
      }
      primedEco.current = true;
    };
    check();
    const id = setInterval(check, 20_000);
    return () => clearInterval(id);
  }, [cal, push]);

  const askNotif = async () => { if ("Notification" in window) await Notification.requestPermission(); setPrefs((p) => ({ ...p })); };
  const notifState = typeof window !== "undefined" && "Notification" in window ? Notification.permission : "unsupported";

  return (
    <>
      <div className="relative">
        <button onClick={() => { setOpen((o) => !o); setUnread(0); }} aria-label="Alertes"
          className={clsx("relative rounded-lg border border-line bg-panel-2/70 p-1.5 text-dim transition hover:text-fg", open && "text-fg")}>
          <svg viewBox="0 0 24 24" className="h-4.5 w-4.5 h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0" /></svg>
          {unread > 0 && <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-down px-1 text-[9px] font-bold text-white">{unread}</span>}
          {!prefs.enabled && <span className="absolute inset-0 grid place-items-center"><span className="h-px w-5 rotate-45 bg-mute" /></span>}
        </button>
        {open && (
          <div className="panel toast-in absolute right-0 top-10 z-50 w-[340px] max-w-[calc(100vw-2rem)] overflow-hidden !bg-panel">
            <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
              <p className="font-display text-[16px]">Alertes</p>
              <button onClick={() => setOpen(false)} className="text-mute hover:text-fg">✕</button>
            </div>
            <div className="grid grid-cols-2 gap-1.5 border-b border-line px-4 py-3 text-[11.5px]">
              {([["enabled", "Alertes actives"], ["sound", "Son discret"], ["trump", "Trump (impact ≥ 60)"], ["eco", "Annonces ★★★"]] as const).map(([k, l]) => (
                <label key={k} className="flex cursor-pointer items-center gap-2 text-dim">
                  <input type="checkbox" checked={prefs[k]} onChange={(e) => setPref(k, e.target.checked)} className="accent-[#4a48e0]" />{l}
                </label>
              ))}
              {notifState === "default" && <button onClick={askNotif} className="col-span-2 mt-1 rounded-md border border-line-2 py-1 text-[11px] text-accent hover:bg-panel-2">Recevoir aussi les notifications du navigateur</button>}
              {notifState === "denied" && <p className="col-span-2 mt-1 text-[10.5px] text-mute">Notifications du navigateur bloquées dans les réglages.</p>}
            </div>
            <ul className="max-h-[50vh] divide-y divide-line/60 overflow-y-auto">
              {list.length ? list.map((a) => (
                <li key={a.id}>
                  <Link href={a.href} onClick={() => setOpen(false)} className="block px-4 py-2.5 hover:bg-panel-2">
                    <p className={clsx("text-[12px] font-semibold", a.tone === "down" ? "text-down" : a.tone === "gold" ? "text-gold" : "text-accent")}>{a.title}</p>
                    <p className="line-clamp-2 text-[11.5px] text-dim">{a.body}</p>
                  </Link>
                </li>
              )) : <li className="px-4 py-6 text-center text-xs text-mute">Aucune alerte pour l&apos;instant.</li>}
            </ul>
          </div>
        )}
      </div>
      <div className="pointer-events-none fixed right-4 top-16 z-[60] flex w-[340px] max-w-[calc(100vw-2rem)] flex-col gap-2">
        {toasts.map((a) => (
          <Link key={a.id} href={a.href} onClick={() => setToasts((t) => t.filter((x) => x.id !== a.id))}
            className={clsx("panel halo toast-in pointer-events-auto block !bg-panel px-4 py-3", a.tone === "down" ? "halo-down" : a.tone === "gold" ? "halo-gold" : "halo-electric")}>
            <p className={clsx("text-[12px] font-semibold", a.tone === "down" ? "text-down" : a.tone === "gold" ? "text-gold" : "text-accent")}>{a.title}</p>
            <p className="line-clamp-2 text-[11.5px] text-dim">{a.body}</p>
          </Link>
        ))}
      </div>
    </>
  );
}
