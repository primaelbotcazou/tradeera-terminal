"use client";
import { useMemo, useState } from "react";
import clsx from "clsx";
import { T, alpha } from "@/lib/theme";
import { useApi } from "@/lib/useApi";
import { Panel, Segmented, Badge, Skeleton, ErrorState, Fact, Bar } from "@/components/ui";
import EChart, { AXIS, LEGEND, TOOLTIP } from "@/components/charts/EChart";
import { MONTHS, fmtNum, fmtCompact, fmtMoney, timeAgo } from "@/lib/format";

interface Flow { contract: string; expiry: string; type: "C" | "P"; strike: number; volume: number; oi: number; last: number; premium: number; iv: number; delta: number; side: string; sentiment: "Haussier" | "Baissier" | "Neutre"; ratio: number; dte: number }
interface Opt {
  id: string; name: string; source: string; delay: string; spot: number; asOf: string; iv30?: number; pcVolume: number; pcOI: number; callVolume: number; putVolume: number;
  callPremium: number; putPremium: number; totalGex: number; gammaFlip: number | null; callWall: number | null; putWall: number | null;
  maxPain: number | null; maxPainExpiry: string | null; gexByStrike: { strike: number; call: number; put: number }[]; byExpiry: { expiry: string; call: number; put: number }[]; flow: Flow[];
}

const UNDERLYINGS = ["BTC", "ETH", "SPX", "SPY", "NDX", "QQQ", "IWM", "VIX", "GLD", "SLV", "USO", "TLT", "FXE", "UUP", "IBIT", "NVDA", "TSLA", "AAPL"];
const strike = (v: number) => fmtNum(v, Number.isInteger(v) ? 0 : v < 50 ? 1 : 2);
/** « 23 déc. » */
const day = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;

