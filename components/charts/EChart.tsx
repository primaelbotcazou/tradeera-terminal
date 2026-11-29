"use client";
import { useEffect, useRef } from "react";
import * as echarts from "echarts/core";
import { LineChart, BarChart, HeatmapChart, TreemapChart } from "echarts/charts";
import { GridComponent, TooltipComponent, LegendComponent, DataZoomComponent, MarkLineComponent, VisualMapComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import type { EChartsCoreOption } from "echarts/core";

echarts.use([LineChart, BarChart, HeatmapChart, TreemapChart, GridComponent, TooltipComponent, LegendComponent, DataZoomComponent, MarkLineComponent, VisualMapComponent, CanvasRenderer]);

export const AXIS = {
  axisLine: { lineStyle: { color: "#1a2230" } },
  axisTick: { show: false },
  axisLabel: { color: "#566174", fontSize: 10, fontFamily: "JetBrains Mono Variable, monospace" },
  splitLine: { lineStyle: { color: "#121925" } },
};

export const TOOLTIP = {
  trigger: "axis" as const,
  backgroundColor: "rgba(10,14,20,.96)",
  borderColor: "#243042",
  textStyle: { color: "#e7ecf3", fontSize: 11, fontFamily: "Inter Variable, sans-serif" },
  axisPointer: { type: "cross" as const, lineStyle: { color: "#3a475c" }, crossStyle: { color: "#3a475c" }, label: { backgroundColor: "#1a2230" } },
};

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
    inst.current?.setOption({ backgroundColor: "transparent", animationDuration: 500, textStyle: { fontFamily: "Inter Variable, sans-serif" }, ...option }, true);
  }, [option]);
  return <div ref={el} className={className} style={{ height, width: "100%" }} />;
}
