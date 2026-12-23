"use client";
import { useMemo, useState } from "react";
import clsx from "clsx";
import { T, alpha } from "@/lib/theme";
import { useApi } from "@/lib/useApi";
import { Panel, Segmented, Badge, Skeleton, ErrorState, Fact, Bar } from "@/components/ui";
import EChart, { AXIS, LEGEND, TOOLTIP } from "@/components/charts/EChart";
import { fmtNum, fmtCompact, timeAgo } from "@/lib/format";

interface Flow { contract: string; expiry: string; type: "C" | "P"; strike: number; volume: number; oi: number; last: number; premium: number; iv: number; delta: number; side: string; sentiment: "Haussier" | "Baissier" | "Neutre"; ratio: number; dte: number }
interface Opt {
  id: string; name: string; spot: number; asOf: string; iv30?: number; pcVolume: number; pcOI: number; callVolume: number; putVolume: number;
  callPremium: number; putPremium: number; totalGex: number; gammaFlip: number | null; callWall: number | null; putWall: number | null;
  maxPain: number | null; maxPainExpiry: string | null; gexByStrike: { strike: number; call: number; put: number }[]; byExpiry: { expiry: string; call: number; put: number }[]; flow: Flow[];
}

const UNDERLYINGS = ["SPX", "SPY", "NDX", "QQQ", "IWM", "VIX", "GLD", "SLV", "USO", "TLT", "FXE", "UUP", "IBIT", "NVDA", "TSLA", "AAPL"];
const money = (v: number) => `$${fmtCompact(v)}`;

