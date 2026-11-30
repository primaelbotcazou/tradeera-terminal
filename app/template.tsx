// Rejoué à chaque changement de page : transition d'entrée douce.
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="page-enter">{children}</div>;
}
