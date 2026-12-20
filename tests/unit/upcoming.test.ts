import { describe, expect, it } from "vitest";
import { nextRoundUpcoming } from "../../app/src/core/upcoming";
import type { MatchRow } from "../../app/src/core/types";

const T0 = Date.parse("2026-12-20T16:00:00.000Z"); // « maintenant » de référence

function match(p: Partial<MatchRow> & { key: string; home_team: string; away_team: string }): MatchRow {
  return {
    source_id: "bet261",
    external_id: p.key,
    round: p.round,
    pair: `${p.home_team}|${p.away_team}`,
    status: "scheduled",
    first_seen_at: "2026-12-20T15:00:00.000Z",
    updated_at: "2026-12-20T15:59:00.000Z",
    methods: ["B"],
    ...p,
  };
}

describe("nextRoundUpcoming — n'afficher que la prochaine journée (comme bet261)", () => {
  it("écarte une seconde journée à venir ⇒ pas d'équipe en double", () => {
    const ko32 = "2026-12-20T16:19:00.000Z"; // journée imminente (ce que bet261 ouvre)
    const ko33 = "2026-12-20T16:21:00.000Z"; // journée suivante, déjà listée par l'API
    const rows: MatchRow[] = [
      // Journée 32 (la bonne)
      match({ key: "a", round: 32, home_team: "London Reds", away_team: "West Ham", kickoff_at: ko32 }),
      match({ key: "b", round: 32, home_team: "Liverpool", away_team: "A. Villa", kickoff_at: ko32 }),
      match({ key: "c", round: 32, home_team: "Manchester Blue", away_team: "Brentford", kickoff_at: ko32 }),
      // Journée 33 (ne doit PAS apparaître : fait réapparaître London Reds et Manchester Blue)
      match({ key: "d", round: 33, home_team: "London Reds", away_team: "Sunderland", kickoff_at: ko33 }),
      match({ key: "e", round: 33, home_team: "Manchester Blue", away_team: "Brighton", kickoff_at: ko33 }),
    ];
    const res = nextRoundUpcoming(rows, T0);
    expect(res.map((m) => m.key).sort()).toEqual(["a", "b", "c"]);
    // chaque équipe une seule fois
    const teams = res.flatMap((m) => [m.home_team, m.away_team]);
    expect(new Set(teams).size).toBe(teams.length);
  });

  it("écarte une journée déjà commencée (coup d'envoi passé) laissée en scheduled faute de playout", () => {
    const past = "2026-12-20T15:58:00.000Z"; // < maintenant
    const next = "2026-12-20T16:19:00.000Z";
    const rows: MatchRow[] = [
      match({ key: "old", round: 31, home_team: "Leeds", away_team: "London Blues", kickoff_at: past }),
      match({ key: "new", round: 32, home_team: "London Reds", away_team: "West Ham", kickoff_at: next }),
    ];
    expect(nextRoundUpcoming(rows, T0).map((m) => m.key)).toEqual(["new"]);
  });

  it("ignore les matchs terminés/en direct", () => {
    const next = "2026-12-20T16:19:00.000Z";
    const rows: MatchRow[] = [
      match({ key: "fin", round: 32, home_team: "A", away_team: "B", kickoff_at: next, status: "finished", home_score: 1, away_score: 0 }),
      match({ key: "live", round: 32, home_team: "C", away_team: "D", kickoff_at: next, status: "live" }),
      match({ key: "sch", round: 32, home_team: "E", away_team: "F", kickoff_at: next }),
    ];
    expect(nextRoundUpcoming(rows, T0).map((m) => m.key)).toEqual(["sch"]);
  });

  it("repli fraîcheur pour une source sans heure ni journée (texte/DOM flou)", () => {
    const rows: MatchRow[] = [
      match({ key: "fresh", home_team: "A", away_team: "B", updated_at: "2026-12-20T15:55:00.000Z" }), // récent
      match({ key: "stale", home_team: "C", away_team: "D", updated_at: "2026-12-20T15:30:00.000Z" }), // > 20 min
    ];
    expect(nextRoundUpcoming(rows, T0).map((m) => m.key)).toEqual(["fresh"]);
  });

  it("aucune journée à venir ⇒ liste vide (pas d'anciens matchs)", () => {
    const rows: MatchRow[] = [match({ key: "old", round: 30, home_team: "A", away_team: "B", kickoff_at: "2026-12-20T15:40:00.000Z" })];
    expect(nextRoundUpcoming(rows, T0)).toEqual([]);
  });

  it("l'API prime : une journée fantôme déduite du texte affiché (heure fausse) n'est pas montrée", () => {
    const rows: MatchRow[] = [
      // lue dans le texte affiché avec une heure fausse mais plus proche
      match({ key: "dom", home_team: "Liverpool", away_team: "Leeds", kickoff_at: "2026-12-20T16:01:00.000Z", methods: ["D"] }),
      // journée réellement ouverte, fournie par l'API
      match({ key: "api1", round: 34, home_team: "Liverpool", away_team: "Spurs", kickoff_at: "2026-12-20T16:02:00.000Z", methods: ["C"] }),
      match({ key: "api2", round: 34, home_team: "Manchester Blue", away_team: "Brighton", kickoff_at: "2026-12-20T16:02:00.000Z", methods: ["C"] }),
    ];
    expect(nextRoundUpcoming(rows, T0).map((m) => m.key).sort()).toEqual(["api1", "api2"]);
  });

  it("sans donnée API, le texte affiché reste utilisé (repli)", () => {
    const rows: MatchRow[] = [match({ key: "dom", round: 7, home_team: "A", away_team: "B", kickoff_at: "2026-12-20T16:05:00.000Z", methods: ["D"] })];
    expect(nextRoundUpcoming(rows, T0).map((m) => m.key)).toEqual(["dom"]);
  });
});
