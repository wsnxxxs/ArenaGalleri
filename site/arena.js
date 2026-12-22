// Blind comparison: a lobby of tasks (#/arena, one category at #/arena/type/<category>), a match on one
// task (#/arena/<task>) and a random match (#/arena/random) where every pair may come from a different task.
// The server picks every pair and hands out opaque frame addresses; nothing on this page
// knows which work is which until the vote comes back with the reveal.
import { $, $$, brandMark, esc, icon, pad, reducedMotion, store, themeButton } from './ui.js';
import { accountVersion, api, arenaScope, isSenior, isStaff, levelOf, openAuth, openDialog, platform, reactionBar, requireUser, resumeSession, toast } from './platform.js';
import { aigcLabel } from './legal.js';
import { createQuestionSearch, domainsOf, tracksOf, votedTask } from './categories.js';
import { linkReferences, referenceSheet } from './references.js';
import { languageButton, setPageTitle } from './i18n.js';
import { createHold, loadPair, watchFrameKeys, watchFrameLoad, writeWithDeadline } from './arena-loading.js';
import { loadTurnstile, mountTurnstile } from './turnstile.js';
import { curatedInfo, curatedKnown } from './curated.js';
import { loadPricing, revealCompare, revealUsage } from './usage-view.js';

const SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-pointer-lock allow-downloads';
const VERDICT = { a: '你认为 A 更好', b: '你认为 B 更好', tie: '你认为不分伯仲', good: '你认为两件都很好', bad: '你认为两件都不好' };
// Guided blind voting is a staff-only trial, built into a separate preview (GUIDED_VOTING=1) and never
// into the public site. Its pairs ask questions with four answers, and the server keeps their ballots off every board.
const guidedTrial = () => globalThis.SAME_PROMPT_CONFIG?.guidedVoting === true;
// Every trial question has the same four answers (keys A S X D); a tie says whether both works were good or both bad.
const PICKS = { a: 'A 更好', good: '都很好', bad: '都不好', b: 'B 更好' };
// The trial's overall question. A pair from a pilot category also asks about one aspect (测评点): after the
// overall one when the server says `aspectOrder: 'after'`, before it otherwise.
const OVERALL = { question: '哪个的综合效果，你更满意？', keyword: '综合效果', hint: '整体来看，你更愿意用哪一个。' };
// The question card stays open unless the reader folds it to one line; the choice is kept on this device.
const COMPACT = 'arena-question-compact';
const NOTICE = 'arena-login-notice';
// Two boxes for the header layout switch; the filled ones are the works on view.
const layoutGlyph = (a, b) => `<svg viewBox="0 0 20 14" aria-hidden="true"><rect${a > 3 ? ' class="on"' : ''} x="1" y="1" width="${a}" height="12" rx="1.5"/><rect${b > 3 ? ' class="on"' : ''} x="${a + 3}" y="1" width="${b}" height="12" rx="1.5"/></svg>`;
const REASON = {
  counted: '已计入大众榜',
  countedCurated: '已计入大众榜与精选榜',
  anonymous: '未登录：已计入大众榜',
  duplicate: '这一对作品你评过了，这次不重复计入',
  changed: '作品的核验状态刚刚变化，这一票没有计入',
  own: '其中有你上传的作品，不计入',
  trial: '测试版：已记录，不计入任何榜单',
};

// Why a person is asked to prove they are one, and what we say about it.
const CHALLENGE = {
  guest_entry: '开始盲评前，先确认一下你是真人。',
  guest_interval: '未登录时每评 5 组需要确认一次。登录后就不用这么频繁了。',
  rapid_choices: '最近几组选得很快。盲评需要先体验两件作品再做选择。你的选择已保留，确认后立即提交。',
};
// After a skip, the next pair may say why the last one was skipped. Optional, open to everyone, never scored.
const SKIP_REASONS = { recognized: '认出了模型', broken: '有一边打不开或报错', unsure: '不会判断' };
const SKIP_REASON_MS = 6000;
// Said once per tab: a pick on a curated question by someone who has not passed the test.
let curatedHinted = false;

const RANDOM = 'random', TYPE = 'type';
const isOpen = (t) => votedTask(t) && (platform.arena[t.id]?.entries ?? 0) >= 2;
// A senior admin may pin a model to place a newcomer quickly: every pair then holds one of its works,
// on a random side, and the ballots count as usual. The pin lasts for the tab, never in the address.
const PIN = 'arena-pin';
const pinned = () => {
  if (!isSenior()) return null;
  let key = null;
  try { key = sessionStorage.getItem(PIN); } catch { /* private mode */ }
  return platform.arenaModels.find((model) => model.key === key) ?? null;
};
const setPin = (key) => { try { key ? sessionStorage.setItem(PIN, key) : sessionStorage.removeItem(PIN); } catch { /* private mode */ } };
const inPin = (t, pin = pinned()) => !pin || pin.tasks.includes(t.id);

// What was judged in this sitting: kept in memory only, and dropped when another account takes over.
const sitting = { owner: null, rounds: [] };
function rounds() {
  const user = platform.user?.id ?? null;
  if (sitting.owner && sitting.owner !== user) sitting.rounds = [];
  sitting.owner = user;
  return sitting.rounds;
}
const sittingLink = () => (rounds().length ? `<button class="link" type="button" data-sitting>这次已评 ${rounds().length} 组</button>` : '');
function openSitting(ctx) {
  const side = (round, key) => {
    const work = round[key];
    return `<span class="sitting-work${round.choice === key ? ' is-pick' : ''}"><span class="ab">${key.toUpperCase()}</span><span data-i18n-ignore>${work ? `${esc(work.modelName)}${work.effort ? ` ${esc(work.effort)}` : ''}` : '—'}</span></span>`;
  };
  openDialog({ title: `这次已评 ${rounds().length} 组`, className: 'sitting-sheet', body: `<p class="sheet-text">只记在这个页面里，刷新或关闭后清空。</p>
    <ol class="sitting">${[...rounds()].reverse().map((round) => {
    const { task, a, b, aspect } = round;
    const open = a && b && ctx.inGallery(task.id, a.id) && ctx.inGallery(task.id, b.id);
    const inner = `<span class="sitting-head"><b data-i18n-ignore>${esc(task.title)}</b><span>${PICKS[round.choice] ?? '不分伯仲'}</span></span>${side(round, 'a')}${side(round, 'b')}${aspect ? `<small><span>${esc(aspect.keyword)}</span> · <span>${aspect.pick ? PICKS[aspect.pick] : '跳过了'}</span></small>` : ''}`;
    return `<li>${open ? `<a href="#/${esc(task.id)}/${esc(a.id)}/vs/${esc(b.id)}" data-sheet-close title="并排再看一遍">${inner}</a>` : `<div>${inner}</div>`}</li>`;
  }).join('')}</ol>` });
}

export function mount(root, ctx) {
  if (!ctx.param || (ctx.param === TYPE && ctx.subparam)) return lobby(root, ctx, ctx.subparam ?? '');
  const random = ctx.param === RANDOM;
  const task = random ? null : ctx.DATA.tasks.find((t) => t.id === ctx.param);
  // A random round draws from the tasks the starting page was showing, as far as they can be judged.
  const savedScope = random ? arenaScope.get() : null;
  const allowed = savedScope && new Set(savedScope);
  const scope = random ? ctx.DATA.tasks.filter((t) => isOpen(t) && inPin(t) && (!allowed || allowed.has(t.id))) : [];
  if (random ? !scope.length : !task || !votedTask(task)) {
    location.replace('#/arena');
    return {};
  }
  return match(root, ctx, task ?? scope[Math.floor(Math.random() * scope.length)], random ? scope : null);
}

