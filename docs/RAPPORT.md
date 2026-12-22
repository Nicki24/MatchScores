# MatchScores — rapport complet du projet

*Dépôt `Nicki24/MatchScores` · branche de développement `claude/affectionate-babbage-kzz0d5` · état au 22/12/2026 (dernier commit 7e01f01, APK publié le 22/12 à 12:28, heure de Madagascar)*

APK à jour : https://github.com/Nicki24/MatchScores/releases/download/matchscores-android/MatchScores.apk

---

## Sommaire

1. Objectif et règle de fond
2. Phase 1 (17/10) — première version, abandonnée
3. Phase 2 (19/10) — refonte MatchScores v2
4. Phase 3 (20/12 matin) — recherche de prédiction et lecture dédiée bet261
5. Phase 4 (20/12) — estimateur multi-signaux (lot U)
6. Phase 5 (20/12 après-midi) — corrections à partir de tes captures
7. Phase 6 (21/12) — fiabilité de la collecte, vitesse, résultats justes, Test C
8. Phase 7 (22/12) — relevé de la nuit : le verdict sur 1 420 matchs
9. Phase 8 (22/12) — nouvelle identité visuelle (logo anneau 1 · X · 2)
10. Taux de réussite : ce que l'appli peut et ne peut pas faire
11. Ce que l'on sait de bet261
12. Architecture actuelle
13. Vérifications automatiques et builds
14. Chronologie des commits
15. Reste à faire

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

## 7. Phase 6 (21/12) — fiabilité de la collecte, vitesse, résultats justes, Test C

