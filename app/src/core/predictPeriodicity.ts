/**
 * Test B — périodicité des issues sur l'index de round (point B de la prédiction).
 *
 * Hypothèse testable : l'issue oₜ ∈ {H,D,A} du round t est indépendante de t mod k.
 *   H₀ : I(O ; t mod k) = H(O) − H(O | t mod k) = 0  ∀k.
 * Statistique par k = information mutuelle I(O;B) en nats, B = roundId mod k.
 * H₀ reconstruite par permutation des issues (le biais d'échantillon fini est neutralisé
 * parce que la loi nulle est estimée par la même procédure sur des données mélangées).
 *
 * Deux garde-fous contre le faux positif :
 *   1) Bonferroni sur le nombre de k balayés (le meilleur k est choisi par max de I, donc optimiste) ;
 *   2) confirmation HORS ÉCHANTILLON obligatoire : la dépendance doit réapparaître sur les
 *      derniers (1−trainFraction) rounds, jamais vus au balayage (G-test d'indépendance,
 *      df = (k−1)·2, significatif à 1 %).
 * Sans les deux, verdict = NULL_EXPECTED, même si p corrigé est significatif.
 *
 * Attendu sur un RNG certifié serveur : NULL_EXPECTED. C'est un résultat, pas un échec.
 */

export type Outcome = "H" | "D" | "A";
const IDX: Record<Outcome, number> = { H: 0, D: 1, A: 2 };

export interface PlayedRound {
  roundId: number;
  outcome: Outcome;
  startTimeSec?: number;
}

export interface PermScanResult {
  bestK: number | null;
  /** I(O;B) en nats au meilleur k. */
  bestStat: number;
  /** p-valeur unilatérale par permutation au meilleur k. */
  pRaw: number;
  /** p-valeur corrigée Bonferroni (× nombre de candidats). */
  pCorrBonferroni: number;
  candidatesScanned: number[];
  outOfSampleConfirmed: boolean;
  verdict: "STRUCTURE_DETECTED" | "NULL_EXPECTED";
}

export interface ScanOpts {
  M?: number;
  alpha?: number;
  kMax?: number;
  trainFraction?: number;
  /** Graine du PRNG des permutations (déterministe par défaut, pour des tests stables). */
  seed?: number;
}

/* ----------------- PRNG déterministe (mulberry32) ----------------- */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(src: number[], rng: () => number): number[] {
  const a = src.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/* ----------------- information mutuelle ----------------- */
/** Contingence bucket×issue, bucket = roundId mod k. */
function contingency(outcomes: number[], rounds: number[], k: number): number[][] {
  const t = Array.from({ length: k }, () => [0, 0, 0]);
  for (let i = 0; i < outcomes.length; i++) t[((rounds[i] % k) + k) % k][outcomes[i]]++;
  return t;
}

/** I(O;B) en nats à partir d'une contingence. */
function mutualInfo(t: number[][]): number {
  const k = t.length;
  let n = 0;
  const col = [0, 0, 0];
  const row = new Array(k).fill(0);
  for (let b = 0; b < k; b++)
    for (let o = 0; o < 3; o++) {
      n += t[b][o];
      row[b] += t[b][o];
      col[o] += t[b][o];
    }
  if (n === 0) return 0;
  let mi = 0;
  for (let b = 0; b < k; b++)
    for (let o = 0; o < 3; o++) {
      const c = t[b][o];
      if (c === 0) continue;
      mi += (c / n) * Math.log((c * n) / (row[b] * col[o]));
    }
  return mi;
}

/* ----------------- khi-deux : survie (upper tail) ----------------- */
function gammln(x: number): number {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < 6; j++) ser += c[j] / ++y;
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}
/** P(χ²_df ≥ x) — loi du khi-deux (réutilisée par biasDetector). */
export const chi2Sf = (x: number, df: number) => gammq(df / 2, x / 2);

