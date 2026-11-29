export const fmtNum = (v: number | null | undefined, d = 2) =>
  v == null || !isFinite(v) ? "—" : v.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d });

export const fmtPct = (v: number | null | undefined, d = 2) =>
  v == null || !isFinite(v) ? "—" : `${v > 0 ? "+" : ""}${v.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d })}%`;

export const fmtCompact = (v: number) => {
  const a = Math.abs(v);
  const s = a >= 1e9 ? `${(a / 1e9).toLocaleString("fr-FR", { maximumFractionDigits: 2 })}Md` : a >= 1e6 ? `${(a / 1e6).toLocaleString("fr-FR", { maximumFractionDigits: 2 })}M` : a >= 1e3 ? `${(a / 1e3).toLocaleString("fr-FR", { maximumFractionDigits: 1 })}k` : `${Math.round(a)}`;
  return `${v < 0 ? "−" : ""}${s}`;
};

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
  if (d) return `dans ${d} j ${h} h`;
  if (h) return `dans ${h} h ${m} min`;
  return `dans ${m} min ${Math.floor(s % 60)} s`;
}

export const MONTHS = ["Jan", "Fév", "Mar", "Avr", "Mai", "Juin", "Juil", "Août", "Sep", "Oct", "Nov", "Déc"];

export const FLAGS: Record<string, string> = {
  USD: "🇺🇸", EUR: "🇪🇺", GBP: "🇬🇧", JPY: "🇯🇵", CHF: "🇨🇭", CAD: "🇨🇦", AUD: "🇦🇺", NZD: "🇳🇿", CNY: "🇨🇳", ALL: "🌐",
};

export function heatColor(v: number, scale: number) {
  const t = Math.max(-1, Math.min(1, v / scale));
  const a = 0.12 + Math.abs(t) * 0.68;
  return t >= 0 ? `rgba(31,207,138,${a})` : `rgba(242,71,94,${a})`;
}
