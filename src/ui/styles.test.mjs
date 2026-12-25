import test from 'node:test';
import assert from 'node:assert/strict';
import { STYLES } from './theme.mjs';
import { EDITOR_STYLES } from './editor-styles.mjs';

/** Les classes qu'une feuille habille pour elles-mêmes : « .ow-x { … } », seule ou dans une liste. */
function dressed(css) {
  const out = new Set();
  for (const rule of css.matchAll(/([^{}]+)\{[^{}]*\}/g)) {
    for (const selector of rule[1].split(',')) {
      const own = selector.trim().match(/^\.(ow-[a-z0-9-]+)$/);
      if (own) out.add(own[1]);
    }
  }
  return out;
}

test('un nom de style ne sert qu\'à une chose : la carte et l\'éditeur vivent dans la même page', () => {
  const card = dressed(STYLES), editor = dressed(EDITOR_STYLES);
  assert.ok(card.size > 80 && editor.size > 40, `${card.size} et ${editor.size}`);
  assert.deepEqual([...card].filter((name) => editor.has(name)), []);
});
