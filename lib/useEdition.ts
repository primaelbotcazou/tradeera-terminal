"use client";
import { useEffect, useState } from "react";
import { ACCESS_COOKIE, editionOf, type Edition } from "./modules";

/** Édition affichée (complète, client ou prototype), lue dans le cookie d'accès côté navigateur. */
export function useEdition(): Edition | null {
  const [ed, setEd] = useState<Edition | null>(null);
  useEffect(() => {
    const v = document.cookie.split("; ").find((c) => c.startsWith(`${ACCESS_COOKIE}=`))?.split("=")[1];
    setEd(editionOf(v));
  }, []);
  return ed;
}
