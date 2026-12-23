// Couleurs utilisées par les graphiques (canvas), qui ne lisent pas les variables CSS.
// Garder ces valeurs alignées sur @theme dans app/globals.css.
export const T = {
  bg: "#0d0f1a",
  raised: "#161a2a",
  high: "#20253a",
  line: "#232840",
  line2: "#363d5c",
  fg: "#eceef4",
  dim: "#adb3c4",
  mute: "#8087a0",
  up: "#3fb68b",
  down: "#e5635f",
  gold: "#d8a33f",
  accent: "#8fb0f7",
  electric: "#3432c7",
  electric2: "#4a48e0",
  font: '"Hanken Grotesk Variable", system-ui, sans-serif',
} as const;

/** Séries à comparer sur un même graphique : distinctes entre elles, sans reprendre le vert et le rouge du prix. */
export const SERIES = ["#8fb0f7", "#d8a33f", "#c58bd6", "#8087a0"] as const;

/** Couleur hexadécimale avec transparence. */
export const alpha = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
};
