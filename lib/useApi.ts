"use client";
import { useEffect } from "react";
import useSWR, { type SWRConfiguration } from "swr";
import { feedFailed, feedOk, watchFeed } from "./feeds";

const base = process.env.NEXT_PUBLIC_BASE_PATH || "";

export const fetcher = async (url: string) => {
  const r = await fetch(base + url);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data?.error || `Erreur ${r.status}`);
  return data;
};

export function useApi<T>(url: string | null, refreshSec = 0, opts: SWRConfiguration = {}) {
  // Chaque appel est suivi : le voyant « En direct » de l'en-tête dit quelle source répond et depuis quand
  useEffect(() => (url ? watchFeed(url, refreshSec) : undefined), [url, refreshSec]);
  return useSWR<T>(url, fetcher, {
    refreshInterval: refreshSec * 1000,
    revalidateOnFocus: true,
    keepPreviousData: true,
    dedupingInterval: 2000,
    onSuccess: (_, key) => feedOk(key),
    onError: (e: Error, key) => feedFailed(key, e.message),
    ...opts,
  });
}
