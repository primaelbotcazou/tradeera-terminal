"use client";
import clsx from "clsx";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { fmtNum } from "@/lib/format";
import { useTween } from "@/lib/useFlash";

export type Tone = "up" | "down" | "gold" | "blue" | "neutral" | "violet";
const TEXT: Record<Tone, string> = { up: "text-up", down: "text-down", gold: "text-gold", blue: "text-accent", violet: "text-accent", neutral: "text-dim" };

/** Plaque du plan de travail (le relief vient de `.desk`, dans globals.css). */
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

/** Choix exclusif : une plaque éclairée glisse sous l'option active. */
export function Segmented<T extends string>({ value, options, onChange, size = "sm", scroll }: {
  value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; size?: "sm" | "xs";
  /** Longue liste : une seule ligne, qui défile si la place manque */
  scroll?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const place = () => {
      const b = el.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (b) setThumb((t) => (t && t.left === b.offsetLeft && t.top === b.offsetTop && t.width === b.offsetWidth ? t : { left: b.offsetLeft, top: b.offsetTop, width: b.offsetWidth, height: b.offsetHeight }));
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
  }, [value, options.length]);
  const bar = (
    <div ref={box} className={clsx("groove relative flex items-center !rounded-lg p-[3px]", scroll ? "w-max" : "w-fit flex-wrap")}>
      {thumb && <span className="lit absolute rounded-md transition-all duration-300 ease-out" style={thumb} />}
      {options.map((o) => (
        <button key={o.value} onClick={() => onChange(o.value)} aria-pressed={value === o.value}
          className={clsx("relative whitespace-nowrap rounded-md font-medium transition-colors max-lg:min-h-10", size === "sm" ? "px-3.5 py-1.5 text-[14px]" : "px-2.5 py-1 text-[13px]",
            value === o.value ? "text-white" : "text-mute hover:text-fg")}>
          {o.label}
        </button>
      ))}
    </div>
  );
  return scroll ? <ScrollX active={value}>{bar}</ScrollX> : bar;
}

/** Une ligne plus large que l'écran : le bord droit s'efface tant qu'il reste à voir, et l'option choisie reste visible. */
export function ScrollX({ children, active, className }: { children: ReactNode; active?: string; className?: string }) {
  const el = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const look = () => { const e = el.current; if (e) setMore(e.scrollWidth - e.clientWidth - e.scrollLeft > 4); };
  useEffect(() => {
    if (!el.current) return;
    const ro = new ResizeObserver(look);
    ro.observe(el.current);
    if (el.current.firstElementChild) ro.observe(el.current.firstElementChild);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const e = el.current, b = e?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (e && b && (b.offsetLeft < e.scrollLeft || b.offsetLeft + b.offsetWidth > e.scrollLeft + e.clientWidth - 24)) e.scrollLeft = b.offsetLeft - e.clientWidth / 2 + b.offsetWidth / 2;
  }, [active]);
  return <div ref={el} onScroll={look} className={clsx("no-bar max-w-full overflow-x-auto", more && "[mask-image:linear-gradient(90deg,#000_calc(100%-32px),transparent)]", className)}>{children}</div>;
}

/** Choix multiple : une case cochée par option retenue. */
export function Check({ on, onClick, children, className }: { on: boolean; onClick: () => void; children: ReactNode; className?: string }) {
  return (
    <button onClick={onClick} aria-pressed={on} className={clsx("flex items-center gap-1.5 whitespace-nowrap py-1 text-[13px] max-lg:min-h-10", on ? "text-fg" : "text-mute hover:text-dim", className)}>
      <span className={clsx("grid h-3.5 w-3.5 shrink-0 place-items-center rounded-xs border", on ? "border-electric-2 bg-electric-2" : "border-line-2")}>
        {on && <svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="#fff" strokeWidth="2"><path d="m2.5 6 2.5 2.5 4.5-5" /></svg>}
      </span>
      {children}
    </button>
  );
}

