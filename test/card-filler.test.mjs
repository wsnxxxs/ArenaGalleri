import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const app = readFileSync(new URL('../site/app.js', import.meta.url), 'utf8');
const source = app.slice(app.indexOf('function cardFiller(draw) {'), app.indexOf('\n}\n', app.indexOf('function cardFiller(draw) {')) + 2);

function list(count) {
  const handlers = {}, idle = [], drawn = [];
  const cards = Array.from({ length: count }, (_, i) => ({
    id: i, firstChild: null, top: i * 300,
    getBoundingClientRect() { return { top: this.top, bottom: this.top + 300, height: 300 }; },
  }));
  const context = vm.createContext({
    AbortController, innerHeight: 900, performance: { now: () => idle.clock ?? 0 },
    nextIdle: (run) => idle.push(run),
    addEventListener: (type, run) => { handlers[type] = run; },
  });
  vm.runInContext(`${source}\nglobalThis.cardFiller = cardFiller;`, context);
  const filler = context.cardFiller((card) => { card.firstChild = {}; drawn.push(card.id); idle.clock = (idle.clock ?? 0) + 5; });
  return { cards, drawn, filler, handlers, idle };
}

test('cards near the screen are drawn at once and the rest follow in short idle turns', () => {
  const { cards, drawn, filler, idle } = list(12);
  filler.show(cards);
  assert.deepEqual(drawn, [0, 1, 2, 3, 4], 'the first screen and a margin below it');
  assert.equal(idle.length, 1);
  idle.shift()();
  assert.deepEqual(drawn.slice(5), [5, 6], 'a turn stops once its time is used');
  while (idle.length) idle.shift()();
  assert.equal(drawn.length, 12);
  assert.equal(new Set(drawn).size, 12, 'no card is drawn twice');
});

test('scrolling and printing draw what is needed, and frames that left the list are not drawn', () => {
  const { cards, drawn, filler, handlers, idle } = list(40);
  filler.show(cards);
  for (const card of cards) card.top -= 9000;
  handlers.scroll();
  assert.ok(drawn.includes(30) && !drawn.includes(20), 'a jump draws the cards it lands on');
  filler.show(cards.slice(0, 10));
  handlers.beforeprint();
  assert.ok(cards.slice(0, 10).every((card) => card.firstChild));
  assert.equal(cards[20].firstChild, null, 'a card behind a closed group stays an empty frame');
  while (idle.length) idle.shift()();
  assert.equal(cards[20].firstChild, null);
});
