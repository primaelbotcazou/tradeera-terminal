// Petit client HTTP côté serveur : timeout, User-Agent, cache mémoire + cache Next.
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

type Entry = { at: number; value: unknown };
const mem = new Map<string, Entry>();

export async function cached<T>(key: string, ttlSec: number, fn: () => Promise<T>): Promise<T> {
  const hit = mem.get(key);
  if (hit && Date.now() - hit.at < ttlSec * 1000) return hit.value as T;
  try {
    const value = await fn();
    mem.set(key, { at: Date.now(), value });
    if (mem.size > 500) mem.delete(mem.keys().next().value as string);
    return value;
  } catch (e) {
    // En cas de panne d'une source, on sert la dernière valeur connue plutôt que rien.
    if (hit) return hit.value as T;
    throw e;
  }
}

export async function fetchText(url: string, revalidate = 60, timeoutMs = 12000, headers: Record<string, string> = {}): Promise<string> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "*/*", ...headers },
      signal: ctrl.signal,
      // Données de marché à durée de vie courte : pas de cache de données Next (il sert une version
      // périmée, parfois de plusieurs dizaines de minutes, au premier appel après une pause) ;
      // le cache mémoire `cached()` et le cache CDN des routes suffisent
      ...(revalidate <= 900 ? { cache: "no-store" as const } : { next: { revalidate } }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} sur ${new URL(url).host}`);
    return await res.text();
  } catch (e) {
    const err = e as Error & { cause?: { code?: string; message?: string } };
    if (err.message?.startsWith("HTTP")) throw err;
    const why = err.name === "AbortError" ? "délai dépassé" : err.cause?.code || err.cause?.message || err.message;
    throw new Error(`${new URL(url).host} injoignable (${why})`);
  } finally {
    clearTimeout(t);
  }
}

export async function fetchJson<T>(url: string, revalidate = 60, timeoutMs = 12000): Promise<T> {
  return JSON.parse(await fetchText(url, revalidate, timeoutMs)) as T;
}

/** Une donnée périmée n'est resservie qu'un court moment pendant sa mise à jour, ou si la source tombe. */
export function json(data: unknown, sMaxAge = 30, swr = Math.min(sMaxAge * 2, 300)) {
  return Response.json(data, {
    headers: { "Cache-Control": `public, s-maxage=${sMaxAge}, stale-while-revalidate=${swr}, stale-if-error=3600` },
  });
}

export function jsonError(e: unknown, status = 502) {
  const message = e instanceof Error ? e.message : String(e);
  return Response.json({ error: message }, { status });
}
