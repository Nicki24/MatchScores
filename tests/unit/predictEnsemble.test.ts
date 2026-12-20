import { describe, it, expect } from "vitest";
import { applyEnsemble, buildPredictorSignals, fitBlendWeights, predictNextMatch, type PredictorSignals } from "../../app/src/core/predictEnsemble";
import type { MatchRow, OddsRow } from "../../app/src/core/types";

/** PRNG déterministe (mulberry32) pour des fixtures reproductibles. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TEAMS = ["Ajax", "Blues", "Cobras", "Derby", "Eagles", "Foxes"];

/**
 * Jeu synthétique : chaque match a une loi d'issue propre (hétérogène), et les cotes 1X2
 * reflètent EXACTEMENT cette loi (fair, 1/p). Les cotes sont donc l'oracle ; Elo et Markov,
 * qui ne captent pas la variation par match, sont structurellement moins calibrés.
 */
function synthDataset(n: number, seed = 42): { history: MatchRow[]; oddsByKey: Map<string, OddsRow[]> } {
  const rnd = mulberry32(seed);
  const history: MatchRow[] = [];
  const oddsByKey = new Map<string, OddsRow[]>();
  for (let r = 1; r <= n; r++) {
    const pH = 0.25 + rnd() * 0.4; // 0.25..0.65
    const pA = 0.1 + rnd() * 0.3; // 0.1..0.4
    const pD = Math.max(0.05, 1 - pH - pA);
    const s = pH + pD + pA;
    const probs = [pH / s, pD / s, pA / s];
    // tirage de l'issue selon la loi vraie
    const u = rnd();
    const outcome = u < probs[0] ? 0 : u < probs[0] + probs[1] ? 1 : 2;
    const home = TEAMS[r % TEAMS.length];
    const away = TEAMS[(r * 3 + 1) % TEAMS.length];
    const homeTeam = home === away ? TEAMS[(r + 2) % TEAMS.length] : home;
    const hs = outcome === 0 ? 2 : outcome === 1 ? 1 : 0;
    const as = outcome === 0 ? 0 : outcome === 1 ? 1 : 2;
    const key = `r${r}`;
    history.push({
      key,
      source_id: "s",
      external_id: `${r}`,
      round: r,
      home_team: homeTeam,
      away_team: away,
      pair: `${homeTeam}|${away}`,
      status: "finished",
      home_score: hs,
      away_score: as,
      first_seen_at: "2026-01-01T00:00:00.000Z",
      updated_at: `2026-01-01T00:00:00.${String(r).padStart(3, "0")}Z`,
      methods: ["B"],
    });
    oddsByKey.set(key, [
      { match_key: key, market: "1X2", selection: "1", value: 1 / probs[0], captured_at: "2026-01-01T00:00:00.000Z", method: "B" },
      { match_key: key, market: "1X2", selection: "X", value: 1 / probs[1], captured_at: "2026-01-01T00:00:00.000Z", method: "B" },
      { match_key: key, market: "1X2", selection: "2", value: 1 / probs[2], captured_at: "2026-01-01T00:00:00.000Z", method: "B" },
    ]);
  }
  return { history, oddsByKey };
}

