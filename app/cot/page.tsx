"use client";
import { useMemo, useRef, useState, useEffect } from "react";
import clsx from "clsx";
import { T, SERIES, alpha } from "@/lib/theme";
import { useApi } from "@/lib/useApi";
import { Panel, Segmented, Badge, Skeleton, ErrorState, Meter, Sparkline, CenterBar, RangeMark } from "@/components/ui";
import { useEdition } from "@/lib/useEdition";
import { useAsset } from "@/lib/useAsset";
import CotMap from "@/components/widgets/CotMap";
import EChart, { AXIS, TOOLTIP } from "@/components/charts/EChart";
import { useMounted } from "@/lib/useMounted";
import { MONTHS, fmtCompact, fmtSigned, fmtNum, tone, countdown } from "@/lib/format";
import { nextCotRelease, since, weekly, YEARS_3 } from "@/lib/cotDates";

interface CotPoint { date: string; oi: number; specLong: number; specShort: number; specNet: number; commLong: number; commShort: number; commNet: number; smallLong: number; smallShort: number; smallNet: number; cats?: [number, number][] }
interface DetailCat { label: string; name: string; long: number; shortPos: number; net: number; change: number; index: number }
interface Summary {
  market: { code: string; id: string; name: string; group: string };
  latest: CotPoint; prevDate: string | null; weekChange: number; cotIndex: number; cotIndex26: number; commIndex: number; longPct: number; signal: string;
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

/** Courbe de prix : la même couleur dans la légende et sur le graphique */
const PRICE_LINE = "#7d85a8";
/** Graduation d'un axe de temps : « janv. 26 », un mois sur `every` pour des écarts réguliers */
const monthTick = (every: number) => (t: number) => { const d = new Date(t); return d.getMonth() % every ? "" : `${MONTHS[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`; };
/** « 23 déc. » */
const dayTick = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;

const GROUPS = ["Tous", "Devises", "Métaux", "Énergie", "Indices", "Taux", "Crypto", "Agricoles"] as const;

/** Place sur trois ans : un constat, sans vert ni rouge. Seuls les extrêmes ressortent. */
const placeTone = (s: string) => (s.startsWith("Extrême") ? "font-semibold text-fg" : s === "Milieu" ? "text-mute" : "text-dim");

/** Date d'un rapport : « mercredi 16 décembre » */
const reportDay = (d: string) => new Date(d).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const isExtreme = (r: Row) => r.cotIndex >= 90 || r.cotIndex <= 10;

export default function CotPage() {
  const { data, error, isLoading } = useApi<Row[]>("/api/cot", 300);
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
  const [sort, setSort] = useState<"default" | "extreme" | "funds" | "change">("default");
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);

  const rows = useMemo(() => {
    let r = (data || []).filter((x) => group === "Tous" || x.market.group === group);
    if (sort === "extreme") r = [...r].sort((a, b) => Math.abs(b.cotIndex - 50) - Math.abs(a.cotIndex - 50));
    if (sort === "funds") r = [...r].sort((a, b) => (b.fundIndex ?? -1) - (a.fundIndex ?? -1));
    if (sort === "change") r = [...r].sort((a, b) => Math.abs(b.weekChange / (b.latest.oi || 1)) - Math.abs(a.weekChange / (a.latest.oi || 1)));
    return r;
  }, [data, group, sort]);

  const mounted = useMounted();
  const full = useEdition() === "full";
  const next = mounted ? nextCotRelease() : null;
  const reportDate = data?.[0]?.latest.date;

  const tight = (data ?? []).filter(isExtreme).length;

