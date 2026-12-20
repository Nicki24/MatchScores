/**
 * U3 — Ensemble calibré de plusieurs estimateurs de l'issue (H/D/A).
 *
 * Signaux : cotes 1X2 dé-marginalisées, Poisson ajusté sur le score exact, Elo/Glicko-lite,
 * Markov ordre 1 sur la suite d'issues. Les poids sont ajustés hors échantillon (walk-forward)
 * pour minimiser la log-loss moyenne, avec régularisation L2 vers l'uniforme (anti-surapprentissage).
 *
 * Métrique honnête : calibration (log-loss / Brier) hors échantillon, pas le « coup sûr ».
 * Aucune structure du tirage n'est supposée : la périodicité (Test B) ne prend la main que si
 * elle est confirmée hors échantillon (promesse README) ; sinon simple fusion pondérée.
 */
import { marketsOf, type MarketOdds } from "./analysis";
import { fitPoissonFromScoreExact, projectPoissonToMarkets, reconcileWithMarkets, type Triple } from "./predictMultiMarket";
import { scanRoundPeriodicity } from "./predictPeriodicity";
import { buildConditionalTriple } from "./predictPeriodicity";
import { eloMatchProb, strengthOf, updateStrength, type StrengthState } from "./predictTeamStrength";
import type { MatchRow, OddsRow } from "./types";

export interface PredictorSignals {
  odds: Triple | null;
  poisson: Triple | null;
  elo: Triple | null;
  markov: Triple | null;
}
export type BlendWeights = { odds: number; poisson: number; elo: number; markov: number };

const ALPHA_BONFERRONI_STANDARD = 0.05;
const UNIFORM: Triple = { pHomeWin: 1 / 3, pDraw: 1 / 3, pAwayWin: 1 / 3 };
const EPS = 1e-9;
const idxOf = (m: Pick<MatchRow, "home_score" | "away_score">) => (m.home_score! > m.away_score! ? 0 : m.home_score === m.away_score ? 1 : 2);
const tri = (t: Triple) => [t.pHomeWin, t.pDraw, t.pAwayWin];

/** Cotes d'ouverture (première valeur relevée par issue) → marchés. */
function openingMarketsOf(rows: OddsRow[]): MarketOdds[] {
  const first = new Map<string, OddsRow>();
  for (const r of rows) {
    const k = `${r.market}|${r.selection}`;
    const f = first.get(k);
    if (!f || r.captured_at < f.captured_at) first.set(k, r);
  }
  return marketsOf([...first.values()]);
}

/** Triple 1X2 dé-marginalisé depuis les marchés, ou null. */
function oddsSignal(markets: MarketOdds[]): Triple | null {
  const m = markets.find((x) => x.market === "1X2");
  if (!m || m.selections.length !== 3) return null;
  const p = new Map(m.selections.map((s) => [s.selection, s.probability]));
  const h = p.get("1");
  const d = p.get("X");
  const a = p.get("2");
  if (h == null || d == null || a == null) return null;
  return { pHomeWin: h, pDraw: d, pAwayWin: a };
}

/** Triple Poisson ajusté sur le score exact (si ≥6 cases cotées), sinon null. */
function poissonSignal(markets: MarketOdds[]): Triple | null {
  const cs = markets.find((x) => x.market === "CS");
  if (!cs || cs.selections.length < 6) return null;
  const csOdds = cs.selections.map((s) => ({ score: s.selection, oddDec: s.value }));
  const o1x2 = markets.find((x) => x.market === "1X2");
  const { lambdaHome, lambdaAway } = fitPoissonFromScoreExact(csOdds);
  const proj = projectPoissonToMarkets(lambdaHome, lambdaAway);
  const r = reconcileWithMarkets(
    { pHomeWin: proj.pHomeWin, pDraw: proj.pDraw, pAwayWin: proj.pAwayWin, lambdaHome, lambdaAway },
    o1x2 ? { homeOdds: val(o1x2, "1"), drawOdds: val(o1x2, "X"), awayOdds: val(o1x2, "2") } : {},
  );
  return { pHomeWin: r.pHomeWin, pDraw: r.pDraw, pAwayWin: r.pAwayWin };
}
const val = (m: MarketOdds, sel: string) => m.selections.find((s) => s.selection === sel)?.value;

