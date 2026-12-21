/**
 * Relevé 21/12 (17:56) : le texte d'un match EN COURS (« Live | 07' | Newcastle | 0 | - | 0 | N. Forest »)
 * était lu comme un résultat final et écrasait le vrai score du playout API (excès massif de nuls).
 */
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { normalizeText, liveMinute } from "../../app/src/core/normalize/text";
import { DOM_RESULTS_REPAIR, ensureSources, getSetting, ingestCapture, MatchScoresDB, repairDomResults } from "../../app/src/core/store";

const API = "https://hg-event-api-prod.sporty-tech.net/api/instantleagues";
const PAGE = "https://bet261.mg/virtual/category/instant-league/8035/matches";
const MENU = ["Virtuel", "English League", "Résultats", "Matchs", "Classement"];
const PAIRS = [["Newcastle", "N. Forest"], ["A. Villa", "Brentford"], ["Sunderland", "Spurs"]];
/** Texte de la page pendant le direct, tel que relevé (une cellule par ligne). */
const liveText = (minute: string, scores: [number, number][]) => [...MENU, "Live", minute, "17:57", "17:59", ...PAIRS.flatMap(([h, a], i) => [h, String(scores[i][0]), "-", String(scores[i][1]), a]), "Panier"].join("\n");
const K = Date.parse("2026-12-21T14:55:29Z");
const iso = (ms: number) => new Date(ms).toISOString();

let db: MatchScoresDB;
let n = 0;
beforeEach(async () => {
  db = new MatchScoresDB(`live-${n++}`);
  await ensureSources(db);
});
const list = () =>
  ingestCapture(db, {
    source_id: "bet261",
    kind: "xhr",
    url: `${API}/round/15?eventCategoryId=182170&getNext=false`,
    payload: JSON.stringify({ round: { expectedStart: iso(K), roundNumber: 0, matches: PAIRS.map(([h, a], i) => ({ id: 500 + i, round: "15", homeTeam: { name: h }, awayTeam: { name: a }, expectedStart: "0001-01-01T00:00:00Z", eventBetTypes: [] })) } }),
    captured_at: iso(K - 70_000),
  });
const playout = () =>
  ingestCapture(db, {
    source_id: "bet261",
    kind: "xhr",
    url: `${API}/round/15/playout?eventCategoryId=182170&parentEventCategoryId=8035`,
    payload: JSON.stringify({ matches: [{ id: 500, goals: [{ minute: 62, homeScore: 0, awayScore: 1 }] }, { id: 501, goals: [{ minute: 30, homeScore: 1, awayScore: 0 }, { minute: 61, homeScore: 2, awayScore: 0 }] }, { id: 502, goals: [] }] }),
    captured_at: iso(K - 1000),
  });
const dom = (text: string, at: number) => ingestCapture(db, { source_id: "bet261", kind: "dom", url: PAGE, frame: PAGE, payload: text, captured_at: iso(at) });
const scores = async () => Object.fromEntries((await db.matches.toArray()).map((m) => [m.home_team, `${m.status} ${m.home_score}-${m.away_score}`]));

describe("texte d'un match en cours", () => {
  it("« Live 07' » ⇒ statut live (jamais terminé), « 90' » ou « Terminé » ⇒ terminé", () => {
    expect(liveMinute(["Live", "07'"])).toBe(7);
    expect(liveMinute(["45+2'"])).toBe(45);
    expect(normalizeText(liveText("07'", [[0, 0], [0, 0], [0, 0]])).matches.every((m) => m.status === "live")).toBe(true);
    expect(normalizeText(liveText("90'", [[0, 1], [2, 0], [0, 0]])).matches.every((m) => m.status === "finished")).toBe(true);
    expect(normalizeText(liveText("07'", [[0, 0], [0, 0], [0, 0]]).replace("Live", "Terminé")).matches.every((m) => m.status === "finished")).toBe(true);
  });
});

describe("le direct n'écrase plus le résultat API", () => {
  it("séquence réelle : liste K−70 s → playout K−1 s → texte « Live 07' 0-0 » K+3 s", async () => {
    await list();
    await playout();
    await dom(liveText("07'", [[0, 0], [0, 0], [0, 0]]), K + 3000);
    expect(await scores()).toEqual({ Newcastle: "finished 0-1", "A. Villa": "finished 2-0", Sunderland: "finished 0-0" });
  });

  it("sans playout rattaché : le direct suit le score, la fin (90') donne le résultat ; un playout API l'emporte ensuite", async () => {
    await list();
    await dom(liveText("07'", [[0, 0], [0, 0], [0, 0]]), K + 3000);
    expect(await scores()).toEqual({ Newcastle: "live 0-0", "A. Villa": "live 0-0", Sunderland: "live 0-0" });
    await dom(liveText("63'", [[0, 1], [2, 0], [0, 0]]), K + 35_000);
    expect((await scores()).Newcastle).toBe("live 0-1");
    await dom(liveText("90'", [[0, 1], [2, 0], [0, 0]]), K + 50_000);
    expect(await scores()).toEqual({ Newcastle: "finished 0-1", "A. Villa": "finished 2-0", Sunderland: "finished 0-0" });
  });

  it("un résultat API n'est jamais remplacé par le texte, même « terminé »", async () => {
    await list();
    await playout();
    await dom(liveText("90'", [[3, 3], [3, 3], [3, 3]]), K + 50_000);
    expect(await scores()).toEqual({ Newcastle: "finished 0-1", "A. Villa": "finished 2-0", Sunderland: "finished 0-0" });
  });
});

describe("repairDomResults", () => {
  it("efface les scores pollués par le texte puis relit les captures avec les règles corrigées (une seule fois)", async () => {
    await list();
    await playout();
    await dom(liveText("07'", [[0, 0], [0, 0], [0, 0]]), K + 3000);
    // État hérité de l'ancien code : le texte « Live » avait écrasé le score API
    await db.matches.toCollection().modify((m) => {
      m.home_score = 0;
      m.away_score = 0;
      m.result_methods = ["C", "D"];
    });
    await repairDomResults(db);
    expect(await scores()).toEqual({ Newcastle: "finished 0-1", "A. Villa": "finished 2-0", Sunderland: "finished 0-0" });
    expect(await getSetting(db, DOM_RESULTS_REPAIR, false)).toBe(true);
  });
});
