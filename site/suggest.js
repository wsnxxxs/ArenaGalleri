// Suggestions for free-text inputs backed by a <datalist>: <input data-suggest="list-id">, a combobox
// with a listbox. The browser's own list only matches substrings; this one ranks with match.js. The
// datalist stays in the page as the record of registered entries.
import { rankSuggestions } from './match.js';

const LIMIT = 60;
let box = null, owner = null, shown = [], active = -1, quiet = false;

const listOf = (input) => document.getElementById(input.dataset.suggest);
export function optionItem(o) {
  const { aliases = [], legacyIds = [] } = o.dataset.modelNames ? JSON.parse(o.dataset.modelNames) : {};
  return {
    value: o.value, label: o.label === o.value ? '' : o.label, modelId: o.dataset.modelId, aliases, legacyIds,
    keys: [o.label, ...aliases].join(' '), count: Number(o.dataset.count) || 0, since: Number(o.dataset.since) || 0,
  };
}
const itemsOf = (input) => [...(listOf(input)?.options ?? [])].map(optionItem);

function close() {
  box?.remove();
  owner?.setAttribute('aria-expanded', 'false');
  owner?.removeAttribute('aria-activedescendant');
  owner?.removeAttribute('aria-controls');
  box = owner = null; shown = []; active = -1;
}

function mark(index) {
  active = index;
  box?.querySelectorAll('[role=option]').forEach((el, i) => el.setAttribute('aria-selected', String(i === index)));
  const el = box?.children[index];
  if (!el) return owner?.removeAttribute('aria-activedescendant');
  // Only the list scrolls to the option; the page stays where it is.
  if (el.offsetTop < box.scrollTop) box.scrollTop = el.offsetTop - 4;
  else if (el.offsetTop + el.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = el.offsetTop + el.offsetHeight - box.clientHeight + 4;
  owner.setAttribute('aria-activedescendant', el.id);
}

// The list hangs under its input and ends above the on-screen keyboard. With hardly any room left there,
// the page moves the input up instead of cutting the list to a line or two.
const ROOM = 220;
function place() {
  if (!box) return;
  const view = globalThis.visualViewport;
  const below = () => (view ? view.offsetTop + view.height : innerHeight) - owner.getBoundingClientRect().bottom - 12;
  if (below() < ROOM && matchMedia('(pointer: coarse)').matches) {
    scrollBy({ top: Math.min(ROOM - below(), Math.max(0, owner.getBoundingClientRect().top - 90)) });
  }
  box.style.top = `${owner.offsetTop + owner.offsetHeight + 4}px`;
  box.style.maxHeight = `${Math.max(150, Math.min(320, below()))}px`;
}

function open(input) {
  const value = input.value.trim();
  const items = itemsOf(input);
  // A finished choice shows the whole list again so another one is a click away.
  const exact = items.some((i) => i.value === value);
  const found = rankSuggestions(exact ? '' : value, items).slice(0, LIMIT);
  if (!found.length) return close();
  if (owner !== input) { close(); owner = input; }
  if (!box) {
    box = document.createElement('ul');
    box.className = 'suggest';
    box.id = `${input.dataset.suggest}-box`;
    box.setAttribute('role', 'listbox');
    box.tabIndex = -1; // a scrolling list would otherwise take the Tab that leaves the field
    const label = input.closest('.field')?.querySelector('.field-label')?.firstChild?.textContent;
    if (label) box.setAttribute('aria-label', label);
    box.addEventListener('mousedown', (e) => e.preventDefault());
    box.addEventListener('click', (e) => {
      // The list sits inside the field's label: without this the click would also focus the input again.
      e.preventDefault();
      const li = e.target.closest('[data-index]');
      if (li) choose(Number(li.dataset.index));
    });
    input.closest('.field')?.append(box) ?? input.after(box);
    input.setAttribute('aria-controls', box.id);
  }
  shown = found;
  box.replaceChildren(...found.map((item, i) => {
    const li = document.createElement('li');
    li.id = `${box.id}-${i}`;
    li.dataset.index = i;
    li.setAttribute('role', 'option');
    li.setAttribute('data-i18n-ignore', '');
    li.append(Object.assign(document.createElement('b'), { textContent: item.value }));
    if (item.label) li.append(Object.assign(document.createElement('small'), { textContent: item.label }));
    return li;
  }));
  input.setAttribute('aria-expanded', 'true');
  place();
  mark(exact ? found.findIndex((i) => i.value === value) : value ? 0 : -1);
}

function choose(index) {
  const input = owner, item = shown[index];
  if (!input || !item) return;
  close();
  input.value = item.value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

// Moves to a field without opening its list, so that the message beside it is read first.
export function focusQuietly(el) {
  quiet = true;
  el?.focus({ preventScroll: true });
  quiet = false;
}

if (typeof document !== 'undefined') {
  const target = (e) => (e.target instanceof HTMLInputElement && e.target.dataset.suggest ? e.target : null);
  document.addEventListener('focusin', (e) => { if (target(e) && !quiet) open(e.target); });
  document.addEventListener('focusout', (e) => { if (target(e) === owner) close(); });
  // A click on the focused input opens a closed list again, after a choice or Esc.
  document.addEventListener('click', (e) => { if (target(e) && owner !== e.target && e.target === document.activeElement) open(e.target); });
  document.addEventListener('input', (e) => { if (target(e) && e.isTrusted) open(e.target); });
  globalThis.visualViewport?.addEventListener('resize', place);
  document.addEventListener('keydown', (e) => {
    const input = target(e);
    if (!input || e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (owner !== input) return open(input);
      const step = e.key === 'ArrowDown' ? 1 : -1;
      mark(active < 0 && step < 0 ? shown.length - 1 : (active + step + shown.length) % shown.length);
    } else if (e.key === 'Enter' && owner === input && active >= 0) {
      e.preventDefault();
      choose(active);
    } else if (e.key === 'Escape' && owner === input) {
      // Close only the list, not a dialog around the form.
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  }, true);
}
