import { useLiveQuery } from "dexie-react-hooks";
import { ArrowLeft, Radio } from "lucide-react";
import { db } from "../db";
import { favourite, headToHead, marketLabel, marketsOf, pct, selectionLabel, teamForm } from "../core/analysis";
import { teamKey } from "../core/normalize/util";
import { openingMarkets, outcomeOf, predict } from "../core/predict";
import { currentAndNextRound } from "../core/upcoming";
import type { MatchRow } from "../core/types";
import { useLiveTable, useMatches, useOddsFor, useTick, useViewSource } from "./hooks";
import { Button, Card, choiceLabel, ConfidencePill, Countdown, cx, Empty, FormChips, ago, fmtDateTime, fmtTime, Notice, OddsBar, Pill, scoreLabel, Section } from "./kit";

const COLORS: Record<string, string> = { "1": "var(--color-home)", X: "var(--color-draw)", "2": "var(--color-away)" };

export function Disclaimer() {
  return (
    <Notice title="Des probabilités, jamais des certitudes" testId="disclaimer">
      Les matchs virtuels sont tirés au sort par un générateur aléatoire : les pronostics sont des probabilités calculées à partir des cotes, jamais
      des certitudes. MatchScores ne place aucun pari. Jouer comporte des risques : mise uniquement ce que tu peux perdre.
    </Notice>
  );
}

export function roundTitle(m: MatchRow) {
  return [m.league ?? "Ligue", m.season ? `Saison ${m.season}` : null, m.round != null ? `Journée ${m.round}` : null].filter(Boolean).join(" · ");
}

export function groupByRound(ms: MatchRow[]) {
  const groups = new Map<string, MatchRow[]>();
  for (const m of ms) {
    const k = roundTitle(m);
    groups.set(k, [...(groups.get(k) ?? []), m]);
  }
  return [...groups.entries()];
}

/** Match commencé (direct, ou coup d'envoi passé sans résultat encore arrivé). */
const isPlaying = (m: MatchRow, now: number) => m.status === "live" || (m.kickoff_at != null && Date.parse(m.kickoff_at) <= now);

