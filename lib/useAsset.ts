"use client";
import { useSyncExternalStore } from "react";
import { BY_ID } from "./instruments";

// Actif suivi, commun à tout le terminal : le choisir dans la liste de gauche ou sur une page
// change le graphique, Macro Pulse, le Trump Monitor, le COT et la saisonnalité en même temps.
const KEY = "olin-asset";
const DEFAULT = "XAUUSD";
let current: string | null = null;
const listeners = new Set<() => void>();

function read() {
  if (current) return current;
  try { const v = localStorage.getItem(KEY); if (v && BY_ID[v]) current = v; } catch {}
  return (current ??= DEFAULT);
}

export function selectAsset(id: string) {
  if (!BY_ID[id] || id === read()) return;
  current = id;
  try { localStorage.setItem(KEY, id); } catch {}
  listeners.forEach((f) => f());
}

export function useAsset(): [string, (id: string) => void] {
  const id = useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f); }; }, read, () => DEFAULT);
  return [id, selectAsset];
}
