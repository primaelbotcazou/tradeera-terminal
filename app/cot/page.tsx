"use client";
import { useMemo, useRef, useState, useEffect } from "react";
import clsx from "clsx";
import { T, SERIES, alpha } from "@/lib/theme";
import { useApi } from "@/lib/useApi";
import { Panel, Segmented, Badge, Skeleton, ErrorState, Meter, Sparkline, CenterBar, RangeMark } from "@/components/ui";
import { useEdition } from "@/lib/useEdition";
import { useAsset } from "@/lib/useAsset";
import CotMap from "@/components/widgets/CotMap";
import EChart, { AXIS, LEGEND, TOOLTIP } from "@/components/charts/EChart";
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
type Row = Summary & { spark: number[]; trail?: number[]; dates?: string[] };
type Detail = Summary & { history: CotPoint[] };

// Instrument de prix associé (inverse = la paire cotée est USD/XXX, donc mouvement opposé à la devise)
const PRICE_MAP: Record<string, { id: string; inverse?: boolean }> = {
  EUR: { id: "EURUSD" }, GBP: { id: "GBPUSD" }, JPY: { id: "USDJPY", inverse: true }, CHF: { id: "USDCHF", inverse: true },
  CAD: { id: "USDCAD", inverse: true }, AUD: { id: "AUDUSD" }, NZD: { id: "NZDUSD" }, DXY: { id: "DXY" }, GOLD: { id: "XAUUSD" },
  SILVER: { id: "XAGUSD" }, COPPER: { id: "COPPER" }, WTI: { id: "WTI" }, NATGAS: { id: "NATGAS" }, ES: { id: "SPX" }, NQ: { id: "NDX" },
  YM: { id: "DJI" }, VIX: { id: "VIX" }, BTC: { id: "BTCUSD" }, ZN: { id: "US10Y", inverse: true }, ZB: { id: "US10Y", inverse: true },
};

/** Marché COT qui correspond à un actif du terminal */
const COT_OF: Record<string, string> = Object.fromEntries(Object.entries(PRICE_MAP).reverse().map(([m, p]) => [p.id, m]));

