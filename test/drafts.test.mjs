import assert from 'node:assert/strict';
import test from 'node:test';

const stored = new Map();
globalThis.sessionStorage = { getItem: (key) => stored.get(key) ?? null, setItem(key, value) { if (full) throw new Error('QuotaExceededError'); stored.set(key, value); }, removeItem: (key) => stored.delete(key) };
let full = false;
const listeners = new Map();
globalThis.addEventListener = (type, listener) => listeners.set(type, listener);
globalThis.removeEventListener = (type) => listeners.delete(type);
globalThis.document = { addEventListener() {}, removeEventListener() {} };
globalThis.window = { addEventListener() {} };
globalThis.SAME_PROMPT_CONFIG = { apiBaseUrl: 'https://backend.test/api/' };
const { platform } = await import('../site/platform.js');
const { draftStore, keepInTab, recallInTab } = await import('../site/drafts.js');

// One open form: what it shows is what the store reads.
function form(name = 'question', busy = () => false) {
  const page = { text: null, kept: [] };
  page.store = draftStore(name, { read: () => page.text, busy, onState: (kept) => page.kept.push(kept) });
  page.type = (text) => { page.text = text; page.store.save(); page.store.flush(); };
  return page;
}
const as = (id, sessionReady = true) => { platform.user = id === null ? null : { id }; platform.sessionReady = sessionReady; };
test.beforeEach(() => { stored.clear(); listeners.clear(); full = false; as(null); });

test('text written signed out goes to whoever signs in, and to no one after them', () => {
  const page = form();
  page.type({ title: 'Lamp' });
  as('one');
  assert.equal(page.store.follow(), 'adopted');
  assert.deepEqual(page.store.load(), { title: 'Lamp' });
  page.store.destroy();
  as(null, false);
  assert.equal(form().store.load(), null);
  as('two');
  assert.equal(form().store.load(), null, 'another account never sees it');
  as('one');
  assert.deepEqual(form().store.load(), { title: 'Lamp' }, 'its author finds it again');
});

test('an expired session keeps the form for its author; signing out or another account does not', () => {
  as('one');
  const page = form();
  page.type('text');
  as(null);
  assert.equal(page.store.follow(), 'expired');
  assert.equal(page.store.follow(), 'same', 'said once');
  page.type('more text');
  as('one');
  assert.equal(page.store.follow(), 'same');
  assert.equal(page.store.load(), 'more text', 'typing went on under the same account');
  as(null);
  assert.equal(page.store.follow(), 'expired');
  as('two');
  assert.equal(page.store.follow(), 'changed');
  assert.equal(page.store.load(), null);
  as(null, false);
  assert.equal(page.store.follow(), 'changed', 'signing out clears the page');
});

test('an emptied or submitted form leaves nothing behind', () => {
  as('one');
  const page = form();
  page.type('text');
  page.type(null);
  assert.equal(stored.size, 0);
  page.type('text');
  page.store.clear();
  assert.equal(stored.size, 0);
  assert.deepEqual(page.kept, [true, false, true, false]);
});

test('the browser asks before leaving only while something would be lost', () => {
  as('one');
  let busy = false;
  const page = form('upload:lamp', () => busy);
  const leave = () => { let asked = false; listeners.get('beforeunload')({ preventDefault: () => { asked = true; } }); return asked; };
  page.type('text');
  assert.equal(leave(), false, 'the text comes back');
  busy = true;
  assert.equal(leave(), true, 'an upload would stop');
  busy = false;
  full = true;
  page.type('longer text');
  assert.equal(leave(), true, 'the browser could not keep the text');
  assert.equal(page.kept.at(-1), false);
  page.store.destroy();
  assert.equal(listeners.size, 0);
});

test('the last model is remembered per account', () => {
  as('one');
  keepInTab('last-work', { modelName: 'GPT-5.6' });
  as('two');
  assert.equal(recallInTab('last-work'), null);
  as('one');
  assert.deepEqual(recallInTab('last-work'), { modelName: 'GPT-5.6' });
});