/** Nombre dont les chiffres roulent quand la valeur change, comme un compteur. */
export function Rolling({ children, className }: { children: string; className?: string }) {
  const chars = [...children];
  return (
    <span className={clsx("num inline-flex overflow-clip leading-[1.1]", className)} aria-label={children} role="text">
      {chars.map((c, i) => {
        // Les colonnes sont comptées depuis la droite : un chiffre de plus à gauche ne décale pas les autres
        const key = chars.length - i;
        return /\d/.test(c) ? (
          <span key={key} aria-hidden className="relative inline-block">
            <span className="invisible">{c}</span>
            <span className="absolute inset-x-0 top-0 flex flex-col transition-transform duration-500 ease-out" style={{ transform: `translateY(-${Number(c) * 10}%)` }}>
              {"0123456789".split("").map((d) => <span key={d} className="h-[1.1em]">{d}</span>)}
            </span>
          </span>
        ) : <span key={key} aria-hidden className="whitespace-pre">{c}</span>;
      })}
    </span>
  );
}

/** Anneau d'intensité sur 100 : en or quand cela compte, gris sinon. Jamais en vert ou en rouge, réservés au sens du marché. */
export function Ring({ value, size = 42, children }: { value: number; size?: number; children?: ReactNode }) {
  const v = useTween(value);
  const strong = value >= 25;
  const c = strong ? "var(--color-gold)" : "var(--color-mute)";
  return (
    <span className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg viewBox="0 0 40 40" className="absolute inset-0 -rotate-90" aria-hidden style={value >= 50 ? { filter: `drop-shadow(0 0 6px color-mix(in srgb, ${c} 65%, transparent))` } : undefined}>
        <circle cx="20" cy="20" r="17" fill="none" stroke="rgb(6 8 24 / .6)" strokeWidth="4" />
        <circle cx="20" cy="20" r="17" fill="none" stroke={c} strokeWidth={value >= 50 ? 4 : 3} strokeLinecap="round" pathLength="100" strokeDasharray={`${Math.max(0.1, v)} 100`} />
      </svg>
      <span className="num relative font-semibold leading-none" style={{ color: strong ? "var(--color-fg)" : "var(--color-dim)", fontSize: size * 0.34 }}>{children ?? Math.round(v)}</span>
    </span>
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
    <div className="flex h-full min-h-24 flex-col justify-center gap-1 rounded-lg bg-down/8 px-4 py-3">
      <p className="text-[14px] font-semibold text-fg">Cette source ne répond pas pour le moment</p>
      <p className="text-[13px] text-dim">{hint ?? "Nouvel essai automatique dans quelques instants."}</p>
      <p className="text-[12px] text-mute">{error instanceof Error ? error.message : String(error)}</p>
    </div>
  );
}

/** Point qui émet une onde : la donnée arrive en direct */
export function PulseDot({ className, still }: { className: string; still?: boolean }) {
  return (
    <span className="relative inline-block h-1.5 w-1.5">
      {!still && <span className={clsx("ping-soft absolute inset-0 rounded-full", className)} />}
      <span className={clsx("absolute inset-0 rounded-full", className)} />
    </span>
  );
}

export function LiveDot({ label = "En direct", tone = "up" }: { label?: string; tone?: "up" | "gold" }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] font-normal text-dim">
      <PulseDot className={tone === "up" ? "bg-up" : "bg-gold"} />
      {label}
    </span>
  );
}

export function Sparkline({ data, width = 90, height = 26, className, color }: { data: number[]; width?: number; height?: number; className?: string; color?: string }) {
  const id = useId();
  if (!data || data.length < 2) return <svg width={width} height={height} />;
  const min = Math.min(...data), max = Math.max(...data);
  const r = max - min || 1;
  const xy = data.map((v, i) => [(i / (data.length - 1)) * (width - 4), height - 3 - ((v - min) / r) * (height - 6)]);
  const pts = xy.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const c = color || (data.at(-1)! >= data[0] ? "var(--color-up)" : "var(--color-down)");
  const [ex, ey] = xy.at(-1)!;
  return (
    <svg width={width} height={height} className={clsx("inline-block shrink-0", className)} viewBox={`0 0 ${width} ${height}`} aria-hidden>
      <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={c} stopOpacity=".32" /><stop offset="1" stopColor={c} stopOpacity="0" /></linearGradient></defs>
      <polygon points={`0,${height} ${pts} ${ex},${height}`} fill={`url(#${id})`} />
      <polyline points={pts} fill="none" stroke={c} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" pathLength="1" style={{ animation: "draw 1s var(--ease-out)" }} />
      <circle cx={ex} cy={ey} r="2" fill={c} />
    </svg>
  );
}

