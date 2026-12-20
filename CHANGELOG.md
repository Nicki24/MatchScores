# Journal des modifications

## 2026-12-20 (journées figées : l'API bet261 n'était plus lue)

Constat (captures 17:09/17:10) : Pronos restait sur une journée « 17:24 » que bet261 n'affichait pas.
Analyse sur les corps réels du relevé :

- **`bet261Adapter.ts` ne lisait pas les vraies réponses de liste.** Elles imbriquent les matchs dans
  la journée — `/{id}/matches` → `{rounds:[{expectedStart, roundNumber, matches}]}`, `/round/{N}` →
  `{round:{expectedStart, matches}}` — alors que l'adaptateur cherchait `matches` à la racine et levait
  « liste de matchs absente ». Depuis l'adaptateur dédié, **aucune journée ni cote n'arrivait par l'API** :
  les pronos ne venaient que du texte affiché (méthode D), à l'heure peu fiable (journée fantôme 17:24).
  Corrigé : parcours de `rounds`/`round`, heure de coup d'envoi **héritée de la journée** (le match porte
  la sentinelle `0001`), numéro de journée lu sur le match (`roundNumber` vaut 0 sur `/round/{N}`).
  Une réponse « info de journée » sans matchs n'est plus une erreur.
- **URL de rejeu des résultats fausse** : le chemin réel est `…/instantleagues/round/{N}/playout`, sans
  identifiant d'instance. Et comme les numéros de journée reviennent à chaque saison (~76 min), on ne
  rejoue que les journées commencées depuis moins de 30 min, triées par heure.
- **Store** : un résultat de match jamais listé créait une ligne anonyme (`pair = "|"`), toutes fusionnées
  entre elles ; un résultat appliqué écrasait le couple avec des noms vides. Corrigé, et l'heure API
  (B/C) corrige désormais une heure déduite du texte. `pruneStorage` retire les lignes anonymes héritées.
- **Pronos** : quand l'API fournit la journée ouverte, les journées déduites du seul texte sont ignorées.
- Tests : `tests/unit/bet261Flow.test.ts` (7 cas, flux réel de bout en bout sur base IndexedDB simulée),
  formes imbriquées dans `bet261Adapter.test.ts`, `replayPlan.test.ts` réécrit, préférence API dans
  `upcoming.test.ts`. 91 tests verts, build + e2e OK.

## 2026-12-20 (fiabilisation de la capture des résultats / playouts)

Cause de fond des pronos obsolètes : une journée ne bascule en « terminé » que via
`/round/{N}/playout`, que la page bet261 ne demande que si l'utilisateur ouvre l'écran résultats.
`replayTick` (méthode B) ne rejouait que les URLs de **liste**, et seulement si le réglage `replay`
était activé — jamais les playouts. Les journées jouées restaient donc « scheduled » (pronos
empilés, bilan figé, frontière des journées jouées jamais avancée).

- **`app/src/core/replayPlan.ts`** (nouveau, pur et testé) : `bet261InstanceBase()` déduit
  `…/api/instantleagues/{id}/` d'une URL capturée ; `unresolvedPlayoutRounds()` cible les journées
  programmées, non terminées, déjà commencées ou dépassées par la journée ouverte (récentes d'abord,
  bornées) ; `buildPlayoutUrls()` compose les URLs `…/round/{N}/playout`.
- **`app/src/runtime.ts::replayTick`** : capture **active des résultats toujours activée** (dès qu'une
  page bet261 est chargée) — rejoue le playout des journées non résolues via `__msReplay` (fetch de la
  page, cookies inclus). La re-lecture générique des listes reste, elle, derrière le réglage `replay`.
- Test : `tests/unit/replayPlan.test.ts` (8 cas) — base d'instance, ciblage des journées (journée
  ouverte et suivantes exclues, journée commencée/dépassée incluse), bornage, composition des URLs.

## 2026-12-20 (pronos : une seule journée, comme bet261)

