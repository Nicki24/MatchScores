import { useLiveQuery } from "dexie-react-hooks";
import { Check, X } from "lucide-react";
import { useState } from "react";
import { db } from "../db";
import { buildDiagnostic, diagnosticFileName, RawSummary, type Bet261AdapterStats, type BiasReport, type PeriodicityTestReport, type ProvablyFairReport, type StandingsDiagnostic } from "../core/diagnostic";
import { marketsOf } from "../core/analysis";
import { liveTable } from "../core/liveTable";
import { detectBet261, normalizeBet261 } from "../core/normalize/bet261Adapter";
import { biasMatches, playedRounds } from "../core/predict";
import { METHOD_LABELS, retainedMethod, scoreMethods, type MethodScore } from "../core/quality";
import { renormalize, setSetting } from "../core/store";
import { APP_VERSION, metas, requestCollectorShot, saveFile, setDemo, toast, useRuntime } from "../runtime";
import { useSetting, useViewSource } from "./hooks";
import { Button, Card, cx, Empty, fmtDateTime, fmtTime, Pill, Section, Toggle } from "./kit";

const pct = (v: number) => `${Math.round(v * 100)} %`;

/** Données des dernières 24 heures : la grille porte sur la période de test en cours. */
async function sourceData(source: string) {
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const matches = await db.matches
    .where("updated_at")
    .above(since)
    .filter((m) => m.source_id === source)
    .toArray();
  const keys = matches.map((m) => m.key);
  return {
    matches,
    odds: keys.length ? await db.odds.where("match_key").anyOf(keys).toArray() : [],
    cycles: await db.cycles
      .where("started_at")
      .above(since)
      .filter((c) => c.source_id === source)
      .toArray(),
    checks: keys.length ? await db.checks.where("match_key").anyOf(keys).toArray() : [],
  };
}

function ScoreRow({ s }: { s: MethodScore }) {
  return (
    <Card className="p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="font-semibold">{s.label}</div>
        <div className="flex items-center gap-2">
          <span className="text-lg font-black tabular" data-testid={`score-${s.method}`}>
            {s.total}/20
          </span>
          {s.retained ? <Pill tone="green">Retenue</Pill> : <Pill tone={s.access ? "amber" : "slate"}>{s.access ? "Non retenue" : "Pas de données"}</Pill>}
        </div>
      </div>
      <div className="mt-2 grid grid-cols-1 gap-y-1 sm:grid-cols-2 sm:gap-x-3 text-xs text-slate-400 tabular">
        <span>
          Exactitude (6) : {pct(s.exactness.value)}{" "}
          {s.exactness.mode !== "aucun" && `· ${s.exactness.checked} comparés ${s.exactness.mode === "croisé" ? "avec l'écran" : "à la main"}, ${s.exactness.errors} erreur(s)`}
        </span>
        <span>
          Complétude (4) : {pct(s.completeness.value)} · {s.completeness.detail} ({s.completeness.rounds} j.)
        </span>
        <span>
          Stabilité (4) : {pct(s.stability.value)} · {s.stability.ok}/{s.stability.minutes} min
        </span>
        <span>
          Fraîcheur (3) : {pct(s.freshness.value)}
          {s.freshness.medianLagSeconds != null && ` · retard médian ${Math.round(s.freshness.medianLagSeconds)} s`}
        </span>
        <span>Coût (3) : {pct(s.cost.value)} · gratuit</span>
        <span>Accès sans compte : {s.access ? "oui" : "—"}</span>
      </div>
      {s.eliminated && <div className="mt-2 text-xs text-amber-200">Critère éliminatoire : {s.eliminated}</div>}
    </Card>
  );
}

const BIAS_LABELS: Record<string, string> = { poisson_scores: "Scores vs Poisson", odds_calibration: "Calibration des cotes", runs_home_win: "Mémoire (suites)" };

