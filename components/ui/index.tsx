"use client";
import clsx from "clsx";
import type { ReactNode } from "react";

export type Tone = "up" | "down" | "gold" | "blue" | "neutral" | "violet";
const TEXT: Record<Tone, string> = { up: "text-up", down: "text-down", gold: "text-gold", blue: "text-accent", violet: "text-accent", neutral: "text-dim" };

/** Zone du plan de travail. Sans bordure : ce sont les filets de `.desk` qui séparent les zones. */
export function Panel({ title, subtitle, right, children, className, bodyClass }: {
  title?: ReactNode; subtitle?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; bodyClass?: string;
}) {
  return (
    <section className={clsx("panel flex min-w-0 flex-col", className)}>
      {(title || right) && (
        <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 pb-2 pt-4">
          <div className="min-w-0 flex-1 basis-52">
            <h2 className="truncate text-[16px] font-semibold leading-tight text-fg">{title}</h2>
            {subtitle && <p className="mt-0.5 text-[13px] leading-snug text-mute">{subtitle}</p>}
          </div>
          {right && <div className="flex flex-wrap items-center gap-3">{right}</div>}
        </header>
      )}
      <div className={clsx("min-h-0 flex-1", bodyClass ?? "px-5 pb-5 pt-2")}>{children}</div>
    </section>
  );
}

