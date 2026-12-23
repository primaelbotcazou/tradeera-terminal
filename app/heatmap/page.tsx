"use client";
import { useMemo, useState } from "react";
import clsx from "clsx";
import { useApi } from "@/lib/useApi";
import { Panel, Segmented, Skeleton, ErrorState, Sparkline, CenterBar, Ccy } from "@/components/ui";
import { type AssetClass, BY_ID } from "@/lib/instruments";
import { fmtMove, fmtPct, fmtPrice, heatColor, tone } from "@/lib/format";

interface Cell { id: string; name: string; cls: AssetClass; price: number; d1: number; w1: number; m1: number; m3: number; ytd: number | null; spark: number[]; sparkM3?: number[]; sparkYtd?: number[] }
interface Heat { cells: Cell[]; strength: Record<"d1" | "w1" | "m1", { ccy: string; value: number }[]> }
type TF = "d1" | "w1" | "m1" | "m3" | "ytd";
const TF_LABEL: Record<TF, string> = { d1: "Jour", w1: "Semaine", m1: "Mois", m3: "3 mois", ytd: String(new Date().getFullYear()) };
const SCALE: Record<TF, number> = { d1: 2, w1: 4, m1: 8, m3: 15, ytd: 25 };
/** Le VIX, les cryptos et le gaz bougent bien plus que les autres : même couleur pour un même degré de surprise */
const WILD: Record<string, number> = { VIX: 4, BTCUSD: 2, ETHUSD: 2, NATGAS: 2 };
const heat = (id: string, v: number | null, tf: TF) => heatColor(v ?? 0, SCALE[tf] * (WILD[id] ?? 1));

export default function HeatmapPage() {
  const { data, error, isLoading } = useApi<Heat>("/api/heatmap", 10);
  const [tf, setTf] = useState<TF>("d1");
  // La force des devises suit la période du haut, tant qu'elle existe pour les devises
  const [sTf, setSTf] = useState<"d1" | "w1" | "m1">("d1");
  const pick = (k: TF) => { setTf(k); setSTf(k === "d1" || k === "w1" ? k : "m1"); };
  const groups = useMemo(() => {
    const order: [string, AssetClass[]][] = [["Indices", ["index"]], ["Forex", ["fx"]], ["Matières premières, crypto et taux", ["commodity", "crypto", "rates"]]];
    return order.map(([label, cls]) => [label, cls.flatMap((k) => (data?.cells || []).filter((c) => c.cls === k))] as const).filter(([, c]) => c.length);
  }, [data]);

  const strength = data?.strength[sTf] || [];
  const top = Math.max(0.01, ...strength.map((x) => Math.abs(x.value)));
  const tfs = Object.keys(TF_LABEL) as TF[];

  return (
    <div className="desk">
      <section>
        <div className="px-4 pb-2 pt-4"><Segmented scroll value={tf} onChange={pick} options={tfs.map((k) => ({ value: k, label: TF_LABEL[k] }))} /></div>
        {error ? <div className="p-5"><ErrorState error={error} /></div> : isLoading && !data ? <Skeleton className="m-5 h-96" /> : groups.map(([g, cells]) => (
          <div key={g} className="num grid px-4 pb-3 last:pb-4 md:grid-cols-[132px_minmax(0,1fr)]">
            <h2 className="px-1 py-3 text-[15px] font-semibold">{g}</h2>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
              {cells.map((c) => (
                <div key={c.id} className="tile rounded-[10px]">
                  <div className="grid h-full grid-cols-[1fr_auto] items-center gap-x-2 gap-y-1 rounded-[10px] px-4 py-3 max-sm:px-3" style={{ background: heat(c.id, c[tf], tf) }}>
                    <p className="font-medium max-sm:col-span-2 max-sm:text-[14px] sm:truncate">{c.name}</p>
                    <p className="text-right text-[18px] font-semibold max-sm:order-1 max-sm:text-left">{c[tf] == null ? "n.d." : fmtMove(c.id, c[tf]!, c.price)}</p>
                    <p className="text-[13px] max-sm:order-2 max-sm:text-right">{fmtPrice(c.id, c.price, Math.min(BY_ID[c.id]?.digits ?? 2, 4))}</p>
                    <span className="text-right max-sm:hidden" title={tf === "m3" ? "Trois mois" : tf === "ytd" ? "Depuis le 1er janvier" : "30 dernières séances"}><Sparkline data={(tf === "m3" ? c.sparkM3 : tf === "ytd" ? c.sparkYtd : null) ?? c.spark} width={64} height={18} color="rgba(255,255,255,.75)" /></span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </section>
      <div className="desk lg:grid-cols-2">
        <Panel title="Force des devises" subtitle="Calculée sur les paires majeures contre dollar"
          right={<Segmented value={sTf} onChange={setSTf} size="xs" options={[{ value: "d1", label: "Jour" }, { value: "w1", label: "Semaine" }, { value: "m1", label: "Mois" }]} />}>
          {strength.length ? strength.map((s) => (
            <div key={s.ccy} className="num flex items-center gap-4 py-[11px]"><Ccy code={s.ccy} /><CenterBar value={s.value} max={top} /><span className={clsx("w-20 shrink-0 text-right font-semibold", tone(s.value))}>{fmtPct(s.value)}</span></div>
          )) : <Skeleton className="h-72" />}
        </Panel>
        <Panel title="Toutes les périodes, variation en %" bodyClass="">
          <div className="fade-b max-h-[420px] overflow-auto">
            <table className="data">
              <thead className="sticky top-0 bg-panel"><tr><th className="text-left">Actif</th>{tfs.map((k) => <th key={k} className="text-right">{TF_LABEL[k]}</th>)}</tr></thead>
              <tbody>
                {(data?.cells || []).map((c) => (
                  <tr key={c.id}><td className="whitespace-nowrap font-medium">{c.name}</td>{tfs.map((k) => <td key={k} className="whitespace-nowrap text-right" style={{ background: heat(c.id, c[k], k) }}>{c[k] == null ? "n.d." : fmtPct(c[k], 1).replace(/\s*%$/, "")}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    </div>
  );
}
