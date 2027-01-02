# Journal des modifications

## 2027-01-02 (onglet Matchs : journée du moment)

- L'onglet Matchs gardait tout match « non terminé » relu dans les 20 dernières minutes : une journée déjà
  jouée dont le résultat n'avait pas été rattaché restait figée en tête (la page la relit chaque minute).
  Il affiche désormais, comme bet261, la journée en cours (coup d'envoi passé depuis moins de 3 min,
  résultat pas encore arrivé, marquée « Direct ») puis la prochaine journée ouverte — même règle que les
  Pronos (`currentAndNextRound`, `core/upcoming.ts`).
- Tests : 3.

## 2027-01-02 (classement officiel bet261)

- Le classement affiché différait de celui de bet261 : bet261 ne l'envoie (`/{instance}/ranking`) que quand
  on ouvre SON onglet Classement. Sans lui, l'appli le reconstituait avec les résultats collectés, donc
  faux dès qu'une partie de la saison manquait. L'appli demande désormais ce classement officiel elle-même,
  une fois par journée (toutes les 2 min, comme la page), tant que la collecte reçoit des données
  (`rankingUrl`, `rankingTick`). L'onglet Classement l'affiche tel quel (ordre et points de bet261) et
  n'ajoute les résultats que pendant les ~2 min avant la lecture suivante.
- Relevé : nouvelle section `standings` (classement affiché, sa source, classements lus avec leur heure)
  pour comparer directement avec l'écran de bet261.
- Tests : URL du classement (3), flux bet261 classement officiel → écran (3).

## 2027-01-02 (Résultats et Classement à jour)

- **Classement du moment** (`core/liveTable.ts`). bet261 n'envoie aucun classement dans son API (points et
  positions des équipes toujours à 0) : l'appli ne le lit que sur la page Classement de bet261. Ce classement
  lu était affiché tel quel, même des journées ou une saison plus tard (une saison dure ~76 min). Désormais :
  dernier classement lu DANS LA SAISON EN COURS + résultats collectés des journées suivantes ; sans classement
  lu, calculé avec les résultats de la saison. Saison reconnue à son début estimé (coup d'envoi − (journée − 1)
  × 2 min), même après une coupure de collecte. Journées manquantes signalées, avec la marche à suivre pour
  recaler. Ordre exact de bet261 gardé quand le classement lu est à jour. Même classement dans le détail d'un match.
- **Résultats** triés par coup d'envoi (plus récent en tête) au lieu de la dernière mise à jour : une ancienne
  journée relue sur la page ne remonte plus au-dessus de la dernière. Heure de la journée affichée ; journée
  commencée dont le résultat n'est pas encore arrivé affichée « en cours ». Aucun score avant le coup d'envoi.
- Tests : classement du moment (8).

## 2026-12-31 (collecte écran éteint)

Solution retenue à la place d'un serveur en ligne : même gain de batterie (l'écran, premier poste de
consommation, peut s'éteindre), sans frais, sans envoyer de données hors du téléphone, sans accès
automatisé depuis une adresse hors de Madagascar.
- **Service Android au premier plan** (`CollectService`) avec notification « Collecte bet261 en cours » et
  bouton « Arrêter » : processus gardé, verrou de veille partiel (processeur éveillé, garde-fou 24 h) et
  verrou Wi-Fi ; un service au premier plan garde l'accès réseau pendant la veille profonde (Doze).
- **WebViews gardées « visibles »** (`KeepAliveWebView`) et moteur de rendu prioritaire pendant la collecte
  écran éteint : sinon Chromium bride les minuteurs de bet261 et de l'interface dès que l'écran s'éteint.
- Réglage **« Collecte écran éteint »** (onglet Collecte, activé par défaut), réappliqué dès que bet261 est
  chargé. Au premier « Ouvrir bet261 » : autorisation des notifications puis, une seule fois, exemption
  d'économie de batterie (TECNO/Infinix coupent sinon les applis écran éteint).
  « Garder l'écran allumé » est désormais coupé par défaut.
- Le service s'arrête avec le réglage, le bouton de la notification ou l'appli fermée depuis les applis récentes.
- Test émulateur ajouté : service actif, puis appli en arrière-plan et écran éteint pendant une journée
  complète ; ses matchs doivent arriver dans la base sans rallumer l'écran.

## 2026-12-22 (nouvelle identité visuelle : logo anneau 1·X·2)

