import type { IChartApi, IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesPrimitive, SeriesAttachedParameter, Time } from "lightweight-charts";
import { T, alpha } from "./theme";

// Arrière-plan du graphique, dessiné sous les bougies : séances de Tokyo, Londres et New York,
// niveaux de référence (plus haut, plus bas et clôture de la veille), lueur sous la courbe des prix
// et nom de l'actif en filigrane.

export interface SessionBand { name: string; color: string; from: number; to: number }
export interface Level { price: number; label: string }

const SESSIONS = [
  { name: "Tokyo", tz: "Asia/Tokyo", open: 9, close: 15, color: "#c58bd6" },
  { name: "Londres", tz: "Europe/London", open: 8, close: 16.5, color: T.accent },
  { name: "New York", tz: "America/New_York", open: 9.5, close: 16, color: T.gold },
].map((s) => ({ ...s, fmt: new Intl.DateTimeFormat("en-GB", { timeZone: s.tz, hour: "2-digit", minute: "2-digit", weekday: "short", hour12: false }) }));

/** Séances couvertes par les bougies, en numéros de bougie. */
export function sessionBands(times: number[]): SessionBand[] {
  const out: SessionBand[] = [];
  for (const s of SESSIONS) {
    let cur: SessionBand | null = null, prev = 0;
    times.forEach((t, i) => {
      const p = s.fmt.formatToParts(t * 1000);
      const get = (k: string) => p.find((x) => x.type === k)?.value ?? "";
      const h = Number(get("hour")) + Number(get("minute")) / 60;
      const inside = !/Sat|Sun/.test(get("weekday")) && h >= s.open && h < s.close;
      if (inside && cur && t - prev < 6 * 3600) cur.to = i;
      else if (inside) out.push((cur = { name: s.name, color: s.color, from: i, to: i }));
      else cur = null;
      prev = t;
    });
  }
  return out;
}

export class Backdrop implements ISeriesPrimitive<Time> {
  bands: SessionBand[] = [];
  levels: Level[] = [];
  name = "";
  closes: number[] = [];
  private p: SeriesAttachedParameter<Time> | null = null;
  attached(p: SeriesAttachedParameter<Time>) { this.p = p; }
  detached() { this.p = null; }
  set(d: { bands?: SessionBand[]; levels?: Level[]; name?: string; closes?: number[] }) { Object.assign(this, d); this.p?.requestUpdate(); }
  paneViews(): IPrimitivePaneView[] {
    // Teintes et traits sous les bougies, textes au-dessus de la grille
    return [
      { zOrder: () => "bottom", renderer: () => ({ draw: (t) => this.draw(t, false) }) },
      { zOrder: () => "normal", renderer: () => ({ draw: (t) => this.draw(t, true) }) },
    ];
  }
  private draw(target: Parameters<IPrimitivePaneRenderer["draw"]>[0], text: boolean) {
    const { p } = this;
    if (!p) return;
    const ts = (p.chart as unknown as IChartApi).timeScale();
    const half = ts.options().barSpacing / 2;
    target.useMediaCoordinateSpace(({ context: c, mediaSize: { width, height } }) => {
      if (!text) this.glow(c, width, height);
      c.font = `500 12px ${T.font}`;
      for (const b of this.bands) {
        const a = ts.logicalToCoordinate(b.from as never), z = ts.logicalToCoordinate(b.to as never);
        if (a == null || z == null) continue;
        const x0 = Math.max(0, a - half), x1 = Math.min(width, z + half);
        if (x1 <= 0 || x0 >= width) continue;
        if (!text) {
          c.fillStyle = alpha(b.color, 0.045);
          c.fillRect(x0, 0, x1 - x0, height);
          c.fillStyle = alpha(b.color, 0.55);
          c.fillRect(x0, 0, x1 - x0, 2);
          continue;
        }
        // Le nom ne s'écrit que s'il tient ; Tokyo, Londres et New York sur deux lignes car elles se recouvrent
        if (x1 - x0 > c.measureText(b.name).width + 12) {
          c.fillStyle = alpha(b.color, 0.8);
          const row = b.name === "New York" ? 1 : 0;
          // Téléphone : les noms descendent au pied du graphique, loin des prix
          c.fillText(b.name, x0 + 6, width < 520 ? height - 24 + row * 16 : 42 + row * 16);
        }
      }
      let lastY = -99;
      const rows = this.levels.map((l) => ({ l, y: p.series.priceToCoordinate(l.price) as number | null })).sort((a, b) => (a.y ?? 0) - (b.y ?? 0));
      for (const { l, y } of rows) {
        if (y == null || y < 0 || y > height) continue;
        if (!text) {
          c.strokeStyle = alpha(T.mute, 0.7);
          c.lineWidth = 1;
          c.setLineDash([2, 4]);
          c.beginPath(); c.moveTo(0, Math.round(y) + 0.5); c.lineTo(width, Math.round(y) + 0.5); c.stroke();
          c.setLineDash([]);
          continue;
        }
        // Étiquette sur un fond, collée à l'axe ; deux niveaux proches ne s'écrivent pas l'un sur l'autre
        const ty = Math.max(y, lastY + 17), w = c.measureText(l.label).width + 10;
        lastY = ty;
        c.fillStyle = alpha(T.bg, 0.92);
        c.beginPath(); c.roundRect(width - w - 3, ty - 8, w, 16, 4); c.fill();
        c.fillStyle = T.dim;
        c.textAlign = "right";
        c.fillText(l.label, width - 8, ty + 4);
        c.textAlign = "left";
      }
    });
  }

  /** Lueur électrique entre la courbe des clôtures et le bas du graphique, et nom de l'actif en grand */
  private glow(c: CanvasRenderingContext2D, width: number, height: number) {
    const { p } = this;
    if (!p) return;
    c.save();
    c.fillStyle = alpha(T.accent, 0.035);
    c.font = `${Math.min(170, width / Math.max(4, this.name.length) * 1.5)}px Staatliches, sans-serif`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(this.name.toUpperCase(), width / 2, height * 0.52);
    const ts = (p.chart as unknown as IChartApi).timeScale();
    const pts: [number, number][] = [];
    this.closes.forEach((v, i) => {
      const x = ts.logicalToCoordinate(i as never);
      if (x == null || x < -20 || x > width + 20) return;
      const y = p.series.priceToCoordinate(v);
      if (y != null) pts.push([x, y]);
    });
    if (pts.length > 1) {
      const g = c.createLinearGradient(0, Math.min(...pts.map((q) => q[1])), 0, height);
      g.addColorStop(0, "rgba(99,96,255,.26)");
      g.addColorStop(0.55, "rgba(74,72,224,.08)");
      g.addColorStop(1, "rgba(74,72,224,0)");
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(pts[0][0], height);
      for (const [x, y] of pts) c.lineTo(x, y);
      c.lineTo(pts[pts.length - 1][0], height);
      c.fill();
    }
    c.restore();
  }
}
