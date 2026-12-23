"use client";
import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { useApi } from "@/lib/useApi";
import { Segmented, Check, ScrollX, Skeleton, ErrorState, Fact } from "@/components/ui";
import { useMounted } from "@/lib/useMounted";
import { useAsset } from "@/lib/useAsset";
import { ASSET_CCY } from "@/lib/chartEvents";
import { BY_ID, withArticle } from "@/lib/instruments";
import { byRelease, dayReaction, kindOf, nextRelease, ordinaryDay, type Release } from "@/lib/releases";
import type { Candle } from "@/components/charts/PriceChart";
import { countdown, fmtNum, fmtPct, tone } from "@/lib/format";

interface CalEvent { id: string; title: string; currency: string; date: string; impact: "High" | "Medium" | "Low" | "Holiday"; forecast: string; previous: string; actual?: string; official?: boolean }

const CCYS = ["USD", "EUR", "GBP", "JPY", "CHF", "CAD", "AUD", "NZD", "CNY"];
const IMPACT = { High: { label: "Fort", level: 3 }, Medium: { label: "Moyen", level: 2 }, Low: { label: "Faible", level: 1 }, Holiday: { label: "Férié", level: 0 } } as const;

/** Trois traits, remplis selon l'impact */
function Impact({ i }: { i: CalEvent["impact"] }) {
  const n = IMPACT[i].level;
  if (!n) return <span className="text-[13px] text-mute">Férié</span>;
  return <span title={`Impact ${IMPACT[i].label.toLowerCase()}`} className="inline-flex items-end gap-0.5">{[6, 9, 12].map((h, k) => <span key={h} className={clsx("w-1 rounded-[1px]", k < n ? "bg-fg" : "bg-[#272d58]")} style={{ height: h }} />)}</span>;
}

