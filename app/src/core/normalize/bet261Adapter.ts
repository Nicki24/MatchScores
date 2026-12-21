/**
 * Adaptateur dédié bet261 / Sporty-tech (plateforme hg-event-api-prod.sporty-tech.net).
 *
 * Formes réelles (relevé 20/12, vérifiées sur les corps capturés), toutes sous /api/instantleagues/ :
 *   a) liste de la journée ouverte — l'heure de coup d'envoi est portée par la JOURNÉE, pas par le match
 *      (chaque match porte la sentinelle expectedStart = "0001-01-01T00:00:00Z") :
 *      /{leagueInstanceId}/matches → { rounds: [ { expectedStart, roundNumber:34, matches:[…] } ] }
 *      /round/{N}                  → { round:  { expectedStart, roundNumber:0,  matches:[…] } }
 *      /round/{id} (info seule)    → { round:  { expectedStart, roundNumber, id, eventCategoryId } } (sans matchs)
 *      match : { id, entryPointId, round:"34", name:"Everton vs Liverpool", homeTeam:{name,…}, awayTeam:{name,…},
 *                eventBetTypes:[ { name:"1X2", eventBetTypeItems:[{shortName:"1",odds:3.69},…] }, … ] }
 *      Forme plate { matches:[…] } toujours acceptée.
 *   b) /round/{N}/playout :
 *      { matches: [ { id, entryPointId, goals:[{minute,homeScore,awayScore}], expectedStart } ] }
 *      → score final = dernier point de la timeline (0-0 si aucun but).
 *   c) cotes : portées par eventBetTypes (pas d'endpoint /odds séparé observé).
 *   d) /{leagueInstanceId}/ranking :
 *      { teams: [ { name, points, position, history:["Won","Draw","Lost",…], won, lost, draw } ] }
 *      (pas de buts pour/contre : goals_for/against = 0, inconnus de la source).
 */
import { classifyMarket, isObj, normalizeSelection, parseOdds, parseRound, parseTime, pick } from "./util";
import type { MatchInput, NormalizedBatch, OddsInput, StandingInput } from "../types";

const HOST = "hg-event-api-prod.sporty-tech.net";
/** Marchés conservés (ceux que predict.ts/quality.ts exploitent). */
const KEEP_MARKETS = new Set(["1X2", "DC", "CS", "OU2.5", "BTTS"]);

export class NormalizationError extends Error {
  constructor(
    public url: string,
    message: string,
  ) {
    super(message);
    this.name = "NormalizationError";
  }
}

/** Détection stricte : host Sporty-tech event-api + chemin /api/instantleagues/. */
export function detectBet261(rawCapture: { url: string; body: string }): boolean {
  try {
    const u = new URL(rawCapture.url);
    return u.host === HOST && u.pathname.includes("/api/instantleagues/");
  } catch {
    return false;
  }
}

export interface Bet261Batch extends NormalizedBatch {
  /** Nombre de playouts (rounds joués) effectivement lus — compteur de diagnostic. */
  playoutsParsedCount: number;
}

const toStr = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : undefined);
const teamName = (v: unknown): string | undefined => (isObj(v) ? toStr(pick(v, ["name", "teamName", "shortName"])) : toStr(v));

/** Issue 1X2 d'une timeline de buts : home/away du dernier point (0-0 si vide). */
function finalScore(goals: unknown): { home: number; away: number } {
  if (!Array.isArray(goals) || goals.length === 0) return { home: 0, away: 0 };
  const last = goals[goals.length - 1];
  if (!isObj(last)) return { home: 0, away: 0 };
  const h = pick(last, ["homeScore", "home", "h"]);
  const a = pick(last, ["awayScore", "away", "a"]);
  return { home: typeof h === "number" ? h : 0, away: typeof a === "number" ? a : 0 };
}

