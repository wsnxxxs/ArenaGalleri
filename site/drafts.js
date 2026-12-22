// What an author has typed but not submitted, kept in this tab (sessionStorage) so that signing in, an
// expired session, a link or a reload does not lose it. Everything is stored under the account that wrote
// it. Text written signed out goes along to whoever signs in next in this tab; no account is ever shown
// another's.
import { $$, icon } from './ui.js';
import { openAuth, platform } from './platform.js';

const account = () => platform.user?.id ?? null;
const slot = (owner, name) => `gallery-draft:${owner ?? ''}:${name}`;
function get(key) {
  try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; }
}
// False when the browser refused to keep it (storage off or full).
function put(key, value) {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch { return value === null; }
}

// Small values the signed-in author may want again in this tab, such as the last model uploaded.
export const recallInTab = (name) => get(slot(account(), name));
export const keepInTab = (name, value) => put(slot(account(), name), value);

// One form's draft. read() returns what to keep, or null when nothing worth keeping is typed; busy() says
// whether something runs that leaving the page would break; onState(kept) follows each write.
export function draftStore(name, { read, busy = () => false, onState = () => {} }) {
  let owner = account(), timer = 0, lost = false, away = false;
  function write() {
    clearTimeout(timer);
    timer = 0;
    const data = read();
    lost = !put(slot(owner, name), data);
    onState(data !== null && !lost);
  }
  const flush = () => { if (timer) write(); };
  // The browser asks before leaving only when leaving would lose something.
  const onLeave = (event) => { flush(); if (busy() || lost) event.preventDefault(); };
  addEventListener('beforeunload', onLeave);
  addEventListener('pagehide', flush);
  return {
    load: () => get(slot(owner, name)),
    save() { timer ||= setTimeout(write, 400); },
    flush,
    clear() {
      clearTimeout(timer);
      timer = 0;
      lost = false;
      put(slot(owner, name), null);
      onState(false);
    },
    // Called on every account event; says what it means for the text on screen.
    //   same     nothing changed for its author
    //   adopted  written signed out, now the new account's
    //   expired  the session just ended on its own: the text stays while its author signs in again
    //   changed  another account, or signed out on purpose: nothing on screen may stay
    follow() {
      const next = account();
      flush();
      if (next === owner) { away = false; return 'same'; }
      // Signing out clears sessionReady until the next read (platform.js api); an expired session does not.
      if (next === null && (away || platform.sessionReady)) {
        const first = !away;
        away = true;
        return first ? 'expired' : 'same';
      }
      away = false;
      const adopted = owner === null;
      if (adopted) {
        const data = get(slot(null, name));
        if (data) { put(slot(next, name), data); put(slot(null, name), null); }
      }
      owner = next;
      return adopted ? 'adopted' : 'changed';
    },
    destroy() {
      flush();
      removeEventListener('beforeunload', onLeave);
      removeEventListener('pagehide', flush);
    },
  };
}

// The quiet line that says so: in the page's sidebar and, on phones, by the submit button.
export const DRAFT_NOTE = `<p class="draft-note" data-draft-note hidden>${icon('check')}<span>草稿已保存在这个标签页</span></p>`;
export const showDraftNote = (root, kept) => $$('[data-draft-note]', root).forEach((note) => { note.hidden = !kept; });

let asking = false;
export async function signInAgain() {
  if (asking) return;
  asking = true;
  try { await openAuth({ reason: '登录已过期，重新登录后继续，内容已保留。' }); } finally { asking = false; }
}
