/**
 * Flux réel bet261 de bout en bout : vraies formes de réponses (relevé 20/12) ingérées dans la base,
 * puis sélection des pronos et planification des playouts. Ce test aurait attrapé la régression où
 * l'adaptateur dédié ne lisait pas {rounds:[…]} / {round:{…}} (journées figées dans l'onglet Pronos).
 */
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { applyBatch, BET261_ODDS_REPAIR, ensureSources, getSetting, ingestCapture, MatchScoresDB, pruneStorage, repairBet261Odds } from "../../app/src/core/store";
import { marketsOf } from "../../app/src/core/analysis";
import { REAL_BET_TYPES } from "./fixtures/bet261BetTypes";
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
    expect(buildPlayoutUrls(await all(), [`${API}/8035/matches`, `${API}/round/33?eventCategoryId=182160&getNext=false`], after)).toEqual([`${API}/round/33/playout?eventCategoryId=182160&parentEventCategoryId=8035`]);
    await ingest(`${API}/round/33/playout`, { matches: [{ id: 20, entryPointId: 8035, goals: [{ minute: 30, homeScore: 1, awayScore: 0 }, { minute: 80, homeScore: 2, awayScore: 1 }], expectedStart: SENTINEL }] }, after);
    const [m] = await all();
    expect(m).toMatchObject({ status: "finished", home_score: 2, away_score: 1, home_team: "Manchester Blue", away_team: "Brighton", pair: "manchesterblue|brighton" });
    expect(buildPlayoutUrls(await all(), [`${API}/8035/matches`, `${API}/round/33?eventCategoryId=182160&getNext=false`], after + 1000)).toEqual([]);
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

  it("répare les cotes API polluées déjà stockées (relecture des captures), garde les cotes écran (D)", async () => {
    const ko = T0 + 90_000;
    const match = { ...apiMatch(7, 34, "Everton", "Liverpool", [3.69, 3.61, 1.95]), eventBetTypes: REAL_BET_TYPES() };
    await ingest(`${API}/8035/matches`, { rounds: [{ expectedStart: iso(ko), roundNumber: 34, matches: [match] }] }, T0);
    const [m] = await all();
    // Lignes héritées de l'ancien classement : FTTS / mi-temps / HT/FT rangés dans 1X2
    const at = iso(T0);
    await db.odds.bulkAdd([
      { match_key: m.key, market: "1X2", selection: "1", value: 2.2, captured_at: at, method: "C" },
      { match_key: m.key, market: "1X2", selection: "X", value: 2.05, captured_at: at, method: "C" },
      { match_key: m.key, market: "1X2", selection: "1/X", value: 15, captured_at: at, method: "C" },
      { match_key: m.key, market: "1X2", selection: "X et aucun but", value: 14, captured_at: at, method: "C" },
      { match_key: m.key, market: "CS", selection: "1:15", value: 4.1, captured_at: at, method: "C" },
      { match_key: m.key, market: "1X2", selection: "1", value: 3.7, captured_at: iso(T0 - 5000), method: "D" },
    ]);
    await repairBet261Odds(db);
    const rows = await db.odds.where("match_key").equals(m.key).toArray();
    const api = rows.filter((r) => r.method === "C");
    expect(api.filter((r) => r.market === "1X2").map((r) => `${r.selection}=${r.value}`)).toEqual(["1=3.69", "X=3.61", "2=1.95"]);
    expect(api.some((r) => r.selection === "1/X" || r.selection === "1:15" || r.selection === "X et aucun but")).toBe(false);
    expect(rows.filter((r) => r.method === "D")).toHaveLength(1);
    expect(await getSetting(db, BET261_ODDS_REPAIR, false)).toBe(true);
    const main = marketsOf(rows).find((x) => x.market === "1X2")!;
    expect(main.selections.map((x) => x.selection)).toEqual(["1", "X", "2"]);
    // Une seule fois : une ligne ajoutée ensuite n'est plus touchée
    await db.odds.add({ match_key: m.key, market: "1X2", selection: "1", value: 9, captured_at: iso(T0 + 1000), method: "C" });
    await repairBet261Odds(db);
    expect(await db.odds.where("match_key").equals(m.key).filter((r) => r.value === 9).count()).toBe(1);
  });
});

