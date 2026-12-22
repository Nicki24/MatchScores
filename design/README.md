# Identité visuelle MatchScores

## Logo : anneau 1 · X · 2

La barre de probabilités d'une carte de match, refermée en cercle (domicile 40 %, nul 26 %,
extérieur 34 %), autour du pentagone d'un ballon. Proportions fixes.

- Source unique : `app/src/ui/logoGeometry.ts` (utilisée par `Logo.tsx` dans l'interface).
- `npx tsx scripts/gen-logo.ts` régénère : `design/logo/*.svg`, `app/public/favicon.svg`, l'icône
  adaptative Android (motif, version monochrome pour les icônes à thème d'Android 13, couleur de
  fond) et les PNG des anciennes tailles (`PW_CHROMIUM=/chemin/chromium` si Playwright n'a pas son
  propre navigateur).

## Couleurs (`app/src/index.css`, `@theme`)

| Nom | Valeur | Usage |
|---|---|---|
| ink-950 / 900 / 800 / 700 | #070B14 / #0B111E / #121A2B / #1B2538 | fond, cartes, tuile du logo, bordures |
| home | #34D399 | issue 1 (domicile), couleur de marque, bouton principal |
| draw | #94A3B8 | issue X (nul) |
| away | #22D3EE | issue 2 (extérieur) |
| amber-400 | #FBBF24 | avertissements, démo |
| rose-400 | #FB7185 | risque, défaites |

Règle : une couleur par issue, partout. Pas de dégradé.

## Typographie

Polices embarquées dans l'APK (jeu latin, polices variables, licence OFL : `app/src/assets/fonts`).

- Space Grotesk (`font-display`) : titres, cotes, pourcentages, scores.
- Inter (`font-sans`) : tout le reste. Chiffres à chasse fixe (`.tabular`).

## Composants (`app/src/ui/kit.tsx`)

`OddsBar` (barre 1·X·2 avec cotes), `Notice` (avertissement repliable), `StatTile`, `Countdown`,
`ProbabilityMeter`, `Card`, `Button`, `Pill`, `Section`.
