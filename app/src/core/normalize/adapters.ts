/**
 * Registre des adaptateurs normalize_<source>() (cahier des charges, section 5).
 * Ajouter un site = écrire son adaptateur ici, sans toucher au reste.
 */
import type { Adapter, NormalizedBatch, RawCapture } from "../types";
import { detectBet261, normalizeBet261 } from "./bet261Adapter";
import { normalizeJsonText } from "./json";
import { normalizeText } from "./text";

/** Adaptateur générique : JSON (méthodes B et C) ou texte de la page (méthode D). */
export const normalize_generic: Adapter = (c: RawCapture): NormalizedBatch =>
  c.kind === "dom" ? normalizeText(c.payload, c.captured_at) : normalizeJsonText(c.payload, c.captured_at);

/**
 * bet261 (plateforme Sporty-tech). Lecture dédiée des réponses /api/instantleagues/
 * (liste de matchs + cotes, playout = résultats, ranking = classement). Toute autre
 * réponse (texte de page, JSON hors de ce périmètre) repasse par l'adaptateur générique.
 */
export const normalize_bet261: Adapter = (c) => {
  if (c.kind !== "dom" && detectBet261({ url: c.url, body: c.payload })) {
    const { matches, odds, standings } = normalizeBet261({ url: c.url, body: c.payload, id: c.id });
    return { matches, odds, standings };
  }
  return normalize_generic(c);
};

export const ADAPTERS: Record<string, Adapter> = {
  bet261: normalize_bet261,
  demo: normalize_generic,
};

export function adapterFor(sourceId: string): Adapter {
  return ADAPTERS[sourceId] ?? normalize_generic;
}
