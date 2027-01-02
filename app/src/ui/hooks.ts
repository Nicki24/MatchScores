import { useLiveQuery } from "dexie-react-hooks";
import { liveTable, type LiveTable } from "../core/liveTable";
import { useEffect, useState } from "react";
import { db } from "../db";
import { setSetting } from "../core/store";
import type { MatchRow, OddsRow } from "../core/types";

/** Source affichée : réglage, sinon celle qui a des données (bet261 en priorité). */
export function useViewSource(): [string, (id: string) => void] {
  const setting = useLiveQuery(() => db.settings.get("viewSource"), []);
  const withData = useLiveQuery(async () => {
    const ids: string[] = [];
    for (const id of ["bet261", "demo"]) if (await db.matches.where("source_id").equals(id).count()) ids.push(id);
    return ids;
  }, []);
  const chosen = (setting?.value as string | undefined) ?? withData?.[0] ?? "bet261";
  return [chosen, (id) => setSetting(db, "viewSource", id)];
}

export function useSetting<T>(key: string, fallback: T): [T, (v: T) => void] {
  const row = useLiveQuery(() => db.settings.get(key), [key]);
  return [(row?.value as T | undefined) ?? fallback, (v: T) => setSetting(db, key, v)];
}

/** Matchs d'une source (les plus récents d'abord), mis à jour en direct. */
export function useMatches(source: string, limit = 600): MatchRow[] | undefined {
  return useLiveQuery(
    () =>
      db.matches
        .orderBy("updated_at")
        .reverse()
        .filter((m) => m.source_id === source)
        .limit(limit)
        .toArray(),
    [source, limit],
  );
}

/**
 * Classement du moment : dernier classement lu dans la saison en cours + résultats collectés depuis
 * (voir core/liveTable). Recalculé à chaque nouveau résultat et au moins toutes les 15 s.
 */
export function useLiveTable(source: string): LiveTable | undefined {
  const matches = useMatches(source, 800);
  const snapshots = useLiveQuery(
    () => db.standings.where("captured_at").above(new Date(Date.now() - 3 * 3600_000).toISOString()).filter((r) => r.source_id === source).toArray(),
    [source],
  );
  useTick(15_000);
  if (!matches || !snapshots) return undefined;
  return liveTable(matches, snapshots, Date.now());
}

export function useOddsFor(keys: string[]): Map<string, OddsRow[]> | undefined {
  const sig = keys.join(",");
  return useLiveQuery(async () => {
    const rows = keys.length ? await db.odds.where("match_key").anyOf(keys).toArray() : [];
    const map = new Map<string, OddsRow[]>();
    for (const r of rows) map.set(r.match_key, [...(map.get(r.match_key) ?? []), r]);
    return map;
  }, [sig]);
}

/** Force un nouveau rendu régulier (comptes à rebours, « il y a… »). */
export function useTick(ms = 1000) {
  const [, setT] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setT((t) => t + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
}
