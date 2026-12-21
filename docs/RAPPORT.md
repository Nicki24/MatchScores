# MatchScores — rapport complet du projet

*Dépôt `Nicki24/MatchScores` · branche de développement `claude/affectionate-babbage-kzz0d5` · état au 21/12/2026 (dernier commit 0caa2fd)*

APK à jour : https://github.com/Nicki24/MatchScores/releases/download/matchscores-android/MatchScores.apk

---

## Sommaire

1. Objectif et règle de fond
2. Phase 1 (17/10) — première version, abandonnée
3. Phase 2 (19/10) — refonte MatchScores v2
4. Phase 3 (20/12 matin) — recherche de prédiction et lecture dédiée bet261
5. Phase 4 (20/12) — estimateur multi-signaux (lot U)
6. Phase 5 (20/12 après-midi) — corrections à partir de tes captures
7. Ce que l'on sait de bet261 (relevé du 20/12)
8. Architecture actuelle
9. Vérifications automatiques et builds
10. Chronologie des commits
11. Reste à faire

---

## 1. Objectif et règle de fond

MatchScores est une appli Android qui suit le **football virtuel de bet261** (ligue « English League »)
depuis un téléphone à Madagascar :

- **collecte** : bet261 est ouvert dans une WebView de l'appli ; un collecteur injecté relève les réponses
  de l'API, les messages WebSocket et le texte affiché ;
- **stockage** : tout va dans une base locale du téléphone (IndexedDB via Dexie), rien n'est envoyé ailleurs ;
- **analyse** : matchs, cotes, résultats, classement, pronostics, bilan, qualité de la collecte.

**Règle de fond, inchangée depuis le début et écrite dans le README :**
`E[gain] = −marge du bookmaker` pour toute mise. Les pronostics sont des probabilités déduites des cotes
(marge retirée), pas un avantage sur le jeu. Aucune structure du tirage n'est supposée tant qu'elle n'est
pas confirmée sur des données que le test n'a pas vues (hors échantillon).

---

## 2. Phase 1 (17/10) — première version, abandonnée

| Commit | Contenu |
|---|---|
| 4b5a949 | Analyse des cotes bet261 (sports et virtuels) avec un assistant flottant |
| 4988c01 | Version web installable (PWA), instructions iPhone |
| ac3137b | Appli Android avec **bulle flottante** + outil qui cherchait les API internes de bet261 |
| 56a7db6 | Bulle : lecture de l'écran par **capture + reconnaissance de texte** (l'accessibilité étant bloquée pour les APK) |
| 8721250 | APK allégé (processeurs ARM seulement) |
| 9b4c601 | **Retrait** de cette approche |

Pourquoi l'abandon : lire l'écran par reconnaissance de texte était fragile ; une exploration de bet261
depuis GitHub Actions a été tentée puis arrêtée (50495fd, 44739d4) car le site **bloque les visiteurs hors de
Madagascar** et son robots.txt exclut les agents d'IA. Conclusion retenue : **le collecteur doit tourner sur
ton téléphone**, dans l'appli elle-même.

---

## 3. Phase 2 (19/10) — refonte MatchScores v2

### 3.1 Cœur (9d5429e)
- Modèle de données : sources, captures brutes, matchs, cotes (avec historique), classements, journal.
- Adaptateur **générique** : JSON (API, WebSocket SignalR/Socket.IO) et texte de page.
- Fusion d'un même match vu par plusieurs méthodes ; re-normalisation des captures (F7).
- **Simulateur** English League et **faux site de test** (modes api, ws, dom, iframe + vérité terrain).

### 3.2 Collecteur injecté (a234ef5)
Il capte `fetch`, `XMLHttpRequest`, WebSocket, SSE, le texte visible et les iframes d'autres origines.
Quatre méthodes, repérées partout dans l'appli :

| Méthode | Origine des données |
|---|---|
| B | rejeu actif d'une URL par l'appli |
| C | réponse réseau captée (XHR / WebSocket / SSE) |
| D | texte affiché à l'écran |

### 3.3 Interface (a1a7078, 608c5ba)
Onglets **Matchs**, détail d'un match, **Résultats**, **Classement**, **Collecte**, **Qualité** (grille de
vérification), **Journal**, **Réglages** (relevé de diagnostic à envoyer).

### 3.4 Appli Android et CI (5bca61e → d1d0126)
- Coquille Kotlin : WebView collecteur + WebView interface.
- Stockage sobre : une capture n'est gardée que si elle apporte du nouveau ; 3 jours et 3 000 captures au plus.
- Cookies tiers autorisés (iframe du fournisseur des virtuels), reprise de la collecte quand Android recrée l'écran.
- GitHub Actions : tests → APK → **test sur émulateur Android** (pilotage par le protocole de débogage) → publication.

