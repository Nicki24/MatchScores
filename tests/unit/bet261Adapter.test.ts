import { describe, expect, it } from "vitest";
import { bet261Market, detectBet261, normalizeBet261, NormalizationError } from "../../app/src/core/normalize/bet261Adapter";
import { REAL_BET_TYPES } from "./fixtures/bet261BetTypes";

/* [[FIXTURES]] — formes réelles observées (relevé 20/12), valeurs anonymisées/réduites. */
const EP = "https://hg-event-api-prod.sporty-tech.net/api/instantleagues";

const LIST = JSON.stringify({
  matches: [
    {
      id: 88215407,
      entryPointId: 8035,
      round: "32",
      name: "Leeds vs A. Villa",
      homeTeam: { name: "Leeds", points: 0, position: 0 },
      awayTeam: { name: "A. Villa", points: 0, position: 0 },
      expectedStart: "0001-01-01T00:00:00Z",
      eventBetTypes: [
        { id: 1, name: "1X2", eventBetTypeItems: [{ shortName: "1", odds: 4.78 }, { shortName: "X", odds: 3.92 }, { shortName: "2", odds: 1.68 }] },
        { id: 2, name: "Double Chance", eventBetTypeItems: [{ shortName: "1X", odds: 2.15 }, { shortName: "12", odds: 1.24 }, { shortName: "X2", odds: 1.18 }] },
        { id: 3, name: "Score exact", eventBetTypeItems: [{ shortName: "0-0", odds: 14.65 }, { shortName: "1-0", odds: 10.29 }, { shortName: "2-1", odds: 9.92 }, { shortName: "1-1", odds: 8.1 }, { shortName: "2-2", odds: 12.0 }, { shortName: "0-1", odds: 7.4 }] },
        { id: 4, name: "G/NG", eventBetTypeItems: [{ shortName: "Oui", odds: 1.9 }, { shortName: "Non", odds: 1.8 }] },
      ],
    },
  ],
});

const PLAYOUT = JSON.stringify({
  matches: [
    { id: 88225425, entryPointId: 8035, goals: [{ minute: 35, homeScore: 1, awayScore: 0 }, { minute: 71, homeScore: 1, awayScore: 1 }, { minute: 89, homeScore: 3, awayScore: 2 }], expectedStart: "0001-01-01T00:00:00Z" },
    { id: 88225426, entryPointId: 8035, goals: [], expectedStart: "0001-01-01T00:00:00Z" },
  ],
});

const RANKING = JSON.stringify({
  teams: [
    { name: "London Reds", points: 76, position: 1, history: ["Won", "Won", "Won", "Draw", "Lost"], won: 24, lost: 5, draw: 4 },
    { name: "Leeds", points: 40, position: 8, history: ["Lost", "Draw"], won: 11, lost: 11, draw: 7 },
  ],
});

describe("detectBet261", () => {
  it("accepte host + /api/instantleagues/, refuse le reste", () => {
    expect(detectBet261({ url: `${EP}/round/32`, body: "{}" })).toBe(true);
    expect(detectBet261({ url: "https://bet261.mg/configurations/config.json", body: "{}" })).toBe(false);
    expect(detectBet261({ url: "https://storage-prod.sporty-tech.net/customer/Oc/fr.json", body: "{}" })).toBe(false);
    expect(detectBet261({ url: "pas une url", body: "{}" })).toBe(false);
  });
});

describe("normalizeBet261 — liste (a) + cotes (c)", () => {
  const b = normalizeBet261({ url: `${EP}/round/32`, body: LIST });
  it("lit le match, les équipes et la journée", () => {
    expect(b.matches).toHaveLength(1);
    expect(b.matches[0]).toMatchObject({ external_id: "88215407", home_team: "Leeds", away_team: "A. Villa", round: 32, status: "scheduled" });
  });
  it("mappe un expectedStart réel vers kickoff_at, ignore la date sentinelle 0001", () => {
    // La sentinelle « 0001-01-01T00:00:00Z » (journées passées) ⇒ pas d'horodatage exploitable.
    expect(b.matches[0].kickoff_at).toBeUndefined();
    // Un expectedStart réel (journée imminente) ⇒ kickoff_at ISO, condition du filtre « à venir ».
    const future = normalizeBet261({
      url: `${EP}/round/33`,
      body: JSON.stringify({ matches: [{ id: 99, round: "33", name: "A vs B", expectedStart: "2026-12-20T18:30:00Z" }] }),
    });
    expect(future.matches[0].kickoff_at).toBe("2026-12-20T18:30:00.000Z");
  });
  it("convertit 1X2, DC, CS, BTTS et ignore les marchés hors périmètre", () => {
    const one = b.odds.filter((o) => o.market === "1X2");
    expect(one).toEqual([
      { external_id: "88215407", market: "1X2", selection: "1", value: 4.78 },
      { external_id: "88215407", market: "1X2", selection: "X", value: 3.92 },
      { external_id: "88215407", market: "1X2", selection: "2", value: 1.68 },
    ]);
    expect(new Set(b.odds.map((o) => o.market))).toEqual(new Set(["1X2", "DC", "CS", "BTTS"]));
    expect(b.odds.find((o) => o.market === "CS" && o.selection === "0:0")?.value).toBe(14.65);
  });
});

