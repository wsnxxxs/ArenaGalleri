// Quick search: one field for questions, models and pages, opened with ⌘K, Ctrl+K, / or the top bar.
import { $, $$, backdropClick, brandMark, esc, icon } from './ui.js';
import { t as tr } from './i18n.js';
import { CATEGORIES, categoryLabel, categoryOf, createQuestionSearch } from './categories.js';
import { rankSuggestions, textMatches } from './match.js';
import { platform } from './platform.js';

// [address, icon, name, other words for it, needs the platform]
const PAGES = [
  ['#/arena', 'blind', '盲评', 'blind review vote arena 投票', true],
  ['#/leaderboard', 'rank', '排行榜', 'leaderboard ranking 榜单', true],
  ['#/questions', 'grid', '题库', 'questions library 全部题目'],
  ['#/questions/models', 'code', '模型索引', 'model index models'],
  ['#/new', 'plus', '发起题目', 'new question create 出题', true],
  ['#/me', 'user', '个人中心', 'account profile my works 我的作品 账号', true],
  ['#/changelog', 'clock', '更新日志', 'changelog updates news', true],
  ['#/team', 'smile', '开发者团队', 'team developers about'],
  ['#/', 'cube', '首页', 'home'],
  ['#/terms', 'file', '使用条款', 'terms of use'],
  ['#/privacy', 'shield', '隐私政策', 'privacy policy'],
];
const CATEGORY_WORDS = { text: 'writing language 写作', reasoning: 'reasoning', page: 'design web 网页', model: '3d three', game: 'games', music: 'music', backend: 'backend' };
const QUESTIONS = 20, MODELS = 6;

