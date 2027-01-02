/**
 * Classement « du moment » de la saison virtuelle en cours.
 *
 * bet261 n'envoie aucun classement dans son API (les champs points/position des équipes restent à 0) :
 * l'appli ne lit un classement que quand la page Classement de bet261 est affichée dans la collecte.
 * Une saison ne dure qu'environ 76 min (38 journées toutes les 2 min) : ce classement lu est vite dépassé,
 * voire d'une saison précédente. On repart donc du dernier classement lu DANS LA SAISON EN COURS et on y
 * ajoute les résultats collectés des journées suivantes ; sans classement lu, on le calcule à partir des
 * résultats de la saison. Les journées dont il manque des résultats sont signalées.
 */
import type { FormLetter } from "./analysis";
import { teamKey } from "./normalize/util";
import type { MatchRow, StandingRow } from "./types";

export interface LiveRow {
  team: string;
  position: number;
  played: number;
  won?: number;
  drawn?: number;
  lost?: number;
  goals_for: number;
  goals_against: number;
  points: number;
  form: FormLetter[];
}

export interface LiveTable {
  rows: LiveRow[];
  /** Dernière journée comptée. */
  round: number;
  /** Journée du classement lu sur bet261 servant de base (0 : calculé seulement avec les résultats). */
  baseRound: number;
  baseAt?: string;
  /** Journées de la saison (après la base) dont tous les résultats n'ont pas été collectés. */
  missingRounds: number[];
  /** Les buts de la base sont inconnus (bet261 ne les donne pas toujours) : différence de buts incomplète. */
  goalsUnknown: boolean;
  league?: string;
}

const DEFAULT_ROUND_MS = 120_000;
const timeOf = (m: MatchRow) => Date.parse(m.kickoff_at ?? m.first_seen_at);

/** Écart entre deux journées, mesuré sur les coups d'envoi collectés (2 min sur bet261). */
export function roundInterval(games: MatchRow[]): number {
  const byRound = new Map<number, number>();
  for (const g of games) if (g.round != null && g.kickoff_at) byRound.set(g.round, Math.min(byRound.get(g.round) ?? Infinity, timeOf(g)));
  const pts = [...byRound.entries()].sort((a, b) => a[1] - b[1]);
  const steps: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const dr = pts[i][0] - pts[i - 1][0];
    const dt = pts[i][1] - pts[i - 1][1];
    if (dr > 0 && dt > 0 && dt < 20 * 60_000) steps.push(dt / dr);
  }
  if (!steps.length) return DEFAULT_ROUND_MS;
  steps.sort((a, b) => a - b);
  return steps[Math.floor(steps.length / 2)];
}

/**
 * Résultats de la saison en cours, déjà joués à `now` (coup d'envoi passé). Une saison se reconnaît à son
 * début estimé (coup d'envoi − (journée − 1) × écart) : robuste aux trous de collecte.
 */
export function currentSeason(matches: MatchRow[], now: number): { games: MatchRow[]; start?: number; interval: number } {
  const played = matches.filter((m) => m.status === "finished" && m.home_score != null && m.away_score != null && m.round != null && timeOf(m) <= now);
  const interval = roundInterval(played);
  if (!played.length) return { games: [], interval };
  const startOf = (m: MatchRow) => timeOf(m) - (m.round! - 1) * interval;
  const last = played.reduce((a, b) => (timeOf(b) > timeOf(a) ? b : a));
  const start = startOf(last);
  const games = played.filter((m) => Math.abs(startOf(m) - start) <= 6 * 60_000 && (!last.league || !m.league || m.league === last.league));
  return { games: games.sort((a, b) => timeOf(a) - timeOf(b)), start: Math.min(...games.map(startOf)), interval };
}

const sortRows = (rows: LiveRow[]) => {
  rows.sort((x, y) => y.points - x.points || y.goals_for - y.goals_against - (x.goals_for - x.goals_against) || y.goals_for - x.goals_for || x.team.localeCompare(y.team));
  rows.forEach((r, i) => (r.position = i + 1));
  return rows;
};

const FORM: Record<string, FormLetter> = { V: "V", W: "V", N: "N", D: "D", L: "D", P: "D" };
function baseForm(raw?: string): FormLetter[] {
  if (!raw) return [];
  const s = raw.toUpperCase().replace(/[^WDLVNP]/g, "");
  const english = /[WL]/.test(s);
  return [...s].map((c) => (english && c === "D" ? "N" : FORM[c]));
}

