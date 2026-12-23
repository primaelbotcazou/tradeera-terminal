import { NextResponse, type NextRequest } from "next/server";
import { ACCESS_COOKIE, editionOf, isModuleOpen } from "@/lib/modules";

// Clé du lien d'accès à la version complète (remplaçable par OLIN_ACCESS_KEY dans Vercel)
const ACCESS_KEY = process.env.OLIN_ACCESS_KEY || "0pPTwwysXt5Z";

const PAGES = ["/", "/chart", "/cot", "/macro", "/trump", "/calendar", "/heatmap", "/seasonality", "/options", "/copier"];

export function middleware(req: NextRequest) {
  const url = req.nextUrl;
  const acces = url.searchParams.get("acces");
  // Lien d'accès : active (ou retire avec ?acces=off) la version complète dans ce navigateur
  if (acces !== null) {
    const clean = url.clone();
    clean.searchParams.delete("acces");
    const res = NextResponse.redirect(clean);
    const opts = { maxAge: 60 * 60 * 24 * 365, path: "/", sameSite: "lax" as const, secure: true };
    if (acces === ACCESS_KEY) res.cookies.set(ACCESS_COOKIE, "full", opts);
    else res.cookies.delete(ACCESS_COOKIE);
    return res;
  }
  const edition = editionOf(req.cookies.get(ACCESS_COOKIE)?.value);
  const base = process.env.NEXT_PUBLIC_BASE_PATH || "";
  const path = url.pathname.replace(base, "") || "/";
  // La version client n'a pas de tableau de bord : elle s'ouvre directement sur le graphique
  if (path === "/" && !isModuleOpen("/", edition)) {
    const to = url.clone();
    to.pathname = `${base}/chart`;
    return NextResponse.redirect(to);
  }
  const page = PAGES.find((p) => (p === "/" ? path === "/" : path === p || path.startsWith(p + "/")));
  if (page && !isModuleOpen(page, edition)) {
    const to = url.clone();
    to.pathname = (process.env.NEXT_PUBLIC_BASE_PATH || "") + "/bientot";
    to.searchParams.set("m", page);
    return NextResponse.rewrite(to);
  }
  return NextResponse.next();
}

export const config = { matcher: ["/((?!api|_next|.*\\..*).*)"] };
