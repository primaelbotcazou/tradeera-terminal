import { T, alpha } from "./theme";

/** Signe moins typographique : de la même largeur que le « + » */
const minus = (s: string) => s.replace(/^-/, "\u2212");
/** Espace insécable : l'unité ne passe jamais seule à la ligne */
const NB = "\u00a0";

export const fmtNum = (v: number | null | undefined, d = 2) =>
  v == null || !isFinite(v) ? "n.d." : minus((Number(v.toFixed(d)) || 0).toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d }));

export const fmtPct = (v: number | null | undefined, d = 2) => {
  if (v == null || !isFinite(v)) return "n.d.";
  const r = Number(v.toFixed(d)) || 0; // pas de « −0,00 »
  return `${r > 0 ? "+" : ""}${fmtNum(r, d)}${NB}%`;
};

/** Un taux se lit en % et bouge en points de base, pas comme une action */
export const isYield = (id: string) => id === "US10Y";
export const fmtPrice = (id: string, v: number, d: number) => `${fmtNum(v, d)}${isYield(id) ? `${NB}%` : ""}`;
/** Variation d'un prix en %, ou d'un taux en points de base */
export const fmtMove = (id: string, pct: number, price: number, d = 2) => {
  if (!isYield(id)) return fmtPct(pct, d);
  const bp = (price - price / (1 + pct / 100)) * 100;
  return `${Number(bp.toFixed(1)) > 0 ? "+" : ""}${fmtNum(bp, 1)}${NB}pb`;
};

export const fmtCompact = (v: number) => {
  const a = Math.abs(v);
  const f = (x: number, d: number) => x.toLocaleString("fr-FR", { maximumFractionDigits: d });
  const s = a >= 1e9 ? `${f(a / 1e9, 2)}${NB}Md` : a >= 1e6 ? `${f(a / 1e6, 2)}${NB}M` : a >= 1e3 ? `${f(a / 1e3, 1)}${NB}k` : `${Math.round(a)}`;
  return `${v < 0 ? "\u2212" : ""}${s}`;
};

/** Montant en dollars : 9,8 M$ */
export const fmtMoney = (v: number) => `${fmtCompact(v)}${Math.abs(v) >= 1e3 ? "" : NB}$`;

const UNIT: Record<string, string> = { K: "k", M: "M", B: "Md", T: "Bn" };
/** Chiffre du calendrier économique, écrit à l'anglaise par la source : « -2.1M » devient « −2,1 M » */
export const fmtStat = (s: string) => minus(s.trim()).replace(/(\d)\.(\d)/g, "$1,$2").replace(/(\d)\s*%/g, `$1${NB}%`).replace(/(\d)([KMBT])\b/g, (_, d: string, u: string) => `${d}${NB}${UNIT[u]}`);

export const fmtSigned = (v: number) => `${v > 0 ? "+" : ""}${fmtCompact(v)}`;

export const tone = (v: number | null | undefined) => (v == null || v === 0 ? "text-dim" : v > 0 ? "text-up" : "text-down");

export function timeAgo(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
  return `il y a ${Math.floor(s / 86400)} j`;
}

export function countdown(iso: string) {
  const s = (new Date(iso).getTime() - Date.now()) / 1000;
  if (s <= 0) return "publié";
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d) return h ? `dans ${d} j ${h} h` : `dans ${d} j`;
  if (h) return m ? `dans ${h} h ${m} min` : `dans ${h} h`;
  return `dans ${m} min ${Math.floor(s % 60)} s`;
}

export const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

export function heatColor(v: number, scale: number) {
  if (Math.abs(v) < 0.005) return alpha(T.mute, 0.12); // inchangé : ni vert ni rouge
  const t = Math.max(-1, Math.min(1, v / scale));
  // Au plus 48 % : le texte blanc garde un contraste de 5:1 sur les cases les plus vives
  const a = 0.08 + Math.abs(t) * 0.4;
  return alpha(t >= 0 ? T.up : T.down, a);
}