/** Markov ordre 1 : P(issue | issue précédente), lissage Laplace. */
function markovTripleFromCounts(counts: number[][], prev: number | null): Triple | null {
  if (prev == null) return null;
  const row = counts[prev];
  const total = row[0] + row[1] + row[2];
  if (total < 8) return null; // trop peu d'observations pour ce contexte
  const s = total + 3;
  return { pHomeWin: (row[0] + 1) / s, pDraw: (row[1] + 1) / s, pAwayWin: (row[2] + 1) / s };
}

/** Construit tous les signaux disponibles (null-safe) pour un match à prédire. */
export function buildPredictorSignals(next: MatchRow, played: MatchRow[], oddsOf: (key: string) => OddsRow[]): PredictorSignals {
  const markets = openingMarketsOf(oddsOf(next.key));
  const st = computeStrengthsSorted(played);
  const outcomes = playedOutcomes(played);
  const counts = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (let i = 1; i < outcomes.length; i++) counts[outcomes[i - 1]][outcomes[i]]++;
  const last = outcomes.length ? outcomes[outcomes.length - 1] : null;
  return {
    odds: oddsSignal(markets),
    poisson: poissonSignal(markets),
    elo: eloMatchProb(strengthOf(st, next.home_team).rating, strengthOf(st, next.away_team).rating),
    markov: markovTripleFromCounts(counts, last),
  };
}

function playedSorted(history: MatchRow[]): MatchRow[] {
  return history
    .filter((m) => m.status === "finished" && m.home_score != null && m.away_score != null && m.round != null)
    .sort((a, b) => a.round! - b.round! || a.updated_at.localeCompare(b.updated_at));
}
function playedOutcomes(played: MatchRow[]): number[] {
  return playedSorted(played).map(idxOf);
}
function computeStrengthsSorted(played: MatchRow[]): StrengthState {
  const st: StrengthState = { ratings: {} };
  for (const g of playedSorted(played)) updateStrength(st, g);
  return st;
}

/** Fusion linéaire pondérée, poids renormalisés sur les signaux présents. */
export function applyEnsemble(sig: PredictorSignals, w: BlendWeights): Triple {
  const parts: { t: Triple; w: number }[] = [];
  if (sig.odds) parts.push({ t: sig.odds, w: w.odds });
  if (sig.poisson) parts.push({ t: sig.poisson, w: w.poisson });
  if (sig.elo) parts.push({ t: sig.elo, w: w.elo });
  if (sig.markov) parts.push({ t: sig.markov, w: w.markov });
  const wsum = parts.reduce((a, p) => a + p.w, 0);
  if (wsum <= 0) return UNIFORM;
  let h = 0;
  let d = 0;
  let a = 0;
  for (const p of parts) {
    h += (p.w / wsum) * p.t.pHomeWin;
    d += (p.w / wsum) * p.t.pDraw;
    a += (p.w / wsum) * p.t.pAwayWin;
  }
  const s = h + d + a || 1;
  return { pHomeWin: h / s, pDraw: d / s, pAwayWin: a / s };
}

function logLoss(pairs: { sig: PredictorSignals; actual: number }[], w: BlendWeights): number {
  let sum = 0;
  for (const { sig, actual } of pairs) {
    const p = tri(applyEnsemble(sig, w))[actual];
    sum += -Math.log(Math.max(p, EPS));
  }
  return pairs.length ? sum / pairs.length : Infinity;
}

const MIN_TRAIN = 20;

/**
 * Ajuste les poids du simplexe (w≥0, somme=1) minimisant la log-loss moyenne walk-forward,
 * + régularisation L2 λ vers l'uniforme. Descente par transferts de masse (robuste, n petit).
 */