/** Réglette graduée : la valeur en grand, et sa place entre le minimum et le maximum. */
export function Meter({ value, min = -100, max = 100, label, sub, compact }: { value: number; min?: number; max?: number; label?: ReactNode; sub?: ReactNode; compact?: boolean }) {
  const shown = useTween(value);
  const t = Math.max(0, Math.min(1, (value - min) / (max - min)));
  const mid = (0 - min) / (max - min);
  const from = min < 0 ? mid : 0.5; // le remplissage part du neutre
  const c = t > 0.6 ? "fill-up" : t < 0.4 ? "fill-down" : "bg-dim";
  const txt = t > 0.6 ? "text-up" : t < 0.4 ? "text-down" : "text-fg";
  return (
    <div className="min-w-0">
      {label && <p className="truncate text-[13px] text-dim">{label}</p>}
      <p className={clsx("num font-semibold leading-none", compact ? "mt-1 text-[26px]" : "mt-1.5 text-[40px]", txt)}>
        {min < 0 && value > 0 ? "+" : ""}{fmtNum(shown, 0)}
      </p>
      <div className="groove relative mt-3.5 h-2" role="img" aria-label={`${Math.round(value)} sur une échelle de ${min} à ${max}`}>
        <span className={clsx("absolute inset-y-0 rounded-full transition-all duration-700 ease-out", c)} style={{ left: `${Math.min(t, from) * 100}%`, width: `${Math.abs(t - from) * 100}%` }} />
        <span className="knob absolute -inset-y-[3px] w-1.5 transition-all duration-700 ease-out" style={{ left: `calc(${t * 100}% - 3px)` }} />
      </div>
      <div className="num mt-2 flex justify-between text-[12px] text-mute"><span>{fmtNum(min, 0)}</span>{sub && <span className="truncate px-2">{sub}</span>}<span>{max}</span></div>
    </div>
  );
}

/** Barre depuis la gauche (0 à max). */
export function Bar({ value, max = 100, tone }: { value: number; max?: number; tone?: "up" | "down" | "gold" | "neutral" }) {
  const w = Math.max(0, Math.min(100, (Math.abs(value) / max) * 100));
  return (
    <div className="groove h-2 w-full">
      <div className={clsx("grow-x h-full origin-left rounded-full transition-[width] duration-500", tone === "up" ? "fill-up" : tone === "down" ? "fill-down" : tone === "gold" ? "fill-gold" : "fill-blue")} style={{ width: `${w}%` }} />
    </div>
  );
}

/** Barre autour d'un centre : à droite si positif, à gauche si négatif (value de −max à +max). */
export function CenterBar({ value, max = 100 }: { value: number; max?: number }) {
  const w = Math.min(50, (Math.abs(value) / (max || 1)) * 50);
  return (
    <div className="groove relative h-2 w-full">
      <span className={clsx("grow-x absolute inset-y-0 transition-[width] duration-500", value >= 0 ? "fill-up origin-left rounded-r-full" : "fill-down origin-right rounded-l-full")} style={value >= 0 ? { left: "50%", width: `${w}%` } : { right: "50%", width: `${w}%` }} />
      <span className="absolute -inset-y-0.5 left-1/2 w-px bg-mute" />
    </div>
  );
}

/** Position sur une fourchette de 0 à 100 (COT Index). */
export function RangeMark({ value }: { value: number }) {
  return (
    <div className="groove relative h-1.5 w-full">
      <span className="absolute inset-y-0 left-0 w-[12%] rounded-l-full bg-linear-to-r from-down/80 to-down/10" /><span className="absolute inset-y-0 right-0 w-[12%] rounded-r-full bg-linear-to-l from-up/80 to-up/10" />
      <span className="knob absolute -inset-y-0.5 w-1.5" style={{ left: `calc(${Math.max(0, Math.min(100, value))}% - 3px)` }} />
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
