import { ROADMAP } from "@/lib/modules";

export const metadata = { title: "Olin Terminal" };

export default function Bientot() {
  return (
    <div className="grid lg:min-h-[calc(100dvh-56px)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
      <section className="flex flex-col justify-end bg-electric px-6 py-10 text-white lg:px-10 lg:py-12">
        <h2 className="font-display text-[64px] leading-[.92] sm:text-[84px]">Ce module arrive</h2>
        <p className="mt-5 max-w-[42ch] text-[17px] leading-relaxed">Les modules du terminal s&apos;ouvrent au fil des points d&apos;avancement, pour une livraison complète le 15 janvier.</p>
      </section>
      <ol className="px-6 py-6 lg:px-10 lg:py-10">
        {ROADMAP.map((s) => (
          <li key={s.date} className="grid gap-x-8 border-t border-line py-5 first:border-0 sm:grid-cols-[7rem_1fr]">
            <p className="num text-[19px] font-semibold">{s.date}</p>
            <div>
              <p className="text-[19px] font-semibold">{s.title}</p>
              <p className="mt-1 leading-relaxed text-dim">{s.modules.join(", ")}.</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
