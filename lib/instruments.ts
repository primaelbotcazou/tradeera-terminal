export type AssetClass = "fx" | "index" | "commodity" | "crypto" | "rates";

export interface Instrument {
  id: string; // identifiant interne
  name: string;
  yahoo: string; // symbole Yahoo Finance
  cls: AssetClass;
  digits: number;
  binance?: string; // flux temps réel websocket (crypto)
}

export const INSTRUMENTS: Instrument[] = [
  { id: "XAUUSD", name: "Or", yahoo: "GC=F", cls: "commodity", digits: 2 },
  { id: "XAGUSD", name: "Argent", yahoo: "SI=F", cls: "commodity", digits: 3 },
  { id: "WTI", name: "Pétrole WTI", yahoo: "CL=F", cls: "commodity", digits: 2 },
  { id: "NATGAS", name: "Gaz naturel", yahoo: "NG=F", cls: "commodity", digits: 3 },
  { id: "COPPER", name: "Cuivre", yahoo: "HG=F", cls: "commodity", digits: 3 },
  { id: "SPX", name: "S&P 500", yahoo: "^GSPC", cls: "index", digits: 1 },
  { id: "NDX", name: "Nasdaq 100", yahoo: "^NDX", cls: "index", digits: 1 },
  { id: "DJI", name: "Dow Jones", yahoo: "^DJI", cls: "index", digits: 0 },
  { id: "DAX", name: "DAX 40", yahoo: "^GDAXI", cls: "index", digits: 1 },
  { id: "CAC", name: "CAC 40", yahoo: "^FCHI", cls: "index", digits: 1 },
  { id: "FTSE", name: "FTSE 100", yahoo: "^FTSE", cls: "index", digits: 1 },
  { id: "NIKKEI", name: "Nikkei 225", yahoo: "^N225", cls: "index", digits: 0 },
  { id: "EURUSD", name: "EUR/USD", yahoo: "EURUSD=X", cls: "fx", digits: 5 },
  { id: "GBPUSD", name: "GBP/USD", yahoo: "GBPUSD=X", cls: "fx", digits: 5 },
  { id: "USDJPY", name: "USD/JPY", yahoo: "JPY=X", cls: "fx", digits: 3 },
  { id: "USDCHF", name: "USD/CHF", yahoo: "CHF=X", cls: "fx", digits: 5 },
  { id: "AUDUSD", name: "AUD/USD", yahoo: "AUDUSD=X", cls: "fx", digits: 5 },
  { id: "NZDUSD", name: "NZD/USD", yahoo: "NZDUSD=X", cls: "fx", digits: 5 },
  { id: "USDCAD", name: "USD/CAD", yahoo: "CAD=X", cls: "fx", digits: 5 },
  { id: "DXY", name: "Dollar Index", yahoo: "DX-Y.NYB", cls: "fx", digits: 3 },
  { id: "US10Y", name: "Taux US 10 ans", yahoo: "^TNX", cls: "rates", digits: 3 },
  { id: "VIX", name: "VIX", yahoo: "^VIX", cls: "index", digits: 2 },
  { id: "BTCUSD", name: "Bitcoin", yahoo: "BTC-USD", cls: "crypto", digits: 0, binance: "btcusdt" },
  { id: "ETHUSD", name: "Ethereum", yahoo: "ETH-USD", cls: "crypto", digits: 1, binance: "ethusdt" },
];

export const BY_ID = Object.fromEntries(INSTRUMENTS.map((i) => [i.id, i])) as Record<string, Instrument>;

/** Nom avec son article, pour les phrases : « pèse sur l'or » */
const ARTICLE: Record<string, string> = {
  XAUUSD: "l'or", XAGUSD: "l'argent", WTI: "le pétrole", NATGAS: "le gaz naturel", COPPER: "le cuivre", SPX: "le S&P 500", NDX: "le Nasdaq 100", DJI: "le Dow Jones",
  DAX: "le DAX", CAC: "le CAC 40", FTSE: "le FTSE 100", NIKKEI: "le Nikkei", DXY: "le dollar", US10Y: "le taux à 10 ans", VIX: "le VIX", BTCUSD: "le bitcoin", ETHUSD: "l'ether",
};
export const withArticle = (id: string) => ARTICLE[id] ?? `l'${BY_ID[id]?.name ?? id}`.replace(/^l'(?=[^aeiouAEIOU])/, "le ");

/** Actifs que la hausse du dollar et des taux américains fait monter ; les autres baissent */
export const RISES_WITH_USD = ["DXY", "USDJPY", "USDCHF", "USDCAD", "US10Y", "VIX"];

export const TICKER_IDS = ["SPX", "NDX", "DAX", "XAUUSD", "WTI", "EURUSD", "GBPUSD", "USDJPY", "DXY", "US10Y", "VIX", "BTCUSD", "ETHUSD"];

export const CLASS_LABEL: Record<AssetClass, string> = {
  fx: "Forex",
  index: "Indices",
  commodity: "Matières premières",
  crypto: "Crypto",
  rates: "Taux",
};