export function MatchesPage({ onOpen, onCollect, onDemo }: { onOpen: (key: string) => void; onCollect: () => void; onDemo: () => void }) {
  const [source] = useViewSource();
  const matches = useMatches(source);
  useTick(15_000);
  const now = Date.now();
  // Comme bet261 : la journée en cours (coup d'envoi passé depuis moins de 3 min, résultat pas encore
  // arrivé) puis la prochaine journée ouverte. Avant, tout match non terminé relu récemment restait affiché :
  // une journée déjà jouée dont le résultat n'avait pas été rattaché restait figée en tête.
  const upcoming = currentAndNextRound(matches ?? [], now);
  const odds = useOddsFor(upcoming.map((m) => m.key));

  if (matches && matches.length === 0) {
    return (
      <div>
        <Disclaimer />
        <Card className="p-5">
          <div className="text-lg font-bold">Aucun match pour l'instant</div>
          <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm text-slate-300">
            <li>Ouvre l'onglet « Collecte » : bet261 s'affiche dans l'appli.</li>
            <li>Va dans Virtuels → Football → English League (pas besoin de te connecter).</li>
            <li>Laisse la page ouverte quelques secondes, puis reviens ici.</li>
          </ol>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="primary" onClick={onCollect} testId="go-collect">
              Ouvrir la collecte
            </Button>
            <Button onClick={onDemo} testId="go-demo">
              Essayer avec la démo
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  const favourites = upcoming
    .map((m) => ({ m, f: favourite(marketsOf(odds?.get(m.key) ?? [])) }))
    .filter((x) => x.f)
    .sort((a, b) => b.f!.probability - a.f!.probability)
    .slice(0, 3);

  return (
    <div>
      <Disclaimer />
      {upcoming.length === 0 && <Empty title="Pas de match à venir en ce moment">Les nouveaux matchs apparaissent dès que la page des matchs est ouverte dans l'onglet Collecte.</Empty>}
      {groupByRound(upcoming).map(([title, ms]) => (
        <Section
          key={title}
          title={title}
          right={
            <span className="shrink-0 text-xs text-slate-400">
              {isPlaying(ms[0], now) ? `${ms.length} matchs` : <Countdown at={ms[0].kickoff_at} />}
            </span>
          }
        >
          <div className="space-y-2">
            {ms.map((m) => {
              const markets = marketsOf(odds?.get(m.key) ?? []);
              const main = markets.find((x) => x.market === "1X2") ?? markets.find((x) => x.market === "12");
              const fav = favourite(markets);
              return (
                <Card key={m.key} className="min-w-0 overflow-hidden p-3.5" onClick={() => onOpen(m.key)}>
                  <div data-testid="match-card" className="min-w-0 space-y-2.5">
                    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
                      <div className="truncate text-[15px] font-semibold" data-testid="home">
                        {m.home_team}
                      </div>
                      <div className="flex shrink-0 flex-col items-center text-xs text-slate-400">
                        {isPlaying(m, now) ? (
                          <>
                            <Pill tone="red">
                              <Radio className="h-3 w-3" /> Direct
                            </Pill>
                            {m.home_score != null && (
                              <span className="mt-0.5 font-display text-lg font-bold text-slate-100 tabular">
                                {m.home_score}-{m.away_score}
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="font-display tabular">{fmtTime(m.kickoff_at)}</span>
                        )}
                      </div>
                      <div className="truncate text-right text-[15px] font-semibold" data-testid="away">
                        {m.away_team}
                      </div>
                    </div>
                    {main && <OddsBar selections={main.selections} />}
                    {(main || fav) && (
                      <div className="flex min-w-0 items-center justify-between gap-2 text-xs text-slate-400 tabular">
                        <span className="shrink-0">{main?.selections.map((x) => pct(x.probability)).join(" · ")}</span>
                        {fav && (
                          <span className="min-w-0 truncate text-right">
                            Plus probable : <span className="font-semibold text-slate-200">{selectionLabel(fav.market, fav.selection, m)}</span>
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        </Section>
      ))}
      {favourites.length > 0 && (
        <Section title="Issues les plus probables selon les cotes">
          <Card className="divide-y divide-white/5">
            {favourites.map(({ m, f }) => (
              <div key={m.key} className="flex min-h-11 cursor-pointer items-center justify-between gap-3 px-3 py-2 text-sm" onClick={() => onOpen(m.key)}>
                <span className="min-w-0 truncate">
                  {selectionLabel(f!.market, f!.selection, m)} <span className="text-slate-500">· {m.home_team} – {m.away_team}</span>
                </span>
                <span className="shrink-0 font-display tabular text-slate-300">
                  {pct(f!.probability)} · {f!.odds.toFixed(2)}
                </span>
              </div>
            ))}
            <p className="px-3 py-2 text-[11px] text-slate-500">Probabilités déduites des cotes, marge du bookmaker retirée. Ce ne sont pas des certitudes.</p>
          </Card>
        </Section>
      )}
    </div>
  );
}

/** Heure de coup d'envoi (sinon première lecture) : ordre réel des journées, même relues plus tard. */
const playedAt = (m: MatchRow) => m.kickoff_at ?? m.first_seen_at;

export function ResultsPage({ onOpen }: { onOpen: (key: string) => void }) {
  const [source] = useViewSource();
  const matches = useMatches(source, 800);
  useTick(5000);
  const now = Date.now();
  const started = (m: MatchRow) => Date.parse(playedAt(m)) <= now;
  // Plus récents d'abord, par coup d'envoi : une ancienne journée relue sur la page ne remonte plus en tête.
  // Jamais de score avant le coup d'envoi de son match.
  const finished = (matches ?? [])
    .filter((m) => m.status === "finished" && m.home_score != null && started(m))
    .sort((a, b) => playedAt(b).localeCompare(playedAt(a)) || (b.round ?? 0) - (a.round ?? 0))
    .slice(0, 120);
  // Journée commencée dont le résultat n'est pas encore arrivé (au plus 5 min)
  const playing = (matches ?? [])
    .filter((m) => m.status !== "finished" && m.kickoff_at && started(m) && now - Date.parse(m.kickoff_at) < 5 * 60_000)
    .sort((a, b) => a.home_team.localeCompare(b.home_team));
  if (matches && !finished.length && !playing.length)
    return <Empty title="Aucun résultat enregistré">Les scores s'ajoutent dès le coup d'envoi de chaque journée, tant que bet261 est ouvert dans l'onglet Collecte.</Empty>;
  const row = (m: MatchRow, live: boolean) => (
    <div
      key={m.key}
      data-testid={live ? "playing-row" : "result-row"}
      className="grid min-h-11 cursor-pointer grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 px-3 py-2 text-sm"
      onClick={() => onOpen(m.key)}
    >
      <span className="truncate text-right">{m.home_team}</span>
      {live ? (
        <span className="rounded-md bg-rose-500/15 px-2 py-0.5 text-xs font-semibold text-rose-200 tabular">{m.home_score != null ? `${m.home_score} - ${m.away_score}` : "en cours"}</span>
      ) : (
        <span className="rounded-md bg-ink-700 px-2 py-0.5 font-display font-bold tabular">
          {m.home_score} - {m.away_score}
        </span>
      )}
      <span className="truncate">{m.away_team}</span>
    </div>
  );
  return (
    <div>
      {groupByRound(playing).map(([title, ms]) => (
        <Section key={`live-${title}`} title={title} right={<Pill tone="red">En cours · résultat en attente</Pill>}>
          <Card className="divide-y divide-white/5">{ms.map((m) => row(m, true))}</Card>
        </Section>
      ))}
      {groupByRound(finished).map(([title, ms]) => (
        <Section key={title} title={title} right={<span className="shrink-0 text-xs text-slate-400 tabular">{fmtTime(playedAt(ms[0]))}</span>}>
          <Card className="divide-y divide-white/5">{ms.map((m) => row(m, false))}</Card>
        </Section>
      ))}
    </div>
  );
}

/** 3, 4, 5, 9 → « 3–5, 9 » */
export function compactRounds(rs: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < rs.length; ) {
    let j = i;
    while (j + 1 < rs.length && rs[j + 1] === rs[j] + 1) j++;
    out.push(j > i ? `${rs[i]}–${rs[j]}` : String(rs[i]));
    i = j + 1;
  }
  return out.join(", ");
}

export function StandingsPage() {
  const [source] = useViewSource();
  const table = useLiveTable(source);
  const rows = table?.rows ?? [];
  if (table && !rows.length) return <Empty title="Classement indisponible">Il apparaît dès que des résultats ou un classement ont été collectés.</Empty>;
  if (!table) return null;
  const sourceLine =
    table.baseRound === 0
      ? "Calculé avec les résultats collectés de la saison."
      : table.round > table.baseRound
        ? `Classement lu sur bet261 après la journée ${table.baseRound}, mis à jour avec les résultats des journées ${table.baseRound + 1}–${table.round}.`
        : `Classement lu sur bet261 ${ago(table.baseAt)}.`;
  return (
    <Section title={`Classement${table.league ? ` — ${table.league}` : ""}${table.round ? ` · après la journée ${table.round}` : ""}`}>
      <p className="mb-2 px-1 text-xs text-slate-400" data-testid="standings-source">
        {sourceLine}
      </p>
      {table.missingRounds.length > 0 && (
        <div className="mb-3 rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-xs text-amber-100" data-testid="standings-missing">
          Incomplet : il manque des résultats {table.missingRounds.length === 1 ? "de la journée" : "des journées"} {compactRounds(table.missingRounds)} (collecte
          interrompue). Pour le recaler, affiche une fois la page Classement de l'English League dans l'onglet Collecte.
        </div>
      )}
      <Card className="overflow-x-auto">
        <table className="w-full text-sm tabular" data-testid="standings">
          <thead className="text-[11px] uppercase text-slate-500">
            <tr className="[&>th]:px-2 [&>th]:py-2 [&>th]:text-right [&>th:nth-child(2)]:text-left">
              <th>#</th>
              <th>Équipe</th>
              <th>J</th>
              <th className="hidden min-[480px]:table-cell">G</th>
              <th className="hidden min-[480px]:table-cell">N</th>
              <th className="hidden min-[480px]:table-cell">P</th>
              <th>Diff</th>
              <th>Pts</th>
              <th>Forme</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.team} className="border-t border-white/5 [&>td]:px-2 [&>td]:py-1.5 [&>td]:text-right [&>td:nth-child(2)]:text-left">
                <td className="text-slate-400">{r.position}</td>
                <td className="whitespace-nowrap font-medium">{r.team}</td>
                <td>{r.played}</td>
                <td className="hidden min-[480px]:table-cell">{r.won ?? "—"}</td>
                <td className="hidden min-[480px]:table-cell">{r.drawn ?? "—"}</td>
                <td className="hidden min-[480px]:table-cell">{r.lost ?? "—"}</td>
                <td>{table.goalsUnknown ? "—" : r.goals_for - r.goals_against}</td>
                <td className="font-bold">{r.points}</td>
                <td>
                  <FormChips form={r.form} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </Section>
  );
}

export function MatchDetail({ matchKey, onClose }: { matchKey: string; onClose: () => void }) {
  const m = useLiveQuery(() => db.matches.get(matchKey), [matchKey]);
  const odds = useLiveQuery(() => db.odds.where("match_key").equals(matchKey).toArray(), [matchKey]);
  const all = useMatches(m?.source_id ?? "", 2000);
  const table = useLiveTable(m?.source_id ?? "");
  if (!m) return null;
  const markets = marketsOf(odds ?? []);
  // Match terminé : le pronostic d'avant-match (premières cotes relevées), comparé au résultat
  const finished = m.status === "finished" && m.home_score != null && m.away_score != null;
  const pred = predict(finished ? openingMarkets(odds ?? []) : markets);
  const forms = [teamForm(m.home_team, all ?? [], m), teamForm(m.away_team, all ?? [], m)];
  const h2h = headToHead(m.home_team, m.away_team, (all ?? []).filter((x) => x.key !== m.key));
  const lastStand = (table?.rows ?? []).reduce<Record<string, number>>((acc, r) => {
    const k = teamKey(r.team);
    acc[k] = r.position;
    return acc;
  }, {});
  return (
    <div className="fixed inset-0 z-40 overflow-y-auto bg-ink-950 safe-bottom" data-testid="match-detail">
      <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-white/5 bg-ink-950/95 px-3 py-2 backdrop-blur">
        <button className="grid h-11 w-11 place-items-center rounded-lg bg-ink-700" onClick={onClose} aria-label="Retour">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="min-w-0 text-sm text-slate-400">{roundTitle(m)}</div>
      </div>
      <div className="mx-auto max-w-xl p-4">
        <Card className="p-4">
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 text-center">
            <div>
              <div className="font-bold">{m.home_team}</div>
              <div className="mt-1 text-xs text-slate-400">{lastStand[teamKey(m.home_team)] ? `${lastStand[teamKey(m.home_team)]}e` : ""}</div>
            </div>
            <div className="font-display text-2xl font-bold tabular">{m.home_score != null ? `${m.home_score} - ${m.away_score}` : fmtTime(m.kickoff_at)}</div>
            <div>
              <div className="font-bold">{m.away_team}</div>
              <div className="mt-1 text-xs text-slate-400">{lastStand[teamKey(m.away_team)] ? `${lastStand[teamKey(m.away_team)]}e` : ""}</div>
            </div>
          </div>
          <div className="mt-3 flex justify-center gap-2">
            <Pill tone={m.status === "finished" ? "slate" : m.status === "live" ? "red" : "green"}>
              {m.status === "finished" ? "Terminé" : m.status === "live" ? "En direct" : "À venir"}
            </Pill>
            <Pill tone="cyan">Vu par : {m.methods.join(", ")}</Pill>
          </div>
        </Card>

        <Section title="Cotes et probabilités (marge retirée)">
          {markets.length === 0 ? (
            <Empty title="Pas de cotes enregistrées" />
          ) : (
            <div className="space-y-2">
              {markets.map((mk) => (
                <Card key={mk.market} className="p-3">
                  <div className="mb-2 flex justify-between text-xs text-slate-400">
                    <span className="font-semibold text-slate-200">{marketLabel(mk.market)}</span>
                    <span>marge {pct(Math.max(0, mk.margin))} · {fmtTime(mk.updated_at)}</span>
                  </div>
                  <div className="space-y-1.5">
                    {mk.selections.map((s) => (
                      <div key={s.selection} className="flex items-center gap-2 text-sm">
                        <span className="w-28 truncate">{selectionLabel(mk.market, s.selection, m)}</span>
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/8">
                          <div className="h-full rounded-full" style={{ width: `${s.probability * 100}%`, background: COLORS[s.selection] ?? "var(--color-home)" }} />
                        </div>
                        <span className="w-10 text-right text-xs text-slate-400 tabular">{pct(s.probability)}</span>
                        <span className="w-12 text-right font-display font-bold tabular">{s.value.toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                  {mk.selections.some((s) => s.history.length > 1) && (
                    <div className="mt-2 text-[11px] text-slate-500">
                      Évolution :{" "}
                      {mk.selections
                        .filter((s) => s.history.length > 1)
                        .map((s) => `${s.selection} ${s.history.map((h) => h.value.toFixed(2)).join(" → ")}`)
                        .join(" · ")}
                    </div>
                  )}
                </Card>
              ))}
            </div>
          )}
        </Section>

        {pred && (
          <Section title={finished ? "Pronostic d'avant-match" : "Pronostic (d'après les cotes)"}>
            <Card className="p-3">
              <div data-testid="detail-prediction">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="min-w-0">
                    Résultat le plus probable : <b>{choiceLabel(pred.outcome, m)}</b>
                  </span>
                  {finished ? (
                    <Pill tone={pred.outcome.selection === outcomeOf(m) ? "green" : "red"}>{pred.outcome.selection === outcomeOf(m) ? "Réussi" : "Raté"}</Pill>
                  ) : (
                    <ConfidencePill c={pred.confidence} />
                  )}
                </div>
                <div className="mt-1 text-xs text-slate-400 tabular">
                  {pct(pred.outcome.probability)} · risque {pct(1 - pred.outcome.probability)} · double chance : {choiceLabel(pred.safest, m)} (
                  {pct(pred.safest.probability)})
                </div>
                <div className="mt-3 text-xs font-semibold text-slate-300">
                  Scores exacts les plus probables {pred.scoreSource === "marché" ? "(cotes du score exact)" : "(modèle de buts ajusté sur les cotes)"}
                </div>
                <div className="mt-1.5 space-y-1">
                  {pred.scores.map((s) => (
                    <div key={scoreLabel(s)} className="flex items-center gap-2 text-sm" data-testid="detail-score">
                      <span className={cx("w-10 font-bold tabular", finished && s.home === m.home_score && s.away === m.away_score && "text-home")}>{scoreLabel(s)}</span>
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/8">
                        <div className="h-full rounded-full bg-away/80" style={{ width: `${(s.probability / pred.scores[0].probability) * 100}%` }} />
                      </div>
                      <span className="w-10 text-right text-xs text-slate-400 tabular">{pct(s.probability)}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center text-[11px] leading-tight text-slate-400">
                  <div className="rounded-lg bg-ink-800 p-2">
                    <div className="font-display text-sm font-bold text-slate-100 tabular">
                      {pred.expected.home.toFixed(1)} – {pred.expected.away.toFixed(1)}
                    </div>
                    buts attendus
                  </div>
                  <div className="rounded-lg bg-ink-800 p-2">
                    <div className="font-display text-sm font-bold text-slate-100 tabular">{pct(pred.over25)}</div>
                    plus de 2,5 buts
                  </div>
                  <div className="rounded-lg bg-ink-800 p-2">
                    <div className="font-display text-sm font-bold text-slate-100 tabular">{pct(pred.btts)}</div>
                    les deux marquent
                  </div>
                </div>
              </div>
            </Card>
          </Section>
        )}

        <Section title="Forme récente (5 derniers matchs collectés)">
          <Card className="divide-y divide-white/5">
            {forms.map((f) => (
              <div key={f.team} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                <span className="truncate font-medium">{f.team}</span>
                <span className="flex items-center gap-2 text-xs text-slate-400 tabular">
                  {f.played ? `${f.goalsFor} but${f.goalsFor > 1 ? "s" : ""} marqué${f.goalsFor > 1 ? "s" : ""} · ${f.goalsAgainst} encaissé${f.goalsAgainst > 1 ? "s" : ""}` : "pas encore de résultat"}
                  <FormChips form={f.form} />
                </span>
              </div>
            ))}
          </Card>
        </Section>

        <Section title="Confrontations précédentes">
          {h2h.length === 0 ? (
            <Empty title="Aucune confrontation enregistrée" />
          ) : (
            <Card className="divide-y divide-white/5">
              {h2h.map((x) => (
                <div key={x.key} className="grid grid-cols-[1fr_auto_1fr] gap-2 px-3 py-2 text-sm">
                  <span className="truncate text-right">{x.home_team}</span>
                  <span className="font-bold tabular">
                    {x.home_score} - {x.away_score}
                  </span>
                  <span className="truncate">{x.away_team}</span>
                </div>
              ))}
            </Card>
          )}
        </Section>
        <p className="pb-6 text-center text-[11px] text-slate-500">
          Première capture {fmtDateTime(m.first_seen_at)} · mise à jour {fmtDateTime(m.updated_at)}
        </p>
        <Button className="mb-8 w-full" onClick={onClose}>
          Fermer
        </Button>
      </div>
    </div>
  );
}