/**
 * Marchés « plein temps » dont les noms bet261 piègent le classement générique (relevé 20/12) :
 * « Mi-tps 1X2 », « HT/FT » (1/1, 1/X…), « 1X2 & G/NG », « FTTS » (1 | 2 | Pas de but), « Mi-tps CS »,
 * « Minute du premier but » (1-15…), « 2ème mi-tps - CS », « Total equipe domicile », « 1X2 & Total »…
 * étaient rangés dans 1X2 / CS / BTTS / OU2.5 et écrasaient les vraies cotes du match.
 * Règle : on écarte tout marché de période, d'équipe ou combiné, puis on exige la forme exacte du marché.
 */
const PARTIAL_MARKET = /(mi[\s-]*t(em)?ps|1[èe]re|2[èe]me|half|\bht\b|ht\s*\/\s*ft|domicile|ext[ée]rieur|&|minute|ftts|premier but|multi|pair|impair|total de buts)/i;
const OU_LABEL = /^\s*([<>]|over|under|plus|moins)\s*(\d+[.,]5)?\s*$/i;

/** Marché bet261 retenu pour (nom, issues, contexte) — null si hors périmètre ou de forme inattendue. */
export function bet261Market(name: string, labels: string[], context?: string): string | null {
  const n = name.trim();
  if (PARTIAL_MARKET.test(n)) return null;
  const ls = labels.map((l) => l.trim().toLowerCase());
  // Plus/moins plein temps : nom « +/- », ligne dans betTypeContext {"total":"2.5"} ou dans les issues « > 2.5 »
  if (/^\+\s*\/\s*-$/.test(n) || /^(over|under|o\/u|plus|moins)/i.test(n)) {
    if (ls.length !== 2 || !ls.every((l) => OU_LABEL.test(l))) return null;
    let line: string | undefined;
    try {
      const t = context ? (JSON.parse(context) as { total?: unknown }).total : undefined;
      if (t != null) line = String(t).replace(",", ".");
    } catch {
      /* contexte illisible : ligne lue dans les issues */
    }
    line ??= ls.join(" ").match(/(\d+[.,]5)/)?.[1]?.replace(",", ".");
    return line ? `OU${line}` : null;
  }
  const market = classifyMarket(n, labels);
  const ok =
    market === "1X2" ? ls.length === 3 && ls[0] === "1" && ls[1] === "x" && ls[2] === "2"
    : market === "DC" ? ls.length === 3 && ls.every((l) => ["1x", "x2", "12"].includes(l.replace(/[\s/]/g, "")))
    : market === "BTTS" ? ls.length === 2 && ls.every((l) => ["oui", "non", "yes", "no", "gg", "ng"].includes(l))
    : market === "CS" ? ls.length > 3 && ls.every((l) => /^\d{1,2}\s*[:\-–]\s*\d{1,2}$/.test(l))
    : false;
  return ok ? market : null;
}

/** Issue plus/moins : « > 2.5 » → Over, « < 2.5 » → Under. */
function ouSelection(label: string, index: number): string {
  const l = label.trim().toLowerCase();
  if (/^(>|over|plus)/.test(l)) return "Over";
  if (/^(<|under|moins)/.test(l)) return "Under";
  return index === 0 ? "Over" : "Under";
}

