"use client";
import { useEffect, useRef } from "react";
import * as echarts from "echarts/core";
import { LineChart, BarChart, HeatmapChart, TreemapChart } from "echarts/charts";
import { GridComponent, TooltipComponent, LegendComponent, DataZoomComponent, MarkLineComponent, VisualMapComponent, TitleComponent, AxisPointerComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import type { EChartsCoreOption } from "echarts/core";
import { T, alpha } from "@/lib/theme";

echarts.use([LineChart, BarChart, HeatmapChart, TreemapChart, GridComponent, TooltipComponent, LegendComponent, DataZoomComponent, MarkLineComponent, VisualMapComponent, TitleComponent, AxisPointerComponent, CanvasRenderer]);

export const AXIS = {
  axisLine: { lineStyle: { color: T.line2 } },
  axisTick: { show: false },
  axisLabel: { color: T.mute, fontSize: 12, fontFamily: T.font },
  splitLine: { lineStyle: { color: alpha(T.line, 0.7) } },
};

export const LEGEND = { top: 0, left: 0, textStyle: { color: T.dim, fontSize: 13, fontFamily: T.font }, itemWidth: 14, itemHeight: 3, itemGap: 18, icon: "rect" };

export const TOOLTIP = {
  trigger: "axis" as const,
  backgroundColor: "transparent", borderWidth: 0, padding: [10, 14],
  className: "float",
  textStyle: { color: T.fg, fontSize: 13, fontFamily: T.font },
  axisPointer: { type: "line" as const, lineStyle: { color: T.line2, type: "solid" as const }, crossStyle: { color: T.line2 }, label: { backgroundColor: T.line2 } },
};

type Series = { type?: string; itemStyle?: { color?: unknown }; lineStyle?: { width?: number; color?: unknown } };

/** Finition commune : coins arrondis sur les barres, halo sous la courbe principale */
function finish(option: EChartsCoreOption): EChartsCoreOption {
  const list = option.series as Series[] | undefined;
  if (!Array.isArray(list)) return option;
  return {
    ...option,
    series: list.map((s) => s.type === "bar" ? { ...s, itemStyle: { borderRadius: 3, ...s.itemStyle } }
      : s.type === "line" && (s.lineStyle?.width ?? 0) >= 2 && typeof s.lineStyle?.color === "string"
        ? { ...s, lineStyle: { ...s.lineStyle, shadowColor: s.lineStyle.color, shadowBlur: 10 } } : s),
  };
}

export default function EChart({ option, height = 320, className }: { option: EChartsCoreOption; height?: number | string; className?: string }) {
  const el = useRef<HTMLDivElement>(null);
  const inst = useRef<echarts.ECharts | null>(null);
  useEffect(() => {
    if (!el.current) return;
    inst.current = echarts.init(el.current, undefined, { renderer: "canvas" });
    const ro = new ResizeObserver(() => inst.current?.resize());
    ro.observe(el.current);
    return () => { ro.disconnect(); inst.current?.dispose(); };
  }, []);
  useEffect(() => {
    inst.current?.setOption({ backgroundColor: "transparent", animationDuration: 700, animationEasing: "cubicOut", animationDurationUpdate: 300, textStyle: { fontFamily: T.font }, ...finish(option) }, true);
    // Le canvas mesure le texte tout de suite : on redessine quand la police est chargée
    void document.fonts?.ready.then(() => inst.current?.resize());
  }, [option]);
  return <div ref={el} className={className} style={{ height, width: "100%" }} />;
}
