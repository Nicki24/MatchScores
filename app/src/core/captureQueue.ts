/**
 * File des captures à enregistrer, une à la fois (une transaction IndexedDB à la fois).
 *
 * Sur un téléphone modeste, lire et enregistrer le texte d'une page prend plusieurs secondes alors
 * que la page en envoie un toutes les 3 s pendant le direct : une file FIFO grossit sans fin et la
 * liste de la journée suivante (réponse API) passe des dizaines de secondes trop tard. D'où :
 *  - priorité : les réponses API (xhr, ws, sse, rejeu) passent avant le texte affiché ;
 *  - fusion : pour un même flux de texte, seule la DERNIÈRE capture en attente est gardée
 *    (les précédentes sont périmées : la page a déjà changé).
 */
export interface QueueItem<T> {
  value: T;
  /** 0 = prioritaire (API), 1 = texte affiché. */
  priority: number;
  /** Clé de fusion : une seule capture en attente par clé (la plus récente). */
  coalesceKey?: string;
  /** Appelé quand l'élément est remplacé par une capture plus récente du même flux. */
  onDrop?: () => void;
}

export class CaptureQueue<T> {
  private items: QueueItem<T>[] = [];

  get size() {
    return this.items.length;
  }

  push(item: QueueItem<T>) {
    if (item.coalesceKey != null) {
      const i = this.items.findIndex((x) => x.coalesceKey === item.coalesceKey);
      if (i >= 0) {
        this.items[i].onDrop?.();
        this.items.splice(i, 1);
      }
    }
    this.items.push(item);
  }

  /** Prochain élément : priorité la plus forte d'abord, puis ordre d'arrivée. */
  shift(): QueueItem<T> | undefined {
    if (!this.items.length) return undefined;
    let best = 0;
    for (let i = 1; i < this.items.length; i++) if (this.items[i].priority < this.items[best].priority) best = i;
    return this.items.splice(best, 1)[0];
  }
}
