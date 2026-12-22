import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createHold, writeWithDeadline } from '../site/arena-loading.js';

const source = readFileSync(new URL('../site/arena.js', import.meta.url), 'utf8');
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const chunk = (first, last) => source.slice(source.indexOf(first), source.indexOf(last, source.indexOf(first)));

function environment(timeout) {
  let version = 1;
  const reads = [], notices = [], deadlines = [];
  const e = { alive: true, DOMException, AbortController, voteController: null, readyRequest: null, state: { match: { id: 'current' }, busy: false, tally: {} },
    accountVersion: () => version, platform: { user: { id: 'one' }, me: { votes: 10 }, totals: { votes: 20 } },
    task: { id: 'task' }, stopGate() {}, levelOf: () => 1, curatedKnown: () => null,
    rounds: () => [], canVote: () => true, canSkip: () => true, update() {}, drawBar() {}, syncGate() {}, live() {}, status() {}, prefetch() { e.prefetches++; }, prefetches: 0,
    next() { e.nexts++; }, nexts: 0, writeWithDeadline: (write, options) => writeWithDeadline(write, { ...options, timeout }),
    toast: message => notices.push(message), performance: { now: () => 0 }, document: { hidden: false },
    hold: { mark: (...value) => deadlines.push(value), resume() {} }, later() { assert.fail('a rejected write must wait for another user action'); },
    api(path, options) { const request = { path, ...options, ...deferred() }; reads.push(request); return request.promise; },
    askHuman: options => { e.challenge = options; e.answer = deferred(); return e.answer.promise; },
  };
  vm.runInNewContext(chunk('  const owns =', '\n  const later') + chunk('  function accept(', '\n  function togglePrompt') + '\nglobalThis.voteForTest = vote; globalThis.verifyForTest = verifyVote;', e);
  return { e, reads, notices, deadlines, identity() { version++; e.platform.user = { id: 'two' }; e.platform.me = { votes: 50 }; } };
}

test('a late successful vote after departure or an account epoch change cannot update counters or prefetch', async () => {
  for (const change of ['departure', 'identity', 'match']) {
    const { e, reads, identity } = environment();
    const sending = e.voteForTest('a');
    await Promise.resolve();
    if (change === 'departure') e.alive = false;
    else if (change === 'identity') identity();
    else e.state.match = { id: 'next' };
    reads[0].resolve({ counted: true }); await sending;
    assert.equal(e.platform.me.votes, change === 'identity' ? 50 : 10);
    assert.equal(e.platform.totals.votes, 20);
    assert.equal(e.prefetches, 0);
  }
});

test('a rejected early vote restores the same pair and waits for an explicit second vote', async () => {
  const { e, reads, deadlines, notices } = environment(), current = e.state.match;
  const first = e.voteForTest('a');
  await Promise.resolve();
  reads[0].reject(Object.assign(new Error('early'), { code: 'vote_too_early', retryAfter: 2 })); await first;
  assert.equal(reads.length, 1); assert.equal(e.state.busy, false); assert.equal(e.state.match, current);
  assert.equal(deadlines.length, 2); assert.deepEqual(notices, ['请再多看一会儿再投票']);
  const second = e.voteForTest('a'); await Promise.resolve(); reads[1].resolve({ counted: true }); await second;
  assert.equal(e.platform.me.votes, 11); assert.equal(e.platform.totals.votes, 21); assert.equal(e.prefetches, 1);
});

test('a challenge cannot submit or accept a vote belonging to an old account epoch', async () => {
  const { e, reads, identity } = environment();
  const verifying = e.verifyForTest('a', { siteKey: 'fixture' });
  assert.equal(e.challenge.confirmationDelay, 0);
  const pending = e.challenge.submit('token'); await Promise.resolve(); assert.equal(reads.length, 1);
  identity();
  assert.throws(() => e.challenge.submit('late-token'), { name: 'AbortError' });
  reads[0].resolve({ counted: true });
  e.answer.resolve({ value: await pending }); await verifying;
  assert.equal(e.platform.me.votes, 50); assert.equal(e.prefetches, 0);
});

