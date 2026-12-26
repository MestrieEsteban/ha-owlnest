/**
 * undo-key.ts — annuler ou rétablir, d'après une touche.
 *
 * Avec Maj, le navigateur envoie « Z » sous Windows et « z » sur Mac ; avec le
 * verrouillage des majuscules, c'est l'inverse. On ne compare donc jamais la
 * casse : c'est `shiftKey` qui dit si l'on rétablit.
 */
export type KeyLike = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey'>;

export function undoKey(e: KeyLike): 'undo' | 'redo' | null {
  if (!e.ctrlKey && !e.metaKey) return null;
  const k = e.key.toLowerCase();
  if (k === 'z') return e.shiftKey ? 'redo' : 'undo';
  return k === 'y' ? 'redo' : null;
}
