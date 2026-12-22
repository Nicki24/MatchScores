/**
 * Génère toutes les déclinaisons du logo à partir de app/src/ui/logoGeometry.ts :
 *   design/logo/*.svg, app/public/favicon.svg, icône adaptative Android (motif, version monochrome
 *   pour les icônes à thème d'Android 13), et les PNG des anciennes tailles.
 * Lancer : npx tsx scripts/gen-logo.ts  (les fichiers produits sont versionnés).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { LOGO_COLORS, logoShape, logoSvg } from "../app/src/ui/logoGeometry";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const res = join(root, "android/app/src/main/res");
const write = (path: string, text: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
  console.log("écrit", path);
};

write("design/logo/matchscores-icon.svg", logoSvg() + "\n");
write("design/logo/matchscores-mark.svg", logoSvg({ tile: false }) + "\n");
write("app/public/favicon.svg", logoSvg() + "\n");

// Icône adaptative : boîte de 108 dp, zone toujours visible = cercle de 33 dp de rayon autour du centre.
// Anneau ramené à 0,8 : bord extérieur à 30,4 dp du centre.
const fg = logoShape(54, 0.8);
const vector = (paths: string) =>
  `<?xml version="1.0" encoding="utf-8"?>
<!-- Généré par scripts/gen-logo.ts : ne pas modifier à la main. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
${paths}</vector>
`;
const arc = (d: string, color: string, alpha = 1) =>
  `    <path\n        android:pathData="${d}"\n        android:strokeColor="${color}"\n        android:strokeWidth="${fg.strokeWidth}"\n        android:strokeLineCap="butt"${alpha < 1 ? `\n        android:strokeAlpha="${alpha}"` : ""} />\n`;
const ball = (color: string) => `    <path\n        android:pathData="M${fg.pentagon.split(" ").join(" L")} Z"\n        android:fillColor="${color}" />\n`;

write("android/app/src/main/res/drawable/ic_launcher_foreground.xml", vector(fg.arcs.map((a) => arc(a.d, a.color)).join("") + ball(LOGO_COLORS.ball)));
// Monochrome : Android recolore selon le thème, seule l'opacité compte ; le nul reste plus pâle.
write(
  "android/app/src/main/res/drawable/ic_launcher_monochrome.xml",
  vector(fg.arcs.map((a, i) => arc(a.d, "#FFFFFFFF", i === 1 ? 0.55 : 1)).join("") + ball("#FFFFFFFF")),
);
const adaptive = `<?xml version="1.0" encoding="utf-8"?>
<!-- Généré par scripts/gen-logo.ts : ne pas modifier à la main. -->
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
    <monochrome android:drawable="@drawable/ic_launcher_monochrome" />
</adaptive-icon>
`;
write("android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml", adaptive);
write("android/app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml", adaptive);
write(
  "android/app/src/main/res/values/colors.xml",
  `<?xml version="1.0" encoding="utf-8"?>
<!-- Généré par scripts/gen-logo.ts : ne pas modifier à la main. -->
<resources>
    <color name="ic_launcher_background">${LOGO_COLORS.tile}</color>
</resources>
`,
);

// PNG des anciennes tailles (utiles seulement aux lanceurs qui ignorent l'icône adaptative).
const sizes: Record<string, number> = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
try {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM, args: ["--no-sandbox"] } : {});
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  for (const [dpi, px] of Object.entries(sizes)) {
    await page.setViewportSize({ width: px, height: px });
    await page.setContent(`<style>html,body{margin:0;background:transparent}</style>${logoSvg({ size: px })}`);
    await page.screenshot({ path: join(res, `mipmap-${dpi}/ic_launcher.png`), omitBackground: true });
    console.log("écrit", `mipmap-${dpi}/ic_launcher.png`);
  }
  await browser.close();
} catch (e) {
  console.warn("PNG non régénérés (Playwright indisponible) :", (e as Error).message);
}