describe("normalizeBet261 — formes réelles imbriquées (journée porteuse de l'heure)", () => {
  const m = (id: number, round: string, home: string, away: string) => ({
    id,
    entryPointId: 8035,
    round,
    name: `${home} vs ${away}`,
    homeTeam: { name: home },
    awayTeam: { name: away },
    expectedStart: "0001-01-01T00:00:00Z",
    eventBetTypes: [{ name: "1X2", eventBetTypeItems: [{ shortName: "1", odds: 2 }, { shortName: "X", odds: 3.4 }, { shortName: "2", odds: 3.6 }] }],
  });
  it("/{id}/matches → {rounds:[…]} : heure de la journée sur chaque match", () => {
    const b = normalizeBet261({
      url: `${EP}/8035/matches`,
      body: JSON.stringify({ rounds: [{ expectedStart: "2026-12-20T07:57:29Z", expectedEnd: "0001-01-01T00:00:00Z", roundNumber: 34, matches: [m(1, "34", "Everton", "Liverpool"), m(2, "34", "Leeds", "Spurs")] }] }),
    });
    expect(b.matches.map((x) => [x.external_id, x.round, x.kickoff_at])).toEqual([
      ["1", 34, "2026-12-20T07:57:29.000Z"],
      ["2", 34, "2026-12-20T07:57:29.000Z"],
    ]);
    expect(b.odds).toHaveLength(6);
  });
  it("/round/{N} → {round:{…}} avec roundNumber 0 : journée lue sur le match", () => {
    const b = normalizeBet261({ url: `${EP}/round/32`, body: JSON.stringify({ round: { expectedStart: "2026-12-20T05:15:29Z", roundNumber: 0, matches: [m(9, "32", "Leeds", "A. Villa")] } }) });
    expect(b.matches[0]).toMatchObject({ round: 32, kickoff_at: "2026-12-20T05:15:29.000Z", home_team: "Leeds" });
  });
  it("/round/{id} info seule (sans matchs) : batch vide, pas d'exception", () => {
    const b = normalizeBet261({ url: `${EP}/round/2`, body: JSON.stringify({ round: { expectedStart: "2026-12-20T05:15:29Z", roundNumber: 33, id: 2, eventCategoryId: 8035 } }) });
    expect(b.matches).toHaveLength(0);
  });
});

describe("normalizeBet261 — playout (b)", () => {
  const b = normalizeBet261({ url: `${EP}/round/33/playout`, body: PLAYOUT });
  it("déduit le score final du dernier point et marque terminé", () => {
    expect(b.playoutsParsedCount).toBe(2);
    expect(b.matches[0]).toMatchObject({ external_id: "88225425", status: "finished", home_score: 3, away_score: 2, round: 33 });
    expect(b.matches[1]).toMatchObject({ external_id: "88225426", status: "finished", home_score: 0, away_score: 0 });
  });
});

describe("normalizeBet261 — ranking (d)", () => {
  const b = normalizeBet261({ url: `${EP}/8035/ranking`, body: RANKING });
  it("lit position, points, J et forme (W/D/L), buts inconnus = 0", () => {
    expect(b.standings).toHaveLength(2);
    expect(b.standings[0]).toMatchObject({ team: "London Reds", position: 1, points: 76, played: 33, won: 24, drawn: 4, lost: 5, goals_for: 0, goals_against: 0, form: "WWWDL" });
  });
});

