"use client";
import useSWR, { type SWRConfiguration } from "swr";

const base = process.env.NEXT_PUBLIC_BASE_PATH || "";

export const fetcher = async (url: string) => {
  const r = await fetch(base + url);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data?.error || `Erreur ${r.status}`);
  return data;
};

export function useApi<T>(url: string | null, refreshSec = 0, opts: SWRConfiguration = {}) {
  return useSWR<T>(url, fetcher, {
    refreshInterval: refreshSec * 1000,
    revalidateOnFocus: true,
    keepPreviousData: true,
    dedupingInterval: 2000,
    ...opts,
  });
}
