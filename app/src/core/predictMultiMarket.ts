/**
 * U1 — Estimateur multi-marchés (Poisson ajusté sur le score exact, réconcilié avec 1X2).
 * Les cotes dé-marginalisées restent l'estimateur de référence ; le Poisson ajouté sur le
 * marché « score exact » donne une matrice de scores cohérente et des dérivés (over2.5, BTTS).
 * Aucune structure du tirage n'est supposée : on modélise la loi de buts, pas le générateur.
 */
import { impliedProbabilities } from "./analysis";

export interface Triple {
  pHomeWin: number;
  pDraw: number;
  pAwayWin: number;
}

export type MarketProbabilities = Triple & {
  lambdaHome?: number;
  lambdaAway?: number;
  source: "odds_only" | "poisson_fit_from_cs" | "hybrid";
};

/** Dé-marginalisation proportionnelle (réutilise analysis.impliedProbabilities). */
export const oddsToImpliedNormalized = (oddsList: number[]): number[] => impliedProbabilities(oddsList).fair;

const MAXG = 6;
const SCORE_RE = /^(\d{1,2})\s*[-:]\s*(\d{1,2})$/;

/** Loi de Poisson tronquée à maxGoals. */
function poissonPmf(lambda: number, maxGoals = MAXG): number[] {
  const out = [Math.exp(-lambda)];
  for (let k = 1; k <= maxGoals; k++) out.push((out[k - 1] * lambda) / k);
  return out;
}

const norm3 = (h: number, d: number, a: number): Triple => {
  const s = h + d + a || 1;
  return { pHomeWin: h / s, pDraw: d / s, pAwayWin: a / s };
};

/**
 * Ajuste (λH, λA) de deux Poisson indépendantes sur les cotes « score exact » dé-marginalisées.
 * Minimise la divergence (MSE) entre la matrice modèle et les probabilités cibles sur les
 * cases réellement cotées. Recherche grille puis affinage (même schéma que predict.fitGoals).
 */
export function fitPoissonFromScoreExact(csOdds: { score: string; oddDec: number }[], maxGoals = MAXG): { lambdaHome: number; lambdaAway: number } {
  const cells: { h: number; a: number }[] = [];
  const odds: number[] = [];
  for (const c of csOdds) {
    const m = c.score.trim().match(SCORE_RE);
    if (!m || !(c.oddDec > 1)) continue;
    const h = Number(m[1]);
    const a = Number(m[2]);
    if (h > maxGoals || a > maxGoals) continue;
    cells.push({ h, a });
    odds.push(c.oddDec);
  }
  if (cells.length < 4) return { lambdaHome: 1.3, lambdaAway: 1.1 };
  const target = oddsToImpliedNormalized(odds); // probas cibles sur les cases cotées

  const modelOnCells = (lH: number, lA: number): number[] => {
    const ph = poissonPmf(lH, maxGoals);
    const pa = poissonPmf(lA, maxGoals);
    const raw = cells.map((c) => ph[c.h] * pa[c.a]);
    const s = raw.reduce((x, y) => x + y, 0) || 1;
    return raw.map((p) => p / s); // renormalisé sur le même support que la cible
  };
  const err = (lH: number, lA: number): number => {
    const m = modelOnCells(lH, lA);
    let e = 0;
    for (let i = 0; i < m.length; i++) e += (m[i] - target[i]) ** 2;
    return e;
  };

  let best = { h: 1.3, a: 1.1, e: Infinity };
  for (let h = 0.2; h <= 4.5; h += 0.2)
    for (let a = 0.2; a <= 4.5; a += 0.2) {
      const e = err(h, a);
      if (e < best.e) best = { h, a, e };
    }
  for (let step = 0.1; step >= 0.005; step /= 2) {
    let improved = true;
    while (improved) {
      improved = false;
      for (const [dh, da] of [[step, 0], [-step, 0], [0, step], [0, -step]] as const) {
        const h = best.h + dh;
        const a = best.a + da;
        if (h < 0.05 || a < 0.05) continue;
        const e = err(h, a);
        if (e < best.e) {
          best = { h, a, e };
          improved = true;
        }
      }
    }
  }
  return { lambdaHome: best.h, lambdaAway: best.a };
}

/** Projette deux Poisson sur les marchés usuels + matrice de scores. */
export function projectPoissonToMarkets(lambdaHome: number, lambdaAway: number, maxGoals = MAXG) {
  const ph = poissonPmf(lambdaHome, maxGoals);
  const pa = poissonPmf(lambdaAway, maxGoals);
  const pScoreMatrix = ph.map((x) => pa.map((y) => x * y));
  let pHomeWin = 0;
  let pDraw = 0;
  let pAwayWin = 0;
  let pOver25 = 0;
  let pBTTS = 0;
  for (let i = 0; i <= maxGoals; i++)
    for (let j = 0; j <= maxGoals; j++) {
      const p = pScoreMatrix[i][j];
      if (i > j) pHomeWin += p;
      else if (i === j) pDraw += p;
      else pAwayWin += p;
      if (i + j > 2) pOver25 += p;
      if (i > 0 && j > 0) pBTTS += p;
    }
  return { pHomeWin, pDraw, pAwayWin, pOver25, pBTTS, pScoreMatrix };
}

/** Moyenne géométrique pondérée (log-pool ≈ barycentre KL), renormalisée. */
function logPool(a: Triple, b: Triple, wA = 0.5): Triple {
  const wB = 1 - wA;
  const g = (x: number, y: number) => Math.exp(wA * Math.log(x + 1e-9) + wB * Math.log(y + 1e-9));
  return norm3(g(a.pHomeWin, b.pHomeWin), g(a.pDraw, b.pDraw), g(a.pAwayWin, b.pAwayWin));
}

/**
 * Réconcilie le Poisson (issu du score exact) avec les cotes réellement renseignées.
 * N'utilise que les marchés présents ; source = poisson_fit_from_cs si Poisson fourni,
 * sinon odds_only (1X2 seul) ou hybrid (rien d'exploitable).
 */
export function reconcileWithMarkets(
  poissonProbs: (Triple & { lambdaHome?: number; lambdaAway?: number }) | null,
  marketProbs: { homeOdds?: number; drawOdds?: number; awayOdds?: number; bttsYesOdds?: number; over25Odds?: number },
): MarketProbabilities {
  const has1x2 = marketProbs.homeOdds != null && marketProbs.drawOdds != null && marketProbs.awayOdds != null;
  const oddsTriple = has1x2 ? (([h, d, a]) => ({ pHomeWin: h, pDraw: d, pAwayWin: a }))(oddsToImpliedNormalized([marketProbs.homeOdds!, marketProbs.drawOdds!, marketProbs.awayOdds!])) : null;

  if (poissonProbs) {
    const blended = oddsTriple ? logPool(poissonProbs, oddsTriple, 0.5) : norm3(poissonProbs.pHomeWin, poissonProbs.pDraw, poissonProbs.pAwayWin);
    return { ...blended, lambdaHome: poissonProbs.lambdaHome, lambdaAway: poissonProbs.lambdaAway, source: "poisson_fit_from_cs" };
  }
  if (oddsTriple) return { ...oddsTriple, source: "odds_only" };
  return { pHomeWin: 1 / 3, pDraw: 1 / 3, pAwayWin: 1 / 3, source: "hybrid" };
}
