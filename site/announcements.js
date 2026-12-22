import { locale } from './i18n.js';
import { accountVersion, api, confirmDialog, isSenior, onPlatformChange, toast } from './platform.js';
import { backdropClick, esc, icon, store } from './ui.js';
import { renderAnnouncementMarkdown } from './announcement-markdown.js';

const READ_KEY = 'gallery-announcement-read-through';
const tr = (zh, en) => locale() === 'en' ? en : zh;
const readThrough = () => Number(store.get(READ_KEY)) || 0;
const dateOf = entry => {
  const date = new Date(entry.publishedAt);
  return Number.isNaN(date.getTime()) ? '' : `${date.getMonth() + 1}`.padStart(2, '0') + '-' + `${date.getDate()}`.padStart(2, '0');
};
const fullDate = entry => new Date(entry.publishedAt).toLocaleDateString(locale() === 'en' ? 'en-US' : 'zh-CN',
  { year: 'numeric', month: 'long', day: 'numeric' });

let entries = [], started = false, pending = null, modal = null, timer = null, arrival = null;
let readController = null, readVersion = 0, readError = '', modalOwner = null;
const POLL_MS = 60000;
let selectedId = 0, editing = false, shownAdmin = false;
// A first visit that lands inside the site came for that page: the home entry shows the news instead.
let quiet = !store.get(READ_KEY) && !/^#?\/?$/.test(location.hash), passedOver = 0;
const latest = () => entries[0] ?? null;
export const latestAnnouncement = () => latest();
export const announcementShortDate = dateOf;

function notify() { window.dispatchEvent(new Event('announcementschange')); }

function render() {
  if (!modal) return;
  shownAdmin = isSenior();
  const current = entries.find(entry => entry.id === selectedId) ?? latest();
  const add = shownAdmin && !editing ? `<button class="announcement-icon" type="button" data-ann-add aria-label="${tr('发布公告', 'Publish an announcement')}" title="${tr('发布公告', 'Publish an announcement')}">${icon('plus')}</button>` : '';
  modal.innerHTML = `<div class="announcement-shell">
    <header class="announcement-head"><h2 id="announcement-dialog-title" tabindex="-1" autofocus>${editing ? tr('发布公告', 'Publish an announcement') : tr('公告', 'Announcements')}</h2>
      <div class="announcement-head-actions">${add}<button class="announcement-icon" type="button" data-ann-close aria-label="${tr('关闭', 'Close')}" title="${tr('关闭', 'Close')}">${icon('close')}</button></div></header>
    ${readError && !editing ? `<div class="announcement-error" role="status"><span>${tr('公告加载失败：', 'Could not load announcements: ')}${esc(readError)}</span> <button type="button" class="link" data-ann-retry>${tr('重试', 'Retry')}</button></div>` : ''}
    ${editing ? `<form class="announcement-compose" data-ann-form>
      <div class="announcement-compose-fields"><label>${tr('标题', 'Title')}<input name="title" maxlength="100" required autocomplete="off" placeholder="${tr('简短描述这则公告', 'A short title for this announcement')}"></label>
        <label>${tr('Markdown 正文', 'Markdown body')}<textarea name="body" maxlength="20000" required placeholder="# ${tr('公告标题', 'Announcement heading')}\n\n${tr('在这里编写公告…', 'Write the announcement here…')}"></textarea></label></div>
      <div class="announcement-compose-preview"><span>${tr('预览', 'Preview')}</span><div class="announcement-markdown" data-ann-preview data-i18n-ignore></div></div>
      <p class="announcement-error" role="alert" data-ann-error hidden></p>
      <div class="announcement-compose-actions"><button type="button" class="btn" data-ann-cancel>${tr('取消', 'Cancel')}</button><button type="submit" class="btn primary">${tr('发布公告', 'Publish announcement')}</button></div>
    </form>` : entries.length ? `<div class="announcement-layout">
      <nav class="announcement-history" aria-label="${tr('历史公告', 'Announcement history')}"><h3>${tr('历史公告', 'History')} <small>${entries.length}</small></h3>
        ${entries.map(entry => `<button type="button" data-ann-select="${esc(entry.id)}"${entry.id === current.id ? ' aria-current="true"' : ''}><time datetime="${esc(entry.publishedAt)}">${dateOf(entry)}</time><span data-i18n-ignore>${esc(entry.title)}</span></button>`).join('')}</nav>
      <article class="announcement-article" aria-labelledby="announcement-entry-title"><time datetime="${esc(current.publishedAt)}">${esc(fullDate(current))}</time><h3 id="announcement-entry-title" data-i18n-ignore>${esc(current.title)}</h3>
        <div class="announcement-markdown" data-i18n-ignore>${renderAnnouncementMarkdown(current.body)}</div></article></div>
      <footer class="announcement-footer"><button type="button" class="btn primary" data-ann-close>${tr('知道了', 'Got it')}</button></footer>`
      : `<div class="announcement-empty">${tr('目前还没有公告。', 'There are no announcements yet.')}</div>`}
  </div>`;
  if (editing) modal.querySelector('[name="title"]')?.focus();
}

