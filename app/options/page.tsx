"use client";
import { useMemo, useState } from "react";
import clsx from "clsx";
import { useApi } from "@/lib/useApi";
import { Panel, Segmented, Badge, Skeleton, ErrorState } from "@/components/ui";
import EChart, { AXIS, TOOLTIP } from "@/components/charts/EChart";
import { fmtNum, fmtCompact, timeAgo } from "@/lib/format";

interface Flow { contract: string; expiry: string; type: "C" | "P"; strike: number; volume: number; oi: number; last: number; premium: number; iv: number; delta: number; side: string; sentiment: "Haussier" | "Baissier" | "Neutre"; ratio: number; dte: number }
interface Opt {
  id: string; name: string; spot: number; asOf: string; iv30?: number; pcVolume: number; pcOI: number; callVolume: number; putVolume: number;
  callPremium: number; putPremium: number; totalGex: number; gammaFlip: number | null; callWall: number | null; putWall: number | null;
  maxPain: number | null; maxPainExpiry: string | null; gexByStrike: { strike: number; call: number; put: number }[]; byExpiry: { expiry: string; call: number; put: number }[]; flow: Flow[];
}

const UNDERLYINGS = ["SPX", "SPY", "NDX", "QQQ", "IWM", "VIX", "GLD", "SLV", "USO", "TLT", "FXE", "UUP", "IBIT", "NVDA", "TSLA", "AAPL"];
const money = (v: number) => `$${fmtCompact(v)}`;

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="panel px-4 py-3">
      <p className="text-[10.5px] font-semibold uppercase tracking-wider text-mute">{label}</p>
      <p className={clsx("num mt-0.5 text-xl font-bold", tone)}>{value}</p>
      {sub && <p className="text-[10.5px] text-mute">{sub}</p>}
    </div>
  );
}

