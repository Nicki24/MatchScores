import { describe, expect, it } from "vitest";
import { backtest, backtestWith, openingMarkets, predict } from "../../app/src/core/predict";
import type { MatchRow, OddsRow } from "../../app/src/core/types";

const at = (i: number) => new Date(Date.UTC(2026, 11, 22) + i * 120_000).toISOString();
const rows: MatchRow[] = Array.from({ length: 30 }, (_, i) => ({ key: `k${i}`, source_id: "bet261", external_id: `${i}`, home_team: `H${i % 6}`, away_team: `A${i % 5}`, pair: "", status: "finished", home_score: i % 3, away_score: i % 2, first_seen_at: at(i), updated_at: at(i), methods: ["C"] }));
const odds = (k: string, i: number): OddsRow[] => [["1", 1.8 + (i % 4) / 10], ["X", 3.5], ["2", 4.2]].map(([s, v]) => ({ match_key: k, market: "1X2", selection: s as string, value: v as number, captured_at: at(i), method: "C" as const }));

describe("backtestWith (pronostics d'avant-match en cache)", () => {
  it("même bilan que backtest, en ne calculant chaque pronostic qu'une fois", () => {
    const byKey = new Map(rows.map((m, i) => [m.key, odds(m.key, i)]));
    const ref = backtest(rows, (k) => byKey.get(k) ?? []);
    const cache = new Map<string, ReturnType<typeof predict>>();
    let computed = 0;
    const predOf = (k: string) => {
      if (!cache.has(k)) {
        computed++;
        cache.set(k, predict(openingMarkets(byKey.get(k) ?? [])));
      }
      return cache.get(k);
    };
    expect(backtestWith(rows, predOf)).toEqual(ref);
    expect(backtestWith(rows, predOf)).toEqual(ref);
    expect(computed).toBe(30);
  });
});
