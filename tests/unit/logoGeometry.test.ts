import { describe, expect, it } from "vitest";
import { LOGO_SHARES, logoShape, logoSvg } from "../../app/src/ui/logoGeometry";

describe("logo anneau 1 · X · 2", () => {
  it("trois arcs (domicile, nul, extérieur) qui font le tour, pentagone à 5 sommets", () => {
    const s = logoShape();
    expect(s.arcs.map((a) => a.color)).toEqual(["#34D399", "#94A3B8", "#22D3EE"]);
    expect(LOGO_SHARES.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    expect(s.arcs[0].d.startsWith("M50,18 ")).toBe(true); // premier arc : départ en haut
    expect(s.pentagon.split(" ")).toHaveLength(5);
    // Seul l'arc domicile (40 %) et l'extérieur (34 %) sont < 180° : aucun drapeau « grand arc »
    expect(s.arcs.every((a) => / 0 0 1 /.test(a.d))).toBe(true);
  });
  it("icône adaptative : le motif reste dans la zone sûre de 33 dp", () => {
    const s = logoShape(54, 0.8);
    const outer = 32 * 0.8 + s.strokeWidth / 2;
    expect(outer).toBeLessThanOrEqual(33);
  });
  it("SVG autonome valide", () => {
    expect(logoSvg()).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"[^>]*viewBox="0 0 100 100">.*<\/svg>$/);
  });
});