describe("predictEnsemble — fusion calibrée", () => {
  it("applyEnsemble : normalisé, et uniforme si aucun signal", () => {
    const sig: PredictorSignals = {
      odds: { pHomeWin: 0.5, pDraw: 0.3, pAwayWin: 0.2 },
      poisson: null,
      elo: { pHomeWin: 0.4, pDraw: 0.3, pAwayWin: 0.3 },
      markov: null,
    };
    const t = applyEnsemble(sig, { odds: 0.7, poisson: 0.1, elo: 0.1, markov: 0.1 });
    expect(t.pHomeWin + t.pDraw + t.pAwayWin).toBeCloseTo(1, 10);
    // odds domine ⇒ proche de odds
    expect(t.pHomeWin).toBeGreaterThan(0.45);

    const none = applyEnsemble({ odds: null, poisson: null, elo: null, markov: null }, { odds: 1, poisson: 1, elo: 1, markov: 1 });
    expect(none.pHomeWin).toBeCloseTo(1 / 3, 10);
    expect(none.pDraw).toBeCloseTo(1 / 3, 10);
  });

  it("fitBlendWeights : poids simplexe (≥0, somme=1) et cotes dominantes sur données calibrées", () => {
    const { history, oddsByKey } = synthDataset(70);
    const oddsOf = (k: string) => oddsByKey.get(k) ?? [];
    const { weights } = fitBlendWeights(history, oddsOf, { walkForward: true, lambda: 0.01 });
    const sum = weights.odds + weights.poisson + weights.elo + weights.markov;
    expect(sum).toBeCloseTo(1, 6);
    for (const k of ["odds", "poisson", "elo", "markov"] as const) expect(weights[k]).toBeGreaterThanOrEqual(0);
    // l'oracle doit l'emporter sur les signaux non calibrés
    expect(weights.odds).toBeGreaterThan(weights.elo);
    expect(weights.odds).toBeGreaterThan(weights.markov);
  });

  it("fitBlendWeights : retombe sur l'uniforme si historique trop court", () => {
    const { history, oddsByKey } = synthDataset(10);
    const { weights } = fitBlendWeights(history, (k) => oddsByKey.get(k) ?? []);
    expect(weights).toEqual({ odds: 0.25, poisson: 0.25, elo: 0.25, markov: 0.25 });
  });

  it("buildPredictorSignals : odds présent, elo présent, triple normalisé", () => {
    const { history, oddsByKey } = synthDataset(40);
    const next = history[20];
    const sig = buildPredictorSignals(next, history.slice(0, 20), (k) => oddsByKey.get(k) ?? []);
    expect(sig.odds).not.toBeNull();
    expect(sig.odds!.pHomeWin + sig.odds!.pDraw + sig.odds!.pAwayWin).toBeCloseTo(1, 6);
    expect(sig.elo).not.toBeNull();
    expect(sig.poisson).toBeNull(); // pas de marché CS dans ce jeu
  });

  it("predictNextMatch : renvoie un triple normalisé pour le prochain match non terminé", () => {
    const { history, oddsByKey } = synthDataset(60);
    const nextKey = "next";
    const pending: MatchRow = {
      key: nextKey,
      source_id: "s",
      external_id: "next",
      round: 61,
      home_team: "Ajax",
      away_team: "Blues",
      pair: "Ajax|Blues",
      status: "scheduled",
      first_seen_at: "2026-01-02T00:00:00.000Z",
      updated_at: "2026-01-02T00:00:00.000Z",
      methods: ["B"],
    };
    oddsByKey.set(nextKey, [
      { match_key: nextKey, market: "1X2", selection: "1", value: 2.0, captured_at: "2026-01-02T00:00:00.000Z", method: "B" },
      { match_key: nextKey, market: "1X2", selection: "X", value: 3.6, captured_at: "2026-01-02T00:00:00.000Z", method: "B" },
      { match_key: nextKey, market: "1X2", selection: "2", value: 4.0, captured_at: "2026-01-02T00:00:00.000Z", method: "B" },
    ]);
    const t = predictNextMatch([...history, pending], (k) => oddsByKey.get(k) ?? [], nextKey);
    expect(t.pHomeWin + t.pDraw + t.pAwayWin).toBeCloseTo(1, 6);
    expect(t.pHomeWin).toBeGreaterThan(0);
    expect(t.pAwayWin).toBeGreaterThan(0);
  });

  it("predictNextMatch : uniforme si aucun match à prédire", () => {
    const { history, oddsByKey } = synthDataset(5);
    const t = predictNextMatch(history, (k) => oddsByKey.get(k) ?? []);
    expect(t.pHomeWin).toBeCloseTo(1 / 3, 10);
  });
});