### 3.5 Pronostics (c4ce26b)
- Probabilités des cotes marge retirée, double chance, niveau de confiance et de risque.
- Score exact par les cotes « score exact » ou par un modèle de Poisson ajusté sur 1X2 et plus/moins 2,5.
- Onglet **Pronos** : matchs les moins risqués, pronostic de chaque match, **bilan** (réussite réelle contre attendue).
- Calibration vérifiée sur 2 280 matchs simulés.

---

## 4. Phase 3 (20/12 matin) — recherche de prédiction et lecture dédiée bet261

### 4.1 Point A — collecte enrichie (0eca30a)
`provablyFair.ts` : scanner qui cherche dans les réponses captées des champs qui rendraient une issue
vérifiable avant diffusion (graines, nonce, empreinte de résultat, identifiants de round). Verdict affiché dans
Réglages et ajouté au relevé.

### 4.2 Lot L1–L4 (9d47c81)
- **L1 — Test B (périodicité)** : `predictPeriodicity.ts` mesure si l'issue dépend du numéro de journée
  (`I(issue ; round mod k)`). Deux garde-fous obligatoires : significatif après correction pour le nombre de k
  testés (permutations + Bonferroni) **et** confirmé hors échantillon (G-test, seuil 1 %). Sinon verdict
  `NULL_EXPECTED` (aucune structure — le résultat attendu). Testé : sur des tirages indépendants, `NULL_EXPECTED`
  dans ≥ 95 % des cas ; sur une suite volontairement biaisée, structure détectée.
- **L2 — Adaptateur dédié bet261** (`bet261Adapter.ts`) : liste des matchs + cotes, résultats (playouts), classement.
- **L3 — Relevé enrichi** : sections Test B et statistiques de l'adaptateur ; pastille dans Réglages.
- **L4 — README** : sections Prédiction et Architecture.
- CI : runner fixé à ubuntu-24.04 (23f4a93, 8c926d2).

---

## 5. Phase 4 (20/12) — estimateur multi-signaux, lot U (7589c75)

| Lot | Fichier | Rôle |
|---|---|---|
| U1 | `predictMultiMarket.ts` | Poisson (λ domicile, λ extérieur) ajusté sur les cotes « score exact » → 1X2, plus/moins 2,5, BTTS ; réconciliation avec les cotes 1X2 |
| U2 | `predictTeamStrength.ts` | Force des équipes type Elo/Glicko (incertitude décroissante) → probabilités domicile/nul/extérieur |
| U3 | `predictEnsemble.ts` | Fusion des signaux ; poids appris uniquement sur les matchs **déjà passés** (walk-forward, log-loss) |

Garde-fous : cotes seules tant que l'historique compte moins de 20 matchs ; le Test B ne peut prendre la main
que s'il est confirmé hors échantillon. 17 tests ajoutés.

---

## 6. Phase 5 (20/12 après-midi) — corrections à partir de tes captures

| # | Ce que tu as signalé | Cause trouvée | Correction | Commit |
|---|---|---|---|---|
| 1 | Matchs déjà joués restant dans les pronos à la 2ᵉ analyse | L'heure de coup d'envoi n'était pas lue ; le filtre se fiait à la fraîcheur | Lecture de l'heure ; un match commencé est écarté | 9bd9ead |
| 2 | Deux matchs de London Reds affichés | Plusieurs journées « programmées » s'empilaient | `upcoming.ts` : **seule la prochaine journée**, comme sur bet261 | 3f22004 |
| 3 | Résultats pas toujours à jour | bet261 ne demande les résultats que si l'écran résultats est ouvert | **Capture active des résultats** : l'appli rejoue elle-même `/round/{N}/playout` | b3503fb |
| — | Échec du test émulateur en CI | Capture d'écran adb trop grosse pour le tampon | Tampon porté à 64 Mo | ac97696 |
| 4 | Journées figées (17:24 fantôme) | L'adaptateur ne comprenait pas le vrai format de l'API (matchs imbriqués dans la journée) → **rien n'arrivait par l'API** ; mauvaise URL de résultats ; lignes de matchs anonymes | Lecture du vrai format, heure prise sur la journée, URL corrigée, nettoyage des lignes anonymes | 793214d |
| 5 | Infos qui sortent des cartes dans Matchs | Marchés mi-temps, HT/FT, combinés et FTTS rangés dans « 1X2 » : jusqu'à 24 issues, probabilités diluées, **vraies cotes 1/X/2 écrasées** | Classement strict des marchés, garde-fou à l'affichage, réparation unique des cotes déjà stockées, cartes sans débordement | 0caa2fd |

Détail du correctif 5 (le plus récent) :
- `bet261Market()` écarte tout marché de période, d'équipe ou combiné et exige la forme exacte
  (1X2 = 1/X/2, DC, Oui/Non, scores) ; « +/- » est lu avec sa ligne (`betTypeContext`).
  Vérifié sur un match réel : 1X2 = 3,69 / 3,61 / 1,95 ; plus/moins 2,5 = 1,71 / 2,10.
