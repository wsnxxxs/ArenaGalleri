// Malformed percent escapes can arrive in a pasted/shared URL; they are an invalid route,
// not a fatal application error. Decode once, after separating path segments, panels and the view state
// a page keeps behind "?".
export function routeParts(hash) {
  try { return hash.replace(/^#\/?/, '').split(/[#?]/)[0].split('/').filter(Boolean).map(decodeURIComponent); }
  catch { return null; }
}

// An address is #/path?state#panel: the search, filters and order of a view ride behind "?".
export function addressParts(hash) {
  const [, path, query = '', panel = ''] = hash.match(/^(#?[^?#]*)(?:\?([^#]*))?(?:#(.*))?$/s);
  return { path, state: Object.fromEntries(new URLSearchParams(query)), panel };
}
// Empty values are left out, so a view nobody narrowed keeps its short address.
export function addressOf({ path, state = {}, panel = '' }) {
  const query = String(new URLSearchParams(Object.entries(state).filter(([, value]) => value)));
  return `${path}${query && `?${query}`}${panel && `#${panel}`}`;
}
// Reads and replaces the state of the page on screen. It is written a moment later, because browsers
// limit how often an address may change while someone types, and never on an address the reader moved to.
export function addressState() {
  let pending = null, timer;
  const flush = () => {
    clearTimeout(timer);
    const next = pending, here = addressParts(location.hash);
    pending = null;
    if (next?.path !== here.path) return;
    const hash = addressOf({ ...here, state: next.state });
    if (hash !== location.hash) history.replaceState(history.state, '', hash);
  };
  return {
    read: () => addressParts(location.hash).state,
    write(state) {
      pending = { path: addressParts(location.hash).path, state };
      clearTimeout(timer);
      timer = setTimeout(flush, 300);
    },
    flush,
  };
}