export function QualityPage() {
  const [source] = useViewSource();
  const [conformity, setConformity] = useSetting("conformity", false);
  const data = useLiveQuery(() => sourceData(source), [source]);
  if (!data) return null;
  const scores = scoreMethods({ ...data, conformity });
  const retained = retainedMethod(scores);
  const checked = new Map(data.checks.map((c) => [c.match_key, c.ok]));
  const toCheck = data.matches
    .filter((m) => data.odds.some((o) => o.match_key === m.key && o.market === "1X2"))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    .slice(0, 20);
  const okCount = data.checks.filter((c) => c.ok).length;
  return (
    <div>
      <p className="mb-4 text-sm text-slate-400">
        Grille du cahier des charges (section 4) calculée sur les données réellement collectées par ce téléphone. Une méthode est retenue avec au
        moins 14/20, aucune erreur d'exactitude et la conformité validée.
      </p>
      <Section title="Notes par méthode">
        <div className="space-y-2">
          {scores.map((s) => (
            <ScoreRow key={s.method} s={s} />
          ))}
        </div>
      </Section>

      <Section title="Tableau de suivi">
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-[11px] uppercase text-slate-500">
              <tr className="[&>th]:px-3 [&>th]:py-2 [&>th]:text-left">
                <th>Source</th>
                <th>Méthode testée</th>
                <th>Date</th>
                <th>Note /20</th>
                <th>Retenue</th>
              </tr>
            </thead>
            <tbody>
              {scores.map((s) => (
                <tr key={s.method} className="border-t border-white/5 [&>td]:px-3 [&>td]:py-2">
                  <td>{source}</td>
                  <td className="whitespace-nowrap">{METHOD_LABELS[s.method]}</td>
                  <td className="whitespace-nowrap">{new Date().toLocaleDateString("fr-FR")}</td>
                  <td className="tabular">{s.total}</td>
                  <td>{s.retained ? "Oui" : "Non"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <p className="mt-2 px-1 text-xs text-slate-400">
          Méthode retenue : <span className="font-semibold text-slate-200">{retained ? retained.label : "aucune pour l'instant"}</span>
        </p>
      </Section>

      <Section title="Conformité (éliminatoire)">
        <Card className="px-4 py-2">
          <Toggle
            testId="conformity"
            label="J'ai lu les conditions d'utilisation de bet261 et cet usage personnel est autorisé"
            hint="À vérifier dans la rubrique Règles / Conditions du site, depuis l'onglet Collecte. La collecte ne contourne aucune protection et ne place aucun pari."
            checked={conformity}
            onChange={setConformity}
          />
        </Card>
      </Section>

      <Section title={`Exactitude : 20 matchs comparés à l'écran (${data.checks.length}/20, ${okCount} identiques)`}>
        {toCheck.length === 0 ? (
          <Empty title="Aucun match à vérifier">Ouvre la page des matchs dans la collecte.</Empty>
        ) : (
          <Card className="divide-y divide-white/5">
            {toCheck.map((m) => {
              const main = marketsOf(data.odds.filter((o) => o.match_key === m.key)).find((x) => x.market === "1X2");
              const state = checked.get(m.key);
              return (
                <div key={m.key} className="flex items-center gap-2 px-3 py-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <div className="truncate">
                      {m.home_team} – {m.away_team} {m.home_score != null && <b className="tabular">({m.home_score}-{m.away_score})</b>}
                    </div>
                    <div className="text-xs text-slate-500 tabular">
                      {fmtTime(m.kickoff_at)} · J{m.round ?? "?"} · {main?.selections.map((s) => s.value.toFixed(2)).join(" / ") ?? "—"}
                    </div>
                  </div>
                  <button
                    className={cx("grid h-8 w-8 place-items-center rounded-lg", state === true ? "bg-home text-on-home" : "bg-ink-700")}
                    onClick={() => db.checks.put({ match_key: m.key, ok: true, checked_at: new Date().toISOString() })}
                    aria-label="Identique"
                  >
                    <Check className="h-4 w-4" />
                  </button>
                  <button
                    className={cx("grid h-8 w-8 place-items-center rounded-lg", state === false ? "bg-rose-400 text-rose-950" : "bg-white/6")}
                    onClick={() => db.checks.put({ match_key: m.key, ok: false, checked_at: new Date().toISOString() })}
                    aria-label="Différent"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              );
            })}
          </Card>
        )}
      </Section>
    </div>
  );
}

export function JournalPage() {
  const cycles = useLiveQuery(() => db.cycles.orderBy("id").reverse().limit(200).toArray(), []);
  if (!cycles) return null;
  if (!cycles.length) return <Empty title="Journal vide">Chaque réponse reçue et chaque minute de collecte y sont consignées (NF3).</Empty>;
  return (
    <Card className="divide-y divide-white/5" >
      {cycles.map((c) => (
        <div key={c.id} className="px-3 py-2 text-xs" data-testid="cycle">
          <div className="flex justify-between gap-2">
            <span className="tabular text-slate-300">{fmtDateTime(c.started_at)}</span>
            <span className="flex gap-1">
              <Pill tone={c.kind === "timer" ? "slate" : c.kind === "dom" ? "cyan" : "green"}>{c.kind === "timer" ? "cycle 1 min" : c.kind}</Pill>
              {c.error ? <Pill tone="red">erreur</Pill> : c.unchanged ? <Pill>inchangé</Pill> : null}
            </span>
          </div>
          {c.url && <div className="mt-0.5 truncate text-slate-500">{c.url}</div>}
          <div className="mt-0.5 text-slate-400 tabular">
            {c.kind === "timer" ? `${c.matches} réponse(s) utiles dans la minute` : `${c.matches} match(s) · ${c.odds} cote(s) · ${c.standings} ligne(s) de classement · ${c.duration_ms} ms`}
            {c.error && <span className="text-rose-300"> · {c.error}</span>}
          </div>
        </div>
      ))}
    </Card>
  );
}

export function SettingsPage() {
  const rt = useRuntime();
  const sources = useLiveQuery(() => db.sources.toArray(), []);
  const [view, setView] = useViewSource();
  const [withShot, setWithShot] = useSetting("diagShot", true);
  const [progress, setProgress] = useState<string>();
  const [pf, setPf] = useState<ProvablyFairReport>();
  const [peri, setPeri] = useState<PeriodicityTestReport>();
  const [bias, setBias] = useState<BiasReport>();
  const counts = useLiveQuery(async () => ({ raw: await db.raw_captures.count(), matches: await db.matches.count(), odds: await db.odds.count(), standings: await db.standings.count() }), []);

  const createDiagnostic = async () => {
    setProgress("Préparation du relevé…");
    const since = new Date(Date.now() - 6 * 3600_000).toISOString();
    const raw = new RawSummary();
    const bet261Stats: Bet261AdapterStats = { detectedCaptures: 0, parsedMatchesFromPlayouts: 0, parseErrors: [] };
    const playoutIds = new Set<string>();
    await db.raw_captures
      .where("captured_at")
      .above(since)
      .each((r) => {
        if (r.source_id !== "bet261") return;
        raw.add(r);
        if (r.kind !== "dom" && detectBet261({ url: r.url, body: r.payload })) {
          bet261Stats.detectedCaptures++;
          try {
            const nb = normalizeBet261({ url: r.url, body: r.payload, id: r.id });
            bet261Stats.parsedMatchesFromPlayouts += nb.playoutsParsedCount;
            if (/\/playout\b/.test(r.url)) for (const m of nb.matches) playoutIds.add(m.external_id);
          } catch (e) {
            if (bet261Stats.parseErrors.length < 20) bet261Stats.parseErrors.push({ url: r.url, message: (e as Error).message });
          }
        }
      });
    const known = await db.aliases.bulkGet([...playoutIds].map((id) => `bet261|${id}`));
    const unmatched = [...playoutIds].filter((_, i) => !known[i]);
    Object.assign(bet261Stats, { playoutMatched: playoutIds.size - unmatched.length, playoutUnmatched: unmatched.length, playoutUnmatchedSample: unmatched.slice(-24) });
    const history = await db.matches.where("source_id").equals("bet261").toArray();
    const playedOutcomes = playedRounds(history);
    const finishedKeys = history.filter((m) => m.status === "finished").map((m) => m.key);
    const biasInput = biasMatches(history, finishedKeys.length ? await db.odds.where("match_key").anyOf(finishedKeys).toArray() : []);
    const cycles = await db.cycles
      .where("started_at")
      .above(since)
      .filter((c) => c.source_id === "bet261")
      .toArray();
    const snaps = await db.standings.where("captured_at").above(new Date(Date.now() - 3 * 3600_000).toISOString()).filter((r) => r.source_id === "bet261").toArray();
    const shown = liveTable(history, snaps, Date.now());
    const groups = new Map<string, typeof snaps>();
    for (const r of snaps) groups.set(`${r.league}|${r.season}|${r.round}`, [...(groups.get(`${r.league}|${r.season}|${r.round}`) ?? []), r]);
    const standings: StandingsDiagnostic = {
      shown: { ...shown, rows: shown.rows.map((r) => ({ position: r.position, team: r.team, played: r.played, points: r.points })) },
      snapshots: [...groups.values()]
        .map((rows) => ({
          round: rows[0].round,
          capturedAt: rows.reduce((a, r) => (r.captured_at > a ? r.captured_at : a), ""),
          teams: rows.length,
          top: rows.sort((a, b) => a.position - b.position).slice(0, 5).map((r) => `${r.position}. ${r.team} ${r.points} pts (${r.played} J)`),
        }))
        .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt))
        .slice(0, 20),
    };
    const screenshot = withShot ? await requestCollectorShot() : undefined;
    const report = buildDiagnostic({
      appVersion: `${APP_VERSION}${rt.nativeVersion ? ` (Android ${rt.nativeVersion})` : ""}`,
      userAgent: navigator.userAgent,
      collectorUrl: rt.collector.url,
      raw,
      cycles,
      metas,
      // Lus ici : le compteur affiché peut ne pas être encore chargé (relevés à 0 match)
      counts: { matches: await db.matches.count(), odds: await db.odds.count(), standings: await db.standings.count() },
      screenshot,
      playedOutcomes,
      bet261Stats,
      biasMatches: biasInput,
      standings,
    });
    setPf(report.provablyFair);
    setPeri(report.periodicityTest);
    setBias(report.biasTest);
    saveFile(diagnosticFileName(), "application/json", JSON.stringify(report, null, 1));
    setProgress(undefined);
    if (!rt.native) toast("Relevé téléchargé");
  };

  return (
    <div>
      <Section title="Sources (F6)">
        <Card className="px-4 py-2">
          {(sources ?? []).map((s) => (
            <Toggle
              key={s.id}
              testId={`source-${s.id}`}
              label={s.name}
              hint={s.id === "demo" ? "Ligue simulée sur le téléphone, pour découvrir l'appli." : `Méthode retenue : ${s.method} · ${s.startUrl ?? ""}`}
              checked={s.enabled}
              onChange={async (v) => {
                await db.sources.update(s.id, { enabled: v });
                if (s.id === "demo") {
                  await setDemo(v);
                  if (v) setView("demo");
                }
              }}
            />
          ))}
          <label className="flex items-center justify-between gap-4 py-2 text-sm">
            <span className="font-medium">Source affichée</span>
            <select className="rounded-lg bg-white/8 px-2 py-1" value={view} onChange={(e) => setView(e.target.value)} data-testid="view-source">
              {(sources ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id}
                </option>
              ))}
            </select>
          </label>
        </Card>
      </Section>

      <Section title="Relevé de diagnostic">
        <Card className="p-4">
          <p className="text-sm text-slate-300">
            Rassemble ce que la collecte a vu sur bet261 ces 6 dernières heures (adresses de données, WebSockets, texte affiché, résultat de la
            lecture). Envoie le fichier pour adapter la lecture au format exact du site. Les données de compte (solde, paiements, connexion) ne
            sont jamais enregistrées.
          </p>
          <Toggle label="Inclure une capture d'écran de la page bet261" hint="Si tu es connecté, ton solde peut y apparaître : décoche alors." checked={withShot} onChange={setWithShot} />
          <Button className="mt-2 w-full" variant="primary" onClick={createDiagnostic} disabled={!!progress} testId="diagnostic">
            {progress ?? "Créer le relevé"}
          </Button>
          {pf && (
            <div className="mt-3 border-t border-slate-800 pt-3 text-sm" data-testid="provably-fair">
              <div className={cx("font-medium", pf.exploitable ? "text-amber-400" : pf.present ? "text-slate-200" : "text-emerald-400")}>
                {pf.exploitable
                  ? "⚠ Champ de graine détecté (serverSeed / nonce / resultHash)"
                  : pf.present
                    ? "Identifiants de round détectés (roundId / gameId), mais aucune graine"
                    : "Aucun champ provably-fair dans les réponses capturées"}
              </div>
              {pf.present && (
                <ul className="mt-2 space-y-1 text-xs text-slate-400">
                  {pf.fields.map((f) => (
                    <li key={f.path} className="tabular">
                      <span className="text-slate-200">{f.field}</span>
                      {f.weak ? " (large)" : ""} · {f.count}× · <span className="break-all">{f.path}</span> = <span className="break-all">{f.example}</span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-xs text-slate-500">
                Les champs détectés sont aussi dans le fichier du relevé (section <code>provablyFair</code>). Un roundId/gameId seul sert à aligner
                les rounds ; seule une graine ou un hash publié avant le résultat rend l'issue reconstructible.
              </p>
            </div>
          )}
        </Card>
      </Section>

      {bias && (
        <Section title="Diagnostic avancé : écarts statistiques (Test C)">
          <Card className="p-4" data-testid="bias-test">
            <div className="flex items-center gap-2">
              <span className={cx("rounded px-2 py-0.5 text-xs font-medium", bias.verdict === "DEVIATION_CONFIRMED" ? "bg-amber-500 text-black" : "bg-slate-700 text-slate-200")}>{bias.verdict}</span>
              <span className="text-xs text-slate-400">{bias.sample} matchs joués</span>
            </div>
            <ul className="mt-2 space-y-1 text-xs text-slate-400 tabular">
              {bias.tests.map((t) => (
                <li key={t.test}>
                  <span className="text-slate-300">{BIAS_LABELS[t.test]}</span>
                  {t.affectsVerdict ? "" : " (descriptif)"} :{" "}
                  {t.ran ? `p Bonferroni = ${t.pTrainBonferroni!.toFixed(4)} · contrôle p = ${t.pHoldout != null ? t.pHoldout.toFixed(4) : "—"} · ${t.confirmed ? "écart confirmé" : "pas d'écart confirmé"}` : t.skipped}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-slate-500">
              Seule une mauvaise calibration des cotes confirmée sur les matchs tenus à l'écart remettrait en cause E[gain] = −marge du bookmaker. Un écart
              au Poisson ne prouve pas un générateur défaillant. Détails dans le relevé (section <code>biasTest</code>).
            </p>
          </Card>
        </Section>
      )}
      {peri && (
        <Section title="Test périodicité (Test B)">
          <Card className="p-4" data-testid="periodicity-test">
            {(() => {
              const r = peri.result;
              const detected = r?.verdict === "STRUCTURE_DETECTED";
              return (
                <>
                  <div className="flex items-center gap-2">
                    <span className={cx("rounded px-2 py-0.5 text-xs font-medium", detected ? "bg-emerald-600 text-white" : "bg-slate-700 text-slate-200")}>
                      {r ? (detected ? "STRUCTURE_DETECTED" : "NULL_EXPECTED") : "échantillon insuffisant"}
                    </span>
                    <span className="text-xs text-slate-400">{peri.sampleSizePlayedMatches} matchs joués</span>
                  </div>
                  {r && (
                    <ul className="mt-2 space-y-0.5 text-xs text-slate-400 tabular">
                      <li>meilleur k : {r.bestK ?? "—"} · I(O;B) = {r.bestStat.toFixed(4)} nats</li>
                      <li>p brute = {r.pRaw.toFixed(4)} · p Bonferroni = {r.pCorrBonferroni.toFixed(4)} ({r.candidatesScanned.length} k testés)</li>
                      <li>confirmé hors échantillon : {r.outOfSampleConfirmed ? "oui" : "non"}</li>
                    </ul>
                  )}
                  <p className="mt-2 text-xs text-slate-500">
                    Vérité de fond : si ce test reste NULL_EXPECTED (ou non confirmé hors échantillon), aucune structure exploitable n'existe et
                    E[gain] = −marge du bookmaker pour toute mise. Détails dans le relevé (section <code>periodicityTest</code>).
                  </p>
                </>
              );
            })()}
          </Card>
        </Section>
      )}

      <Section title="Données">
        <Card className="space-y-3 p-4">
          <div className="text-xs text-slate-400 tabular">
            {counts?.raw ?? 0} captures brutes (3 jours au plus) · {counts?.matches ?? 0} matchs · {counts?.odds ?? 0} cotes · {counts?.standings ?? 0} lignes de classement
          </div>
          <Button
            className="w-full"
            onClick={async () => {
              setProgress("Re-normalisation…");
              await renormalize(db, (d, t) => setProgress(`Re-normalisation ${d}/${t}`));
              setProgress(undefined);
              toast("Captures re-normalisées");
            }}
            disabled={!!progress}
          >
            Re-normaliser les captures brutes (F7)
          </Button>
          <Button
            className="w-full"
            variant="danger"
            onClick={async () => {
              if (!confirm("Effacer toutes les données collectées ?")) return;
              await Promise.all([db.raw_captures.clear(), db.matches.clear(), db.aliases.clear(), db.odds.clear(), db.standings.clear(), db.cycles.clear(), db.checks.clear()]);
              db.streams.clear();
              await setSetting(db, "viewSource", "bet261");
              toast("Données effacées");
            }}
          >
            Tout effacer
          </Button>
        </Card>
      </Section>

      <Section title="À propos">
        <Card className="space-y-2 p-4 text-sm text-slate-300">
          <p>MatchScores {APP_VERSION}{rt.nativeVersion ? ` · appli ${rt.nativeVersion}` : ""}. Les données restent sur ce téléphone.</p>
          <p>
            Les matchs virtuels sont tirés par un générateur aléatoire : l'historique sert aux statistiques descriptives, pas à prédire le prochain
            résultat. L'appli ne place aucun pari.
          </p>
          <p className="text-amber-200/90">Jeu responsable : fixe-toi une limite, ne cherche pas à te refaire, fais des pauses. Interdit aux mineurs.</p>
        </Card>
      </Section>
    </div>
  );
}
