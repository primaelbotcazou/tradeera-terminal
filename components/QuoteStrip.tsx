"use client";
import clsx from "clsx";
import { useApi } from "@/lib/useApi";
import { useBinanceTrade } from "@/lib/useBinance";
import { useFlash } from "@/lib/useFlash";
import { fmtMove, fmtPrice } from "@/lib/format";

export interface QuoteDTO { id: string; name: string; digits: number; price: number; change: number; changePct: number; spark: number[] }

/** Prix et variation du jour, avec le dernier prix du flux temps réel s'il y en a un */
export function liveQuote(q: QuoteDTO, live?: number) {
  const price = live ?? q.price;
  const prev = q.price - q.change;
  // Sans prix en direct, la variation publiée par la source : la même partout
  return { price, pct: live != null && prev ? ((price - prev) / prev) * 100 : q.changePct };
}

function Item({ q, live }: { q: QuoteDTO; live?: number }) {
  const { price, pct } = liveQuote(q, live);
  return (
    <span className="num flex shrink-0 items-baseline gap-2 text-[13px]">
      <span className="text-dim">{q.name}</span>
      <span className={clsx("text-fg", useFlash(price))}>{fmtPrice(q.id, price, q.digits > 3 ? 4 : q.digits)}</span>
      <span className={pct >= 0 ? "text-up" : "text-down"}>{fmtMove(q.id, pct, price)}</span>
    </span>
  );
}

export default function QuoteStrip() {
  const { data } = useApi<QuoteDTO[]>("/api/quotes", 5);
  const btc = useBinanceTrade("btcusdt");
  const eth = useBinanceTrade("ethusdt");
  return (
    <div className="no-bar flex h-9 items-center gap-7 overflow-x-auto border-t border-line px-5">
      {data?.map((q) => <Item key={q.id} q={q} live={q.id === "BTCUSD" ? btc?.price : q.id === "ETHUSD" ? eth?.price : undefined} />)}
    </div>
  );
}
