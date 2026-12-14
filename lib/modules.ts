// Deux versions du terminal sur le même déploiement :
//  - version COMPLÈTE (perso) : ouverte avec le lien d'accès /?acces=<clé>, mémorisé un an dans le navigateur ;
//  - version PRÉSENTATION (client) : seuls les modules listés dans PRESENTATION_MODULES sont visibles,
//    les autres affichent « en préparation ». On ajoute un module ici à chaque point hebdo.
// La clé peut être remplacée par la variable d'environnement OLIN_ACCESS_KEY (Vercel).

export const ACCESS_COOKIE = "olin_access";

/** Modules visibles dans la version présentation (ex. ["/trump"] après le point du 12 déc.). */
export const PRESENTATION_MODULES: string[] = ["/trump"];

/** Calendrier affiché aux visiteurs de la version présentation. */
export const ROADMAP: { date: string; title: string; modules: string[] }[] = [
  { date: "12 déc.", title: "Fondations & Trump Monitor", modules: ["Flux temps réel et cache des données", "Trump Monitor : publications, actualités et impact par actif"] },
  { date: "19 déc.", title: "Positionnement & macro", modules: ["COT Positioning (CFTC)", "Macro Pulse : publications US sur les bougies"] },
  { date: "2 janv.", title: "Outils de marché", modules: ["Calendrier économique", "Heatmap macro", "Saisonnalité", "Options Flow", "Graphique avancé et indicateurs"] },
  { date: "9 janv.", title: "Intégration Olinvest", modules: ["Intégration au site Olinvest", "Trade Copier et licences"] },
  { date: "15 janv.", title: "Livraison", modules: ["Recette complète et mise en production"] },
];

export const isModuleOpen = (href: string, full: boolean) =>
  full || PRESENTATION_MODULES.some((m) => (m === "/" ? href === "/" : href === m || href.startsWith(m + "/")));