// The lobby follows the leaderboard: category views in the sidebar, one list on the right with the
// open tasks first and the ones still short of works folded away, the rules folded at the end.
// The category is part of the address; the search and how far the list was opened stay with the
// history entry, so the way back from a match returns to the same rows.
const PAGE = 40;
const SORT = 'arena-sort';
const SORTS = { '': '默认排序', works: '作品最多', newest: '最新题目' };
function lobby(root, ctx, category) {
  const pool = (t) => platform.arena[t.id] ?? { works: 0, entries: 0 };
  const ready = (t) => isOpen(t) && inPin(t);
  const tracks = () => tracksOf(ctx.DATA.tasks.filter(votedTask), { alwaysInclude: ['音乐'] });
  const saved = history.state?.lobby;
  const view = { track: tracks().some((x) => x.name === category) ? category : '', query: saved?.query ?? '', shown: saved?.shown ?? PAGE, sort: SORTS[store.get(SORT)] ? store.get(SORT) : '' };
  let saving = 0, search = createQuestionSearch();
  const remember = () => {
    clearTimeout(saving);
    saving = 0;
    history.replaceState({ ...history.state, lobby: { query: view.query, shown: view.shown } }, '', `#/arena${view.track ? `/${TYPE}/${encodeURIComponent(view.track)}` : ''}`);
  };

  const row = (t) => {
    const p = pool(t);
    const open = ready(t);
    // Admins follow a closed task to its page, where the sidebar shows what keeps the pool short.
    const admin = !open && isStaff();
    return `<li class="arena-task${open ? '' : ' is-closed'}"><a ${open ? `href="#/arena/${esc(t.id)}"` : admin ? `href="#/${esc(t.id)}" title="查看这道题的盲评池"` : 'aria-disabled="true"'}>
      <span class="num">No.${pad(ctx.DATA.tasks.indexOf(t) + 1)}</span>
      <span class="arena-task-title"><b data-i18n-ignore>${esc(t.title)}</b><small>${domainsOf(t).map((domain) => `<span>${esc(domain)}</span>`).join(' · ')}${curatedKnown()?.taskIds.has(t.id) ? ' <span class="badge">精选题</span>' : ''}${t.summary ? ` · <span data-i18n-ignore>${esc(t.summary)}</span>` : ''}</small></span>
      <span class="arena-task-meta">可盲评 ${p.works} 件<br>${p.entries} 个配置</span>
      <span class="arena-task-go">${open ? `<span>只评这题</span>${icon('right')}` : (p.works ? `还差 ${2 - p.entries} 个配置` : '暂无作品')}</span>
    </a></li>`;
  };

  const ORDER = {
    works: (a, b) => pool(b).works - pool(a).works,
    newest: (a, b) => (Date.parse(b.createdAt ?? b.date) || 0) - (Date.parse(a.createdAt ?? a.date) || 0),
  };
  // The tasks in view: the chosen category, narrowed by the search.
  function scope(tasks = ctx.DATA.tasks.filter(votedTask)) {
    const match = search(view.query.trim());
    const scoped = tasks.filter((t) => (!view.track || t.category === view.track) && inPin(t) && match(t) !== null);
    if (view.sort) scoped.sort(ORDER[view.sort]);
    return { scoped, open: scoped.filter(ready), closed: scoped.filter((t) => !ready(t)) };
  }
  const meta = ({ open, closed }) => `${open.length} 道题可以开始${closed.length ? ` · ${closed.length} 道作品不足` : ''}`;

  function list({ scoped, open, closed }) {
    if (!scoped.length) {
      if (view.track === '音乐' && !view.query.trim()) {
        return `<div class="board-empty">
          <p class="board-empty-title">音乐分区还没有可盲评的题目</p>
          <p>为测试LLM制作音乐的能力，不要将生成模型的音乐纳入。请先发起音乐题目并收录至少两个不同模型配置的 .mp3 作品。</p>
          ${platform.available ? `<div class="board-empty-actions"><a class="btn primary" href="#/new">发起音乐题目</a></div>` : ''}</div>`;
      }
      return `<div class="board-empty">
        <p class="board-empty-title">没有找到相关题目</p><p>换个关键词，或切换到全部题目。</p></div>`;
    }
    const rest = open.length - view.shown;
    return `${open.length ? `<ul class="arena-tasks">${open.slice(0, view.shown).map(row).join('')}</ul>${rest > 0 ? `<button class="btn arena-more" type="button" data-more>再显示 ${Math.min(rest, PAGE)} 道</button>` : ''}` : `<div class="board-empty">
        <p class="board-empty-title">这里还没有可以盲评的题目</p>
        <p>一道题至少要有两个不同模型配置的作品进入盲评池，才能开始盲评。核验通过、单轮生成且无人工介入的作品会自动进入。</p></div>`}
      ${closed.length ? `<details class="result-group is-questioned arena-closed"><summary><div class="group-head">
        <h3>作品不足<span class="group-count">${closed.length}</span></h3><p>至少需要两个不同模型配置的作品进入盲评池</p>
        <span class="group-toggle" aria-hidden="true"><span class="when-open">收起</span><span class="when-closed">展开</span>${icon('next')}</span>
      </div></summary><ul class="arena-tasks">${closed.map(row).join('')}</ul></details>` : ''}`;
  }

  function pinField() {
    const pin = pinned();
    return `<label class="field arena-pin-field"><span class="field-label">固定模型<small>高级管理员</small></span>
      <select class="input" data-pin><option value="">不固定</option>${platform.arenaModels.map((model) => `<option value="${esc(model.key)}"${model === pin ? ' selected' : ''}>${esc(model.name)} · ${model.tasks.length} 题</option>`).join('')}</select></label>
      <p class="side-note">${guidedTrial() ? '每组必有这个模型的作品，左右随机，对手由后台抽取。题目只列出它有作品的题。' : '每组必有这个模型的作品，左右随机，对手由后台抽取，选择照常计入榜单。题目只列出它有作品的题。'}</p>`;
  }

  const randomNote = (count) => `${view.track || view.query.trim() ? `在当前范围的 ${count} 道题里` : `在全部 ${count} 道题里`}随机抽组，每一组都可能换题。想专心评一道，从列表里选。`;

  // The trial's card asks up to two questions with four answers and never counts, so its rules differ.
  const rules = () => (guidedTrial() ? [
    ['体验', '分别打开、操作两件作品，再回答一到两题：先选综合效果，有些题目还会问一个测评点。每题四个答案，难分高下时选「都很好」或「都不好」。认出作品或页面异常时，请跳过这一组；跳过不揭晓。'],
    ['计入', '测试版：选择单独保存，只用于维度图，不计入任何榜单。'],
    ['快捷键', '<kbd>A</kbd> A 更好，<kbd>S</kbd> 都很好，<kbd>X</kbd> 都不好，<kbd>D</kbd> B 更好，揭晓后 <kbd>N</kbd> 下一组。'],
  ] : [
    ['体验', '分别打开、操作两件作品，再选「A 更好」「B 更好」或「不分伯仲」。两件作品都载入后，访客和普通成员等待 5 秒可投票、3 秒可跳过。管理员无需等待。认出作品或页面异常时，请跳过这一组；跳过不揭晓。'],
    ['计入', '所有选择都计入大众榜，包括未登录和未绑定邮箱的访客，每对作品每人计一次。Lv1 及以上成员在精选题上的选择同时计入精选榜。只有已验证作品参与；普通用户会回避本人投稿，普通管理员和高级管理员可以评本人投稿。'],
    ['快捷键', '<kbd>A</kbd> A 更好，<kbd>S</kbd> 不分伯仲，<kbd>D</kbd> B 更好，揭晓后 <kbd>N</kbd> 下一组。'],
  ]);

  // Keep the search field and its focus while updating the list and the random draw range.
  const drawList = () => {
    const range = scope();
    $('[data-arena-list]', root).innerHTML = list(range);
    $('[data-arena-meta]', root).textContent = meta(range);
    const random = $('[data-random]', root);
    if (random) {
      random.disabled = !range.open.length;
      $('[data-random-note]', root).textContent = randomNote(range.open.length);
    }
  };

  const draw = () => {
    const tasks = ctx.DATA.tasks.filter(votedTask);
    const views = tracks();
    const open = tasks.filter(ready), range = scope(tasks);
    const track = views.find((x) => x.name === view.track);
    const link = (name, glyph, text, count) => `<button class="side-link" data-arena-track="${esc(name)}" aria-pressed="${view.track === name}">${icon(glyph)}${esc(text)}<span class="nav-count">${count}</span></button>`;
    root.innerHTML = `${ctx.pageStart({ title: '盲评', section: 'arena', heading: track ? `${track.label}题目` : '全部题目',
      description: '同一道题，两件匿名作品。只凭体验选出你更认可的一件，投票后揭晓模型身份。',
      meta: `<dl class="side-stats">
            <div><dt>可评题目</dt><dd>${pad(open.length)}</dd></div>
            <div><dt>有效比较</dt><dd>${pad(platform.totals.votes)}</dd></div>
            ${platform.user ? `<div><dt>你已评</dt><dd>${pad(platform.me?.votes ?? 0)}</dd></div>` : ''}
          </dl>${open.length ? `<button class="btn primary side-cta" data-random${range.open.length ? '' : ' disabled'}>${icon('blind')}随机一组</button><p class="side-cta-note" data-random-note>${randomNote(range.open.length)}</p>` : ''}
          ${rounds().length ? `<p class="side-note">${sittingLink()}</p>` : ''}
          ${guidedTrial() && isStaff() ? `<a class="btn side-cta" href="#/dimensions">${icon('rank')}维度图</a><p class="side-cta-note">测试版：按模型看各维度的单项胜率，只有管理员可见。</p>` : ''}
          ${platform.user ? '' : '<p class="side-note">未登录也可以计票，选择计入大众榜。登录并通过资格考试后，选择同时计入精选榜。<button class="link en-gap" data-auth="login">登录</button></p>'}
          ${isSenior() && platform.arenaModels.length ? pinField() : ''}`,
      nav: `<nav class="side-nav section-nav" aria-label="盲评题型">${link('', 'grid', '全部', open.length)}${views.map((x) => link(x.name, x.glyph, x.label, x.tasks.filter(ready).length)).join('')}</nav>` })}
      <section class="block wrap">
        <div class="collection-toolbar"><label class="collection-search">${icon('search')}<input type="search" data-arena-search aria-label="搜索题目" placeholder="搜索题目" value="${esc(view.query)}"></label><span data-arena-meta role="status">${meta(range)}</span>
          <div class="toolbar-actions"><label class="result-sort">排序<select data-arena-sort aria-label="排序">${Object.entries(SORTS).map(([value, text]) => `<option value="${value}"${value === view.sort ? ' selected' : ''}>${text}</option>`).join('')}</select></label></div></div>
        <div data-arena-list>${list(range)}</div>
        <details class="board-notes">
          <summary>盲评规则${icon('next')}</summary>
          <dl>
            <div><dt>匿名</dt><dd>两件作品来自同一道题、不同的模型配置。左右位置随机，作品地址也不透露身份，投票后才揭晓。揭晓过的作品会尽量在你再评 6 组或过 15 分钟后才再次出现。</dd></div>
            ${rules().map(([term, text]) => `<div><dt>${term}</dt><dd>${text}</dd></div>`).join('')}
          </dl>
        </details>
      </section>
    ${ctx.pageEnd()}`;
  };

  root.onclick = (e) => {
    if (saving) remember();
    const trackButton = e.target.closest('[data-arena-track]');
    if (trackButton) {
      Object.assign(view, { track: trackButton.dataset.arenaTrack, shown: PAGE });
      remember();
      draw();
      return $(`[data-arena-track="${CSS.escape(view.track)}"]`, root).focus({ preventScroll: true });
    }
    if (e.target.closest('[data-more]')) {
      const from = view.shown;
      view.shown += PAGE;
      remember();
      drawList();
      return $$('.arena-task a', root)[from].focus({ preventScroll: true });
    }
    if (e.target.closest('[data-sitting]')) return openSitting(ctx);
    if (!e.target.closest('[data-random]')) return;
    const { open } = scope();
    if (!open.length) return;
    arenaScope.set(open.map((t) => t.id));
    location.hash = `#/arena/${RANDOM}`;
  };
  root.onchange = (e) => {
    if (e.target.matches('[data-arena-sort]')) {
      view.sort = e.target.value;
      store.set(SORT, view.sort);
      drawList();
    } else if (e.target.matches('[data-pin]')) {
      setPin(e.target.value);
      draw();
    }
  };
  root.oninput = (e) => {
    if (!e.target.matches('[data-arena-search]')) return;
    Object.assign(view, { query: e.target.value, shown: PAGE });
    drawList();
    clearTimeout(saving);
    saving = setTimeout(remember, 300);
  };
  // English names of categories and domains are searched too, so the index follows the language.
  const onLocale = () => { search = createQuestionSearch(); };
  addEventListener('localechange', onLocale);
  setPageTitle(['盲评', ctx.DATA.title]);
  draw();
  let lobbyAlive = true;
  if (platform.available) curatedInfo().then(() => { if (lobbyAlive) drawList(); }, () => {});
  return {
    onPlatformChange() {
      const typing = document.activeElement?.matches('[data-arena-search]');
      search = createQuestionSearch();
      draw();
      if (!typing) return;
      const field = $('[data-arena-search]', root);
      field.focus({ preventScroll: true });
      field.setSelectionRange(field.value.length, field.value.length);
    },
    destroy() { lobbyAlive = false; clearTimeout(saving); removeEventListener('localechange', onLocale); root.onclick = null; root.onchange = null; root.oninput = null; },
  };
}

