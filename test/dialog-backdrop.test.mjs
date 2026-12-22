import test from 'node:test';
import assert from 'node:assert/strict';

test('a dialog backdrop closes on a click that starts there, not on a drag that ends there', async () => {
  globalThis.document = { documentElement: { dataset: {} }, addEventListener() {} };
  const { backdropClick } = await import('../site/ui.js');
  const backdrop = new EventTarget();
  const field = {};
  const fromBackdrop = backdropClick(backdrop);
  const press = (target) => {
    const event = new Event('pointerdown');
    Object.defineProperty(event, 'target', { value: target });
    backdrop.dispatchEvent(event);
  };
  press(field);
  assert.equal(fromBackdrop({ target: backdrop }), false, 'selecting text in a field and letting go on the backdrop keeps the dialog');
  press(backdrop);
  assert.equal(fromBackdrop({ target: backdrop }), true, 'a plain backdrop click still closes');
  assert.equal(fromBackdrop({ target: backdrop }), false, 'a click without its own press does not reuse the last one');
  press(backdrop);
  assert.equal(fromBackdrop({ target: field }), false, 'a click inside the panel never counts as the backdrop');
});
