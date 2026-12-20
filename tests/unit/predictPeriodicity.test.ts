import { describe, expect, it } from "vitest";
import { assertNullExpected, scanRoundPeriodicity, type Outcome, type PlayedRound } from "../../app/src/core/predictPeriodicity";

/** PRNG déterministe pour générer des suites i.i.d. reproductibles. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const OUT: Outcome[] = ["H", "D", "A"];

function iidSeries(n: number, seed: number): PlayedRound[] {
  const r = rng(seed);
  // tirage non uniforme mais SANS dépendance au round (comme des cotes stables : ~45/27/28)
  const pick = (): Outcome => {
    const u = r();
    return u < 0.45 ? "H" : u < 0.72 ? "D" : "A";
  };
  return Array.from({ length: n }, (_, i) => ({ roundId: i + 1, outcome: pick() }));
}

describe("Test B — scanRoundPeriodicity", () => {
  it("suite i.i.d. N=5000 : verdict NULL_EXPECTED pour ≥95 % des graines", { timeout: 60_000 }, () => {
    let nulls = 0;
    const seeds = 20;
    // M=400 & kMax=16 ⇒ p-valeur plancher 1/401×15 ≈ 0.037 < α : une vraie structure SERAIT
    // détectable, donc un verdict NULL sur du bruit est significatif, pas un artefact de M trop petit.
    for (let s = 1; s <= seeds; s++) {
      const r = scanRoundPeriodicity(iidSeries(5000, s * 101 + 7), { M: 400, kMax: 16, seed: s });
      if (r.verdict === "NULL_EXPECTED") nulls++;
      assertNullExpected(r);
    }
    expect(nulls / seeds).toBeGreaterThanOrEqual(0.95);
  });

  it("suite biaisée (roundId%7===0 ⇒ H forcé) : STRUCTURE_DETECTED, p_corr<α, confirmé hors échantillon", { timeout: 60_000 }, () => {
    const r2 = rng(999);
    const played: PlayedRound[] = Array.from({ length: 1400 }, (_, i) => {
      const roundId = i + 1;
      const outcome: Outcome = roundId % 7 === 0 ? "H" : OUT[Math.floor(r2() * 3)];
      return { roundId, outcome };
    });
    const r = scanRoundPeriodicity(played, { M: 1000, alpha: 0.05, kMax: 16, seed: 1 });
    expect(r.verdict).toBe("STRUCTURE_DETECTED");
    expect(r.bestK).toBe(7);
    expect(r.pCorrBonferroni).toBeLessThan(0.05);
    expect(r.outOfSampleConfirmed).toBe(true);
  });

  it("échantillon trop court : NULL_EXPECTED bien formé, sans exception", () => {
    const r = scanRoundPeriodicity([{ roundId: 1, outcome: "H" }, { roundId: 2, outcome: "A" }]);
    expect(r.verdict).toBe("NULL_EXPECTED");
    expect(r.bestK).toBeNull();
    expect(r.candidatesScanned).toBeInstanceOf(Array);
  });

  it("la permutation ne mute pas l'entrée", () => {
    const played = iidSeries(200, 3);
    const before = played.map((p) => p.outcome).join("");
    scanRoundPeriodicity(played, { M: 50, seed: 5 });
    expect(played.map((p) => p.outcome).join("")).toBe(before);
  });
});
