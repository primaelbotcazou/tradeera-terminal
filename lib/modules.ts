// Deux versions du terminal sur le même déploiement :
//  - version COMPLÈTE (perso) : ouverte avec le lien d'accès /?acces=<clé>, mémorisé un an dans le navigateur ;
//  - version PRÉSENTATION (client) : seuls les modules listés dans PRESENTATION_MODULES sont visibles,
//    les autres affichent « en préparation ». On ajoute un module ici à chaque point hebdo.
// La clé peut être remplacée par la variable d'environnement OLIN_ACCESS_KEY (Vercel).

export const ACCESS_COOKIE = "olin_access";

/** Modules visibles dans la version présentation (ex. ["/trump"] après le point du 12 déc.). */
export const PRESENTATION_MODULES: string[] = ["/chart", "/cot", "/macro", "/trump"];

/** Calendrier affiché aux visiteurs de la version présentation. */
export const ROADMAP: { date: string; title: string; modules: string[] }[] = [
  { date: "12 déc.", title: "Fondations & Trump Monitor", modules: ["Flux temps réel et cache des données", "Trump Monitor : publications, actualités et impact par actif"] },
  { date: "19 déc.", title: "Positionnement & macro", modules: ["COT Positioning (CFTC)", "Macro Pulse : publications US sur les bougies"] },
  { date: "2 janv.", title: "Outils de marché", modules: ["Calendrier économique", "Heatmap macro", "Saisonnalité", "Options Flow", "Graphique avancé et indicateurs"] },
  { date: "9 janv.", title: "Intégration Olinvest", modules: ["Intégration au site Olinvest", "Trade Copier et licences"] },
  { date: "15 janv.", title: "Livraison", modules: ["Recette complète et mise en production"] },
];

// Deux éditions sur le même code :
//  - "full"   : version complète (lien d'accès perso) ;
//  - "client" : version présentation, modules ouverts au fil des points (PRESENTATION_MODULES).
// L'ancien prototype « Atlas Markets » (« proto ») est retiré le 18/12 : plus aucun lien ne l'ouvre,
// un ancien cookie « proto » retombe sur la version client. Le type reste pour le code du graphique simple.
export type Edition = "full" | "client" | "proto";

/** Modules du prototype : graphique de base et Trump Monitor. */
export const PROTO_MODULES = ["/chart", "/trump"];

export const BRANDS: Record<Edition, { name: string; sub: string; title: string; letter: string }> = {
  full: { name: "Olin", sub: "Terminal", title: "Olin Terminal", letter: "O" },
  client: { name: "Olin", sub: "Terminal", title: "Olin Terminal", letter: "O" },
  proto: { name: "Atlas", sub: "Markets", title: "Atlas Markets", letter: "A" },
};

/** Édition à partir de la valeur du cookie d'accès. */
export const editionOf = (cookie: string | undefined): Edition => (cookie === "full" ? "full" : "client");

const matches = (list: string[], href: string) => list.some((m) => (m === "/" ? href === "/" : href === m || href.startsWith(m + "/")));

export const isModuleOpen = (href: string, edition: Edition) =>
  edition === "full" || matches(edition === "proto" ? PROTO_MODULES : PRESENTATION_MODULES, href);
