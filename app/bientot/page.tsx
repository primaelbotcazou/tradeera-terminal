import { ROADMAP } from "@/lib/modules";

export const metadata = { title: "Olin Terminal" };

export default function Bientot() {
  return (
    <div className="mx-auto max-w-4xl space-y-6 py-4">
      <section className="panel halo halo-electric px-6 py-8 text-center sm:px-10">
        <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-accent">Olinvest</p>
        <h1 className="font-display mt-2 text-4xl text-white sm:text-5xl">Olin Terminal</h1>
        <p className="mx-auto mt-3 max-w-xl text-[14px] leading-relaxed text-dim">
          Le terminal macro et positionnement d&apos;Olinvest est en cours de construction. Les modules s&apos;ouvrent au fil des points d&apos;avancement, pour une livraison complète le 15 janvier.
        </p>
      </section>
      <ol className="relative space-y-4 border-l border-line-2 pl-6">
        {ROADMAP.map((s, i) => (
          <li key={s.date} className="relative">
            <span className="absolute -left-[31px] top-4 grid h-4 w-4 place-items-center rounded-full border border-electric-2 bg-bg">
              <span className="h-1.5 w-1.5 rounded-full bg-electric-2" />
            </span>
            <div className="panel px-5 py-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-display text-[19px] text-fg">{s.title}</h2>
                <span className="num text-[12px] text-gold">{i === ROADMAP.length - 1 ? "Livraison" : "Point"} · {s.date}</span>
              </div>
              <ul className="mt-2 grid gap-1 text-[13px] text-dim sm:grid-cols-2">
                {s.modules.map((m) => <li key={m} className="flex gap-2"><span className="text-accent">›</span>{m}</li>)}
              </ul>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