test('a vote deadline restores the same pair and ignores a late counted response', async () => {
  const { e, reads, notices } = environment(0), current = e.state.match;
  await e.voteForTest('a');
  assert.equal(reads.length, 1, 'there is no automatic resubmission');
  assert.equal(reads[0].signal.aborted, true);
  assert.equal(e.state.match, current);
  assert.equal(e.state.busy, false);
  assert.equal(e.state.pendingPick, null);
  assert.match(notices[0], /提交结果未确认/);
  reads[0].resolve({ counted: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(e.state.result, undefined);
  assert.equal(e.platform.me.votes, 10);
  assert.equal(e.platform.totals.votes, 20);
  assert.equal(e.prefetches, 0);
  assert.equal(e.nexts, 0);

  const retrying = e.voteForTest('a');
  await Promise.resolve();
  reads[1].reject(Object.assign(new Error('already decided'), { status: 409, code: 'match_decided' }));
  await retrying;
  assert.match(notices[1], /这一组已提交/);
  assert.equal(e.nexts, 1);
  assert.equal(e.platform.me.votes, 10, 'an unknown receipt cannot update counters');
  assert.equal(e.prefetches, 0);
});

test('zero hold still requires both works to be ready and visited on mobile', () => {
  const e = { state: { match: { minViewSeconds: 0, minSkipSeconds: 0 }, ready: { a: true }, seen: { a: true } },
    hold: createHold(), mobile: () => true };
  vm.runInNewContext(chunk('  const bothReady =', '\n  const live =') + '\nglobalThis.gate = { canVote, voteWait, skipWait };', e);
  assert.equal(e.gate.canVote(), false);
  e.state.ready.b = true;
  assert.equal(e.gate.canVote(), false);
  e.state.seen.b = true;
  assert.equal(e.gate.canVote(), true);
  assert.equal(e.gate.voteWait(), 0);
  assert.equal(e.gate.skipWait(), 0);
});

test('a vote waits for the in-flight readiness write even when the local countdown has expired', async () => {
  for (const [minViewSeconds, timedOut] of [[0, false], [5, false], [0, true]]) {
    const { e, reads } = environment(timedOut ? 0 : undefined);
    const ready = deferred();
    e.state.match.minViewSeconds = minViewSeconds;
    e.readyRequest = ready.promise;
    const sending = e.voteForTest('a');
    await Promise.resolve();
    assert.equal(e.state.busy, true, 'the click is accepted immediately');
    assert.equal(e.state.pendingPick, 'a', 'the choice is visible while readiness is pending');
    await e.voteForTest('b');
    assert.equal(reads.length, 0, 'the vote cannot overtake readiness');
    assert.equal(e.state.pendingPick, 'a', 'a second click cannot replace the pending choice');
    if (timedOut) await sending;
    ready.resolve();
    await new Promise(resolve => setImmediate(resolve));
    if (timedOut) {
      assert.equal(e.state.busy, false);
      assert.equal(reads.length, 0, 'late readiness cannot dispatch a timed-out vote');
    } else {
      assert.equal(reads.length, 1);
      assert.equal(reads[0].path, 'arena/matches/current/vote');
      reads[0].resolve({ counted: true });
      await sending;
      assert.equal(e.prefetches, 1);
    }
  }
});

test('only current ready acknowledgements set deadlines and zero stays zero', async () => {
  for (const change of ['departure', 'identity', 'reload', 'current']) {
    let version = 1, finish;
    const marked = [];
    const e = { alive: true, state: { match: { id: 'one' }, result: null }, accountVersion: () => version, AbortController, writeWithDeadline,
      hold: { begin() {}, mark(...deadline) { marked.push(deadline); }, resume() {} }, resetGate() {}, live() {}, seconds: () => 5, viewMs: () => 5000, skipMs: () => 3000,
      api: () => new Promise(resolve => { finish = resolve; }), performance: { now: () => 0.1 }, document: { hidden: false }, drawBar() {}, syncGate() {}, voteWait: () => 1, skipWait: () => 1 };
    vm.runInNewContext(chunk('  const owns =', '\n  const later') + chunk('  function startGate(', '\n  function tickGate') + '\nglobalThis.start = startGate;', e);
    e.start();
    await Promise.resolve();
    if (change === 'departure') e.alive = false;
    else if (change === 'identity') version++;
    else if (change === 'reload') e.readyController.abort();
    finish({ serverNow: '2026-01-01T00:00:00.000Z', voteAllowedAt: '2026-01-01T00:00:00.000Z', skipAllowedAt: '2026-01-01T00:00:03.000Z' });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(marked, change === 'current' ? [['vote', 0], ['skip', 3000.1]] : []);
  }
});

test('usage read late redraws only the reveal still on screen, with one read for the page', async () => {
  for (const leave of [false, true]) {
    const metrics = deferred(), drawn = [];
    let reads = 0, laid = false;
    const works = { x: { id: 'x' }, y: { id: 'y' }, p: { id: 'p' }, q: { id: 'q' } };
    const e = { alive: true, state: { match: null, result: null }, document: {}, $: () => null, el: {},
      ctx: { loadMetrics() { reads++; return metrics.promise; } },
      revealed: () => Boolean(e.state.result) && e.state.result.choice !== 'skip',
      revealedWork: (side) => (laid ? { ...works[e.state.result[side].id], usage: { input: 1 } } : works[e.state.result[side].id]),
      drawHeads() { drawn.push(['heads', e.state.match.id]); }, drawBar() { drawn.push(['bar', e.state.match.id]); } };
    vm.runInNewContext(chunk('  let metricsRead', '\n  function drawHeads') + '\nglobalThis.askMetrics = askMetrics;', e);
    assert.match(source, /if \(revealed\(\)\) \{ state\.unsealed = true; askMetrics\(\); \}/, 'nothing is asked before a reveal');
    // The first pair is revealed and drawn more than once; then, before the read lands, the next pair is.
    Object.assign(e.state, { match: { id: 'one' }, result: { a: { id: 'x' }, b: { id: 'y' }, choice: 'a' } });
    e.askMetrics(); e.askMetrics();
    Object.assign(e.state, { match: { id: 'two' }, result: null });
    Object.assign(e.state, { result: { a: { id: 'p' }, b: { id: 'q' }, choice: 'b' } });
    e.askMetrics();
    assert.equal(reads, 1);
    if (leave) e.alive = false;
    laid = true;
    metrics.resolve();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(drawn, leave ? [] : [['heads', 'two'], ['bar', 'two']], 'the second reveal gets its usage; the first is not drawn over it');
    // Later reveals find the usage laid and draw it themselves.
    Object.assign(e.state, { match: { id: 'three' }, result: { a: { id: 'x' }, b: { id: 'p' }, choice: 'a' } });
    e.askMetrics();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(reads, 1);
    assert.equal(drawn.length, leave ? 0 : 2);
  }
});

test('holding an answer key acts once until a new keypress', () => {
  const picks = [];
  const e = { guided: true, state: { match: {} }, $: (selector) => selector === '#lightbox' ? { hidden: true } : null,
    bothReady: () => true, voteWait: () => 0, canVote: () => true, answer: (pick) => picks.push(pick) };
  vm.runInNewContext(chunk('  const onKey =', '\n  document.addEventListener') + '\nglobalThis.press = onKey;', e);
  const event = { key: 'a', target: { matches: () => false }, preventDefault() {} };
  e.press(event);
  e.press({ ...event, repeat: true });
  assert.deepEqual(picks, ['a']);
  e.press({ ...event, key: 'd' });
  assert.deepEqual(picks, ['a', 'b']);
});

test('signing in keeps a reveal on screen, and otherwise draws again once the sheet has closed', async () => {
  const calls = [], none = () => {};
  const sheet = new EventTarget();
  const e = { alive: true, starting: false, frameLoads: new Map(), state: {}, platform: { user: null }, el: {}, Error, Object,
    accountVersion: () => 2, pinned: none, resetGate: none, dropPrefetch: none, dropSkipReason: none, drawMode: none, drawHeads: none, drawBar: none,
    drawMobileControls: none, loader: none, activeDraw: null, drawGeneration: 0, policyController: null, placeController: null, voteController: null,
    humanSheet: null, notice: null, entryToken: '', $: () => null, $$: (selector) => (selector.startsWith('.auth-overlay') ? [sheet] : []),
    revealed: () => Boolean(e.state.result), update: () => calls.push('update'), prefetch: () => calls.push('prefetch'),
    showError: (error) => calls.push(error.code), note: (html) => calls.push(html), next: async () => { calls.push('next'); e.state.match = { id: 'fresh' }; } };
  vm.runInNewContext(`let owner = 1;${chunk('  let guest = !platform.user;', '\n  setTask(task);')}\nglobalThis.change = changeAccount;`, e);
  const pair = () => Object.assign(e.state, { match: { id: 'old' }, done: new Set() });
  pair(); e.state.result = { a: {}, b: {} }; e.platform.user = { id: 'one' }; e.change();
  assert.deepEqual(calls.splice(0), ['update', 'prefetch']); assert.equal(e.state.match.id, 'old');
  e.platform.user = null; e.change();
  assert.deepEqual(calls.splice(0), ['signed-out']); assert.equal(e.state.match, null);
  pair(); e.platform.user = { id: 'one' }; e.change();
  assert.deepEqual(calls, [], 'the sheet still covers the page'); assert.equal(e.state.match, null);
  sheet.dispatchEvent(new Event('close')); await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, ['next', '<span>已登录，重新抽了一组</span>']);
});
