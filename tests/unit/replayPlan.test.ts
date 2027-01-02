import { describe, expect, it } from "vitest";
import { bet261ApiBase, bet261ApiParams, buildPlayoutUrls, playoutUrl, rankingUrl, unresolvedPlayoutRounds } from "../../app/src/core/replayPlan";
import type { MatchRow } from "../../app/src/core/types";

const API = "https://hg-event-api-prod.sporty-tech.net/api/instantleagues/";
const T0 = Date.parse("2026-12-20T16:00:00.000Z");
const min = (n: number) => new Date(T0 + n * 60_000).toISOString();

function match(p: Partial<MatchRow> & { key: string; round: number; status: MatchRow["status"] }): MatchRow {
  return {
    source_id: "bet261",
    external_id: p.key,
    home_team: "A",
    away_team: "B",
    pair: "a|b",
    first_seen_at: min(-60),
    updated_at: min(-1),
    methods: ["C"],
    ...p,
  };
}

describe("bet261ApiBase", () => {
  it("déduit la base de l'API depuis n'importe quelle URL instantleagues", () => {
    expect(bet261ApiBase([`${API}8035/matches`])).toBe(API);
    expect(bet261ApiBase([`${API}round/32`])).toBe(API);
    expect(bet261ApiBase([`${API}8035/ranking`])).toBe(API);
  });
  it("ignore les URLs hors API bet261", () => {
    expect(bet261ApiBase(["https://bet261.mg/virtual/category/instant-league/8035/matches", "https://storage-prod.sporty-tech.net/x.json"])).toBeNull();
    expect(bet261ApiBase([])).toBeNull();
  });
});

describe("playoutUrl / bet261ApiParams (URLs réelles du relevé 21/12)", () => {
  it("compose l'URL exacte de la page : saison + instance (sans elles : 504)", () => {
    expect(playoutUrl(API, 11, "182160", "8035")).toBe(`${API}round/11/playout?eventCategoryId=182160&parentEventCategoryId=8035`);
  });
  it("lit instance, saison courante et saison de chaque journée ; getNext=true ne date pas la journée", () => {
    const p = bet261ApiParams([
      `${API}8035/matches`,
      `${API}round/31/playout?eventCategoryId=182151&parentEventCategoryId=8035`,
      `${API}round/16?eventCategoryId=182160&getNext=true`,
      `${API}round/8?eventCategoryId=182160&getNext=false`,
    ])!;
    expect(p.instance).toBe("8035");
    expect(p.category).toBe("182160");
    expect(p.categoryOfRound.get(31)).toBe("182151");
    expect(p.categoryOfRound.get(8)).toBe("182160");
    expect(p.categoryOfRound.has(16)).toBe(false);
  });
});

describe("unresolvedPlayoutRounds", () => {
  it("cible les journées commencées récemment et encore « scheduled », les plus récentes d'abord", () => {
    const rows: MatchRow[] = [
      match({ key: "a", round: 33, status: "scheduled", kickoff_at: min(-1) }), // vient de commencer
      match({ key: "b", round: 32, status: "scheduled", kickoff_at: min(-3) }), // commencée il y a 3 min
      match({ key: "c", round: 34, status: "scheduled", kickoff_at: min(+1) }), // pas commencée : jamais
      match({ key: "d", round: 31, status: "finished", kickoff_at: min(-5), home_score: 1, away_score: 0 }), // résolue
    ];
    expect(unresolvedPlayoutRounds(rows, T0)).toEqual([33, 32]);
  });

  it("ignore les journées trop anciennes (un même numéro revient à la saison suivante)", () => {
    const rows: MatchRow[] = [match({ key: "old", round: 10, status: "scheduled", kickoff_at: min(-90) })];
    expect(unresolvedPlayoutRounds(rows, T0)).toEqual([]);
  });

  it("ignore les matchs sans heure de coup d'envoi (impossible de dater la journée)", () => {
    expect(unresolvedPlayoutRounds([match({ key: "x", round: 5, status: "scheduled" })], T0)).toEqual([]);
  });

  it("au passage de saison (38 → 1), la plus récente passe d'abord", () => {
    const rows: MatchRow[] = [
      match({ key: "s38", round: 38, status: "scheduled", kickoff_at: min(-4) }),
      match({ key: "s1", round: 1, status: "scheduled", kickoff_at: min(-2) }),
    ];
    expect(unresolvedPlayoutRounds(rows, T0)).toEqual([1, 38]);
  });

  it("borne le nombre de journées", () => {
    const rows = Array.from({ length: 12 }, (_, i) => match({ key: `r${i}`, round: i + 1, status: "scheduled", kickoff_at: min(-(12 - i) * 2) }));
    expect(unresolvedPlayoutRounds(rows, T0, { max: 3 })).toEqual([12, 11, 10]);
  });
});

describe("buildPlayoutUrls", () => {
  const seen = [`${API}8035/matches`, `${API}round/33?eventCategoryId=182160&getNext=false`];
  it("compose l'URL complète des journées non résolues ; vide si l'API, l'instance ou la saison manquent", () => {
    const rows = [match({ key: "a", round: 33, status: "scheduled", kickoff_at: min(-1) })];
    expect(buildPlayoutUrls(rows, seen, T0)).toEqual([`${API}round/33/playout?eventCategoryId=182160&parentEventCategoryId=8035`]);
    expect(buildPlayoutUrls(rows, [`${API}8035/matches`], T0)).toEqual([]);
    expect(buildPlayoutUrls(rows, ["https://autre.site/x"], T0)).toEqual([]);
  });
  it("laisse d'abord la page demander le playout (délai de grâce après le coup d'envoi)", () => {
    const rows = [match({ key: "a", round: 33, status: "scheduled", kickoff_at: min(0) })];
    expect(buildPlayoutUrls(rows, seen, T0 + 20_000)).toEqual([]);
    expect(buildPlayoutUrls(rows, seen, T0 + 50_000)).toHaveLength(1);
  });
});

describe("rankingUrl (classement officiel bet261)", () => {
  it("compose /{instance}/ranking depuis l'instance vue dans les URLs de la page", () => {
    expect(rankingUrl([`${API}round/31/playout?eventCategoryId=182151&parentEventCategoryId=8035`])).toBe(`${API}8035/ranking`);
    expect(rankingUrl([`${API}8035/matches`])).toBe(`${API}8035/ranking`);
  });
  it("reprend l'URL exacte déjà demandée par la page", () => {
    expect(rankingUrl([`${API}8035/matches`, `${API}8035/ranking?eventCategoryId=182160`])).toBe(`${API}8035/ranking?eventCategoryId=182160`);
  });
  it("rien sans instance connue", () => {
    expect(rankingUrl([`${API}round/32`])).toBeNull();
    expect(rankingUrl([])).toBeNull();
  });
});