export default function CalendarPage() {
  const { data, error, isLoading } = useApi<CalEvent[]>("/api/calendar", 300);
  const [asset] = useAsset();
  const [ccys, setCcys] = useState<Set<string>>(new Set(CCYS));
  const [impact, setImpact] = useState<"all" | "medium" | "high">("medium");
  const mounted = useMounted();
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);

  const events = useMemo(() => (data || []).filter((e) =>
    ccys.has(e.currency) && (impact === "all" || (impact === "medium" ? e.impact === "High" || e.impact === "Medium" : e.impact === "High"))).sort(byRelease(ASSET_CCY[asset] ?? [])), [data, ccys, impact, asset]);

  const days = useMemo(() => {
    const m = new Map<string, CalEvent[]>();
    for (const e of events) {
      const k = new Date(e.date).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
      (m.get(k) || m.set(k, []).get(k)!).push(e);
    }
    return [...m];
  }, [events]);

  const next = nextRelease(events, ASSET_CCY[asset] ?? [])?.next ?? events.find((e) => new Date(e.date).getTime() > Date.now());
  // La source ne donne pas toujours le résultat : la colonne n'apparaît que s'il y en a au moins un
  const results = events.some((e) => e.actual);
  // Dernier jour couvert par le flux ; au-delà, dates officielles seulement
  const later = data?.some((e) => e.official) ? data.filter((e) => !e.official).at(-1)?.date : undefined;
  const toggle = (c: string) => setCcys((s) => { const n = new Set(s); if (n.has(c)) n.delete(c); else n.add(c); return n; });

  return (
    <div className="desk xl:min-h-[calc(100dvh-5.25rem)] xl:grid-cols-[minmax(0,1fr)_320px]">
      <section className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b border-line px-5 py-2">
          <ScrollX><div className="flex w-max gap-4">
            {CCYS.map((c) => <Check key={c} on={ccys.has(c)} onClick={() => toggle(c)}>{c}</Check>)}
          </div></ScrollX>
          <div className="sm:ml-auto"><Segmented value={impact} onChange={setImpact} size="xs" options={[{ value: "all", label: "Tout" }, { value: "medium", label: "Moyen et fort" }, { value: "high", label: "Fort" }]} /></div>
        </div>
        {error ? <div className="p-5"><ErrorState error={error} /></div> : isLoading && !data ? <div className="space-y-2 p-5">{Array.from({ length: 12 }).map((_, i) => <Skeleton key={i} className="h-9" />)}</div> : (
          <div className="max-xl:overflow-x-auto">
            <table className="data">
              <thead className="top-[57px] z-[2] bg-panel xl:sticky"><tr>
                <th className="text-left">Heure</th><th /><th /><th className="text-left">Annonce</th>
                {results && <th className="hidden text-right sm:table-cell">Publié</th>}<th className="text-right">Prévu</th><th className="text-right">Précédent</th><th className="hidden sm:table-cell" />
              </tr></thead>
              {days.map(([day, evs], di) => (
                <tbody key={day}>
                  <tr className="border-b border-line-2">
                    <th colSpan={results ? 8 : 7} className={clsx("!text-[16px] !font-semibold !text-fg text-left first-letter:uppercase", di && "!pt-4")}>{day}</th>
                  </tr>
                  {evs.map((e, k) => {
                    const past = new Date(e.date).getTime() < Date.now();
                    return (
                      <tr key={e.id} className={clsx("[&>td]:h-11", past && "text-mute", e.id === next?.id && "bg-electric/40")}>
                        <td className="w-14 sm:w-20">{new Date(e.date).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</td>
                        <td className="w-10 sm:w-14">{e.currency}</td>
                        <td className="w-8 sm:w-14"><Impact i={e.impact} /></td>
                        <td className={clsx(!past && e.impact === "High" && "font-semibold")}>{e.title}</td>
                        {results && <td className="hidden w-24 text-right font-semibold sm:table-cell">{e.actual || (past && e.impact !== "Holiday" ? <span className="font-normal">n.d.</span> : "")}</td>}
                        <td className="w-14 text-right sm:w-24">{e.forecast}</td>
                        <td className="w-14 text-right text-mute sm:w-24">{e.previous}</td>
                        <td className="hidden w-36 whitespace-nowrap text-right text-[13px] text-gold sm:table-cell">{past || e.date === evs[k - 1]?.date ? "" : countdown(e.date)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              ))}
            </table>
            {!days.length && <p className="p-5 text-dim">Aucun événement pour ces filtres.</p>}
          </div>
        )}
      </section>
      <aside className="px-5 py-5">
        <div className="xl:sticky xl:top-20">
          {next ? (
            <>
              <p className="text-[13px] text-mute">Prochaine publication</p>
              <p className="num mt-1 text-[32px] font-semibold leading-none text-gold">{countdown(next.date).replace("dans ", "")}</p>
              <p className="mt-3 text-[16px] font-semibold leading-snug">{next.title}</p>
              <p className="text-[13px] text-mute">{next.currency}, {new Date(next.date).toLocaleString("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}</p>
              <div className="mt-3 flex gap-8"><Fact label="Prévu">{next.forecast || "n.d."}</Fact><Fact label="Précédent" className="text-dim">{next.previous || "n.d."}</Fact></div>
            </>
          ) : null}
          <PastReaction events={data} asset={asset} />
          <p className="mt-6 text-[13px] text-mute">{mounted ? `Heures de ${Intl.DateTimeFormat().resolvedOptions().timeZone.split("/").pop()?.replace("_", " ")}. ` : ""}{later && `Après le ${new Date(later).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}, seulement les grands rendez-vous dont la date est officielle : leurs prévisions arrivent la semaine de la publication.`}</p>
        </div>
      </aside>
    </div>
  );
}

/** Ce que l'actif suivi a fait lors des dernières sorties de la prochaine statistique américaine */
function PastReaction({ events, asset }: { events?: CalEvent[]; asset: string }) {
  const { data: macro } = useApi<{ releases: Release[] }>("/api/macro", 300);
  const { data: px } = useApi<{ candles: Candle[] }>(`/api/candles?id=${asset}&interval=1d&range=2y`, 60);
  const up = (events ?? []).filter((e) => kindOf(e) && new Date(e.date).getTime() > Date.now())[0];
  const kind = up && kindOf(up), candles = px?.candles ?? [];
  // Sans publication suivie dans les deux semaines, on garde la dernière sortie connue
  const target = kind ?? macro?.releases.at(-1)?.kind;
  const past = (macro?.releases ?? []).filter((r) => r.kind === target).map((r) => ({ r, d: dayReaction(candles, r.date)?.day })).filter((x) => x.d != null).slice(-8).reverse() as { r: Release; d: number }[];
  if (past.length < 3) return null;
  const avg = past.reduce((a, x) => a + Math.abs(x.d), 0) / past.length, normal = ordinaryDay(candles);
  const top = Math.max(...past.map((x) => Math.abs(x.d)));
  return (
    <div className="mt-8">
      <p className="font-semibold">{BY_ID[asset]?.name}, réaction passée</p>
      <p className="text-[13px] text-mute">Les jours de publication : {past[0].r.label.replace(/^./, (c) => c.toLowerCase())}</p>
      <p className="num mt-1 text-[13px] leading-snug text-dim">{withArticle(asset).replace(/^./, (c) => c.toUpperCase())} bouge de {fmtNum(avg, 2)}&nbsp;% en moyenne{normal ? `, contre ${fmtNum(normal, 2)}\u00a0% un jour ordinaire` : ""}, sur {past.length} publications.</p>
      <p className="mt-3 grid grid-cols-[4.2rem_3rem_1fr] gap-2 text-[12px] text-mute"><span>Date</span><span className="col-span-1 whitespace-nowrap">Publié{["CPI", "PCE"].includes(past[0].r.kind) ? ", sur un an" : ""}</span><span className="text-right">{BY_ID[asset]?.name}, ce jour-là</span></p>
      <ul className="num mt-1 space-y-1">
        {past.map(({ r, d }) => (
          <li key={r.date} className="grid grid-cols-[4.2rem_3rem_1fr_3.9rem] items-center gap-2 text-[13px]">
            <span className="text-mute">{new Date(r.date).toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" })}</span>
            <span className="text-dim">{r.display}</span>
            <span className="relative h-4"><span className="absolute inset-y-0 left-1/2 w-px bg-line-2" /><span className={clsx("absolute inset-y-1 rounded-[2px]", d >= 0 ? "left-1/2 bg-up" : "right-1/2 bg-down")} style={{ width: `${(Math.abs(d) / top) * 50}%` }} /></span>
            <span className={clsx("text-right font-semibold", tone(d))}>{fmtPct(d)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
