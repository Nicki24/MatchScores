import { describe, expect, it } from "vitest";
import { scanProvablyFair } from "../../app/src/core/provablyFair";
import { buildDiagnostic } from "../../app/src/core/diagnostic";
import type { RawCapture } from "../../app/src/core/types";

const raw = (payload: string, i = 1, kind: RawCapture["kind"] = "xhr"): RawCapture => ({
  source_id: "bet261",
  kind,
  url: "https://api.example/virtual/round",
  payload,
  captured_at: new Date(Date.UTC(2026, 9, 19, 10, 0, i)).toISOString(),
  hash: String(i),
});

describe("scanner provably-fair", () => {
  it("renvoie null quand aucun champ n'est présent (RNG serveur : cas attendu)", () => {
    expect(scanProvablyFair('{"events":[{"home":"A","away":"B","odds":[1.8,3.4,4.1]}]}')).toBeNull();
    expect(scanProvablyFair("")).toBeNull();
    expect(scanProvablyFair(null)).toBeNull();
  });

  it("repère un schéma de graine imbriqué et son chemin", () => {
    const hits = scanProvablyFair('{"round":{"serverSeed":"ab12cd","clientSeed":"xyz","nonce":42},"score":"2-1"}');
    expect(hits).not.toBeNull();
    const tokens = hits!.map((h) => h.token).sort();
    expect(tokens).toEqual(["clientseed", "nonce", "serverseed"]);
    expect(hits!.find((h) => h.token === "serverseed")!.path).toBe("$.round.serverSeed");
    expect(hits!.every((h) => h.weak === false)).toBe(true);
  });

  it("distingue le jeton le plus spécifique (serverSeed/resultHash, pas seed/hash)", () => {
    const hits = scanProvablyFair('{"resultHash":"deadbeef","gameId":"g-99"}')!;
    expect(hits.map((h) => h.token).sort()).toEqual(["gameid", "resulthash"]);
  });

  it("marque les jetons larges (hash, hm) comme peu fiables", () => {
    const hits = scanProvablyFair('{"hash":"ff00","hm":"1"}')!;
    expect(hits.every((h) => h.weak)).toBe(true);
  });

  it("couvre le snake_case en repli texte (jetons spécifiques)", () => {
    const hits = scanProvablyFair('server_seed=abc; round_id=7; irrelevant=1')!;
    const tokens = hits.map((h) => h.token).sort();
    expect(tokens).toContain("serverseed");
    expect(tokens).toContain("roundid");
    expect(hits.every((h) => h.path.startsWith("~text."))).toBe(true);
  });

  it("couvre le snake_case en JSON (clé normalisée)", () => {
    const hits = scanProvablyFair('{"server_seed":"abc","round_id":7,"result_hash":"ff"}')!;
    expect(hits.map((h) => h.token).sort()).toEqual(["resulthash", "roundid", "serverseed"]);
    expect(hits.find((h) => h.token === "serverseed")!.path).toBe("$.server_seed");
  });

  it("gère un préfixe de longueur façon SSE", () => {
    const hits = scanProvablyFair('128{"nonce":5}')!;
    expect(hits.map((h) => h.token)).toContain("nonce");
  });
});

describe("relevé : section provablyFair", () => {
  const base = { appVersion: "2.0.0", userAgent: "test", cycles: [], metas: [], counts: { matches: 0, odds: 0, standings: 0 } };

  it("absent par défaut : present=false, exploitable=false", () => {
    const d = buildDiagnostic({ ...base, raw: [raw('{"events":[]}')] });
    expect(d.provablyFair.present).toBe(false);
    expect(d.provablyFair.exploitable).toBe(false);
    expect(d.provablyFair.tokens).toContain("serverSeed");
  });

  it("agrège les champs forts et marque exploitable, en ignorant le texte affiché (dom)", () => {
    const d = buildDiagnostic({
      ...base,
      raw: [raw('{"serverSeed":"aa"}', 1), raw('{"serverSeed":"bb"}', 2), raw("serverSeed au milieu d'une page", 3, "dom")],
    });
    expect(d.provablyFair.present).toBe(true);
    expect(d.provablyFair.exploitable).toBe(true);
    const seed = d.provablyFair.fields.find((f) => f.field === "serverseed")!;
    expect(seed.count).toBe(2); // la capture « dom » n'est pas scannée
  });
});