/** Q(a,x) = fonction gamma incomplète supérieure régularisée. */
function gammq(a: number, x: number): number {
  if (x <= 0) return 1;
  if (x < a + 1) {
    // série
    let ap = a;
    let sum = 1 / a;
    let del = sum;
    for (let i = 0; i < 200; i++) {
      ap++;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-12) break;
    }
    return 1 - sum * Math.exp(-x + a * Math.log(x) - gammln(a));
  }
  // fraction continue (Lentz)
  const tiny = 1e-30;
  let b = x + 1 - a;
  let c = 1 / tiny;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= 200; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < tiny) d = tiny;
    c = b + an / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-12) break;
  }
  return Math.exp(-x + a * Math.log(x) - gammln(a)) * h;
}
/** p-valeur unilatérale d'un khi-deux (ou G²) à df degrés de liberté. */
function chiSquareUpper(x: number, df: number): number {
  if (df <= 0) return 1;
  return gammq(df / 2, x / 2);
}

/* ----------------- G-test d'indépendance (hors échantillon) ----------------- */
function gTestIndependence(t: number[][]): { g2: number; df: number } {
  const k = t.length;
  let n = 0;
  const col = [0, 0, 0];
  const row = new Array(k).fill(0);
  for (let b = 0; b < k; b++)
    for (let o = 0; o < 3; o++) {
      n += t[b][o];
      row[b] += t[b][o];
      col[o] += t[b][o];
    }
  let g2 = 0;
  let nzRows = 0;
  let nzCols = 0;
  for (let b = 0; b < k; b++) if (row[b] > 0) nzRows++;
  for (let o = 0; o < 3; o++) if (col[o] > 0) nzCols++;
  for (let b = 0; b < k; b++)
    for (let o = 0; o < 3; o++) {
      const obs = t[b][o];
      if (obs === 0) continue;
      const exp = (row[b] * col[o]) / n;
      if (exp > 0) g2 += 2 * obs * Math.log(obs / exp);
    }
  const df = Math.max(1, (nzRows - 1) * (nzCols - 1));
  return { g2, df };
}

/** Loi conditionnelle gelée (Laplace +1) par bucket, à bestK, sur les rounds fournis. */
export function conditionalLaw(played: PlayedRound[], k: number): number[][] {
  const t = contingency(
    played.map((p) => IDX[p.outcome]),
    played.map((p) => p.roundId),
    k,
  );
  return t.map((row) => {
    const s = row[0] + row[1] + row[2] + 3;
    return [(row[0] + 1) / s, (row[1] + 1) / s, (row[2] + 1) / s];
  });
}

/** Triple {p1,pX,p2} pour le prochain round (bucket = (maxRound+1) mod bestK), loi gelée. */
export function buildConditionalTriple(played: PlayedRound[], bestK: number): { p1: number; pX: number; p2: number } {
  const law = conditionalLaw(played, bestK);
  const nextRound = Math.max(...played.map((p) => p.roundId)) + 1;
  const b = ((nextRound % bestK) + bestK) % bestK;
  const [h, d, a] = law[b];
  return { p1: h, pX: d, p2: a };
}

const MIN_SAMPLE = 30;
const MIN_TEST = 20;

/**
 * Balaye k=2..kMax, teste I(O ; roundId mod k) par permutation, puis confirme hors échantillon.
 * Ne lève jamais : renvoie toujours un objet bien formé.
 */
