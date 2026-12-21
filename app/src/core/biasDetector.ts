/**
 * Diagnostic avancé : écarts statistiques sur l'historique joué (Test C).
 *
 * Trois tests, chacun avec la même discipline que le Test B :
 *  1. scores vs Poisson indépendant (χ², cases regroupées tant que l'effectif attendu < 5) ;
 *  2. calibration des cotes : issues observées vs probabilités implicites d'avant-match (χ², df = 2) —
 *     le SEUL écart qui pourrait un jour donner E[gain] > 0, car il oppose le tirage au prix ;
 *  3. mémoire : test des suites de Wald–Wolfowitz sur la séquence « victoire domicile » dans l'ordre des matchs.
 * Correction de Bonferroni sur le nombre de tests passés sur la partie d'apprentissage, puis confirmation
 * OBLIGATOIRE sur la partie tenue à l'écart (même test, seuil α). Sans les deux : NULL_EXPECTED.
 *
 * Le test 1 est DESCRIPTIF (hors verdict) : comparé à UNE loi de Poisson globale, le simple mélange
 * d'équipes fortes et faibles suffit à produire un écart, sans rien dire du générateur.
 * Lecture : un écart au Poisson ne prouve pas un générateur « cassé » (le fournisseur peut tirer les buts
 * selon une autre loi) et n'est pas exploitable si les cotes l'intègrent déjà. Seul le test 2 confirmé
 * hors échantillon remettrait en cause E[gain] = −marge. NIST SP 800-22 vise des suites de bits brutes du
 * générateur, que bet261 n'expose pas : on teste ici ce qui est observable, les issues.
 */
import { chi2Sf } from "./predictPeriodicity";

export interface BiasMatch {
  home: number;
  away: number;
  /** Ordre de jeu (ISO). */
  at: string;
  /** Probabilités implicites 1X2 d'avant-match (marge retirée), si connues. */
  implied?: { p1: number; pX: number; p2: number };
}

export type BiasTestName = "poisson_scores" | "odds_calibration" | "runs_home_win";

export interface BiasTestResult {
  test: BiasTestName;
  /** Effectif utilisé (apprentissage + contrôle). */
  n: number;
  ran: boolean;
  /** Raison si non lancé (échantillon insuffisant). */
  skipped?: string;
  stat?: number;
  df?: number;
  pTrain?: number;
  pTrainBonferroni?: number;
  pHoldout?: number;
  confirmed: boolean;
  /** false : test descriptif, n'entre pas dans le verdict. */
  affectsVerdict: boolean;
  details?: Record<string, unknown>;
}

export interface BiasReport {
  verdict: "DEVIATION_CONFIRMED" | "NULL_EXPECTED";
  alpha: number;
  trainFraction: number;
  sample: number;
  tests: BiasTestResult[];
}

const MIN = { poisson_scores: 200, odds_calibration: 100, runs_home_win: 60 } as const;
const CAP = 5; // buts 0..4 puis « 5+ »

const poissonPmf = (k: number, l: number) => {
  let p = Math.exp(-l);
  for (let i = 1; i <= k; i++) p *= l / i;
  return p;
};
const poissonCdfTail = (k: number, l: number) => {
  let s = 0;
  for (let i = 0; i < k; i++) s += poissonPmf(i, l);
  return Math.max(0, 1 - s);
};

/** χ² de Pearson avec regroupement des cases d'effectif attendu < 5 (dans l'ordre donné). */
export function pearsonPooled(observed: number[], expected: number[], fittedParams: number): { stat: number; df: number } | null {
  const o: number[] = [];
  const e: number[] = [];
  let ao = 0;
  let ae = 0;
  for (let i = 0; i < observed.length; i++) {
    ao += observed[i];
    ae += expected[i];
    if (ae >= 5) {
      o.push(ao);
      e.push(ae);
      ao = 0;
      ae = 0;
    }
  }
  if (ae > 0 && e.length) {
    o[o.length - 1] += ao;
    e[e.length - 1] += ae;
  }
  const df = e.length - 1 - fittedParams;
  if (df < 1) return null;
  const stat = o.reduce((a, x, i) => a + (x - e[i]) ** 2 / e[i], 0);
  return { stat, df };
}

/** Test 1 : grille des scores contre deux Poisson indépendantes de moyennes empiriques. */
export function poissonScoreTest(ms: BiasMatch[]): { stat: number; df: number; p: number; lambdaHome: number; lambdaAway: number } | null {
  if (!ms.length) return null;
  const lh = ms.reduce((a, m) => a + m.home, 0) / ms.length;
  const la = ms.reduce((a, m) => a + m.away, 0) / ms.length;
  const cell = (g: number) => Math.min(g, CAP);
  const obs = new Array(36).fill(0);
  for (const m of ms) obs[cell(m.home) * 6 + cell(m.away)]++;
  const ph = (k: number) => (k < CAP ? poissonPmf(k, lh) : poissonCdfTail(CAP, lh));
  const pa = (k: number) => (k < CAP ? poissonPmf(k, la) : poissonCdfTail(CAP, la));
  const exp = obs.map((_, i) => ms.length * ph(Math.floor(i / 6)) * pa(i % 6));
  // Cases triées par effectif attendu croissant : les plus rares sont regroupées entre elles
  const order = exp.map((_, i) => i).sort((a, b) => exp[a] - exp[b]);
  const r = pearsonPooled(order.map((i) => obs[i]), order.map((i) => exp[i]), 2);
  return r ? { ...r, p: chi2Sf(r.stat, r.df), lambdaHome: lh, lambdaAway: la } : null;
}

