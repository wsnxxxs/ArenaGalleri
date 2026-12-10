import assert from 'node:assert/strict';
import test from 'node:test';
import { authChallenge } from '../site/auth-challenge.js';

function fixture(t) {
  const el = new EventTarget();
  el.isConnected = true;
  const host = { hidden: true, clientWidth: 320 };
  const status = { textContent: '' };
  const button = new EventTarget();
  button.hidden = true;
  const fields = { '.auth-turnstile': host, '.auth-turnstile-status': status, '[data-turnstile-retry]': button };
  const form = { querySelector: (selector) => fields[selector] };
  const original = { turnstile: globalThis.turnstile, document: globalThis.document };
  const renders = [], removed = [], resets = [];
  const turnstile = {
    render(_host, options) { renders.push(options); return `widget-${renders.length}`; },
    remove(id) { removed.push(id); },
    reset(id) { resets.push(id); },
  };
  t.after(() => {
    el.isConnected = false;
    el.dispatchEvent(new Event('close'));
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
  return { el, form, host, status, button, turnstile, renders, removed, resets };
}

test('a blocked script offers retry without treating the challenge as disabled', async (t) => {
  const f = fixture(t);
  delete globalThis.turnstile;
  globalThis.document = {
    createElement: () => ({ remove() {} }),
    head: { append: (script) => queueMicrotask(() => script.onerror()) },
  };
  const widget = authChallenge({ el: f.el }, f.form, async () => ({ siteKey: 'fixture-key' }));
  assert.equal(await widget.getWidget(), undefined);
  assert.match(f.status.textContent, /加载失败/);
  assert.equal(f.button.hidden, false);
  globalThis.turnstile = f.turnstile;
  f.button.dispatchEvent(new Event('click'));
  const active = await widget.getWidget();
  assert.equal(active.token, '');
  assert.equal(f.host.hidden, false);
  assert.match(f.status.textContent, /正在进行/);
});

test('a long wait can be retried, dropping callbacks from the previous widget', async (t) => {
  const f = fixture(t);
  globalThis.turnstile = f.turnstile;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const challenge = authChallenge({ el: f.el }, f.form, async () => ({ siteKey: 'fixture-key' }));
  const first = await challenge.getWidget();
  assert.equal(first.token, '');
  t.mock.timers.tick(20000);
  assert.match(f.status.textContent, /等待时间较长/);
  assert.equal(f.button.hidden, false);
  f.button.dispatchEvent(new Event('click'));
  const second = await challenge.getWidget();
  assert.notEqual(first, second);
  assert.deepEqual(f.removed, ['widget-1']);
  f.renders[0].callback('stale-fixture-token');
  await Promise.resolve();
  assert.equal(second.token, '');
  assert.match(f.status.textContent, /正在进行/);
  f.renders[1]['error-callback']();
  await Promise.resolve();
  assert.match(f.status.textContent, /暂时失败/);
  assert.equal(f.button.hidden, false);
  f.renders[1].callback('current-fixture-token');
  await Promise.resolve();
  assert.equal(second.token, 'current-fixture-token');
  assert.equal(f.status.textContent, '');
  assert.equal(f.button.hidden, true);
  second.reset();
  assert.equal(second.token, '');
  assert.deepEqual(f.resets, ['widget-2']);
  assert.match(f.status.textContent, /正在进行/);
});

test('only a null site key disables verification', async (t) => {
  const f = fixture(t);
  let config = {};
  const challenge = authChallenge({ el: f.el }, f.form, async () => config);
  assert.equal(await challenge.getWidget(), undefined);
  assert.equal(f.button.hidden, false);
  config = { siteKey: null };
  f.button.dispatchEvent(new Event('click'));
  assert.equal(await challenge.getWidget(), null);
  assert.equal(f.button.hidden, true);
  assert.equal(f.status.textContent, '');
});