// Leaving the editor asks first when something was typed.
async function leaveEditor() {
  const { title, body } = modal.querySelector('[data-ann-form]').elements;
  return !(title.value.trim() || body.value.trim())
    || confirmDialog({ title: '放弃未保存的修改？', message: tr('这则公告还没有发布。', 'This announcement has not been published.'), confirm: '放弃修改', danger: true });
}

export function openAnnouncements(id = latest()?.id) {
  if (modal) { if (!editing && id) { selectedId = id; render(); } modal.focus(); return; }
  selectedId = id ?? 0;
  editing = false;
  modal = document.createElement('dialog');
  modalOwner = accountVersion();
  const dialog = modal, opened = document.activeElement?.closest('[data-open-announcements]');
  modal.className = 'announcement-dialog';
  modal.setAttribute('aria-labelledby', 'announcement-dialog-title');
  document.body.append(modal);
  // However it is closed, everything listed counts as read.
  modal.addEventListener('close', () => {
    if (latest()) store.set(READ_KEY, String(Math.max(readThrough(), latest().id)));
    dialog.remove();
    // Publishing redraws the button this was opened from.
    if (opened && document.activeElement === document.body) document.querySelector('[data-open-announcements]')?.focus({ preventScroll: true });
    if (modal === dialog) { modal = null; editing = false; }
  });
  const close = async () => { if (!editing || await leaveEditor()) dialog.close(); };
  modal.addEventListener('cancel', event => { if (editing) { event.preventDefault(); void close(); } });
  const fromBackdrop = backdropClick(modal);
  modal.addEventListener('click', async event => {
    const button = event.target.closest('button');
    if (fromBackdrop(event) || button?.hasAttribute('data-ann-close')) void close();
    else if (button?.hasAttribute('data-ann-add') && isSenior()) { editing = true; render(); }
    else if (button?.hasAttribute('data-ann-cancel')) { if (await leaveEditor() && modal === dialog) { editing = false; render(); } }
    else if (button?.hasAttribute('data-ann-select')) { selectedId = Number(button.dataset.annSelect); render(); modal.querySelector('[aria-current]').focus(); }
    else if (button?.hasAttribute('data-ann-retry')) void refresh();
  });
  modal.addEventListener('input', event => {
    if (editing && event.target.matches('[name="body"]')) {
      modal.querySelector('[data-ann-preview]').innerHTML = renderAnnouncementMarkdown(event.target.value);
    }
  });
  modal.addEventListener('submit', async event => {
    if (!event.target.matches('[data-ann-form]')) return;
    event.preventDefault();
    if (!isSenior()) return;
    const form = event.target, button = form.querySelector('[type="submit"]'), error = form.querySelector('[data-ann-error]');
    const owner = accountVersion();
    const current = () => modal === dialog && owner === accountVersion() && isSenior() && dialog.querySelector('[data-ann-form]') === form;
    button.disabled = true;
    error.hidden = true;
    try {
      const { entry } = await api('admin/announcements', { method: 'POST', body: {
        title: form.elements.title.value, body: form.elements.body.value } });
      if (!current()) return;
      cancelRead(); // An earlier poll must not remove the announcement just published.
      entries = [entry, ...entries.filter(item => item.id !== entry.id)];
      selectedId = entry.id;
      editing = false;
      notify();
      render();
      modal.querySelector('[aria-current]')?.focus();
      toast(tr('公告已发布', 'Announcement published'));
    } catch (failure) {
      if (!current()) return;
      error.textContent = failure.message ?? tr('发布失败，请稍后再试', 'Publishing failed. Please try again.');
      error.hidden = false;
      button.disabled = false;
    }
  });
  render();
  modal.showModal();
  if (!entries.length) void refresh();
}