export function openSearch({ DATA, exhibitedModels, registeredOf, interactive, taskHref, modelHref, recentPlaces, forgetPlaces, categories }) {
  // Everything is read from the live catalog when the search opens; nothing is kept afterwards.
  const works = new Map(), since = new Map(), answered = new Map();
  for (const task of DATA.tasks) for (const r of task.results) {
    const id = r.status === 'verified' && registeredOf(r);
    if (!id) continue;
    works.set(id, (works.get(id) ?? 0) + 1);
    answered.set(id, (answered.get(id) ?? new Set()).add(task.id));
    since.set(id, Math.min(since.get(id) ?? Infinity, Date.parse(r.addedAt) || Infinity));
  }
  const models = exhibitedModels().map((model) => ({ model, value: model.name, keys: [model.vendor, model.vendorNote, ...(model.aliases ?? [])].join(' '), count: works.get(model.id), since: since.get(model.id) }));
  const pages = [
    ...PAGES.filter(([, , , , live]) => !live || platform.available).map(([href, glyph, name, words]) => ({ href, glyph, name, words })),
    ...CATEGORIES.filter((c) => categories.includes(c.name)).map((c) => ({ href: `#/questions/${encodeURIComponent(c.name)}`, glyph: c.glyph, name: '题库', part: c.label, words: `${c.name} ${CATEGORY_WORDS[c.slug] ?? ''}` })),
  ];
  const search = createQuestionSearch();
  const count = (task) => task.results.filter(interactive).length;

  // [link attributes, picture, name, line under it]
  const questionRow = (task, snippet) => [taskHref(task), icon(categoryOf(task.category)?.glyph ?? 'text'), `<span data-i18n-ignore>${esc(task.title)}</span>`,
    snippet ? `<span class="quick-hit" data-i18n-ignore>${esc(snippet.before)}<mark>${esc(snippet.hit)}</mark>${esc(snippet.after)}</span>`
      : `${task.category ? `<span>${esc(categoryLabel(task.category))}</span>` : ''}${task.results.length ? `<span>${count(task)} 件作品</span>` : ''}`];
  const modelRow = ({ model }) => [modelHref(model.id), brandMark(model, 'brand-mark sm'), `<span data-i18n-ignore>${esc(model.name)}</span>`,
    `<span data-i18n-ignore>${esc(model.vendor ?? '')}</span><span>${answered.get(model.id).size} 道题目 · ${works.get(model.id)} 件作品</span>`];
  const pageRow = ({ href, glyph, name, part }) => [href, icon(glyph), `<span>${name}</span>${part ? ` · <span>${esc(part)}</span>` : ''}`, ''];

  function recents() {
    return recentPlaces().map((place) => {
      const model = place.startsWith('models/') && models.find((item) => `models/${item.model.id}` === place);
      const task = !model && DATA.tasks.find((item) => item.id === place);
      return model ? modelRow(model) : task ? questionRow(task) : null;
    }).filter((row) => row && row[0] !== location.hash.split('?')[0]).slice(0, 6);
  }
  function results(query) {
    if (!query.trim()) return [['最近访问', recents()], ['页面', pages.slice(0, 7).map(pageRow)]];
    const match = search(query), word = query.trim().toLowerCase();
    const found = DATA.tasks.map((task) => ({ task, hit: match(task) })).filter(({ hit }) => hit)
      .map(({ task, hit }) => ({ task, snippet: hit.snippet, rank: hit.inPrompt ? 2 : task.title.toLowerCase().includes(word) ? 0 : 1 }))
      .sort((a, b) => a.rank - b.rank || count(b.task) - count(a.task));
    return [
      ['页面', pages.filter((page) => textMatches(query, [page.name, tr(page.name), page.part, page.part && tr(page.part), page.words].join(' '))).slice(0, 4).map(pageRow)],
      ['模型', rankSuggestions(query, models).slice(0, MODELS).map(modelRow)],
      ['题目', found.slice(0, QUESTIONS).map(({ task, snippet }) => questionRow(task, snippet)), found.length],
    ];
  }

  const dialog = document.createElement('dialog');
  dialog.className = 'sheet quick-sheet';
  dialog.setAttribute('aria-label', '快速搜索');
  dialog.innerHTML = `<div class="quick-head">${icon('search')}<input type="text" role="combobox" aria-label="搜索题目、模型或页面" placeholder="搜索题目、模型或页面" aria-expanded="true" aria-controls="quick-list" aria-autocomplete="list" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go"><button class="icon-btn" type="button" data-quick-close aria-label="关闭">${icon('close')}</button></div>
    <div class="quick-list" id="quick-list" role="listbox" aria-label="搜索结果"></div>
    <p class="quick-none" hidden>没有找到，换个关键词试试。</p>
    <div class="quick-foot"><span class="quick-keys"><kbd>↑</kbd><kbd>↓</kbd><span>选择</span><kbd>Enter</kbd><span>打开</span></span><button class="link" type="button" data-quick-forget>清除最近访问</button></div>
    <p class="sr" role="status"></p>`;
  document.body.append(dialog);
  const input = $('input', dialog), list = $('.quick-list', dialog);
  let options = [], active = -1;

  function point(i, scroll = true) {
    options[active]?.setAttribute('aria-selected', 'false');
    active = i;
    options[active]?.setAttribute('aria-selected', 'true');
    if (options[active]) input.setAttribute('aria-activedescendant', options[active].id);
    else input.removeAttribute('aria-activedescendant');
    // The first row also shows the name of its group.
    if (scroll) active === 0 ? list.scrollTo(0, 0) : options[active]?.scrollIntoView({ block: 'nearest' });
  }
  function draw() {
    const query = input.value, groups = results(query).filter(([, rows]) => rows.length);
    let n = 0;
    list.innerHTML = groups.map(([name, rows, total], g) => `<div role="group" aria-labelledby="quick-group-${g}"><p class="quick-name" id="quick-group-${g}">${name}${total > rows.length ? `<span>前 ${rows.length} 道，共 ${total} 道</span>` : ''}</p>${rows.map(([href, mark, title, note]) => `<a class="quick-row" id="quick-row-${n++}" role="option" aria-selected="false" tabindex="-1" href="${esc(href)}"><span class="quick-mark">${mark}</span><span class="quick-text"><b>${title}</b>${note ? `<small>${note}</small>` : ''}</span></a>`).join('')}</div>`).join('');
    for (const image of $$('img[data-media-src]', list)) image.src = image.dataset.mediaSrc;
    options = $$('[role="option"]', list);
    active = -1;
    point(options.length ? 0 : -1);
    $('.quick-none', dialog).hidden = options.length > 0;
    $('[role="status"]', dialog).textContent = query.trim() ? `${options.length} 个结果` : '';
    $('[data-quick-forget]', dialog).hidden = Boolean(query.trim()) || groups[0]?.[0] !== '最近访问';
  }
  const close = () => dialog.close();

  input.addEventListener('input', draw);
  dialog.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && options.length) point((active + step + options.length) % options.length);
    else if (event.key === 'Enter' && event.target === input) options[active]?.click();
    else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') close();
    else return;
    event.preventDefault();
  });
  list.addEventListener('pointermove', (event) => {
    const i = options.indexOf(event.target.closest('[role="option"]'));
    if (i >= 0 && i !== active) point(i, false);
  });
  const backdrop = backdropClick(dialog);
  dialog.addEventListener('click', (event) => {
    if (event.target.closest('[data-quick-forget]')) { forgetPlaces(); draw(); input.focus(); return; }
    // A link opened in a new tab leaves the search open.
    const link = event.target.closest('.quick-row');
    if (link ? !(event.metaKey || event.ctrlKey || event.shiftKey) : backdrop(event) || event.target.closest('[data-quick-close]')) close();
  });
  dialog.addEventListener('close', () => dialog.remove());
  draw();
  dialog.showModal();
  input.focus();
}
