import { ensureSources, MatchScoresDB, pruneStorage, repairBet261Odds, repairDomResults } from "./core/store";

/** Base locale unique de l'appli. */
export const db = new MatchScoresDB();

export const dbReady = (async () => {
  await ensureSources(db);
  await pruneStorage(db);
})();

// En arrière-plan : ne retarde pas l'ouverture de l'appli (relecture des captures conservées)
dbReady
  .then(() => repairBet261Odds(db))
  .then(() => repairDomResults(db))
  .catch(() => undefined);