/** Classement lu de la saison en cours le plus avancé (au plus une journée d'avance sur les résultats). */
function pickBase(snapshots: StandingRow[], start: number | undefined, interval: number, lastRound: number): StandingRow[] {
  const groups = new Map<string, StandingRow[]>();
  for (const s of snapshots) {
    const k = `${s.league}|${s.season}|${s.round}`;
    groups.set(k, [...(groups.get(k) ?? []), s]);
  }
  const valid = [...groups.values()]
    .map((rows) => ({ rows, round: rows[0].round, at: rows.reduce((a, r) => (r.captured_at > a ? r.captured_at : a), "") }))
    .filter((g) => start == null || (Date.parse(g.at) >= start - interval / 2 && g.round <= lastRound + 1));
  valid.sort((a, b) => b.round - a.round || b.at.localeCompare(a.at));
  return valid[0]?.rows ?? [];
}

export function liveTable(matches: MatchRow[], snapshots: StandingRow[], now: number): LiveTable {
  const { games, start, interval } = currentSeason(matches, now);
  const lastRound = games.length ? Math.max(...games.map((g) => g.round!)) : 0;
  const base = pickBase(snapshots, start, interval, lastRound);
  const baseRound = base[0]?.round ?? 0;

  const rows = new Map<string, LiveRow>();
  for (const s of base) {
    rows.set(teamKey(s.team), {
      team: s.team,
      position: s.position,
      played: s.played,
      won: s.won,
      drawn: s.drawn,
      lost: s.lost,
      goals_for: s.goals_for,
      goals_against: s.goals_against,
      points: s.points,
      form: baseForm(s.form),
    });
  }
  const goalsUnknown = base.some((s) => s.played > 0) && base.every((s) => s.goals_for === 0 && s.goals_against === 0);
  const row = (team: string) => {
    const k = teamKey(team);
    if (!rows.has(k)) rows.set(k, { team, position: 0, played: 0, won: 0, drawn: 0, lost: 0, goals_for: 0, goals_against: 0, points: 0, form: [] });
    return rows.get(k)!;
  };
  const counted = new Map<number, number>();
  for (const g of games) {
    if (g.round! <= baseRound) continue;
    counted.set(g.round!, (counted.get(g.round!) ?? 0) + 1);
    const h = row(g.home_team);
    const a = row(g.away_team);
    const hs = g.home_score!;
    const as = g.away_score!;
    const res = (r: LiveRow, gf: number, ga: number) => {
      r.played++;
      r.goals_for += gf;
      r.goals_against += ga;
      const l: FormLetter = gf > ga ? "V" : gf < ga ? "D" : "N";
      r.points += l === "V" ? 3 : l === "N" ? 1 : 0;
      if (l === "V" && r.won != null) r.won++;
      if (l === "N" && r.drawn != null) r.drawn++;
      if (l === "D" && r.lost != null) r.lost++;
      r.form = [...r.form, l].slice(-5);
    };
    res(h, hs, as);
    res(a, as, hs);
  }

  const round = Math.max(baseRound, lastRound);
  // Une journée complète = une rencontre par paire d'équipes (10 pour les 20 équipes de bet261)
  const perRound = Math.max(1, Math.floor(rows.size / 2), ...counted.values());
  const missingRounds: number[] = [];
  for (let r = baseRound + 1; r <= round; r++) if ((counted.get(r) ?? 0) < perRound) missingRounds.push(r);

  return {
    rows: sortRowsKeepingBase([...rows.values()], base.length > 0 && round === baseRound),
    round,
    baseRound,
    baseAt: base.length ? base.reduce((a, r) => (r.captured_at > a ? r.captured_at : a), "") : undefined,
    missingRounds,
    goalsUnknown,
    league: base[0]?.league || games.at(-1)?.league,
  };
}

/** Classement lu sans résultat ajouté : on garde l'ordre exact de bet261 (ses critères de départage). */
function sortRowsKeepingBase(rows: LiveRow[], keep: boolean): LiveRow[] {
  return keep ? rows.sort((a, b) => a.position - b.position) : sortRows(rows);
}
