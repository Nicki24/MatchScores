# MatchScores — football virtuel bet261

Appli Android qui **relève les matchs du football virtuel de bet261** (English League : affiches, cotes, résultats,
classement) **depuis ton téléphone**, les enregistre dans une base locale, les affiche avec leurs statistiques et
calcule des **pronostics** (issue la plus probable, matchs les moins risqués, scores exacts les plus probables).

> Les matchs virtuels sont tirés au sort par un générateur aléatoire : les pronostics sont des probabilités, jamais
> des certitudes. L'appli ne place aucun pari. Jeu responsable : mise uniquement ce que tu peux perdre.

## Installer

1. Sur le téléphone, ouvre la dernière release **matchscores-android** :
   <https://github.com/Nicki24/MatchScores/releases/tag/matchscores-android>
2. Télécharge **MatchScores.apk** et installe-le (autorise « sources inconnues » si Android le demande).
   La mise à jour s'installe par-dessus l'ancienne appli MatchScores.
3. Chaque release contient aussi `verification-emulateur.zip` (captures et rapport du test de cet APK sur un
   émulateur Android) et `captures-navigateur.zip`.

## Utiliser

1. Onglet **Collecte** → « Ouvrir bet261 » : le site s'affiche dans l'appli.
2. Va dans **Virtuels → Football → English League** (pas besoin de te connecter).
3. Touche « ← Analyse » : les onglets **Matchs**, **Résultats** et **Classement** se remplissent pendant que la page
   reste ouverte (l'écran reste allumé pendant la collecte).
4. Onglet **Pronos** : pronostic de chaque match à venir, les moins risqués, scores exacts, bilan (voir plus bas).
5. Onglet **Plus → Qualité** : la grille du cahier des charges est calculée sur tes données (voir plus bas).
6. Si aucun match n'apparaît après une minute : **Plus → Réglages → Créer le relevé** et envoie le fichier
   (enregistré dans `Téléchargements/MatchScores`).

La source **Démo** (Réglages) simule une ligue pour découvrir l'appli sans bet261.

## Pronostics

Pour des matchs tirés au sort, la meilleure estimation disponible des chances de chaque issue est donnée par les cotes
du site, une fois la marge du bookmaker retirée (`app/src/core/predict.ts`) :

- **résultat le plus probable** et **double chance** la plus probable, avec le **risque** (probabilité que le pronostic
  soit faux) et un niveau : très probable (≥ 70 %), probable (≥ 55 %), incertain ;
- **les moins risqués** de la journée, et la probabilité que les 3 premiers passent ensemble dans un combiné ;
- **score exact** : cotes du score exact si elles sont relevées, sinon modèle de Poisson (buts de chaque équipe)
  ajusté sur les cotes 1X2 et plus/moins de 2,5 buts ; le score le plus probable dépasse rarement 15 % ;
- **bilan sur tes données** : pronostics d'avant-match comparés aux résultats (réussite réelle contre réussite
  attendue), et comparaison avec « l'équipe en meilleure forme ».

**Estimateur multi-signaux** (`predictNextMatch`, modules `predictMultiMarket` / `predictTeamStrength` /
`predictEnsemble`) : au-delà des cotes seules, quatre signaux sont fusionnés — cotes 1X2 dé-marginalisées, modèle
de Poisson ajusté sur le score exact, force d'équipe Glicko-lite (Elo dynamique), et Markov d'ordre 1 sur la suite
d'issues. Les poids ne sont pas réglés à la main : ils minimisent la **log-loss hors échantillon** (backtest
walk-forward, information strictement antérieure à chaque match), avec régularisation vers l'uniforme pour éviter
le surapprentissage. L'objectif est la **calibration** (prédire les bonnes probabilités), pas le « coup sûr ». Tant
que l'historique compte moins de 20 matchs, l'estimateur s'en tient aux cotes.

Rien ne peut prévoir le tirage : ces signaux ne font qu'estimer au mieux la loi d'issue. À long terme, chaque mise
perd en moyenne la marge du bookmaker, quel que soit le pronostic. Le bilan permet de le vérifier sur les matchs
réellement relevés.

### Recherche de prédiction (avant diffusion)

Des tests sont faits pour savoir si l'historique permet de prédire les résultats **avant** leur diffusion. Chacun est
falsifiable et sa sortie figure dans le relevé de diagnostic (Plus → Réglages → Créer le relevé) :

- **A — graine côté client** (`app/src/core/provablyFair.ts`) : recherche dans les réponses capturées d'un champ
  `serverSeed`/`clientSeed`/`seed`/`nonce`/`resultHash` (schéma « provably-fair »). Relevé du 20/12 : **aucun** — le
  résultat (`/round/{N}/playout`) arrive déjà calculé côté serveur, sans état du générateur.
- **B — périodicité sur l'index de round** (`app/src/core/predictPeriodicity.ts`) : information mutuelle
  `I(issue ; round mod k)`, loi nulle par permutation, correction de Bonferroni, **et** confirmation hors échantillon
  (G-test sur les derniers rounds). Le verdict n'est `STRUCTURE_DETECTED` que si les deux garde-fous passent ; sinon
  `NULL_EXPECTED`. Cette branche ne prend la main sur l'estimateur multi-signaux (`predictNextMatch`) que si une
  structure est **confirmée hors échantillon** ; sinon elle reste dormante et le pronostic découle des cotes et des signaux calibrés.
- **C — graine temporelle** : sans matière — les résultats ne portent pas d'horodatage de génération en millisecondes.