- `marketsOf` n'affiche plus jamais une issue étrangère à son marché.
- `repairBet261Odds` : au premier lancement, efface les cotes API polluées et les relit depuis les captures brutes
  avec l'adaptateur corrigé (matchs et cotes lues à l'écran intacts).
- Mise en page vérifiée à 320 px de large avec des noms longs.

---

## 7. Ce que l'on sait de bet261 (relevé du 20/12)

- Hôte API : `hg-event-api-prod.sporty-tech.net`, chemins `/api/instantleagues/…`.
- `/{instance}/matches` → `{rounds:[{expectedStart, roundNumber, matches:[…]}]}` ; `/round/{N}` → `{round:{…}}`.
- L'heure de coup d'envoi est portée par la **journée** ; chaque match porte une date factice `0001-01-01`.
- Résultats : `/round/{N}/playout` → chronologie des buts ; score final = dernier point.
- Une journée ≈ toutes les 2 minutes ; numéros de journée 1 à 38 qui recommencent chaque saison (~76 min).
- Chaque match propose **32 marchés** ; MatchScores n'en garde que 5 : 1X2, double chance, score exact,
  plus/moins 2,5, les deux équipes marquent.
- Flux temps réel : WebSocket SignalR `hg-push-api-prod.sporty-tech.net` (fermeture des paris 5 s avant le coup d'envoi).

---

## 8. Architecture actuelle

```
android/                     coquille Kotlin : WebView collecteur + WebView interface, pont natif (rejeu)
app/src/collector/hook.ts    collecteur injecté dans bet261
app/src/runtime.ts           réception des captures, rejeu des résultats, nettoyage périodique
app/src/core/normalize/      adaptateurs (générique + bet261Adapter)
app/src/core/store.ts        base locale, fusion des matchs, historique des cotes, réparation
app/src/core/upcoming.ts     prochaine journée ouverte
app/src/core/replayPlan.ts   journées dont il faut aller chercher le résultat
app/src/core/predict*.ts     pronostics, Test B, estimateur multi-signaux
app/src/ui/                  onglets de l'appli
tests/unit, tests/e2e        tests automatiques
tools/ci, .github/workflows  test émulateur et publication de l'APK
```

---

## 9. Vérifications automatiques et builds

État au dernier commit : typecheck OK · **96 tests unitaires** (14 fichiers) · build OK ·
**9 tests de bout en bout** dans le navigateur · test sur émulateur Android dans la CI.

Builds lancés à ta demande (« lance le build »), tous publiés au même lien fixe :
après le lot U, après chaque correctif de la phase 5. Dernier build : run 50639948084, réussi,
APK publié le 20/12 à 17:59 (heure de Madagascar).

Incidents de CI rencontrés et réglés : image ubuntu trop récente pour Playwright, refus ponctuels du dépôt
Maven (relance), tampon de capture d'écran de l'émulateur.

---

## 10. Chronologie des commits

| Date | Commit | Résumé |
|---|---|---|
| 17/10 | 4b5a949 → 9b4c601 | Première version (assistant, PWA, bulle + OCR), puis retrait |
| 19/10 | 50495fd, 44739d4 | Exploration bet261 depuis la CI, arrêtée (blocage géographique) |
| 19/10 | 9d5429e | Cœur v2 : modèle, adaptateurs, base, simulateur, site de test |
| 19/10 | a234ef5 | Collecteur injecté |
| 19/10 | 608c5ba, a1a7078 | Grille de vérification, relevé, interface |
| 19/10 | 5bca61e → d1d0126 | Appli Android v2, CI, émulateur, stockage sobre |
| 19/10 | c4ce26b | Pronostics et bilan |
| 20/12 | 0eca30a | Scanner provably-fair |
| 20/12 | 23f4a93, 8c926d2 | CI : navigateur, runner ubuntu-24.04 |
| 20/12 | 9d47c81 | Test B + adaptateur bet261 + relevé enrichi |
| 20/12 | 7589c75 | Estimateur multi-signaux (U1–U3) |
| 20/12 | 9bd9ead | Pronos : matchs commencés écartés |
| 20/12 | 3f22004 | Pronos : une seule journée |
| 20/12 | b3503fb | Capture active des résultats |
| 20/12 | ac97696 | CI : tampon capture d'écran |
| 20/12 | 793214d | Journées figées : vrai format API lu |
| 20/12 | 0caa2fd | Marchés correctement classés, cartes sans débordement |

---

## 11. Reste à faire

1. **Vérifier l'APK actuel** sur ton téléphone : 3 cotes par carte dans Matchs, « Plus probable » à des valeurs
   normales (souvent 40–50 %), pronos qui suivent la journée ouverte de bet261.
2. **Verdict du Test B** : il faut au moins 30 matchs joués. Laisse la collecte tourner une ou deux heures,
   puis envoie un relevé (Réglages → Créer le relevé).
3. Selon ce relevé : contrôler que les résultats arrivent bien par l'API (méthode B/C) et que le bilan des pronos avance.