export default function OptionsPage() {
  const [id, setId] = useState("SPY");
  const [filter, setFilter] = useState<"all" | "C" | "P">("all");
  const { data, error, isLoading } = useApi<Opt>(`/api/options?id=${id}`, 120);

  const gexOpt = useMemo(() => {
    if (!data) return {};
    const g = data.gexByStrike;
    const mark = (v: number | null, name: string, color: string) => (v == null ? [] : [{ yAxis: String(v), name, lineStyle: { color, type: "dashed" }, label: { formatter: `${name} ${v}`, color, fontSize: 10, position: "insideEndTop" } }]);
    const closest = g.length ? g.reduce((b, x) => (Math.abs(x.strike - data.spot) < Math.abs(b.strike - data.spot) ? x : b)).strike : null;
    return {
      tooltip: { ...TOOLTIP, axisPointer: { type: "shadow" }, valueFormatter: (v: number) => money(v) },
      legend: { top: 0, textStyle: { color: "#8a96a8", fontSize: 11 }, icon: "rect", itemWidth: 12, itemHeight: 6 },
      grid: { left: 60, right: 30, top: 30, bottom: 24 },
      xAxis: { type: "value", ...AXIS, axisLabel: { ...AXIS.axisLabel, formatter: (v: number) => fmtCompact(v) } },
      yAxis: { type: "category", data: g.map((x) => String(x.strike)), ...AXIS, axisLabel: { ...AXIS.axisLabel, interval: Math.max(0, Math.floor(g.length / 25)) } },
      series: [
        { name: "Gamma calls", type: "bar", stack: "g", data: g.map((x) => +x.call.toFixed(0)), itemStyle: { color: "rgba(31,207,138,.8)" }, barCategoryGap: "15%",
          markLine: { silent: true, symbol: "none", data: [
            ...(closest != null ? [{ yAxis: String(closest), lineStyle: { color: "#e7ecf3", type: "solid" }, label: { formatter: `Spot ${fmtNum(data.spot, 2)}`, color: "#e7ecf3", fontSize: 10, position: "insideEndTop" } }] : []),
            ...mark(data.gammaFlip, "Flip", "#78a1f5"),
          ] } },
        { name: "Gamma puts", type: "bar", stack: "g", data: g.map((x) => +x.put.toFixed(0)), itemStyle: { color: "rgba(242,71,94,.8)" } },
      ],
    };
  }, [data]);

  const expOpt = useMemo(() => {
    if (!data) return {};
    return {
      tooltip: { ...TOOLTIP, axisPointer: { type: "shadow" }, valueFormatter: (v: number) => fmtCompact(Math.abs(v)) },
      grid: { left: 50, right: 10, top: 10, bottom: 40 },
      xAxis: { type: "category", data: data.byExpiry.map((e) => e.expiry.slice(5)), ...AXIS, axisLabel: { ...AXIS.axisLabel, rotate: 45 } },
      yAxis: { type: "value", ...AXIS, axisLabel: { ...AXIS.axisLabel, formatter: (v: number) => fmtCompact(v) } },
      series: [
        { name: "Calls", type: "bar", stack: "e", data: data.byExpiry.map((e) => e.call), itemStyle: { color: "rgba(31,207,138,.75)" } },
        { name: "Puts", type: "bar", stack: "e", data: data.byExpiry.map((e) => -e.put), itemStyle: { color: "rgba(242,71,94,.75)" } },
      ],
    };
  }, [data]);

  const flow = useMemo(() => (data?.flow || []).filter((f) => filter === "all" || f.type === filter), [data, filter]);
  const posGamma = (data?.totalGex ?? 0) >= 0;

  return (
    <div className="space-y-4 fade-in">
      <div className="flex flex-wrap items-center gap-1.5">
        {UNDERLYINGS.map((u) => (
          <button key={u} onClick={() => setId(u)} className={clsx("rounded-lg px-3 py-1.5 text-[12px] font-semibold ring-1 ring-inset transition", u === id ? "bg-accent/15 text-fg ring-accent/40" : "bg-panel text-dim ring-line hover:text-fg")}>{u}</button>
        ))}
        <span className="ml-auto text-[11px] text-mute">Source CBOE · différé 15 min{data && ` · ${timeAgo(data.asOf)}`}</span>
      </div>

      {error ? <ErrorState error={error} /> : !data || isLoading && !data ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">{Array.from({ length: 7 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
            <Stat label={data.name} value={fmtNum(data.spot, 2)} sub={data.iv30 ? `IV 30 j : ${fmtNum(data.iv30, 1)} %` : "Prix du sous-jacent"} />
            <Stat label="Put / Call (volume)" value={fmtNum(data.pcVolume, 2)} sub={`${fmtCompact(data.putVolume)} puts · ${fmtCompact(data.callVolume)} calls`} tone={data.pcVolume > 1 ? "text-down" : "text-up"} />
            <Stat label="Put / Call (OI)" value={fmtNum(data.pcOI, 2)} sub="Positions ouvertes" tone={data.pcOI > 1.2 ? "text-down" : data.pcOI < 0.8 ? "text-up" : ""} />
            <Stat label="Exposition gamma" value={money(data.totalGex)} sub={posGamma ? "Gamma positif : marché amorti" : "Gamma négatif : mouvements amplifiés"} tone={posGamma ? "text-up" : "text-down"} />
            <Stat label="Gamma flip" value={data.gammaFlip ? fmtNum(data.gammaFlip, 0) : "—"} sub="Bascule du régime de volatilité" />
            <Stat label="Murs call / put" value={`${data.callWall ?? "—"} / ${data.putWall ?? "—"}`} sub="Résistance / support options" />
            <Stat label="Max pain" value={data.maxPain ? fmtNum(data.maxPain, data.maxPain < 50 ? 1 : 0) : "—"} sub={data.maxPainExpiry ? `Échéance ${new Date(data.maxPainExpiry).toLocaleDateString("fr-FR")}` : ""} />
          </div>

          <div className="grid gap-4 xl:grid-cols-[1fr_1.25fr]">
            <Panel title="Exposition gamma par strike" subtitle="Positionnement estimé des teneurs de marché, en $ pour un mouvement de 1 %">
              <EChart option={gexOpt} height={560} />
            </Panel>
            <div className="space-y-4">
              <Panel title="Flux inhabituel" subtitle="Volume du jour supérieur aux positions ouvertes, ou prime > 1 M$" bodyClass="p-0"
                right={<Segmented value={filter} onChange={setFilter} size="xs" options={[{ value: "all", label: "Tout" }, { value: "C", label: "Calls" }, { value: "P", label: "Puts" }]} />}>
                <div className="max-h-[380px] overflow-auto">
                  <table className="w-full text-[11.5px]">
                    <thead className="sticky top-0 bg-panel text-[10px] uppercase tracking-wider text-mute">
                      <tr className="border-b border-line"><th className="px-4 py-2 text-left">Contrat</th><th className="px-2 text-right">Échéance</th><th className="px-2 text-right">Prime</th><th className="px-2 text-right">Vol / OI</th><th className="px-2 text-right">IV</th><th className="px-2 text-left">Côté</th><th className="px-4 text-left">Lecture</th></tr>
                    </thead>
                    <tbody>
                      {flow.map((f) => (
                        <tr key={f.contract} className="border-b border-line/50 hover:bg-panel-2">
                          <td className="px-4 py-2"><span className={clsx("mr-2 rounded px-1.5 py-0.5 text-[10px] font-bold", f.type === "C" ? "bg-up/15 text-up" : "bg-down/15 text-down")}>{f.type === "C" ? "CALL" : "PUT"}</span><span className="num font-semibold">{fmtNum(f.strike, f.strike < 50 ? 1 : 0)}</span></td>
                          <td className="num px-2 text-right text-dim">{new Date(f.expiry).toLocaleDateString("fr-FR", { day: "2-digit", month: "short" })} <span className="text-mute">({f.dte} j)</span></td>
                          <td className="num px-2 text-right font-semibold">{money(f.premium)}</td>
                          <td className={clsx("num px-2 text-right", f.ratio >= 3 ? "text-accent" : "text-dim")}>{fmtCompact(f.volume)} / {fmtCompact(f.oi)}</td>
                          <td className="num px-2 text-right text-dim">{fmtNum(f.iv * 100, 0)}%</td>
                          <td className="px-2 text-dim">{f.side}</td>
                          <td className="px-4"><Badge tone={f.sentiment === "Haussier" ? "up" : f.sentiment === "Baissier" ? "down" : "neutral"}>{f.sentiment}</Badge></td>
                        </tr>
                      ))}
                      {!flow.length && <tr><td colSpan={7} className="p-6 text-center text-xs text-mute">Pas de flux inhabituel pour l&apos;instant.</td></tr>}
                    </tbody>
                  </table>
                </div>
              </Panel>
              <div className="grid gap-4 md:grid-cols-[1.4fr_1fr]">
                <Panel title="Volume par échéance" subtitle="Calls au-dessus, puts en dessous"><EChart option={expOpt} height={190} /></Panel>
                <Panel title="Primes du jour" subtitle="Montant échangé">
                  <div className="space-y-3 pt-1">
                    {[["Calls", data.callPremium, "bg-up"], ["Puts", data.putPremium, "bg-down"]].map(([l, v, c]) => (
                      <div key={l as string}>
                        <div className="mb-1 flex justify-between text-[11.5px]"><span className="text-dim">{l}</span><span className="num font-semibold">{money(v as number)}</span></div>
                        <div className="h-2 rounded-full bg-panel-3"><div className={clsx("h-full rounded-full", c as string)} style={{ width: `${((v as number) / Math.max(1, data.callPremium + data.putPremium)) * 100}%` }} /></div>
                      </div>
                    ))}
                    <p className="text-[10.5px] leading-relaxed text-mute">Le côté (achat/vente) est déduit du dernier prix par rapport à la fourchette : une estimation, pas un relevé d&apos;ordres.</p>
                  </div>
                </Panel>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