> **Vérité de fond inchangée : si le Test B revient null ou non confirmé hors échantillon, aucune branche exploitable
> n'existe et E[gain] = −marge du bookmaker pour toute mise.**

## Pourquoi le collecteur tourne sur le téléphone

Le cahier des charges prévoyait un worker sur Railway/Render. Phase 1 (exploration, 19/10/2026) :

- bet261 **bloque tout visiteur hors de Madagascar** (« Accès limité ! Ce site n'est pas disponible dans votre
  pays ! ») ; la plateforme est Sporty-tech (`hg-*-api-prod.sporty-tech.net`) ;
- son `robots.txt` exclut les agents d'IA.

Contourner le blocage (proxy à Madagascar) est interdit par la section 7. Le collecteur est donc l'appli elle-même,
utilisée à Madagascar comme un navigateur ordinaire. Le format exact des réponses de bet261 n'étant visible que
depuis Madagascar, l'adaptateur `normalize_bet261()` utilise pour l'instant l'adaptateur générique, et le **relevé
de diagnostic** sert à écrire la lecture dédiée.

## Architecture (adaptée au téléphone)

```
bet261 (WebView, Madagascar)
   │  script collecteur injecté dans la page et ses iframes :
   │  réponses JSON (fetch/XHR), WebSocket, SSE → méthode C · texte visible → méthode D · relecture → méthode B
   ▼
raw_captures (brut horodaté) ───────────► adaptateurs normalize_<source>() ──► matches · odds · standings
                                                                          (IndexedDB du téléphone)
                                                                                 ▼
                                                     interface : matchs, cotes, forme, classement, qualité
```

| Cahier des charges | Réalisation |
| --- | --- |
| Tables `sources`, `raw_captures`, `matches`, `odds`, `standings` | Mêmes tables, dans la base locale (IndexedDB) : `app/src/core/store.ts`. Pour ménager le téléphone, une capture brute n'est gardée que si sa lecture apporte du nouveau (une page dont seul le compte à rebours change n'est pas ré-enregistrée), les réponses illisibles par échantillons ; 3 jours et 3 000 captures au plus |
| Contrat d'adaptateur `{ matches, odds, standings }`, upsert sur `(source_id, external_id)` | `app/src/core/normalize/` ; un même match vu par plusieurs méthodes est fusionné (aucun doublon). Lecture **dédiée bet261** (`normalize/bet261Adapter.ts`) des réponses `/api/instantleagues/` : liste + cotes, `playout` (résultats = timeline de buts → score final), `ranking` (classement) ; le reste repasse par l'adaptateur générique |
| F1–F4 matchs, cotes horodatées, scores, classement | Collecte continue tant que la page est ouverte ; une ligne de cote par changement et par méthode |
| F5 affichage | Onglets Matchs (détail : cotes, probabilités sans marge, pronostic, forme, confrontations), Pronos, Résultats, Classement |
| F6 sources | Réglages → Sources (activer/désactiver) |
| F7 re-normaliser | Réglages → « Re-normaliser les captures brutes » (ce qui précède les captures conservées reste tel quel) |
| NF1 / NF2 | Méthode B : une requête par adresse toutes les 30 s, 3 essais à délai croissant ; rechargement auto de la page |
| NF3 / NF4 | Plus → Journal (chaque réponse + un cycle par minute) ; alerte et notification après 3 cycles vides |
| NF5 | Aucun secret : pas de clé, pas de serveur |
| NF6 | Interface mobile, données locales |
| Section 4 (note /20) | Plus → Qualité : exactitude (croisée avec l'écran ou 20 matchs cochés), complétude (3 journées), stabilité, fraîcheur, coût, conformité |
| Section 7 | User-Agent honnête (`… MatchScores/2.x`), aucune donnée de compte relevée, aucun pari, rappel aléatoire + jeu responsable |

## Vérifications automatiques (GitHub Actions)

À chaque envoi, `.github/workflows/android.yml` :

1. tests unitaires (adaptateurs sur 3 formats JSON + texte, base sans doublon, re-normalisation, grille /20, relevé,
   pronostics : sur 2 280 matchs simulés, la réussite réelle suit la réussite annoncée) ;
2. tests dans Chromium sur un **site de test** (`tools/mock-site`) qui imite une page de football virtuel livrée de
   4 façons : API JSON, WebSocket, texte seul, iframe d'une autre origine — exactitude contrôlée par rapport à la
   vérité du site ;
3. construction des APK ;
4. **test de l'APK sur un émulateur Android** : l'appli ouvre le site de test dans son collecteur et doit afficher
   exactement les matchs et cotes 1X2 de la journée, les résultats et le classement ; puis la journée suivante quand
   le jeu est servi par une iframe d'une autre origine, puis par le texte affiché seul ; puis les pronostics (issue
   à la cote la plus basse, moins risqués, bilan) ; enfin le relevé de diagnostic doit être enregistré sans aucune
   donnée de compte (captures d'écran et rapport à l'appui) ;
5. publication de l'APK uniquement si tout passe.

## Développer

```bash
npm install
npm run mock          # site de test : http://localhost:4173/virtual?mode=api|ws|dom|iframe
npm run dev           # interface : http://localhost:5173 (source « Démo » disponible)
npm test              # tests unitaires
npm run build && npx playwright test   # tests de bout en bout
npm run build:android && (cd android && ./gradlew assembleDebug)
```

`tools/explore/explore.mjs` (Playwright) enregistre ce que charge une page — à lancer **depuis Madagascar** pour
explorer bet261 sur un ordinateur.
