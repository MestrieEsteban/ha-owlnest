import { test } from 'node:test';
import assert from 'node:assert/strict';
import { undoKey } from './undo-key.mjs';

const press = (key, more = {}) => undoKey({ key, ctrlKey: true, metaKey: false, shiftKey: false, ...more });

test('Ctrl+Z annule, même avec le verrouillage des majuscules', () => {
  assert.equal(press('z'), 'undo');
  assert.equal(press('Z'), 'undo');
});

test('Ctrl+Maj+Z rétablit, sous Windows comme sur Mac', () => {
  assert.equal(press('Z', { shiftKey: true }), 'redo');
  assert.equal(press('z', { shiftKey: true, ctrlKey: false, metaKey: true }), 'redo');
});

test('Ctrl+Y rétablit, une lettre seule ne fait rien', () => {
  assert.equal(press('y'), 'redo');
  assert.equal(press('z', { ctrlKey: false }), null);
  assert.equal(press('d'), null);
});
