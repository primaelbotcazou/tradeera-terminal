// Accès minimal à Supabase via son API REST (pas de dépendance). Variables : SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
// Côté serveur uniquement : la clé "service role" ne doit jamais être exposée au navigateur.

export const dbConfigured = () => Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);

export async function db<T>(path: string, init: RequestInit & { prefer?: string } = {}): Promise<T> {
  if (!dbConfigured()) throw new Error("Base de données non configurée (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY)");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  const res = await fetch(`${process.env.SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...(init.prefer ? { Prefer: init.prefer } : {}),
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Supabase ${res.status} : ${text.slice(0, 200)}`);
  return (text ? JSON.parse(text) : null) as T;
}