/** Cotes d'un match depuis eventBetTypes (un seul exemplaire par marché : le premier rencontré). */
function oddsOfMatch(externalId: string, eventBetTypes: unknown, odds: OddsInput[]): void {
  if (!Array.isArray(eventBetTypes)) return;
  const seen = new Set<string>();
  for (const bt of eventBetTypes) {
    if (!isObj(bt)) continue;
    const name = toStr(pick(bt, ["name", "marketName"])) ?? "";
    const items = pick(bt, ["eventBetTypeItems", "items", "selections"]);
    if (!Array.isArray(items)) continue;
    const labels = items.map((it) => (isObj(it) ? (toStr(pick(it, ["shortName", "name", "label"])) ?? "") : ""));
    const ctx = pick(bt, ["betTypeContext", "context"]);
    const market = bet261Market(name, labels, typeof ctx === "string" ? ctx : isObj(ctx) ? JSON.stringify(ctx) : undefined);
    if (!market || !KEEP_MARKETS.has(market) || seen.has(market)) continue;
    seen.add(market);
    items.forEach((it, i) => {
      if (!isObj(it)) return;
      const value = parseOdds(pick(it, ["odds", "value", "price", "decimal"]));
      if (value == null) return;
      const selection = market.startsWith("OU") ? ouSelection(labels[i], i) : normalizeSelection(labels[i] || String(i), i, labels.length, market);
      odds.push({ external_id: externalId, market, selection, value });
    });
  }
}

/** Contexte hérité de la journée parente (forme a) : heure de coup d'envoi et numéro de journée. */
interface RoundContext {
  kickoff?: string;
  round?: number;
}

/** Parse un match de liste (forme a). */
function parseListMatch(m: Record<string, unknown>, batch: Bet261Batch, ctx: RoundContext = {}): void {
  const id = toStr(pick(m, ["id", "eventId", "matchId"]));
  if (!id) return;
  const home = teamName(pick(m, ["homeTeam", "home", "homeTeamName"]));
  const away = teamName(pick(m, ["awayTeam", "away", "awayTeamName"]));
  const name = toStr(pick(m, ["name", "title"]));
  const vs = name?.split(/\s+(?:vs|v|-|–)\s+/i);
  const match: MatchInput = {
    external_id: id,
    round: parseRound(pick(m, ["round", "roundNumber"])) ?? ctx.round,
    home_team: home ?? vs?.[0] ?? "",
    away_team: away ?? vs?.[1] ?? "",
    // Heure de coup d'envoi : celle du match si réelle (la sentinelle 0001 est rejetée par parseTime),
    // sinon celle de la journée parente. Indispensable pour ne pronostiquer que la journée ouverte.
    kickoff_at: parseTime(pick(m, ["expectedStart", "startTime", "startDate", "scheduledStart", "estimatedStartDate", "kickoff"])) ?? ctx.kickoff,
    status: "scheduled",
  };
  batch.matches.push(match);
  oddsOfMatch(id, pick(m, ["eventBetTypes", "betTypes", "markets"]), batch.odds);
}

/** Parse un match de playout (forme b) → score final + statut terminé. */
function parsePlayoutMatch(m: Record<string, unknown>, round: number | undefined, batch: Bet261Batch): boolean {
  const id = toStr(pick(m, ["id", "eventId", "matchId"]));
  const goals = pick(m, ["goals", "timeline", "events"]);
  if (!id || !Array.isArray(goals)) return false;
  const { home, away } = finalScore(goals);
  batch.matches.push({
    external_id: id,
    round,
    home_team: "", // le nom vient de la liste (forme a) ; fusionné par alias (external_id) côté store
    away_team: "",
    kickoff_at: parseTime(pick(m, ["expectedStart", "startTime", "startDate", "scheduledStart", "kickoff"])),
    status: "finished",
    home_score: home,
    away_score: away,
  });
  return true;
}

