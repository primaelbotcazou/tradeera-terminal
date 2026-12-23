"use client";
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import clsx from "clsx";
import { useApi } from "@/lib/useApi";
import { useBinanceTrade } from "@/lib/useBinance";
import { useFlash } from "@/lib/useFlash";
import { useAsset } from "@/lib/useAsset";
import { fmtMove, fmtPrice, tone } from "@/lib/format";
import { liveQuote, type QuoteDTO } from "./QuoteStrip";

/** Pages qui suivent l'actif choisi ; ailleurs, un clic ouvre le graphique */
const LINKED = ["/chart", "/macro", "/trump", "/cot", "/seasonality"];
const ORDER = ["XAUUSD", "NDX", "SPX", "EURUSD", "WTI", "BTCUSD", "DAX", "GBPUSD", "USDJPY", "DXY", "US10Y", "VIX", "ETHUSD"];

function Row({ q, live, on, onClick }: { q: QuoteDTO; live?: number; on: boolean; onClick: () => void }) {
  const { price, pct } = liveQuote(q, live);
  return (
    <button onClick={onClick} aria-pressed={on}
      className={clsx("num relative grid w-full grid-cols-[1fr_auto_3.7rem] items-baseline gap-2 rounded-md py-[5px] [.tight_&]:py-[3px] max-lg:min-h-10 max-lg:items-center pl-3 pr-1.5 text-left text-[13px] transition-colors", on ? "bg-white/9 text-fg" : "text-dim hover:bg-white/5 hover:text-fg")}>
      {on && <span className="lit absolute inset-y-1.5 -left-1 w-[3px] rounded-full" />}
      <span className="truncate">{q.id === "US10Y" ? "US 10 ans" : q.name}</span>
      <span className={clsx("text-fg", useFlash(price))}>{fmtPrice(q.id, price, q.digits > 3 ? 4 : q.digits)}</span>
      <span className={clsx("text-right", tone(pct))}>{fmtMove(q.id, pct, price)}</span>
    </button>
  );
}

/** Marchés en direct, dans la barre de gauche. L'actif choisi suit d'une page à l'autre. */
export default function Watchlist({ onPick }: { onPick?: () => void }) {
  const { data } = useApi<QuoteDTO[]>("/api/quotes", 5);
  const btc = useBinanceTrade("btcusdt");
  const eth = useBinanceTrade("ethusdt");
  const path = usePathname();
  const router = useRouter();
  const [asset, setAsset] = useAsset();
  const linked = path === "/" || LINKED.some((p) => path.startsWith(p));
  const rows = ORDER.map((id) => data?.find((q) => q.id === id)).filter(Boolean) as QuoteDTO[];

  // Alt + flèches : marché précédent ou suivant
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown") || !rows.length) return;
      e.preventDefault();
      const i = rows.findIndex((r) => r.id === asset);
      setAsset(rows[(i + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length].id);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  });

  if (!rows.length) return null;
  return (
    <div className="px-3" title="Alt + flèche haut ou bas pour changer de marché">
      {rows.map((q) => (
        <Row key={q.id} q={q} on={linked && q.id === asset} live={q.id === "BTCUSD" ? btc?.price : q.id === "ETHUSD" ? eth?.price : undefined}
          onClick={() => { setAsset(q.id); if (!linked) router.push("/chart"); onPick?.(); }} />
      ))}
    </div>
  );
}
