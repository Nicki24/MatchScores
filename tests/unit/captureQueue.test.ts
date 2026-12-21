import { describe, expect, it } from "vitest";
import { CaptureQueue } from "../../app/src/core/captureQueue";

describe("CaptureQueue", () => {
  it("les réponses API passent avant le texte affiché, dans l'ordre d'arrivée", () => {
    const q = new CaptureQueue<string>();
    q.push({ value: "dom1", priority: 1, coalesceKey: "page-a" });
    q.push({ value: "api1", priority: 0 });
    q.push({ value: "api2", priority: 0 });
    expect([q.shift()!.value, q.shift()!.value, q.shift()!.value]).toEqual(["api1", "api2", "dom1"]);
    expect(q.shift()).toBeUndefined();
  });

  it("une seule capture de texte en attente par page : la plus récente remplace les autres", () => {
    const q = new CaptureQueue<string>();
    const dropped: string[] = [];
    for (let i = 1; i <= 10; i++) q.push({ value: `dom${i}`, priority: 1, coalesceKey: "page-a", onDrop: () => dropped.push(`dom${i}`) });
    q.push({ value: "autre", priority: 1, coalesceKey: "page-b" });
    expect(q.size).toBe(2);
    expect(dropped).toHaveLength(9);
    expect(q.shift()!.value).toBe("dom10");
  });
});