/** Parse le classement (forme d). */
function parseRanking(teams: unknown[], batch: Bet261Batch): void {
  const mapForm = (h: unknown): string | undefined => (Array.isArray(h) ? h.map((x) => String(x).trim().charAt(0).toUpperCase()).join("") : undefined);
  teams.forEach((t, i) => {
    if (!isObj(t)) return;
    const team = teamName(t);
    if (!team) return;
    const won = typeof pick(t, ["won", "wins", "w"]) === "number" ? (pick(t, ["won", "wins", "w"]) as number) : 0;
    const draw = typeof pick(t, ["draw", "drawn", "d"]) === "number" ? (pick(t, ["draw", "drawn", "d"]) as number) : 0;
    const lost = typeof pick(t, ["lost", "losses", "l"]) === "number" ? (pick(t, ["lost", "losses", "l"]) as number) : 0;
    const points = typeof pick(t, ["points", "pts"]) === "number" ? (pick(t, ["points", "pts"]) as number) : won * 3 + draw;
    const row: StandingInput = {
      team,
      position: typeof pick(t, ["position", "rank", "pos"]) === "number" ? (pick(t, ["position", "rank", "pos"]) as number) : i + 1,
      points,
      played: won + draw + lost,
      won,
      drawn: draw,
      lost,
      goals_for: 0, // la source ne fournit pas les buts pour/contre
      goals_against: 0,
      form: mapForm(pick(t, ["history", "form", "lastResults"])),
    };
    batch.standings.push(row);
  });
}

/**
 * Normalise une capture bet261. Après détection réussie, lève NormalizationError si la
 * structure obligatoire est absente ; sinon (non détectée) renvoie un batch neutre vide.
 */
export function normalizeBet261(rawCapture: { url: string; body: string; id?: number }): Bet261Batch {
  const batch: Bet261Batch = { matches: [], odds: [], standings: [], playoutsParsedCount: 0 };
  if (!detectBet261(rawCapture)) return batch;

  let root: unknown;
  try {
    root = JSON.parse(rawCapture.body.replace(/^\s*\d+\s*/, ""));
  } catch {
    throw new NormalizationError(rawCapture.url, "corps non-JSON");
  }

  // Réponse d'erreur du serveur ({code, correlationId} : fin de saison pour getNext=true, 504…) : rien à lire, pas une erreur de lecture
  if (isObj(root) && "correlationId" in root && !("matches" in root) && !("round" in root) && !("rounds" in root)) return batch;

  const isPlayout = /\/playout\b/.test(rawCapture.url);
  const isRanking = /\/ranking\b/.test(rawCapture.url);

  if (isRanking) {
    const teams = isObj(root) ? pick(root, ["teams", "ranking", "standings", "rows", "items"]) : root;
    if (!Array.isArray(teams)) throw new NormalizationError(rawCapture.url, "classement : tableau d'équipes absent");
    parseRanking(teams, batch);
    return batch;
  }

  // Forme réelle des listes : matchs imbriqués dans une ou plusieurs journées ({rounds:[…]} ou {round:{…}}).
  if (isObj(root) && !isPlayout) {
    const rounds = pick(root, ["rounds"]);
    const one = pick(root, ["round"]);
    const list = Array.isArray(rounds) ? rounds : isObj(one) ? [one] : undefined;
    if (list) {
      for (const r of list) {
        if (!isObj(r)) continue;
        const n = parseRound(pick(r, ["roundNumber", "number"]));
        const ctx: RoundContext = { kickoff: parseTime(pick(r, ["expectedStart", "startTime", "startDate"])), round: n != null && n > 0 ? n : undefined };
        const ms = pick(r, ["matches", "events"]);
        // Une réponse « info de journée » sans matchs est légitime : batch vide, pas d'erreur.
        if (Array.isArray(ms)) for (const m of ms) if (isObj(m)) parseListMatch(m, batch, ctx);
      }
      return batch;
    }
  }

  const matches = isObj(root) ? pick(root, ["matches", "events", "items"]) : Array.isArray(root) ? root : undefined;
  if (!Array.isArray(matches)) throw new NormalizationError(rawCapture.url, "liste de matchs absente");

  if (isPlayout) {
    const round = parseRound(rawCapture.url.match(/\/round\/(\d+)/)?.[1]);
    for (const m of matches) if (isObj(m) && parsePlayoutMatch(m, round, batch)) batch.playoutsParsedCount++;
    return batch;
  }

  for (const m of matches) if (isObj(m)) parseListMatch(m, batch);
  return batch;
}