  return (
    <div className="desk">
      <section className="px-5 py-5">
        <p className="text-[13px] text-mute">
          Positions du {reportDate ? reportDay(reportDate) : "…"}, publiées par la CFTC.{" "}
          {next && <>Rapport suivant <span className="num text-gold">{countdown(next)}</span>, {new Date(next).toLocaleString("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}.</>}
        </p>
        {!data ? <Skeleton className="mt-3 h-20" /> : <Brief data={data} onSelect={setSel} />}
      </section>

      <div className="desk xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Panel title="Marchés" bodyClass=""
          right={<>
            <Segmented scroll value={sort} onChange={setSort} size="xs" options={[{ value: "default", label: "Par classe" }, { value: "extreme", label: "Extrêmes" }, { value: "funds", label: "Fonds" }, { value: "change", label: "Variation" }]} />
            {full && <button onClick={() => exportCsv(rows)} disabled={!rows.length} title="Télécharger le tableau pour Excel" className="text-[13px] text-dim underline underline-offset-2 hover:text-fg disabled:opacity-40">Exporter</button>}
          </>}>
          <div className="px-5 pb-3"><Segmented scroll value={group} onChange={setGroup} size="xs" options={GROUPS.map((g) => ({ value: g, label: g }))} /></div>
          {error ? <div className="p-5"><ErrorState error={error} /></div> : isLoading && !data ? (
            <div className="space-y-2 p-5">{Array.from({ length: 12 }).map((_, i) => <Skeleton key={i} className="h-8" />)}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="data">
                <thead className="text-left">
                  <tr>
                    <th>Marché</th>
                    <th className="text-right">Net<span className="hidden sm:inline"> spéculateurs</span></th>
                    <th className="hidden text-right sm:table-cell" title={data?.[0]?.prevDate ? `Depuis le rapport du ${reportDay(data[0].prevDate)}` : undefined}>Sur 7 jours</th>
                    <th className="hidden text-right min-[1700px]:table-cell">Acheteurs</th>
                    <th className="text-right sm:w-40 sm:text-left"><span className="hidden sm:inline">COT </span>Index</th>
                    <th className="hidden text-right sm:table-cell" title="COT Index 3 ans des fonds, rapport détaillé">Fonds</th>
                    <th className="!pr-5">Place<span className="hidden sm:inline"> sur 3 ans</span></th>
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
                      <td className="hidden text-right text-dim sm:table-cell">{r.fundIndex == null ? "n.d." : Math.round(r.fundIndex)}</td>
                      <td className={clsx("whitespace-nowrap !pr-5", placeTone(r.signal))}>{r.signal}</td>
                      <td className="hidden text-right min-[1500px]:table-cell"><Sparkline data={r.spark} width={84} height={20} color="var(--color-dim)" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="px-5 py-4 text-[13px] leading-snug text-mute">COT Index : place des spéculateurs entre leur position la plus vendeuse (0) et la plus acheteuse (100) des trois dernières années. Au-delà de 90 ou sous 10, c&apos;est un extrême.{" "}
                {tight > 0 && sort !== "extreme" && <button onClick={() => { setGroup("Tous"); setSort("extreme"); }} className="text-accent underline underline-offset-2">{tight > 1 ? `Voir les ${tight} marchés à l'extrême` : "Voir le marché à l'extrême"}</button>}
              </p>
            </div>
          )}
        </Panel>
        <CotDetail id={sel} />
      </div>

      <CotMap rows={data} sel={sel} onSelect={setSel} />
      {full && <SmartMoney data={data} sel={sel} onSelect={setSel} />}
      {full && <Signals data={data} sel={sel} onSelect={setSel} />}
    </div>
  );
}

/** Une ligne par marché : ce que font les spéculateurs, ce que font les commerciaux, ce que cela annonce */
function read(r: Row) {
  const has = (k: string) => r.alerts?.some((a) => a.kind === k);
  const idx = Math.round(r.cotIndex), weeks = Math.abs(r.streak), who = r.detail?.[0].name ?? "Fonds";
  const facts: string[] = [];
  if (idx >= 90) facts.push(`Au plus haut de 3 ans, index ${idx}`);
  if (idx <= 10) facts.push(`Au plus bas de 3 ans, index ${idx}`);
  if (has("funds")) facts.push(`${who} au plus ${r.fundIndex! >= 95 ? "acheteur" : "vendeur"} de 3 ans`);
  if (has("flip")) facts.push(`${facts.length ? "p" : "P"}assage net ${r.latest.specNet > 0 ? "acheteur" : "vendeur"}`);
  if (has("flow")) facts.push(`${r.weekChange > 0 ? "Achats" : "Ventes"} inhabituels, ${fmtSigned(r.weekChange)}`.replace("Ventes inhabituels", "Ventes inhabituelles"));
  if (has("streak")) facts.push(`${weeks}e semaine ${r.streak > 0 ? "d'achats" : "de ventes"}`);
  if (!facts.length) facts.push(`${idx >= 60 ? "Haut de fourchette" : idx <= 40 ? "Bas de fourchette" : "Milieu de fourchette"}, index ${idx}`);
  const opposed = has("divergence");
  const side = idx >= 90 || (opposed && r.commIndex <= 20) ? "down" : idx <= 10 || (opposed && r.commIndex >= 80) ? "up" : "neutral";
  // Une position tendue dont les commerciaux prennent le contre-pied passe avant tout le reste
  const rank = (isExtreme(r) ? 4 : 0) + (opposed ? 2 : 0) + (has("funds") ? 1 : 0);
  return { r, facts: facts.slice(0, 2).join(", "), comm: opposed ? `Commerciaux à l'opposé, index ${Math.round(r.commIndex)}` : "", side, rank } as const;
}

function Signals({ data, sel, onSelect }: { data: Row[] | undefined; sel: string; onSelect: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const list = useMemo(() => (data || []).filter((r) => r.alerts?.length).map(read).sort((a, b) => b.rank - a.rank), [data]);
  // D'abord les signaux qui ont un sens ; les simples séries viennent à la demande
  const strong = Math.max(6, list.filter((x) => x.rank >= 2).length);
  return (
    <Panel title="Signaux du rapport" subtitle="Positions extrêmes, commerciaux à contre-courant, flux inhabituels et bascules" bodyClass="px-2 pb-3">
      {!data ? <Skeleton className="h-24" /> : !list.length ? <p className="px-3 text-dim">Rien de remarquable : pas de position extrême ni de flux inhabituel.</p> : (
        <ul>
          {(all ? list : list.slice(0, strong)).map(({ r, facts, comm, side }) => (
            <li key={r.market.id} className="border-t border-line first:border-0">
              <button onClick={() => onSelect(r.market.id)} className={clsx("grid w-full grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-6 gap-y-0.5 rounded-lg px-3 py-2.5 text-left md:grid-cols-[11rem_minmax(0,1.3fr)_minmax(0,1fr)_9rem]", sel === r.market.id ? "bg-electric/40" : "hover:bg-panel-2")}>
                <span className="truncate font-semibold">{r.market.name}</span>
                <span className="num text-[14px] text-dim max-md:col-span-2 max-md:row-start-2">{facts}</span>
                <span className="num text-[14px] text-dim max-md:col-span-2 max-md:row-start-3">{comm}</span>
                <span className={clsx("text-right text-[14px] font-semibold", side === "up" ? "text-up" : side === "down" ? "text-down" : "text-mute")}>{side === "up" ? "Risque de hausse" : side === "down" ? "Risque de baisse" : "À surveiller"}</span>
              </button>
            </li>
          ))}
          {list.length > strong && <li className="border-t border-line px-3 pt-3"><button onClick={() => setAll((x) => !x)} className="text-[14px] text-accent hover:underline">{all ? "Réduire" : `Voir ${list.length - strong} signaux plus faibles`}</button></li>}
        </ul>
      )}
    </Panel>
  );
}

function CotDetail({ id }: { id: string }) {
  const { data, error } = useApi<Detail>(`/api/cot?id=${id}`, 300);
  const px = PRICE_MAP[id];
  const { data: price } = useApi<{ candles: { time: number; close: number }[] }>(px ? `/api/candles?id=${px.id}&interval=1wk&range=5y` : null, 3600);
  const [range, setRange] = useState<"52" | "104" | "156" | "all">("104");
  const [view, setView] = useState<"legacy" | "detail">("legacy");
  const detailed = view === "detail" && !!data?.detail;

  const hist = useMemo(() => {
    const h = data?.history || [];
    return range === "all" ? h : since(h, Number(range) * 7);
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
    const at = (f: (h: CotPoint) => number | null) => hist.map((h) => [h.date, f(h)]);
    const line = (name: string, color: string, data: unknown[], extra = {}) => ({ name, type: "line", data, showSymbol: false, connectNulls: true, lineStyle: { width: 1.5, color }, itemStyle: { color }, ...extra });
    const zero = { markLine: { silent: true, symbol: "none", data: [{ yAxis: 0 }], lineStyle: { color: T.line2, type: "solid" }, label: { show: false } } };
    const main = { lineStyle: { width: 2.2, color: SERIES[0] }, ...zero };
    const time = { type: "time", ...AXIS, splitLine: { show: false }, axisLabel: { ...AXIS.axisLabel, hideOverlap: true, formatter: monthTick(range === "52" ? 3 : 6) },
      axisPointer: { label: { formatter: (x: { value: number }) => new Date(x.value).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }) } } };
    return {
      tooltip: { ...TOOLTIP, valueFormatter: (v: number) => (v == null ? "n.d." : Math.abs(v) > 1000 ? fmtCompact(v) : fmtNum(v, 2)) },
      title: { text: "Positions ouvertes", left: 0, top: "69%", padding: 0, textStyle: { color: T.mute, fontSize: 12, fontWeight: 500, fontFamily: T.font } },
      grid: [{ left: 58, right: 54, top: 10, height: "56%" }, { left: 58, right: 54, top: "76%", height: "15%" }],
      xAxis: [{ ...time, axisLabel: { show: false } }, { ...time, gridIndex: 1 }],
      yAxis: [
        { type: "value", ...AXIS, splitNumber: 4, axisLabel: { ...AXIS.axisLabel, formatter: (v: number) => fmtCompact(v) } },
        { type: "value", ...AXIS, splitNumber: 4, splitLine: { show: false }, axisLabel: { ...AXIS.axisLabel, formatter: (v: number) => v.toLocaleString("fr-FR") }, scale: true, inverse: px?.inverse },
        { type: "value", gridIndex: 1, ...AXIS, scale: true, splitNumber: 2, axisLabel: { ...AXIS.axisLabel, showMinLabel: false, formatter: (v: number) => fmtCompact(v) } },
      ],
      axisPointer: { link: [{ xAxisIndex: "all" }] },
      dataZoom: [{ type: "inside", xAxisIndex: [0, 1], zoomOnMouseWheel: "ctrl" }],
      series: [
        ...(detailed
          ? data!.detail!.map((c, i) => line(c.name, SERIES[i], at((h) => (h.cats ? h.cats[i][0] - h.cats[i][1] : null)), i ? {} : main))
          : [line("Spéculateurs", SERIES[0], at((h) => h.specNet), main), line("Commerciaux", SERIES[1], at((h) => h.commNet)), line("Petits porteurs", SERIES[2], at((h) => h.smallNet))]),
        ...(px ? [line("Prix", PRICE_LINE, priceSeries.map((v, i) => [dates[i], v]), { yAxisIndex: 1, lineStyle: { width: 1.2, color: PRICE_LINE, type: "dashed" } })] : []),
        line("Positions ouvertes", T.mute, at((h) => h.oi), { xAxisIndex: 1, yAxisIndex: 2, areaStyle: { color: alpha(T.mute, 0.25) } }),
      ],
    };
  }, [hist, price, px, detailed, data, range]);

  const lsOption = useMemo(() => {
    const h = weekly(data?.history || []).slice(-26);
    const fund = detailed;
    return {
      tooltip: { ...TOOLTIP, valueFormatter: (v: number) => fmtCompact(Math.abs(v)) },
      grid: { left: 50, right: 4, top: 10, bottom: 24 },
      xAxis: { type: "category", data: h.map((x) => dayTick(x.date)), ...AXIS, axisLabel: { ...AXIS.axisLabel, hideOverlap: true } },
      yAxis: { type: "value", ...AXIS, splitNumber: 3, axisLabel: { ...AXIS.axisLabel, formatter: (v: number) => fmtCompact(Math.abs(v)) } },
      series: [
        { name: "Achats", type: "bar", stack: "s", data: h.map((x) => (fund ? x.cats?.[0][0] ?? null : x.specLong)), itemStyle: { color: alpha(T.up, 0.75) } },
        { name: "Ventes", type: "bar", stack: "s", data: h.map((x) => (fund ? (x.cats ? -x.cats[0][1] : null) : -x.specShort)), itemStyle: { color: alpha(T.down, 0.75) } },
      ],
    };
  }, [data, detailed]);

  if (error) return <Panel><div className="pt-5"><ErrorState error={error} /></div></Panel>;
  if (!data) return <Panel><Skeleton className="mt-5 h-[640px]" /></Panel>;
  const l = data.latest;
  const prev = weekly(data.history).at(-2);
  const place = (f: (h: CotPoint) => number) => { const v = since(data.history, YEARS_3).map(f), lo = Math.min(...v), hi = Math.max(...v); return hi === lo ? 50 : ((f(l) - lo) / (hi - lo)) * 100; };
  const cats: { name: string; long: number; short: number; net: number; change?: number; index: number }[] = detailed
    ? data.detail!.map((c) => ({ name: c.name, long: c.long, short: c.shortPos, net: c.net, change: c.change, index: c.index }))
    : [
      { name: "Spéculateurs", long: l.specLong, short: l.specShort, net: l.specNet, change: data.weekChange, index: data.cotIndex },
      { name: "Commerciaux", long: l.commLong, short: l.commShort, net: l.commNet, change: prev && l.commNet - prev.commNet, index: data.commIndex },
      { name: "Petits porteurs", long: l.smallLong, short: l.smallShort, net: l.smallNet, change: prev && l.smallNet - prev.smallNet, index: place((h) => h.smallNet) },
    ];
  return (
    <section className="flex flex-col">
      <header className="flex flex-wrap items-baseline gap-x-4 px-5 pt-4">
        <h2 className="text-[24px] font-semibold leading-tight">{data.market.name}</h2>
        <p className="text-[15px] text-dim"><span className={placeTone(data.signal)}>{data.signal}</span> de sa fourchette de 3 ans</p>
      </header>
      <div className="grid grid-cols-3 gap-4 px-5 sm:gap-6 pb-3 pt-4">
        <Meter compact value={data.cotIndex} min={0} max={100} label="Spéculateurs" />
        <Meter compact value={data.cotIndex26} min={0} max={100} label="Sur 26 semaines" />
        {detailed && data.fundIndex != null
          ? <Meter compact value={data.fundIndex} min={0} max={100} label={data.detail![0].name} />
          : <Meter compact value={data.commIndex} min={0} max={100} label="Commerciaux" />}
      </div>
      <div className="mt-2 flex flex-wrap justify-between gap-x-4 gap-y-2 px-5">
        {data.detail && <Segmented value={view} onChange={setView} size="xs" options={[{ value: "legacy", label: "Rapport classique" }, { value: "detail", label: "Rapport détaillé" }]} />}
        <Segmented value={range} onChange={setRange} size="xs" options={[{ value: "52", label: "1 an" }, { value: "104", label: "2 ans" }, { value: "156", label: "3 ans" }, { value: "all", label: "5 ans" }]} />
      </div>
      <div className="px-5 pt-3">
        <p className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-dim">
          {cats.map((c, i) => <span key={c.name} className="flex items-center gap-2"><i className="h-[3px] w-3.5 rounded-full" style={{ background: SERIES[i] }} />{c.name}</span>)}
          {px && <span className="flex items-center gap-2"><i className="w-3.5 border-t-2 border-dashed" style={{ borderColor: PRICE_LINE }} />{px.inverse ? "Prix, échelle inversée" : "Prix, échelle de droite"}</span>}
        </p>
        <EChart option={option} height={360} className="mt-2" />
      </div>
      <table className="data mt-2">
        <thead><tr className="border-t border-line text-left"><th>Contrats</th><th className="hidden text-right sm:table-cell">Achats</th><th className="hidden text-right sm:table-cell">Ventes</th><th className="text-right">Net</th><th className="text-right">7 jours</th><th className="text-right">Index</th></tr></thead>
        <tbody>
          {cats.map((c, i) => (
            <tr key={c.name}>
              <td><span className="mr-2 inline-block h-2 w-2" style={{ background: SERIES[i] }} />{c.name}</td>
              <td className="hidden text-right text-dim sm:table-cell">{fmtCompact(c.long)}</td>
              <td className="hidden text-right text-dim sm:table-cell">{fmtCompact(c.short)}</td>
              <td className={clsx("text-right font-semibold", tone(c.net))}>{fmtSigned(c.net)}</td>
              <td className={clsx("text-right", tone(c.change))}>{c.change == null ? "n.d." : fmtSigned(c.change)}</td>
              <td className="text-right">{Math.round(c.index)}</td>
            </tr>
          ))}
          <tr><td className="text-dim">Positions ouvertes</td><td className="hidden sm:table-cell" /><td className="hidden sm:table-cell" /><td className="text-right">{fmtCompact(l.oi)}</td><td className="text-right text-dim">{fmtSigned(data.oiChange)}</td><td /></tr>
        </tbody>
      </table>
      <div className="flex min-h-64 flex-1 flex-col border-t border-line px-5 pb-3 pt-4">
        <p className="font-semibold">Achats et ventes {detailed ? `(${data.detail![0].name.toLowerCase()})` : "des spéculateurs"}, sur six mois</p>
        <EChart option={lsOption} height="auto" className="mt-1 min-h-[190px] flex-1" />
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
    <Panel title="Où sont les fonds ?" subtitle="Place de la position nette des fonds dans sa fourchette de 3 ans, et variation sur 7 jours en contrats"
      right={<Segmented scroll value={g} onChange={setG} size="xs" options={SM_GROUPS.map(({ value, label }) => ({ value, label }))} />}>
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

/** Le rapport en quatre faits : plus gros achat et plus grosse vente des spéculateurs, plus longue série, dollar */
function Brief({ data, onSelect }: { data: Row[]; onSelect: (id: string) => void }) {
  const items = useMemo(() => {
    const out: { id?: string; label: string; more?: string; name: string; note: string; tone: "up" | "down" | "neutral" }[] = [];
    // Variation rapportée aux positions ouvertes, pour comparer des marchés de tailles différentes
    const move = (r: Row) => r.weekChange;
    const flow = (r: Row) => move(r) / Math.max(1, r.latest.oi);
    const byFlow = [...data].sort((a, b) => flow(b) - flow(a));
    const buy = byFlow[0], sell = byFlow.at(-1);
    if (buy && flow(buy) > 0) out.push({ id: buy.market.id, tone: "up", label: "Plus gros achat", more: ", selon sa taille", name: buy.market.name, note: `${fmtSigned(move(buy))} en 7 jours` });
    if (sell && flow(sell) < 0) out.push({ id: sell.market.id, tone: "down", label: "Plus grosse vente", more: ", selon sa taille", name: sell.market.name, note: `${fmtSigned(move(sell))} en 7 jours` });
    const streak = [...data].sort((a, b) => Math.abs(b.streak) - Math.abs(a.streak))[0];
    if (streak && Math.abs(streak.streak) >= 3) out.push({ id: streak.market.id, tone: streak.streak > 0 ? "up" : "down", label: "Plus longue série", name: streak.market.name, note: `${Math.abs(streak.streak)} semaines ${streak.streak > 0 ? "d'achats" : "de ventes"}` });
    const fx = data.filter((r) => r.market.group === "Devises" && !["DXY", "MXN"].includes(r.market.id));
    if (fx.length) {
      const longs = fx.filter((r) => (r.fundIndex ?? r.cotIndex) > 50).length;
      const up = longs < fx.length / 2, down = longs > fx.length / 2, n = up ? fx.length - longs : longs;
      out.push({ id: data.some((r) => r.market.id === "DXY") ? "DXY" : undefined, tone: up ? "up" : down ? "down" : "neutral", label: "Dollar vu par les fonds", name: up ? "Biais haussier" : down ? "Biais baissier" : "Neutre", note: `${up ? "Vendeurs" : "Acheteurs"} de ${n} devise${n > 1 ? "s" : ""} sur ${fx.length}` });
    }
    return out;
  }, [data]);
  return (
    <ul className="-mx-3 mt-3 grid grid-cols-2 gap-y-3 lg:grid-cols-4">
      {items.map((it) => (
        <li key={it.label}>
          <button disabled={!it.id} onClick={() => it.id && onSelect(it.id)} className="flex h-full w-full flex-col items-start rounded-lg px-3 py-1.5 text-left transition-colors enabled:hover:bg-panel-2">
            <span className="block text-[13px] text-mute">{it.label}<span className="max-lg:hidden">{it.more}</span></span>
            <span className="mt-1 block text-[20px] font-semibold leading-tight sm:text-[22px]">{it.name.replace(" E-mini", "")}</span>
            <span className={clsx("num mt-1 block text-[14px] leading-snug", it.tone === "up" ? "text-up" : it.tone === "down" ? "text-down" : "text-dim")}>{it.note}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
