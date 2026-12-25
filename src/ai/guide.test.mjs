import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanToken, command } from './guide.mjs';
import { shot } from './shots.mjs';

const URL = 'http://192.168.1.10:8123/api/mcp';

test('la ligne à coller dans un terminal', () => {
  assert.equal(command('codex', URL), `codex mcp add homeassistant --url ${URL}`);
  assert.equal(command('claude', URL, 'abc.def-1_2'), `claude mcp add --transport http homeassistant ${URL} --header "Authorization: Bearer abc.def-1_2"`);
  assert.match(command('claude', URL), /Bearer [A-Z_]+"$/, 'sans jeton, la place se voit');
});

test('rien d\'autre que le jeton ne passe dans la commande', () => {
  assert.equal(cleanToken('  "abc.def-1_2"\n'), 'abc.def-1_2');
  assert.equal(cleanToken('abc"; rm -rf $HOME `x`'), 'abcrm-rfHOMEx');
});

test('chaque image du guide est un dessin complet', () => {
  for (const name of ['photo', 'send', 'paste', 'reach', 'door', 'join', 'talk', 'token', 'term', 'key', 'add', 'done']) {
    const svg = shot(name);
    assert.doesNotMatch(svg, /undefined|NaN/, name);
    assert.equal((svg.match(/<g[ >]/g) ?? []).length, (svg.match(/<\/g>/g) ?? []).length, name);
  }
});
