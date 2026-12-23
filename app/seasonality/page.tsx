"use client";
import { useMemo, useState } from "react";
import clsx from "clsx";
import { T, alpha } from "@/lib/theme";
import { useApi } from "@/lib/useApi";
import { Panel, Segmented, Skeleton, ErrorState } from "@/components/ui";
import EChart, { AXIS, LEGEND, TOOLTIP } from "@/components/charts/EChart";
import AssetPicker from "@/components/widgets/AssetPicker";
import { useAsset } from "@/lib/useAsset";
import { useMounted } from "@/lib/useMounted";
import { MONTHS, fmtPct, fmtNum, tone, heatColor } from "@/lib/format";

interface Season {
  id: string; name: string; years: number[];
  monthly: { month: number; avg: number; median: number; winRate: number; best: number; worst: number }[];
  path: { day: number; avg: number }[]; current: { day: number; value: number }[]; yearly: { year: number; ret: number }[];
}

const dayLabel = (d: number) => { const dt = new Date(Date.UTC(2023, 0, d)); return `${dt.getUTCDate()} ${MONTHS[dt.getUTCMonth()]}`; };

export default function SeasonalityPage() {
  const [asset, setAsset] = useAsset();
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
      legend: LEGEND,
      grid: { left: 50, right: 20, top: 34, bottom: 30 },
      xAxis: { type: "category", data: days.map(dayLabel), ...AXIS, axisLabel: { ...AXIS.axisLabel, interval: 30 } },
      yAxis: { type: "value", ...AXIS, axisLabel: { ...AXIS.axisLabel, formatter: (v: number) => `${v}%` } },
      series: [
        { name: `Moyenne ${data.years.length} ans`, type: "line", data: data.path.map((p) => +p.avg.toFixed(3)), showSymbol: false, lineStyle: { width: 2, color: T.gold }, itemStyle: { color: T.gold },
          markLine: { silent: true, symbol: "none", lineStyle: { color: T.accent, type: "solid", width: 1 }, label: { color: T.accent, formatter: "Aujourd'hui", fontSize: 10 }, data: [{ xAxis: dayLabel(today) }] } },
        { name: `${new Date().getFullYear()}`, type: "line", data: days.map((d) => (cur.has(d) ? +cur.get(d)!.toFixed(3) : null)), showSymbol: false, connectNulls: true, lineStyle: { width: 2, color: T.accent }, itemStyle: { color: T.accent },
          areaStyle: { color: { type: "linear", x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: alpha(T.accent, 0.28) }, { offset: 1, color: alpha(T.accent, 0) }] } } },
      ],
    };
  }, [data, today]);

  const monthOpt = useMemo(() => {
    if (!data) return {};
    return {
      tooltip: { ...TOOLTIP, axisPointer: { type: "" } },
      grid: { left: 50, right: 50, top: 20, bottom: 30 },
      xAxis: { type: "category", data: MONTHS, ...AXIS },
      yAxis: [
        { type: "value", ...AXIS, axisLabel: { ...AXIS.axisLabel, formatter: (v: number) => `${v}%` } },
        { type: "value", min: 0, max: 100, ...AXIS, splitLine: { show: false }, axisLabel: { ...AXIS.axisLabel, formatter: (v: number) => `${v}%` } },
      ],
      series: [
        { name: "Rendement moyen", type: "bar", data: data.monthly.map((x, i) => ({ value: +x.avg.toFixed(2), itemStyle: { color: x.avg >= 0 ? T.up : T.down, opacity: i === m ? 1 : 0.7 } })), barWidth: "55%" },
        { name: "% années positives", type: "line", yAxisIndex: 1, data: data.monthly.map((x) => +x.winRate.toFixed(0)), symbol: "circle", symbolSize: 7, lineStyle: { width: 0 }, itemStyle: { color: T.gold } },
      ],
    };
  }, [data, m]);

  const cm = mounted ? data?.monthly[m] : undefined;
  const nm = mounted ? data?.monthly[(m + 1) % 12] : undefined;

  const months = [{ i: m, t: "Ce mois-ci", x: cm }, { i: (m + 1) % 12, t: "Le mois prochain", x: nm }];

  return (
    <div className="desk">
      <div className="desk lg:grid-cols-[auto_1fr_1fr]">
        <section className="flex flex-col justify-between gap-2 px-5 py-4 lg:w-80">
          <AssetPicker value={asset} onChange={setAsset} large />
          <div className="-ml-2"><Segmented value={years} onChange={setYears} size="xs" options={[{ value: "5", label: "5 ans" }, { value: "10", label: "10 ans" }, { value: "15", label: "15 ans" }, { value: "20", label: "20 ans" }]} /></div>
        </section>
        {months.map(({ i, t, x }) => (
          <section key={t} className="px-5 py-4">
            {x ? (
              <>
                <p className="text-[13px] text-mute">{t}, {MONTHS[i].toLowerCase()}</p>
                <p className={clsx("num text-[28px] font-semibold leading-tight", tone(x.avg))}>{fmtPct(x.avg)}</p>
                <p className="num text-[13px] text-dim">En hausse {fmtNum(x.winRate, 0)} % des années. Meilleure {fmtPct(x.best, 1)}, pire {fmtPct(x.worst, 1)}.</p>
              </>
            ) : <Skeleton className="h-16" />}
          </section>
        ))}
      </div>
      {error ? <div className="p-5"><ErrorState error={error} /></div> : (
        <>
          <Panel title="L'année type, et celle en cours" subtitle="Variation cumulée depuis le 1er janvier">
            {isLoading && !data ? <Skeleton className="h-[380px]" /> : <EChart option={pathOpt} height={380} />}
          </Panel>
          <div className="desk xl:grid-cols-[1.4fr_1fr]">
            <Panel title="Mois par mois" subtitle="Barres : variation moyenne. Points : part des années en hausse.">
              {isLoading && !data ? <Skeleton className="h-[300px]" /> : <EChart option={monthOpt} height={300} />}
            </Panel>
            <Panel title="Année par année">
              <div className="num grid grid-cols-4 gap-1 sm:grid-cols-5">
                {[...(data?.yearly || [])].reverse().map((y) => (
                  <div key={y.year} className="tile rounded-md px-3 py-2.5" style={{ background: heatColor(y.ret, 25) }}><p className="text-[13px] opacity-80">{y.year}</p><p className="font-semibold">{fmtPct(y.ret, 1)}</p></div>
                ))}
              </div>
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
