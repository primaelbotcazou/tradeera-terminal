"use client";
import { useEffect, useRef, useState } from "react";

/** Renvoie "flash-up" / "flash-down" pendant un court instant quand la valeur change. */
export function useFlash(value: number | undefined, ms = 900) {
  const last = useRef(value);
  const [flash, setFlash] = useState<"" | "flash-up" | "flash-down">("");
  useEffect(() => {
    if (value == null || last.current == null) { last.current = value; return; }
    if (value !== last.current) {
      setFlash(value > last.current ? "flash-up" : "flash-down");
      last.current = value;
      const t = setTimeout(() => setFlash(""), ms);
      return () => clearTimeout(t);
    }
  }, [value, ms]);
  return flash;
}

/** Valeur animée (interpolation douce) vers la cible : jauges, compteurs. */
export function useTween(target: number, duration = 900) {
  const [v, setV] = useState(target);
  const from = useRef(target);
  const cur = useRef(target);
  useEffect(() => {
    from.current = cur.current;
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / duration);
      const e = 1 - Math.pow(1 - k, 3);
      cur.current = from.current + (target - from.current) * e;
      setV(cur.current);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return v;
}
