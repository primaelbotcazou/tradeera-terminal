# Olin Terminal

Terminal macro et positionnement pour Olinvest : thème sombre, données en direct, graphiques TradingView Lightweight Charts.

## Modules

| Page | Module | Données |
|---|---|---|
| `/` | Vue d'ensemble : cotations, graphique live, annonces, Trump, COT, force des devises | toutes |
| `/cot` | **COT Positioning** : net spéculatifs / commerciaux / petits porteurs, COT Index 3 ans et 26 semaines, historique 5 ans, signaux de la semaine (extrêmes, commerciaux à contre-courant, flux inhabituels, bascules), open interest, prix superposé, 26 marchés | CFTC (API publique, hebdo) |
| `/macro` | **Macro Pulse** : onglet « Par pays (G10) » avec inflation, chômage, PIB, taux court et 10 ans des 8 économies du G10, scores par thème, biais macro des paires ; onglet « Publications US » avec bougies annotées (CPI, NFP, chômage, Core PCE, PIB, Fed), réaction du marché, Macro Score USD | OCDE, Eurostat, BCE, BRI (DBnomics), FRED / BLS |
| `/trump` | **Trump Monitor** : posts Truth Social + actus, score d'impact, thèmes, actifs touchés, marqueurs sur le graphique, réaction à +1h/+4h/+24h, agenda | trumpstruth.org (RSS), Google News, Factba.se |
| `/calendar` | Calendrier éco (semaine en cours + suivante), filtres, compte à rebours | ForexFactory (flux public) |
| `/heatmap` | Heatmap multi-actifs (1J/1S/1M/3M/YTD), force relative des devises, matrice | Yahoo Finance |
| `/seasonality` | Trajectoire saisonnière vs année en cours, rendements mensuels, % positifs, perf annuelle | Yahoo Finance (historique max) |

Temps réel (graphique, `lib/useRealtime.ts`) : chaque transaction Binance pour la crypto ; or (PAXG) et EUR/USD (EUR/USDT)
suivis au meilleur prix acheteur / vendeur de Binance, GBP, JPY, CHF, AUD et CAD via Kraken, le tout recalé en continu
sur le spot ; indices et autres actifs cotés chaque seconde. Avec `NEXT_PUBLIC_FINNHUB_KEY`, le forex et les métaux
passent sur les ticks OANDA de Finnhub (clé visible côté navigateur). Repli automatique sur la cotation chaque seconde
si un websocket est bloqué.

## Lancer en local

```bash
npm install
npm run dev     # http://localhost:3000
```

## Déployer sur Vercel

1. Importer le dépôt sur vercel.com (framework détecté automatiquement : Next.js).
2. Variables d'environnement (toutes optionnelles) : voir `.env.example`.
   - `FRED_API_KEY` : clé gratuite (https://fredaccount.stlouisfed.org/apikeys) pour les dates de publication exactes.
   - `NEXT_PUBLIC_BASE_PATH=/terminal` pour servir le terminal sous un sous-chemin.

## Intégration au site Olinvest

- **Sous-domaine** (le plus simple) : déployer ce projet sur Vercel puis pointer `terminal.olinvest...` dessus (CNAME).
- **Sous-chemin** `/terminal` : définir `NEXT_PUBLIC_BASE_PATH=/terminal` et ajouter une rewrite dans le site principal.
- **Fusion** dans le site Next.js existant : copier `app/*`, `components/`, `lib/` (aucune dépendance à une base de données).

## Sources et coûts

Toutes les sources utilisées sont gratuites et sans clé. Limites à connaître avant une mise en production commerciale :
- Yahoo Finance : API non officielle, usage commercial non garanti. Alternative payante pour la prod : Twelve Data, Polygon, Finnhub (à partir d'environ 30 €/mois).
- ForexFactory : flux public, actualisé plusieurs fois par heure, sans valeurs "actual" historiques. Alternative : Trading Economics / FMP (payant).
- Truth Social : via l'archive publique trumpstruth.org. Alternative : API officielle non disponible, ou service type Apify.
- CFTC, FRED, Binance : sources officielles gratuites.

## Architecture

```
app/            pages (client) + routes API (serveur, cache mémoire + CDN)
lib/sources/    connecteurs : cftc, fred, yahoo, calendar, trump, rss
lib/analytics   heatmap, force des devises, saisonnalité
components/     UI (panels, jauges, sparklines), graphiques (Lightweight Charts, ECharts)
```

## Graphique (Vela)

La page `/chart` embarque **Vela™ de LuxAlgo** (Apache-2.0) : espace de travail type TradingView
(outils de dessin, 70+ indicateurs, multi-intervalles, sauvegarde locale). Données :
`lib/vela/olinProvider.ts` (indices, FX, matières premières via `/api/candles`) et Binance (crypto, temps réel).
Indicateurs maison en TypeScript dans `lib/vela/indicators.ts` (COT Index, ruban de tendance).

**Pine Script** : moteur `@luxalgo/vela-pinets` + `pinets`, sous licence **AGPL-3.0**.
Activé pour la démo. Avant un lancement commercial : soit publier le code du site sous AGPL,
soit obtenir une licence commerciale, soit retirer le moteur (supprimer l'import
`@luxalgo/vela-pinets` et l'option `engines` dans `components/charts/VelaTerminal.tsx`,
puis `npm rm @luxalgo/vela-pinets pinets`).
