/**
 * Scanner « provably-fair » (point A de la prédiction).
 *
 * Lit les corps déjà capturés par le collecteur (réponses JSON/XHR/WS/SSE) et nomme
 * les champs qui, s'ils existaient côté client AVANT la diffusion d'un round, rendraient
 * l'issue vérifiable puis reconstructible (schéma serverSeed / clientSeed / nonce → hash,
 * à la Stake). Il n'attaque rien : il inspecte des réponses déjà reçues et liste les champs
 * présents, pour trancher empiriquement si bet261 / Sporty-tech expose un tel schéma.
 *
 * Résultat attendu sur un RNG certifié serveur : aucun champ (scanProvablyFair -> null).
 * Un roundId / gameId seul sert à l'alignement des rounds, ce n'est PAS une graine.
 * Seul un serverSeed, ou (clientSeed + nonce), ou un resultHash publié avant le résultat
 * ouvre la branche de reconstruction (D).
 */

/** Jetons exacts recherchés (casse ignorée ; variantes snake_case repérées par « contient »). */
export const PF_TOKENS = [
  "serverSeed",
  "clientSeed",
  "seed",
  "nonce",
  "resultHash",
  "hash",
  "hm",
  "roundId",
  "gameId",
] as const;

export type PfToken = (typeof PF_TOKENS)[number];

/** Jetons faibles (larges, sujets aux faux positifs) : signalés comme tels dans l'audit. */
export const PF_WEAK_TOKENS: readonly string[] = ["hash", "hm"];

// Alternance triée par longueur décroissante : « serverSeed » testé avant « seed »,
// « resultHash » avant « hash » ; .exec rend alors le jeton canonique le plus spécifique.
const sorted = [...PF_TOKENS].sort((a, b) => b.length - a.length);
// JSON : la clé est normalisée (séparateurs retirés) avant ce test, donc jetons bruts.
const TOKEN_RE = new RegExp(`(${sorted.join("|")})`, "i");
// Texte : séparateur _/-/espace optionnel aux frontières camelCase (server_seed, round-id…).
const sep = (t: string) => t.replace(/([a-z])([A-Z])/g, "$1[_\\-\\s]?$2");
const KV_RE = new RegExp(`["']?(${sorted.map(sep).join("|")})["']?\\s*[:=]\\s*["']?([A-Za-z0-9_\\-+/=.]{1,128})`, "gi");

const MAX_VAL = 160;
const short = (v: unknown): string => {
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > MAX_VAL ? s.slice(0, MAX_VAL) + "…" : s;
};

/** Clé sans séparateurs (server_seed -> serverseed) pour la comparer aux jetons bruts. */
const normKey = (key: string) => key.replace(/[_\-\s]/g, "");

/** Jeton canonique (minuscule, le plus spécifique) correspondant à une clé. */
const canon = (key: string): string => {
  const m = TOKEN_RE.exec(normKey(key));
  return (m ? m[1] : key).toLowerCase();
};

export interface PfHit {
  /** Jeton canonique qui a matché (minuscule, ex. « serverseed »). */
  token: string;
  /** Chemin dans le JSON (ex. « $.round.serverSeed »), ou « ~text.<clé> » en repli texte. */
  path: string;
  /** Valeur rencontrée, tronquée, en texte. */
  value: string;
  /** Jeton large (hash/hm) : correspondance peu fiable. */
  weak: boolean;
}

/**
 * Parcourt un corps capturé et renvoie les champs provably-fair présents, ou null si aucun.
 * JSON (objet/tableau, éventuellement préfixé d'une longueur façon SSE) : marche récursive sur
 * les clés feuilles. Sinon : repli regex clé:valeur / clé=valeur sur le texte brut.
 */
export function scanProvablyFair(payload: string | null | undefined): PfHit[] | null {
  if (!payload) return null;
  const hits: PfHit[] = [];
  const seen = new Set<string>();
  const push = (token: string, path: string, value: string) => {
    const dedup = `${token}@${path}`;
    if (seen.has(dedup)) return;
    seen.add(dedup);
    hits.push({ token, path, value, weak: PF_WEAK_TOKENS.includes(token) });
  };

  const trimmed = payload.replace(/^\s*\d+\s*/, "").trimStart(); // préfixe de longueur / SSE « 123{…} »
  let parsed = false;
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      walk(JSON.parse(trimmed), "$", push);
      parsed = true;
    } catch {
      parsed = false;
    }
  }
  if (!parsed || hits.length === 0) {
    KV_RE.lastIndex = 0;
    for (let m = KV_RE.exec(payload); m; m = KV_RE.exec(payload)) push(canon(m[1]), `~text.${m[1]}`, short(m[2]));
  }
  return hits.length ? hits : null;
}

function walk(node: unknown, path: string, push: (t: string, p: string, v: string) => void): void {
  if (Array.isArray(node)) {
    // Limite la casse sur de grands tableaux (listes de matchs) : les 50 premiers suffisent à l'audit.
    for (let i = 0; i < Math.min(node.length, 50); i++) walk(node[i], `${path}[${i}]`, push);
    return;
  }
  if (node && typeof node === "object") {
    for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
      const isLeaf = child === null || typeof child !== "object";
      if (isLeaf && TOKEN_RE.test(normKey(key))) push(canon(key), `${path}.${key}`, short(child));
      else walk(child, `${path}.${key}`, push);
    }
  }
}
