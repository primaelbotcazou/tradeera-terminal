"use client";
import { useMemo, useState, useEffect } from "react";
import clsx from "clsx";
import { useApi } from "@/lib/useApi";
import { Panel, Segmented, Badge, Skeleton, ErrorState, Gauge, Sparkline, Bar } from "@/components/ui";
import EChart, { AXIS, TOOLTIP } from "@/components/charts/EChart";
import { useMounted } from "@/lib/useMounted";
import { fmtCompact, fmtSigned, fmtNum, tone, countdown } from "@/lib/format";

interface CotPoint { date: string; oi: number; specLong: number; specShort: number; specNet: number; commLong: number; commShort: number; commNet: number; smallLong: number; smallShort: number; smallNet: number; cats?: [number, number][] }
interface DetailCat { label: string; name: string; long: number; shortPos: number; net: number; change: number; index: number }
interface Summary {
  market: { code: string; id: string; name: string; group: string };
  latest: CotPoint; weekChange: number; cotIndex: number; cotIndex26: number; commIndex: number; longPct: number; signal: string;
  alerts: { kind: string; tone: "up" | "down" | "neutral"; text: string }[]; weekZ: number;
  report: "TFF" | "DIS" | null; detail: DetailCat[] | null; fundIndex: number | null; fundNet: number | null; fundChange: number | null; streak: number; oiChange: number;
}
type Row = Summary & { spark: number[] };
type Detail = Summary & { history: CotPoint[] };

// Instrument de prix associé (inverse = la paire cotée est USD/XXX, donc mouvement opposé à la devise)
const PRICE_MAP: Record<string, { id: string; inverse?: boolean }> = {
  EUR: { id: "EURUSD" }, GBP: { id: "GBPUSD" }, JPY: { id: "USDJPY", inverse: true }, CHF: { id: "USDCHF", inverse: true },
  CAD: { id: "USDCAD", inverse: true }, AUD: { id: "AUDUSD" }, NZD: { id: "NZDUSD" }, DXY: { id: "DXY" }, GOLD: { id: "XAUUSD" },
  SILVER: { id: "XAGUSD" }, COPPER: { id: "COPPER" }, WTI: { id: "WTI" }, NATGAS: { id: "NATGAS" }, ES: { id: "SPX" }, NQ: { id: "NDX" },
  YM: { id: "DJI" }, VIX: { id: "VIX" }, BTC: { id: "BTCUSD" }, ZN: { id: "US10Y", inverse: true }, ZB: { id: "US10Y", inverse: true },
};

const ALERT_LABEL: Record<string, string> = { extreme_long: "Extrême long", extreme_short: "Extrême short", divergence: "Divergence", flow: "Flux inhabituel", flip: "Bascule", funds: "Fonds", streak: "Série" };
const CAT_COLORS = ["#e8b64c", "#4c8dff", "#9b7bff", "#8a96a8"];

const GROUPS = ["Tous", "Devises", "Métaux", "Énergie", "Indices", "Taux", "Crypto", "Agricoles"] as const;

function signalTone(s: string) {
  return s.startsWith("Extrême long") || s === "Haussier" ? "up" : s.startsWith("Extrême short") || s === "Baissier" ? "down" : "neutral";
}

function nextCotRelease() {
  // Vendredi 15h30 heure de New York
  const now = new Date();
  for (let i = 0; i < 8; i++) {
    const d = new Date(now.getTime() + i * 864e5);
    const ny = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" }).format(d);
    if (ny !== "Fri") continue;
    const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(d);
    // 15h30 NY = 20h30 UTC (heure d'hiver) ou 19h30 UTC (heure d'été)
    const probe = new Date(`${ymd}T12:00:00Z`);
    const nyHour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hour12: false }).format(probe));
    const offset = 12 - nyHour;
    const t = new Date(`${ymd}T${String(15 + offset).padStart(2, "0")}:30:00Z`);
    if (t > now) return t.toISOString();
  }
  return null;
}

