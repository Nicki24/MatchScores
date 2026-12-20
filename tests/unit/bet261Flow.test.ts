/**
 * Flux réel bet261 de bout en bout : vraies formes de réponses (relevé 20/12) ingérées dans la base,
 * puis sélection des pronos et planification des playouts. Ce test aurait attrapé la régression où
 * l'adaptateur dédié ne lisait pas {rounds:[…]} / {round:{…}} (journées figées dans l'onglet Pronos).
 */
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { applyBatch, ensureSources, ingestCapture, MatchScoresDB, pruneStorage } from "../../app/src/core/store";
import { nextRoundUpcoming } from "../../app/src/core/upcoming";
import { buildPlayoutUrls } from "../../app/src/core/replayPlan";

const API = "https://hg-event-api-prod.sporty-tech.net/api/instantleagues";
const SENTINEL = "0001-01-01T00:00:00Z";
const T0 = Date.parse("2026-12-20T14:10:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();

/** Match tel que servi par l'API (heure sentinelle au niveau du match). */
const apiMatch = (id: number, round: number, home: string, away: string, o: [number, number, number]) => ({
  id,
  entryPointId: 8035,
  round: String(round),
  name: `${home} vs ${away}`,
  homeTeam: { name: home, points: 0, position: 0 },
  awayTeam: { name: away, points: 0, position: 0 },
  expectedStart: SENTINEL,
  eventBetTypes: [{ id: 1, name: "1X2", eventBetTypeItems: [{ shortName: "1", odds: o[0] }, { shortName: "X", odds: o[1] }, { shortName: "2", odds: o[2] }] }],
});

let db: MatchScoresDB;
let n = 0;
beforeEach(async () => {
  db = new MatchScoresDB(`flow-${n++}`);
  await ensureSources(db);
});
const ingest = (url: string, body: unknown, ms: number) =>
  ingestCapture(db, { source_id: "bet261", kind: "xhr", url, payload: JSON.stringify(body), captured_at: iso(ms) });
const all = () => db.matches.where("source_id").equals("bet261").toArray();

describe("flux bet261 réel", () => {
  it("lit /{id}/matches {rounds:[…]} : matchs, cotes, heure de la journée", async () => {
    const ko = T0 + 90_000;
    const r = await ingest(`${API}/8035/matches`, { rounds: [{ expectedStart: iso(ko).replace(".000", ""), expectedEnd: SENTINEL, roundNumber: 34, matches: [apiMatch(1, 34, "Everton", "Liverpool", [3.69, 3.6, 1.95]), apiMatch(2, 34, "Leeds", "Spurs", [2.5, 3.3, 2.8])] }] }, T0);
    expect(r.error).toBeUndefined();
    expect(r.matches).toBe(2);
    expect(r.odds).toBe(6);
    const rows = await all();
    expect(rows.map((m) => [m.round, m.kickoff_at])).toEqual([
      [34, iso(ko)],
      [34, iso(ko)],
    ]);
  });

  it("lit /round/{N} {round:{…}} (roundNumber 0 : journée lue sur le match) et l'info seule sans erreur", async () => {
    const ko = T0 + 60_000;
    const r = await ingest(`${API}/round/32`, { round: { expectedStart: iso(ko), expectedEnd: SENTINEL, roundNumber: 0, matches: [apiMatch(10, 32, "Leeds", "A. Villa", [4.78, 3.92, 1.68])] } }, T0);
    expect(r.error).toBeUndefined();
    expect((await all())[0]).toMatchObject({ round: 32, kickoff_at: iso(ko), home_team: "Leeds" });
    const info = await ingest(`${API}/round/2`, { round: { expectedStart: iso(ko), expectedEnd: SENTINEL, roundNumber: 33, id: 2, eventCategoryId: 8035 } }, T0 + 1000);
    expect(info.error).toBeUndefined();
    expect(info.matches).toBe(0);
  });

  it("les pronos suivent la journée ouverte quand bet261 avance (plus de journée figée)", async () => {
    // Journée 33 ouverte, puis 34 ouverte 2 min plus tard
    await ingest(`${API}/round/33`, { round: { expectedStart: iso(T0 + 60_000), roundNumber: 0, matches: [apiMatch(20, 33, "Manchester Blue", "Brighton", [1.35, 5.82, 6.84])] } }, T0);
    expect(nextRoundUpcoming(await all(), T0).map((m) => m.home_team)).toEqual(["Manchester Blue"]);
    await ingest(`${API}/round/34`, { round: { expectedStart: iso(T0 + 180_000), roundNumber: 0, matches: [apiMatch(30, 34, "Liverpool", "Spurs", [1.36, 5.54, 7.01])] } }, T0 + 120_000);
    expect(nextRoundUpcoming(await all(), T0 + 120_000).map((m) => m.home_team)).toEqual(["Liverpool"]);
  });

  it("le playout termine le match connu sans écraser noms ni couple, puis n'est plus redemandé", async () => {
    await ingest(`${API}/round/33`, { round: { expectedStart: iso(T0 + 60_000), roundNumber: 0, matches: [apiMatch(20, 33, "Manchester Blue", "Brighton", [1.35, 5.82, 6.84])] } }, T0);
    const after = T0 + 2 * 60_000;
    expect(buildPlayoutUrls(await all(), [`${API}/8035/matches`], after)).toEqual([`${API}/round/33/playout`]);
    await ingest(`${API}/round/33/playout`, { matches: [{ id: 20, entryPointId: 8035, goals: [{ minute: 30, homeScore: 1, awayScore: 0 }, { minute: 80, homeScore: 2, awayScore: 1 }], expectedStart: SENTINEL }] }, after);
    const [m] = await all();
    expect(m).toMatchObject({ status: "finished", home_score: 2, away_score: 1, home_team: "Manchester Blue", away_team: "Brighton", pair: "manchesterblue|brighton" });
    expect(buildPlayoutUrls(await all(), [`${API}/8035/matches`], after + 1000)).toEqual([]);
  });

  it("un playout de matchs jamais listés ne crée pas de lignes anonymes", async () => {
    await ingest(`${API}/round/12/playout`, { matches: [{ id: 999, goals: [{ minute: 5, homeScore: 1, awayScore: 0 }], expectedStart: SENTINEL }] }, T0);
    expect(await all()).toHaveLength(0);
  });

  it("l'heure fournie par l'API corrige une heure déduite du texte affiché", async () => {
    const domKo = iso(T0 + 14 * 60_000); // heure « 17:24 » fantôme lue dans le texte
    const apiKo = iso(T0 + 60_000);
    await applyBatch(db, "bet261", { matches: [{ external_id: "t1", home_team: "Liverpool", away_team: "Spurs", kickoff_at: domKo, status: "scheduled" }], odds: [], standings: [] }, "D", iso(T0));
    await applyBatch(db, "bet261", { matches: [{ external_id: "30", round: 34, home_team: "Liverpool", away_team: "Spurs", kickoff_at: apiKo, status: "scheduled" }], odds: [], standings: [] }, "C", iso(T0 + 1000));
    const rows = await all();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kickoff_at: apiKo, round: 34 });
  });

  it("le ménage périodique retire les lignes anonymes héritées et leurs alias", async () => {
    await db.matches.put({ key: "bet261|junk", source_id: "bet261", external_id: "junk", round: 12, home_team: "", away_team: "", pair: "|", status: "finished", home_score: 1, away_score: 0, first_seen_at: iso(T0), updated_at: iso(T0), methods: ["C"] });
    await db.aliases.put({ alias: "bet261|junk", key: "bet261|junk" });
    await ingest(`${API}/round/33`, { round: { expectedStart: iso(T0 + 60_000), roundNumber: 0, matches: [apiMatch(20, 33, "Fulham", "Everton", [1.81, 3.59, 4.37])] } }, T0);
    await pruneStorage(db);
    expect((await all()).map((m) => m.home_team)).toEqual(["Fulham"]);
    expect(await db.aliases.get("bet261|junk")).toBeUndefined();
    expect(await db.aliases.get("bet261|20")).toBeDefined();
  });
});
