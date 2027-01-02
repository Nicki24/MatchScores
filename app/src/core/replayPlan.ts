/**
 * Planification de la capture active des résultats (méthode B) pour bet261.
 *
 * Le résultat d'une journée arrive via
 *   `…/api/instantleagues/round/{N}/playout?eventCategoryId={saison}&parentEventCategoryId={instance}`
 * (relevés 21/12 : la page envoie ces DEUX paramètres ; sans eux le serveur répond 504 — c'est ce qui
 * faisait échouer tous nos rejeux). `eventCategoryId` désigne la saison virtuelle en cours (il change à
 * chaque passage 38 → 1), `parentEventCategoryId` l'instance de la ligue (8035, English League).
 * La page demande le playout au coup d'envoi pour animer le match ; si elle n'est pas sur cet écran, la
 * journée peut rester « scheduled ». On rejoue donc nous-mêmes le playout des journées commencées non résolues.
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

/** URL de playout d'une journée, avec la saison et l'instance comme la page bet261. */
export const playoutUrl = (base: string, round: number, category: string, instance: string): string =>
  `${base}round/${round}/playout?eventCategoryId=${category}&parentEventCategoryId=${instance}`;

/** Paramètres de l'API vus dans les URLs capturées (dans l'ordre d'arrivée : la dernière valeur l'emporte). */
export interface ApiParams {
  base: string;
  /** Instance de la ligue (parentEventCategoryId, ex. 8035). */
  instance?: string;
  /** Saison la plus récemment vue (eventCategoryId). */
  category?: string;
  /** Journée → saison, d'après les URLs /round/{N}?eventCategoryId=… et /round/{N}/playout?… */
  categoryOfRound: Map<number, string>;
}

export function bet261ApiParams(urls: string[]): ApiParams | null {
  const base = bet261ApiBase(urls);
  if (!base) return null;
  const p: ApiParams = { base, categoryOfRound: new Map() };
  for (const u of urls) {
    if (!API.test(u)) continue;
    const inst = u.match(/[?&]parentEventCategoryId=(\d+)/)?.[1] ?? u.match(/\/instantleagues\/(\d+)\/(?:matches|ranking)\b/)?.[1];
    if (inst) p.instance = inst;
    const cat = u.match(/[?&]eventCategoryId=(\d+)/)?.[1];
    if (!cat) continue;
    p.category = cat;
    // getNext=true désigne la journée SUIVANTE : seule une liste exacte (getNext=false) ou un playout date la journée
    const r = u.match(/\/round\/(\d+)(?:\/playout)?\?/)?.[1];
    if (r && !/[?&]getNext=true/.test(u)) p.categoryOfRound.set(Number(r), cat);
  }
  return p;
}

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

/**
 * URLs de playout à rejouer pour les journées non résolues. Vide tant que l'API bet261, l'instance
 * et une saison n'ont pas été vues (une URL incomplète échoue côté serveur).
 */
export function buildPlayoutUrls(matches: MatchRow[], recentUrls: string[], now: number, opts: { windowMs?: number; max?: number; graceMs?: number } = {}): string[] {
  const p = bet261ApiParams(recentUrls);
  if (!p?.instance || !p.category) return [];
  // La page demande elle-même le playout au coup d'envoi : on ne prend le relais qu'après un délai de grâce.
  const grace = opts.graceMs ?? 45_000;
  return unresolvedPlayoutRounds(matches, now - grace, opts).map((r) => playoutUrl(p.base, r, p.categoryOfRound.get(r) ?? p.category!, p.instance!));
}

/**
 * Classement officiel de bet261 : `…/api/instantleagues/{instance}/ranking`. La page ne l'appelle que quand
 * on ouvre son onglet Classement ; l'appli le demande donc elle-même une fois par journée (toutes les ~2 min),
 * comme la page. L'URL exacte déjà vue l'emporte ; sinon composée depuis la base et l'instance.
 */
export function rankingUrl(urls: string[]): string | null {
  const seen = [...urls].reverse().find((u) => API.test(u) && /\/\d+\/ranking\b/.test(u));
  if (seen) return seen;
  const p = bet261ApiParams(urls);
  return p?.instance ? `${p.base}${p.instance}/ranking` : null;
}