describe("marketsOf : issues hors marché écartées", () => {
  it("ignore « 1/X », « X et aucun but » dans 1X2 et « 1:15 » dans CS", () => {
    const r = (market: string, selection: string, value: number) => ({ match_key: "k", market, selection, value, captured_at: iso(T0), method: "C" as const });
    const ms = marketsOf([r("1X2", "1", 2), r("1X2", "X", 3.4), r("1X2", "2", 3.6), r("1X2", "1/X", 15), r("1X2", "X et aucun but", 14), r("CS", "1:0", 7), r("CS", "1:15", 4)]);
    const main = ms.find((x) => x.market === "1X2")!;
    expect(main.selections.map((x) => x.selection)).toEqual(["1", "X", "2"]);
    expect(main.selections.reduce((a, x) => a + x.probability, 0)).toBeCloseTo(1);
    expect(main.selections[0].probability).toBeGreaterThan(0.4);
    expect(ms.find((x) => x.market === "CS")!.selections.map((x) => x.selection)).toEqual(["1:0"]);
  });
});

describe("classement officiel bet261 (/{instance}/ranking)", () => {
  const rankingBody = (played: number, order: [string, number][]) =>
    ({ teams: order.map(([name, points], i) => ({ name, points, position: i + 1, history: [], won: Math.floor(points / 3), draw: points % 3, lost: played - Math.floor(points / 3) - (points % 3) })) });
  const playRound = async (r: number, ko: number, goals: [number, number][]) => {
    const pairs = [["Everton", "Liverpool"], ["Leeds", "Spurs"]];
    await ingest(`${API}/round/${r}`, { round: { expectedStart: iso(ko), roundNumber: 0, matches: pairs.map(([h, a], i) => apiMatch(r * 10 + i, r, h, a, [2, 3, 4])) } }, ko - 60_000);
    await ingest(`${API}/round/${r}/playout`, { matches: pairs.map((_, i) => ({ id: r * 10 + i, entryPointId: 8035, goals: goals[i][0] + goals[i][1] ? [{ minute: 50, homeScore: goals[i][0], awayScore: goals[i][1] }] : [], expectedStart: SENTINEL })) }, ko);
  };

  it("affiche le classement de bet261 tel quel (ordre et points), pas un classement recalculé", async () => {
    const { liveTable } = await import("../../app/src/core/liveTable");
    await playRound(5, T0, [[1, 0], [0, 0]]);
    // Classement officiel après la journée 5 (saison commencée avant la collecte)
    await ingest(`${API}/8035/ranking`, rankingBody(5, [["Spurs", 11], ["Liverpool", 10], ["Leeds", 7], ["Everton", 6]]), T0 + 20_000);
    const t = liveTable(await all(), await db.standings.toArray(), T0 + 30_000);
    expect(t.baseRound).toBe(5);
    expect(t.round).toBe(5);
    expect(t.rows.map((r) => [r.team, r.points])).toEqual([["Spurs", 11], ["Liverpool", 10], ["Leeds", 7], ["Everton", 6]]);
    expect(t.missingRounds).toEqual([]);
  });

  it("entre deux lectures du classement officiel, ajoute le résultat de la journée jouée", async () => {
    const { liveTable } = await import("../../app/src/core/liveTable");
    await playRound(5, T0, [[1, 0], [0, 0]]);
    await ingest(`${API}/8035/ranking`, rankingBody(5, [["Spurs", 11], ["Liverpool", 10], ["Leeds", 7], ["Everton", 6]]), T0 + 20_000);
    await playRound(6, T0 + 120_000, [[0, 2], [3, 1]]); // Liverpool et Leeds gagnent
    const t = liveTable(await all(), await db.standings.toArray(), T0 + 130_000);
    expect(t.baseRound).toBe(5);
    expect(t.round).toBe(6);
    expect(Object.fromEntries(t.rows.map((r) => [r.team, r.points]))).toEqual({ Spurs: 11, Liverpool: 13, Leeds: 10, Everton: 6 });
  });

  it("ignore le classement final de la saison précédente au début d'une nouvelle saison", async () => {
    const { liveTable } = await import("../../app/src/core/liveTable");
    await ingest(`${API}/8035/ranking`, rankingBody(38, [["Everton", 80], ["Leeds", 60], ["Spurs", 40], ["Liverpool", 20]]), T0 - 30_000);
    await playRound(1, T0, [[2, 0], [1, 1]]);
    const t = liveTable(await all(), await db.standings.toArray(), T0 + 10_000);
    expect(t.baseRound).toBe(0);
    expect(Object.fromEntries(t.rows.map((r) => [r.team, r.points]))).toEqual({ Everton: 3, Liverpool: 0, Leeds: 1, Spurs: 1 });
  });
});