Constat (captures utilisateur) : l'onglet Pronos empilait plusieurs journées à la fois — une même
équipe apparaissait 2× (London Reds, Manchester Blue) — alors que bet261 n'ouvre qu'UNE journée.
Le collecteur accumule des journées « scheduled » (journées suivantes déjà listées par l'API, ou
anciennes non résolues faute de playout) ; le filtre précédent les laissait toutes passer.

- **`app/src/core/upcoming.ts`** (nouveau, pur et testé) : `nextRoundUpcoming()` ne garde que la
  **prochaine journée ouverte** = les matchs programmés au coup d'envoi réellement à venir, puis
  uniquement ceux de la journée au **coup d'envoi le plus proche** (même round). Repli fraîcheur pour
  les sources sans heure (texte/DOM). Écarte de fait les journées déjà commencées et les doublons d'équipe.
- **`app/src/ui/PredictionsPage.tsx`** : le filtre inline (non testé, d'où la régression) est remplacé
  par cet appel unique.
- Test : `tests/unit/upcoming.test.ts` (5 cas) reproduit la capture — 2 journées à venir ⇒ seule la
  plus proche, aucune équipe en double ; journée commencée écartée ; terminés/live ignorés ; repli.

## 2026-12-20 (correctif pronos obsolètes)

Les matchs déjà joués pouvaient rester dans l'onglet Pronos à la 2ᵉ analyse, et la liste ne se
mettait pas toujours à jour. Deux causes conjuguées, corrigées :

- **`normalize/bet261Adapter.ts`** : `parseListMatch`/`parsePlayoutMatch` ignoraient `expectedStart` ;
  `kickoff_at` restait donc toujours indéfini pour la source bet261 (régression vs adaptateur générique).
  Désormais `expectedStart` (+ `startTime`/`startDate`/… en repli) → `kickoff_at` via `parseTime`
  (la sentinelle `0001-01-01` des journées passées reste ignorée, année < 2000).
- **`ui/PredictionsPage.tsx`** : le filtre « à venir » reposait sur `status==="scheduled"` **et la
  fraîcheur de `updated_at`** (fenêtre 20 min), jamais sur l'heure de coup d'envoi — il ne pouvait
  pas écarter un match déjà commencé dont le playout n'avait pas encore été capturé. Nouveau filtre
  priorisé : coup d'envoi connu ⇒ doit être futur ; sinon journée strictement au-delà de la frontière
  des journées jouées/en cours (`playedFrontier`) avec garde de fraîcheur ; sinon repli fraîcheur
  (lignes texte/DOM floues). Le store (`applyBatch`) était déjà correct (statut monotone) : pas touché.
- Test : `tests/unit/bet261Adapter.test.ts` couvre le mapping `expectedStart` → `kickoff_at` et le rejet de la sentinelle.

## 2026-12-20 (lot U)

Estimateur d'issue multi-signaux calibré (cotes + Poisson + Elo + Markov), en un lot.
Aucune structure du tirage n'est supposée : on modélise la loi de buts et la force des
équipes, pas le générateur. La vérité de fond reste `E[gain] = −marge bookmaker` pour toute mise.

### U1 — `app/src/core/predictMultiMarket.ts`
- `fitPoissonFromScoreExact()` : ajuste (λH, λA) de deux Poisson indépendantes sur les cotes
  « score exact » dé-marginalisées (grille + affinage, MSE sur les cases réellement cotées).
- `projectPoissonToMarkets()` : matrice de scores + dérivés (1X2, Over 2.5, BTTS).
- `reconcileWithMarkets()` : log-pool Poisson × cotes 1X2 ; source `poisson_fit_from_cs` /
  `odds_only` / `hybrid` selon les signaux présents. `oddsToImpliedNormalized()` réutilise `impliedProbabilities`.

### U2 — `app/src/core/predictTeamStrength.ts`
- Glicko-lite : rating init 1500, RD 350→plancher 60 (décroissance 0,94), pas K ∝ incertitude.
- `updateStrength()` (une passe, réutilisée en backtest walk-forward), `computeStrengths()`,
  `eloMatchProb()` (logit ordonné double seuil ±δ → triple H/D/A normalisé), `strengthOf()`.

### U3 — `app/src/core/predictEnsemble.ts`
- `fitBlendWeights()` : poids du simplexe (w≥0, Σ=1) minimisant la **log-loss walk-forward**
  (passe avant O(n), information strictement antérieure) + régularisation L2 vers l'uniforme.
- `applyEnsemble()` : fusion linéaire renormalisée sur les seuls signaux présents (null-safe).
- `predictNextMatch()` : estimateur final ; override par le Test B **uniquement si confirmé
  hors échantillon** (sinon fusion d'ensemble ; cotes seules tant que l'historique < 20 matchs).
- Ré-exporté depuis `predict.ts`.
- `tests/unit/predict{MultiMarket,TeamStrength,Ensemble}.test.ts` : 17 cas (récupération de λ sur
  cotes synthétiques, normalisation/monotonie Elo, ordre des ratings, poids simplexe & dominance
  des cotes sur données calibrées, triples normalisés). Suite complète : 64 tests verts, build + e2e OK.

## 2026-12-20

Recherche de prédiction (point A→B) et lecture dédiée bet261, en un lot.

### L1 — Test B : périodicité sur l'index de round
- `app/src/core/predictPeriodicity.ts` : `scanRoundPeriodicity()` — information mutuelle `I(issue ; round mod k)`,
  loi nulle par permutation (chaque k jugé contre sa propre nulle), correction de Bonferroni sur le nombre de k,
  confirmation **hors échantillon** obligatoire (G-test d'indépendance sur les derniers rounds, df = (k−1)·2, seuil 1 %).
  Verdict `STRUCTURE_DETECTED` seulement si les deux garde-fous passent, sinon `NULL_EXPECTED`. Ne lève jamais.
  Expose aussi `conditionalLaw`, `buildConditionalTriple`, `assertNullExpected`.
- `predict.ts::exploitableStructure()` : branche dormante — renvoie une loi {p1,pX,p2} pour le prochain round
  uniquement si le Test B confirme une structure ; sinon `null` (le pronostic reste fondé sur les cotes).
- `tests/unit/predictPeriodicity.test.ts` : i.i.d. N=5000 ⇒ `NULL_EXPECTED` ≥ 95 % des graines ; suite biaisée
  (round%7 ⇒ H) ⇒ `STRUCTURE_DETECTED`, p corrigé < α, confirmé hors échantillon ; non-mutation de l'entrée.

### L2 — Adaptateur dédié bet261
- `app/src/core/normalize/bet261Adapter.ts` : `detectBet261()` (host `hg-event-api-prod.sporty-tech.net` +
  `/api/instantleagues/`) et `normalizeBet261()` — liste de matchs + cotes (`eventBetTypes` → 1X2/DC/CS/BTTS/OU2.5),
  `playout` (timeline de buts → score final + statut terminé), `ranking` (classement). Tolère snake_case et camelCase
  via `pick`, lève `NormalizationError` typée (url + message) seulement après détection, sinon batch neutre.
- Branché dans `normalize/adapters.ts` avant le générique ; `tests/unit/bet261Adapter.test.ts` (fixtures réelles anonymisées).

### L3 — Relevé de diagnostic enrichi
- `buildDiagnostic()` : sections `periodicityTest` (paramètres + `PermScanResult`) et `bet261AdapterStats`
  (captures détectées, matchs lus depuis les playouts, erreurs de parsing).
- Réglages : carte « Test périodicité » avec pastille `STRUCTURE_DETECTED` (vert) / `NULL_EXPECTED` (gris).

### L4 — Docs
- README : sections Prédiction (A/B/C) et Architecture (adaptateur dédié), avec la vérité de fond sur `E[gain] = −marge`.

### CI
- Pin `ubuntu-24.04` conservé (Playwright 1.56.1 ne supporte pas l'image 26.04 de `ubuntu-latest`).