const ALERT_LABEL: Record<string, string> = { extreme_long: "Extrême long", extreme_short: "Extrême short", divergence: "Divergence", flow: "Flux inhabituel", flip: "Bascule", funds: "Fonds", streak: "Série" };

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
  const [asset, setAsset] = useAsset();
  const fromUrl = useRef(true);
  useEffect(() => {
    const m = fromUrl.current ? new URLSearchParams(window.location.search).get("m")?.toUpperCase() : null;
    fromUrl.current = false;
    // Le marché suit l'actif choisi dans la liste de gauche, sauf si l'adresse en impose un
    if (m) setSelState(m);
    else if (COT_OF[asset]) setSelState((s) => (PRICE_MAP[s]?.id === asset ? s : COT_OF[asset]));
  }, [asset]);
  const setSel = (id: string) => {
    setSelState(id);
    if (PRICE_MAP[id]) setAsset(PRICE_MAP[id].id);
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
  const full = useEdition() === "full";
  const next = mounted ? nextCotRelease() : null;
  const reportDate = data?.[0]?.latest.date;

  const extreme = (title: string, list: Row[], cls: string) => (
    <div>
      <p className="text-[13px] text-mute">{title}</p>
      {list.map((r) => (
        <button key={r.market.id} onClick={() => setSel(r.market.id)} className="flex w-full justify-between gap-3 py-0.5 text-left hover:text-accent">
          <span className="truncate">{r.market.name}</span><span className={clsx("num font-semibold", cls)}>{Math.round(r.cotIndex)}</span>
        </button>
      ))}
    </div>
  );

  return (
    <div className="desk">
      <div className="desk lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section className="px-5 py-5">
          <p className="text-[13px] text-mute">
            Rapport CFTC du {reportDate ? new Date(reportDate).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }) : "…"}. Le suivant sort {next ? <span className="num text-gold">{countdown(next)}</span> : "vendredi"}, vendredi 15 h 30 à New York.
          </p>
          {!data ? <Skeleton className="mt-3 h-28" /> : <Brief data={data} onSelect={setSel} />}
        </section>
        <section className="px-5 py-5">
          {!data ? <Skeleton className="h-28" /> : (
            <div className="grid grid-cols-2 gap-8">
              {extreme("Les plus acheteurs", extremes.long, "text-up")}
              {extreme("Les plus vendeurs", extremes.short, "text-down")}
            </div>
          )}
          <p className="mt-3 text-[13px] leading-snug text-mute">COT Index sur 3 ans : 0 pour la position la plus vendeuse des spéculateurs, 100 pour la plus acheteuse. Au-delà de 90 ou sous 10, c&apos;est un extrême.</p>
        </section>
      </div>

      <div className="desk xl:grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)]">
        <Panel title="Marchés" bodyClass=""
          right={<>
            <Segmented value={sort} onChange={setSort} size="xs" options={[{ value: "default", label: "Par classe" }, { value: "index", label: "COT Index" }, { value: "funds", label: "Fonds" }, { value: "change", label: "Variation" }]} />
            {full && <button onClick={() => exportCsv(rows)} disabled={!rows.length} title="Télécharger le tableau pour Excel" className="text-[13px] text-dim underline underline-offset-2 hover:text-fg disabled:opacity-40">Exporter</button>}
          </>}>
          <div className="no-bar flex gap-4 overflow-x-auto px-5 pb-2 text-[13px]">
            {GROUPS.map((g) => (
              <button key={g} onClick={() => setGroup(g)} className={clsx("whitespace-nowrap py-1", g === group ? "font-semibold text-accent" : "text-dim hover:text-fg")}>{g}</button>
            ))}
          </div>
          {error ? <div className="p-5"><ErrorState error={error} /></div> : isLoading && !data ? (
            <div className="space-y-2 p-5">{Array.from({ length: 12 }).map((_, i) => <Skeleton key={i} className="h-8" />)}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="data">
                <thead className="text-left">
                  <tr>
                    <th>Marché</th>
                    <th className="text-right">Net<span className="hidden sm:inline"> spéculateurs</span></th>
                    <th className="hidden text-right sm:table-cell">Semaine</th>
                    <th className="hidden text-right min-[1700px]:table-cell">Acheteurs</th>
                    <th className="text-right sm:w-40 sm:text-left"><span className="hidden sm:inline">COT </span>Index</th>
                    <th className="hidden text-right sm:table-cell" title="COT Index 3 ans des fonds, rapport détaillé">Fonds</th>
                    <th>Signal</th>
                    <th className="hidden text-right min-[1500px]:table-cell">Sur un an</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.market.id} onClick={() => setSel(r.market.id)} className={clsx("cursor-pointer", sel === r.market.id ? "bg-electric/40" : "hover:bg-panel-2")}>
                      <td className="whitespace-nowrap font-medium">{r.market.name}</td>
                      <td className={clsx("text-right", tone(r.latest.specNet))}>{fmtSigned(r.latest.specNet)}</td>
                      <td className="hidden whitespace-nowrap text-right text-dim sm:table-cell" title={Math.abs(r.streak) >= 3 ? `${Math.abs(r.streak)} semaines de suite ${r.streak > 0 ? "à l'achat" : "à la vente"}` : undefined}>{fmtSigned(r.weekChange)}</td>
                      <td className="hidden text-right text-dim min-[1700px]:table-cell">{fmtNum(r.longPct, 0)} %</td>
                      <td>
                        <div className="flex items-center justify-end gap-3">
                          <span className="hidden flex-1 sm:block"><RangeMark value={r.cotIndex} /></span>
                          <span className="w-7 shrink-0 text-right font-semibold">{Math.round(r.cotIndex)}</span>
                        </div>
                      </td>
                      <td className="hidden text-right text-dim sm:table-cell">{r.fundIndex == null ? "" : Math.round(r.fundIndex)}</td>
                      <td>{r.signal === "Neutre" ? <span className="text-mute">Neutre</span> : <Badge tone={signalTone(r.signal)}>{r.signal}</Badge>}</td>
                      <td className="hidden text-right min-[1500px]:table-cell"><Sparkline data={r.spark} width={84} height={20} color="var(--color-dim)" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
        <CotDetail id={sel} />
      </div>

      <CotMap rows={data} sel={sel} onSelect={setSel} />
      {full && <SmartMoney data={data} sel={sel} onSelect={setSel} />}
      <Signals data={data} sel={sel} onSelect={setSel} />
    </div>
  );
}

