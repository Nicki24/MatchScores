import { describe, expect, it } from "vitest";
import { currentAndNextRound, nextRoundUpcoming } from "../../app/src/core/upcoming";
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

describe("currentAndNextRound — onglet Matchs", () => {
  const at = (min: number) => new Date(T0 + min * 60_000).toISOString();
  it("une journée déjà jouée, restée « scheduled » et relue à l'instant, n'est plus affichée", () => {
    const rows: MatchRow[] = [
      // Journée 20 jouée il y a 10 min, résultat jamais rattaché, relue sur la page il y a 30 s
      match({ key: "old", round: 20, home_team: "London Reds", away_team: "Leeds", kickoff_at: at(-10), updated_at: at(-0.5) }),
      match({ key: "oldlive", round: 20, home_team: "Spurs", away_team: "Brighton", kickoff_at: at(-10), status: "live", updated_at: at(-0.5) }),
      // Journée 25 : prochaine journée ouverte
      match({ key: "next", round: 25, home_team: "Liverpool", away_team: "A. Villa", kickoff_at: at(1) }),
    ];
    expect(currentAndNextRound(rows, T0).map((m) => m.key)).toEqual(["next"]);
  });

  it("garde la journée en cours (< 3 min) avant la prochaine, sans journée plus ancienne", () => {
    const rows: MatchRow[] = [
      match({ key: "prev", round: 23, home_team: "Everton", away_team: "Wolves", kickoff_at: at(-2.5) }),
      match({ key: "cur", round: 24, home_team: "Spurs", away_team: "Brighton", kickoff_at: at(-0.5), status: "live", home_score: 1, away_score: 0 }),
      match({ key: "next", round: 25, home_team: "Liverpool", away_team: "A. Villa", kickoff_at: at(1.5) }),
    ];
    expect(currentAndNextRound(rows, T0).map((m) => m.key)).toEqual(["cur", "next"]);
  });

  it("une journée terminée disparaît dès son résultat", () => {
    const rows: MatchRow[] = [
      match({ key: "done", round: 24, home_team: "Spurs", away_team: "Brighton", kickoff_at: at(-0.5), status: "finished", home_score: 1, away_score: 0 }),
      match({ key: "next", round: 25, home_team: "Liverpool", away_team: "A. Villa", kickoff_at: at(1.5) }),
    ];
    expect(currentAndNextRound(rows, T0).map((m) => m.key)).toEqual(["next"]);
  });
});
