// Chinese is the source language, so a Chinese page needs no dictionary: only number and date nodes
// are formatted. English loads its dictionaries (i18n-en.js) before the first draw, or when chosen,
// and from then on every text node is translated as it appears.
const normalize = (text) => text.trim().replace(/\s+/g, ' ');
let catalog = new Map(), reverseCatalog = new Map();
const generatedUiSources = new Map();
const KEY = 'gallery-locale';
let current;
try { current = localStorage.getItem(KEY); } catch { /* storage unavailable */ }
if (!['zh-CN', 'en'].includes(current)) current = /^zh\b/i.test(globalThis.navigator?.languages?.[0] ?? globalThis.navigator?.language ?? 'zh-CN') ? 'zh-CN' : 'en';
export const locale = () => current;
// Building an Intl formatter is far slower than using one, and pages format hundreds of values.
const formatters = new Map();
function formatter(Kind, options) {
  const key = `${Kind.name}|${current}|${JSON.stringify(options)}`;
  if (!formatters.has(key)) formatters.set(key, new Kind(current, options));
  return formatters.get(key);
}
export const formatNumber = (value, options = {}) => formatter(Intl.NumberFormat, options).format(value);
// DOM attributes stringify API millisecond timestamps. Leave years and ordinary
// date strings to Date's existing parser; only long integer timestamps are numeric.
const dateValue = value => typeof value === 'string' && /^[+-]?\d{11,16}$/.test(value) ? Number(value) : value;
const dateText = (value, options) => {
  const date = new Date(dateValue(value));
  return Number.isNaN(date.getTime()) ? String(date) : formatter(Intl.DateTimeFormat, options).format(date);
};
export const formatDate = (value, options = {}) => value ? dateText(value, { year: 'numeric', month: '2-digit', day: '2-digit', ...options }) : '';
export const formatTime = (value, options = {}) => value ? dateText(value, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', ...options }) : '';
const escapePattern = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Templates are an explicit allowlist, anchored to the entire phrase; raw content is excluded below.
let patterns = [];
const patternsByStart = new Map();
function readPatterns() {
  patterns = [...catalog].filter(([key]) => /\{[A-Za-z][A-Za-z0-9]*\}/.test(key) && (/[\u3400-\u9fff]/.test(key) || key.includes('{term}'))).map(([key, english]) => {
    const names = [];
    const parts = key.split(/(\{[A-Za-z][A-Za-z0-9]*\})/).filter(Boolean).map((part) => {
      if (/^\{[A-Za-z][A-Za-z0-9]*\}$/.test(part)) {
        const name = part.slice(1, -1);
        names.push(name);
        if (/^(?:count|n|seconds|total|models|works|votes|voters|tasks|groups|configs|vendors|files|score|max|year|percent)$/.test(name) || new RegExp(`\\{${name}\\}\\s*(?:次|件|份|个|张|道|位|组|秒|分钟|字|小时|天|%)`).test(key)) return '([\\d,.]+)';
        if (name === 'side') return '(A|B|左|右|left|right)';
        return '([^\\r\\n]+?)';
      }
      return escapePattern(part).replace(/ +/g, '\\s+');
    });
    const starts = key[0] !== '{' ? (char) => char === key[0] : parts[0] === '([\\d,.]+)' ? (char) => /[\d,.]/.test(char) : () => true;
    return { regex: new RegExp(`^${parts.join('')}$`), names, english, starts };
  });
  patternsByStart.clear();
}
// A text is only tried against the templates that can begin with its first character.
function patternsFor(char) {
  if (!patternsByStart.has(char)) patternsByStart.set(char, patterns.filter((pattern) => pattern.starts(char)));
  return patternsByStart.get(char);
}
const interpolate = (text, vars) => text.replace(/\{([A-Za-z][A-Za-z0-9]*)\}/g, (whole, name) => vars[name] ?? whole);
// Only nouns in authored English templates are inflected; captured original content is untouched.
const singularNouns = { answers: 'answer', attempts: 'attempt', providers: 'provider', vendors: 'vendor', models: 'model', works: 'work', files: 'file', questions: 'question', votes: 'vote', participants: 'participant', seconds: 'second', minutes: 'minute', hours: 'hour', days: 'day', images: 'image', characters: 'character', configurations: 'configuration', comparisons: 'comparison', pairs: 'pair', results: 'result', groups: 'group', requests: 'request', lines: 'line', entries: 'entry', wins: 'win', ties: 'tie', losses: 'loss', people: 'person', items: 'item', uploads: 'upload', submissions: 'submission', screenshots: 'screenshot', references: 'reference', members: 'member', reviews: 'review' };
const countedNoun = new RegExp(`\\{([A-Za-z][A-Za-z0-9]*)\\}((?: [a-z-]+){0,3}) (${Object.keys(singularNouns).join('|')})\\b`, 'g');
const englishPlural = new Intl.PluralRules('en');
function englishMessage(template, vars) {
  const text = template.replace(countedNoun, (whole, name, adjectives, noun) => {
    const value = Number(String(vars[name] ?? '').replaceAll(',', ''));
    return Number.isFinite(value) && englishPlural.select(value) === 'one' ? `{${name}}${adjectives} ${singularNouns[noun]}` : whole;
  });
  return interpolate(text, vars);
}
export function t(source, vars = {}) {
  const text = String(source ?? '');
  const original = interpolate(text, vars);
  const output = current === 'en' ? englishMessage(catalog.get(normalize(text)) ?? translateText(text), vars) : original;
  if (output !== original) generatedUiSources.set(output, original);
  return output;
}
export function translateText(source) {
  const text = String(source ?? '');
  if (current !== 'en') return text;
  const trimmed = text.trim();
  const normalized = normalize(trimmed);
  let english = catalog.get(normalized);
  if (english === undefined) for (const pattern of patternsFor(trimmed[0])) {
    const match = trimmed.match(pattern.regex);
    if (!match) continue;
    // {term} holds an interface phrase (a page or action name) and matches only one the catalog knows;
    // every other placeholder keeps the captured original text.
    const vars = {};
    let known = true;
    pattern.names.forEach((name, i) => {
      const value = match[i + 1];
      if (name !== 'term') vars[name] = value;
      else if (!catalog.has(normalize(value))) known = false;
      else vars[name] = catalog.get(normalize(value));
    });
    if (!known) continue;
    english = englishMessage(pattern.english, vars);
    break;
  }
  return english === undefined ? text : text.replace(trimmed, () => english);
}
const ignored = 'pre,code,script,style,textarea,[contenteditable], [data-i18n-ignore]';
const attrs = ['title', 'aria-label', 'placeholder', 'alt', 'label'];
const originals = new WeakMap();
let observer, observingEnglish = false;
let pageTitle;
let lastPageTitle;
// Search engines read the rendered title; the Chinese site name stays in English titles.
const BRAND = '亿模亿样';
const titlePart = (text) => text === BRAND && current === 'en' ? `${BRAND} ${t(BRAND)}` : t(text);
export function setPageTitle(parts) {
  pageTitle = parts;
  if (typeof document !== 'undefined') {
    const text = parts.map((part) => typeof part === 'string' ? titlePart(part) : part.original ? part.text : titlePart(part.text)).join(' · ');
    if (document.title !== text) document.title = text;
    lastPageTitle = text;
  }
}
function translateSlot(node, key, read, write) {
  const value = read();
  const slots = originals.get(node) ?? {};
  const saved = slots[key];
  const knownSource = generatedUiSources.get(value.trim()) ?? reverseCatalog.get(value.trim());
  const source = !saved || value !== saved.output ? knownSource ? value.replace(value.trim(), () => knownSource) : value : saved.source;
  const output = translateText(source);
  slots[key] = { source, output };
  originals.set(node, slots);
  if (value !== output) write(output);
}
function localize(node) {
  if (node.nodeType === Node.TEXT_NODE) {
    if (node.parentElement && !(node.parentElement.tagName === 'TITLE' && pageTitle) && !node.parentElement.closest(ignored) && !(node.parentElement.tagName === 'OPTION' && !node.parentElement.hasAttribute('value'))) translateSlot(node, 'text', () => node.data, (text) => { node.data = text; });
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE && node.nodeType !== Node.DOCUMENT_NODE) return;
  if (node.nodeType === Node.ELEMENT_NODE) {
    if (node.hasAttribute('data-i18n-option-original')) {
      node.textContent = node.getAttribute('data-i18n-option-original') + translateText(node.getAttribute('data-i18n-option-suffix') ?? '');
      return;
    }
    if ((node.tagName === 'TITLE' && pageTitle) || node.closest(ignored.replace('textarea,', '')) || (node.tagName === 'OPTION' && !node.hasAttribute('value'))) return;
    const originalAttrs = (node.getAttribute('data-i18n-original-attrs') ?? '').split(/\s+/);
    for (const attr of attrs) if (node.hasAttribute(attr) && !originalAttrs.includes(attr)) translateSlot(node, attr, () => node.getAttribute(attr), (text) => node.setAttribute(attr, text));
    if (node.tagName === 'TEXTAREA') return;
    for (const kind of ['date', 'time', 'number']) if (node.hasAttribute(`data-i18n-${kind}`)) {
      const value = node.getAttribute(`data-i18n-${kind}`);
      node.textContent = kind === 'date' ? formatDate(value) : kind === 'time' ? formatTime(value) : formatNumber(Number(value));
      return;
    }
  }
  for (const child of node.childNodes) localize(child);
}
// A page that has only been Chinese is already in its own language: numbers and dates are all it needs.
const FORMATTED = '[data-i18n-number], [data-i18n-date], [data-i18n-time]';
function formatNodes(node) {
  if (node.nodeType !== Node.ELEMENT_NODE && node.nodeType !== Node.DOCUMENT_NODE) return;
  for (const el of [...(node.matches?.(FORMATTED) ? [node] : []), ...node.querySelectorAll(FORMATTED)]) {
    if (el.closest(ignored)) continue;
    const { i18nNumber: number, i18nDate: date } = el.dataset;
    const text = number !== undefined ? formatNumber(Number(number)) : date !== undefined ? formatDate(date) : formatTime(el.dataset.i18nTime);
    if (el.textContent !== text) el.textContent = text;
  }
}
function syncButtons() {
  document.querySelectorAll('[data-locale-toggle]').forEach((button) => {
    if (button.dataset.localeToggle === current) return;
    button.dataset.localeToggle = current;
    button.setAttribute('aria-label', current === 'en' ? '切换到中文' : 'Switch to English');
    button.title = current === 'en' ? '切换到中文' : 'Switch to English';
    button.querySelector('[data-locale-zh]')?.setAttribute('aria-current', String(current === 'zh-CN'));
    button.querySelector('[data-locale-en]')?.setAttribute('aria-current', String(current === 'en'));
  });
}
function syncMetadata() {
  if (document.documentElement.lang !== current) document.documentElement.lang = current;
  if (pageTitle && document.title !== lastPageTitle) pageTitle = null;
  if (pageTitle) setPageTitle(pageTitle);
  const meta = document.querySelector('meta[name="description"]');
  if (meta) translateSlot(meta, 'content', () => meta.content, (text) => { meta.content = text; });
}
const DYNAMIC = ['data-i18n-date', 'data-i18n-time', 'data-i18n-number'];
const observe = () => observer.observe(document.documentElement, observingEnglish
  ? { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: attrs.concat(DYNAMIC, 'data-i18n-option-suffix') }
  : { subtree: true, childList: true, attributes: true, attributeFilter: DYNAMIC });
function refresh() {
  observer?.disconnect();
  // Once English has been on screen, going back to Chinese has to restore the words it replaced.
  observingEnglish ||= current === 'en';
  (observingEnglish ? localize : formatNodes)(document);
  syncMetadata();
  syncButtons();
  if (observer) observe();
}
// The page may wrap the swap in a transition (motion.js); the language itself changes at once.
let switching = (apply) => apply();
export const setLocaleTransition = (wrap) => { switching = wrap; };
let dictionaries = null, wanted = current;
const loadEnglish = () => (dictionaries ??= import('./i18n-en.js').then(({ default: words }) => {
  catalog = new Map(Object.entries(words).map(([source, english]) => [normalize(source), english]));
  reverseCatalog = new Map([...catalog].map(([source, english]) => [english, source]));
  readPatterns();
}).catch((error) => { dictionaries = null; throw error; }));
// The page stays as it is until the words are here, so a switch never shows half a language.
export async function setLocale(next) {
  if (!['zh-CN', 'en'].includes(next)) return;
  wanted = next;
  if (next === 'en' && !catalog.size) try { await loadEnglish(); } catch {
    if (wanted === next) wanted = current;
    globalThis.window?.dispatchEvent(new Event('localeerror'));
    return;
  }
  if (wanted !== next || current === next) return;
  current = next;
  try { localStorage.setItem(KEY, next); } catch { /* storage unavailable */ }
  const apply = () => {
    if (typeof document !== 'undefined') refresh();
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('localechange', { detail: { locale: current } }));
  };
  if (typeof document === 'undefined') apply();
  else switching(apply);
}
export const languageButton = (cls = '') => `<button type="button" class="locale-toggle ${cls}" data-locale-toggle="${current}" data-i18n-ignore aria-label="${current === 'en' ? '切换到中文' : 'Switch to English'}"><span data-locale-zh aria-current="${current === 'zh-CN'}">中文</span><span class="locale-divider" aria-hidden="true">/</span><span data-locale-en aria-current="${current === 'en'}">EN</span></button>`;
// Resolves once the page's language is ready to draw with; without its dictionaries an English page
// falls back to Chinese for this visit.
export async function initI18n() {
  if (observer) return;
  if (current === 'en') await loadEnglish().catch(() => { current = wanted = 'zh-CN'; });
  observer = new MutationObserver((records) => {
    observer.disconnect();
    for (const record of records) {
      const nodes = record.type === 'childList' ? record.addedNodes : [record.target];
      for (const node of nodes) (observingEnglish ? localize : formatNodes)(node);
    }
    if (observingEnglish) { syncMetadata(); syncButtons(); }
    observe();
  });
  refresh();
  // A click on one language picks it; anywhere else on the switch (or the keyboard) toggles.
  document.addEventListener('click', (event) => {
    if (!event.target.closest('[data-locale-toggle]')) return;
    const picked = event.target.closest('[data-locale-zh], [data-locale-en]');
    void setLocale(picked ? (picked.hasAttribute('data-locale-en') ? 'en' : 'zh-CN') : current === 'en' ? 'zh-CN' : 'en');
  });
  // Reaching for the switch fetches the words, so the press itself finds them ready.
  for (const type of ['pointerover', 'touchstart', 'focusin']) document.addEventListener(type, (event) => {
    if (!dictionaries && event.target.closest?.('[data-locale-toggle]')) loadEnglish().catch(() => {});
  }, { passive: true });
  window.addEventListener('storage', (event) => { if (event.key === KEY) void setLocale(event.newValue); });
}