| # | Problème | Cause trouvée | Correction | Commit |
|---|---|---|---|---|
| 1 | La collecte pouvait caler sans que l'appli s'en rende compte | Aucune surveillance | **Chien de garde** : 5 minutes sans donnée → la page bet261 est rechargée (au plus une fois toutes les 10 min) | ecfc3f2 |
| 2 | Chercher un biais autrement que par la périodicité | — | **Test C** : calibration des cotes, séries de victoires à domicile, répartition des scores ; correction de Bonferroni + vérification sur des matchs mis de côté | ecfc3f2 |
| 3 | Matchs affichés jusqu'à 18 min en retard, pronos en retard | Chaque lecture d'écran (toutes les secondes) faisait la queue derrière les réponses de l'API ; écritures en base une par une (5 s à 22 s par lot sur le téléphone) | **File prioritaire** (API d'abord, une seule lecture d'écran en attente), écritures groupées : 5 s → 9 ms, 22 s → 31 ms | 13b75de |
| 4 | Faux résultats 0-0 | Le texte du direct (« 07' Newcastle 0 - 0 ») était lu comme un score final et écrasait le vrai résultat de l'API | Le direct reste « en cours » ; un score de l'API n'est jamais écrasé par le texte affiché ; **réparation** des scores déjà faussés ; rejeu des résultats coupé (bet261 le refusait : erreurs 504) | 997109b |
| 5 | Écran figé ~40 s après chaque journée (relevé du 22/12) | Le bilan des pronos relisait les cotes des ~1 400 matchs à chaque nouveau résultat | Pronostic d'avant-match gardé en mémoire : seules les cotes des 10 nouveaux matchs sont lues | f4ddd95 |

Partie d'une demande du 21/12 **non réalisée**, par choix : placement automatique de paris, délais
aléatoires pour échapper à la détection des robots, et mises déclenchées sur des résultats lus avant leur
affichage. Seuls le chien de garde et le Test C ont été retenus.

---

## 8. Phase 7 (22/12) — relevé de la nuit : le verdict sur 1 420 matchs

Relevé du 22/12 à 11:29 (collecte depuis le matin, version 2.0.31) :

- **Technique** : 0 erreur, 0 rejet du serveur, journée intégrée en 0,4 à 0,6 s, 500 résultats sur 590
  rattachés à leur match (85 % ; les 90 autres portent des identifiants d'une autre série et ne créent
  aucun faux match).
- **Calibration des cotes** (851 matchs) : domicile 404 observés pour 402 attendus, nuls 197 pour 191,
  extérieur 250 pour 258 ; vérification sur matchs mis de côté p = 0,59. **Les cotes de bet261 décrivent
  exactement le tirage.**
- **Test B** (répétition des résultats, 1 417 matchs) : rien de confirmé (p corrigé 0,65).
- **Test C** : rien de confirmé. Seul écart : la répartition des scores, due aux différences de niveau
  entre équipes, déjà intégrées dans les cotes (non exploitable).
- **Provably fair** : champ présent, non exploitable.

Conclusion : les pronostics de l'appli sont aussi justes que possible, et aucune faille n'apparaît dans ce
qui a été mesuré. Une mise perd en moyenne la marge, environ 6,6 % sur le 1X2.

---

## 9. Phase 8 (22/12) — nouvelle identité visuelle (logo anneau 1 · X · 2)

Propositions sur un canevas (3 logos, 2 écrans, palette, plan) ; logo A retenu, puis 5 étapes, un commit chacune :

| Étape | Contenu | Commit |
|---|---|---|
| 1 | Logo anneau 1 · X · 2 (géométrie unique `logoGeometry.ts`, générateur `scripts/gen-logo.ts`), icône Android adaptative + monochrome (icônes à thème d'Android 13), icône ronde, écran de démarrage Android 12+, favicon, logo dans l'en-tête | b62a7ed |
| 2 | Polices Inter et Space Grotesk embarquées (~70 ko, hors ligne) ; couleurs nommées : vert = 1, gris = X, cyan = 2 ; plus de dégradés | 123e02e |
| 3 | Composants : barre 1 · X · 2 avec les cotes, avertissement repliable, tuiles de chiffres, compte à rebours, jauge probabilité / risque, repère de l'onglet actif | 302d92c |
| 4 | Écrans : Matchs (cartes compactes), Pronos (marge et bilan en tête), Résultats, détail, Collecte, Plus | 78d2632 |
| 5 | Test « aucun débordement » sur les 6 onglets, guide `design/README.md` | 7e01f01 |

Collecte, base, calculs et `MainActivity.kt` : aucun changement.

---

## 10. Taux de réussite : ce que l'appli peut et ne peut pas faire

**Match « assuré » : 0 %.** Le tirage est aléatoire et les cotes le décrivent exactement (section 8).
Ordres de grandeur, tirés des cotes de bet261 et du relevé du 22/12 :

| Pronostic | Réussite attendue | Gain moyen par mise |
|---|---|---|
| Issue la plus probable (1X2), tous matchs | ≈ 45 à 50 % (domicile gagne 47 % des matchs) | ≈ −6,6 % |
| Les plus sûrs d'une journée (cote 1,35 à 1,60) | ≈ 60 à 70 % : 1 sur 3 perd | ≈ −6,6 % |
| Double chance la plus sûre | ≈ 70 à 80 % | négatif (marge) |
| Score exact le plus probable | ≈ 10 à 12 % | négatif, marge plus forte |
| Combiné des 3 plus sûrs | ≈ 25 % | ≈ −18 % (la marge se multiplie) |

Le chiffre exact de **ton** téléphone est affiché en direct dans Pronos → tuile « Bilan des pronos »
(réussite réelle et réussite attendue). Ce que l'appli fait bien : dire quelle issue est la plus probable
et de combien, et vérifier en continu que bet261 ne dérive pas. Ce qu'aucune version ne peut faire tant
que les tests B et C restent négatifs : rendre une mise gagnante en moyenne.

---

## 11. Ce que l'on sait de bet261


- Hôte API : `hg-event-api-prod.sporty-tech.net`, chemins `/api/instantleagues/…`.
- `/{instance}/matches` → `{rounds:[{expectedStart, roundNumber, matches:[…]}]}` ; `/round/{N}` → `{round:{…}}`.
- L'heure de coup d'envoi est portée par la **journée** ; chaque match porte une date factice `0001-01-01`.
- Résultats : `/round/{N}/playout` → chronologie des buts ; score final = dernier point.
- Une journée ≈ toutes les 2 minutes ; numéros de journée 1 à 38 qui recommencent chaque saison (~76 min).
- Chaque match propose **32 marchés** ; MatchScores n'en garde que 5 : 1X2, double chance, score exact,
  plus/moins 2,5, les deux équipes marquent.
- Flux temps réel : WebSocket SignalR `hg-push-api-prod.sporty-tech.net` (il concerne les vrais sports, pas les virtuels).
- La page demande, 70 s avant chaque journée, la liste de la journée (10 matchs, ~380 cotes) et celle de la
  journée suivante, puis les résultats (`/playout`) 1 s avant la fin. `eventCategoryId` = saison (change
  toutes les ~76 min). Les requêtes rejouées par l'appli sont refusées (504) : seules comptent celles de la page.
- Marge du bookmaker sur le 1X2 : ≈ 6 à 7 %.

---

## 12. Architecture actuelle

```
android/                     coquille Kotlin : WebView collecteur + WebView interface, pont natif (rejeu)
app/src/collector/hook.ts    collecteur injecté dans bet261
app/src/runtime.ts           réception des captures (file prioritaire), chien de garde, nettoyage périodique
app/src/core/captureQueue.ts file prioritaire des captures (API avant texte affiché)
app/src/core/biasDetector.ts Test C (écarts statistiques)
app/src/core/normalize/      adaptateurs (générique + bet261Adapter)
app/src/core/store.ts        base locale, fusion des matchs, historique des cotes, réparation
app/src/core/upcoming.ts     prochaine journée ouverte
app/src/core/replayPlan.ts   journées dont il faut aller chercher le résultat
app/src/core/predict*.ts     pronostics, Test B, estimateur multi-signaux
app/src/ui/                  onglets de l'appli, logo (Logo.tsx, logoGeometry.ts), composants (kit.tsx)
design/                      guide d'identité et logos SVG ; scripts/gen-logo.ts régénère les icônes
tests/unit, tests/e2e        tests automatiques
tools/ci, .github/workflows  test émulateur et publication de l'APK
```

---

## 13. Vérifications automatiques et builds

État au dernier commit : typecheck OK · **117 tests unitaires** (19 fichiers) · build OK ·
**9 tests de bout en bout** dans le navigateur (dont « aucun débordement » sur chaque onglet) ·
test sur émulateur Android dans la CI.

Builds lancés à ta demande (« lance le build »), tous réussis et publiés au même lien fixe :

| Run | Commit | Publié (heure de Madagascar) |
|---|---|---|
| 50639948084 | 0caa2fd | 20/12 17:59 |
| 50735305547 | ecfc3f2 | 21/12 08:34 |
| 50814182191 | 13b75de | 21/12 16:53 |
| 50829586791 | 997109b | 21/12 18:13 |
| 51012992936 | f4ddd95 | 22/12 11:48 |
| 51020693955 | 7e01f01 | 22/12 12:28 |

---

## 14. Chronologie des commits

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
| 20/12 | 9bd9ead, 3f22004 | Pronos : matchs commencés écartés, une seule journée |
| 20/12 | b3503fb, ac97696 | Capture active des résultats ; CI : tampon capture d'écran |
| 20/12 | 793214d | Journées figées : vrai format API lu |
| 20/12 | 0caa2fd | Marchés correctement classés, cartes sans débordement |
| 21/12 | 0ff3416 | Rapport complet |
| 21/12 | ecfc3f2 | Chien de garde de la collecte + Test C |
| 21/12 | 13b75de | Retard de l'appli : file prioritaire, écritures groupées |
| 21/12 | 997109b | Résultats : direct ≠ terminé, l'API prime, réparation |
| 22/12 | f4ddd95 | Bilan des pronos incrémental (fin des blocages de 40 s) |
| 22/12 | b62a7ed → 7e01f01 | Nouvelle identité visuelle (5 étapes) |

---

## 15. Reste à faire

1. **Vérifier l'APK du 22/12** : nouvelle icône (et version à thème), écran de démarrage, nouveaux écrans ;
   plus de blocage de ~40 s après chaque journée. Une capture suffit si quelque chose s'affiche mal.
2. **Un relevé après une ou deux heures** pour confirmer la fin des blocages (temps de lecture de l'écran).
3. Proposé, non fait : **collecte en arrière-plan** (service Android au premier plan avec notification),
   pour ne plus devoir garder l'appli ouverte.
4. Les tests B et C continuent de tourner : si un jour un écart est confirmé sur des matchs mis de côté,
   l'appli l'affichera.