export function fitBlendWeights(matchesPlayedSortedByRoundId: MatchRow[], oddsOf: (key: string) => OddsRow[], opts: { walkForward?: boolean; lambda?: number } = {}): { weights: BlendWeights } {
  const lambda = opts.lambda ?? 0.01;
  const games = playedSorted(matchesPlayedSortedByRoundId);
  const uniform: BlendWeights = { odds: 0.25, poisson: 0.25, elo: 0.25, markov: 0.25 };
  if (games.length <= MIN_TRAIN) return { weights: uniform };

  // Passe avant unique (O(n)) : signaux calculés avec l'information strictement antérieure.
  const pairs: { sig: PredictorSignals; actual: number }[] = [];
  const st: StrengthState = { ratings: {} };
  const counts = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  let last: number | null = null;
  for (let i = 0; i < games.length; i++) {
    const m = games[i];
    const markets = openingMarketsOf(oddsOf(m.key));
    const sig: PredictorSignals = {
      odds: oddsSignal(markets),
      poisson: poissonSignal(markets),
      elo: eloMatchProb(strengthOf(st, m.home_team).rating, strengthOf(st, m.away_team).rating),
      markov: markovTripleFromCounts(counts, last),
    };
    const actual = idxOf(m);
    if (i >= MIN_TRAIN) pairs.push({ sig, actual });
    // appliquer le match à l'état (pour les suivants)
    updateStrength(st, m);
    if (last != null) counts[last][actual]++;
    last = actual;
  }
  if (pairs.length < 10) return { weights: uniform };

  const keys: (keyof BlendWeights)[] = ["odds", "poisson", "elo", "markov"];
  const reg = (w: BlendWeights) => lambda * keys.reduce((a, k) => a + (w[k] - 0.25) ** 2, 0);
  const cost = (w: BlendWeights) => logLoss(pairs, w) + reg(w);

  let w: BlendWeights = { ...uniform };
  let best = cost(w);
  for (const step of [0.2, 0.1, 0.05, 0.02, 0.01]) {
    let improved = true;
    while (improved) {
      improved = false;
      for (const to of keys)
        for (const from of keys) {
          if (to === from || w[from] < step) continue;
          const cand: BlendWeights = { ...w, [to]: w[to] + step, [from]: w[from] - step };
          const c = cost(cand);
          if (c < best - 1e-9) {
            w = cand;
            best = c;
            improved = true;
          }
        }
    }
  }
  return { weights: w };
}

/**
 * Pronostic d'issue du prochain match, estimateur multi-signaux calibré.
 * Override par la périodicité UNIQUEMENT si confirmée hors échantillon (sinon fusion d'ensemble).
 */
export function predictNextMatch(history: MatchRow[], oddsOf: (key: string) => OddsRow[], nextKey?: string): Triple {
  const played = playedSorted(history);
  const next = nextKey ? history.find((m) => m.key === nextKey) : history.find((m) => m.status !== "finished");
  if (!next) return UNIFORM;

  const sig = buildPredictorSignals(next, played, oddsOf);

  // Test B : override seulement si structure confirmée hors échantillon (promesse README).
  const rPerm = scanRoundPeriodicity(played.map((m) => ({ roundId: m.round!, outcome: (m.home_score! > m.away_score! ? "H" : m.home_score === m.away_score ? "D" : "A") as "H" | "D" | "A" })));
  if (rPerm.outOfSampleConfirmed && rPerm.pCorrBonferroni < ALPHA_BONFERRONI_STANDARD && rPerm.bestK != null) {
    const t = buildConditionalTriple(
      played.map((m) => ({ roundId: m.round!, outcome: (m.home_score! > m.away_score! ? "H" : m.home_score === m.away_score ? "D" : "A") as "H" | "D" | "A" })),
      rPerm.bestK,
    );
    return { pHomeWin: t.p1, pDraw: t.pX, pAwayWin: t.p2 };
  }

  if (played.length <= MIN_TRAIN) return sig.odds ?? UNIFORM;
  const { weights } = fitBlendWeights(played, oddsOf);
  return applyEnsemble(sig, weights);
}