export default function CotPage() {
  const { data, error, isLoading } = useApi<Row[]>("/api/cot", 1800);
  const [group, setGroup] = useState<(typeof GROUPS)[number]>("Tous");
  const [sel, setSelState] = useState("GOLD");
  // Marché sélectionné dans l'adresse (?m=GOLD) : lien partageable et conservé au rechargement
  useEffect(() => { const m = new URLSearchParams(window.location.search).get("m"); if (m) setSelState(m.toUpperCase()); }, []);
  const setSel = (id: string) => {
    setSelState(id);
    const u = new URL(window.location.href); u.searchParams.set("m", id); window.history.replaceState(null, "", u);
  };
  const [sort, setSort] = useState<"default" | "index" | "funds" | "change">("default");
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);

  const rows = useMemo(() => {
    let r = (data || []).filter((x) => group === "Tous" || x.market.group === group);
    if (sort === "index") r = [...r].sort((a, b) => b.cotIndex - a.cotIndex);
    if (sort === "funds") r = [...r].sort((a, b) => (b.fundIndex ?? -1) - (a.fundIndex ?? -1));
    if (sort === "change") r = [...r].sort((a, b) => Math.abs(b.weekChange / (b.latest.oi || 1)) - Math.abs(a.weekChange / (a.latest.oi || 1)));
    return r;
  }, [data, group, sort]);

  const extremes = useMemo(() => {
    const d = data || [];
    return {
      long: [...d].sort((a, b) => b.cotIndex - a.cotIndex).slice(0, 3),
      short: [...d].sort((a, b) => a.cotIndex - b.cotIndex).slice(0, 3),
    };
  }, [data]);

  const mounted = useMounted();
  const next = mounted ? nextCotRelease() : null;
  const reportDate = data?.[0]?.latest.date;

  return (
    <div className="space-y-4 fade-in">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Panel title="Dernier rapport CFTC" subtitle="Positions arrêtées au mardi">
          <p className="num text-2xl font-bold">{reportDate ? new Date(reportDate).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }) : "—"}</p>
          <p className="mt-1 text-xs text-mute">Prochain rapport <span className="num text-gold">{next ? countdown(next) : "—"}</span> (vendredi 15h30 New York)</p>
        </Panel>
        <Panel title="Spéculateurs les plus longs" subtitle="COT Index 3 ans le plus élevé">
          <div className="space-y-2">{extremes.long.map((r) => (
            <button key={r.market.id} onClick={() => setSel(r.market.id)} className="flex w-full items-center gap-3 text-left">
              <span className="w-28 truncate text-xs">{r.market.name}</span><Bar value={r.cotIndex} tone="up" /><span className="num w-8 text-right text-xs text-up">{Math.round(r.cotIndex)}</span>
            </button>))}
          </div>
        </Panel>
        <Panel title="Spéculateurs les plus courts" subtitle="COT Index 3 ans le plus bas">
          <div className="space-y-2">{extremes.short.map((r) => (
            <button key={r.market.id} onClick={() => setSel(r.market.id)} className="flex w-full items-center gap-3 text-left">
              <span className="w-28 truncate text-xs">{r.market.name}</span><Bar value={100 - r.cotIndex} tone="down" /><span className="num w-8 text-right text-xs text-down">{Math.round(r.cotIndex)}</span>
            </button>))}
          </div>
        </Panel>
        <Panel title="En bref" subtitle="Ce qu'il faut retenir du dernier rapport">
          {!data ? <Skeleton className="h-28" /> : <Brief data={data} onSelect={setSel} />}
          <p className="mt-2 text-[10.5px] leading-relaxed text-mute" title="Le COT Index situe le net d'une catégorie dans sa fourchette des 3 dernières années. Les commerciaux (couverture) jouent souvent à contre-courant.">
            COT Index : 0 = position la plus courte sur 3 ans, 100 = la plus longue. Au-delà de 90 ou sous 10 : extrême.
          </p>
        </Panel>
      </div>

      <Panel
        title="Signaux de la semaine"
        subtitle="Positionnements extrêmes, commerciaux à contre-courant, flux inhabituels et bascules, sur les 26 marchés suivis"
        bodyClass="p-0"
      >
        {!data ? <Skeleton className="m-4 h-24" /> : (() => {
          const list = data.flatMap((r) => (r.alerts || []).map((a) => ({ r, a })));
          const order = ["extreme_long", "extreme_short", "funds", "divergence", "flip", "streak", "flow"];
          list.sort((x, y) => order.indexOf(x.a.kind) - order.indexOf(y.a.kind));
          return list.length ? (
            <ul className="grid divide-line/60 md:grid-cols-2 xl:grid-cols-3">
              {list.map(({ r, a }, i) => (
                <li key={r.market.id + a.kind + i}>
                  <button onClick={() => setSel(r.market.id)}
                    className={clsx("flex h-full w-full items-start gap-3 border-b border-line/60 px-4 py-2.5 text-left transition-colors hover:bg-panel-2", sel === r.market.id && "bg-accent/[0.07]")}>
                    <span className={clsx("mt-1 h-2 w-2 shrink-0 rounded-full", a.tone === "up" ? "bg-up shadow-[0_0_8px_var(--color-up)]" : a.tone === "down" ? "bg-down shadow-[0_0_8px_var(--color-down)]" : "bg-gold")} />
                    <span className="min-w-0">
                      <span className="flex items-center gap-2"><span className="text-[12.5px] font-semibold">{r.market.name}</span><Badge tone={a.tone}>{ALERT_LABEL[a.kind] || a.kind}</Badge></span>
                      <span className="mt-0.5 block text-[11px] leading-snug text-mute">{a.text}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="px-4 py-5 text-center text-xs text-mute">Aucun signal remarquable cette semaine : pas de positionnement extrême ni de flux inhabituel.</p>;
        })()}
      </Panel>

      <SmartMoney data={data} sel={sel} onSelect={setSel} />

      <div className="grid gap-4 2xl:grid-cols-[1.15fr_1fr]">
        <Panel
          title="Positionnement des marchés"
          subtitle="Non-commerciaux (spéculateurs) · contrats futures"
          bodyClass="p-0"
          right={<div className="flex items-center gap-2">
            <Segmented value={sort} onChange={setSort} size="xs" options={[{ value: "default", label: "Par classe" }, { value: "index", label: "COT Index" }, { value: "funds", label: "Fonds" }, { value: "change", label: "Variation" }]} />
            <button onClick={() => exportCsv(rows)} disabled={!rows.length} title="Télécharger le tableau (CSV, ouvrable dans Excel)"
              className="rounded-md px-2 py-1 text-[11px] font-medium text-mute ring-1 ring-inset ring-line hover:text-fg disabled:opacity-40">CSV</button>
          </div>}
        >
          <div className="flex gap-1 overflow-x-auto border-b border-line px-3 py-2">
            {GROUPS.map((g) => (
              <button key={g} onClick={() => setGroup(g)} className={clsx("whitespace-nowrap rounded-md px-2.5 py-1 text-[11.5px] font-medium", g === group ? "bg-panel-3 text-fg" : "text-mute hover:text-fg")}>{g}</button>
            ))}
          </div>
          {error ? <div className="p-4"><ErrorState error={error} /></div> : isLoading && !data ? (
            <div className="space-y-2 p-4">{Array.from({ length: 10 }).map((_, i) => <Skeleton key={i} className="h-8" />)}</div>
          ) : (
            <div className="max-h-[640px] overflow-auto">
              <table className="w-full text-[12px]">
                <thead className="sticky top-0 z-10 bg-panel text-[10.5px] uppercase tracking-wider text-mute">
                  <tr className="border-b border-line">
                    <th className="px-4 py-2 text-left font-semibold">Marché</th>
                    <th className="px-2 py-2 text-right font-semibold">Net spéc.</th>
                    <th className="px-2 py-2 text-right font-semibold">Var. hebdo</th>
                    <th className="px-2 py-2 text-right font-semibold">% Long</th>
                    <th className="w-36 px-2 py-2 text-left font-semibold">COT Index</th>
                    <th className="px-2 py-2 text-right font-semibold" title="COT Index 3 ans des fonds à levier (financiers) ou de la gestion alternative (matières premières), rapport détaillé">Fonds</th>
                    <th className="px-2 py-2 text-left font-semibold">Signal</th>
                    <th className="px-4 py-2 text-right font-semibold">52 sem.</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.market.id} onClick={() => setSel(r.market.id)}
                      className={clsx("cursor-pointer border-b border-line/60 transition-colors hover:bg-panel-2", sel === r.market.id && "bg-accent/[0.07]")}>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          {sel === r.market.id && <span className="h-4 w-0.5 rounded bg-accent" />}
                          <div><p className="font-medium text-fg">{r.market.name}</p><p className="text-[10px] text-mute">{r.market.group}</p></div>
                        </div>
                      </td>
                      <td className={clsx("num px-2 text-right", tone(r.latest.specNet))}>{fmtSigned(r.latest.specNet)}</td>
                      <td className={clsx("num px-2 text-right", tone(r.weekChange))}>
                        {fmtSigned(r.weekChange)}
                        {Math.abs(r.streak) >= 3 && <span className="ml-1 text-[9.5px] opacity-80" title={`${Math.abs(r.streak)} semaines consécutives ${r.streak > 0 ? "d'achats" : "de ventes"}`}>{r.streak > 0 ? "▲" : "▼"}{Math.abs(r.streak)}</span>}
                      </td>
                      <td className="num px-2 text-right text-dim">{fmtNum(r.longPct, 0)}%</td>
                      <td className="px-2">
                        <div className="flex items-center gap-2">
                          <div className="relative h-1.5 flex-1 rounded-full bg-gradient-to-r from-down/40 via-panel-3 to-up/40">
                            <span className="absolute top-1/2 h-3 w-1 -translate-y-1/2 rounded-sm bg-fg shadow" style={{ left: `calc(${r.cotIndex}% - 2px)` }} />
                          </div>
                          <span className="num w-7 text-right text-[11px]">{Math.round(r.cotIndex)}</span>
                        </div>
                      </td>
                      <td className={clsx("num px-2 text-right text-[11px]", r.fundIndex == null ? "text-mute" : r.fundIndex >= 80 ? "text-up" : r.fundIndex <= 20 ? "text-down" : "text-dim")}>{r.fundIndex == null ? "—" : Math.round(r.fundIndex)}</td>
                      <td className="px-2"><Badge tone={signalTone(r.signal)}>{r.signal}</Badge></td>
                      <td className="px-4 py-1 text-right"><Sparkline data={r.spark} width={80} height={22} color={r.latest.specNet >= 0 ? "var(--color-up)" : "var(--color-down)"} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
        <CotDetail id={sel} />
      </div>
    </div>
  );
}

function CotDetail({ id }: { id: string }) {
  const { data, error } = useApi<Detail>(`/api/cot?id=${id}`, 1800);
  const px = PRICE_MAP[id];
  const { data: price } = useApi<{ candles: { time: number; close: number }[] }>(px ? `/api/candles?id=${px.id}&interval=1wk&range=5y` : null, 3600);
  const [range, setRange] = useState<"52" | "104" | "156" | "all">("104");
  const [view, setView] = useState<"legacy" | "detail">("legacy");
  const detailed = view === "detail" && !!data?.detail;

  const hist = useMemo(() => {
    const h = data?.history || [];
    return range === "all" ? h : h.slice(-Number(range));
  }, [data, range]);

  const option = useMemo(() => {
    const dates = hist.map((h) => h.date);
    // Prix hebdo aligné sur les dates COT (dernière clôture connue à la date du rapport)
    const pc = price?.candles || [];
    const priceSeries = dates.map((d) => {
      const t = new Date(d).getTime() / 1000 + 86400;
      let v: number | null = null;
      for (const c of pc) { if (c.time <= t) v = c.close; else break; }
      return v;
    });
    return {
      tooltip: { ...TOOLTIP, valueFormatter: (v: number) => (v == null ? "—" : Math.abs(v) > 1000 ? fmtCompact(v) : fmtNum(v, 2)) },
      legend: { top: 0, textStyle: { color: "#8a96a8", fontSize: 11 }, itemWidth: 14, itemHeight: 3, icon: "rect" },
      grid: [{ left: 56, right: 56, top: 34, height: "52%" }, { left: 56, right: 56, top: "72%", height: "18%" }],
      xAxis: [
        { type: "category", data: dates, ...AXIS, axisLabel: { show: false } },
        { type: "category", data: dates, gridIndex: 1, ...AXIS, axisLabel: { ...AXIS.axisLabel, formatter: (v: string) => v.slice(2, 7) } },
      ],
      yAxis: [
        { type: "value", ...AXIS, axisLabel: { ...AXIS.axisLabel, formatter: (v: number) => fmtCompact(v) } },
        { type: "value", ...AXIS, splitLine: { show: false }, scale: true, inverse: px?.inverse },
        { type: "value", gridIndex: 1, ...AXIS, axisLabel: { ...AXIS.axisLabel, formatter: (v: number) => fmtCompact(v) } },
      ],
      dataZoom: [{ type: "inside", xAxisIndex: [0, 1] }],
      series: [
        ...(detailed ? data!.detail!.map((c, i) => ({
          name: c.name, type: "line", data: hist.map((h) => (h.cats ? h.cats[i][0] - h.cats[i][1] : null)), smooth: 0.2, showSymbol: false, connectNulls: true,
          lineStyle: { width: i === 0 ? 2 : 1.4, color: CAT_COLORS[i], type: i === 3 ? "dashed" : "solid" }, itemStyle: { color: CAT_COLORS[i] },
          ...(i === 0 ? { markLine: { silent: true, symbol: "none", data: [{ yAxis: 0 }], lineStyle: { color: "#2a3445", type: "solid" }, label: { show: false } } } : {}),
        })) : []),
        ...(detailed ? [] : [{ name: "Spéculateurs", type: "line", data: hist.map((h) => h.specNet), smooth: 0.2, showSymbol: false, lineStyle: { width: 2, color: "#e8b64c" }, itemStyle: { color: "#e8b64c" },
          areaStyle: { color: { type: "linear", x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: "rgba(232,182,76,.22)" }, { offset: 1, color: "rgba(232,182,76,0)" }] } },
          markLine: { silent: true, symbol: "none", data: [{ yAxis: 0 }], lineStyle: { color: "#2a3445", type: "solid" }, label: { show: false } } },
        { name: "Commerciaux", type: "line", data: hist.map((h) => h.commNet), smooth: 0.2, showSymbol: false, lineStyle: { width: 1.6, color: "#4c8dff" }, itemStyle: { color: "#4c8dff" } },
        { name: "Petits porteurs", type: "line", data: hist.map((h) => h.smallNet), smooth: 0.2, showSymbol: false, lineStyle: { width: 1.2, color: "#9b7bff", type: "dashed" }, itemStyle: { color: "#9b7bff" } }]),
        ...(px ? [{ name: `Prix ${px.id}${px.inverse ? " (inversé)" : ""}`, type: "line", yAxisIndex: 1, data: priceSeries, showSymbol: false, lineStyle: { width: 1.2, color: "#cfd6e0", opacity: 0.55 }, itemStyle: { color: "#cfd6e0" } }] : []),
        { name: "Open interest", type: "bar", xAxisIndex: 1, yAxisIndex: 2, data: hist.map((h) => h.oi), itemStyle: { color: "rgba(138,150,168,.35)" }, barWidth: "60%" },
      ],
    };
  }, [hist, price, px, detailed, data]);

  const lsOption = useMemo(() => {
    const h = (data?.history || []).slice(-26);
    const fund = detailed;
    return {
      tooltip: { ...TOOLTIP, valueFormatter: (v: number) => fmtCompact(Math.abs(v)) },
      grid: { left: 50, right: 12, top: 10, bottom: 24 },
      xAxis: { type: "category", data: h.map((x) => x.date.slice(5)), ...AXIS },
      yAxis: { type: "value", ...AXIS, axisLabel: { ...AXIS.axisLabel, formatter: (v: number) => fmtCompact(v) } },
      series: [
        { name: "Longs", type: "bar", stack: "s", data: h.map((x) => (fund ? x.cats?.[0][0] ?? null : x.specLong)), itemStyle: { color: "rgba(31,207,138,.75)", borderRadius: [3, 3, 0, 0] } },
        { name: "Shorts", type: "bar", stack: "s", data: h.map((x) => (fund ? (x.cats ? -x.cats[0][1] : null) : -x.specShort)), itemStyle: { color: "rgba(242,71,94,.75)", borderRadius: [0, 0, 3, 3] } },
      ],
    };
  }, [data, detailed]);

  if (error) return <Panel title="Détail"><ErrorState error={error} /></Panel>;
  if (!data) return <Panel title="Détail"><Skeleton className="h-[640px]" /></Panel>;
  const l = data.latest;
  return (
    <div className="space-y-4">
      <Panel
        halo={data.cotIndex >= 60 ? "up" : data.cotIndex <= 40 ? "down" : "electric"}
        title={<span className="flex items-center gap-2">{data.market.name} <Badge tone={signalTone(data.signal)}>{data.signal}</Badge></span>}
        subtitle={`Code CFTC ${data.market.code} · rapport du ${new Date(l.date).toLocaleDateString("fr-FR")}`}
        right={<div className="flex flex-wrap items-center justify-end gap-2">
          {data.detail && <Segmented value={view} onChange={setView} size="xs" options={[{ value: "legacy", label: "Legacy" }, { value: "detail", label: data.report === "DIS" ? "Disaggregated" : "TFF" }]} />}
          <Segmented value={range} onChange={setRange} size="xs" options={[{ value: "52", label: "1 an" }, { value: "104", label: "2 ans" }, { value: "156", label: "3 ans" }, { value: "all", label: "5 ans" }]} />
        </div>}
      >
        <div className="grid grid-cols-3 gap-2 pb-2">
          <Gauge value={data.cotIndex} min={0} max={100} label="COT Index 3 ans" sub="Spéculateurs" size={130} />
          <Gauge value={data.cotIndex26} min={0} max={100} label="COT Index 26 sem." sub="Court terme" size={130} />
          {detailed && data.fundIndex != null
            ? <Gauge value={data.fundIndex} min={0} max={100} label={data.detail![0].name} sub="Index 3 ans" size={130} />
            : <Gauge value={data.commIndex} min={0} max={100} label="Commerciaux" sub="Index 3 ans" size={130} />}
        </div>
        <EChart option={option} height={380} />
      </Panel>
      <div className="grid gap-4 md:grid-cols-[1fr_1.3fr]">
        <Panel title="Détail des positions" subtitle={detailed ? `Rapport ${data.report === "DIS" ? "Disaggregated" : "TFF"} · contrats` : "Rapport Legacy · contrats"}>
          {detailed ? (
            <table className="w-full text-[12px]">
              <thead className="text-[10.5px] uppercase tracking-wider text-mute"><tr><th className="pb-2 text-left">Catégorie</th><th className="pb-2 pl-3 text-right">Net</th><th className="pb-2 pl-3 text-right">Var. hebdo</th><th className="pb-2 pl-3 text-right" title="COT Index 3 ans de la catégorie">Index</th></tr></thead>
              <tbody className="num">
                {data.detail!.map((c, i) => (
                  <tr key={c.name} className="border-t border-line/60" title={`${c.label} : ${fmtCompact(c.long)} long / ${fmtCompact(c.shortPos)} short`}>
                    <td className="py-2 font-sans text-dim"><span className="flex items-center gap-2"><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: CAT_COLORS[i] }} />{c.name}</span></td>
                    <td className={clsx("whitespace-nowrap pl-3 text-right", tone(c.net))}>{fmtSigned(c.net)}</td>
                    <td className={clsx("whitespace-nowrap pl-3 text-right", tone(c.change))}>{fmtSigned(c.change)}</td>
                    <td className="pl-3 text-right">{Math.round(c.index)}</td>
                  </tr>
                ))}
                <tr className="border-t border-line/60"><td className="py-2 font-sans text-dim">Open interest</td><td colSpan={3} className="text-right">{fmtCompact(l.oi)}</td></tr>
              </tbody>
            </table>
          ) : (
          <table className="w-full text-[12px]">
            <thead className="text-[10.5px] uppercase tracking-wider text-mute"><tr><th className="pb-2 text-left">Catégorie</th><th className="pb-2 text-right">Long</th><th className="pb-2 text-right">Short</th><th className="pb-2 text-right">Net</th></tr></thead>
            <tbody className="num">
              {[["Spéculateurs", l.specLong, l.specShort, l.specNet], ["Commerciaux", l.commLong, l.commShort, l.commNet], ["Petits porteurs", l.smallLong, l.smallShort, l.smallNet]].map(([n, a, b, c]) => (
                <tr key={n as string} className="border-t border-line/60"><td className="py-2 font-sans text-dim">{n}</td><td className="text-right">{fmtCompact(a as number)}</td><td className="text-right">{fmtCompact(b as number)}</td><td className={clsx("text-right", tone(c as number))}>{fmtSigned(c as number)}</td></tr>
              ))}
              <tr className="border-t border-line/60"><td className="py-2 font-sans text-dim">Open interest</td><td colSpan={3} className="text-right">{fmtCompact(l.oi)}</td></tr>
              <tr className="border-t border-line/60"><td className="py-2 font-sans text-dim">Variation hebdo (spéc.)</td><td colSpan={3} className={clsx("text-right", tone(data.weekChange))}>{fmtSigned(data.weekChange)}</td></tr>
            </tbody>
          </table>
          )}
        </Panel>
        <Panel title={detailed ? `Longs vs shorts · ${data.detail![0].name}` : "Longs vs shorts spéculatifs"} subtitle="26 dernières semaines"><EChart option={lsOption} height={210} /></Panel>
      </div>
    </div>
  );
}

