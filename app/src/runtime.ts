/**
 * Liaison entre l'interface, la base locale et l'appli Android :
 * - reçoit les captures du collecteur (via window.__msFromNative) et les enregistre ;
 * - journalise un cycle par minute et alerte après 3 cycles vides (NF3, NF4) ;
 * - relance les adresses JSON repérées si la méthode B est activée ;
 * - fait tourner la source « Démo » (simulateur) à la demande.
 */
import { useSyncExternalStore } from "react";
import { db, dbReady } from "./db";
import type { CollectorMeta } from "./core/diagnostic";
import { CaptureQueue } from "./core/captureQueue";
import { getSetting, ingestCapture, pruneStorage, setSetting, type IngestResult } from "./core/store";
import { buildPlayoutUrls, rankingUrl } from "./core/replayPlan";
import type { CaptureKind } from "./core/types";
import { defaultConfig, VirtualLeague } from "./core/sim/engine";
import { apiResults, apiRound, apiStandings } from "./core/sim/payloads";

export const APP_VERSION = "2.0.0";
export const COLLECTOR_SOURCE = "bet261";

interface NativeBridge {
  postMessage(message: string): void;
}

declare global {
  interface Window {
    MSNative?: NativeBridge;
    __msFromNative?: (json: string) => void;
  }
}

export interface RuntimeState {
  native: boolean;
  nativeVersion?: string;
  collector: { visible: boolean; url?: string; loading: boolean; title?: string; loadedOnce: boolean };
  lastCaptureAt?: string;
  lastDataAt?: string;
  captures: number;
  dataCaptures: number;
  emptyCycles: number;
  alert?: string;
  toast?: string;
  demoRunning: boolean;
}

let state: RuntimeState = {
  native: false,
  collector: { visible: false, loading: false, loadedOnce: false },
  captures: 0,
  dataCaptures: 0,
  emptyCycles: 0,
  demoRunning: false,
};
const listeners = new Set<() => void>();
const set = (patch: Partial<RuntimeState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

export function useRuntime(): RuntimeState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

export const metas: CollectorMeta[] = [];

export function sendNative(msg: Record<string, unknown>) {
  try {
    window.MSNative?.postMessage(JSON.stringify(msg));
  } catch {
    /* hors Android */
  }
}

/* ---------- Collecte écran éteint (service Android au premier plan) ---------- */

export const BACKGROUND_SETTING = "background";

/**
 * Allume ou coupe la collecte en arrière-plan côté Android. `ask` : après un geste de l'utilisateur
 * seulement, l'appli demande l'autorisation des notifications et l'exemption d'économie de batterie.
 */
export async function setBackgroundCollect(on: boolean, ask = false) {
  await setSetting(db, BACKGROUND_SETTING, on);
  sendNative({ t: "background", on, ask });
}

/** Réapplique le réglage enregistré (activé par défaut) dès que bet261 est chargé dans le collecteur. */
async function syncBackground() {
  await dbReady;
  sendNative({ t: "background", on: await getSetting(db, BACKGROUND_SETTING, true) });
}

export function toast(text: string) {
  set({ toast: text });
  setTimeout(() => state.toast === text && set({ toast: undefined }), 3500);
}

/* ---------- Enregistrement des captures (file d'attente : une transaction à la fois) ---------- */

type CaptureInput = { source: string; kind: CaptureKind; url: string; body: string; frame?: string; status?: number; method?: string; at?: number };
const queue = new CaptureQueue<{ c: CaptureInput; done: (r: IngestResult | undefined) => void }>();
let pumping = false;
let minuteData = 0;

/**
 * Met une capture en file (voir core/captureQueue.ts : réponses API d'abord, une seule capture de
 * texte en attente par page). Résout avec le résultat, ou undefined si remplacée par une plus récente.
 */
export function enqueueCapture(c: CaptureInput): Promise<IngestResult | undefined> {
  return new Promise((resolve) => {
    const dom = c.kind === "dom";
    queue.push({ value: { c, done: resolve }, priority: dom ? 1 : 0, coalesceKey: dom ? `${c.source}|${c.frame ?? c.url}` : undefined, onDrop: () => resolve(undefined) });
    void pump();
  });
}

async function pump() {
  if (pumping) return;
  pumping = true;
  try {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const { c, done } = item.value;
      try {
        done(await ingestOne(c));
      } catch {
        done(undefined);
      }
    }
  } finally {
    pumping = false;
  }
}

async function ingestOne(c: CaptureInput): Promise<IngestResult | undefined> {
  await dbReady;
  // Source désactivée dans les réglages (F6) : capture ignorée
  if ((await db.sources.get(c.source))?.enabled === false) return undefined;
  const r: IngestResult = await ingestCapture(db, {
    source_id: c.source,
    kind: c.kind,
    url: c.url,
    frame: c.frame,
    status: c.status,
    method: c.method,
    payload: c.body,
    captured_at: new Date(c.at ?? Date.now()).toISOString(),
  });
  // Une lecture inchangée confirme aussi que les données affichées sont à jour
  const hasData = r.unchanged || r.matches + r.odds + r.standings > 0;
  if (hasData) minuteData++;
  const now = new Date().toISOString();
  set({ captures: state.captures + 1, lastCaptureAt: now, ...(hasData ? { dataCaptures: state.dataCaptures + 1, lastDataAt: now } : {}) });
  return r;
}

