// One model's page (#/questions/models/<id>): every verified work it has here, grouped by question.
import { $, $$, brandMark, byName, esc, formatDate, icon } from './ui.js';
import { categoryLabel } from './categories.js';
import { effortRank } from './featured.js';
import { aigcLabel } from './legal.js';
import { textMatches } from './match.js';
import { setPageTitle } from './i18n.js';
import { previewScreenshotOf, previewZoomKind } from './work-preview-media.js';

const added = (r) => Date.parse(r.addedAt) || 0;
const newest = (works) => Math.max(...works.map(added));
const verified = (r) => r.status === 'verified';
// [value, how many] for each value present.
function tally(list, of) {
  const counts = new Map();
  for (const item of list) counts.set(of(item), (counts.get(of(item)) ?? 0) + 1);
  return [...counts];
}

export function mount(root, ctx, model) {
  const { DATA, LIBRARY, header, footer, registeredOf, ownTitle, workName, resultBadges, coverHtml, exhibitedModels, byVersion, taskHref, viewHref, modelHref, taskState } = ctx;
  const groups = DATA.tasks.map((t) => ({ t, works: t.results.filter((r) => verified(r) && registeredOf(r) === model.id) }))
    .filter((g) => g.works.length).sort((a, b) => newest(b.works) - newest(a.works) || byName(a.t.title, b.t.title));
  for (const g of groups) g.works.sort((a, b) => effortRank(b) - effortRank(a) || added(b) - added(a));
  const works = groups.flatMap((g) => g.works);
  const vendor = model.vendor || '其他';
  const family = exhibitedModels().filter((m) => (m.vendor || '其他') === vendor).sort(byVersion);
  const counts = new Map(tally(DATA.tasks.flatMap((t) => t.results).filter(verified), registeredOf));

  const categories = tally(groups, (g) => g.t.category);
  const efforts = tally(works.filter((r) => r.effort), (r) => r.effort)
    .sort(([a], [b]) => effortRank({ effort: b }) - effortRank({ effort: a }) || byName(a, b));
  const select = (name, aria, all, items, text = (value) => value) => (items.length < 2 ? ''
    : `<label class="result-sort">${aria}<select data-model-${name} aria-label="${aria}"><option value="">${all}</option>${items.map(([value, count]) => `<option value="${esc(value)}">${esc(text(value))}（${count}）</option>`).join('')}</select></label>`);

  const card = (t, r) => {
    const own = ownTitle(r), zoom = previewZoomKind(t, previewScreenshotOf(t, r));
    return `<article class="result" data-id="${esc(r.id)}">
      <div class="result-media"${zoom ? ` data-preview-zoom="${zoom}"` : ''}>
        <a href="${viewHref(t, r.id)}" aria-label="在线预览：${esc(workName(r))}">${coverHtml(r, 'result-screenshot-preview', false, t)}<span class="play">${icon('arrow')}在线预览</span></a>
        ${t.results.length > 1 ? `<button class="pick" data-pick="${esc(r.id)}" data-task="${esc(t.id)}" aria-pressed="false" aria-label="加入对比：${esc(workName(r))}"><span class="pick-box">${icon('plus')}${icon('check')}</span><span class="pick-text">对比</span></button>` : ''}
      </div>
      <p class="result-model">${resultBadges(r)}${own ? `<span class="model-work-title" data-i18n-ignore title="${esc(own)}">${esc(own)}</span>` : ''}${r.addedAt ? `<span class="model-work-date" data-i18n-date="${esc(r.addedAt)}">${formatDate(r.addedAt)}</span>` : ''}</p>
    </article>`;
  };
  // A question is as wide as its works, up to a full row (data-span, style.css).
  const question = ({ t, works: list }) => `<section class="model-question" data-span="${Math.min(list.length, 4)}">
      <header><h3><a href="${taskHref(t)}" title="${esc(t.title)}" data-i18n-ignore>${esc(t.title)}</a></h3><p>${t.category ? `<span>${esc(categoryLabel(t.category))}</span>` : ''}${list.length > 1 ? `<span>${list.length} 件作品</span>` : ''}</p></header>
      <div class="model-works">${list.map((r) => card(t, r)).join('')}</div>
    </section>`;

  root.innerHTML = `${header([LIBRARY, { text: '模型索引', href: `${LIBRARY.href}/models` }, { text: model.name, original: true }], false, 'questions')}<div class="app-layout platform-layout model-layout">
    <aside class="app-sidebar">
      <div class="model-title">${brandMark(model)}<h1${model.name.length > 14 ? ' class="is-long"' : ''} data-i18n-ignore>${esc(model.name)}</h1></div>
      <p class="side-intro"><span data-i18n-ignore>${esc(vendor)}</span>${model.vendorNote ? ` · <span>${esc(model.vendorNote)}</span>` : ''} · <span>${groups.length} 道题目 · ${works.length} 件作品</span></p>
      ${model.brandUrl ? `<a class="dir-brand-source" href="${esc(model.brandUrl)}" target="_blank" rel="noopener">模型官网${icon('arrow')}</a>` : ''}
      <nav class="side-nav section-nav" aria-label="同一厂商的模型">
        <a class="side-link" href="${LIBRARY.href}/models">${icon('prev')}<span>模型索引</span></a>
        <span class="side-divider" aria-hidden="true"></span>
        ${family.map((m) => `<a class="side-link" href="${modelHref(m.id)}"${m.id === model.id ? ' aria-current="page"' : ''}><span data-i18n-ignore>${esc(m.name)}</span><span class="nav-count">${counts.get(m.id)}</span></a>`).join('')}
      </nav>
    </aside>
    <main class="workspace page">
      <div class="collection-heading"><div class="collection-title"><h2>全部作品</h2><span data-model-count role="status"></span>${aigcLabel()}</div><button class="btn sm ghost" type="button" data-share>${icon('link')}分享</button></div>
      <div class="collection-toolbar"><label class="collection-search">${icon('search')}<input type="search" data-model-find aria-label="搜索题目或作品" placeholder="搜索题目或作品"></label><div class="toolbar-actions">
        ${select('category', '按类型筛选', `全部类型（${groups.length}）`, categories, categoryLabel)}${select('effort', '按档位筛选', `全部档位（${works.length}）`, efforts)}
      </div></div>
      <div class="model-list">${groups.map(question).join('')}</div>
      <div class="board-empty" data-model-none hidden><h3>没有匹配的作品</h3><p>换个关键词或筛选条件。</p><div class="board-empty-actions"><button class="btn" type="button" data-model-clear>清除筛选</button></div></div>
      ${footer()}
    </main></div>
    <div class="tray" role="region" aria-label="对比栏" hidden></div>`;
  setPageTitle([{ text: model.name, original: true }, '模型索引', DATA.title]);

  const sections = $$('.model-question', root).map((el, i) => ({ el, ...groups[i], cards: $$('.result', el) }));
  const find = $('[data-model-find]', root), category = $('[data-model-category]', root), effort = $('[data-model-effort]', root);
  function filter() {
    let questions = 0, count = 0;
    for (const { el, t, works: list, cards } of sections) {
      const byTitle = textMatches(find.value, t.title), offCategory = Boolean(category?.value) && t.category !== category.value;
      let shown = 0;
      list.forEach((r, i) => {
        const match = !offCategory && (!effort?.value || r.effort === effort.value) && (byTitle || textMatches(find.value, r.title));
        cards[i].hidden = !match;
        if (match) shown++;
      });
      el.hidden = !shown;
      el.dataset.span = String(Math.min(shown, 4));
      if (shown) questions++;
      count += shown;
    }
    $('[data-model-count]', root).textContent = `${questions} 道题目 · ${count} 件作品`;
    $('[data-model-none]', root).hidden = count > 0;
  }
  root.oninput = (event) => { if (event.target === find) filter(); };
  root.onchange = (event) => { if (event.target === category || event.target === effort) filter(); };
  root.onclick = (event) => {
    const pick = event.target.closest('[data-pick]'), drop = event.target.closest('[data-unpick]');
    if (pick) ctx.pickWork(pick.dataset.task, pick.dataset.pick);
    else if (drop) ctx.pickWork(taskState.task, drop.dataset.unpick);
    else if (event.target.closest('[data-clear-picks]')) ctx.clearPicks();
    else if (event.target.closest('[data-share]')) void ctx.shareLink();
    else if (event.target.closest('[data-model-clear]')) {
      find.value = '';
      for (const el of [category, effort]) if (el) el.value = '';
      filter();
      find.focus();
    }
  };
  filter();
  // On a phone the models run sideways; the open one starts in view.
  const nav = $('.section-nav', root), here = $('[aria-current]', nav);
  if (nav.scrollWidth > nav.clientWidth) nav.scrollLeft = here.offsetLeft - (nav.clientWidth - here.offsetWidth) / 2;
  // Works chosen here earlier are still chosen after a look at the comparison.
  const chosen = groups.find((g) => g.t.id === taskState.task && g.works.some((r) => taskState.picks.includes(r.id)));
  if (chosen) ctx.syncPicks(chosen.t);
}