// News waits while someone is judging, taking the exam, viewing a work, filling in a form, typing or in another dialog.
const occupied = () => /^#\/(new|submit|exam)\b/.test(location.hash)
  || Boolean(document.querySelector('body:is(.is-viewer, .lb-open, .has-prompt-modal), dialog[open], .auth-overlay, :is(input[type=search], input[type=text], input:not([type]), textarea):focus'));
function maybeOpen() {
  const entry = latest();
  if (document.hidden || !entry || modal) return;
  if (quiet) { quiet = false; passedOver = entry.id; }
  if (entry.id <= Math.max(readThrough(), passedOver)) return;
  if (document.querySelector('.catalog-status[aria-busy="true"]')) openSoon();
  else if (!occupied()) openAnnouncements(entry.id);
}
// A page gets a moment to draw, so the news never covers one that is about to be occupied.
function openSoon() {
  clearTimeout(arrival);
  arrival = setTimeout(maybeOpen, 800);
}

// Poll once a minute while the page is visible; a hidden page stops polling and
// refreshes as soon as it becomes visible again.
function schedule() {
  clearInterval(timer);
  timer = document.hidden ? null : setInterval(() => void refresh(), POLL_MS);
}

function cancelRead() {
  readVersion++;
  readController?.abort();
  readController = pending = null;
}

function refresh() {
  if (document.hidden) return Promise.resolve();
  if (pending) return pending;
  const version = ++readVersion, controller = new AbortController();
  readController = controller;
  let timedOut = false;
  const deadline = setTimeout(() => { timedOut = true; controller.abort(); }, 15000);
  pending = api('announcements', { signal: controller.signal }).then(({ entries: next }) => {
    if (version !== readVersion || controller.signal.aborted) return;
    if (!Array.isArray(next)) throw new Error('公告列表格式无效');
    const recovered = Boolean(readError);
    readError = '';
    const previous = latest()?.id ?? 0;
    const changed = next.length !== entries.length || next.some((entry, index) => entry.id !== entries[index]?.id);
    entries = next;
    if (modal && !editing && (changed || recovered)) {
      if ((latest()?.id ?? 0) > previous) selectedId = latest().id;
      render();
    }
    if (changed) notify();
    maybeOpen();
  }).catch(error => {
    if (version !== readVersion || error.name === 'AbortError' && !timedOut) return;
    readError = timedOut ? tr('连接超时，请重试。', 'Connection timed out. Try again.') : error.message;
    if (modal && !editing) render();
    if (error.status !== 404) console.warn('公告加载失败', error);
  }).finally(() => {
    clearTimeout(deadline);
    if (version === readVersion) { pending = null; readController = null; }
  });
  return pending;
}

export async function startAnnouncements() {
  if (started) return;
  started = true;
  document.addEventListener('click', event => {
    if (event.target.closest('[data-open-announcements]')) openAnnouncements();
  });
  onPlatformChange(() => {
    if (modal && (shownAdmin !== isSenior() || modalOwner !== accountVersion())) { modalOwner = accountVersion(); editing = false; render(); }
  });
  window.addEventListener('localechange', () => { if (modal && !editing) render(); });
  window.addEventListener('hashchange', openSoon);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancelRead();
    else void refresh();
    schedule();
  });
  schedule();
  await refresh();
}