export default function OptionsPage() {
  const [id, setId] = useState("BTC");
  const [filter, setFilter] = useState<"all" | "C" | "P">("all");
  const { data, error } = useApi<Opt>(`/api/options?id=${id}`, 60, { keepPreviousData: false });

  const gexOpt = useMemo(() => {
    if (!data) return {};
    const g = data.gexByStrike;
    // Place d'un prix sur l'échelle des strikes : entre deux strikes, au prorata
    const at = (v: number) => {
      const i = g.findIndex((x) => x.strike >= v);
      if (i < 0) return g.length - 0.5;
      if (i === 0) return 0.5;
      return i - 0.5 + (v - g[i - 1].strike) / (g[i].strike - g[i - 1].strike);
    };
    const marks = [
      { v: data.spot, name: `Prix ${strike(Math.round(data.spot * (data.spot < 1000 ? 100 : 1)) / (data.spot < 1000 ? 100 : 1))}`, color: T.fg, type: "solid" },
      { v: data.gammaFlip, name: "Bascule", color: T.dim, type: "dashed" },
      { v: data.callWall, name: "Mur calls", color: T.up, type: "dotted" },
      { v: data.putWall, name: "Mur puts", color: T.down, type: "dotted" },
    ].filter((x) => x.v != null).map((x) => ({ ...x, y: at(x.v!) })).sort((x, y) => x.y - y.y);
    // Deux étiquettes trop proches s'écartent, le trait reste à sa vraie place
    const gap = g.length / 32;
    const label = marks.map((x) => x.y);
    for (let i = 1; i < label.length; i++) label[i] = Math.max(label[i], label[i - 1] + gap);
    const px = 540 / Math.max(1, g.length);
    return {
      tooltip: { ...TOOLTIP, axisPointer: { type: "" }, valueFormatter: (v: number) => fmtMoney(v) },
      legend: { ...LEGEND, data: ["Gamma calls", "Gamma puts"] },
      grid: { left: 58, right: 92, top: 30, bottom: 24 },
      xAxis: { type: "value", ...AXIS, splitNumber: 4, axisLabel: { ...AXIS.axisLabel, hideOverlap: true, formatter: (v: number) => fmtCompact(v) } },
      yAxis: [
        { type: "category", data: g.map((x) => strike(x.strike)), ...AXIS, axisLabel: { ...AXIS.axisLabel, interval: Math.max(0, Math.floor(g.length / 25)) } },
        { type: "value", min: 0, max: g.length, show: false },
      ],
      series: [
        { name: "Gamma calls", type: "bar", stack: "g", data: g.map((x) => +x.call.toFixed(0)), itemStyle: { color: alpha(T.up, 0.8) }, barCategoryGap: "18%" },
        { name: "Gamma puts", type: "bar", stack: "g", data: g.map((x) => +x.put.toFixed(0)), itemStyle: { color: alpha(T.down, 0.8) } },
        { name: "repères", type: "line", yAxisIndex: 1, data: [], tooltip: { show: false }, markLine: { silent: true, symbol: "none", animation: false,
          data: marks.map((x, i) => ({ yAxis: x.y, lineStyle: { color: x.color, type: x.type, width: x.type === "solid" ? 1.5 : 1.2 }, label: { position: "end", formatter: x.name, color: x.color, fontSize: 12, fontFamily: T.font, distance: 6, offset: [0, (x.y - label[i]) * px] } })) } },
      ],
    };
  }, [data]);

  const expOpt = useMemo(() => {
    if (!data) return {};
    return {
      tooltip: { ...TOOLTIP, axisPointer: { type: "" }, valueFormatter: (v: number) => fmtCompact(Math.abs(v)) },
      grid: { left: 50, right: 4, top: 10, bottom: 24 },
      xAxis: { type: "category", data: data.byExpiry.map((e) => day(e.expiry)), ...AXIS, axisLabel: { ...AXIS.axisLabel, hideOverlap: true } },
      yAxis: { type: "value", ...AXIS, splitNumber: 3, axisLabel: { ...AXIS.axisLabel, formatter: (v: number) => fmtCompact(Math.abs(v)) } },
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
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-5 py-3">
        <Segmented scroll value={id} onChange={setId} size="xs" options={UNDERLYINGS.map((u) => ({ value: u, label: u }))} />
        <span className="text-[13px] text-mute">{data && `${data.source}, ${data.delay}, ${timeAgo(data.asOf)}`}</span>
      </div>

      {error && !data ? (
        <div className="p-5"><ErrorState error={error} hint="La bourse américaine ne donne pas ses options pour l'instant. Le bitcoin et l'ether restent en direct." /><button onClick={() => setId("BTC")} className="btn-electric mt-3 px-3 py-1.5 text-[13px] font-medium">Voir le bitcoin</button></div>
      ) : !data ? <div className="p-5"><Skeleton className="h-24" /></div> : (
        <>
          <div className="desk lg:grid-cols-[minmax(0,1.3fr)_minmax(0,2fr)]">
            <section className="px-5 py-5">
              <p className="text-dim">{data.name}</p>
              <p className="num text-[32px] font-semibold leading-tight">{fmtNum(data.spot, data.spot < 10000 ? 2 : 0)}</p>
              <p className="mt-1 text-[15px]"><span className={clsx("font-semibold", posGamma ? "text-up" : "text-down")}>Gamma {posGamma ? "positif" : "négatif"} ({fmtMoney(data.totalGex)})</span> : {posGamma ? "les teneurs de marché amortissent les mouvements." : "les teneurs de marché amplifient les mouvements."}</p>
            </section>
            <section className="grid grid-cols-2 content-center gap-x-8 gap-y-4 px-5 py-5 md:grid-cols-3">
              <Fact label="Puts pour un call, volume">{fmtNum(data.pcVolume, 2)}</Fact>
              <Fact label="Puts pour un call, positions">{fmtNum(data.pcOI, 2)}</Fact>
              <Fact label="Volatilité implicite 30 j">{data.iv30 ? `${fmtNum(data.iv30, 1)} %` : "n.d."}</Fact>
              <Fact label="Bascule du gamma">{data.gammaFlip ? strike(Math.round(data.gammaFlip * 10) / 10) : "n.d."}</Fact>
              <Fact label="Murs, puts et calls"><span className="whitespace-nowrap">{data.putWall ? strike(data.putWall) : "n.d."} <span className="font-normal text-mute">et</span> {data.callWall ? strike(data.callWall) : "n.d."}</span></Fact>
              <Fact label={data.maxPainExpiry ? `Max pain, ${day(data.maxPainExpiry)}` : "Max pain"}>{data.maxPain ? strike(data.maxPain) : "n.d."}</Fact>
            </section>
          </div>

          <div className="desk xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
            <Panel title="Gamma par strike" subtitle="Exposition estimée des teneurs de marché, en dollars pour 1 % de mouvement" bodyClass="px-5 pb-4 pt-2 flex min-h-[600px]"><EChart option={gexOpt} height="auto" className="min-h-[600px]" /></Panel>
            <div className="desk grid-rows-[1fr_auto]">
              <Panel title="Flux inhabituel" subtitle="Volume du jour supérieur aux positions ouvertes, ou prime élevée" bodyClass="pt-1"
                right={<Segmented value={filter} onChange={setFilter} size="xs" options={[{ value: "all", label: "Tout" }, { value: "C", label: "Calls" }, { value: "P", label: "Puts" }]} />}>
                <div className="fade-b max-h-[400px] overflow-auto">
                  <table className="data">
                    <thead className="sticky top-0 z-[2] bg-panel text-left"><tr><th>Contrat</th><th className="text-right max-sm:hidden">Échéance</th><th className="text-right">Prime</th><th className="text-right max-sm:hidden">Volume</th><th className="text-right max-sm:hidden">Ouvertes</th><th className="max-sm:hidden">Côté</th><th className="max-sm:text-right">Lecture</th></tr></thead>
                    <tbody>
                      {flow.map((f) => (
                        <tr key={f.contract} title={`Volatilité implicite ${fmtNum(f.iv * 100, 0)} %`}>
                          <td className="whitespace-nowrap font-semibold">{f.type === "C" ? "Call" : "Put"} {strike(f.strike)}<span className="block text-[13px] font-normal text-mute sm:hidden">{day(f.expiry)}, {f.dte} j</span></td>
                          <td className="whitespace-nowrap text-right text-dim max-sm:hidden">{day(f.expiry)}, {f.dte} j</td>
                          <td className="whitespace-nowrap text-right font-semibold">{fmtMoney(f.premium)}<span className="block text-[13px] font-normal text-mute sm:hidden">volume {fmtCompact(f.volume)}</span></td>
                          <td className="text-right max-sm:hidden">{fmtCompact(f.volume)}</td><td className="text-right text-dim max-sm:hidden">{fmtCompact(f.oi)}</td>
                          <td className="text-dim max-sm:hidden">{f.side}</td>
                          <td className="max-sm:text-right"><Badge tone={f.sentiment === "Haussier" ? "up" : f.sentiment === "Baissier" ? "down" : "neutral"}>{f.sentiment}</Badge></td>
                        </tr>
                      ))}
                      {!flow.length && <tr><td colSpan={7} className="text-dim">Pas de flux inhabituel pour l&apos;instant.</td></tr>}
                    </tbody>
                  </table>
                </div>
                <p className="px-5 py-3 text-[13px] text-mute">Achat ou vente : déduit de la place du dernier prix dans la fourchette. C&apos;est une estimation.</p>
              </Panel>
              <div className="desk md:grid-cols-[1.4fr_1fr]">
                <Panel title="Volume par échéance" subtitle="Calls au-dessus, puts en dessous"><EChart option={expOpt} height={190} /></Panel>
                <Panel title="Primes échangées aujourd'hui">
                  <div className="num flex h-full flex-col justify-between gap-3">
                    <p className="text-[14px] leading-snug text-dim">{data.callPremium + data.putPremium > 0 ? <>Les {data.putPremium > data.callPremium ? "puts" : "calls"} pèsent <span className="font-semibold text-fg">{fmtNum((Math.max(data.putPremium, data.callPremium) / (data.callPremium + data.putPremium)) * 100, 0)}&nbsp;%</span> des primes, pour {fmtNum(((data.putPremium > data.callPremium ? data.putVolume : data.callVolume) / Math.max(1, data.putVolume + data.callVolume)) * 100, 0)}&nbsp;% des contrats.</> : "Pas encore d'échange aujourd'hui."}</p>
                    {([["Calls", data.callPremium, "up"], ["Puts", data.putPremium, "down"]] as const).map(([l, v, c]) => (
                      <div key={l}><p className="mb-1.5 flex justify-between"><span>{l}</span><span className="font-semibold">{fmtMoney(v)}</span></p><Bar value={v} max={Math.max(1, data.callPremium + data.putPremium)} tone={c} /></div>
                    ))}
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