const ALERT_ORDER = ["extreme_long", "extreme_short", "funds", "divergence", "flip", "streak", "flow"];

/** Signaux de la semaine, réunis par marché */
function Signals({ data, sel, onSelect }: { data: Row[] | undefined; sel: string; onSelect: (id: string) => void }) {
  const list = useMemo(() => (data || []).filter((r) => r.alerts?.length)
    .map((r) => ({ r, alerts: [...r.alerts].sort((a, b) => ALERT_ORDER.indexOf(a.kind) - ALERT_ORDER.indexOf(b.kind)) }))
    .sort((a, b) => ALERT_ORDER.indexOf(a.alerts[0].kind) - ALERT_ORDER.indexOf(b.alerts[0].kind)), [data]);
  return (
    <Panel title="Signaux de la semaine" subtitle="Extrêmes, commerciaux à contre-courant, flux inhabituels et bascules">
      {!data ? <Skeleton className="h-24" /> : !list.length ? <p className="text-dim">Rien de remarquable cette semaine : pas de position extrême ni de flux inhabituel.</p> : (
        <ul className="gap-x-10 md:columns-2 2xl:columns-3">
          {list.map(({ r, alerts }) => (
            <li key={r.market.id} className="break-inside-avoid border-t border-line first:border-0">
              <button onClick={() => onSelect(r.market.id)} className={clsx("w-full py-2.5 text-left hover:text-accent", sel === r.market.id && "text-accent")}>
                <span className="font-semibold">{r.market.name}</span>
                {alerts.map((a) => (
                  <span key={a.kind} className="mt-0.5 block text-[13px] leading-snug text-dim">{!["funds", "streak"].includes(a.kind) && <Badge tone={a.tone}>{ALERT_LABEL[a.kind] || a.kind}</Badge>} {a.text}</span>
                ))}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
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
    const priceName = px?.inverse ? "Prix (inversé)" : "Prix";
    return {
      tooltip: { ...TOOLTIP, valueFormatter: (v: number) => (v == null ? "—" : Math.abs(v) > 1000 ? fmtCompact(v) : fmtNum(v, 2)) },
      legend: { ...LEGEND, type: "scroll", right: 0, data: [...(detailed ? data!.detail!.map((c) => c.name) : ["Spéculateurs", "Commerciaux", "Petits porteurs"]), ...(px ? [priceName] : [])] },
      grid: [{ left: 56, right: 56, top: 34, height: "52%" }, { left: 56, right: 56, top: "72%", height: "18%" }],
      xAxis: [
        { type: "category", data: dates, ...AXIS, axisLabel: { show: false } },
        { type: "category", data: dates, gridIndex: 1, ...AXIS, axisLabel: { ...AXIS.axisLabel, formatter: (v: string) => v.slice(2, 7) } },
      ],
      yAxis: [
        { type: "value", ...AXIS, axisLabel: { ...AXIS.axisLabel, formatter: (v: number) => fmtCompact(v) } },
        { type: "value", ...AXIS, splitLine: { show: false }, axisLabel: { ...AXIS.axisLabel, formatter: (v: number) => v.toLocaleString("fr-FR") }, scale: true, inverse: px?.inverse },
        { type: "value", gridIndex: 1, ...AXIS, axisLabel: { ...AXIS.axisLabel, formatter: (v: number) => fmtCompact(v) } },
      ],
      dataZoom: [{ type: "inside", xAxisIndex: [0, 1], zoomOnMouseWheel: "ctrl" }],
      series: [
        ...(detailed ? data!.detail!.map((c, i) => ({
          name: c.name, type: "line", data: hist.map((h) => (h.cats ? h.cats[i][0] - h.cats[i][1] : null)), showSymbol: false, connectNulls: true,
          lineStyle: { width: i === 0 ? 2 : 1.4, color: SERIES[i], type: i === 3 ? "dashed" : "solid" }, itemStyle: { color: SERIES[i] },
          ...(i === 0 ? { markLine: { silent: true, symbol: "none", data: [{ yAxis: 0 }], lineStyle: { color: T.line2, type: "solid" }, label: { show: false } } } : {}),
        })) : []),
        ...(detailed ? [] : [{ name: "Spéculateurs", type: "line", data: hist.map((h) => h.specNet), showSymbol: false, lineStyle: { width: 2, color: SERIES[0] }, itemStyle: { color: SERIES[0] },
          markLine: { silent: true, symbol: "none", data: [{ yAxis: 0 }], lineStyle: { color: T.line2, type: "solid" }, label: { show: false } } },
        { name: "Commerciaux", type: "line", data: hist.map((h) => h.commNet), showSymbol: false, lineStyle: { width: 1.6, color: SERIES[1] }, itemStyle: { color: SERIES[1] } },
        { name: "Petits porteurs", type: "line", data: hist.map((h) => h.smallNet), showSymbol: false, lineStyle: { width: 1.4, color: SERIES[2] }, itemStyle: { color: SERIES[2] } }]),
        ...(px ? [{ name: priceName, type: "line", yAxisIndex: 1, data: priceSeries, showSymbol: false, lineStyle: { width: 1.2, color: T.fg, opacity: 0.45 }, itemStyle: { color: T.fg } }] : []),
        { name: "Positions ouvertes", type: "bar", xAxisIndex: 1, yAxisIndex: 2, data: hist.map((h) => h.oi), itemStyle: { color: alpha(T.mute, 0.4) }, barWidth: "60%" },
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
        { name: "Longs", type: "bar", stack: "s", data: h.map((x) => (fund ? x.cats?.[0][0] ?? null : x.specLong)), itemStyle: { color: alpha(T.up, 0.75) } },
        { name: "Shorts", type: "bar", stack: "s", data: h.map((x) => (fund ? (x.cats ? -x.cats[0][1] : null) : -x.specShort)), itemStyle: { color: alpha(T.down, 0.75) } },
      ],
    };
  }, [data, detailed]);

  if (error) return <Panel><div className="pt-5"><ErrorState error={error} /></div></Panel>;
  if (!data) return <Panel><Skeleton className="mt-5 h-[640px]" /></Panel>;
  const l = data.latest;
  const cats: { name: string; long: number; short: number; net: number; change?: number; index?: number }[] = detailed
    ? data.detail!.map((c) => ({ name: c.name, long: c.long, short: c.shortPos, net: c.net, change: c.change, index: c.index }))
    : [
      { name: "Spéculateurs", long: l.specLong, short: l.specShort, net: l.specNet, change: data.weekChange, index: data.cotIndex },
      { name: "Commerciaux", long: l.commLong, short: l.commShort, net: l.commNet, index: data.commIndex },
      { name: "Petits porteurs", long: l.smallLong, short: l.smallShort, net: l.smallNet },
    ];
  return (
    <section className="flex flex-col">
      <header className="flex flex-wrap items-baseline gap-x-4 px-5 pt-4">
        <h2 className="text-[24px] font-semibold leading-tight">{data.market.name}</h2>
        <Badge tone={signalTone(data.signal)} className="!text-[15px]">{data.signal}</Badge>
      </header>
      <div className="grid grid-cols-3 gap-4 px-5 sm:gap-6 pb-3 pt-4">
        <Meter compact value={data.cotIndex} min={0} max={100} label="Spéculateurs" />
        <Meter compact value={data.cotIndex26} min={0} max={100} label="Sur 26 semaines" />
        {detailed && data.fundIndex != null
          ? <Meter compact value={data.fundIndex} min={0} max={100} label={data.detail![0].name} />
          : <Meter compact value={data.commIndex} min={0} max={100} label="Commerciaux" />}
      </div>
      <div className="mt-2 flex flex-wrap justify-between gap-x-4 px-3">
        {data.detail && <Segmented value={view} onChange={setView} size="xs" options={[{ value: "legacy", label: "Rapport classique" }, { value: "detail", label: "Rapport détaillé" }]} />}
        <Segmented value={range} onChange={setRange} size="xs" options={[{ value: "52", label: "1 an" }, { value: "104", label: "2 ans" }, { value: "156", label: "3 ans" }, { value: "all", label: "5 ans" }]} />
      </div>
      <div className="px-3 pt-3"><EChart option={option} height={360} /></div>
      <table className="data mt-2">
        <thead><tr className="border-t border-line text-left"><th>Contrats</th><th className="hidden text-right sm:table-cell">Achats</th><th className="hidden text-right sm:table-cell">Ventes</th><th className="text-right">Net</th><th className="text-right">Semaine</th><th className="text-right">Index</th></tr></thead>
        <tbody>
          {cats.map((c, i) => (
            <tr key={c.name}>
              <td><span className="mr-2 inline-block h-2 w-2" style={{ background: SERIES[i] }} />{c.name}</td>
              <td className="hidden text-right text-dim sm:table-cell">{fmtCompact(c.long)}</td>
              <td className="hidden text-right text-dim sm:table-cell">{fmtCompact(c.short)}</td>
              <td className={clsx("text-right font-semibold", tone(c.net))}>{fmtSigned(c.net)}</td>
              <td className={clsx("text-right", tone(c.change))}>{c.change == null ? "" : fmtSigned(c.change)}</td>
              <td className="text-right">{c.index == null ? "" : Math.round(c.index)}</td>
            </tr>
          ))}
          <tr><td className="text-dim">Positions ouvertes</td><td className="hidden sm:table-cell" /><td className="hidden sm:table-cell" /><td className="text-right">{fmtCompact(l.oi)}</td><td className={clsx("text-right", tone(data.oiChange))}>{fmtSigned(data.oiChange)}</td><td /></tr>
        </tbody>
      </table>
      <div className="border-t border-line px-5 pb-2 pt-4">
        <p className="font-semibold">Achats et ventes {detailed ? `(${data.detail![0].name.toLowerCase()})` : "des spéculateurs"}, 26 dernières semaines</p>
        <div className="-mx-2 pt-1"><EChart option={lsOption} height={190} /></div>
      </div>
    </section>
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
    <Panel title="Où sont les fonds ?" subtitle="Place de la position nette des fonds dans sa fourchette de 3 ans, et variation de la semaine en contrats"
      right={<Segmented value={g} onChange={setG} size="xs" options={SM_GROUPS.map(({ value, label }) => ({ value, label }))} />}>
      {!data ? <Skeleton className="h-40" /> : (
        <div className="grid gap-x-12 md:grid-cols-2">
          {rows.map((r) => (
            <button key={r.market.id} onClick={() => onSelect(r.market.id)}
              className={clsx("num grid grid-cols-[8.5rem_1fr_2rem_4.5rem] items-center gap-4 py-1.5 text-left hover:text-accent", sel === r.market.id && "text-accent")}>
              <span className="truncate">{r.market.name}</span>
              <CenterBar value={r.fundIndex! - 50} max={50} />
              <span className="text-right font-semibold">{Math.round(r.fundIndex!)}</span>
              <span className={clsx("text-right", tone(r.fundChange))}>{fmtSigned(r.fundChange ?? 0)}</span>
            </button>
          ))}
        </div>
      )}
      <p className="mt-3 max-w-[80ch] text-[13px] text-mute">Au-delà de 80 ou sous 20, le positionnement est tendu et un retournement devient plus probable.</p>
    </Panel>
  );
}

function exportCsv(rows: Row[]) {
  const head = ["Marché", "Classe", "Date", "Net spéculateurs", "Var. hebdo", "% long", "COT Index 3 ans", "COT Index 26 sem.", "Index commerciaux", "Net fonds", "Var. fonds", "Index fonds", "Série (semaines)", "Positions ouvertes", "Signal"];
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
    <ul className="mt-3 space-y-1">
      {items.map((it, i) => (
        <li key={i}>
          <button disabled={!it.id} onClick={() => it.id && onSelect(it.id)} className={clsx("text-left leading-snug enabled:hover:text-accent", i < 2 ? "text-[19px] font-semibold" : "text-[15px] text-dim")}>{it.text}</button>
        </li>
      ))}
    </ul>
  );
}
