# Journal des modifications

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