/** Choix exclusif : du texte, l'option active est soulignée en électrique. */
export function Segmented<T extends string>({ value, options, onChange, size = "sm" }: {
  value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; size?: "sm" | "xs";
}) {
  return (
    <div className="flex flex-wrap items-center">
      {options.map((o) => (
        <button key={o.value} onClick={() => onChange(o.value)} aria-pressed={value === o.value}
          className={clsx("border-b-2 font-medium", size === "sm" ? "px-3 py-1.5 text-[14px]" : "px-2 py-1 text-[13px]",
            value === o.value ? "border-electric-2 text-fg" : "border-transparent text-mute hover:text-fg")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Mention courte colorée (sens, niveau, statut) : du texte, pas une pastille. */
export function Badge({ children, tone = "neutral", className }: { children: ReactNode; tone?: Tone; className?: string }) {
  return <span className={clsx("inline-flex items-center gap-1 whitespace-nowrap text-[13px] font-semibold", TEXT[tone], className)}>{children}</span>;
}

/** Code devise ou zone : remplace les drapeaux emoji, illisibles sous Windows. */
export function Ccy({ code, className }: { code: string; className?: string }) {
  return <span className={clsx("inline-block w-9 shrink-0 text-[13px] font-semibold text-dim", className)}>{code === "ALL" ? "Tous" : code}</span>;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx("skeleton", className)} />;
}

export function ErrorState({ error, hint }: { error: unknown; hint?: string }) {
  return (
    <div className="flex h-full min-h-24 flex-col justify-center gap-1 border-l-2 border-down py-3 pl-4">
      <p className="text-[14px] font-semibold text-fg">Cette source ne répond pas pour le moment</p>
      <p className="text-[13px] text-dim">{hint ?? "Nouvel essai automatique dans quelques instants."}</p>
      <p className="text-[12px] text-mute">{error instanceof Error ? error.message : String(error)}</p>
    </div>
  );
}

export function LiveDot({ label = "En direct", tone = "up" }: { label?: string; tone?: "up" | "gold" }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] font-normal text-dim">
      <span className={clsx("h-1.5 w-1.5 rounded-full", tone === "up" ? "bg-up" : "bg-gold")} />
      {label}
    </span>
  );
}

export function Sparkline({ data, width = 90, height = 26, className, color }: { data: number[]; width?: number; height?: number; className?: string; color?: string }) {
  if (!data || data.length < 2) return <svg width={width} height={height} />;
  const min = Math.min(...data), max = Math.max(...data);
  const r = max - min || 1;
  const pts = data.map((v, i) => `${((i / (data.length - 1)) * width).toFixed(1)},${(height - 2 - ((v - min) / r) * (height - 4)).toFixed(1)}`);
  const c = color || (data.at(-1)! >= data[0] ? "var(--color-up)" : "var(--color-down)");
  return (
    <svg width={width} height={height} className={clsx("inline-block", className)} viewBox={`0 0 ${width} ${height}`} aria-hidden>
      <polyline points={pts.join(" ")} fill="none" stroke={c} strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

/** Réglette graduée : la valeur en grand, et sa place entre le minimum et le maximum. */
export function Meter({ value, min = -100, max = 100, label, sub, compact }: { value: number; min?: number; max?: number; label?: ReactNode; sub?: ReactNode; compact?: boolean }) {
  const t = Math.max(0, Math.min(1, (value - min) / (max - min)));
  const mid = (0 - min) / (max - min);
  const from = min < 0 ? mid : 0.5; // le remplissage part du neutre
  const c = t > 0.6 ? "bg-up" : t < 0.4 ? "bg-down" : "bg-dim";
  const txt = t > 0.6 ? "text-up" : t < 0.4 ? "text-down" : "text-fg";
  return (
    <div className="min-w-0">
      {label && <p className="truncate text-[13px] text-dim">{label}</p>}
      <p className={clsx("num font-semibold leading-none", compact ? "mt-1 text-[26px]" : "mt-1.5 text-[40px]", txt)}>
        {min < 0 && value > 0 ? "+" : ""}{Math.round(value)}
      </p>
      <div className="relative mt-3 h-1.5 bg-panel-3" role="img" aria-label={`${Math.round(value)} sur une échelle de ${min} à ${max}`}>
        <span className={clsx("absolute inset-y-0", c)} style={{ left: `${Math.min(t, from) * 100}%`, width: `${Math.abs(t - from) * 100}%` }} />
        <span className="absolute -inset-y-1 w-0.5 bg-fg" style={{ left: `calc(${t * 100}% - 1px)` }} />
      </div>
      <div className="num mt-1.5 flex justify-between text-[12px] text-mute"><span>{min}</span>{sub && <span className="truncate px-2">{sub}</span>}<span>{max}</span></div>
    </div>
  );
}

/** Barre depuis la gauche (0 à max). */
export function Bar({ value, max = 100, tone }: { value: number; max?: number; tone?: "up" | "down" | "gold" | "neutral" }) {
  const w = Math.max(0, Math.min(100, (Math.abs(value) / max) * 100));
  return (
    <div className="h-1.5 w-full bg-panel-3">
      <div className={clsx("h-full", tone === "up" ? "bg-up" : tone === "down" ? "bg-down" : tone === "gold" ? "bg-gold" : "bg-accent")} style={{ width: `${w}%` }} />
    </div>
  );
}

/** Barre autour d'un centre : à droite si positif, à gauche si négatif (value de −max à +max). */
export function CenterBar({ value, max = 100 }: { value: number; max?: number }) {
  const w = Math.min(50, (Math.abs(value) / (max || 1)) * 50);
  return (
    <div className="relative h-1.5 w-full bg-panel-3">
      <span className={clsx("absolute inset-y-0", value >= 0 ? "bg-up" : "bg-down")} style={value >= 0 ? { left: "50%", width: `${w}%` } : { right: "50%", width: `${w}%` }} />
      <span className="absolute -inset-y-0.5 left-1/2 w-px bg-mute" />
    </div>
  );
}

/** Position sur une fourchette de 0 à 100 (COT Index). */
export function RangeMark({ value }: { value: number }) {
  return (
    <div className="relative h-1.5 w-full bg-panel-3">
      <span className="absolute inset-y-0 left-0 w-[10%] bg-down/45" /><span className="absolute inset-y-0 right-0 w-[10%] bg-up/45" />
      <span className="absolute -inset-y-1 w-[3px] bg-fg" style={{ left: `calc(${Math.max(0, Math.min(100, value))}% - 1.5px)` }} />
    </div>
  );
}

/** Chiffre avec son intitulé. */
export function Fact({ label, children, className, size = "md" }: { label: ReactNode; children: ReactNode; className?: string; size?: "md" | "lg" }) {
  return (
    <div className="min-w-0">
      <p className="text-[13px] text-mute">{label}</p>
      <div className={clsx("num font-semibold leading-tight", size === "lg" ? "text-[24px]" : "text-[18px]", className)}>{children}</div>
    </div>
  );
}
