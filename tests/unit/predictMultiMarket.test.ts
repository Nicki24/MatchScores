import { describe, it, expect } from "vitest";
import {
  fitPoissonFromScoreExact,
  projectPoissonToMarkets,
  reconcileWithMarkets,
  oddsToImpliedNormalized,
  type Triple,
} from "../../app/src/core/predictMultiMarket";

/** Poisson pmf tronquée, pour fabriquer des cotes « score exact » cohérentes. */
function poissonPmf(lambda: number, maxGoals = 6): number[] {
  const out = [Math.exp(-lambda)];
  for (let k = 1; k <= maxGoals; k++) out.push((out[k - 1] * lambda) / k);
  return out;
}

/** Fabrique des cotes CS décimales (fair, 1/p renormalisé) à partir de (λH, λA) connus. */
function syntheticCsOdds(lH: number, lA: number, maxGoals = 6): { score: string; oddDec: number }[] {
  const ph = poissonPmf(lH, maxGoals);
  const pa = poissonPmf(lA, maxGoals);
  const cells: { score: string; p: number }[] = [];
  let s = 0;
  for (let i = 0; i <= maxGoals; i++)
    for (let j = 0; j <= maxGoals; j++) {
      const p = ph[i] * pa[j];
      cells.push({ score: `${i}-${j}`, p });
      s += p;
    }
  return cells.map((c) => ({ score: c.score, oddDec: s / c.p })); // odd = 1/(p/s)
}

describe("predictMultiMarket — Poisson ajusté sur le score exact", () => {
  it("retrouve (λH, λA) à partir de cotes CS synthétiques", () => {
    const lH = 1.8;
    const lA = 1.1;
    const { lambdaHome, lambdaAway } = fitPoissonFromScoreExact(syntheticCsOdds(lH, lA));
    expect(lambdaHome).toBeCloseTo(lH, 1);
    expect(lambdaAway).toBeCloseTo(lA, 1);
  });

  it("tombe sur le défaut prudent si trop peu de cases cotées", () => {
    const { lambdaHome, lambdaAway } = fitPoissonFromScoreExact([
      { score: "1-0", oddDec: 5 },
      { score: "0-0", oddDec: 8 },
    ]);
    expect(lambdaHome).toBeCloseTo(1.3, 5);
    expect(lambdaAway).toBeCloseTo(1.1, 5);
  });

  it("projette une distribution d'issue normalisée (λH>λA ⇒ domicile favori)", () => {
    const proj = projectPoissonToMarkets(1.8, 1.0);
    const sum = proj.pHomeWin + proj.pDraw + proj.pAwayWin;
    expect(sum).toBeGreaterThan(0.98); // ≈1 à la troncature près
    expect(sum).toBeLessThanOrEqual(1 + 1e-9);
    expect(proj.pHomeWin).toBeGreaterThan(proj.pAwayWin);
    expect(proj.pOver25).toBeGreaterThan(0);
    expect(proj.pOver25).toBeLessThan(1);
    expect(proj.pBTTS).toBeGreaterThan(0);
    expect(proj.pBTTS).toBeLessThan(1);
    // matrice de scores cohérente (somme ≈ 1)
    const mSum = proj.pScoreMatrix.flat().reduce((a, b) => a + b, 0);
    expect(mSum).toBeGreaterThan(0.98);
  });

  it("dé-marginalise proportionnellement (somme = 1)", () => {
    const fair = oddsToImpliedNormalized([2, 4, 4]);
    expect(fair.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
    expect(fair[0]).toBeGreaterThan(fair[1]);
  });

  it("reconcileWithMarkets étiquette la source selon les signaux présents", () => {
    const pois: Triple & { lambdaHome?: number; lambdaAway?: number } = {
      pHomeWin: 0.5,
      pDraw: 0.3,
      pAwayWin: 0.2,
      lambdaHome: 1.7,
      lambdaAway: 1.0,
    };
    expect(reconcileWithMarkets(pois, { homeOdds: 2, drawOdds: 3.5, awayOdds: 4 }).source).toBe("poisson_fit_from_cs");
    expect(reconcileWithMarkets(null, { homeOdds: 2, drawOdds: 3.5, awayOdds: 4 }).source).toBe("odds_only");
    const empty = reconcileWithMarkets(null, {});
    expect(empty.source).toBe("hybrid");
    expect(empty.pHomeWin).toBeCloseTo(1 / 3, 10);
  });

  it("la réconciliation reste une distribution normalisée", () => {
    const r = reconcileWithMarkets({ pHomeWin: 0.6, pDraw: 0.25, pAwayWin: 0.15 }, { homeOdds: 1.8, drawOdds: 3.6, awayOdds: 5 });
    expect(r.pHomeWin + r.pDraw + r.pAwayWin).toBeCloseTo(1, 10);
  });
});
