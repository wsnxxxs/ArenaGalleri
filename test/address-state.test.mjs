import assert from 'node:assert/strict';
import test from 'node:test';
import { addressOf, addressParts, addressState } from '../site/route-path.js';

test('an address splits into its path, state and panel and is put together again', () => {
  const hash = addressOf({ path: '#/town', state: { q: 'a&b #1?', vendor: '月之暗面', sort: '' }, panel: 'shots' });
  assert.deepEqual(addressParts(hash), { path: '#/town', state: { q: 'a&b #1?', vendor: '月之暗面' }, panel: 'shots' });
  assert.deepEqual(addressParts('#/town#shots'), { path: '#/town', state: {}, panel: 'shots' });
  assert.deepEqual(addressParts('#/town/usage?q=%'), { path: '#/town/usage', state: { q: '%' }, panel: '' }, 'a broken escape is plain text');
  assert.deepEqual(addressParts(''), { path: '', state: {}, panel: '' });
  assert.equal(addressOf({ path: '#/questions', state: { q: '', model: undefined } }), '#/questions');
});

test('typing is written once, keeps the panel and the history state, and never lands on another page', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const written = [];
  globalThis.location = { hash: '#/town#shots' };
  globalThis.history = { state: { visit: 7 }, replaceState(state, _, hash) { written.push([state.visit, hash]); location.hash = hash; } };
  t.after(() => { delete globalThis.location; delete globalThis.history; });
  const address = addressState();
  for (const q of ['g', 'gp', 'gpt']) { address.write({ q }); t.mock.timers.tick(100); }
  assert.deepEqual(written, []);
  t.mock.timers.tick(300);
  assert.deepEqual(written, [[7, '#/town?q=gpt#shots']]);
  assert.deepEqual(address.read(), { q: 'gpt' });
  address.write({ q: 'gpt' });
  address.flush();
  assert.equal(written.length, 1, 'an unchanged address is left alone');
  address.write({ q: '' });
  location.hash = '#/town/work';
  t.mock.timers.tick(300);
  assert.equal(written.length, 1, 'the reader has moved on');
});
