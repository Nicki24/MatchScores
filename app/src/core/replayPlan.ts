/**
 * Planification de la capture active des résultats (méthode B) pour bet261.
 *
 * Le résultat d'une journée arrive via `…/api/instantleagues/round/{N}/playout` (relevé 20/12 : SANS
 * identifiant d'instance dans le chemin, contrairement à `/{id}/matches` et `/{id}/ranking`). La page
 * le demande au coup d'envoi pour animer le match ; si elle n'est pas sur cet écran, la journée peut
 * rester « scheduled ». On rejoue donc nous-mêmes le playout des journées commencées non résolues.
 *
 * Les numéros de journée reviennent à chaque saison virtuelle (1 à 38, une journée toutes les ~2 min,
 * soit ~76 min par saison) : `/round/{N}/playout` désigne la journée N de la saison EN COURS. On ne cible
 * donc que les journées commencées dans une fenêtre récente (30 min par défaut), où un numéro est unique.
 * Jamais avant le coup d'envoi : les paris sont alors clos.
 *
 * Tout est pur et testable : `replayTick` (runtime) compose ces fonctions puis demande au collecteur
 * de rejouer les URLs via `__msReplay` (fetch de la page, cookies inclus).
 */
import type { MatchRow } from "./types";

const API = /^(https?:\/\/hg-event-api-[^/]+\/api\/instantleagues\/)/i;

/** Base de l'API bet261 (`https://hg-event-api-…/api/instantleagues/`) déduite d'une URL capturée, sinon null. */
export function bet261ApiBase(urls: string[]): string | null {
  for (const u of urls) {
    const m = u.match(API);
    if (m) return m[1];
  }
  return null;
}

/** URL de playout d'une journée (chemin sans identifiant d'instance). */
export const playoutUrl = (base: string, round: number): string => `${base}round/${round}/playout`;

/**
 * Journées à résoudre : matchs encore « scheduled » dont le coup d'envoi est passé, mais récent
 * (fenêtre `windowMs`), regroupés par numéro de journée — les plus récentes d'abord, bornées à `max`.
 * Une journée résolue n'apparaît plus : ses matchs sont passés en « finished » à l'ingestion du playout.
 */
export function unresolvedPlayoutRounds(matches: MatchRow[], now: number, opts: { windowMs?: number; max?: number } = {}): number[] {
  const windowMs = opts.windowMs ?? 30 * 60_000;
  const max = opts.max ?? 6;
  // Numéro de journée → coup d'envoi le plus récent (tri par heure : robuste au passage 38 → 1 de saison).
  const latest = new Map<number, number>();
  for (const m of matches) {
    if (m.status !== "scheduled" || m.round == null || m.kickoff_at == null) continue;
    const ko = Date.parse(m.kickoff_at);
    if (ko < now && ko > now - windowMs) latest.set(m.round, Math.max(latest.get(m.round) ?? 0, ko));
  }
  return [...latest.entries()].sort((a, b) => b[1] - a[1]).slice(0, max).map(([r]) => r);
}

/** URLs de playout à rejouer pour les journées non résolues (vide si l'API bet261 n'a pas été vue). */
export function buildPlayoutUrls(matches: MatchRow[], recentUrls: string[], now: number, opts: { windowMs?: number; max?: number } = {}): string[] {
  const base = bet261ApiBase(recentUrls);
  if (!base) return [];
  return unresolvedPlayoutRounds(matches, now, opts).map((r) => playoutUrl(base, r));
}