/* ---------- Messages de l'appli Android ---------- */

interface NativeMessage {
  t: string;
  [k: string]: unknown;
}

const pendingShots: ((dataUrl?: string) => void)[] = [];

function onNative(m: NativeMessage) {
  switch (m.t) {
    case "capture":
      enqueueCapture({
        source: COLLECTOR_SOURCE,
        kind: m.kind as CaptureKind,
        url: String(m.url ?? ""),
        body: String(m.body ?? ""),
        frame: m.frame as string | undefined,
        status: m.status as number | undefined,
        method: m.method as string | undefined,
        at: m.at as number | undefined,
      });
      break;
    case "meta":
      metas.push({ ...(m as Record<string, unknown>), what: String(m.what), url: String(m.url ?? ""), at: new Date().toISOString() });
      if (metas.length > 500) metas.splice(0, metas.length - 500);
      break;
    case "collector": {
      const wasLoaded = state.collector.loadedOnce;
      set({
        collector: {
          visible: Boolean(m.visible),
          url: m.url as string | undefined,
          loading: Boolean(m.loading),
          title: m.title as string | undefined,
          loadedOnce: state.collector.loadedOnce || (!m.loading && !!m.url),
        },
      });
      if (!wasLoaded && state.collector.loadedOnce) void syncBackground();
      break;
    }
    case "background":
      // « Arrêter » depuis la notification : le choix est enregistré pour les prochains lancements
      void setSetting(db, BACKGROUND_SETTING, Boolean(m.on));
      break;
    case "app":
      set({ native: true, nativeVersion: m.version as string | undefined });
      break;
    case "shot":
      pendingShots.splice(0).forEach((r) => r(m.dataUrl as string | undefined));
      break;
    case "saved":
      toast(m.ok ? `Enregistré : ${m.name}` : `Échec de l'enregistrement : ${m.error ?? "inconnu"}`);
      break;
  }
}

export function requestCollectorShot(): Promise<string | undefined> {
  if (!state.native) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    pendingShots.push(resolve);
    sendNative({ t: "shot" });
    setTimeout(() => resolve(undefined), 4000);
  });
}

