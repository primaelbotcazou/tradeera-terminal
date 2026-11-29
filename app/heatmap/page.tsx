"use client";
import { useMemo, useState } from "react";
import clsx from "clsx";
import { useApi } from "@/lib/useApi";
import { Panel, Segmented, Skeleton, ErrorState, Sparkline, LiveDot } from "@/components/ui";
import EChart, { AXIS } from "@/components/charts/EChart";
import { CLASS_LABEL, type AssetClass, BY_ID } from "@/lib/instruments";
import { fmtNum, fmtPct, FLAGS, heatColor } from "@/lib/format";

interface Cell { id: string; name: string; cls: AssetClass; price: number; d1: number; w1: number; m1: number; m3: number; ytd: number; spark: number[] }
interface Heat { cells: Cell[]; strength: Record<"d1" | "w1" | "m1", { ccy: string; value: number }[]> }
type TF = "d1" | "w1" | "m1" | "m3" | "ytd";
const TF_LABEL: Record<TF, string> = { d1: "1 J", w1: "1 S", m1: "1 M", m3: "3 M", ytd: "YTD" };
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
  const strengthOpt = useMemo(() => ({
    grid: { left: 60, right: 20, top: 10, bottom: 20 },
    xAxis: { type: "value", ...AXIS, axisLabel: { ...AXIS.axisLabel, formatter: (v: number) => `${v.toFixed(1)}%` } },
    yAxis: { type: "category", data: [...strength].reverse().map((s) => `${FLAGS[s.ccy] || ""} ${s.ccy}`), ...AXIS, axisLabel: { ...AXIS.axisLabel, color: "#e7ecf3", fontSize: 11 } },
    tooltip: { trigger: "axis", backgroundColor: "rgba(10,14,20,.96)", borderColor: "#243042", textStyle: { color: "#e7ecf3" }, valueFormatter: (v: number) => fmtPct(v) },
    series: [{ type: "bar", data: [...strength].reverse().map((s) => ({ value: +s.value.toFixed(3), itemStyle: { color: s.value >= 0 ? "#1fcf8a" : "#f2475e", borderRadius: 4 } })), barWidth: "55%",
      label: { show: true, position: "right", color: "#8a96a8", fontSize: 10, formatter: (p: { value: number }) => fmtPct(p.value) } }],
  }), [strength]);

  return (
    <div className="space-y-4 fade-in">
      <Panel title={<span className="flex items-center gap-2">Heatmap multi-actifs <LiveDot /></span>} subtitle="Performance par classe d'actifs · rafraîchie toutes les 30 s"
        right={<Segmented value={tf} onChange={setTf} options={(Object.keys(TF_LABEL) as TF[]).map((k) => ({ value: k, label: TF_LABEL[k] }))} />}>
        {error ? <ErrorState error={error} /> : isLoading && !data ? <Skeleton className="h-96" /> : (
          <div className="space-y-5">
            {groups.map(([g, cells]) => (
              <div key={g}>
                <p className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-mute">{CLASS_LABEL[g]}</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
                  {cells.map((c) => (
                    <div key={c.id} className="group relative overflow-hidden rounded-xl border border-white/5 p-3 transition-transform hover:-translate-y-0.5" style={{ background: heatColor(c[tf], SCALE[tf]) }}>
                      <div className="flex items-start justify-between">
                        <div><p className="text-[12.5px] font-semibold text-white">{c.name}</p><p className="num text-[11px] text-white/70">{fmtNum(c.price, Math.min(BY_ID[c.id]?.digits ?? 2, 4))}</p></div>
                        <p className="num text-lg font-bold text-white">{fmtPct(c[tf])}</p>
                      </div>
                      <div className="mt-2 flex items-end justify-between">
                        <div className="num space-x-2 text-[10px] text-white/70">{(["d1", "w1", "m1", "ytd"] as TF[]).filter((k) => k !== tf).slice(0, 3).map((k) => <span key={k}>{TF_LABEL[k]} {fmtPct(c[k], 1)}</span>)}</div>
                        <Sparkline data={c.spark} width={60} height={20} color="rgba(255,255,255,.85)" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Force relative des devises" subtitle="Calculée à partir des paires majeures contre USD"
          right={<Segmented value={sTf} onChange={setSTf} size="xs" options={[{ value: "d1", label: "1 J" }, { value: "w1", label: "1 S" }, { value: "m1", label: "1 M" }]} />}>
          {strength.length ? <EChart option={strengthOpt} height={300} /> : <Skeleton className="h-72" />}
        </Panel>
        <Panel title="Matrice de performance" subtitle="Toutes périodes" bodyClass="p-0">
          <div className="max-h-[340px] overflow-auto">
            <table className="w-full text-[11.5px]">
              <thead className="sticky top-0 bg-panel text-[10px] uppercase tracking-wider text-mute"><tr className="border-b border-line"><th className="px-4 py-2 text-left">Actif</th>{(Object.keys(TF_LABEL) as TF[]).map((k) => <th key={k} className="px-2 text-center">{TF_LABEL[k]}</th>)}</tr></thead>
              <tbody>
                {(data?.cells || []).map((c) => (
                  <tr key={c.id} className="border-b border-line/50">
                    <td className="px-4 py-1.5 font-medium">{c.name}</td>
                    {(Object.keys(TF_LABEL) as TF[]).map((k) => (
                      <td key={k} className="px-1 py-1"><div className={clsx("num rounded px-1 py-0.5 text-center text-[11px] text-white")} style={{ background: heatColor(c[k], SCALE[k]) }}>{fmtPct(c[k], 1)}</div></td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    </div>
  );
}
