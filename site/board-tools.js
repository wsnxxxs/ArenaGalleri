// Shared by the ranked tables (leaderboard.js, backend-board.js, dimensions.js): redraws that keep the
// reader's place, sortable headings, links to a model's page and the age of a calculation.
import { esc, icon } from './ui.js';

// Replaces a board's markup in place. The control in use is found again by its data attributes or
// address and keeps the focus, a text field keeps its caret, and unfolded details stay unfolded.
const keyOf = (el) => el.localName + [...el.attributes].filter(({ name }) => name === 'href' || (name.startsWith('data-') && !name.startsWith('data-i18n')))
  .map(({ name, value }) => `[${name}="${CSS.escape(value)}"]`).join('');
export function redraw(container, html) {
  const active = container.contains?.(document.activeElement) ? document.activeElement : null;
  const key = active && keyOf(active), caret = active?.type === 'search' ? [active.selectionStart, active.selectionEnd] : null;
  const unfolded = [...container.querySelectorAll('details')].map((item) => item.open);
  container.innerHTML = html;
  if (unfolded.includes(true)) container.querySelectorAll('details').forEach((item, i) => { item.open = Boolean(unfolded[i]); });
  const next = key && container.querySelector(key);
  if (!next) return;
  next.focus({ preventScroll: true });
  if (caret) next.setSelectionRange(...caret);
}

// A board's order is one string: a column's key for largest first, "-key" for smallest first. "score" is
// the board's own order, so ties and places stay as the server gave them.
export const sortHead = (cls, key, label, sort) => {
  const by = sort.replace(/^-/, '') === key ? ` aria-sort="${sort.startsWith('-') ? 'ascending' : 'descending'}"` : '';
  return `<th class="${cls}" scope="col"${by}><button type="button" class="board-sort" data-board-sort="${esc(key)}"><span>${label}</span>${icon('next')}</button></th>`;
};
// A press sorts by the column, a second turns it round, a third returns to the board's own order.
// `low` columns (cost, tokens) start with the smallest.
export function nextSort(sort, key, low = false) {
  const [first, second] = low ? [`-${key}`, key] : [key, `-${key}`];
  return sort === first ? second : sort === second ? 'score' : first;
}
export function ordered(rows, sort, values) {
  if (sort === 'score') return rows;
  if (sort === '-score') return [...rows].reverse();
  const up = sort.startsWith('-'), value = values[up ? sort.slice(1) : sort];
  if (!value) return rows;
  const known = rows.filter((row) => value(row) != null), rest = rows.filter((row) => value(row) == null);
  return [...known.sort((a, b) => (up ? value(a) - value(b) : value(b) - value(a))), ...rest];
}

// A registered model's name opens the page of all its works; `key` tells rows of one model apart.
export const modelName = (m, key, name) => (m.id
  ? `<a class="board-link" href="#/questions/models/${encodeURIComponent(m.id)}" data-board-link="${esc(key)}"><b data-i18n-ignore>${esc(name)}</b></a>`
  : `<b data-i18n-ignore>${esc(name)}</b>`);

export function ago(value) {
  const minutes = Math.floor((Date.now() - new Date(value)) / 60_000);
  return minutes < 1 ? '刚刚更新' : minutes < 60 ? `${minutes} 分钟前更新` : minutes < 1440 ? `${Math.floor(minutes / 60)} 小时前更新` : `${Math.floor(minutes / 1440)} 天前更新`;
}

// Rows in outline while a board loads, tall enough that nothing below it moves when the board lands.
export const boardSkeleton = (text) => `<div class="board-skeleton"><p class="muted" role="status">${text}</p>${'<i aria-hidden="true"></i>'.repeat(9)}</div>`;