/** Enregistre un fichier (relevé) : Téléchargements + partage sur Android, téléchargement dans un navigateur. */
export function saveFile(name: string, mime: string, text: string) {
  if (state.native) {
    const id = Math.random().toString(36).slice(2);
    const size = 400_000;
    const total = Math.ceil(text.length / size) || 1;
    for (let i = 0; i < total; i++) sendNative({ t: "saveFile", id, name, mime, index: i, total, data: text.slice(i * size, (i + 1) * size) });
    return;
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/* ---------- Cycles d'une minute (NF3) et alerte (NF4) ---------- */

async function minuteTick() {
  const collecting = (state.native && state.collector.loadedOnce) || state.demoRunning;
  if (!collecting) return;
  await dbReady;
  const data = minuteData;
  minuteData = 0;
  await db.cycles.add({ source_id: state.demoRunning && !state.native ? "demo" : COLLECTOR_SOURCE, started_at: new Date().toISOString(), duration_ms: 0, kind: "timer", matches: data, odds: 0, standings: 0 });
  const empty = data === 0 ? state.emptyCycles + 1 : 0;
  if (empty >= 3 && !state.alert) {
    const alert = "Aucune donnée reçue depuis 3 minutes : le site a peut-être changé, ou la page ouverte n'est pas celle des matchs. Crée un relevé de diagnostic.";
    set({ emptyCycles: empty, alert });
    sendNative({ t: "notify", title: "MatchScores : collecte interrompue", text: "Aucune donnée depuis 3 cycles." });
  } else set({ emptyCycles: empty, ...(empty === 0 ? { alert: undefined } : {}) });
  // Collecte sans surveillance : si plus rien n'arrive, on recharge la page bet261 (le collecteur est
  // réinjecté au chargement). Au plus une fois toutes les 10 min, pour ne pas boucler si le site est en panne.
  if (state.native && collectorWatchdog(empty, Date.now())) sendNative({ t: "reloadCollector" });
}

let lastReloadAt = 0;
/** Recharger après 5 minutes sans donnée, puis au plus toutes les 10 minutes tant que rien ne revient. */
export function collectorWatchdog(emptyCycles: number, now: number): boolean {
  if (emptyCycles < 5 || now - lastReloadAt < 10 * 60_000) return false;
  lastReloadAt = now;
  return true;
}

/* ---------- Classement officiel bet261 (une demande par journée) ---------- */

let lastRankingAt = 0;
export const RANKING_EVERY_MS = 2 * 60_000;
/**
 * bet261 n'envoie son classement que quand on ouvre son onglet Classement : sans lui, l'appli devait le
 * reconstituer avec les résultats collectés, et il différait de celui de bet261. On le demande donc une fois
 * par journée (comme la page), tant que la collecte reçoit des données.
 */
async function rankingTick() {
  const now = Date.now();
  if (now - lastRankingAt < RANKING_EVERY_MS - 5000) return;
  if (!state.lastDataAt || now - Date.parse(state.lastDataAt) > 3 * 60_000) return;
  const since = new Date(now - 3 * 3600_000).toISOString();
  const urls = (await db.cycles.where("started_at").above(since).toArray()).filter((c) => c.url && c.source_id === COLLECTOR_SOURCE).map((c) => c.url!);
  const url = rankingUrl(urls);
  if (!url) return;
  lastRankingAt = now;
  sendNative({ t: "replay", urls: [url] });
}

/* ---------- Méthode B : relecture des adresses JSON repérées ---------- */

async function replayTick() {
  // Besoin d'une page bet261 chargée : __msReplay rejoue via le fetch de la page (cookies inclus).
  if (!state.native || !state.collector.loadedOnce) return;
  await dbReady;
  await rankingTick();
  const since = new Date(Date.now() - 30 * 60_000).toISOString();
  const cycles = await db.cycles.where("started_at").above(since).toArray();
  const recentUrls = cycles.filter((c) => c.url).map((c) => c.url!);

  const urls: string[] = [];
  // 1) Rejeu actif des RÉSULTATS : coupé (relevé 21/12). La page demande elle-même le playout de chaque
  //    journée 1 s avant le coup d'envoi (capturé à chaque fois), alors que nos rejeux, même avec l'URL
  //    exacte de la page, recevaient tous 504. On ne les relance que si le réglage « replay » est activé.
  if (await getSetting(db, "replay", false)) {
    const bet261Matches = await db.matches
      .where("kickoff_at")
      .between(new Date(Date.now() - 35 * 60_000).toISOString(), new Date().toISOString())
      .filter((m) => m.source_id === COLLECTOR_SOURCE && (m.status === "scheduled" || m.status === "finished"))
      .toArray();
    urls.push(...buildPlayoutUrls(bet261Matches, recentUrls, Date.now()));
  }

  // 2) Re-lecture générique des listes (cotes fraîches) seulement si la méthode B est activée.
  if (await getSetting(db, "replay", false)) {
    urls.push(...new Set(cycles.filter((c) => c.kind === "xhr" && c.matches > 0 && c.url).map((c) => c.url!)));
  }

  const unique = [...new Set(urls)].slice(0, 8);
  if (unique.length) sendNative({ t: "replay", urls: unique });
}

/* ---------- Source « Démo » ---------- */

const demoLeague = new VirtualLeague(defaultConfig({ roundSeconds: 90, liveSeconds: 15, startedAt: Date.UTC(2026, 0, 1) }));
let demoTimer: ReturnType<typeof setInterval> | undefined;

function demoText(now: number) {
  const s = demoLeague.state(now);
  const time = (ms: number) => new Date(ms).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  return [
    s.league,
    `Journée ${s.round}`,
    ...s.matches.flatMap((m) => [time(m.kickoff), m.home, m.away, "1", m.odds["1X2"][0].toFixed(2), "X", m.odds["1X2"][1].toFixed(2), "2", m.odds["1X2"][2].toFixed(2)]),
  ].join("\n");
}

function demoTick() {
  const now = Date.now();
  const s = demoLeague.state(now);
  enqueueCapture({ source: "demo", kind: "xhr", url: "demo://api/round", body: JSON.stringify(apiRound(s)), at: now });
  enqueueCapture({ source: "demo", kind: "xhr", url: "demo://api/results", body: JSON.stringify(apiResults(s, 3)), at: now });
  enqueueCapture({ source: "demo", kind: "xhr", url: "demo://api/standings", body: JSON.stringify(apiStandings(s)), at: now });
  enqueueCapture({ source: "demo", kind: "dom", url: "demo://page", body: demoText(now), at: now });
}

export async function setDemo(on: boolean) {
  if (demoTimer) clearInterval(demoTimer);
  demoTimer = undefined;
  set({ demoRunning: on });
  if (on) {
    demoTick();
    demoTimer = setInterval(demoTick, 5000);
  }
}

/* ---------- Démarrage ---------- */

let started = false;
export function startRuntime() {
  if (started) return;
  started = true;
  window.__msFromNative = (json: string) => {
    try {
      onNative(JSON.parse(json));
    } catch {
      /* message illisible */
    }
  };
  set({ native: !!window.MSNative });
  sendNative({ t: "ready" });
  setInterval(minuteTick, 60_000);
  setInterval(replayTick, 30_000);
  setInterval(() => dbReady.then(() => pruneStorage(db)).catch(() => undefined), 10 * 60_000);
  dbReady.then(async () => {
    const demo = await db.sources.get("demo");
    if (demo?.enabled) setDemo(true);
  });
}
