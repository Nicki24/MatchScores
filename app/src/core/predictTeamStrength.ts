/**
 * U2 — Force d'équipe dynamique (Glicko-lite) et conversion en triple d'issue.
 * Rating mis à jour après chaque match joué ; sur un tirage pur, le signal tend vers l'uniforme
 * (les forces restent proches) — c'est attendu, l'ensemble lui donnera alors un poids faible.
 */
import { teamKey } from "./normalize/util";
import type { Triple } from "./predictMultiMarket";
import type { MatchRow } from "./types";

export interface TeamStrength {
  rating: number;
  rd: number;
}
export interface StrengthState {
  ratings: Record<string, TeamStrength>;
}

const INIT_RATING = 1500;
const INIT_RD = 350;
const MIN_RD = 60;
const RD_DECAY = 0.94;

const ensure = (st: StrengthState, id: string): TeamStrength => (st.ratings[id] ??= { rating: INIT_RATING, rd: INIT_RD });

/** Score espéré (0..1) de l'équipe domicile, échelle Elo (avantage déjà inclus dans d). */
const expectedHome = (d: number) => 1 / (1 + Math.pow(10, -d / 400));

/** Met à jour l'état avec un match joué (une passe Glicko-lite). Réutilisé en backtest walk-forward. */
export function updateStrength(st: StrengthState, g: MatchRow, homeAdvElo = 65): void {
  if (g.home_score == null || g.away_score == null) return;
  const hi = teamKey(g.home_team);
  const ai = teamKey(g.away_team);
  if (!hi || !ai) return;
  const H = ensure(st, hi);
  const A = ensure(st, ai);
  const d = H.rating + homeAdvElo - A.rating;
  const eH = expectedHome(d);
  const sH = g.home_score > g.away_score ? 1 : g.home_score === g.away_score ? 0.5 : 0;
  const kH = 12 + 36 * (H.rd / INIT_RD); // 12..48 selon l'incertitude
  const kA = 12 + 36 * (A.rd / INIT_RD);
  H.rating += kH * (sH - eH);
  A.rating += kA * (1 - sH - (1 - eH));
  H.rd = Math.max(MIN_RD, H.rd * RD_DECAY);
  A.rd = Math.max(MIN_RD, A.rd * RD_DECAY);
}

/**
 * Glicko-lite : rating init 1500, RD init 350 décroissant (plancher 60). Le pas K est
 * proportionnel à l'incertitude (RD) : une équipe peu observée bouge plus vite.
 */
export function computeStrengths(matchesPlayedSortedByRoundId: MatchRow[], homeAdvElo = 65): StrengthState {
  const st: StrengthState = { ratings: {} };
  const games = matchesPlayedSortedByRoundId
    .filter((m) => m.status === "finished" && m.home_score != null && m.away_score != null)
    .sort((a, b) => (a.round ?? 0) - (b.round ?? 0) || a.updated_at.localeCompare(b.updated_at));
  for (const g of games) updateStrength(st, g, homeAdvElo);
  return st;
}

/**
 * Conversion rating → triple d'issue par logit ordonné (double seuil ±δ) : A si l'écart
 * latent < −δ, nul si |·|≤δ, H si > δ. δ en points Elo (défaut 45).
 */
export function eloMatchProb(ratingH: number, ratingA: number, homeAdvElo = 65, delta = 45, scale = 120): Triple {
  const d = ratingH + homeAdvElo - ratingA;
  const sig = (z: number) => 1 / (1 + Math.exp(-z / scale));
  const pH = sig(d - delta);
  const pA = sig(-d - delta);
  const pD = Math.max(0, 1 - pH - pA);
  const s = pH + pD + pA || 1;
  return { pHomeWin: pH / s, pDraw: pD / s, pAwayWin: pA / s };
}

/** Force d'une équipe (ou valeur par défaut si jamais vue). */
export const strengthOf = (st: StrengthState, team: string): TeamStrength => st.ratings[teamKey(team)] ?? { rating: INIT_RATING, rd: INIT_RD };
