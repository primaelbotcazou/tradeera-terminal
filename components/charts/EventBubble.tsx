import clsx from "clsx";
import type { ChartEvent } from "@/lib/chartEvents";

type Kind = ChartEvent["kind"];

/** Dessin de la bulle : guillemets pour ses posts, lignes de texte pour la presse, code du pays pour une publication */
export function EventGlyph({ kind, tag }: { kind: Kind; tag?: string }) {
  if (kind === "trump") return <svg viewBox="0 0 12 12" width="11" height="11" fill="currentColor" aria-hidden><path d="M1 7.4C1 4.6 2.4 2.7 4.9 2v1.5C3.8 4 3.2 4.8 3.2 5.600h1.900V10H1zM6.9 7.400C6.9 4.6 8.3 2.7 10.8 2v1.500c-1.1.5-1.7 1.3-1.7 2.100H11V10H6.900z" /></svg>;
  if (kind === "news") return <svg viewBox="0 0 12 12" width="11" height="11" stroke="currentColor" strokeWidth="1.5" fill="none" aria-hidden><path d="M1.5 3h9M1.5 6h9M1.5 9h5.5" /></svg>;
  return <>{tag ?? <svg viewBox="0 0 12 12" width="11" height="11" fill="currentColor" aria-hidden><path d="M1.5 6.500h2.200V10.500H1.500zM4.9 4h2.200v6.500H4.900zM8.3 1.500h2.200v9H8.300z" /></svg>}</>;
}

export const bubbleTone = (kind: Kind, impact: number) =>
  kind === "trump" ? "bubble-gold" : kind === "news" ? "bubble-news" : impact === 3 ? "bubble-eco" : "bubble-eco-2";

/** Petite bulle, seule, pour les légendes et les listes */
export function BubbleKey({ kind, impact = 3, tag, off }: { kind: Kind; impact?: number; tag?: string; off?: boolean }) {
  return (
    <span className={clsx("relative inline-grid h-[17px] min-w-[17px] shrink-0 place-items-center rounded-full px-1 text-[10px] font-bold leading-none", off ? "bg-panel-3 text-mute" : bubbleTone(kind, impact))}>
      <EventGlyph kind={kind} tag={tag} />
    </span>
  );
}
