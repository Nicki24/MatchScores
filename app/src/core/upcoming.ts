/**
 * Sélection des matchs à pronostiquer.
 *
 * bet261 n'ouvre qu'UNE journée à la fois : son interface n'affiche que la prochaine journée (≈10 matchs,
 * chaque équipe une seule fois). Le collecteur, lui, peut avoir accumulé plusieurs journées encore
 * « scheduled » (journées suivantes déjà listées par l'API, ou anciennes journées jamais résolues faute
 * de playout capturé). Les empiler toutes dans les pronos fait réapparaître d'anciens matchs et des
 * équipes en double — exactement le défaut observé.
 *
 * Règle, pour coller à ce que montre bet261 :
 *  - on ne considère que les matchs programmés dont le coup d'envoi (`kickoff_at`, issu d'`expectedStart`)
 *    est réellement à venir ;
 *  - si l'API en fournit, on ignore ceux déduits du seul texte affiché (heure peu fiable) ;
 *  - parmi eux, on ne garde que la journée AU COUP D'ENVOI LE PLUS PROCHE (la prochaine journée ouverte).
 *  - repli pour les sources sans horodatage (texte/DOM flou) : matchs récents sans journée connue.
 */
import type { MatchRow } from "./types";

const RECENT_MS = 20 * 60_000;

export function nextRoundUpcoming(matches: MatchRow[], now: number = Date.now()): MatchRow[] {
  const scheduled = matches.filter((m) => m.status === "scheduled");
  // Coup d'envoi réellement à venir : écarte les journées déjà commencées même si le playout n'a pas
  // encore basculé le statut en « finished ».
  const allFuture = scheduled.filter((m) => m.kickoff_at != null && Date.parse(m.kickoff_at) > now);
  // L'API (méthodes B/C) fait foi : son heure vient du expectedStart de la journée. Une heure déduite du
  // texte affiché (méthode D) peut être fausse et figer une journée fantôme — on ne s'en sert qu'à défaut.
  const fromApi = allFuture.filter((m) => m.methods.some((x) => x === "B" || x === "C"));
  const future = fromApi.length ? fromApi : allFuture;

  let picked: MatchRow[];
  if (future.length) {
    // Match au coup d'envoi le plus proche = la prochaine journée ouverte sur bet261.
    const soonest = future.reduce((a, b) => (Date.parse(a.kickoff_at!) <= Date.parse(b.kickoff_at!) ? a : b));
    // Une journée = même numéro de round (tolérant aux micro-écarts de secondes) ; à défaut, même coup d'envoi.
    picked = soonest.round != null ? future.filter((m) => m.round === soonest.round) : future.filter((m) => m.kickoff_at === soonest.kickoff_at);
  } else {
    // Aucune heure exploitable (ex. relevé texte) : repli prudent sur la fraîcheur, journée inconnue seulement.
    picked = scheduled.filter((m) => m.round == null && Date.parse(m.updated_at) > now - RECENT_MS);
  }

  return [...picked].sort((a, b) => (a.kickoff_at ?? "").localeCompare(b.kickoff_at ?? "") || (a.round ?? 0) - (b.round ?? 0));
}

/**
 * Onglet Matchs : journée en cours (la plus récente commencée, < 3 min, sans résultat) + prochaine journée
 * ouverte. Avant, tout match non terminé relu récemment restait affiché : une journée déjà jouée dont le
 * résultat n'avait pas été rattaché restait figée en tête (relue toutes les minutes sur la page).
 */
export function currentAndNextRound(matches: MatchRow[], now: number = Date.now()): MatchRow[] {
  const next = nextRoundUpcoming(matches, now);
  const started = matches.filter((m) => m.status !== "finished" && m.kickoff_at && Date.parse(m.kickoff_at) <= now && now - Date.parse(m.kickoff_at) < 3 * 60_000);
  const latest = started.reduce<string | undefined>((a, m) => (!a || m.kickoff_at! > a ? m.kickoff_at : a), undefined);
  const live = started.filter((m) => m.kickoff_at === latest && !next.includes(m));
  return [...live, ...next].sort((a, b) => (a.kickoff_at ?? "").localeCompare(b.kickoff_at ?? "") || (a.round ?? 0) - (b.round ?? 0));
}

