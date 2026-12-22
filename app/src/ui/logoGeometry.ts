/**
 * Géométrie du logo MatchScores « anneau 1 · X · 2 » : une seule source pour le logo de l'interface,
 * le favicon et l'icône Android (scripts/gen-logo.ts). L'anneau reprend la barre de probabilités
 * d'une carte de match (domicile 40 %, nul 26 %, extérieur 34 %), refermée en cercle, autour du
 * pentagone d'un ballon. Les proportions sont fixes : c'est un dessin, pas une donnée.
 */
export const LOGO_COLORS = { home: "#34D399", draw: "#94A3B8", away: "#22D3EE", ball: "#E7ECF6", tile: "#121A2B" } as const;

/** Parts de l'anneau, dans l'ordre domicile, nul, extérieur. */
export const LOGO_SHARES = [0.4, 0.26, 0.34] as const;
/** Espace entre deux parts, en fraction du tour. */
const GAP = 3 / 201.1;

export interface LogoShape {
  /** Arcs de l'anneau (attribut d de SVG / pathData d'Android), avec leur couleur. */
  arcs: { d: string; color: string }[];
  strokeWidth: number;
  /** Pentagone central (polygone fermé). */
  pentagon: string;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Point sur le cercle ; l'angle part du haut et tourne dans le sens des aiguilles d'une montre. */
function at(cx: number, cy: number, r: number, turn: number) {
  const a = turn * 2 * Math.PI;
  return `${r2(cx + r * Math.sin(a))},${r2(cy - r * Math.cos(a))}`;
}

/** Logo centré en (c, c) ; scale = 1 pour une boîte de 100 × 100 (anneau de rayon 32, trait 12). */
export function logoShape(c = 50, scale = 1): LogoShape {
  const r = 32 * scale;
  const colors = [LOGO_COLORS.home, LOGO_COLORS.draw, LOGO_COLORS.away];
  let start = 0;
  const arcs = LOGO_SHARES.map((share, i) => {
    const end = start + share - GAP;
    const large = end - start > 0.5 ? 1 : 0;
    const d = `M${at(c, c, r, start)} A${r2(r)},${r2(r)} 0 ${large} 1 ${at(c, c, r, end)}`;
    start += share;
    return { d, color: colors[i] };
  });
  const p = 11 * scale;
  const pentagon = Array.from({ length: 5 }, (_, i) => at(c, c, p, i / 5)).join(" ");
  return { arcs, strokeWidth: r2(12 * scale), pentagon };
}

/** Logo en SVG autonome : tuile arrondie (tile) ou motif seul sur fond transparent. */
export function logoSvg({ tile = true, size = 100 }: { tile?: boolean; size?: number } = {}): string {
  const s = logoShape();
  const bg = tile ? `<rect width="100" height="100" rx="24" fill="${LOGO_COLORS.tile}"/>` : "";
  const arcs = s.arcs.map((a) => `<path d="${a.d}" stroke="${a.color}"/>`).join("");
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">${bg}` +
    `<g fill="none" stroke-width="${s.strokeWidth}" stroke-linecap="butt">${arcs}</g>` +
    `<polygon points="${s.pentagon}" fill="${LOGO_COLORS.ball}"/></svg>`
  );
}