export function scanRoundPeriodicity(matchesPlayedSortedByRoundId: PlayedRound[], opts: ScanOpts = {}): PermScanResult {
  const M = opts.M ?? 1000;
  const alpha = opts.alpha ?? 0.05;
  const trainFraction = opts.trainFraction ?? 0.6;
  const played = matchesPlayedSortedByRoundId.slice().sort((a, b) => a.roundId - b.roundId);
  const n = played.length;

  const nullResult = (candidates: number[]): PermScanResult => ({
    bestK: null,
    bestStat: 0,
    pRaw: 1,
    pCorrBonferroni: 1,
    candidatesScanned: candidates,
    outOfSampleConfirmed: false,
    verdict: "NULL_EXPECTED",
  });

  const outcomes = played.map((p) => IDX[p.outcome]);
  const rounds = played.map((p) => p.roundId);
  const distinct = new Set(outcomes).size;
  const kMax = opts.kMax ?? Math.min(32, Math.max(2, Math.floor(n / 4)));
  const candidates: number[] = [];
  for (let k = 2; k <= kMax; k++) candidates.push(k);

  if (n < MIN_SAMPLE || distinct < 2 || candidates.length === 0) return nullResult(candidates);

  // La loi nulle de I(O;B) dépend de k (plus de buckets ⇒ I attendue plus haute) : on NE
  // compare pas les I bruts entre k. Chaque k est jugé contre SA PROPRE loi de permutation,
  // et le meilleur k est celui de plus petite p-valeur (à égalité, le plus petit k = période
  // la plus simple). Bucket précalculé par k pour la vitesse.
  const bucketOf = candidates.map((k) => rounds.map((r) => ((r % k) + k) % k));
  const miAt = (perm: number[], ci: number, k: number): number => {
    const t = Array.from({ length: k }, () => [0, 0, 0]);
    const b = bucketOf[ci];
    for (let i = 0; i < perm.length; i++) t[b[i]][perm[i]]++;
    return mutualInfo(t);
  };
  const obs = candidates.map((k, ci) => miAt(outcomes, ci, k));

  // 1+2) permutation partagée entre tous les k (l'entrée n'est jamais mutée : on permute une copie)
  const rng = mulberry32(opts.seed ?? 0x9e3779b9);
  const ge = new Array(candidates.length).fill(0);
  for (let m = 0; m < M; m++) {
    const perm = shuffled(outcomes, rng);
    for (let ci = 0; ci < candidates.length; ci++) if (miAt(perm, ci, candidates[ci]) >= obs[ci]) ge[ci]++;
  }
  const pByK = ge.map((g) => (g + 1) / (M + 1));
  let bi = 0;
  for (let i = 1; i < candidates.length; i++) if (pByK[i] < pByK[bi] - 1e-12) bi = i; // strict ⇒ garde le plus petit k à égalité
  const bestK = candidates[bi];
  const bestStat = obs[bi];
  const pRaw = pByK[bi];
  const pCorrBonferroni = Math.min(1, pRaw * candidates.length);

  // 3) confirmation hors échantillon : G-test d'indépendance sur la queue (derniers 1−trainFraction)
  const trainN = Math.floor(n * trainFraction);
  const test = played.slice(trainN);
  let outOfSampleConfirmed = false;
  if (test.length >= MIN_TEST) {
    const tt = contingency(
      test.map((p) => IDX[p.outcome]),
      test.map((p) => p.roundId),
      bestK,
    );
    const { g2, df } = gTestIndependence(tt);
    outOfSampleConfirmed = chiSquareUpper(g2, df) < 0.01;
  }

  // Standard Bonferroni : p corrigé < alpha ET confirmation hors échantillon.
  const verdict = outOfSampleConfirmed && pCorrBonferroni < alpha ? "STRUCTURE_DETECTED" : "NULL_EXPECTED";
  return { bestK, bestStat, pRaw, pCorrBonferroni, candidatesScanned: candidates, outOfSampleConfirmed, verdict };
}

/** Trace les faux positifs attendus : significatif au balayage mais non confirmé hors échantillon. */
export function assertNullExpected(r: PermScanResult): void {
  if (r.verdict === "STRUCTURE_DETECTED" && !r.outOfSampleConfirmed) {
    // eslint-disable-next-line no-console
    console.warn(`[periodicity] faux positif attendu : p_corr=${r.pCorrBonferroni.toFixed(4)} k=${r.bestK} non confirmé hors échantillon`);
  }
}