- **Logo** « anneau 1 · X · 2 » : icône Android adaptative (+ monochrome pour les icônes à thème
  d'Android 13, icône ronde), écran de démarrage Android 12+, favicon, logo dans l'en-tête.
  Géométrie unique (`logoGeometry.ts`) et générateur `scripts/gen-logo.ts`.
- **Polices embarquées** Inter et Space Grotesk (~70 ko, hors ligne) ; **couleurs nommées**
  home / draw / away ; plus de dégradés.
- **Composants** : barre 1·X·2 avec les cotes, avertissement repliable, tuiles de chiffres, compte à
  rebours, jauge probabilité / risque ; barre d'onglets avec repère actif.
- **Écrans** Matchs (carte compacte), Pronos (marge et bilan en tête), Résultats, détail, Collecte, Plus.
- Animations coupées si « réduire les animations » est activé.
- Tests : géométrie du logo (3), aucun débordement horizontal sur chaque onglet, avertissement
  repliable. Collecte, base et calculs inchangés. Guide : `design/README.md`.

## 2026-12-22 (relevé de la nuit : données propres, bilan incrémental)

Relevé 11:29 (version 2.0.31, collecte depuis le matin) :
- **Résultats justes** : calibration des cotes 404 / 197 / 250 observés pour 402 / 191 / 258 attendus (1 418 matchs),
  plus d'excès de nuls. Test C : `NULL_EXPECTED` ; Test B (1 417 matchs) : `NULL_EXPECTED` (p corrigé 0,65).
- **Playouts** : 500 rattachés sur 590 (85 %) ; les 90 autres ont des identifiants d'une autre série (aucun match créé).
- **Lenteur résiduelle** : la première lecture après chaque playout prenait 38–52 s. Le bilan des pronos, invalidé
  par 10 nouveaux résultats toutes les 2 min, relisait les cotes de ~1 400 matchs. Désormais `backtestWith` garde en
  mémoire le pronostic d'avant-match de chaque match joué : seules les cotes des matchs nouvellement terminés sont lues.
- Relevé : `totals` lus directement en base (ils valaient 0 quand le compteur affiché n'était pas encore chargé).

## 2026-12-21 (résultats faussés par le direct + vérification de la vitesse)

Relevé 17:56 (version 2.0.30) :
- **Vitesse réglée** : texte de page lu en 9 ms (médiane, contre 5 s), liste de journée en 31 ms (contre 7–22 s).
- **Faux résultats 0-0** : le texte de la page PENDANT le direct (« Live | 07' | Newcastle | 0 | - | 0 | N. Forest »)
  était lu comme un résultat final et, 3 s après le playout API, écrasait le vrai score. D'où le Test C :
  226 nuls observés pour 104 attendus, « écart confirmé » — un artefact, pas une propriété de bet261.
  - `text.ts` : minute de jeu affichée (< 90') ⇒ statut « live » ; « terminé » seulement à 90' ou si la page l'écrit.
  - `store.ts` : un résultat API (B/C) n'est jamais remplacé par le texte (D) ; un score en direct suit le match
    tant qu'aucun résultat final n'est connu.
  - `repairDomResults` (une fois, en arrière-plan) : efface les scores auxquels le texte a participé puis relit les
    captures conservées avec les règles corrigées.
- **Saison 182170 : playouts non rattachés** — 12 entrées par journée, identifiants différents de ceux de la liste
  (10 matchs) : aucun résultat API ne se rattache. Le relevé compte désormais `playoutMatched` / `playoutUnmatched`.
- **Rejeu des playouts coupé** (sauf réglage « replay ») : la page le demande elle-même 1 s avant le coup d'envoi,
  nos rejeux recevaient tous 504 même avec l'URL exacte.
- Tests : `tests/unit/liveResults.test.ts` (séquence réelle liste → playout → direct, fin à 90', priorité API, réparation).

## 2026-12-21 (retard de l'appli sur bet261 + rejeu des résultats)

Constat (relevés 16:05 et 16:30, téléphone TECNO KI5q) : les matchs et pronos apparaissaient bien après bet261.
Mesures dans le relevé : lecture d'un texte de page **5 s en médiane (jusqu'à 33 s)**, d'une liste de journée
**7 à 22 s** ; or la page envoie son texte toutes les 3 s pendant le direct (scores qui changent).

- **File d'attente** (`core/captureQueue.ts`, `runtime.ts`) : FIFO unique → la liste de la journée suivante attendait
  derrière des dizaines de textes périmés. Désormais les réponses API passent d'abord, et une seule capture de
  texte reste en attente par page (la plus récente).
- **Écriture des cotes** (`store.ts::applyOdds`) : une lecture et une écriture groupées par lot au lieu de deux
  requêtes par cote (~380 par liste).
- **Lignes de match** : plus réécrites toutes les 3 s si rien ne change (fraîcheur rafraîchie au plus 1×/min) ;
  chaque écriture relançait tous les calculs de l'écran.
- **Bilan des pronos** : recalculé seulement quand un nouveau résultat arrive (au lieu de relire ~18 000 cotes à
  chaque écriture).
- **Rejeu des résultats** : la page demande `…/round/{N}/playout?eventCategoryId={saison}&parentEventCategoryId=8035` ;
  nous l'appelions sans ces paramètres → **504 à chaque fois** (aucun rejeu réussi dans les relevés). URL corrigée
  (saison de chaque journée lue dans les URLs de la page), délai de grâce de 45 s pour laisser la page le faire elle-même,
  requête limitée aux 35 dernières minutes par index.
- **Réponses d'erreur** `{code, correlationId}` (fin de saison, 504) : ignorées au lieu de compter comme erreurs de lecture.
- Tests : file (priorité, fusion), URLs réelles du relevé, délai de grâce, corps d'erreur. 108 tests verts.

## 2026-12-21 (collecte sans surveillance + Test C, écarts statistiques)

- **Relance automatique de la collecte** : après 5 minutes sans aucune donnée, l'appli recharge la page bet261
  (le collecteur est réinjecté au chargement), au plus une fois toutes les 10 minutes. Déjà en place : collecteur
  actif écran masqué, réinjection à chaque chargement, redémarrage après plantage du moteur WebView, dernière page restaurée.
- **`biasDetector.ts` (Test C)** : trois tests sur l'historique joué, même discipline que le Test B
  (Bonferroni sur la partie d'apprentissage + confirmation obligatoire sur la partie tenue à l'écart, α = 1 %) :
  calibration des cotes d'ouverture (χ², df 2), mémoire (suites de Wald–Wolfowitz sur « victoire domicile »),
  et, à titre descriptif seulement, scores vs Poisson global (le mélange d'équipes suffit à créer un écart).
  Verdict `DEVIATION_CONFIRMED` / `NULL_EXPECTED` dans le relevé (`biasTest`) et une carte dans Réglages.
  NIST SP 800-22 vise des suites de bits du générateur, que bet261 n'expose pas : on teste les issues observables.
- Tests : `tests/unit/biasDetector.test.ts` (monde honnête ⇒ NULL ≥ 95 % des graines ; cotes mal calibrées,
  0-0 gonflés et séquence à mémoire détectés ; petit échantillon sans erreur).

## 2026-12-20 (onglet Matchs : cotes qui débordent des cartes)

Constat (captures 17:42) : dans Matchs, la rangée de cotes et la légende de la barre sortaient des cartes,
la page défilait de côté, et « Plus probable selon la cote » affichait des probabilités anormalement basses (17–18 %).

- **Cause racine : classement des marchés bet261.** Depuis que l'API est lue, le classement générique rangeait
  dans « 1X2 » les marchés « Mi-tps 1X2 », « HT/FT » (1/1, 1/X…), « 1X2 & G/NG » et « FTTS » ; dans « CS » les
  scores mi-temps et la « Minute du premier but » ; dans « BTTS »/« OU2.5 » les marchés par équipe, mi-temps et
  « 1X2 & Total ». Résultat : jusqu'à 24 issues « 1X2 » (débordement), probabilités diluées, et les cotes 1/X/2
  du match **écrasées** par celles de la mi-temps ou de FTTS. Le vrai plus/moins 2,5 (« +/- ») n'était pas reconnu.
- `bet261Adapter.ts` : `bet261Market()` écarte tout marché de période, d'équipe ou combiné, lit « +/- » avec la
  ligne de `betTypeContext`, et exige la forme exacte (1X2 = 1/X/2, DC, Oui/Non, scores) ; un seul exemplaire par marché.
  Vérifié sur le match complet du relevé : 1X2 = 3,69 / 3,61 / 1,95, OU2.5 = 1,71 / 2,10.
- `analysis.ts::marketsOf` : garde-fou `validSelection` — une issue étrangère au marché n'est jamais affichée ni comptée.
- `store.ts::repairBet261Odds` (une seule fois, en arrière-plan au démarrage) : efface les cotes API bet261 déjà
  stockées puis les relit depuis les captures brutes conservées avec l'adaptateur corrigé ; matchs et cotes écran (D) intacts.
- Mise en page : cartes `min-w-0`/`overflow-hidden`, rangée de cotes non compressible, légende qui passe à la ligne,
  ligne « Plus probable » tronquée, aucune page ne défile de côté. Vérifié à 320 px avec des noms longs.
- Tests : 32 marchés réels d'un match (fixture `tests/unit/fixtures/bet261BetTypes.ts`), réparation des cotes
  polluées, garde-fou `marketsOf`, e2e « aucun débordement » sur l'onglet Matchs.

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
