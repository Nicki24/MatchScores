/**
 * Classement du moment (onglet Classement) : bet261 n'envoie pas de classement dans son API, l'appli ne
 * le lit que sur la page Classement. Ce classement lu était affiché tel quel, même plusieurs journées
 * (ou une saison) plus tard. Il est maintenant avancé avec les résultats collectés depuis.
 */
import { describe, expect, it } from "vitest";
import { currentSeason, liveTable, roundInterval } from "../../app/src/core/liveTable";
import type { MatchRow, StandingRow } from "../../app/src/core/types";

const MIN = 60_000;
const S1 = Date.parse("2026-12-22T06:00:00Z"); // début de saison
const iso = (ms: number) => new Date(ms).toISOString();
const TEAMS = ["Arsenal", "Brighton", "Chelsea", "Derby"];
/** Journée r (2 min d'écart) : Arsenal–Brighton et Chelsea–Derby, scores donnés. */
const round = (start: number, r: number, s: [number, number, number, number], status: MatchRow["status"] = "finished"): MatchRow[] => {
  const ko = iso(start + (r - 1) * 2 * MIN);
  const m = (i: number, home: string, away: string, hs: number, as: number): MatchRow => ({
    key: `${start}-${r}-${i}`,
    source_id: "bet261",
    external_id: `${start}-${r}-${i}`,
    league: "English League",
    round: r,
    home_team: home,
    away_team: away,
    pair: `${home}|${away}`.toLowerCase(),
    kickoff_at: ko,
    status,
    home_score: status === "finished" ? hs : undefined,
    away_score: status === "finished" ? as : undefined,
    first_seen_at: ko,
    updated_at: ko,
    methods: ["C"],
  });
  return [m(0, "Arsenal", "Brighton", s[0], s[1]), m(1, "Chelsea", "Derby", s[2], s[3])];
};
const snapshot = (r: number, at: number, pts: number[], opts: Partial<StandingRow> = {}): StandingRow[] =>
  TEAMS.map((team, i) => ({
    key: `bet261|English League||${r}|${team}`,
    source_id: "bet261",
    league: "English League",
    season: "",
    round: r,
    team,
    position: i + 1,
    points: pts[i],
    played: r,
    goals_for: 0,
    goals_against: 0,
    captured_at: iso(at),
    ...opts,
  }));
const pts = (t: ReturnType<typeof liveTable>) => Object.fromEntries(t.rows.map((r) => [r.team, r.points]));

describe("classement du moment", () => {
  it("mesure l'écart entre journées sur les coups d'envoi (2 min)", () => {
    expect(roundInterval([...round(S1, 1, [1, 0, 0, 0]), ...round(S1, 2, [1, 0, 0, 0]), ...round(S1, 5, [1, 0, 0, 0])])).toBe(2 * MIN);
  });

  it("sans classement lu : calculé avec les résultats de la saison, journée la plus récente", () => {
    const ms = [...round(S1, 1, [2, 0, 1, 1]), ...round(S1, 2, [0, 1, 3, 0])];
    const t = liveTable(ms, [], S1 + 10 * MIN);
    expect(t.round).toBe(2);
    expect(t.baseRound).toBe(0);
    expect(t.missingRounds).toEqual([]);
    expect(pts(t)).toEqual({ Arsenal: 3, Brighton: 3, Chelsea: 4, Derby: 1 });
    expect(t.rows[0].team).toBe("Chelsea");
  });

  it("ajoute au classement lu les résultats des journées jouées depuis", () => {
    const ms = [...round(S1, 3, [1, 0, 0, 0]), ...round(S1, 4, [0, 0, 2, 1]), ...round(S1, 5, [0, 3, 1, 1])];
    // Classement lu sur bet261 après la journée 3 (Arsenal 7, Brighton 4, Chelsea 3, Derby 2)
    const t = liveTable(ms, snapshot(3, S1 + 5 * MIN, [7, 4, 3, 2]), S1 + 10 * MIN);
    expect(t.baseRound).toBe(3);
    expect(t.round).toBe(5);
    expect(pts(t)).toEqual({ Arsenal: 8, Brighton: 8, Chelsea: 7, Derby: 3 });
    expect(t.rows.find((r) => r.team === "Arsenal")!.played).toBe(5);
    expect(t.missingRounds).toEqual([]);
    expect(t.goalsUnknown).toBe(true);
  });

  it("ignore un classement lu lors d'une saison précédente", () => {
    const S2 = S1 + 80 * MIN;
    // Classement final de la saison 1 (journée 38), lu juste avant la saison 2
    const old = snapshot(38, S2 - 1 * MIN, [80, 60, 40, 20]);
    const ms = [...round(S2, 1, [0, 2, 1, 0]), ...round(S2, 2, [1, 1, 0, 0])];
    const t = liveTable(ms, old, S2 + 5 * MIN);
    expect(t.baseRound).toBe(0);
    expect(t.round).toBe(2);
    expect(pts(t)).toEqual({ Arsenal: 1, Brighton: 4, Chelsea: 4, Derby: 1 });
  });

  it("sépare les saisons par le temps, même sans retour à la journée 1 (collecte coupée)", () => {
    const S2 = S1 + 80 * MIN;
    const ms = [...round(S1, 20, [5, 0, 5, 0]), ...round(S2, 25, [1, 0, 0, 1])];
    const { games } = currentSeason(ms, S2 + 60 * MIN);
    expect(new Set(games.map((g) => g.round))).toEqual(new Set([25]));
  });

  it("signale les journées sans résultat (collecte interrompue)", () => {
    const ms = [...round(S1, 1, [1, 0, 1, 0]), ...round(S1, 2, [1, 0, 1, 0]), ...round(S1, 4, [1, 0, 1, 0]), round(S1, 5, [1, 0, 1, 0])[0]];
    const t = liveTable(ms, [], S1 + 20 * MIN);
    expect(t.missingRounds).toEqual([3, 5]);
  });

  it("ne compte jamais un résultat avant le coup d'envoi de son match", () => {
    const ms = [...round(S1, 1, [1, 0, 1, 0]), ...round(S1, 2, [0, 1, 0, 1])];
    const t = liveTable(ms, [], S1 + 1 * MIN); // journée 2 à S1 + 2 min
    expect(t.round).toBe(1);
    expect(pts(t)).toEqual({ Arsenal: 3, Brighton: 0, Chelsea: 3, Derby: 0 });
  });

  it("garde l'ordre exact de bet261 quand le classement lu est à jour", () => {
    const ms = round(S1, 2, [1, 1, 0, 0]);
    // Même points : bet261 départage autrement (ordre lu conservé)
    const snap = snapshot(2, S1 + 3 * MIN, [4, 4, 4, 4]).map((r, i) => ({ ...r, position: 4 - i }));
    const t = liveTable(ms, snap, S1 + 3 * MIN);
    expect(t.rows.map((r) => r.team)).toEqual(["Derby", "Chelsea", "Brighton", "Arsenal"]);
  });
});
