// Large single-file scenes can stall the viewer while the browser parses them.
// The backend publishes a boolean `large` flag for entry HTML at or above 8 MiB.
export const LARGE_SCENE_BYTES = 8 * 1024 * 1024;

export function isLargeScene(bytes) {
  return Number.isFinite(bytes) && bytes >= LARGE_SCENE_BYTES;
}

// Public catalog entries only expose the boolean flag; visitors do not receive byte counts.
export function shouldWarnLargePreview(work) {
  return work?.large === true;
}
