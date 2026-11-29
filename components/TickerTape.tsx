"use client";
import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { useApi } from "@/lib/useApi";
import { useBinanceTrade } from "@/lib/useBinance";
import { fmtNum, fmtPct } from "@/lib/format";

export interface QuoteDTO { id: string; name: string; digits: number; price: number; change: number; changePct: number; spark: number[] }

function Item({ q, live }: { q: QuoteDTO; live?: number }) {
  const price = live ?? q.price;
  const prev = q.price - q.change;
  const pct = prev ? ((price - prev) / prev) * 100 : q.changePct;
  const last = useRef(price);
  const [flash, setFlash] = useState<"" | "flash-up" | "flash-down">("");
  useEffect(() => {
    if (price !== last.current) {
      setFlash(price > last.current ? "flash-up" : "flash-down");
      last.current = price;
      const t = setTimeout(() => setFlash(""), 900);
      return () => clearTimeout(t);
    }
  }, [price]);
  return (
    <div className={clsx("flex items-center gap-2 rounded px-3 py-1.5", flash)}>
      <span className="text-[11px] font-semibold text-dim">{q.name}</span>
      <span className="num text-[11.5px] text-fg">{fmtNum(price, q.digits > 3 ? 4 : q.digits)}</span>
      <span className={clsx("num text-[11px]", pct >= 0 ? "text-up" : "text-down")}>{fmtPct(pct)}</span>
    </div>
  );
}

export default function TickerTape() {
  const { data } = useApi<QuoteDTO[]>("/api/quotes", 20);
  const btc = useBinanceTrade("btcusdt");
  const eth = useBinanceTrade("ethusdt");
  if (!data?.length) return <div className="h-[33px] border-t border-line" />;
  const items = [...data, ...data];
  return (
    <div className="relative overflow-hidden border-t border-line">
      <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-10 bg-gradient-to-r from-bg to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-10 bg-gradient-to-l from-bg to-transparent" />
      <div className="marquee flex w-max">
        {items.map((q, i) => (
          <Item key={i} q={q} live={q.id === "BTCUSD" ? btc?.price : q.id === "ETHUSD" ? eth?.price : undefined} />
        ))}
      </div>
    </div>
  );
}
