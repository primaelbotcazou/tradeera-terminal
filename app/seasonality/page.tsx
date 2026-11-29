"use client";
import { useMemo, useState } from "react";
import clsx from "clsx";
import { useApi } from "@/lib/useApi";
import { Panel, Segmented, Skeleton, ErrorState, Badge } from "@/components/ui";
import EChart, { AXIS, TOOLTIP } from "@/components/charts/EChart";
import AssetPicker from "@/components/widgets/AssetPicker";
import { useMounted } from "@/lib/useMounted";
import { MONTHS, fmtPct, fmtNum, tone, heatColor } from "@/lib/format";

interface Season {
  id: string; name: string; years: number[];
  monthly: { month: number; avg: number; median: number; winRate: number; best: number; worst: number }[];
  path: { day: number; avg: number }[]; current: { day: number; value: number }[]; yearly: { year: number; ret: number }[];
}

const dayLabel = (d: number) => { const dt = new Date(Date.UTC(2023, 0, d)); return `${dt.getUTCDate()} ${MONTHS[dt.getUTCMonth()]}`; };

export default function SeasonalityPage() {
  const [asset, setAsset] = useState("XAUUSD");
  const [years, setYears] = useState<"5" | "10" | "15" | "20">("15");
  const { data, error, isLoading } = useApi<Season>(`/api/seasonality?id=${asset}&years=${years}`, 3600);
  const mounted = useMounted();
  const today = Math.floor((Date.now() - Date.UTC(new Date().getUTCFullYear(), 0, 1)) / 864e5) + 1;
  const m = new Date().getMonth();

  const pathOpt = useMemo(() => {
    if (!data) return {};
    const cur = new Map(data.current.map((c) => [c.day, c.value]));
    const days = data.path.map((p) => p.day);
    return {
      tooltip: { ...TOOLTIP, valueFormatter: (v: number) => (v == null ? "—" : fmtPct(v)) },
      legend: { top: 0, textStyle: { color: "#8a96a8", fontSize: 11 }, icon: "rect", itemWidth: 14, itemHeight: 3 },
      grid: { left: 50, right: 20, top: 34, bottom: 30 },
      xAxis: { type: "category", data: days.map(dayLabel), ...AXIS, axisLabel: { ...AXIS.axisLabel, interval: 30 } },
      yAxis: { type: "value", ...AXIS, axisLabel: { ...AXIS.axisLabel, formatter: (v: number) => `${v}%` } },
      series: [
        { name: `Moyenne ${data.years.length} ans`, type: "line", data: data.path.map((p) => +p.avg.toFixed(3)), showSymbol: false, smooth: 0.3, lineStyle: { width: 2.2, color: "#e8b64c" },
          areaStyle: { color: { type: "linear", x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: "rgba(232,182,76,.2)" }, { offset: 1, color: "rgba(232,182,76,0)" }] } },
          markLine: { silent: true, symbol: "none", lineStyle: { color: "#4c8dff", type: "dashed" }, label: { color: "#4c8dff", formatter: "Aujourd'hui", fontSize: 10 }, data: [{ xAxis: dayLabel(today) }] } },
        { name: `${new Date().getFullYear()}`, type: "line", data: days.map((d) => (cur.has(d) ? +cur.get(d)!.toFixed(3) : null)), showSymbol: false, connectNulls: true, lineStyle: { width: 1.6, color: "#4c8dff" } },
      ],
    };
  }, [data, today]);

  const monthOpt = useMemo(() => {
    if (!data) return {};
    return {
      tooltip: { ...TOOLTIP, axisPointer: { type: "shadow" } },
      grid: { left: 50, right: 50, top: 20, bottom: 30 },
      xAxis: { type: "category", data: MONTHS, ...AXIS },
      yAxis: [
        { type: "value", ...AXIS, axisLabel: { ...AXIS.axisLabel, formatter: (v: number) => `${v}%` } },
        { type: "value", min: 0, max: 100, ...AXIS, splitLine: { show: false }, axisLabel: { ...AXIS.axisLabel, formatter: (v: number) => `${v}%` } },
      ],
      series: [
        { name: "Rendement moyen", type: "bar", data: data.monthly.map((x, i) => ({ value: +x.avg.toFixed(2), itemStyle: { color: x.avg >= 0 ? "#1fcf8a" : "#f2475e", opacity: i === m ? 1 : 0.7, borderRadius: x.avg >= 0 ? [4, 4, 0, 0] : [0, 0, 4, 4] } })), barWidth: "55%" },
        { name: "% années positives", type: "line", yAxisIndex: 1, data: data.monthly.map((x) => +x.winRate.toFixed(0)), symbol: "circle", symbolSize: 6, lineStyle: { color: "#e8b64c", width: 1.5 }, itemStyle: { color: "#e8b64c" } },
      ],
    };
  }, [data, m]);

  const cm = mounted ? data?.monthly[m] : undefined;
  const nm = mounted ? data?.monthly[(m + 1) % 12] : undefined;

  return (
    <div className="space-y-4 fade-in">
      <div className="grid gap-4 md:grid-cols-3">
        {[{ t: mounted ? `Mois en cours · ${MONTHS[m]}` : "Mois en cours", x: cm }, { t: mounted ? `Mois prochain · ${MONTHS[(m + 1) % 12]}` : "Mois prochain", x: nm }].map(({ t, x }) => (
          <Panel key={t} title={t} subtitle={data ? `${data.name} · ${data.years.length} ans` : ""}>
            {x ? (
              <div className="flex items-end justify-between">
                <div><p className={clsx("num text-3xl font-bold", tone(x.avg))}>{fmtPct(x.avg)}</p><p className="text-[11px] text-mute">rendement moyen · médiane {fmtPct(x.median)}</p></div>
                <div className="text-right"><Badge tone={x.winRate >= 60 ? "up" : x.winRate <= 40 ? "down" : "neutral"}>{fmtNum(x.winRate, 0)}% positifs</Badge><p className="num mt-1 text-[10.5px] text-mute">max {fmtPct(x.best, 1)} · min {fmtPct(x.worst, 1)}</p></div>
              </div>
            ) : <Skeleton className="h-14" />}
          </Panel>
        ))}
        <Panel title="Paramètres">
          <div className="flex flex-wrap items-center gap-2"><AssetPicker value={asset} onChange={setAsset} />
            <Segmented value={years} onChange={setYears} size="xs" options={[{ value: "5", label: "5 ans" }, { value: "10", label: "10 ans" }, { value: "15", label: "15 ans" }, { value: "20", label: "20 ans" }]} /></div>
          <p className="mt-3 text-[11px] text-mute">Données journalières Yahoo Finance. L&apos;année en cours est exclue des moyennes.</p>
        </Panel>
      </div>
      {error ? <ErrorState error={error} /> : (
        <>
          <Panel title="Trajectoire saisonnière" subtitle="Performance cumulée moyenne depuis le 1er janvier, comparée à l'année en cours">
            {isLoading && !data ? <Skeleton className="h-[360px]" /> : <EChart option={pathOpt} height={360} />}
          </Panel>
          <div className="grid gap-4 xl:grid-cols-[1.3fr_1fr]">
            <Panel title="Rendements mensuels moyens" subtitle="Barres : rendement moyen · courbe : % d'années positives">
              {isLoading && !data ? <Skeleton className="h-[300px]" /> : <EChart option={monthOpt} height={300} />}
            </Panel>
            <Panel title="Performance annuelle" subtitle="Du 1er janvier au 31 décembre">
              <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-5">
                {[...(data?.yearly || [])].reverse().map((y) => (
                  <div key={y.year} className="rounded-lg px-2 py-2 text-center" style={{ background: heatColor(y.ret, 25) }}>
                    <p className="text-[10.5px] text-white/70">{y.year}</p><p className="num text-[12px] font-bold text-white">{fmtPct(y.ret, 1)}</p>
                  </div>
                ))}
              </div>
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
