"use client";
import clsx from "clsx";
import { useTween } from "@/lib/useFlash";
import type { ReactNode } from "react";

export function Panel({ title, subtitle, right, children, className, bodyClass, halo }: {
  title?: ReactNode; subtitle?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; bodyClass?: string;
  halo?: "up" | "down" | "gold" | "electric";
}) {
  return (
    <section className={clsx("panel flex min-w-0 flex-col", halo && `halo halo-${halo}`, className)}>
      {(title || right) && (
        <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0">
            <h2 className="font-display truncate text-[17px] leading-tight text-fg">{title}</h2>
            {subtitle && <p className="mt-0.5 truncate text-[11px] text-mute">{subtitle}</p>}
          </div>
          {right && <div className="flex shrink-0 items-center gap-2">{right}</div>}
        </header>
      )}
      <div className={clsx("min-h-0 flex-1", bodyClass ?? "p-4")}>{children}</div>
    </section>
  );
}

export function Segmented<T extends string>({ value, options, onChange, size = "sm" }: {
  value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; size?: "sm" | "xs";
}) {
  return (
    <div className="inline-flex rounded-lg border border-line bg-panel-2 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={clsx(
            "rounded-md font-medium transition-colors",
            size === "sm" ? "px-2.5 py-1 text-xs" : "px-2 py-0.5 text-[11px]",
            value === o.value ? "bg-electric text-white shadow-[0_0_14px_-4px_rgba(52,50,199,.9)]" : "text-dim hover:text-fg",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Badge({ children, tone = "neutral", className }: { children: ReactNode; tone?: "up" | "down" | "gold" | "blue" | "neutral" | "violet"; className?: string }) {
  const t = {
    up: "bg-up/10 text-up ring-up/25",
    down: "bg-down/10 text-down ring-down/25",
    gold: "bg-gold/10 text-gold ring-gold/25",
    blue: "bg-blue/10 text-blue ring-blue/25",
    violet: "bg-violet/10 text-violet ring-violet/25",
    neutral: "bg-panel-3 text-dim ring-line-2",
  }[tone];
  return <span className={clsx("inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset", t, className)}>{children}</span>;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx("skeleton", className)} />;
}

export function ErrorState({ error, hint }: { error: unknown; hint?: string }) {
  return (
    <div className="flex h-full min-h-24 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-down/30 bg-down/5 p-4 text-center">
      <p className="text-xs font-semibold text-down">Source momentanément indisponible</p>
      <p className="text-[11px] text-mute">{error instanceof Error ? error.message : String(error)}</p>
      {hint && <p className="text-[11px] text-dim">{hint}</p>}
    </div>
  );
}

export function LiveDot({ label = "LIVE", tone = "up" }: { label?: string; tone?: "up" | "gold" }) {
  return (
    <span className={clsx("inline-flex items-center gap-1.5 text-[10px] font-bold tracking-widest", tone === "up" ? "text-up" : "text-gold")}>
      <span className={clsx("live-dot h-1.5 w-1.5 rounded-full", tone === "up" ? "bg-up" : "bg-gold")} />
      {label}
    </span>
  );
}

export function Sparkline({ data, width = 90, height = 26, className, color }: { data: number[]; width?: number; height?: number; className?: string; color?: string }) {
  if (!data || data.length < 2) return <svg width={width} height={height} />;
  const min = Math.min(...data), max = Math.max(...data);
  const r = max - min || 1;
  const pts = data.map((v, i) => [(i / (data.length - 1)) * width, height - 2 - ((v - min) / r) * (height - 4)]);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  const c = color || (data.at(-1)! >= data[0] ? "var(--color-up)" : "var(--color-down)");
  const id = `sg${Math.round(Math.abs(data[0] * 1000 + data.length + width))}`;
  return (
    <svg width={width} height={height} className={className} viewBox={`0 0 ${width} ${height}`}>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={c} stopOpacity=".28" />
          <stop offset="1" stopColor={c} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${d} L${width},${height} L0,${height} Z`} fill={`url(#${id})`} className="spark-fill" />
      <path d={d} fill="none" stroke={c} strokeWidth="1.4" strokeLinejoin="round" pathLength={1} className="spark-draw" />
    </svg>
  );
}

// Jauge demi-cercle : value de min à max
export function Gauge({ value: target, min = -100, max = 100, label, sub, size = 150 }: { value: number; min?: number; max?: number; label?: string; sub?: string; size?: number }) {
  // Départ au milieu puis glissement vers la valeur : la jauge « se remplit » à l'affichage.
  const value = useTween(target, 1100);
  const t = Math.max(0, Math.min(1, (value - min) / (max - min)));
  const r = size / 2 - 10, cx = size / 2, cy = size / 2;
  const a = Math.PI * (1 - t);
  const x = cx + r * Math.cos(a), y = cy - r * Math.sin(a);
  const color = t > 0.6 ? "var(--color-up)" : t < 0.4 ? "var(--color-down)" : "var(--color-gold)";
  const id = `g${size}${label ?? ""}`.replace(/\W/g, "");
  return (
    <div className="flex flex-col items-center">
      <svg width={size} height={size / 2 + 14} viewBox={`0 0 ${size} ${size / 2 + 14}`}>
        <defs>
          <linearGradient id={id} x1="0" x2="1">
            <stop offset="0" stopColor="var(--color-down)" />
            <stop offset=".5" stopColor="var(--color-gold)" />
            <stop offset="1" stopColor="var(--color-up)" />
          </linearGradient>
        </defs>
        <path d={`M${cx - r},${cy} A${r},${r} 0 0 1 ${cx + r},${cy}`} fill="none" stroke="var(--color-panel-3)" strokeWidth="9" strokeLinecap="round" />
        <path d={`M${cx - r},${cy} A${r},${r} 0 0 1 ${cx + r},${cy}`} fill="none" stroke={`url(#${id})`} strokeOpacity=".9" strokeWidth="9" strokeLinecap="round"
          strokeDasharray={`${Math.PI * r * t} ${Math.PI * r}`} />
        <circle cx={x} cy={y} r="9" fill={color} opacity=".18" className="gauge-glow" />
        <circle cx={x} cy={y} r="6" fill="var(--color-bg)" stroke={color} strokeWidth="3" />
        <text x={cx} y={cy - 4} textAnchor="middle" className="num" fill="var(--color-fg)" fontSize={size / 6.2} fontWeight="700">
          {Math.round(value)}
        </text>
      </svg>
      {label && <p className="-mt-1 text-xs font-semibold text-fg">{label}</p>}
      {sub && <p className="text-[11px] text-mute">{sub}</p>}
    </div>
  );
}

export function Bar({ value, max = 100, tone }: { value: number; max?: number; tone?: "up" | "down" | "gold" }) {
  const w = Math.max(0, Math.min(100, (Math.abs(value) / max) * 100));
  const c = tone === "up" ? "bg-up" : tone === "down" ? "bg-down" : "bg-gold";
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-panel-3">
      <div className={clsx("bar-grow h-full rounded-full transition-[width] duration-700 ease-out", c)} style={{ width: `${w}%` }} />
    </div>
  );
}