export default function OptionsPage() {
  const [id, setId] = useState("SPY");
  const [filter, setFilter] = useState<"all" | "C" | "P">("all");
  const { data, error } = useApi<Opt>(`/api/options?id=${id}`, 120);

  const gexOpt = useMemo(() => {
    if (!data) return {};
    const g = data.gexByStrike;
    const mark = (v: number | null, name: string, color: string) => (v == null ? [] : [{ yAxis: String(v), name, lineStyle: { color, type: "dashed" }, label: { formatter: `${name} ${v}`, color, fontSize: 12, position: "insideEndTop" } }]);
    const closest = g.length ? g.reduce((b, x) => (Math.abs(x.strike - data.spot) < Math.abs(b.strike - data.spot) ? x : b)).strike : null;
    return {
      tooltip: { ...TOOLTIP, axisPointer: { type: "" }, valueFormatter: (v: number) => money(v) },
      legend: LEGEND,
      grid: { left: 60, right: 30, top: 30, bottom: 24 },
      xAxis: { type: "value", ...AXIS, axisLabel: { ...AXIS.axisLabel, formatter: (v: number) => fmtCompact(v) } },
      yAxis: { type: "category", data: g.map((x) => String(x.strike)), ...AXIS, axisLabel: { ...AXIS.axisLabel, interval: Math.max(0, Math.floor(g.length / 25)) } },
      series: [
        { name: "Gamma calls", type: "bar", stack: "g", data: g.map((x) => +x.call.toFixed(0)), itemStyle: { color: alpha(T.up, 0.8) }, barCategoryGap: "15%",
          markLine: { silent: true, symbol: "none", data: [
            ...(closest != null ? [{ yAxis: String(closest), lineStyle: { color: T.fg, type: "solid" }, label: { formatter: `Spot ${fmtNum(data.spot, 2)}`, color: T.fg, fontSize: 12, position: "insideEndTop" } }] : []),
            ...mark(data.gammaFlip, "Flip", T.accent),
          ] } },
        { name: "Gamma puts", type: "bar", stack: "g", data: g.map((x) => +x.put.toFixed(0)), itemStyle: { color: alpha(T.down, 0.8) } },
      ],
    };
  }, [data]);

  const expOpt = useMemo(() => {
    if (!data) return {};
    return {
      tooltip: { ...TOOLTIP, axisPointer: { type: "" }, valueFormatter: (v: number) => fmtCompact(Math.abs(v)) },
      grid: { left: 50, right: 10, top: 10, bottom: 40 },
      xAxis: { type: "category", data: data.byExpiry.map((e) => e.expiry.slice(5)), ...AXIS, axisLabel: { ...AXIS.axisLabel, rotate: 45 } },
      yAxis: { type: "value", ...AXIS, axisLabel: { ...AXIS.axisLabel, formatter: (v: number) => fmtCompact(v) } },
      series: [
        { name: "Calls", type: "bar", stack: "e", data: data.byExpiry.map((e) => e.call), itemStyle: { color: alpha(T.up, 0.75) } },
        { name: "Puts", type: "bar", stack: "e", data: data.byExpiry.map((e) => -e.put), itemStyle: { color: alpha(T.down, 0.75) } },
      ],
    };
  }, [data]);

  const flow = useMemo(() => (data?.flow || []).filter((f) => filter === "all" || f.type === filter), [data, filter]);
  const posGamma = (data?.totalGex ?? 0) >= 0;

  return (
    <div className="desk">
      <div className="no-bar flex items-center gap-4 overflow-x-auto px-5 py-2.5">
        {UNDERLYINGS.map((u) => <button key={u} onClick={() => setId(u)} className={clsx("font-medium", u === id ? "text-accent" : "text-dim hover:text-fg")}>{u}</button>)}
        <span className="ml-auto whitespace-nowrap pl-6 text-[13px] text-mute">CBOE, différé de 15 min{data && `, ${timeAgo(data.asOf)}`}</span>
      </div>

      {error ? <div className="p-5"><ErrorState error={error} /></div> : !data ? <div className="p-5"><Skeleton className="h-24" /></div> : (
        <>
          <div className="desk lg:grid-cols-[minmax(0,1.3fr)_minmax(0,2fr)]">
            <section className="px-5 py-5">
              <p className="text-dim">{data.name}</p>
              <p className="num text-[32px] font-semibold leading-tight">{fmtNum(data.spot, 2)}</p>
              <p className="mt-1 text-[15px]"><span className={clsx("font-semibold", posGamma ? "text-up" : "text-down")}>Gamma {posGamma ? "positif" : "négatif"} ({money(data.totalGex)})</span> : {posGamma ? "les teneurs de marché amortissent les mouvements." : "les teneurs de marché amplifient les mouvements."}</p>
            </section>
            <section className="grid grid-cols-2 content-center gap-x-8 gap-y-4 px-5 py-5 md:grid-cols-3">
              <Fact label="Puts pour un call, volume" className={data.pcVolume > 1 ? "text-down" : "text-up"}>{fmtNum(data.pcVolume, 2)}</Fact>
              <Fact label="Puts pour un call, positions" className={data.pcOI > 1.2 ? "text-down" : data.pcOI < 0.8 ? "text-up" : ""}>{fmtNum(data.pcOI, 2)}</Fact>
              <Fact label="Volatilité implicite 30 j">{data.iv30 ? `${fmtNum(data.iv30, 1)} %` : "n.d."}</Fact>
              <Fact label="Bascule du gamma">{data.gammaFlip ? fmtNum(data.gammaFlip, 0) : "n.d."}</Fact>
              <Fact label="Murs, puts et calls">{data.putWall ?? "n.d."} <span className="font-normal text-mute">et</span> {data.callWall ?? "n.d."}</Fact>
              <Fact label={data.maxPainExpiry ? `Max pain, ${new Date(data.maxPainExpiry).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}` : "Max pain"}>{data.maxPain ? fmtNum(data.maxPain, data.maxPain < 50 ? 1 : 0) : "n.d."}</Fact>
            </section>
          </div>

          <div className="desk xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
            <Panel title="Gamma par strike" subtitle="Exposition estimée des teneurs de marché, en dollars pour 1 % de mouvement"><EChart option={gexOpt} height={600} /></Panel>
            <div className="desk grid-rows-[1fr_auto]">
              <Panel title="Flux inhabituel" subtitle="Volume du jour supérieur aux positions ouvertes, ou prime de plus d'un million" bodyClass="pt-1"
                right={<Segmented value={filter} onChange={setFilter} size="xs" options={[{ value: "all", label: "Tout" }, { value: "C", label: "Calls" }, { value: "P", label: "Puts" }]} />}>
                <div className="max-h-[400px] overflow-auto">
                  <table className="data">
                    <thead className="sticky top-0 bg-panel text-left"><tr><th>Contrat</th><th className="text-right">Échéance</th><th className="text-right">Prime</th><th className="text-right">Volume</th><th className="text-right">Ouvertes</th><th>Côté</th><th>Lecture</th></tr></thead>
                    <tbody>
                      {flow.map((f) => (
                        <tr key={f.contract} title={`Volatilité implicite ${fmtNum(f.iv * 100, 0)} %`}>
                          <td className="font-semibold">{f.type === "C" ? "Call" : "Put"} {fmtNum(f.strike, f.strike < 50 ? 1 : 0)}</td>
                          <td className="whitespace-nowrap text-right text-dim">{new Date(f.expiry).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}, {f.dte} j</td>
                          <td className="text-right font-semibold">{money(f.premium)}</td>
                          <td className="text-right">{fmtCompact(f.volume)}</td><td className="text-right text-dim">{fmtCompact(f.oi)}</td>
                          <td className="text-dim">{f.side}</td>
                          <td><Badge tone={f.sentiment === "Haussier" ? "up" : f.sentiment === "Baissier" ? "down" : "neutral"}>{f.sentiment}</Badge></td>
                        </tr>
                      ))}
                      {!flow.length && <tr><td colSpan={7} className="text-dim">Pas de flux inhabituel pour l&apos;instant.</td></tr>}
                    </tbody>
                  </table>
                </div>
              </Panel>
              <div className="desk md:grid-cols-[1.4fr_1fr]">
                <Panel title="Volume par échéance" subtitle="Calls au-dessus, puts en dessous"><EChart option={expOpt} height={190} /></Panel>
                <Panel title="Primes échangées aujourd'hui">
                  <div className="num space-y-3">
                    {([["Calls", data.callPremium, "up"], ["Puts", data.putPremium, "down"]] as const).map(([l, v, c]) => (
                      <div key={l}><p className="mb-1.5 flex justify-between"><span>{l}</span><span className="font-semibold">{money(v)}</span></p><Bar value={v} max={Math.max(1, data.callPremium + data.putPremium)} tone={c} /></div>
                    ))}
                    <p className="text-[13px] leading-snug text-mute">Achat ou vente : déduit du dernier prix dans la fourchette. C&apos;est une estimation.</p>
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
