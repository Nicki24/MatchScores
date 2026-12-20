/**
 * Planification de la capture active des résultats (méthode B) pour bet261.
 *
 * Le résultat d'une journée n'arrive QUE via `/api/instantleagues/{id}/round/{N}/playout`. La page
 * bet261 ne demande cet endpoint que si l'utilisateur ouvre l'écran des résultats ; sinon la journée
 * reste « scheduled » indéfiniment (pronos obsolètes, bilan figé). Pour fiabiliser, on rejoue
 * nous-mêmes le playout des journées déjà jouées mais non encore résolues.
 *
 * Tout est pur et testable : `replayTick` (runtime) compose ces fonctions puis demande au collecteur
 * de rejouer les URLs via `__msReplay` (fetch de la page, cookies inclus).
 */
import type { MatchRow } from "./types";

/** Base d'instance bet261 (`…/api/instantleagues/{id}/`) déduite d'une URL capturée, sinon null. */
export function bet261InstanceBase(urls: string[]): string | null {
  for (const u of urls) {
    const m = u.match(/^(https?:\/\/[^/]+\/api\/instantleagues\/[^/?#]+)(?:[/?#]|$)/i);
    if (m) return m[1] + "/";
  }
  return null;
}

/** URL de playout d'une journée pour une base d'instance donnée. */
export const playoutUrl = (base: string, round: number): string => `${base}round/${round}/playout`;

/**
 * Journées à résoudre : programmées, sans aucun match terminé, et soit déjà commencées (coup d'envoi
 * passé), soit dépassées par une journée ouverte plus récente. Les plus récentes d'abord (bornées).
 * La journée actuellement ouverte (coup d'envoi encore à venir) est exclue : elle n'est pas jouée.
 */
export function unresolvedPlayoutRounds(matches: MatchRow[], now: number, max = 6): number[] {
  const scheduledByRound = new Map<number, MatchRow[]>();
  const finishedRounds = new Set<number>();
  for (const m of matches) {
    if (m.round == null) continue;
    if (m.status === "finished") finishedRounds.add(m.round);
    else if (m.status === "scheduled") scheduledByRound.set(m.round, [...(scheduledByRound.get(m.round) ?? []), m]);
  }
  // Journées « à venir » = celles dont au moins un match a un coup d'envoi encore futur : jamais jouées,
  // quel que soit leur numéro (la journée ouverte et les suivantes déjà listées).
  const upcomingRounds = new Set<number>();
  for (const [r, ms] of scheduledByRound) if (ms.some((m) => m.kickoff_at != null && Date.parse(m.kickoff_at) > now)) upcomingRounds.add(r);
  const maxUpcoming = upcomingRounds.size ? Math.max(...upcomingRounds) : -Infinity;

  const rounds: number[] = [];
  for (const [r, ms] of scheduledByRound) {
    if (finishedRounds.has(r) || upcomingRounds.has(r)) continue;
    const started = ms.some((m) => m.kickoff_at != null && Date.parse(m.kickoff_at) < now);
    const superseded = maxUpcoming !== -Infinity && r < maxUpcoming;
    if (started || superseded) rounds.push(r);
  }
  return rounds.sort((a, b) => b - a).slice(0, max);
}

/** URLs de playout à rejouer pour les journées non résolues (vide si pas de base bet261 détectée). */
export function buildPlayoutUrls(matches: MatchRow[], recentUrls: string[], now: number, max = 6): string[] {
  const base = bet261InstanceBase(recentUrls);
  if (!base) return [];
  return unresolvedPlayoutRounds(matches, now, max).map((r) => playoutUrl(base, r));
}
