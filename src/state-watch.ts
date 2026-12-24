/**
 * state-watch.ts — savoir si un nouvel objet `hass` concerne la scène.
 *
 * Home Assistant pousse un `hass` neuf à chaque changement d'état de la maison,
 * plusieurs fois par seconde avec quelques compteurs d'énergie. Redessiner la 3D
 * à chaque fois occupait la carte graphique pour rien.
 */

const ENTITY_ID = /\b[a-z_]+\.[a-z0-9_]+\b/g;

/**
 * Tout ce qui ressemble à une entité dans une configuration, où qu'elle soit
 * rangée : une liste écrite champ par champ oublierait le prochain ajouté. Un
 * faux positif (« home.glb ») ne coûte rien, il n'a jamais d'état.
 */
export function mentionedEntities(...sources: unknown[]): string[] {
  const ids = new Set<string>();
  for (const s of sources) {
    for (const id of (JSON.stringify(s) ?? '').match(ENTITY_ID) ?? []) ids.add(id);
  }
  return [...ids];
}

/**
 * Retient les derniers états vus. HA remplace l'objet d'un état quand il
 * change : comparer les références suffit.
 */
export class StateWatch {
  private seen = new Map<string, unknown>();

  /** Un de ces états a-t-il changé depuis le dernier appel ? */
  changed(states: Record<string, unknown>, ids: Iterable<string>): boolean {
    let changed = false;
    for (const id of ids) {
      if (this.seen.has(id) && this.seen.get(id) === states[id]) continue;
      this.seen.set(id, states[id]);
      changed = true;
    }
    return changed;
  }
}