// Carte du « smart money » : où se placent les fonds (rapport détaillé) sur leur fourchette 3 ans, par classe d'actifs
const SM_GROUPS = [
  { value: "fx", label: "Devises", groups: ["Devises"] },
  { value: "cmd", label: "Matières premières", groups: ["Métaux", "Énergie", "Agricoles"] },
  { value: "fin", label: "Indices, taux, crypto", groups: ["Indices", "Taux", "Crypto"] },
] as const;

function SmartMoney({ data, sel, onSelect }: { data: Row[] | undefined; sel: string; onSelect: (id: string) => void }) {
  const [g, setG] = useState<(typeof SM_GROUPS)[number]["value"]>("fx");
  const groups = SM_GROUPS.find((x) => x.value === g)!.groups as readonly string[];
  const rows = useMemo(() => (data || [])
    .filter((r) => groups.includes(r.market.group) && r.fundIndex != null)
    .sort((a, b) => b.fundIndex! - a.fundIndex!), [data, groups]);
  const anyDetail = (data || []).some((r) => r.fundIndex != null);
  if (data && !anyDetail) return null;
  return (
    <Panel
      title="Où sont les fonds ?"
      subtitle="COT Index 3 ans des fonds à levier (devises, indices, taux) et de la gestion alternative (matières premières) · rapports détaillés CFTC"
      right={<Segmented value={g} onChange={setG} size="xs" options={SM_GROUPS.map(({ value, label }) => ({ value, label }))} />}
    >
      {!data ? <Skeleton className="h-40" /> : (
        <div className="grid gap-x-8 gap-y-1.5 md:grid-cols-2">
          {rows.map((r) => {
            const v = r.fundIndex! - 50;
            return (
              <button key={r.market.id} onClick={() => onSelect(r.market.id)}
                className={clsx("grid grid-cols-[8.5rem_1fr_2.5rem_4.5rem] items-center gap-3 rounded-md px-2 py-1 text-left text-[12px] transition-colors hover:bg-panel-2", sel === r.market.id && "bg-accent/[0.07]")}>
                <span className="truncate">{r.market.name}</span>
                <span className="relative h-2 rounded-full bg-panel-3">
                  <span className="absolute inset-y-0 left-1/2 w-px bg-line-2" />
                  <span className={clsx("absolute inset-y-0 rounded-full", v >= 0 ? "bg-up/80" : "bg-down/80")}
                    style={v >= 0 ? { left: "50%", width: `${v}%` } : { right: "50%", width: `${-v}%` }} />
                </span>
                <span className={clsx("num text-right font-semibold", r.fundIndex! >= 80 ? "text-up" : r.fundIndex! <= 20 ? "text-down" : "text-dim")}>{Math.round(r.fundIndex!)}</span>
                <span className={clsx("num text-right text-[11px]", tone(r.fundChange))} title="Variation hebdo du net des fonds (contrats)">{fmtSigned(r.fundChange ?? 0)}</span>
              </button>
            );
          })}
        </div>
      )}
      <p className="mt-3 text-[10.5px] leading-relaxed text-mute">À droite du centre : fonds plus acheteurs que d&apos;habitude sur 3 ans ; à gauche : plus vendeurs. Au-delà de 80 ou sous 20, le positionnement est tendu et un retournement devient plus probable. Dernière colonne : variation de la semaine.</p>
    </Panel>
  );
}

