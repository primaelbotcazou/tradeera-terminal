"use client";
import { useMemo, useState } from "react";
import clsx from "clsx";
import { useApi } from "@/lib/useApi";
import { Panel, Segmented, Skeleton, ErrorState, Sparkline, CenterBar, Ccy } from "@/components/ui";
import { CLASS_LABEL, type AssetClass, BY_ID } from "@/lib/instruments";
import { fmtNum, fmtPct, heatColor } from "@/lib/format";

interface Cell { id: string; name: string; cls: AssetClass; price: number; d1: number; w1: number; m1: number; m3: number; ytd: number; spark: number[] }
interface Heat { cells: Cell[]; strength: Record<"d1" | "w1" | "m1", { ccy: string; value: number }[]> }
type TF = "d1" | "w1" | "m1" | "m3" | "ytd";
const TF_LABEL: Record<TF, string> = { d1: "Jour", w1: "Semaine", m1: "Mois", m3: "3 mois", ytd: "Depuis janvier" };
const SCALE: Record<TF, number> = { d1: 2, w1: 4, m1: 8, m3: 15, ytd: 25 };

export default function HeatmapPage() {
  const { data, error, isLoading } = useApi<Heat>("/api/heatmap", 30);
  const [tf, setTf] = useState<TF>("d1");
  const [sTf, setSTf] = useState<"d1" | "w1" | "m1">("w1");
  const groups = useMemo(() => {
    const order: AssetClass[] = ["index", "fx", "commodity", "crypto", "rates"];
    return order.map((g) => [g, (data?.cells || []).filter((c) => c.cls === g)] as const).filter(([, c]) => c.length);
  }, [data]);

  const strength = data?.strength[sTf] || [];
  const top = Math.max(0.01, ...strength.map((x) => Math.abs(x.value)));
  const tfs = Object.keys(TF_LABEL) as TF[];

  return (
    <div className="desk">
      <section>
        <div className="border-b border-line px-3"><Segmented value={tf} onChange={setTf} options={tfs.map((k) => ({ value: k, label: TF_LABEL[k] }))} /></div>
        {error ? <div className="p-5"><ErrorState error={error} /></div> : isLoading && !data ? <Skeleton className="m-5 h-96" /> : groups.map(([g, cells]) => (
          <div key={g} className="num grid border-b border-line last:border-0 md:grid-cols-[150px_minmax(0,1fr)]">
            <h2 className="px-5 py-3 text-[15px] font-semibold">{CLASS_LABEL[g]}</h2>
            <div className="grid grid-cols-2 gap-px bg-bg sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
              {cells.map((c) => (
                <div key={c.id} className="bg-bg">
                  <div className="flex h-full items-center justify-between gap-2 px-4 py-3" style={{ background: heatColor(c[tf], SCALE[tf]) }}>
                    <div className="min-w-0"><p className="truncate font-medium">{c.name}</p><p className="text-[13px] opacity-80">{fmtNum(c.price, Math.min(BY_ID[c.id]?.digits ?? 2, 4))}</p></div>
                    <div className="text-right"><p className="text-[18px] font-semibold">{fmtPct(c[tf])}</p><Sparkline data={c.spark} width={64} height={18} color="rgba(255,255,255,.75)" /></div>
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
            <div key={s.ccy} className="num flex items-center gap-4 py-2"><Ccy code={s.ccy} /><CenterBar value={s.value} max={top} /><span className={clsx("w-20 shrink-0 text-right font-semibold", s.value >= 0 ? "text-up" : "text-down")}>{fmtPct(s.value)}</span></div>
          )) : <Skeleton className="h-72" />}
        </Panel>
        <Panel title="Toutes les périodes" bodyClass="">
          <div className="max-h-[420px] overflow-auto">
            <table className="data">
              <thead className="sticky top-0 bg-panel"><tr><th className="text-left">Actif</th>{tfs.map((k) => <th key={k} className="text-right">{TF_LABEL[k]}</th>)}</tr></thead>
              <tbody>
                {(data?.cells || []).map((c) => (
                  <tr key={c.id}><td className="font-medium">{c.name}</td>{tfs.map((k) => <td key={k} className="text-right" style={{ background: heatColor(c[k], SCALE[k]) }}>{fmtPct(c[k], 1)}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    </div>
  );
}
