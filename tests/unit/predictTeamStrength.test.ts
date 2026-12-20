import { describe, it, expect } from "vitest";
import { computeStrengths, eloMatchProb, strengthOf, updateStrength, type StrengthState } from "../../app/src/core/predictTeamStrength";
import type { MatchRow } from "../../app/src/core/types";

function match(round: number, home: string, away: string, hs: number, as: number): MatchRow {
  return {
    key: `m${round}`,
    source_id: "s",
    external_id: `${round}`,
    round,
    home_team: home,
    away_team: away,
    pair: `${home}|${away}`,
    status: "finished",
    home_score: hs,
    away_score: as,
    first_seen_at: "2026-01-01T00:00:00.000Z",
    updated_at: `2026-01-01T00:00:0${round % 10}.000Z`,
    methods: ["B"],
  };
}

describe("predictTeamStrength — Glicko-lite", () => {
  it("eloMatchProb : distribution normalisée et monotone en l'écart de rating", () => {
    const eq = eloMatchProb(1500, 1500);
    expect(eq.pHomeWin + eq.pDraw + eq.pAwayWin).toBeCloseTo(1, 10);
    // avantage domicile ⇒ pH > pA à rating égal
    expect(eq.pHomeWin).toBeGreaterThan(eq.pAwayWin);

    const strong = eloMatchProb(1800, 1400);
    const weak = eloMatchProb(1400, 1800);
    expect(strong.pHomeWin).toBeGreaterThan(eq.pHomeWin);
    expect(weak.pHomeWin).toBeLessThan(eq.pHomeWin);
    expect(weak.pAwayWin).toBeGreaterThan(weak.pHomeWin);
    expect(strong.pHomeWin + strong.pDraw + strong.pAwayWin).toBeCloseTo(1, 10);
  });

  it("une équipe qui gagne toujours finit mieux notée que celle qui perd toujours", () => {
    const games: MatchRow[] = [];
    // A bat B et C ; C perd contre tous ; B au milieu
    for (let r = 1; r <= 12; r++) {
      if (r % 2 === 1) games.push(match(r, "Alpha", "Charlie", 3, 0));
      else games.push(match(r, "Bravo", "Charlie", 2, 0));
    }
    for (let r = 13; r <= 20; r++) games.push(match(r, "Alpha", "Bravo", 2, 1));
    const st = computeStrengths(games);
    const a = strengthOf(st, "Alpha").rating;
    const b = strengthOf(st, "Bravo").rating;
    const c = strengthOf(st, "Charlie").rating;
    expect(a).toBeGreaterThan(b);
    expect(b).toBeGreaterThan(c);
  });

  it("le RD décroît avec les matchs joués (plancher respecté)", () => {
    const st: StrengthState = { ratings: {} };
    for (let r = 1; r <= 30; r++) updateStrength(st, match(r, "Alpha", "Bravo", 1, 0));
    expect(strengthOf(st, "Alpha").rd).toBeGreaterThanOrEqual(60);
    expect(strengthOf(st, "Alpha").rd).toBeLessThan(350);
  });

  it("ignore un match sans score (null-safe)", () => {
    const st: StrengthState = { ratings: {} };
    const m = match(1, "Alpha", "Bravo", 1, 0);
    delete m.home_score;
    updateStrength(st, m);
    expect(Object.keys(st.ratings)).toHaveLength(0);
  });

  it("équipe jamais vue ⇒ force par défaut", () => {
    const st: StrengthState = { ratings: {} };
    expect(strengthOf(st, "Inconnu").rating).toBe(1500);
    expect(strengthOf(st, "Inconnu").rd).toBe(350);
  });
});