function exportCsv(rows: Row[]) {
  const head = ["Marché", "Classe", "Date", "Net spéculateurs", "Var. hebdo", "% long", "COT Index 3 ans", "COT Index 26 sem.", "Index commerciaux", "Net fonds", "Var. fonds", "Index fonds", "Série (semaines)", "Open interest", "Signal"];
  const cell = (v: unknown) => { const t = v == null ? "" : typeof v === "number" ? String(Math.round(v * 100) / 100).replace(".", ",") : String(v); return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const lines = rows.map((r) => [r.market.name, r.market.group, r.latest.date, r.latest.specNet, r.weekChange, r.longPct, r.cotIndex, r.cotIndex26, r.commIndex, r.fundNet, r.fundChange, r.fundIndex, r.streak, r.latest.oi, r.signal].map(cell).join(";"));
  // BOM UTF-8 + séparateur « ; » : ouverture directe dans Excel en français
  const blob = new Blob(["\ufeff" + [head.join(";"), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `cot-${rows[0]?.latest.date || "rapport"}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Synthèse automatique du rapport : plus gros achats et ventes des fonds, séries, extrêmes, biais sur le dollar
function Brief({ data, onSelect }: { data: Row[]; onSelect: (id: string) => void }) {
  const items = useMemo(() => {
    const out: { id?: string; tone: "up" | "down" | "neutral"; text: string }[] = [];
    // Variation rapportée à l'open interest, pour comparer des marchés de tailles différentes
    const flow = (r: Row) => (r.fundChange ?? r.weekChange) / Math.max(1, r.latest.oi);
    const byFlow = [...data].sort((a, b) => flow(b) - flow(a));
    const buy = byFlow[0], sell = byFlow.at(-1);
    const who = (r: Row) => (r.fundChange != null ? "des fonds" : "des spéculateurs");
    if (buy && flow(buy) > 0) out.push({ id: buy.market.id, tone: "up", text: `Plus gros achat ${who(buy)} : ${buy.market.name} (${fmtSigned(buy.fundChange ?? buy.weekChange)} contrats)` });
    if (sell && flow(sell) < 0) out.push({ id: sell.market.id, tone: "down", text: `Plus grosse vente ${who(sell)} : ${sell.market.name} (${fmtSigned(sell.fundChange ?? sell.weekChange)} contrats)` });
    const streak = [...data].sort((a, b) => Math.abs(b.streak) - Math.abs(a.streak))[0];
    if (streak && Math.abs(streak.streak) >= 3) out.push({ id: streak.market.id, tone: streak.streak > 0 ? "up" : "down", text: `${streak.market.name} : ${Math.abs(streak.streak)} semaines de suite ${streak.streak > 0 ? "à l'achat" : "à la vente"}` });
    const fx = data.filter((r) => r.market.group === "Devises" && !["DXY", "MXN"].includes(r.market.id));
    const idx = (r: Row) => r.fundIndex ?? r.cotIndex;
    if (fx.length) {
      const longs = fx.filter((r) => idx(r) > 50).length;
      out.push({ tone: longs > fx.length / 2 ? "down" : longs < fx.length / 2 ? "up" : "neutral", text: `Dollar : les fonds sont plus acheteurs que d'habitude sur ${longs} devise${longs > 1 ? "s" : ""} sur ${fx.length} (biais ${longs > fx.length / 2 ? "baissier" : longs < fx.length / 2 ? "haussier" : "neutre"} USD)` });
    }
    const ext = data.filter((r) => r.cotIndex >= 90 || r.cotIndex <= 10).length;
    if (ext) out.push({ tone: "neutral", text: `${ext} marché${ext > 1 ? "s" : ""} en positionnement extrême` });
    return out;
  }, [data]);
  return (
    <ul className="space-y-1.5">
      {items.map((it, i) => (
        <li key={i}>
          <button disabled={!it.id} onClick={() => it.id && onSelect(it.id)} className="flex w-full items-start gap-2 text-left text-[11.5px] leading-snug text-dim enabled:hover:text-fg">
            <span className={clsx("mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full", it.tone === "up" ? "bg-up" : it.tone === "down" ? "bg-down" : "bg-gold")} />
            {it.text}
          </button>
        </li>
      ))}
    </ul>
  );
}
