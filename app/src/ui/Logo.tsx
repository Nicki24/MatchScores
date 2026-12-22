import { LOGO_COLORS, logoShape } from "./logoGeometry";

const SHAPE = logoShape();

/** Logo MatchScores : anneau 1 · X · 2 sur sa tuile (même dessin que l'icône de l'appli). */
export function Logo({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" className={className} role="img" aria-label="MatchScores">
      <rect width="100" height="100" rx="24" fill={LOGO_COLORS.tile} />
      <g fill="none" strokeWidth={SHAPE.strokeWidth}>
        {SHAPE.arcs.map((a) => (
          <path key={a.color} d={a.d} stroke={a.color} />
        ))}
      </g>
      <polygon points={SHAPE.pentagon} fill={LOGO_COLORS.ball} />
    </svg>
  );
}
