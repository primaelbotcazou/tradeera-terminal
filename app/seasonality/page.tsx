"use client";
import { useMemo, useState } from "react";
import clsx from "clsx";
import { T, alpha } from "@/lib/theme";
import { useApi } from "@/lib/useApi";
import { Panel, Segmented, Check, Skeleton, ErrorState } from "@/components/ui";
import EChart, { AXIS, TOOLTIP } from "@/components/charts/EChart";
import AssetPicker from "@/components/widgets/AssetPicker";
import { useAsset } from "@/lib/useAsset";
import { useMounted } from "@/lib/useMounted";
import { MONTHS, fmtPct, fmtNum, tone, heatColor } from "@/lib/format";

interface Season {
  id: string; name: string; years: number[]; available?: number;
  monthly: { month: number; avg: number; median: number; winRate: number; best: number; worst: number }[];
  path: { day: number; avg: number }[]; current: { day: number; value: number }[]; yearly: { year: number; ret: number }[];
}

/** Graduation en pour cent */
const percent = (v: number) => `${fmtNum(v, Number.isInteger(v) ? 0 : 1)}\u00a0%`;
const dayLabel = (d: number) => { const dt = new Date(Date.UTC(2023, 0, d)); return `${dt.getUTCDate()} ${MONTHS[dt.getUTCMonth()]}`; };

export default function SeasonalityPage() {
  const [asset, setAsset] = useAsset();
  const [years, setYears] = useState("15");
  const { data, error, isLoading } = useApi<Season>(`/api/seasonality?id=${asset}&years=${years}`, 3600);
  // Seulement les durées que la source couvre vraiment pour cet actif
  const most = Math.min(20, data?.available || 20);
  const spans = [5, 10, 15].filter((v) => v < most).concat(most).map((v) => ({ value: String(v), label: `${v} ans` }));
  // Une année à +40 % écrase la moyenne : on l'ajoute à la demande
  const [compare, setCompare] = useState(false);
  const mounted = useMounted();
  const today = Math.floor((Date.now() - Date.UTC(new Date().getUTCFullYear(), 0, 1)) / 864e5) + 1;
  const m = new Date().getMonth();

  const pathOpt = useMemo(() => {
    if (!data) return {};
    const cur = new Map(data.current.map((c) => [c.day, c.value]));
    const days = data.path.map((p) => p.day);
    // Graduation au premier point de chaque mois
    const firsts = new Set(MONTHS.map((_, k) => days.findIndex((d) => new Date(Date.UTC(2023, 0, d)).getUTCMonth() === k)));
    return {
      tooltip: { ...TOOLTIP, valueFormatter: (v: number) => (v == null ? "n.d." : fmtPct(v)) },
      grid: { left: 50, right: 20, top: 24, bottom: 30 },
      xAxis: { type: "category", data: days.map(dayLabel), ...AXIS, axisLine: { ...AXIS.axisLine, onZero: false }, axisLabel: { ...AXIS.axisLabel, interval: (i: number) => firsts.has(i), formatter: (v: string) => v.replace(/^\d+ /, ""), align: "left" }, axisTick: { show: true, interval: (i: number) => firsts.has(i), lineStyle: { color: T.line2 } } },
      yAxis: { type: "value", ...AXIS, axisLabel: { ...AXIS.axisLabel, formatter: percent } },
      series: [
        { name: `Moyenne ${data.years.length} ans`, type: "line", data: data.path.map((p) => +p.avg.toFixed(3)), showSymbol: false, lineStyle: { width: 2.4, color: T.fg }, itemStyle: { color: T.fg },
          markLine: { silent: true, symbol: "none", lineStyle: { color: T.accent, type: "solid", width: 1 }, label: { color: T.accent, formatter: "Aujourd'hui", fontSize: 12, fontFamily: T.font }, data: [{ xAxis: dayLabel(today) }] } },
        ...(!compare ? [] : [{ name: `${new Date().getFullYear()}`, type: "line", data: days.map((d) => (cur.has(d) ? +cur.get(d)!.toFixed(3) : null)), showSymbol: false, connectNulls: true, lineStyle: { width: 2, color: T.accent }, itemStyle: { color: T.accent },
          areaStyle: { color: { type: "linear", x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: alpha(T.accent, 0.28) }, { offset: 1, color: alpha(T.accent, 0) }] } } }]),
      ],
    };
  }, [data, today, compare]);

  const narrow = mounted && window.innerWidth < 640;
  const monthOpt = useMemo(() => {
    if (!data) return {};
    return {
      tooltip: { ...TOOLTIP, axisPointer: { type: "" }, valueFormatter: (v: number) => fmtPct(v) },
      grid: { left: 50, right: 8, top: 20, bottom: 44 },
      xAxis: { type: "category", data: MONTHS, ...AXIS, axisLabel: { ...AXIS.axisLabel, interval: 0, lineHeight: 17, rich: { w: { color: T.dim, fontSize: 12, fontFamily: T.font } }, formatter: (v: string, i: number) => `${v}\n{w|${fmtNum(data.monthly[i]?.winRate, 0)}${narrow ? "" : "\u00a0%"}}` } },
      yAxis: { type: "value", ...AXIS, axisLabel: { ...AXIS.axisLabel, formatter: percent } },
      series: [
        { name: "Rendement moyen", type: "bar", data: data.monthly.map((x, i) => ({ value: +x.avg.toFixed(2), itemStyle: { color: x.avg >= 0 ? T.up : T.down, opacity: i === m ? 1 : 0.7 } })), barWidth: "55%" },
      ],
    };
  }, [data, m, narrow]);

  const cm = mounted ? data?.monthly[m] : undefined;
  const nm = mounted ? data?.monthly[(m + 1) % 12] : undefined;

  const months = [{ i: m, t: "Ce mois-ci", x: cm }, { i: (m + 1) % 12, t: "Le mois prochain", x: nm }];

  return (
    <div className="desk">
      <div className="desk lg:grid-cols-[auto_1fr_1fr]">
        <section className="flex flex-col justify-between gap-2 px-5 py-4 lg:w-80">
          <AssetPicker value={asset} onChange={setAsset} large />
          <div><Segmented value={spans.some((x) => x.value === years) ? years : spans.at(-1)!.value} onChange={setYears} size="xs" options={spans} /></div>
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
          <Panel title="L'année type" subtitle={`Variation cumulée depuis le 1er janvier, moyenne des ${data?.years.length ?? years} dernières années`}
            right={<Check on={compare} onClick={() => setCompare((x) => !x)}>Comparer à {new Date().getFullYear()}</Check>}>
            {isLoading && !data ? <Skeleton className="h-[380px]" /> : <EChart option={pathOpt} height={380} />}
          </Panel>
          <div className="desk xl:grid-cols-[1.4fr_1fr]">
            <Panel title="Mois par mois" subtitle="Variation moyenne, et sous chaque mois la part des années en hausse">
              {isLoading && !data ? <Skeleton className="h-[300px]" /> : <EChart option={monthOpt} height={300} />}
            </Panel>
            <Panel title="Année par année">
              <div className="num grid h-full auto-rows-fr grid-cols-3 gap-1.5 sm:grid-cols-5">
                {[...(data?.yearly || [])].reverse().map((y) => (
                  <div key={y.year} className="tile flex min-h-[70px] flex-col justify-center rounded-md px-3 py-2.5" style={{ background: heatColor(y.ret, 25) }}><p className="text-[13px]">{y.year}</p><p className="font-semibold">{fmtPct(y.ret, 1)}</p></div>
                ))}
              </div>
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
