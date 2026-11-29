"use client";
import { useEffect, useState } from "react";

// Évite les écarts d'hydratation pour tout ce qui dépend de l'heure ou du fuseau du navigateur
export function useMounted() {
  const [m, setM] = useState(false);
  useEffect(() => setM(true), []);
  return m;
}