// A random match (scope given) may draw each pair from a different task; `task` is the one on view.
function match(root, ctx, first, scope) {
  let task = first;
  const guided = guidedTrial();
  const state = { random: Boolean(scope), scope: scope ?? ctx.DATA.tasks.filter(isOpen), pin: pinned(), tally: { win: 0, tie: 0, loss: 0 }, place: '', done: new Set(), unavailable: false, prefetch: null, match: null, result: null, ready: {}, seen: {}, controls: {}, controlsShown: {}, split: 0.5, lastSplit: 0.5, side: 'a', round: 0, busy: false, prompt: false, slow: false, error: null, held: null, needVerify: null, step: 'overall', aspectPick: null, overallPick: null, compact: store.get(COMPACT) === '1', peek: false, hint: false };
  const mobile = () => matchMedia('(max-width: 860px)').matches;
  const timers = new Set(), frameLoads = new Map();
  // The peek's running height and fade animations (applyPeek); anything that redraws the card stops them.
  const peekMotion = new Set();
  // Two holds start when both works have loaded: 5 seconds before a vote, 3 before a skip.
  const hold = createHold(() => tickGate());
  let shownStatus = '', shownAsk = null, flashAsk = false;
  let activeDraw = null, drawGeneration = 0;
  let owner = accountVersion(), policyController = null, placeController = null, readyController = null, voteController = null;
  let readyRequest = null;
  const owns = (current, version) => alive && version === accountVersion() && state.match === current;
  const later = (fn, ms) => { const id = setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); };

  document.body.classList.add('is-viewer');
  setPageTitle(['盲评', { text: task.title, original: true }]);
  const modeSwitch = `<div class="seg arena-mode" role="group" aria-label="出题方式">
          <button data-a="mode" data-mode="random" aria-pressed="false" title="每一组都从范围内随机换题">随机换题</button>
          <button data-a="mode" data-mode="solo" aria-pressed="false" title="下一组仍然是这道题">只评本题</button>
        </div>`;
  // In the trial build the question card floats over the pair on wide screens (q-float in platform.css).
  root.innerHTML = `<div class="viewer arena${guided ? ' q-float' : ''}${task.category === '音乐' ? ' is-audio' : ''}">
    <header class="vbar">
      ${ctx.backLink('vback')}
      <div class="arena-heading"><b><span data-title data-i18n-ignore>${esc(task.title)}</span><span class="arena-scope" data-scope hidden></span></b><span data-round>正在准备</span></div>
      <div class="vtools">
        ${modeSwitch}
        <button class="vtool arena-pin" data-a="unpin" hidden></button>
        <span class="vdivider" aria-hidden="true"></span>
        <button class="vtool arena-prompt-open" data-a="prompt" aria-pressed="false" title="查看提示词">${icon('guide')}<span class="vtool-text">提示词</span></button>
        <div class="seg arena-layout" role="group" aria-label="对比布局">
          <button data-layout="a" aria-pressed="false" title="只看 A（1）" aria-label="只看作品 A">${layoutGlyph(13, 3)}</button>
          <button data-layout="ab" aria-pressed="true" title="并排（2）" aria-label="并排">${layoutGlyph(8, 8)}</button>
          <button data-layout="b" aria-pressed="false" title="只看 B（3）" aria-label="只看作品 B">${layoutGlyph(3, 13)}</button>
        </div>
        <a class="vtool" data-board href="#/leaderboard/${esc(task.id)}" title="这道题的榜单">${icon('rank')}<span class="vtool-text">榜单</span></a>
        <span class="vdivider" aria-hidden="true"></span>
        ${themeButton('vtool icon-only')}
        ${languageButton('vtool')}
      </div>
    </header>
    <div class="arena-mbar">
      <div class="arena-switch seg" role="group" aria-label="切换作品">
        <button data-a="side" data-side="a" aria-pressed="true"><span class="ab">A</span>作品<i data-dot="a"></i></button>
        <button data-a="side" data-side="b" aria-pressed="false"><span class="ab">B</span>作品<i data-dot="b"></i></button>
      </div>
      ${aigcLabel()}
      <button class="pane-close arena-mcontrols" data-a="controls" aria-pressed="false" hidden>${icon('menu')}</button>
      <button class="pane-close" data-a="reload" title="重新载入当前作品" aria-label="重新载入当前作品">${icon('reload')}</button>
    </div>
    <div class="vmain">
      <div class="stage arena-stage">${['a', 'b'].map((side) => `<section class="pane arena-pane" data-side="${side}">
        <button class="arena-rail" data-layout="ab" title="展开作品 ${side.toUpperCase()}"><span class="pane-letter">${side.toUpperCase()}</span><span class="arena-dot" data-rail-dot="${side}"></span><span class="arena-rail-text">展开作品 ${side.toUpperCase()}</span>${icon(side === 'a' ? 'next' : 'prev')}</button>
        <div class="arena-head" data-head="${side}"></div>
        <div class="pane-body" data-body="${side}"></div>
      </section>${side === 'a' ? `<div class="split-bar" role="separator" tabindex="0" aria-orientation="vertical" aria-label="调整作品 A、B 的宽度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50" title="拖动调整宽度，双击复位">
        <span class="split-read" aria-hidden="true"></span>
        <span class="split-grip"><button data-layout="b" title="收起 A，只看 B" aria-label="收起作品 A">${icon('prev')}</button><i></i><button data-layout="a" title="收起 B，只看 A" aria-label="收起作品 B">${icon('next')}</button></span>
      </div>` : ''}`).join('')}</div>
      <aside class="guide arena-prompt" aria-label="提示词"><div class="guide-in">
        <div class="guide-head"><div><p class="eyebrow">本题提示词</p><h2 data-prompt-title data-i18n-ignore>${esc(task.title)}</h2></div><button class="icon-btn" data-a="prompt" aria-label="收起提示词">${icon('close')}</button></div>
        <div class="arena-drawer-tools">${modeSwitch}<a class="vtool" data-board href="#/leaderboard/${esc(task.id)}" title="这道题的榜单" aria-label="这道题的榜单">${icon('rank')}</a>${themeButton('vtool icon-only')}${languageButton('vtool')}</div>
        <div data-prompt-body></div>
      </div></aside>
    </div>
    <footer class="vote-bar" data-bar tabindex="-1"></footer>
    <p class="sr" role="status" aria-live="polite" data-live></p>
  </div>`;
  const el = $('.arena', root);

  const letter = (side) => side.toUpperCase();
  // A skipped pair stays anonymous; only a vote unseals the names.
  const revealed = () => Boolean(state.result) && state.result.choice !== 'skip';
  const loader = (side, text) => `<div class="loader blind"><span class="loader-letter" aria-hidden="true">${letter(side)}</span><div class="spinner" aria-hidden="true"></div><span>${text}</span></div>`;
  // As in an exam hall, the name is sealed under a strip (糊名) until the vote, then unsealed.
  const sealStrip = (cls = '') => `<span class="arena-seal${cls}" aria-hidden="true">糊 名<small>投票后拆封</small></span>`;
  function blindHead(side) {
    const ready = state.ready[side];
    const text = ready ? '已就绪' : '载入中';
    return `<span class="pane-letter">${letter(side)}</span><span class="arena-who"><span class="sr">匿名作品</span>${sealStrip()}</span>${aigcLabel()}
      <span class="arena-dot${ready ? ' is-ready' : ''}" title="${text}" role="img" aria-label="${text}"></span>
      ${paneTools(side)}
      <button class="pane-close" data-a="reload" data-side="${side}" title="重新载入作品 ${letter(side)}" aria-label="重新载入作品 ${letter(side)}">${icon('reload')}</button>`;
  }
  function revealHead(side, unseal) {
    const work = state.result[side];
    if (!work) return `<span class="pane-letter">${letter(side)}</span><span class="arena-who">作品已下架</span>${paneTools(side)}`;
    const model = ctx.modelOf({ model: work.model, modelName: work.modelName, vendor: work.vendor });
    const chosen = state.result.choice === side;
    return `<span class="pane-letter">${letter(side)}</span>${brandMark(model, 'brand-mark sm')}
      <span class="arena-who revealed"><b data-i18n-ignore>${esc(work.modelName)}</b>${work.effort ? `<span class="badge" data-i18n-ignore>${esc(work.effort)}</span>` : ''}<small data-i18n-ignore>${esc(work.title)}</small></span>
      ${chosen ? '<span class="arena-pick-seal" title="你的选择"><span>所选</span></span>' : ''}
      ${reactionBar(`${task.id}/${work.id}`, { locked: work.status === 'questioned' })}
      ${paneTools(side)}
      ${ctx.inGallery(task.id, work.id) ? `<a class="pane-close" href="#/${esc(task.id)}/${esc(work.id)}" title="在展厅中打开" aria-label="在展厅中打开 ${esc(work.title)}">${icon('arrow')}</a>` : ''}
      ${unseal ? sealStrip(' is-leaving') : ''}`;
  }

  // Phones show one work at a time, so the result names both; a tap on a name shows that work.
  let unsealing = false;
  function revealRow(side) {
    const work = state.result[side];
    if (!work) return `<div class="reveal-row"><span class="reveal-side"><span class="pane-letter">${letter(side)}</span><span>作品已下架</span></span></div>`;
    const model = ctx.modelOf({ model: work.model, modelName: work.modelName, vendor: work.vendor });
    return `<div class="reveal-row"><button class="reveal-side" type="button" data-a="side" data-side="${side}" aria-pressed="${state.side === side}"><span class="pane-letter">${letter(side)}</span>${brandMark(model, 'brand-mark sm')}<b data-i18n-ignore>${esc(work.modelName)}</b>${work.effort ? `<span class="badge" data-i18n-ignore>${esc(work.effort)}</span>` : ''}${state.result.choice === side ? '<span class="arena-pick-seal"><span>所选</span></span>' : ''}</button>
      ${reactionBar(`${task.id}/${work.id}`, { locked: work.status === 'questioned' })}
      ${ctx.inGallery(task.id, work.id) ? `<a class="pane-close" href="#/${esc(task.id)}/${esc(work.id)}" title="在展厅中打开" aria-label="在展厅中打开 ${esc(work.title)}">${icon('arrow')}</a>` : ''}
      ${unsealing ? sealStrip(' is-leaving') : ''}</div>`;
  }

  const bothReady = () => Boolean(state.ready.a && state.ready.b);
  const viewMs = () => (state.match?.minViewSeconds ?? 5) * 1000;
  const skipMs = () => (state.match?.minSkipSeconds ?? 3) * 1000;
  const voteWait = () => (bothReady() ? hold.left('vote', viewMs()) : 0);
  const skipWait = () => (bothReady() ? hold.left('skip', skipMs()) : 0);
  const seconds = (ms) => Math.ceil(ms / 1000);
  const canVote = () => Boolean(state.match && !state.result && !state.held && bothReady() && voteWait() <= 0 && (!mobile() || (state.seen.a && state.seen.b)));
  // A pair that will not load can always be skipped; a loaded one only after its short look.
  const canSkip = () => Boolean(state.match && !state.result && !state.busy && skipWait() <= 0);
  // In the after order the overall pick waits on the page while the aspect is asked; both go in one vote.
  const aspectLast = () => Boolean(state.match?.aspect) && state.match.aspectOrder === 'after';
  // The answer button to mark: the one being sent or held for a check, or a kept overall pick on its way back.
  // An after-order vote leaves from the aspect question, so its sending mark is the aspect answer.
  function marked() {
    const sending = state.pendingPick ?? state.held;
    if (!aspectLast()) return sending;
    return state.step === 'aspect' ? (sending ? state.aspectPick : null) : sending ?? state.overallPick;
  }
  const live = (text) => { const node = $('[data-live]', el); if (node) node.textContent = text; };
  // A floating card folds to one line while a mouse is over the works, so turning a model is not blocked.
  // Not while a key has put focus on the card: folding would hide the focused control.
  const peeking = () => guided && task.category !== '音乐' && state.peek && !state.compact && !state.held && !state.needVerify && !mobile() && !$('[data-bar] :focus-visible', el);

  const stopGate = () => hold.stop();
  const resetGate = () => { readyController?.abort(); hold.reset(); shownStatus = ''; };
  // The local countdown measures visible time, and the server may hold the gate longer.
  function startGate(side) {
    const current = state.match, version = accountVersion();
    resetGate();
    if (!document.hidden && (viewMs() > 0 || skipMs() > 0)) hold.begin();
    if (viewMs() > 0) live(`${seconds(viewMs())} 秒后可以投票`);
    else if (canVote() && !state.busy) live('现在可以投票');
    const controller = new AbortController();
    readyController = controller;
    readyRequest = writeWithDeadline((signal) => api(`arena/matches/${current.id}/ready`, { method: 'POST', body: {}, signal }), { controller }).then((ready) => {
      if (!owns(current, version) || state.result || controller.signal.aborted) return;
      const serverNow = Date.parse(ready.serverNow);
      const after = (iso) => {
        const remaining = Date.parse(iso) - serverNow;
        return remaining > 0 ? performance.now() + remaining : 0;
      };
      hold.mark('vote', after(ready.voteAllowedAt));
      hold.mark('skip', after(ready.skipAllowedAt));
      if (!document.hidden && (voteWait() > 0 || skipWait() > 0)) hold.resume();
      syncGate();
    }).catch(() => { /* a vote sent too early is answered with match_not_ready and asks again */ })
      .finally(() => {
        if (readyController !== controller) return;
        readyController = null;
        readyRequest = null;
      });
    if (side) drawHeads([side]);
    drawBar();
  }
  function tickGate() {
    if (!state.match || state.result || !bothReady()) return stopGate();
    syncGate();
    if (voteWait() <= 0 && skipWait() <= 0) {
      stopGate();
      if (!state.busy && canVote()) live('现在可以投票');
    }
  }
  const onVisibility = () => {
    hold.touch();
    el.classList.toggle('is-away', document.hidden);
    if (document.hidden) {
      hold.stop();
      if (state.prefetch && !state.prefetch.settled) dropPrefetch();
    } else if (state.result) prefetch();
    else if (bothReady() && (voteWait() > 0 || skipWait() > 0)) hold.resume();
  };
  document.addEventListener('visibilitychange', onVisibility);

  const skipLabel = () => (skipWait() > 0 ? `${seconds(skipWait())} 秒后可跳过` : '跳过这一组');
  // Phones show one work at a time: the side still to be opened before a vote.
  const unseen = () => (mobile() && bothReady() && !state.held && !state.needVerify ? ['a', 'b'].find((side) => !state.seen[side]) : undefined);
  function status() {
    if (!state.match) return '正在抽取一组作品…';
    if (state.held) return '你的选择已保留，确认后立即提交';
    if (state.needVerify) return '需要完成人机验证才能提交这一票';
    if (state.pendingPick) return '正在提交选择…';
    if (!bothReady()) {
      const [first, second] = ['a', 'b'].filter((side) => !state.ready[side]).map(letter);
      if (state.slow) return second ? '两件作品载入较慢：可以继续等待，或跳过这一组' : `作品 ${first} 载入较慢：可以继续等待，或跳过这一组`;
      return second ? '两件作品正在载入' : `还在等作品 ${first} 载入`;
    }
    const missing = unseen();
    if (voteWait() > 0) return missing ? `${seconds(voteWait())} 秒后可投票，还没看过作品 ${letter(missing)}` : `先体验一下，${seconds(voteWait())} 秒后可以投票`;
    if (missing) return `还没看过作品 ${letter(missing)}，看过才能投票`;
    if (platform.user) {
      if (!guided) return '体验过两件作品后，选出你更认可的一件';
      if (aspectLast()) return state.step === 'aspect' ? `综合：${PICKS[state.overallPick]}` : '选完进入第 2 题，暂不提交';
      return state.step === 'aspect' ? '答完这题，还有一道综合题' : '选完即揭晓两边的模型';
    }
    return '选出你更认可的一件 · 未登录，只计入大众榜';
  }

  // Once a second only the words, the buttons and the line move; the bar is not rebuilt.
  function syncGate() {
    const bar = $('.vote-in:not(.is-result)', el);
    if (!bar) return;
    const text = status();
    const node = $('[data-status]', bar);
    if (node && shownStatus !== text) { shownStatus = text; node.textContent = text; }
    drawLook(bar);
    const disabled = !(canVote() && !state.busy);
    const mark = marked();
    $$('.vote-actions [data-vote]', bar).forEach((b) => {
      if (b.disabled !== disabled) b.disabled = disabled;
      b.classList.toggle('is-held', b.dataset.vote === mark);
    });
    $$('[data-a="repick"], [data-a="skip-aspect"]', bar).forEach((b) => { b.disabled = state.busy; });
    const skip = $('.vote-skip', bar);
    const label = skipLabel();
    const skipDisabled = !canSkip();
    if (skip && skip.disabled !== skipDisabled) skip.disabled = skipDisabled;
    if (skip && skip.dataset.label !== label) { skip.dataset.label = label; skip.textContent = label; }
    const line = $('[data-gate]', bar);
    if (line && voteWait() <= 0) line.classList.add('is-done');
  }

  // The way to the side still to be seen, right after the words that ask for it.
  function drawLook(bar) {
    const look = $('[data-look]', bar), side = unseen();
    if (!look) return;
    look.hidden = !side;
    if (!side || look.dataset.side === side) return;
    look.dataset.side = side;
    look.textContent = `看作品 ${letter(side)}`;
  }

  function drawBar() {
    const bar = $('[data-bar]', el);
    // A new card takes its own natural height at once: a fold or unfold still under way would clip it.
    stopPeekMotion();
    if (state.error) {
      bar.innerHTML = '';
      return;
    }
    if (state.result) {
      const { choice, counted, reason, countedFor } = state.result;
      const { win, tie, loss } = state.tally;
      const tally = state.pin && win + tie + loss ? `<span class="arena-tally"><span data-i18n-ignore>${esc(state.pin.name)}</span>：<span>${win + tie + loss} 组 · ${win} 胜 ${tie} 平 ${loss} 负</span>${state.place ? ` · <span>${state.place}</span>` : ''}</span>` : '';
      const verdict = counted ? (countedFor?.curated ? REASON.countedCurated : platform.user ? REASON.counted : REASON.anonymous) : REASON[reason] ?? '';
      const aspect = state.match?.aspect ? `<span><span>${esc(state.match.aspect.keyword)}</span> · <span>${state.aspectPick ? PICKS[state.aspectPick] : '跳过了'}</span></span>` : '';
      const compare = revealCompare(revealedWork('a'), revealedWork('b'), choice);
      bar.innerHTML = `<div class="vote-in is-result${compare ? ' has-compare' : ''}">
        ${compare}<div class="reveal-rows">${revealRow('a')}${revealRow('b')}</div>
        <p class="vote-verdict"><b>${VERDICT[choice === 'tie' && state.result.tieKind ? state.result.tieKind : choice]}</b>${aspect}${tally}<span><span>${verdict}</span>${counted && !platform.user ? ' <button class="link" data-auth="login">登录</button>' : ''}${state.result.examHint ? ' <span>· 通过资格考试后也计入精选榜</span> <a class="link" href="#/exam">去考试</a>' : ''} · ${sittingLink()}</span></p>
        <div class="vote-actions">${guided ? `<a class="btn" href="#/dimensions">${icon('rank')}维度图</a>` : `<a class="btn" href="#/leaderboard/${esc(task.id)}">${icon('rank')}查看榜单</a>`}<button class="btn primary" data-a="next">下一组<kbd>N</kbd></button></div>
      </div>`;
      unsealing = false;
      return;
    }
    const disabled = canVote() && !state.busy ? '' : ' disabled';
    const mark = marked();
    const held = (pick) => (mark === pick ? ' is-held' : '');
    const counting = voteWait() > 0;
    shownStatus = status();
    const gate = counting ? `<span class="vote-gate" data-gate style="--gate: ${viewMs()}ms; animation-delay: -${Math.round(hold.waited)}ms" aria-hidden="true"></span>` : '';
    // On the aspect question of the after order, the line recalls the overall pick and offers to change it.
    const repick = guided && aspectLast() && state.step === 'aspect' ? ` <span aria-hidden="true">·</span> <button class="link" type="button" data-a="repick"${state.busy ? ' disabled' : ''}>改选</button>` : '';
    const line = `<p class="vote-status"><span data-status>${shownStatus}</span>${repick} <button class="link" type="button" data-a="side" data-look hidden></button>${!platform.user && state.match ? ' <button class="link" data-auth="login">登录</button>' : ''}${state.needVerify ? ' <button class="link" data-a="verify">继续验证</button>' : ''}<span class="keys-note">移到投票栏即可用快捷键</span></p>`;
    const skip = `<button class="link vote-skip" data-vote="skip" data-label="${skipLabel()}"${canSkip() ? '' : ' disabled'}>${skipLabel()}</button>`;
    if (!guided) {
      bar.innerHTML = `<div class="vote-in">
        ${gate}
        ${line}
        <div class="vote-actions">
          <button class="btn vote${held('a')}" data-vote="a"${disabled}><kbd>A</kbd><span class="ab">A</span>更好</button>
          <button class="btn vote${held('tie')}" data-vote="tie"${disabled}><kbd>S</kbd>不分伯仲</button>
          <button class="btn vote${held('b')}" data-vote="b"${disabled}><span class="ab">B</span>更好<kbd>D</kbd></button>
        </div>
        ${skip}
      </div>`;
      drawLook(bar);
      return;
    }
    // The question arrives with its pair; until then only the answers show. Folded, the card keeps the
    // question and the status on one line, and the keys still answer. A held or unverified vote unfolds
    // it, because its status line says what to do next. Peeking folds it the same way while the pointer
    // is over the works, without remembering it.
    const aspect = state.match && state.step === 'aspect' ? state.match.aspect : null;
    const ask = state.match ? aspect ?? OVERALL : null;
    const folded = state.compact && !state.held && !state.needVerify;
    const steps = !state.match?.aspect ? '' : (Boolean(aspect) === aspectLast() ? '2 / 2' : '1 / 2');
    // A new question fades in; moving into the second question flashes the stem so voters notice the switch.
    const fresh = Boolean(ask) && ask.question !== shownAsk;
    const flash = Boolean(ask) && flashAsk && steps === '2 / 2';
    flashAsk = false;
    shownAsk = ask?.question ?? null;
    const toggle = `<button class="q-toggle" type="button" data-a="compact" aria-expanded="${!folded}">${folded ? '展开' : '收起'}<i aria-hidden="true"></i></button>`;
    const question = ask ? `<p class="q-text${flash ? ' is-flash' : fresh ? ' is-new' : ''}">${questionText(ask)}</p><p class="q-hint" id="arena-q-hint"${state.hint ? '' : ' hidden'}><span>看哪里：</span>${esc(ask.hint)}</p>` : '';
    const step = `<span class="q-step">${steps || '综合题'}</span>`;
    const head = !ask ? '' : folded ? step : `<div class="q-head">${stepList()}<span class="q-note">测试版，不计入榜单</span>${toggle}</div>${step}`;
    // The last question of the after order has no pair skip: its overall pick would be lost. 改选 leads back to it.
    const skipAspect = aspect ? `<button class="link" type="button" data-a="skip-aspect"${state.busy ? ' disabled' : ''}>${folded ? '跳过这题' : aspectLast() ? '看不出，跳过这题并揭晓' : '看不出，跳过这题'}</button>` : '';
    bar.innerHTML = `<div class="vote-in${ask ? ' vote-q' : ''}${folded ? ' is-compact' : ''}${ask && peeking() ? ' is-peek' : ''}">
      ${gate}
      ${head}${question}
      ${line}
      <div class="vote-actions${flash ? ' is-fresh' : ''}">
        <button class="btn vote${held('a')}" data-vote="a" aria-label="A 更好"${disabled}><kbd>A</kbd><span class="ab">A</span>更好</button>
        <button class="btn vote tie${held('good')}" data-vote="good"${disabled}><kbd>S</kbd>都很好</button>
        <button class="btn vote tie${held('bad')}" data-vote="bad"${disabled}><kbd>X</kbd>都不好</button>
        <button class="btn vote${held('b')}" data-vote="b" aria-label="B 更好"${disabled}><span class="ab">B</span>更好<kbd>D</kbd></button>
      </div>
      <p class="q-links">${skipAspect}${aspect && aspectLast() ? '' : skip}</p>
      ${folded ? toggle : ''}
    </div>`;
    drawLook(bar);
  }
  // Both questions of a pair, in the order they are asked: the answered one ticked, the current one in ink.
  function stepList() {
    if (!state.match.aspect) return '<span>综合题</span>';
    const order = aspectLast() ? ['overall', 'aspect'] : ['aspect', 'overall'], at = order.indexOf(state.step);
    return `<ol class="q-steps">${order.map((step, i) => `<li${i === at ? ' aria-current="step"' : i < at ? ' class="is-done"' : ''}>${i < at ? icon('check') : `<i>${i + 1}</i>`}<span>${step === 'aspect' ? '测评点' : '综合'}</span>${i === at && step === 'aspect' ? `<small>${esc(state.match.aspect.dimensionName)}</small>` : ''}</li>`).join('')}</ol>`;
  }
  // The keyword is dotted; it opens the hint on where to look.
  function questionText({ question, keyword }) {
    const at = keyword ? question.indexOf(keyword) : -1;
    if (at < 0) return esc(question);
    return `${esc(question.slice(0, at))}<button class="kw" type="button" data-a="hint" aria-expanded="${state.hint}" aria-controls="arena-q-hint" title="看哪里">${esc(keyword)}</button>${esc(question.slice(at + keyword.length))}`;
  }
  // The first of two questions only keeps its answer on the page and moves to the second; the second sends
  // both in one vote. Skipping the aspect question (pick null) skips only that question.
  function answer(pick) {
    if (state.busy || (pick !== null && !canVote())) return;
    const onAspect = state.step === 'aspect';
    if (!state.match?.aspect || onAspect === aspectLast()) {
      if (onAspect) state.aspectPick = pick;
      return vote(onAspect ? state.overallPick : pick);
    }
    const focused = $('[data-bar]', el).contains(document.activeElement);
    if (state.step === 'aspect') Object.assign(state, { aspectPick: pick, step: 'overall' });
    else Object.assign(state, { overallPick: pick, step: 'aspect' });
    state.hint = !state.compact;
    flashAsk = true;
    drawBar();
    if (focused) $('.vote-actions [data-vote]', el)?.focus({ preventScroll: true });
    live(`下一题：${(state.step === 'aspect' ? state.match.aspect : OVERALL).question}`);
  }
  // 改选: back to the overall question of the after order, its pick still marked.
  function repick() {
    if (state.busy || state.result || !aspectLast() || state.step !== 'aspect') return;
    const focused = $('[data-bar]', el).contains(document.activeElement);
    Object.assign(state, { step: 'overall', aspectPick: null, needVerify: null, hint: !state.compact });
    drawBar();
    if (focused) $(`.vote-actions [data-vote="${state.overallPick}"]`, el)?.focus({ preventScroll: true });
    live(`改选：${OVERALL.question}`);
  }
  function setCompact(compact) {
    Object.assign(state, { compact, hint: !compact });
    store.set(COMPACT, compact ? '1' : '0');
    drawBar();
    $('.vote-in', el)?.classList.add('is-flip');
    $('.q-toggle', el)?.focus({ preventScroll: true });
  }

  // A revealed side's work in the public catalog, where its recorded usage lives (looked up by id).
  const revealedWork = (side) => {
    const id = state.result?.[side]?.id;
    return id ? ctx.DATA.tasks.find((t) => t.id === task.id)?.results.find((r) => r.id === id) ?? null : null;
  };

  // Measured usage is asked for only once a vote has revealed the works (app.js loadMetrics lays it on
  // the catalog's works), with one read for the page. Every reveal before it lands waits on that read and
  // is redrawn if it is still the reveal on screen; once it has landed, reveals draw it straight away.
  let metricsRead = null, metricsIn = false, waiting = null;
  function askMetrics() {
    if (metricsIn || !ctx.loadMetrics || waiting === state.result) return;
    const result = waiting = state.result, match = state.match?.id;
    void (metricsRead ??= ctx.loadMetrics()).then(() => {
      metricsIn = true;
      if (!alive || state.match?.id !== match || !revealed() || !(revealedWork('a')?.usage || revealedWork('b')?.usage)) return;
      const focus = document.activeElement?.closest?.('[data-bar] [data-a]')?.dataset.a;
      drawHeads();
      drawBar();
      if (focus) $(`[data-bar] [data-a="${focus}"]`, el)?.focus({ preventScroll: true });
    });
  }

  function drawHeads(sides = ['a', 'b']) {
    // The strip comes off once, on the draw that first shows the names.
    const unseal = revealed() && !state.unsealed;
    unsealing ||= unseal;
    if (revealed()) { state.unsealed = true; askMetrics(); }
    for (const side of sides) {
      $(`[data-head="${side}"]`, el).innerHTML = revealed() ? revealHead(side, unseal) : blindHead(side);
      // Usage only after the vote: before it the page does not even know which works these are, and no
      // place for it exists. The line is added under a revealed name that has a record.
      $(`[data-side="${side}"].arena-pane .arena-usage-line`, el)?.remove();
      const line = revealed() ? revealUsage(revealedWork(side)) : '';
      if (line) $(`[data-head="${side}"]`, el).insertAdjacentHTML('afterend', line);
      $(`[data-side="${side}"].arena-pane`, el).classList.toggle('chosen', state.result?.choice === side);
      const dot = $(`[data-dot="${side}"]`, el);
      if (dot) dot.className = state.ready[side] ? 'is-ready' : '';
      $(`[data-rail-dot="${side}"]`, el).classList.toggle('is-ready', Boolean(state.ready[side]));
    }
    el.classList.toggle('is-revealed', revealed());
    $('[data-round]', el).textContent = state.match ? `第 ${state.round} 组 · ${revealed() ? '已揭晓' : '匿名'}` : '正在准备';
  }

  function drawSide() {
    el.dataset.side = state.side;
    $$('[data-a="side"]', el).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.side === state.side)));
    drawMobileControls();
  }

  // Each pane head carries its own controls toggle (once that work reports controls) and the
  // button that gives it the whole stage or hands the stage back.
  function paneTools(side) {
    const name = `作品 ${letter(side)}`;
    const shown = Boolean(state.controlsShown[side]);
    const full = layout() === side;
    const label = `${shown ? '收起' : '显示'}${name} 的控件`;
    const controls = state.controls[side]
      ? `<button class="pane-tool" data-a="controls" data-side="${side}" aria-pressed="${shown}" title="${label}" aria-label="${label}">${icon('menu')}<span>控件</span></button>`
      : '';
    const fit = full ? '恢复并排' : `只看${name}`;
    return `<span class="arena-tools" data-tools="${side}">${controls}<button class="pane-close arena-fit" data-layout="${full ? 'ab' : side}" title="${fit}" aria-label="${fit}">${icon(full ? 'split' : 'full')}</button></span>`;
  }

  function drawControls(side) {
    const tools = $(`[data-tools="${side}"]`, el);
    if (tools) tools.outerHTML = paneTools(side);
  }

  function drawMobileControls() {
    // Phones show one work at a time, so the switch row carries the toggle for the work on view.
    const phone = $('.arena-mcontrols', el);
    const label = `${state.controlsShown[state.side] ? '收起' : '显示'}作品 ${letter(state.side)} 的控件`;
    phone.hidden = !state.controls[state.side];
    phone.setAttribute('aria-pressed', String(Boolean(state.controlsShown[state.side])));
    phone.setAttribute('aria-label', label);
    phone.title = label;
  }

  const currentFrame = (side) => $(`[data-body="${side}"] iframe`, el);
  function syncControls(side) {
    const frame = currentFrame(side);
    if (frame) frame.contentWindow?.postMessage({ source: 'sp-arena', fold: !state.controlsShown[side] }, new URL(frame.src).origin);
  }

  // Desktop split: state.split is A's share of the stage; 0 and 1 collapse one side to a rail. The
  // collapsed frame keeps a full-size viewport out of sight, so the work neither reloads nor sees a sliver.
  const SNAP = 0.1;
  const layout = () => state.split === 1 ? 'a' : state.split === 0 ? 'b' : 'ab';
  let shownLayout;
  function drawSplit() {
    const bar = $('.split-bar', el);
    if (!bar) return;
    const stage = $('.arena-stage', el);
    const percent = Math.round(state.split * 100);
    stage.style.setProperty('--stage-w', `${stage.clientWidth}px`);
    stage.style.setProperty('--split', state.split);
    $('[data-side="a"].arena-pane', el).classList.toggle('is-collapsed', state.split === 0);
    $('[data-side="b"].arena-pane', el).classList.toggle('is-collapsed', state.split === 1);
    bar.setAttribute('aria-valuenow', String(percent));
    $('.split-read', bar).textContent = `A ${percent} · B ${100 - percent}`;
    $$('.arena-layout [data-layout]', el).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.layout === layout() && (layout() !== 'ab' || state.split === 0.5))));
    if (layout() !== shownLayout) {
      shownLayout = layout();
      if (shownLayout !== 'ab') postFrame(shownLayout === 'a' ? 'b' : 'a', { source: 'sp-arena-audio', pause: true });
      drawControls('a');
      drawControls('b');
    }
  }
  function remember() {
    if (state.split > 0 && state.split < 1) state.lastSplit = state.split;
  }
  const frameOrigin = (frame) => { try { return new URL(frame.src).origin; } catch { return ''; } };
  const postFrame = (side, message) => {
    const frame = currentFrame(side);
    const origin = frame && frameOrigin(frame);
    if (frame?.contentWindow && origin) frame.contentWindow.postMessage(message, origin);
  };
  const currentTheme = () => {
    const t = document.documentElement.dataset.theme;
    if (t === 'light' || t === 'dark') return t;
    return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  };
  const syncAudioTheme = (side) => {
    if (task.category === '音乐') postFrame(side, { source: 'sp-arena-theme', theme: currentTheme() });
  };
  const themeObserver = new MutationObserver(() => { if (task.category === '音乐') ['a', 'b'].forEach(syncAudioTheme); });
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  function setLayout(kind) {
    if (state.error) return;
    if (kind === 'ab') state.split = layout() === 'ab' ? 0.5 : state.lastSplit;
    else {
      remember();
      state.split = kind === 'a' ? 1 : 0;
    }
    drawSplit();
  }
  function setSplit(value) {
    const split = value < SNAP ? 0 : value > 1 - SNAP ? 1 : Math.abs(value - 0.5) < 0.02 ? 0.5 : Math.round(value * 1000) / 1000;
    if (split === state.split) return;
    state.split = split;
    drawSplit();
  }

  const onFold = (event) => {
    const isFold = event.data?.source === 'sp-fold' && event.data.count > 0;
    const isAudioPlay = event.data?.source === 'sp-audio' && event.data.playing === true;
    if (!isFold && !isAudioPlay) return;
    for (const side of ['a', 'b']) {
      const frame = currentFrame(side);
      if (!frame || event.source !== frame.contentWindow || event.origin !== frameOrigin(frame)) continue;
      if (isAudioPlay) {
        postFrame(side === 'a' ? 'b' : 'a', { source: 'sp-arena-audio', pause: true });
        break;
      }
      if (!state.controls[side]) {
        state.controls[side] = true;
        drawControls(side);
        if (state.side === side) drawMobileControls();
      }
      // A work can navigate inside its frame. Its replacement document still needs the fold state.
      syncControls(side);
      break;
    }
  };
  addEventListener('message', onFold);

  const update = () => { drawHeads(); drawBar(); drawSide(); keepFocus(); };

  function layer(src, side) {
    const node = document.createElement('div');
    node.className = 'arena-layer';
    node.innerHTML = `<iframe src="${esc(src)}" title="匿名作品 ${letter(side)}" sandbox="${SANDBOX}" allow="fullscreen; autoplay" allowfullscreen referrerpolicy="no-referrer"></iframe>
      ${loader(side, `作品 ${letter(side)} 正在载入`)}`;
    const iframe = $('iframe', node);
    frameLoads.set(side, watchFrameLoad(iframe, {
      onReady() {
        if (!alive || !node.isConnected || currentFrame(side) !== iframe) return;
        state.ready[side] = true;
        if (state.side === side) state.seen[side] = true;
        delete state.loadErrors[side];
        syncControls(side);
        syncAudioTheme(side);
        later(() => $('.loader', node)?.classList.add('gone'), 300);
        startB?.();
        if (bothReady() && !state.result) startGate(side);
        else { drawHeads([side]); syncGate(); }
      },
      onSlow() {
        if (!alive || !node.isConnected || currentFrame(side) !== iframe) return;
        state.loadErrors[side] = true;
        state.slow = true;
        $('.loader', node).innerHTML = `<span>作品 ${letter(side)} 尚未完成载入</span><span>可以重新载入这一侧，或继续等待。</span><button class="btn" data-a="reload" data-side="${side}">重新载入作品 ${letter(side)}</button>`;
        syncGate();
      },
    }));
    return node;
  }

  // A phone shows one work at a time, so A has the device to itself first: B starts when A is ready, after three
  // seconds, or as soon as B is opened.
  let startB = null;
  function frames() {
    frame('a');
    if (!mobile()) return frame('b');
    const { match } = state;
    $('[data-body="b"]', el).innerHTML = `<div class="arena-layer">${loader('b', '作品 B 正在载入')}</div>`;
    const start = startB = () => { if (startB === start && state.match === match) frame('b'); };
    later(start, 3000);
  }

  function frame(side) {
    if (side === 'b') startB = null;
    const body = $(`[data-body="${side}"]`, el);
    frameLoads.get(side)?.();
    resetGate();
    state.ready[side] = false;
    delete state.loadErrors[side];
    delete state.controls[side];
    body.replaceChildren(layer(state.match[side], side));
  }

  // The page follows the task on view: heading, prompt drawer, leaderboard link.
  let promptDrawn = false;
  function drawPrompt() {
    if (promptDrawn) return;
    $('[data-prompt-body]', el).innerHTML = `${referenceSheet(task.references, { key: task.id, credit: task.referenceCredit })}
        <pre class="arena-prompt-text">${linkReferences(task.prompt, task.references, task.id)}</pre>`;
    promptDrawn = true;
    $('.guide', el).scrollTop = 0;
  }

  function setTask(t) {
    task = t;
    el.classList.toggle('is-audio', t.category === '音乐');
    if (t.category === '音乐') state.peek = false;
    setPageTitle(['盲评', { text: t.title, original: true }]);
    $('[data-title]', el).textContent = t.title;
    $('[data-prompt-title]', el).textContent = t.title;
    $$('[data-board]', el).forEach((link) => { link.href = `#/leaderboard/${t.id}`; });
    if (promptDrawn && !state.prompt) $('[data-prompt-body]', el).replaceChildren();
    promptDrawn = false;
    if (state.prompt) drawPrompt();
  }

  function drawMode() {
    const tag = $('[data-scope]', el);
    tag.hidden = !state.random;
    tag.textContent = `随机 · ${state.scope.length === ctx.DATA.tasks.filter(isOpen).length ? '全部题目' : `${state.scope.length} 道题`}`;
    $$('.arena-mode, .arena-layout', el).forEach((group) => { group.hidden = Boolean(state.error); });
    for (const button of $$('.arena-mode [data-mode]', el)) {
      button.disabled = !state.match;
      button.setAttribute('aria-pressed', String((button.dataset.mode === 'random') === state.random));
    }
    const chip = $('[data-a="unpin"]', el);
    chip.hidden = !state.pin;
    chip.disabled = !state.match;
    chip.title = '退出固定模型，之后的组照常抽取';
    chip.innerHTML = state.pin ? `<span class="vtool-text">固定</span><b data-i18n-ignore>${esc(state.pin.name)}</b>${icon('close')}` : '';
  }

  function unpin() {
    setPin('');
    state.pin = null;
    state.done.clear();
    state.unavailable = false;
    dropPrefetch();
    drawMode();
    drawBar();
  }

  // The pinned model's place on the overall model board, refreshed after each counted pinned vote.
  async function place(pin) {
    const version = accountVersion();
    placeController?.abort();
    const controller = new AbortController();
    placeController = controller;
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const [board, { visibleBoardEntries }] = await Promise.all([api('leaderboard?by=model', { signal: controller.signal }), import('./leaderboard.js')]);
      // The place is the one the overall board shows the reader, which numbers only its visible rows.
      const rows = visibleBoardEntries(board, store.get('board-show-small-samples') === 'true').rows;
      const place = rows.findIndex((r) => r.key === pin.key) + 1;
      const row = rows[place - 1];
      if (!alive || version !== accountVersion() || state.pin !== pin || controller.signal.aborted) return;
      state.place = row ? `综合第 ${place} 名 · ${row.score} ±${row.interval}${row.provisional ? ' · 暂定' : ''}` : '尚未上榜';
      if (state.result) drawBar();
    } catch { /* the tally stands without a place */ }
    finally { clearTimeout(timer); if (placeController === controller) placeController = null; }
  }

  // The next task of a random round: any task in range the reader has not run out of, not the same one twice.
  function pickTask(previous, cooling) {
    const live = state.scope.filter((t) => isOpen(t) && inPin(t, state.pin) && !state.done.has(t.id) && !cooling.has(t.id));
    const fresh = live.filter((t) => t !== previous);
    const list = fresh.length ? fresh : live;
    return list[Math.floor(Math.random() * list.length)];
  }

  function setMode(random) {
    if (!state.match || state.error || state.random === random) return;
    state.random = random;
    if (random) arenaScope.set(state.scope.map((t) => t.id));
    dropPrefetch();
    history.replaceState(history.state, '', `#/arena/${random ? RANDOM : task.id}`);
    drawMode();
  }

  // A new pair brings a new task: say so, and point at the prompt, which the judgement rests on.
  const noteSwitch = () => note(`<span>这一组换成了</span><b data-i18n-ignore>${esc(task.title)}</b><button class="link" type="button" data-a="open-prompt">看提示词</button>`);
  function note(html) {
    $('.arena-switched', el)?.remove();
    const strip = document.createElement('div');
    strip.className = 'arena-switched';
    strip.setAttribute('role', 'status');
    strip.innerHTML = html;
    $('.arena-stage', el).append(strip);
    stackNotes();
    later(() => { strip.classList.add('is-gone'); later(() => strip.remove(), 600); }, 4500);
  }

  // Skipping moves on at once; the next pair then offers the reasons for a few seconds. Nothing is recorded
  // unless one is picked, and each skipped pair sends at most one reason.
  let skipReason = null;
  // Every strip still on the page, shown or on its way out, so leaving the page stops all their observers.
  const skipStrips = new Set();
  // The task note sits below the skip reasons while they show, and in its usual place otherwise. The strip
  // changes height when it is translated, wraps or says thanks, so the note follows its size.
  function stackNotes() {
    const note = $('.arena-switched', el);
    if (!note) return;
    const why = $('.arena-why:not(.is-gone)', el);
    note.style.top = why ? `${why.offsetTop + why.offsetHeight + 8}px` : '';
  }
  function askSkipReason(matchId) {
    const strip = document.createElement('div');
    strip.className = 'arena-why';
    strip.setAttribute('role', 'group');
    strip.setAttribute('aria-label', '上一组为什么跳过');
    strip.innerHTML = `<p class="arena-why-ask"><b>上一组为什么跳过？</b><small>可选，不影响计分</small></p>
      <span class="arena-why-picks">${Object.entries(SKIP_REASONS).map(([reason, text]) => `<button class="arena-why-pick" type="button" data-a="skip-reason" data-reason="${reason}">${text}</button>`).join('')}</span>
      <button class="arena-why-close" type="button" data-a="skip-reason-close" title="关闭" aria-label="关闭">${icon('close')}</button>`;
    const stage = $('.arena-stage', el);
    $$('.arena-why', stage).forEach((node) => node.remove());
    stage.append(strip);
    const current = skipReason = { matchId, strip, sent: false, timer: 0, version: accountVersion(), observer: new ResizeObserver(stackNotes) };
    current.observer.observe(strip);
    skipStrips.add(current);
    // The countdown stops while the strip is pointed at or focused, and starts over when it is left.
    const wait = () => { if (skipReason !== current) return; clearTimeout(current.timer); current.timer = setTimeout(() => { if (skipReason === current) dropSkipReason(); }, SKIP_REASON_MS); };
    const pause = () => clearTimeout(current.timer);
    strip.addEventListener('pointerenter', pause);
    strip.addEventListener('focusin', pause);
    strip.addEventListener('pointerleave', () => { if (!strip.contains(document.activeElement)) wait(); });
    strip.addEventListener('focusout', (e) => { if (!strip.contains(e.relatedTarget) && !strip.matches(':hover')) wait(); });
    wait();
  }
  function dropSkipReason(delay = 0) {
    const current = skipReason;
    if (!current) return;
    skipReason = null;
    clearTimeout(current.timer);
    const { strip } = current;
    const go = () => {
      current.observer.disconnect();
      skipStrips.delete(current);
      strip.classList.add('is-gone');
      stackNotes();
      later(() => strip.remove(), 400);
    };
    if (delay) later(go, delay); else go();
  }
  function clearSkipReasons() {
    skipStrips.forEach((item) => { clearTimeout(item.timer); item.observer.disconnect(); });
    skipStrips.clear();
    skipReason = null;
  }
  function sendSkipReason(button) {
    const current = skipReason;
    if (!current || current.sent || !current.strip.contains(button) || current.version !== accountVersion()) return;
    current.sent = true;
    const reason = button.dataset.reason;
    void api(`arena/matches/${current.matchId}/skip-reason`, { method: 'POST', body: { reason } }).catch(() => { /* optional: a lost reason is not worth a retry */ });
    current.strip.innerHTML = `<p class="arena-why-ask" role="status">${icon('check')}<b><span>已记下：</span><span>${SKIP_REASONS[reason]}</span></b><small>谢谢</small></p>`;
    dropSkipReason(1500);
  }

  // A message that stops the round stands once, over both sides; the works under it are unloaded.
  function showError(error) {
    state.error = error;
    state.controls = {};
    frameLoads.forEach((stop) => stop());
    frameLoads.clear();
    for (const body of $$('[data-body]', el)) body.replaceChildren();
    const { code } = error;
    const lobby = '<a class="btn" href="#/arena">返回盲评大厅</a>';
    const login = (cls = '') => (platform.user ? '' : `<button class="btn${cls}" data-auth="login">登录</button>`);
    let title = error.message, text = '', actions = '';
    if (code === 'guided-staff-only') {
      text = platform.user ? '当前账号不是管理员。换一个管理员账号登录后再试。' : '用管理员账号登录后即可试用。';
      actions = login(' primary') + lobby;
    } else if (code === 'policy') actions = `<button class="btn primary" data-a="retry-policy">重试加载</button>${lobby}`;
    else if (code === 'challenge-cancelled') {
      text = '确认你是真人后，就可以继续盲评。';
      actions = `<button class="btn primary" data-a="retry-pair">继续验证</button>${lobby}`;
    } else if (code === 'signed-out') {
      text = '登录后继续，或不登录重新抽一组。';
      actions = `${login(' primary')}<button class="btn" data-a="retry-pair">重新抽取</button>${lobby}`;
    } else if (!code || code === 'match-timeout' || error.status >= 500 || [408, 429].includes(error.status)) {
      text = '可以重新抽取，或返回盲评大厅。';
      actions = `<button class="btn primary" data-a="retry-pair">重新抽取</button>${lobby}`;
    } else {
      const others = ctx.DATA.tasks.filter((t) => t !== task && isOpen(t) && !state.done.has(t.id));
      const exhausted = code === 'exhausted';
      const unavailable = exhausted && state.random && state.unavailable;
      if (unavailable) title = '当前范围暂时没有可继续盲评的组合';
      else if (exhausted) title = state.random ? '这个范围里的组合你都评过了' : '这道题的组合你都评过了';
      text = unavailable ? '部分题目当前无法配对。换个范围继续，或稍后再来。' : exhausted ? `感谢你的每一次选择。${state.random ? '换个范围继续' : '换一道题继续'}，或去看看榜单的变化。` : '稍后再来，或者先去看看其他题目。';
      actions = `${others.slice(0, 3).map((t) => `<a class="btn" href="#/arena/${esc(t.id)}"><span data-i18n-ignore>${esc(t.title)}</span>${icon('right')}</a>`).join('')}<a class="btn primary" href="#/leaderboard${state.random ? '' : `/${esc(task.id)}`}">${icon('rank')}查看榜单</a>`;
    }
    $('.arena-cover', el)?.remove();
    const node = document.createElement('div');
    node.className = 'arena-cover';
    node.innerHTML = `<div class="board-empty arena-empty"><p class="board-empty-title">${esc(title)}</p>${text ? `<p>${text}</p>` : ''}<div class="board-empty-actions">${actions}</div></div>`;
    $('.arena-stage', el).append(node);
    $('[data-round]', el).textContent = '';
    drawMode();
    drawBar();
  }

  // The pair after one on `from`. Random rounds change task after the first pair; a task the reader has
  // run out of drops out of the range. A task whose pairs all hold a recently revealed work is passed over
  // while other tasks are left, then drawn from all the same (the server falls back without `avoidCooling`).
  async function draw(from, previous, random, pick, signal, turnstileToken) {
    const cooling = new Set();
    let avoid = random;
    let t = from;
    for (;;) {
      signal.throwIfAborted();
      if (pick) {
        t = pickTask(from, cooling);
        if (!t && avoid && cooling.size) {
          avoid = false;
          cooling.clear();
          t = pickTask(from, cooling);
        }
        if (!t) throw Object.assign(new Error('这个范围里的组合你都评过了'), { code: 'exhausted' });
      }
      // A token is good for one request.
      const token = turnstileToken;
      turnstileToken = undefined;
      try {
        const match = await api('arena/matches', { method: 'POST', signal, body: { task: t.id, previous: t === from ? previous : undefined, avoidCooling: avoid || undefined, pin: state.pin?.key, ...(guided ? { guided: true } : {}), ...(token ? { turnstileToken: token } : {}) } });
        signal.throwIfAborted();
        return { task: t, match };
      } catch (error) {
        signal.throwIfAborted();
        if (!random || !['exhausted', 'insufficient', 'cooling', 'pinned-absent'].includes(error.code)) throw error;
        if (error.code === 'cooling') cooling.add(t.id);
        else {
          if (error.code !== 'exhausted') state.unavailable = true;
          state.done.add(t.id);
        }
        pick = true;
      }
    }
  }

  // Fetch only the next pair's addresses. Its works start when the reader moves on,
  // after the current frames have been removed; hidden works can keep rendering.
  function prefetch() {
    if (!alive || owner !== accountVersion() || document.hidden || state.prefetch || state.error || !state.match) return;
    const ahead = loadPair((signal) => draw(task, state.match.id, state.random, state.random, signal));
    ahead.promise = ahead.promise.then((drawn) => {
      Object.assign(ahead, drawn, { settled: true });
    }, (error) => { ahead.error = error; ahead.settled = true; });
    state.prefetch = ahead;
  }

  function dropPrefetch() {
    state.prefetch?.cancel();
    state.prefetch = null;
  }

  // A prompt to prove one is human. `submit(token)` sends the request again with the token; its errors the
  // sheet understands (a refused or unreachable check) stay inside it, any other ends it with `{ error }`.
  // Resolves `{ value }`, `{ error }`, or null when it was closed without finishing.
  function askHuman({ challenge, submit, confirmationDelay = 600 }) {
    return new Promise((resolve) => {
      let widget = null, done = false, pending = false, closed = false;
      const reason = CHALLENGE[challenge?.reason] ? challenge.reason : 'rapid_choices';
      const sheet = openDialog({
        title: '确认一下，你是真人',
        className: 'challenge-sheet',
        body: `<p class="sheet-text">${CHALLENGE[reason]}${reason === 'guest_interval' && !platform.user ? ' <button class="link" type="button" data-auth="login">登录</button>' : ''}</p>
          <div class="challenge-widget" data-widget></div>
          <p class="challenge-status" role="status" data-status></p>
          <div class="sheet-actions"><a class="btn" href="#/arena" data-sheet-close>返回盲评大厅</a><button class="btn primary" type="button" data-retry hidden>重试</button></div>`,
        onClose: () => { closed = true; widget?.remove(); if (!done) resolve(null); },
      });
      humanSheet = sheet;
      const status = $('[data-status]', sheet.el), retry = $('[data-retry]', sheet.el);
      const say = (text, problem = false) => { status.textContent = text; status.classList.toggle('is-error', problem); };
      const again = (text) => { say(text, true); retry.hidden = false; };
      async function go() {
        if (pending || closed || !widget?.token) return;
        pending = true;
        say('正在确认…');
        try {
          const value = await submit(widget.token);
          if (closed) return;
          done = true;
          if (confirmationDelay > 0) {
            status.innerHTML = `${icon('check')}已确认`;
            status.classList.remove('is-error');
            await new Promise((r) => setTimeout(r, confirmationDelay));
          }
          resolve({ value });
          sheet.close();
        } catch (error) {
          pending = false;
          if (closed) return;
          if (error.code === 'turnstile_failed' || error.code === 'turnstile_required') { say('验证没有通过，请再试一次。', true); widget.reset(); }
          else if (error.code === 'turnstile_unavailable') { again('验证服务暂时不可用，请稍后再试。'); }
          else if (error.status === 0) { again('网络连接中断，请检查后重试。'); }
          else { done = true; resolve({ error }); sheet.close(); }
        }
      }
      retry.addEventListener('click', () => { retry.hidden = true; say(''); if (widget) widget.reset(); else mount(); });
      function mount() {
        if (!challenge?.siteKey) { say('人机验证无法显示，请刷新页面后重试。', true); return; }
        loadTurnstile().then(() => {
          if (closed) return;
          widget = mountTurnstile($('[data-widget]', sheet.el), challenge.siteKey, (message) => {
            if (message) say(message, !message.includes('过期'));
            else if (widget?.token) void go();
            else say('');
          }, challenge.action);
        }).catch((error) => again(error.message));
      }
      mount();
    });
  }
  let humanSheet = null, entryToken = '';

  async function next() {
    if (!alive || state.busy || state.error) return;
    if (guided && !isStaff()) return showError(Object.assign(new Error('引导式盲评测试版只对管理员开放'), { code: 'guided-staff-only' }));
    state.busy = true;
    $('.arena-cover', el)?.remove();
    const generation = ++drawGeneration;
    frameLoads.forEach((stop) => stop());
    frameLoads.clear();
    resetGate();
    const previous = state.match?.id;
    const skipped = state.result?.choice === 'skip' ? previous : null;
    const earlier = task;
    const ahead = state.prefetch;
    const prefetched = Boolean(ahead?.match);
    state.prefetch = null;
    $('.arena-switched', el)?.remove();
    // Every pair starts side by side at an even split, so the last pair's layout favours neither.
    Object.assign(state, { match: null, result: null, unsealed: false, ready: {}, loadErrors: {}, seen: {}, controls: {}, controlsShown: {}, split: 0.5, lastSplit: 0.5, side: 'a', slow: false, held: null, needVerify: null, step: 'overall', aspectPick: null, overallPick: null });
    dropSkipReason();
    if (!prefetched) {
      drawMode();
      drawSplit();
      for (const body of $$('[data-body]', el)) {
        body.innerHTML = `<div class="arena-layer">${loader(body.dataset.body, '正在抽取一组作品')}</div>`;
      }
      update();
    }
    try {
      let challenge = null;
      if (ahead && !prefetched) {
        const settled = ahead.settled;
        activeDraw = ahead;
        await ahead.promise;
        if (ahead.error?.code === 'turnstile_required') challenge = ahead.error.data?.challenge ?? {};
        else if (!settled && ahead.error) throw ahead.error;
      }
      if (!alive || generation !== drawGeneration) return;
      const attempt = (token) => loadPair((signal) => draw(earlier, previous, state.random, state.random && state.round > 0, signal, token));
      let drawn = ahead?.match ? ahead : null;
      if (!drawn && !challenge) {
        activeDraw = attempt(entryToken);
        entryToken = '';
        try { drawn = await activeDraw.promise; } catch (error) {
          if (error.code !== 'turnstile_required') throw error;
          challenge = error.data?.challenge ?? {};
        }
      }
      if (!alive || generation !== drawGeneration) return;
      if (!drawn) {
        // The next pair waits for a person's check; the works stay unloaded and the choice of task stays open.
        for (const body of $$('[data-body]', el)) body.innerHTML = `<div class="arena-layer">${loader(body.dataset.body, '完成人机验证后继续')}</div>`;
        const version = accountVersion();
        activeDraw = { cancel: () => humanSheet?.close() };
        const answer = await askHuman({ challenge, submit: (token) => {
          if (!alive || version !== accountVersion() || generation !== drawGeneration) throw new DOMException('Pair cancelled', 'AbortError');
          activeDraw = attempt(token); return activeDraw.promise;
        } });
        humanSheet = null;
        if (!alive || generation !== drawGeneration) return;
        if (answer?.error) throw answer.error;
        if (!answer) throw Object.assign(new Error('完成人机验证才能继续盲评'), { code: 'challenge-cancelled' });
        drawn = answer.value;
      }
      if (drawn.task !== task) setTask(drawn.task);
      state.match = drawn.match;
      Object.assign(state, { step: state.match.aspect && !aspectLast() ? 'aspect' : 'overall', hint: !state.compact });
      if (skipped) askSkipReason(skipped);
      if (state.round > 0 && task !== earlier) noteSwitch();
      state.round++;
      frames();
    } catch (error) {
      if (!alive || generation !== drawGeneration || error.name === 'AbortError') return;
      state.busy = false;
      return showError(error);
    } finally {
      if (generation === drawGeneration) activeDraw = null;
    }
    state.busy = false;
    if (prefetched) drawSplit();
    drawMode();
    update();
  }

  // What a vote leaves behind once the server has taken it.
  function accept(result, choice) {
    state.result = result;
    stopGate();
    if (result.counted) {
      platform.totals.votes++;
      if (platform.me) platform.me.votes++;
    }
    if (choice !== 'skip') rounds().push({ task, choice: result.tieKind ?? choice, aspect: state.match.aspect && { keyword: state.match.aspect.keyword, pick: state.aspectPick }, a: result.a, b: result.b });
    // A member who has not passed the test is told once per tab that curated questions would count them too.
    if (result.counted && choice !== 'skip' && !result.countedFor?.curated && result.curatedEligible === false && levelOf() === 0
      && curatedKnown()?.taskIds.has(task.id) && !curatedHinted) {
      curatedHinted = true;
      result.examHint = true;
    }
    const side = result.pinned;
    if (state.pin && side && choice !== 'skip') {
      state.tally[choice === 'tie' ? 'tie' : choice === side ? 'win' : 'loss']++;
      if (result.counted) place(state.pin);
    }
  }
  // A pick is a, b, good, bad or skip: 都很好 and 都不好 are ties that say which kind. The aspect answer rides along.
  const tieOf = (pick) => (pick === 'good' || pick === 'bad' ? { choice: 'tie', tieKind: pick } : { choice: pick });
  function postVote(match, pick, turnstileToken) {
    const version = accountVersion();
    voteController?.abort();
    const controller = new AbortController();
    voteController = controller;
    const body = { ...tieOf(pick),
      ...(match.aspect && state.aspectPick && pick !== 'skip' ? { aspect: { id: match.aspect.id, ...tieOf(state.aspectPick) } } : {}),
      ...(turnstileToken ? { turnstileToken } : {}) };
    // A vote can be picked before a slow ready write returns. Send it after
    // that write, using the same deadline for both the wait and vote confirmation.
    const pendingReady = pick !== 'skip' ? readyRequest : null;
    return writeWithDeadline(async (signal) => {
      if (pendingReady) await pendingReady;
      signal.throwIfAborted();
      if (!owns(match, version)) throw new DOMException('Vote cancelled', 'AbortError');
      return api(`arena/matches/${match.id}/vote`, { method: 'POST', body, signal });
    }, { controller }).finally(() => { if (voteController === controller) voteController = null; });
  }

  function finishVote() {
    state.busy = false;
    // A skipped pair has nothing to reveal: go straight on, and ask why over the next one.
    if (state.result?.choice === 'skip') return next();
    if (state.result) {
      update();
      prefetch();
    } else drawBar();
  }

  function failedVote(error) {
    if (error.code === 'match_decided') {
      toast('这一组已提交，正在载入下一组。');
      state.busy = false;
      return next();
    }
    toast(error.name === 'TimeoutError' ? '提交结果未确认，请重试或跳过。已提交的选择不会更改。' : error.message);
    if (error.status === 404) { state.busy = false; return next(); }
    finishVote();
  }

  // The server asks for a check on this vote. The pick is kept and sent again once the person is confirmed.
  async function verifyVote(choice, challenge) {
    const current = state.match, version = accountVersion();
    state.busy = true;
    state.held = choice;
    state.needVerify = null;
    update();
    const answer = await askHuman({ challenge, confirmationDelay: 0, submit: (token) => {
      if (!owns(current, version)) throw new DOMException('Vote cancelled', 'AbortError');
      return postVote(current, choice, token);
    } });
    if (!owns(current, version)) return;
    humanSheet = null;
    state.held = null;
    if (answer?.value) { accept(answer.value, tieOf(choice).choice); return finishVote(); }
    if (answer?.error) return failedVote(answer.error);
    voteController?.abort();
    state.needVerify = { choice, challenge };
    finishVote();
  }

  async function vote(choice) {
    if (!alive || state.busy || state.result || !state.match || (choice === 'skip' ? !canSkip() : !canVote())) return;
    const current = state.match, version = accountVersion();
    const neededVerification = state.needVerify;
    state.busy = true;
    state.pendingPick = choice;
    state.needVerify = null;
    if (neededVerification) drawBar();
    else syncGate();
    live(status());
    try {
      const result = await postVote(current, choice);
      if (!owns(current, version)) return;
      state.pendingPick = null;
      live('');
      accept(result, tieOf(choice).choice);
    } catch (error) {
      if (!owns(current, version)) return;
      state.pendingPick = null;
      live('');
      if (error.code === 'turnstile_required') return verifyVote(choice, error.data?.challenge);
      if (error.code === 'match_not_ready') {
        // The server never saw this pair become ready: tell it again and restart any hold.
        state.busy = false;
        if (bothReady()) startGate();
        else update();
        return;
      }
      if (error.code === 'vote_too_early') {
        const wait = Math.max(1, error.retryAfter || 1) * 1000;
        hold.mark('vote', performance.now() + wait);
        hold.mark('skip', performance.now() + wait);
        if (!document.hidden) hold.resume();
        state.busy = false;
        update();
        toast('请再多看一会儿再投票');
        return;
      }
      if (error.status === 404) {
        // The session ran out during this pair: after signing in again the same pick is sent once more.
        const resumed = await resumeSession();
        if (!owns(current, version)) return;
        if (resumed) { state.busy = false; return vote(choice); }
        if (resumed === false) { toast('登录已过期，重新登录后继续，内容已保留。'); return finishVote(); }
      }
      return failedVote(error);
    }
    finishVote();
  }

  function togglePrompt(force) {
    state.prompt = force ?? !state.prompt;
    if (state.prompt) drawPrompt();
    el.classList.toggle('guide-open', state.prompt);
    $$('[data-a="prompt"]', el).forEach((b) => b.setAttribute('aria-pressed', String(state.prompt)));
  }

  el.addEventListener('click', (e) => {
    // Folded on a wide screen, the floating card is one line; a click anywhere on it opens it again.
    if (!mobile() && e.target.closest('.vote-in.is-compact') && !e.target.closest('[data-a="repick"]')) return setCompact(false);
    if (e.target.closest('[data-sitting]')) return openSitting(ctx);
    const voteButton = e.target.closest('[data-vote]');
    // The second click of a double click would answer the question that has just come up in the same place.
    if (voteButton && e.detail > 1) return;
    if (voteButton && !voteButton.disabled) return voteButton.dataset.vote === 'skip' ? vote('skip') : answer(voteButton.dataset.vote);
    const layoutButton = e.target.closest('[data-layout]');
    if (layoutButton) return setLayout(layoutButton.dataset.layout);
    const action = e.target.closest('[data-a]');
    if (!action) return;
    const kind = action.dataset.a;
    if (kind === 'next') next();
    else if (kind === 'retry-policy' && state.error) { state.error = null; void start(); }
    else if (kind === 'skip-aspect' && !action.disabled) answer(null);
    else if (kind === 'repick' && !action.disabled) repick();
    else if (kind === 'skip-reason' && !action.disabled) sendSkipReason(action);
    else if (kind === 'skip-reason-close') dropSkipReason();
    else if (kind === 'hint') {
      state.hint = !state.hint;
      action.setAttribute('aria-expanded', String(state.hint));
      $('#arena-q-hint', el).hidden = !state.hint;
    }
    else if (kind === 'compact') setCompact(action.getAttribute('aria-expanded') === 'true');
    else if (kind === 'retry-pair' && state.error) { state.error = null; next(); }
    else if (kind === 'verify' && state.needVerify && !state.busy) void verifyVote(state.needVerify.choice, state.needVerify.challenge);
    else if (kind === 'prompt') togglePrompt();
    else if (kind === 'open-prompt') togglePrompt(true);
    else if (kind === 'mode') setMode(action.dataset.mode === 'random');
    else if (kind === 'unpin') unpin();
    else if (kind === 'controls') {
      const side = action.dataset.side ?? state.side;
      state.controlsShown[side] = !state.controlsShown[side];
      syncControls(side);
      drawControls(side);
      if (state.side === side) drawMobileControls();
    }
    else if (kind === 'reload' && state.match && !revealed()) {
      const side = action.dataset.side ?? state.side;
      frame(side);
      drawHeads([side]);
      drawBar();
      if (state.side === side) drawMobileControls();
    }
    else if (kind === 'side') {
      const couldVote = canVote();
      state.side = action.dataset.side;
      postFrame(state.side === 'a' ? 'b' : 'a', { source: 'sp-arena-audio', pause: true });
      if (state.ready[state.side]) state.seen[state.side] = true;
      startB?.();
      drawSide();
      syncGate();
      if (!couldVote && canVote() && !state.busy) live('现在可以投票');
    }
  });
  const onKey = (e) => {
    // Keys belong to a dialog or the reference viewer while either is open.
    if (e.repeat || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.target.matches('input, textarea, select') || $('dialog[open], .auth-overlay') || !$('#lightbox').hidden) return;
    const key = e.key.toLowerCase();
    const picks = guided ? { a: 'a', s: 'good', x: 'bad', d: 'b' } : { a: 'a', s: 'tie', d: 'b' };
    if (picks[key]) {
      if (state.match && !state.result && bothReady() && voteWait() > 0) {
        // Too early: no vote and no message, only a blink of the count.
        const node = $('[data-status]', el);
        node?.classList.remove('is-flash');
        void node?.offsetWidth;
        node?.classList.add('is-flash');
        e.preventDefault();
        return;
      }
      if (!canVote() || state.busy) return;
      answer(picks[key]);
    } else if (key === 'n' && state.result) next();
    else if (['1', '2', '3'].includes(key) && !mobile() && !e.target.closest('.split-bar')) setLayout({ 1: 'a', 2: 'ab', 3: 'b' }[key]);
    else if (key === 'escape' && state.prompt) togglePrompt(false);
    else return;
    e.preventDefault();
  };
  document.addEventListener('keydown', onKey);
  const card = $('[data-bar]', el);
  const stopFrameKeys = watchFrameKeys(el, card);
  // Hovering looks like the picked answer, so a new question starts without it until the pointer moves.
  card.addEventListener('pointermove', () => $('.vote-actions.is-fresh', card)?.classList.remove('is-fresh'));
  el.addEventListener('animationend', (e) => { if (e.target.matches('.arena-seal.is-leaving')) e.target.remove(); });
  // Keyboard focus on the card survives its redraws: on 下一组 after a vote, on the card itself otherwise.
  let keyed = false;
  el.addEventListener('focusin', (e) => { keyed = card.contains(e.target) && e.target.matches(':focus-visible'); });
  el.addEventListener('pointerdown', () => { keyed = false; });
  function keepFocus() {
    if (keyed && (document.activeElement === card || !card.contains(document.activeElement))) ($('[data-a="next"]', card) ?? card).focus({ preventScroll: true });
  }
  const onResize = () => {
    stopPeekMotion();
    syncGate();
    drawSplit();
  };

  // Dragging the divider: the bar captures the pointer, and a shield over both frames keeps their
  // documents from swallowing the moves.
  const bar = $('.split-bar', el);
  bar.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button')) return;
    e.preventDefault();
    const stage = $('.arena-stage', el);
    const box = stage.getBoundingClientRect();
    bar.setPointerCapture(e.pointerId);
    stage.classList.add('is-dragging');
    const move = (ev) => setSplit((ev.clientX - box.left) / box.width);
    const end = () => {
      stage.classList.remove('is-dragging');
      bar.removeEventListener('pointermove', move);
      bar.removeEventListener('pointerup', end);
      bar.removeEventListener('pointercancel', end);
      remember();
    };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', end);
    bar.addEventListener('pointercancel', end);
  });
  bar.addEventListener('dblclick', (e) => {
    if (e.target.closest('button')) return;
    state.lastSplit = 0.5;
    setSplit(0.5);
  });
  bar.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 0.1 : 0.05;
    if (e.key === 'ArrowLeft') setSplit(state.split - step);
    else if (e.key === 'ArrowRight') setSplit(state.split + step);
    else if (e.key === 'Home' || e.key === 'End') setSplit(e.key === 'Home' ? 0 : 1);
    else return;
    e.preventDefault();
    remember();
  });
  addEventListener('resize', onResize);

  // Frames keep their own pointer events, so the peek listens on the stage that holds them. Both ways wait a
  // little, folding a bit longer: a pointer that only crosses the works or the folded line changes nothing.
  const PEEK_FOLD_MS = 150, PEEK_OPEN_MS = 50;
  let peekTimer = 0;
  const queuePeek = (peek, ms) => {
    clearTimeout(peekTimer);
    peekTimer = setTimeout(() => setPeek(peek), ms);
  };
  const setPeek = (peek) => {
    clearTimeout(peekTimer);
    if (state.peek === peek) return;
    state.peek = peek;
    applyPeek();
  };
  // Puts the card in the shape the peek asks for. It grows or shrinks from its bottom edge (the bar keeps its
  // content at the bottom) while its new face fades in, so the status line stays put and the answers rise above
  // it. A change caught mid-way starts from the height on screen. Reduced motion switches at once.
  function applyPeek() {
    const bar = $('[data-bar]', el), card = $('.vote-in.vote-q', bar);
    if (!card || card.classList.contains('is-peek') === peeking()) return;
    const from = bar.getBoundingClientRect().height;
    stopPeekMotion();
    card.classList.toggle('is-peek', peeking());
    if (reducedMotion()) return;
    const to = bar.getBoundingClientRect().height;
    const easing = getComputedStyle(el).getPropertyValue('--ease').trim() || 'ease-out';
    if (Math.abs(from - to) >= 1) track(bar.animate([{ height: `${from}px` }, { height: `${to}px` }], { id: 'peek', duration: 200, easing }));
    track(card.animate([{ opacity: 0 }, { opacity: 1 }], { id: 'peek', duration: 160, easing: 'ease-out' }));
  }
  // Each animation is held until it ends, so it can be stopped even after its card has been replaced.
  function track(animation) {
    peekMotion.add(animation);
    animation.finished.then(() => peekMotion.delete(animation), () => peekMotion.delete(animation));
  }
  function stopPeekMotion() {
    peekMotion.forEach((animation) => animation.cancel());
    peekMotion.clear();
  }
  // Focus that a key brings into a folded card opens it. A mouse focusing a button on its way to a click
  // changes nothing, so the click lands where it was aimed (for instance on 收起).
  function openOnKeyFocus(event) {
    if (event.target.matches?.(':focus-visible') && $('.vote-in.is-peek', el)) applyPeek();
  }
  const stage = $('.arena-stage', el);
  if (guided) {
    stage.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && task.category !== '音乐') queuePeek(true, PEEK_FOLD_MS); });
    stage.addEventListener('pointerleave', () => queuePeek(false, PEEK_OPEN_MS));
    $('[data-bar]', el).addEventListener('focusin', openOnKeyFocus);
  }

  // Someone not signed in is counted too, in the public rankings. Say so once a session, before the first
  // pair is drawn; when the server wants a first check, it sits in the same sheet so it is asked only once.
  let notice = null;
  async function countNotice() {
    const version = accountVersion(), controller = new AbortController();
    policyController?.abort();
    policyController = controller;
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 15000);
    let policy;
    try { policy = await api('arena/policy', { signal: controller.signal }); }
    catch (error) { if (timedOut) throw new Error('连接超时，请重试。'); throw error; }
    finally { clearTimeout(timer); if (policyController === controller) policyController = null; }
    if (!alive || version !== accountVersion() || controller.signal.aborted) return null;
    // A missing policy must not turn a required human check into direct entry.
    if (typeof policy?.challenge?.required !== 'boolean' || (policy.challenge.required && !policy.challenge.siteKey)) throw new Error('人机验证暂时失败，请稍候重试。');
    const check = policy?.challenge?.required && policy.challenge.siteKey ? policy.challenge : null;
    return new Promise((resolve) => {
      let answer = 'try', widget = null, token = '';
      notice = openDialog({
        title: '开始盲评',
        className: 'arena-login-sheet',
        body: `<p class="sheet-text">未登录也可以计票。区别在于计入哪张榜。</p>
          <ul class="vote-ways">
            <li class="is-try"><span class="vote-way-mark" aria-hidden="true"><span>大众</span></span>
              <span><b>未登录</b><small>选择计入大众榜；开始前和之后每 5 组确认一次真人</small></span></li>
            <li class="is-count"><span class="vote-way-mark" aria-hidden="true"><span>精选题</span></span>
              <span><b>登录并通过资格考试</b><small>选择同时计入精选榜</small></span></li>
          </ul>
          ${check ? '<div class="challenge-widget" data-widget></div><p class="challenge-status" role="status" data-status></p>' : ''}
          <div class="sheet-actions"><button class="btn" type="button" data-start${check ? ' disabled' : ''}>直接开始</button><button class="btn primary" type="button" data-count>登录${icon('right')}</button></div>
          ${check ? '<p class="vote-ways-foot" data-start-note>完成验证后可以开始</p>' : ''}
          <p class="vote-ways-foot">还没有账号？<button class="link en-gap" type="button" data-register>注册</button></p>`,
        onClose: () => { widget?.remove(); notice = null; entryToken = token; resolve({ answer }); },
      });
      if (check) {
        const start = $('[data-start]', notice.el), note = $('[data-start-note]', notice.el), line = $('[data-status]', notice.el);
        loadTurnstile().then(() => {
          if (!notice) return;
          widget = mountTurnstile($('[data-widget]', notice.el), check.siteKey, (message) => {
            line.textContent = message;
            token = widget?.token ?? '';
            start.disabled = !token;
            note.hidden = Boolean(token);
          }, check.action);
        }).catch((error) => { line.textContent = error.message; });
      }
      notice.el.addEventListener('click', (e) => {
        const pick = e.target.closest('[data-count], [data-register], [data-start]');
        if (!pick) return;
        answer = pick.matches('[data-count]') ? 'count' : pick.matches('[data-register]') ? 'register' : 'try';
        notice.close();
      });
    });
  }

  let alive = true, starting = false;
  async function start() {
    const version = accountVersion();
    let seen = false;
    try { seen = sessionStorage.getItem(NOTICE) === '1'; } catch { /* private mode */ }
    $('.arena-cover', el)?.remove();
    // The trial asks for an administrator's account instead.
    if (platform.available && !platform.user && !seen && !guided) {
      starting = true;
      try {
        let selection;
        try { selection = await countNotice(); } catch (error) {
          if (alive && version === accountVersion() && error.name !== 'AbortError') showError(Object.assign(new Error(error.message), { code: 'policy' }));
          return;
        }
        if (!selection || !alive || version !== accountVersion()) return;
        try { sessionStorage.setItem(NOTICE, '1'); } catch { /* private mode */ }
        const { answer } = selection;
        if (answer === 'count') await requireUser('登录后，这一轮的选择会同时计入精选榜。');
        if (answer === 'register') await openAuth({ mode: 'register' });
      } finally { starting = false; }
    }
    if (alive) next();
  }

  // The pair on view belongs to the account that drew it. A reveal stays until the reader moves on. Anything
  // else is dropped: whoever is signed in now gets a new pair, once the sign-in sheet is out of the way.
  let guest = !platform.user;
  function changeAccount() {
    const arrived = guest && Boolean(platform.user);
    guest = !platform.user;
    owner = accountVersion();
    drawGeneration++;
    activeDraw?.cancel();
    activeDraw = null;
    policyController?.abort();
    placeController?.abort();
    voteController?.abort();
    humanSheet?.close();
    notice?.close();
    humanSheet = null;
    entryToken = '';
    dropPrefetch();
    dropSkipReason();
    resetGate();
    state.done.clear();
    Object.assign(state, { error: null, busy: false, pendingPick: null, held: null, needVerify: null, unavailable: false, tally: { win: 0, tie: 0, loss: 0 }, place: '', pin: pinned() });
    $('.arena-cover', el)?.remove();
    if (revealed() && platform.user) {
      drawMode();
      update();
      return prefetch();
    }
    frameLoads.forEach((stop) => stop());
    frameLoads.clear();
    Object.assign(state, { match: null, result: null, ready: {}, controls: {}, round: 0 });
    drawHeads();
    drawMobileControls();
    if (!platform.user) return showError(Object.assign(new Error('登录状态已变化，请重新抽取'), { code: 'signed-out' }));
    for (const body of $$('[data-body]', el)) body.innerHTML = `<div class="arena-layer">${loader(body.dataset.body, '正在抽取一组作品')}</div>`;
    drawMode();
    drawBar();
    if (starting) return;
    const version = owner;
    const go = async () => {
      if (!alive || version !== accountVersion()) return;
      await next();
      if (alive && version === accountVersion() && state.match) note(`<span>${arrived ? '已登录，重新抽了一组' : '账号有变化，重新抽了一组'}</span>`);
    };
    const sheet = $$('.auth-overlay > .sheet').at(-1) ?? $('dialog[open]');
    if (sheet) sheet.addEventListener('close', go, { once: true });
    else void go();
  }

  setTask(task);
  drawMode();
  start();
  // Amounts in the reveal follow the server's switch; the table is read once per page load.
  void loadPricing();
  return {
    fullscreen: true,
    onPlatformChange() {
      if (owner !== accountVersion()) return changeAccount();
      if (!state.error) update();
    },
    destroy() {
      themeObserver.disconnect();
      document.removeEventListener('keydown', onKey);
      removeEventListener('message', onFold);
      removeEventListener('resize', onResize);
      stopFrameKeys();
      alive = false;
      policyController?.abort();
      placeController?.abort();
      voteController?.abort();
      resetGate();
      document.removeEventListener('visibilitychange', onVisibility);
      humanSheet?.close();
      drawGeneration++;
      activeDraw?.cancel();
      dropPrefetch();
      frameLoads.forEach((stop) => stop());
      frameLoads.clear();
      notice?.close();
      timers.forEach(clearTimeout);
      clearTimeout(peekTimer);
      stopPeekMotion();
      clearSkipReasons();
      document.body.classList.remove('is-viewer');
    },
  };
}