/** Test 2 : issues observées contre la somme des probabilités implicites d'avant-match. */
export function calibrationTest(ms: BiasMatch[]): { stat: number; df: number; p: number; observed: number[]; expected: number[] } | null {
  const xs = ms.filter((m) => m.implied);
  if (!xs.length) return null;
  const observed = [0, 0, 0];
  const expected = [0, 0, 0];
  for (const m of xs) {
    observed[m.home > m.away ? 0 : m.home === m.away ? 1 : 2]++;
    expected[0] += m.implied!.p1;
    expected[1] += m.implied!.pX;
    expected[2] += m.implied!.p2;
  }
  if (expected.some((e) => e < 5)) return null;
  const stat = observed.reduce((a, o, i) => a + (o - expected[i]) ** 2 / expected[i], 0);
  return { stat, df: 2, p: chi2Sf(stat, 2), observed, expected: expected.map((e) => Math.round(e * 10) / 10) };
}

/** Test 3 : suites de Wald–Wolfowitz (bilatéral) sur « victoire domicile » dans l'ordre de jeu. */
export function runsTest(ms: BiasMatch[]): { stat: number; df: number; p: number; runs: number; expectedRuns: number } | null {
  const seq = ms.map((m) => m.home > m.away);
  const n1 = seq.filter(Boolean).length;
  const n2 = seq.length - n1;
  if (n1 < 10 || n2 < 10) return null;
  let runs = 1;
  for (let i = 1; i < seq.length; i++) if (seq[i] !== seq[i - 1]) runs++;
  const n = n1 + n2;
  const mu = (2 * n1 * n2) / n + 1;
  const v = (2 * n1 * n2 * (2 * n1 * n2 - n)) / (n * n * (n - 1));
  const z = (runs - mu) / Math.sqrt(v);
  return { stat: z * z, df: 1, p: chi2Sf(z * z, 1), runs, expectedRuns: Math.round(mu * 10) / 10 };
}

const IN_VERDICT: Record<BiasTestName, boolean> = { poisson_scores: false, odds_calibration: true, runs_home_win: true };

const TESTS: { name: BiasTestName; run: (ms: BiasMatch[]) => ({ stat: number; df: number; p: number } & Record<string, unknown>) | null; usable: (ms: BiasMatch[]) => number }[] = [
  { name: "poisson_scores", run: poissonScoreTest, usable: (ms) => ms.length },
  { name: "odds_calibration", run: calibrationTest, usable: (ms) => ms.filter((m) => m.implied).length },
  { name: "runs_home_win", run: runsTest, usable: (ms) => ms.length },
];

/** Lance les trois tests : apprentissage (début de l'historique) puis contrôle (fin, jamais vue). */
export function detectBias(history: BiasMatch[], { alpha = 0.01, trainFraction = 0.6 } = {}): BiasReport {
  const ms = [...history].sort((a, b) => a.at.localeCompare(b.at));
  const cut = Math.floor(ms.length * trainFraction);
  const train = ms.slice(0, cut);
  const hold = ms.slice(cut);
  const ran = TESTS.filter((t) => t.usable(ms) >= MIN[t.name]);
  const m = Math.max(1, ran.length);
  const tests: BiasTestResult[] = TESTS.map((t) => {
    const n = t.usable(ms);
    const affectsVerdict = IN_VERDICT[t.name];
    if (n < MIN[t.name]) return { test: t.name, n, ran: false, skipped: `échantillon insuffisant (${n}/${MIN[t.name]})`, confirmed: false, affectsVerdict };
    const a = t.run(train);
    const b = t.run(hold);
    if (!a) return { test: t.name, n, ran: false, skipped: "test non calculable sur ces données", confirmed: false, affectsVerdict };
    const { stat, df, p, ...details } = a;
    const pB = Math.min(1, p * m);
    const confirmed = pB < alpha && b != null && b.p < alpha;
    return { test: t.name, n, ran: true, stat, df, pTrain: p, pTrainBonferroni: pB, pHoldout: b?.p, confirmed, affectsVerdict, details };
  });
  return { verdict: tests.some((t) => t.confirmed && t.affectsVerdict) ? "DEVIATION_CONFIRMED" : "NULL_EXPECTED", alpha, trainFraction, sample: ms.length, tests };
}
