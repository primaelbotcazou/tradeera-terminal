// Scripts Pine d'exemple livrés avec l'Olin Terminal (modifiables ou supprimables).
export const PINE_EXAMPLES = [
  {
    name: "Olin · Bandes de volatilité",
    script: `//@version=5
indicator("Olin · Bandes de volatilité", overlay=true)
len = input.int(20, "Longueur")
mult = input.float(2.0, "Multiplicateur")
basis = ta.ema(close, len)
dev = mult * ta.atr(len)
plot(basis, "Base", color=color.new(#78a1f5, 0), linewidth=2)
u = plot(basis + dev, "Haut", color=color.new(#1fcf8a, 30))
l = plot(basis - dev, "Bas", color=color.new(#f2475e, 30))
fill(u, l, color=color.new(#4a48e0, 90))`,
  },
  {
    name: "Olin · Momentum RSI lissé",
    script: `//@version=5
indicator("Olin · Momentum RSI lissé")
r = ta.rsi(close, input.int(14, "RSI"))
s = ta.ema(r, input.int(9, "Lissage"))
plot(r, "RSI", color=#78a1f5)
plot(s, "Signal", color=#e8b64c, linewidth=2)
hline(70, "Surachat", color=#f2475e)
hline(30, "Survente", color=#1fcf8a)`,
  },
];
