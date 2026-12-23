// Couleurs utilisées par les graphiques (canvas), qui ne lisent pas les variables CSS.
// Garder ces valeurs alignées sur @theme dans app/globals.css.
export const T = {
  bg: "#12152f",
  raised: "#1f244c",
  high: "#272d58",
  line: "#2a3060",
  line2: "#3b4376",
  fg: "#eceef4",
  dim: "#b3bad2",
  mute: "#8790b2",
  up: "#35c896",
  down: "#f0625f",
  gold: "#e5ae45",
  accent: "#8fb0f7",
  electric: "#3432c7",
  electric2: "#4a48e0",
  font: '"Hanken Grotesk Variable", system-ui, sans-serif',
} as const;

/** Séries à comparer sur un même graphique : distinctes entre elles, sans reprendre le vert et le rouge du prix. */
export const SERIES = ["#8fb0f7", "#e6e9f8", "#c58bd6", "#8790b2"] as const;

/** Couleur hexadécimale avec transparence. */
export const alpha = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
};
