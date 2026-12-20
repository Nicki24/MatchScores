import { describe, expect, it } from "vitest";
import { bet261InstanceBase, buildPlayoutUrls, playoutUrl, unresolvedPlayoutRounds } from "../../app/src/core/replayPlan";
import type { MatchRow } from "../../app/src/core/types";

const HOST = "https://hg-event-api-prod.sporty-tech.net/api/instantleagues";
const T0 = Date.parse("2026-12-20T16:00:00.000Z");

function match(p: Partial<MatchRow> & { key: string; round: number; status: MatchRow["status"] }): MatchRow {
  return {
    source_id: "bet261",
    external_id: p.key,
    home_team: "A",
    away_team: "B",
    pair: "a|b",
    first_seen_at: "2026-12-20T15:00:00.000Z",
    updated_at: "2026-12-20T15:59:00.000Z",
    methods: ["C"],
    ...p,
  };
}

describe("bet261InstanceBase", () => {
  it("déduit la base d'instance depuis une URL de liste ou de round", () => {
    expect(bet261InstanceBase([`${HOST}/8035/matches`])).toBe(`${HOST}/8035/`);
    expect(bet261InstanceBase([`${HOST}/8035/round/32`])).toBe(`${HOST}/8035/`);
    expect(bet261InstanceBase([`${HOST}/8035/round/32/playout?x=1`])).toBe(`${HOST}/8035/`);
  });
  it("ignore les URLs hors bet261", () => {
    expect(bet261InstanceBase(["https://bet261.mg/config.json", "https://x.y/api/other/8035/matches"])).toBeNull();
    expect(bet261InstanceBase([])).toBeNull();
  });
});

describe("playoutUrl", () => {
  it("construit l'URL de playout", () => {
    expect(playoutUrl(`${HOST}/8035/`, 31)).toBe(`${HOST}/8035/round/31/playout`);
  });
});

describe("unresolvedPlayoutRounds", () => {
  it("cible les journées jouées (dépassées par la journée ouverte) non terminées, récentes d'abord", () => {
    const rows: MatchRow[] = [
      // Journée ouverte 32 : coup d'envoi futur ⇒ PAS de playout
      match({ key: "o1", round: 32, status: "scheduled", kickoff_at: "2026-12-20T16:19:00.000Z" }),
      // Journées 31, 30 : programmées, non terminées, dépassées par 32 ⇒ à résoudre
      match({ key: "a31", round: 31, status: "scheduled" }),
      match({ key: "a30", round: 30, status: "scheduled" }),
      // Journée 29 : déjà terminée ⇒ exclue
      match({ key: "f29", round: 29, status: "finished", home_score: 1, away_score: 0 }),
    ];
    expect(unresolvedPlayoutRounds(rows, T0)).toEqual([31, 30]);
  });

  it("cible une journée au coup d'envoi déjà passé même sans journée ouverte plus récente", () => {
    const rows: MatchRow[] = [match({ key: "s", round: 40, status: "scheduled", kickoff_at: "2026-12-20T15:58:00.000Z" })];
    expect(unresolvedPlayoutRounds(rows, T0)).toEqual([40]);
  });

  it("n'inclut pas la journée ouverte ni une journée future non commencée", () => {
    const rows: MatchRow[] = [
      match({ key: "open", round: 32, status: "scheduled", kickoff_at: "2026-12-20T16:19:00.000Z" }),
      match({ key: "later", round: 33, status: "scheduled", kickoff_at: "2026-12-20T16:21:00.000Z" }),
    ];
    expect(unresolvedPlayoutRounds(rows, T0)).toEqual([]);
  });

  it("borne le nombre de journées", () => {
    const rows: MatchRow[] = [];
    for (let r = 1; r <= 20; r++) rows.push(match({ key: `r${r}`, round: r, status: "scheduled" }));
    rows.push(match({ key: "open", round: 21, status: "scheduled", kickoff_at: "2026-12-20T16:19:00.000Z" }));
    const res = unresolvedPlayoutRounds(rows, T0, 6);
    expect(res).toHaveLength(6);
    expect(res).toEqual([20, 19, 18, 17, 16, 15]); // les plus récentes d'abord
  });
});

describe("buildPlayoutUrls", () => {
  it("compose base + journées non résolues, vide si pas de base bet261", () => {
    const rows: MatchRow[] = [
      match({ key: "open", round: 32, status: "scheduled", kickoff_at: "2026-12-20T16:19:00.000Z" }),
      match({ key: "a31", round: 31, status: "scheduled" }),
    ];
    expect(buildPlayoutUrls(rows, [`${HOST}/8035/matches`], T0)).toEqual([`${HOST}/8035/round/31/playout`]);
    expect(buildPlayoutUrls(rows, ["https://autre.site/x"], T0)).toEqual([]);
  });
});
