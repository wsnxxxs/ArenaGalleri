import assert from 'node:assert/strict';
import test from 'node:test';
import { LARGE_SCENE_BYTES, isLargeScene, shouldWarnLargePreview } from '../site/scene-size.js';

test('the large-scene threshold is 8 MiB', () => {
  assert.equal(LARGE_SCENE_BYTES, 8 * 1024 * 1024);
  assert.equal(isLargeScene(8 * 1024 * 1024 - 1), false);
  assert.equal(isLargeScene(8 * 1024 * 1024), true);
  assert.equal(isLargeScene(null), false);
  assert.equal(isLargeScene(Number.NaN), false);
});

test('only the public large flag asks for a warning before mounting the preview', () => {
  assert.equal(shouldWarnLargePreview({ large: true }), true);
  assert.equal(shouldWarnLargePreview({ large: false }), false);
  assert.equal(shouldWarnLargePreview({}), false);
  assert.equal(shouldWarnLargePreview({ large: 'true' }), false);
  assert.equal(shouldWarnLargePreview(null), false);
});