describe("robustesse", () => {
  it("non détecté ⇒ batch neutre vide, sans exception", () => {
    const b = normalizeBet261({ url: "https://bet261.mg/x.json", body: "pas du json" });
    expect(b).toEqual({ matches: [], odds: [], standings: [], playoutsParsedCount: 0 });
  });
  it("détecté mais structure absente ⇒ NormalizationError typée avec url", () => {
    expect(() => normalizeBet261({ url: `${EP}/round/9`, body: "{}" })).toThrow(NormalizationError);
    try {
      normalizeBet261({ url: `${EP}/round/9`, body: "{}" });
    } catch (e) {
      expect((e as NormalizationError).url).toBe(`${EP}/round/9`);
    }
  });
  it("tolère le snake_case (home_team / event_bet_types)", () => {
    const body = JSON.stringify({ matches: [{ id: 5, round: "3", home_team: { name: "A" }, away_team: { name: "B" }, event_bet_types: [{ name: "1X2", eventBetTypeItems: [{ short_name: "1", odds: 2 }, { short_name: "X", odds: 3 }, { short_name: "2", odds: 4 }] }] }] });
    const b = normalizeBet261({ url: `${EP}/round/3`, body });
    expect(b.matches[0]).toMatchObject({ home_team: "A", away_team: "B" });
    expect(b.odds.filter((o) => o.market === "1X2")).toHaveLength(3);
  });
});

describe("marchés réels bet261 (pièges HT/FT, mi-temps, combinés, équipe, FTTS)", () => {
  const body = JSON.stringify({ rounds: [{ expectedStart: "2026-12-20T07:57:29Z", roundNumber: 34, matches: [{ id: 7, round: "34", homeTeam: { name: "Everton" }, awayTeam: { name: "Liverpool" }, expectedStart: "0001-01-01T00:00:00Z", eventBetTypes: REAL_BET_TYPES() }] }] });
  const b = normalizeBet261({ url: `${EP}/8035/matches`, body });
  const by = (market: string) => b.odds.filter((o) => o.market === market).map((o) => `${o.selection}=${o.value}`);

  it("1X2 = exactement les 3 issues du vrai marché plein temps (cotes non écrasées)", () => {
    expect(by("1X2")).toEqual(["1=3.69", "X=3.61", "2=1.95"]);
  });
  it("DC, BTTS, OU2.5 (« +/- » + betTypeContext) et CS plein temps seulement", () => {
    expect(by("DC")).toEqual(["1X=1.79", "X2=1.24", "12=1.25"]);
    expect(by("BTTS")).toEqual(["Oui=1.65", "Non=2.21"]);
    expect(by("OU2.5")).toEqual(["Over=1.71", "Under=2.1"]);
    expect(by("CS")).toHaveLength(6);
    expect(new Set(b.odds.map((o) => o.market))).toEqual(new Set(["1X2", "DC", "CS", "OU2.5", "BTTS"]));
    expect(b.odds).toHaveLength(3 + 3 + 6 + 2 + 2);
  });
  it("bet261Market écarte période, équipe, combinés et formes inattendues", () => {
    for (const n of ["Mi-tps 1X2", "HT/FT", "1X2 & G/NG", "1X2 & Total", "FTTS", "Total equipe domicile", "G/NG equipe extérieur", "2ème mi-tps - CS", "Minute du premier but", "Les deux équipes marquent / 1ère mi temps"]) {
      expect(bet261Market(n, ["1", "X", "2"]), n).toBeNull();
    }
    expect(bet261Market("1X2", ["1", "2", "Pas de but"])).toBeNull();
    expect(bet261Market("+/-", ["> 1.5", "< 1.5"], '{"total":"1.5"}')).toBe("OU1.5");
    expect(bet261Market("+/-", ["> 2.5", "< 2.5"])).toBe("OU2.5");
  });
});

describe("réponses d'erreur du serveur (relevé 21/12)", () => {
  it("{code, correlationId} (fin de saison, 504…) ⇒ batch vide, pas d'erreur de lecture", () => {
    const body = JSON.stringify({ code: 1, correlationId: "c70341f3ec9d5508", additionalData: null });
    expect(normalizeBet261({ url: `${EP}/round/38?eventCategoryId=182151&getNext=true`, body }).matches).toEqual([]);
    expect(normalizeBet261({ url: `${EP}/round/31/playout?eventCategoryId=182151&parentEventCategoryId=8035`, body }).playoutsParsedCount).toBe(0);
  });
});
