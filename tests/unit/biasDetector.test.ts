import { describe, expect, it } from "vitest";
import { calibrationTest, detectBias, pearsonPooled, poissonScoreTest, runsTest, type BiasMatch } from "../../app/src/core/biasDetector";

/** Générateur reproductible (mulberry32). */
const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const poisson = (r: () => number, l: number) => {
  let k = 0;
  let p = Math.exp(-l);
  let s = p;
  const u = r();
  while (u > s && k < 15) p *= l / ++k, (s += p);
  return k;
};
const iso = (i: number) => new Date(Date.UTC(2026, 11, 1) + i * 120_000).toISOString();

/** Monde « honnête » : buts Poisson indépendants, cotes calibrées sur la vraie loi, ordre aléatoire. */
function fair(seed: number, n: number): BiasMatch[] {
  const r = rng(seed);
  return Array.from({ length: n }, (_, i) => {
    const lh = 1.1 + r() * 1.0;
    const la = 0.8 + r() * 1.0;
    // Probabilités exactes de la loi qui tire le match (somme sur la grille)
    let p1 = 0, pX = 0, p2 = 0;
    for (let h = 0; h < 12; h++) for (let a = 0; a < 12; a++) {
      const p = ((Math.exp(-lh) * lh ** h) / fact(h)) * ((Math.exp(-la) * la ** a) / fact(a));
      if (h > a) p1 += p; else if (h === a) pX += p; else p2 += p;
    }
    const s = p1 + pX + p2;
    return { home: poisson(r, lh), away: poisson(r, la), at: iso(i), implied: { p1: p1 / s, pX: pX / s, p2: p2 / s } };
  });
}
const fact = (k: number): number => (k <= 1 ? 1 : k * fact(k - 1));

describe("biasDetector — Test C", () => {
  it("monde honnête : NULL_EXPECTED pour ≥ 95 % des graines (n = 1 200)", () => {
    let nulls = 0;
    for (let s = 1; s <= 40; s++) if (detectBias(fair(s, 1200)).verdict === "NULL_EXPECTED") nulls++;
    expect(nulls / 40).toBeGreaterThanOrEqual(0.95);
  });

  it("cotes mal calibrées (domicile surcoté) : écart de calibration confirmé hors échantillon", () => {
    const ms = fair(7, 1200).map((m) => ({ ...m, implied: { p1: 0.6, pX: 0.2, p2: 0.2 } }));
    const r = detectBias(ms);
    const t = r.tests.find((x) => x.test === "odds_calibration")!;
    expect(t.confirmed).toBe(true);
    expect(r.verdict).toBe("DEVIATION_CONFIRMED");
  });

  it("scores gonflés en 0-0 : écart au Poisson confirmé mais descriptif (hors verdict)", () => {
    const r0 = rng(3);
    const ms = fair(3, 1200).map((m) => (r0() < 0.15 ? { ...m, home: 0, away: 0 } : { ...m, implied: undefined }));
    const r = detectBias(ms);
    const t = r.tests.find((x) => x.test === "poisson_scores")!;
    expect(t.confirmed).toBe(true);
    expect(t.affectsVerdict).toBe(false);
  });

  it("séquence à mémoire (victoires domicile alternées) : test des suites confirmé", () => {
    const ms = Array.from({ length: 400 }, (_, i) => ({ home: i % 2 ? 2 : 0, away: 1, at: iso(i) }));
    expect(detectBias(ms).tests.find((x) => x.test === "runs_home_win")!.confirmed).toBe(true);
  });

  it("échantillon insuffisant : tests non lancés, verdict nul, aucune exception", () => {
    const r = detectBias(fair(1, 50));
    expect(r.verdict).toBe("NULL_EXPECTED");
    expect(r.tests.every((t) => !t.ran && t.skipped)).toBe(true);
    expect(detectBias([]).verdict).toBe("NULL_EXPECTED");
  });

  it("briques : regroupement χ², calibration exacte, suites", () => {
    expect(pearsonPooled([10, 10], [10, 10], 0)).toEqual({ stat: 0, df: 1 });
    expect(pearsonPooled([1, 1], [1, 1], 0)).toBeNull();
    const cal = calibrationTest(Array.from({ length: 30 }, (_, i) => ({ home: [1, 0, 0][i % 3], away: [0, 0, 1][i % 3], at: iso(i), implied: { p1: 1 / 3, pX: 1 / 3, p2: 1 / 3 } })))!;
    expect(cal.stat).toBeCloseTo(0);
    expect(poissonScoreTest(fair(2, 600))!.p).toBeGreaterThan(0.001);
    expect(runsTest(Array.from({ length: 5 }, (_, i) => ({ home: 1, away: 0, at: iso(i) })))).toBeNull();
  });

  it("ne modifie pas l'entrée", () => {
    const ms = fair(5, 300).reverse();
    const copy = JSON.stringify(ms);
    detectBias(ms);
    expect(JSON.stringify(ms)).toBe(copy);
  });
});
