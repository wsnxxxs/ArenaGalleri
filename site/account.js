import { setPageTitle } from './i18n.js';
// Personal center (#/me), and the admin review queue (#/review[/<tab>]).
import { $, $$, brandMark, esc, formatDate, formatTime, icon, img } from './ui.js';
import { memberChips, memberList, memberResults, membersState, openMember } from './member-management.js';
import { accountVersion, api, apiRemembered, arenaText, autoRejected, avatarFace, byStaff, can, canDecide, canReviewQuestions, levelBadge, levelKey, levelOf, levelText, confirmDialog, injected, isSenior, isStaff, moderationBadge, openBindEmail, openDialog, platform, QUESTION_LABELS, recall, refreshPlatform, requireUser, reviewCount, reviewVerdict, riskLabels, ROLE_LABELS, sameControl, setFaces, statusBadge, toast, unsaved, updateRememberedReviewWork, working } from './platform.js';
import { effortOptions, onWorkFieldChange, readWorkFields, workFieldsHtml } from './work-fields.js';
import { WORK_ACTIONS, openWorkManagement, withdrawWork } from './work-management.js';
import { CATEGORIES, TEMPLATE_LABELS, benchmarkTask, categoryLabel, categoryOf, domainsOf, subcategoriesOf, subcategoryOf } from './categories.js';
import { categoryField, domainField, subcategoryFieldHtml, syncDomains } from './question-fields.js';
import { referenceEditor, referenceSheet, referencesEnabled } from './references.js';
import { moderated, pendingLimit, stageTrack } from './submit.js';
import { sticker, stickerName } from './stickers.js';
import { previewZoomKind } from './work-preview-media.js';
import { lineDiff } from './line-diff.js';

// The review queue runs one pipeline: 题目审核 → 内容审核 → 作品核验. The first group only
// counts what needs a person; the second lists what has been decided; the third manages every
// question and work. Lv2+ reviewers decide waiting questions; the rest of question management is senior only.
const TODO_TABS = { questions: '题目审核', content: '内容审核', unverified: '作品核验' };
const DONE_TABS = { done: '已处理', log: '操作记录' };
const MANAGE_TABS = { catalog: '全部题目', works: '全部作品', members: '全部成员' };
const todoTabs = () => Object.fromEntries(Object.entries(TODO_TABS).filter(([id]) => id !== 'questions' || canReviewQuestions()));
const manageTabs = () => Object.fromEntries(Object.entries(MANAGE_TABS).filter(([id]) => id === 'works' || isSenior()));
// Decided uploads by what they show now; each filter answers one question an admin asks.
const DONE_FILTERS = { all: '全部', public: '已公开', noarena: '不进盲评', off: '已撤下', questioned: '存疑', rejected: '已拒绝', machine: '机审拒绝', injection: '疑似注入' };
// Addresses that open the decided list on one filter, including the old decided tabs.
const FILTER_TABS = { verified: 'public', off: 'off', questioned: 'questioned', rejected: 'rejected', noarena: 'noarena', machine: 'machine', injection: 'injection' };
const ME_TABS = { overview: '概览', works: '我的作品', questions: '我的题目' };
const PROFILE_TABS = { overview: '概览', works: '作品', questions: '题目' };
const PROFILE_PAGE_SIZE = 30;
const PUBLIC_WORK_FILTERS = { all: '全部', verified: '已验证', unverified: '未验证', questioned: '存疑' };
const PROFILE_QUESTION_FILTERS = { all: '全部', public: '已公开', waiting: '待审核', rejected: '已拒绝' };
const ACCOUNT = { title: '个人中心', description: '每一道提问，每一份解答，都是你的创作足迹。' };
const guidedTrial = () => globalThis.SAME_PROMPT_CONFIG?.guidedVoting === true;
const accountKey = () => `${accountVersion()}:${platform.user?.id ?? ''}:${platform.user?.role ?? ''}`;
const ACTIONS = { ...WORK_ACTIONS,
  'question-create': '发起题目', 'question-review': '审核题目', 'question-edit': '编辑题目', 'question-resubmit': '重新提交题目', 'question-delete': '删除题目',
  role: '调整角色' };

// A redraw keeps the focus on the same control, or, once that is gone, on the button at the same spot of
// the list: the next question of a queue has the button just used ready. A search keeps its caret.
function keepFocus(root, draw) {
  const at = root.contains(document.activeElement) ? document.activeElement : null;
  const spot = spotOf(root, at);
  const caret = at?.matches('[type="search"]') ? [at.selectionStart, at.selectionEnd] : null;
  draw();
  if (!at) return;
  const next = sameControl(at, root) ?? atSpot(root, spot);
  next?.focus({ preventScroll: true });
  if (caret) next?.setSelectionRange(...caret);
}
const rowButtons = (row) => $$('.actions :is(button, a)', row);
function spotOf(root, el) {
  const row = el?.closest('article');
  return row ? { row: $$('article', root).indexOf(row), button: rowButtons(row).indexOf(el.closest('button, a')) } : null;
}
function atSpot(root, spot) {
  const rows = spot ? $$('article', root) : [], buttons = rows.length ? rowButtons(rows[Math.min(spot.row, rows.length - 1)]) : [];
  return buttons[spot?.button] ?? buttons[0];
}
// On a narrow screen a row of tabs scrolls: keep the current one in view without moving the page. The
// next frame has the labels in the reader's language, whose widths differ.
const showCurrentTabs = (root) => requestAnimationFrame(() => $$('.section-nav, .review-nav', root).forEach((row) => {
  const tab = $('[aria-current]', row);
  if (tab && row.scrollWidth > row.clientWidth) row.scrollLeft += tab.getBoundingClientRect().left - row.getBoundingClientRect().left - (row.clientWidth - tab.offsetWidth) / 2;
}));
// A new page of a list starts at its top, and so does the focus when the button that turned it is gone.
function showTop(list) {
  if (list?.getBoundingClientRect().top < 0) list.scrollIntoView({ block: 'start' });
  if (document.activeElement === document.body) $('article :is(a, button)', list ?? undefined)?.focus({ preventScroll: true });
}

export function mount(root, ctx) {
  if (ctx.route === 'review') return review(root, ctx);
  if (ctx.route === 'u') return userProfile(root, ctx, { userId: ctx.param, tab: ctx.subparam });
  if (guidedTrial() && platform.user) return userProfile(root, ctx, { userId: platform.user.id, tab: ctx.param, fromMe: true });
  return mine(root, ctx);
}

// Every personal-center page keeps this sidebar; the review queue is one of its views.
function accountNav(ctx, current) {
  return ctx.sideNav('个人中心', [
    ['#/me', 'user', ME_TABS.overview, current === 'overview'],
    ['#/me/works', 'grid', ME_TABS.works, current === 'works'],
    ['#/me/questions', 'text', ME_TABS.questions, current === 'questions'],
    ...(isStaff() ? [['#/review', 'shield', '审核', current === 'review', reviewCount() || undefined]] : []),
  ]);
}

function thumb(ctx, w, { link = true } = {}) {
  const src = Object.values(w.captures ?? {})[0] ?? w.cover;
  const task = ctx.DATA?.tasks?.find((item) => item.id === w.task);
  const zoom = previewZoomKind(task, src);
  const zoomAttr = zoom ? ` data-preview-zoom="${zoom}"` : '';
  const inner = src ? img(src, '') : `<span class="img-empty upload-cover"><b data-i18n-ignore>${esc(w.title)}</b></span>`;
  return link
    ? `<a class="work-thumb"${zoomAttr} href="#/${esc(w.task)}/${esc(w.id)}" tabindex="-1" aria-hidden="true">${inner}</a>`
    : `<span class="work-thumb"${zoomAttr} aria-hidden="true">${inner}</span>`;
}

function reactionSummary(w) {
  const counts = platform.reactions.counts[`${w.task}/${w.id}`] ?? {};
  const entries = (platform.site?.emojis ?? []).filter((emoji) => counts[emoji]).map((emoji) => [emoji, counts[emoji]]);
  return entries.length ? `<span class="reaction-sum">${entries.map(([emoji, n]) => `<span title="${stickerName(emoji)}">${sticker(emoji)}<b>${n}</b></span>`).join('')}</span>` : '';
}

// What a held work or question means for its author, by moderation status.
const HELD = {
  work: {
    pending: '内容审核中，通过前只有你能看到。',
    review: '等待管理员人工复核，通过前只有你能看到。',
    rejected: '内容审核未通过，作品不会公开。可以删除后重新上传。',
  },
  question: {
    pending: '新题目由管理员人工审核，通过前只有你能看到；附带示例结果时，它的审核进度在「我的作品」里。',
    review: '管理员正在复核，通过前只有你能看到。',
    rejected: '审核未通过，题目不会公开。',
  },
};
const held = (item) => Boolean(HELD.work[item.moderation?.status]);
const dateHtml = (value) => `<time data-i18n-date="${esc(value)}">${formatDate(value)}</time>`;
const timeHtml = (value) => `<time data-i18n-time="${esc(value)}">${formatTime(value)}</time>`;
const sourceHtml = (ctx, w) => [ctx.harnessOf(w)?.name ? `<span data-i18n-ignore>${esc(ctx.harnessOf(w).name)}</span>` : '', ctx.providerOf(w)?.name ? `<span>${esc(ctx.providerOf(w).name)}</span>` : ''].filter(Boolean).join(' · ');
// What an admin needs about a held work: the automatic or human verdict and any error code.
function contentNote(w) {
  if (!held(w)) return '';
  const m = w.moderation;
  const parts = [autoRejected(m) ? `<span>${injected(m) ? '自动拒绝 · 提示词注入' : '自动拒绝'}</span>` : '',
    m.reason ? `<span data-i18n-ignore>${esc(m.reason)}</span>` : '',
    m.categories?.length ? `<span>类别：</span>${riskLabels(m.categories).map((label) => `<span>${esc(label)}</span>`).join(' · ')}` : '',
    m.error ? `<span>错误：</span><span data-i18n-ignore>${esc(m.error)}</span>` : ''].filter(Boolean);
  const text = parts.join(' · ') || (m.status === 'pending' ? '<span>自动审核进行中</span>' : '');
  return text ? `<p class="result-reason${m.status === 'rejected' ? ' is-issue' : ''}">${icon(m.status === 'rejected' ? 'alert' : 'guide')}<span>${text}</span></p>` : '';
}
function heldNote(kind, item) {
  const status = item.moderation?.status;
  const hint = HELD[kind][status];
  if (!hint) return '';
  const reason = status === 'rejected' && item.moderation.reason ? `<span>原因：</span><span data-i18n-ignore>${esc(item.moderation.reason)}</span>` : '';
  return `<p class="result-reason${status === 'rejected' ? ' is-issue' : ''}">${icon(status === 'rejected' ? 'alert' : 'clock')}<span>${esc(hint)}</span>${reason}</p>`;
}

// Where an upload stands for its author: the stages it passes, where it is, and what that means.
// group sorts it under the 我的作品 filters.
const AUTHOR_GROUPS = { held: '审核中', waiting: '等待核验', verified: '已验证', issue: '存疑 / 未通过' };
function authorStage(w, questions) {
  const question = questions.find((q) => q.id === w.task);
  const asked = question?.moderation?.status;
  const content = w.moderation?.status;
  const stages = [
    // Staff uploads skip content moderation.
    ...(!byStaff(w) && (moderated() || (content && content !== 'legacy')) ? ['内容审核'] : []),
    ...(asked && asked !== 'legacy' ? ['题目审核'] : []),
    '等待核验', w.status === 'questioned' ? '存疑' : '已验证'];
  const at = (label) => stages.indexOf(label);
  const auto = platform.site.autoModeration !== false;
  const days = Math.floor((Date.now() - Date.parse(w.addedAt)) / 864e5);
  const stage = (label, group, badge, note, failed = false) => ({ stages: stages.map((s) => [s, '']), current: at(label), group, badge, note, failed });
  if (content === 'pending') return stage('内容审核', 'held', '内容审核中', auto ? '自动检查内容，通常几分钟，通过前只有你能看到。' : '管理员检查内容，通过前只有你能看到。');
  if (content === 'review') return stage('内容审核', 'held', '等待人工复核', HELD.work.review);
  if (content === 'rejected') return { ...stage('内容审核', 'issue', '内容未通过', '', true), noteHtml: `<span>作品不会公开。</span>${w.moderation.reason ? `<span>原因：</span><span data-i18n-ignore>${esc(w.moderation.reason)}</span>。` : ''}<span>可以删除后修改，再重新上传。</span>` };
  if (['pending', 'review'].includes(asked)) return stage('题目审核', 'held', '题目审核中', '所属题目正在人工审核，通过后作品进入核验流程，届时可以编辑信息。');
  if (asked === 'rejected') return stage('题目审核', 'issue', '题目未通过', '所属题目没有通过审核，作品不会公开。', true);
  if (w.status === 'questioned') return { ...stage('存疑', 'issue', '存疑', '', true), noteHtml: `<span>核验存疑</span>${w.reason ? `：<span data-i18n-ignore>${esc(w.reason)}</span>` : ''}。<span>存疑作品不能再修改，可以删除后重新上传。</span>` };
  if (w.status === 'verified') return { ...stage('已验证', 'verified', '已验证', ''), noteHtml: `${w.reviewedAt ? `${dateHtml(w.reviewedAt)} ` : ''}<span>已通过核验</span> · <span>${faceOn(w) ? '已公开' : '已被管理员撤下'}</span>${faceOn(w) && arenaText(w.arena) ? ` · <span>${arenaText(w.arena)}</span>` : ''}`, current: stages.length };
  return { ...stage('等待核验', 'waiting', '等待核验', ''), noteHtml: `<span>等待管理员核对生成信息，公开展示以人工审核和展示设置为准。</span>${days > 0 ? `<span>已等待 ${days} 天。</span>` : ''}` };
}

// Where an upload sits in the review queue. Content comes first; verification needs released
// content and a public question, and a pending question's sample stays with its question.
function reviewBucket(ctx, w, questions = []) {
  const question = questions.find((q) => q.id === w.task);
  if (question?.moderation?.status === 'rejected') return 'rejected';
  const status = w.moderation?.status;
  if (status === 'review') return 'content';
  if (status === 'pending') return 'auto';
  if (status === 'rejected') return 'rejected';
  // Moderators do not see questions, so a sample of an unknown question stays with it.
  if (!ctx.DATA.tasks.some((t) => t.id === w.task)) return question || !isSenior() ? 'sample' : 'rejected';
  if (w.status === 'questioned') return 'questioned';
  if (w.reviewed ? !w.reviewed.gallery : w.status === 'unverified') return 'unverified';
  if (w.status === 'verified' && faceOn(w)) return 'verified';
  return 'off';
}
const galleryOn = (w) => Boolean(w.show_gallery ?? ['show2', 'both'].includes(w.audience));
const faceOn = (w) => galleryOn(w) || Boolean(w.show_arena ?? ['show1', 'both'].includes(w.audience));
// One sentence for where a decided upload shows now.
const doneLine = (w) => (faceOn(w) ? `已公开${galleryOn(w) ? '' : '（未上展览馆）'} · ${arenaText(w.arena) || '不进盲评'}` : '已撤下：展览馆和盲评都不显示');
const doneHtml = (w) => faceOn(w) ? `<span>已公开</span>${galleryOn(w) ? '' : '<span>（未上展览馆）</span>'} · <span>${arenaText(w.arena) || '不进盲评'}</span>` : '<span>已撤下：展览馆和盲评都不显示</span>';
// The face switches behind the row actions and the dialog's take-down: [button, faces, toast].
const FACE_ACTIONS = {
  'arena-on': ['开启盲评', { show_arena: true }, '已开启盲评'],
  'arena-off': ['移出盲评', { show_arena: false }, '已移出盲评'],
  'gallery-on': ['公开到展览馆', { show_gallery: true }, '已公开到展览馆'],
  restore: ['恢复公开', { show_gallery: true, show_arena: true }, '已恢复公开'],
  hide: ['撤下', { show_gallery: false, show_arena: false }, '已撤下'],
};
// Switches where one work shows. again(faces) runs the switch from the 撤销 of the message.
async function switchFace(w, faces, message, again) {
  const before = { show_gallery: galleryOn(w), show_arena: Boolean(w.show_arena ?? ['show1', 'both'].includes(w.audience)) };
  const { work } = await setFaces(w.task, w.id, faces);
  toast(message, again && { action: '撤销', onAction: () => again(before) });
  return work;
}
// Ids repeat across tasks, so every work is keyed by task/id.
const pickId = (w) => `${w.task}/${w.id}`;
const faceButton = (w, action, primary = false) => `<button class="btn sm${primary ? ' primary' : ''}" data-face="${action}" data-work="${esc(pickId(w))}">${FACE_ACTIONS[action][0]}</button>`;
const pickBox = (id, title, picked) => `<label class="row-pick"><input type="checkbox" data-pick="${esc(id)}"${picked ? ' checked' : ''} aria-label="选择「${esc(title)}」"></label>`;
// Who published a work or question, for staff: members by name, staff by name and role.
const publisher = (ctx, item) => (byStaff(item) ? `${item.author?.name ?? ctx.DATA.title} · ${ROLE_LABELS[item.author?.role ?? 'admin']}` : item.author.name ?? '已注销的用户');
const publisherHtml = (ctx, item) => {
  const nameText = item.author?.name ?? (byStaff(item) ? ctx.DATA.title : '');
  const id = guidedTrial() ? item.author?.id : null;
  const nameHtml = id && nameText
    ? `<a class="author-inline-link" href="#/u/${encodeURIComponent(id)}" data-i18n-ignore>${esc(nameText)}</a>`
    : `<span data-i18n-ignore>${esc(nameText)}</span>`;
  return `${nameHtml}${byStaff(item) ? ` · <span>${ROLE_LABELS[item.author?.role ?? 'admin']}</span>` : item.author?.name ? '' : '<span>已注销的用户</span>'}`;
};
// What the admin does next with a work, by bucket. Every row opens the same 管理作品 sheet; its
// button names the step waiting there. Both administrator roles may review their own works; only
// senior admins delete.
const MANAGE_LABELS = { content: ['审核内容', true], auto: ['人工审核'], unverified: ['去核验', true], questioned: ['重新核验'] };
const manageButton = (w, bucket) => {
  const [label, primary] = MANAGE_LABELS[bucket] ?? ['管理'];
  return `<button class="btn sm${primary ? ' primary' : ' ghost'}" type="button" data-manage-work="${esc(pickId(w))}">${label}</button>`;
};
function adminAction(w, bucket) {
  if (!canDecide(w)) return manageButton(w);
  const arena = w.arena?.state === 'in_pool' ? faceButton(w, 'arena-off') : w.arena?.state === 'off' ? faceButton(w, 'arena-on', true) : '';
  return manageButton(w, bucket) + ({
    rejected: isSenior() ? `<button class="icon-btn" data-delete="${esc(pickId(w))}" title="下架作品" aria-label="下架「${esc(w.title)}」">${icon('trash')}</button>` : '',
    verified: arena,
    off: faceButton(w, 'restore', true),
  }[bucket] ?? '');
}

// questions: questions not in the public catalogue, for titles and review state.
// bucket: set on the admin review queue (see reviewBucket). picked: whether the row's batch
// checkbox is ticked; rows outside a batchable queue have none.
function workRow(ctx, w, { bucket = null, questions = [], picked } = {}) {
  const admin = Boolean(bucket);
  const task = ctx.DATA.tasks.find((t) => t.id === w.task);
  const model = ctx.modelOf({ model: w.model, modelName: w.modelName, vendor: w.vendor });
  // Works absent from the public catalog open the server-provided owner/admin preview.
  const hidden = !ctx.inGallery(w.task, w.id);
  const variant = task?.promptVariants?.find((v) => v.id === w.promptVariant);
  const mine = admin ? null : authorStage(w, questions);
  const tone = { held: 'unverified', waiting: 'unverified', issue: 'questioned', verified: 'verified' }[mine?.group];
  const href = hidden ? esc(w.scene) : `#/${esc(w.task)}/${esc(w.id)}`;
  return `<article class="work-row${picked === undefined ? '' : ' is-pickable'}" data-status="${w.status}">
    ${picked === undefined ? '' : pickBox(pickId(w), w.title, picked)}
    ${thumb(ctx, w, { link: false })}
    <div class="work-main">
      <p class="result-model">${brandMark(model, 'brand-mark sm')}<b data-i18n-ignore>${esc(w.modelName)}</b>${w.effort ? `<span class="badge" data-i18n-ignore>${esc(w.effort)}</span>` : ''}${mine
        ? `<span class="status status-${tone}">${icon({ issue: 'alert', verified: 'check' }[mine.group] ?? 'clock')}${mine.badge}</span>`
        : `${moderationBadge(w.moderation, HELD.work[w.moderation?.status])}${statusBadge(w.status, { always: true, reason: w.reason })}`}</p>
      <h3><a href="${href}"${hidden ? ' target="_blank" rel="noopener"' : ''} data-i18n-ignore>${esc(w.title)}</a></h3>
      <p class="work-meta"><span data-i18n-ignore>${esc(task?.title ?? questions.find((q) => q.id === w.task)?.title ?? w.task)}</span>${variant ? ` · <span data-i18n-ignore>${esc(variant.label)}</span>` : ''}${ctx.sourceLine(w) ? ` · ${sourceHtml(ctx, w)}` : w.tool ? ` · 作者原始声明：<span data-i18n-ignore>${esc(w.tool)}</span>` : ''}${w.addedAt ? ` · ${dateHtml(w.addedAt)}` : ''}${admin ? ` · ${publisherHtml(ctx, w)}` : ''}</p>
      ${mine
        ? `${mine.group === 'verified' ? '' : stageTrack(mine.stages, mine.current, { row: true, compact: true, failed: mine.failed })}<p class="result-reason${mine.failed ? ' is-issue' : ''}">${icon(mine.failed ? 'alert' : mine.group === 'verified' ? 'check' : 'clock')}<span>${mine.noteHtml ?? esc(mine.note)}</span></p>`
        : `${contentNote(w) || (bucket === 'rejected' ? `<p class="result-reason is-issue">${icon('alert')}<span>所属题目未通过审核，作品不会公开。</span></p>` : '')}
      ${['verified', 'off'].includes(bucket) ? `<p class="result-reason${bucket === 'off' ? ' is-issue' : ''}">${icon(bucket === 'off' ? 'alert' : 'check')}<span>${doneHtml(w)}</span></p>` : ''}
      ${w.reason ? `<p class="result-reason is-issue">${icon('alert')}<span data-i18n-ignore>${esc(w.reason)}</span></p>` : ''}`}
    </div>
    <div class="work-side">
      ${reactionSummary(w)}
      <div class="actions">
        ${admin
          ? adminAction(w, bucket)
          : `${w.status === 'unverified' && task ? `<button class="btn sm" data-edit-work="${esc(pickId(w))}">编辑信息</button>` : ''}<button class="icon-btn" data-delete="${esc(pickId(w))}" title="下架作品" aria-label="下架「${esc(w.title)}」">${icon('trash')}</button>`}
      </div>
    </div>
  </article>`;
}

// Authors correct their own description until an admin has reviewed the work.
function editWork(ctx, w) {
  const owner = accountKey();
  const task = ctx.DATA.tasks.find((t) => t.id === w.task);
  let edited = () => '';
  const sheet = openDialog({
    accountBound: true,
    confirmClose: () => edited(),
    title: '编辑作品信息',
    className: 'edit-work-sheet',
    body: `<form class="submit-form" data-edit-form novalidate>
      <p class="sheet-text"><span>核验通过前可以修改。</span> ${platform.site.contentModeration ? '<span>改动文字后会重新做内容审核，审核期间作品暂不公开。</span>' : ''}</p>
      ${workFieldsHtml(ctx, task, w)}
      <p class="form-error" role="alert"></p>
      <div class="sheet-actions"><button class="btn" type="button" data-sheet-close>取消</button><button class="btn primary" type="submit">保存</button></div>
    </form>`,
  });
  const form = $('[data-edit-form]', sheet.el);
  edited = unsaved(form, '作品信息还没有保存，关闭后这些改动会丢失。');
  form.addEventListener('change', (e) => onWorkFieldChange(form, e.target));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const error = $('.form-error:not(.field-error)', form);
    error.textContent = '';
    const { body } = readWorkFields(form, task);
    if (!body) return;
    const button = $('[type="submit"]', form);
    if (button.disabled || owner !== accountKey()) return;
    const ready = working(button);
    try {
      await api(`works/${encodeURIComponent(w.task)}/${encodeURIComponent(w.id)}`, { method: 'PATCH', body });
      if (owner !== accountKey()) return;
      sheet.close();
      toast('作品信息已保存');
      await refreshPlatform('edit');
    } catch (err) {
      error.textContent = err.message;
      ready();
    }
  });
}

// Authors take down their own uploads; staff use the withdrawal dialog of the 管理作品 sheet.
async function removeWork(w) {
  const owner = accountKey();
  const verified = w.status === 'verified';
  const ok = await confirmDialog({
    accountBound: true,
    title: '下架这件作品？',
    message: `「${w.title}」会从展厅和盲评中下架。${verified ? '已计入的盲评票继续保留在榜单中；' : ''}没有对局记录的作品会同时删除文件。`,
    confirm: '下架',
    danger: true,
  });
  if (!ok || owner !== accountKey()) return false;
  try {
    await api(`works/${encodeURIComponent(w.task)}/${encodeURIComponent(w.id)}`, { method: 'DELETE' });
    if (owner !== accountKey()) return true;
    toast('作品已下架');
    await refreshPlatform('delete');
    return true;
  } catch (error) {
    toast(error.message, { error: true });
    return false;
  }
}

function signedOut(root, ctx, text) {
  root.innerHTML = `${ctx.pageStart({ ...ACCOUNT, section: 'me', heading: '审核', crumbs: [{ text: '个人中心', href: '#/me' }, { text: '审核' }] })}<section class="account-empty">
    ${icon('user')}<h2>${esc(text)}</h2>
    <p>登录后，你上传的作品和核验结果会显示在这里。</p>
    <div class="actions"><button class="btn primary" data-auth="login">登录 / 注册</button><a class="btn" href="#/questions">回到题库</a></div>
  </section>${ctx.pageEnd()}`;
}

// A question held by moderation has no public page yet, so it is shown without links. A rejected
// question the server lets its author resubmit opens the publishing form; a resubmitted one keeps
// the reason it answers.
function questionRow(ctx, question) {
  const task = ctx.DATA.tasks.find((item) => item.id === question.id);
  const works = task?.results.filter(ctx.interactive).length ?? 0;
  const hidden = held(question);
  const m = question.moderation ?? {};
  const again = m.status === 'pending' && m.round > 1;
  const resubmit = m.status === 'rejected' && question.resubmittable;
  const note = m.status === 'rejected'
    ? `${m.reason ? reviewVerdict(m) : ''}<p class="result-reason">${icon('guide')}<span>${resubmit ? '按意见修改后可以重新提交，题目和示例结果都会保留。' : '这道题公开过，不能修改后重新提交。'}</span></p>`
    : again ? `<p class="result-reason">${icon('clock')}<span>已重新提交，管理员会对照上次意见审核。通过前只有你能看到。</span></p>${m.previous?.reason
      ? `<details class="prompt-peek question-previous"><summary>${icon('guide')}上次审核意见${m.previous.at ? ` · ${dateHtml(m.previous.at)}` : ''}</summary><p data-i18n-ignore>${esc(m.previous.reason)}</p></details>` : ''}`
      : heldNote('question', question);
  return `<article class="submission-question${resubmit ? ' can-resubmit' : ''}">
    <span class="submission-question-mark" aria-hidden="true">${icon('text')}</span>
    <div class="submission-question-body"><h3>${hidden ? `<span data-i18n-ignore>${esc(question.title)}</span>` : `<a href="#/${esc(question.id)}" data-i18n-ignore>${esc(question.title)}</a>`}${moderationBadge(m, HELD.question[m.status], QUESTION_LABELS)}${again ? `<span class="badge">第 ${m.round} 次提交</span>` : ''}</h3>
      <p class="summary" data-i18n-ignore>${esc(question.summary)}</p>
      <p class="work-meta">${[categoryLabel(question.category), subcategoryOf(question), ...(subcategoryOf(question) === 'PDF' ? [TEMPLATE_LABELS.pdf] : []), ...domainsOf(question)].filter(Boolean).map((label) => `<span>${esc(label)}</span>`).join('')}${dateHtml(question.date)}${hidden ? '' : `<span>${works} 件作品</span>`}</p>
      ${note}
    </div><div class="actions">${hidden ? '' : `<a class="btn sm" href="#/${esc(question.id)}">查看题目${icon('next')}</a>`}${resubmit ? `<a class="btn sm primary" href="#/new/${encodeURIComponent(question.id)}">修改后重新提交${icon('next')}</a>` : ''}${works && !hidden ? '' : `<button class="icon-btn" data-delete-question="${esc(question.id)}" title="删除题目" aria-label="删除「${esc(question.title)}」">${icon('trash')}</button>`}</div>
  </article>`;
}

async function removeQuestion(question) {
  const owner = accountKey();
  const ok = await confirmDialog({
    accountBound: true,
    title: '删除这道题？',
    message: `「${question.title}」会被删除，无法恢复。未公开的题目会连同示例结果一起撤回；已经有人作答的题目不能删除。`,
    confirm: '删除',
    danger: true,
  });
  if (!ok || owner !== accountKey()) return false;
  try {
    await api(`questions/${encodeURIComponent(question.id)}`, { method: 'DELETE' });
    if (owner !== accountKey()) return true;
    toast('题目已删除');
    await refreshPlatform('question');
    return true;
  } catch (error) {
    toast(error.message, { error: true });
    return false;
  }
}

function activityCalendar(activity) {
  const counts = new Map(activity.days.map((day) => [day.date, day.count]));
  const start = new Date(`${activity.from}T00:00:00Z`);
  const end = Date.parse(`${activity.to}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7);
  const weeks = [];
  let previousMonth = -1;
  for (let time = start.getTime(); time <= end; time += 7 * 86400000) {
    const month = new Date(Math.max(time, Date.parse(`${activity.from}T00:00:00Z`))).getUTCMonth();
    const monthLabel = month !== previousMonth ? `${month + 1}月` : '';
    previousMonth = month;
    const cells = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(time + index * 86400000).toISOString().slice(0, 10);
      const count = counts.get(date) ?? 0;
      const level = count === 0 ? 0 : count === 1 ? 1 : count < 4 ? 2 : count < 8 ? 3 : 4;
      return `<span class="activity-day${date < activity.from || date > activity.to ? ' outside' : ''}" data-level="${level}" title="${date} · ${count} 次活跃"></span>`;
    }).join('');
    weeks.push(`<div class="activity-week"><span class="activity-month">${monthLabel}</span>${cells}</div>`);
  }
  return `<div class="activity-scroll" tabindex="0" role="group" aria-labelledby="activity-title"><div class="activity-calendar" role="img" aria-label="${activity.from} 至 ${activity.to}，${activity.activeDays} 天活跃，共 ${activity.total} 次参与。日期按北京时间统计。">
    <div class="activity-week activity-weekdays"><span></span><span>一</span><span></span><span>三</span><span></span><span>五</span><span></span><span>日</span></div>${weeks.join('')}
  </div></div>`;
}

// What the account's level means for it: counting, and the way up for a Lv0 member.
function levelLine(user) {
  const level = levelOf(user);
  const since = user.levelSince ? `<time data-i18n-date="${esc(user.levelSince)}">${esc(formatDate(user.levelSince))}</time>` : '';
  const badge = `<span class="sr">等级 ${levelKey(user)}</span>${levelBadge(levelKey(user))}`;
  if (level === 0) {
    const doing = platform.qualification;
    return `<p class="profile-level"><span>${badge}</span><span>你的选择计入大众榜。通过资格考试可升为 Lv1：可以发起题目，选择也计入精选榜。</span> <a class="btn sm" href="#/exam">${doing ? `继续考试 ${doing.activeAnswered}/${doing.questionCount}` : '去考试'}${icon('right')}</a></p>`;
  }
  if (level === 1) {
    const how = user.levelSource === 'exam' ? `<span>通过资格考试</span>` : user.levelSource === 'admin' ? '<span>由管理员设为 Lv1</span>' : '';
    return `<p class="profile-level"><span>${badge}</span>${how ? `<span>${since ? `${since} ` : ''}${how}</span>` : ''}<span>选择计入大众榜与精选榜</span></p>`;
  }
  return `<p class="profile-level"><span>${badge}</span></p>`;
}

function profileOverview(state) {
  const user = platform.user;
  const name = user.nickname || user.name;
  const activity = state.activity;
  const received = state.receivedReactions;
  return `<section class="profile-settings" aria-label="个人资料">
    ${platform.site?.avatars?.length
      ? `<button class="avatar profile-avatar" type="button" data-edit-avatar aria-label="更换头像" title="更换头像">${avatarFace(user.avatar, name)}<span class="avatar-change" aria-hidden="true">更换</span></button>`
      : `<span class="avatar profile-avatar" role="img" aria-label="${esc(name)}的头像">${avatarFace(user.avatar, name)}</span>`}
    <div class="profile-main">${state.editing ? `<form class="profile-form" data-profile-form>
        <label class="field-label" for="profile-nickname">昵称</label>
        <div class="profile-name-row"><input class="input" id="profile-nickname" name="nickname" value="${esc(name)}" required maxlength="24" autocomplete="nickname"><button class="btn primary" type="submit">保存</button><button class="btn" type="button" data-edit-cancel>取消</button></div>
        <p class="form-error" data-profile-error role="alert" hidden></p>
      </form>` : `<p class="profile-name"><b data-i18n-ignore>${esc(name)}</b><button class="btn sm ghost" type="button" data-edit-name>编辑昵称</button></p>`}
      <p class="profile-account"><span>登录账号</span> <span data-i18n-ignore>${esc(user.name)}</span>${state.joinedAt ? ` · <span>加入</span> ${dateHtml(state.joinedAt)}` : ''}</p>
      ${levelLine(user)}
    </div><button class="link profile-logout" type="button" data-logout>退出登录</button>
  </section>
  <section class="profile-bindings" aria-labelledby="bindings-title">
    <div class="profile-section-head"><h2 id="bindings-title">账号绑定</h2><p>注册时绑定，用于找回密码与账号安全验证，可随时更换</p></div>
    <div class="binding-list">
      <div class="binding-row"><span class="binding-icon">${icon('mail')}</span><div class="binding-main"><b>邮箱</b><span>${state.email === undefined ? '正在载入…' : state.email ? esc(maskEmail(state.email)) : '未绑定 · 绑定后才能上传和发起题目'}</span></div>
        <button class="btn sm" type="button" data-bind="email"${state.email === undefined ? ' disabled' : ''}>${state.email ? '更换' : '绑定'}</button></div>
    </div>
  </section>
  <section class="profile-activity" aria-labelledby="activity-title">
    <div class="profile-section-head"><h2 id="activity-title">活跃热力图</h2><p>近一年 <b>${activity ? activity.total : '—'}</b> 次参与 · <b>${activity ? activity.activeDays : '—'}</b> 天活跃</p></div>
    ${activity ? activityCalendar(activity) : `<p class="muted">${state.error ? '活跃记录暂时未能载入。' : '正在载入活跃记录…'}</p>`}
    <div class="activity-foot"><p>发起题目、提交作品、盲评与送出表情 · 北京时间</p><div class="activity-legend" aria-hidden="true">少${[0, 1, 2, 3, 4].map((level) => `<span class="activity-day" data-level="${level}"></span>`).join('')}多</div></div>
  </section>
  <section class="profile-reactions" aria-labelledby="received-title">
    <div><h2 id="received-title">获得的表情</h2><p>作品收到了 <b>${received ? received.total : '—'}</b> 个回应</p></div>
    <div class="received-emojis">${(platform.site?.emojis ?? []).map((emoji) => `<div class="received-emoji" title="${stickerName(emoji)}">${sticker(emoji)}<b>${received ? received.counts[emoji] ?? 0 : '—'}</b></div>`).join('')}</div>
  </section>`;
}

const AVATAR_NAMES = { teapot: '茶壶', bunny: '兔子', cube: '立方体', cursor: '光标', ghost: '小幽灵', donut: '甜甜圈', brackets: '代码括号', frame: '画框',
  seal: '印章', moon: '月亮', robot: '机器人', cat: '猫', plant: '盆栽', bulb: '灯泡', dice: '骰子', planet: '行星' };

// The avatar library opens from the profile picture; a pick is saved to the account.
function pickAvatar() {
  const owner = accountKey();
  let chosen = platform.user.avatar;
  const sheet = openDialog({
    accountBound: true,
    title: '更换头像',
    className: 'avatar-sheet',
    body: `<p class="sheet-text">从展馆的小住客里挑一位，它会代替你出现在菜单、个人中心和你发起的题目上。</p>
      <div class="avatar-picks">${platform.site.avatars.map((id) => `<button class="avatar-pick" type="button" data-avatar="${esc(id)}" aria-pressed="${id === chosen}" aria-label="${esc(AVATAR_NAMES[id] ?? id)}" title="${esc(AVATAR_NAMES[id] ?? id)}">${avatarFace(id)}</button>`).join('')}</div>
      <p class="form-error" data-avatar-error role="alert" hidden></p>
      <div class="sheet-actions"><button class="btn" type="button" data-sheet-close>取消</button><button class="btn primary" type="button" data-avatar-save>使用这个头像</button></div>`,
  });
  sheet.el.addEventListener('click', async (e) => {
    const pick = e.target.closest('[data-avatar]');
    if (pick) {
      chosen = pick.dataset.avatar;
      $$('[data-avatar]', sheet.el).forEach((button) => button.setAttribute('aria-pressed', String(button === pick)));
      return;
    }
    const save = e.target.closest('[data-avatar-save]');
    if (!save) return;
    if (chosen === platform.user?.avatar) return sheet.close();
    const ready = working(save);
    try {
      await api('me', { method: 'PATCH', body: { avatar: chosen } });
      if (owner !== accountKey()) return;
      sheet.close();
      await refreshPlatform('profile');
      if (owner === accountKey()) toast('头像已更换');
    } catch (error) {
      const line = $('[data-avatar-error]', sheet.el);
      line.textContent = error.message;
      line.hidden = false;
      ready();
    }
  });
}

// a***@example.com: the profile only shows a masked address.
const maskEmail = (email) => {
  const at = email.indexOf('@');
  return at <= 0 ? email : `${email.slice(0, Math.min(2, at))}***${email.slice(at)}`;
};

// The server decides which works count against the cap (me.pending); admins have none.
function uploadQuota(works) {
  const cap = isStaff() ? 0 : pendingLimit();
  const used = platform.me?.pending ?? works.filter((w) => w.status === 'unverified').length;
  const full = Boolean(cap) && used >= cap;
  const hint = full
    ? `你已有 ${used} 件作品在等待核验，已达上限 ${cap} 件。核验完成或删除作品后名额会释放，已公开的作品不受影响。`
    : `每人最多 ${cap} 件作品同时等待核验，核验完成或删除作品后名额释放。`;
  return { cap, used, full, hint };
}
const uploadButton = (quota) => `<button class="btn sm" type="button" data-upload${quota.full ? ' aria-disabled="true"' : ''}>${icon('upload')}上传作品</button>`;

// Uploads always belong to a question, so the personal center asks which one first.
function pickTask(ctx) {
  const tasks = ctx.DATA.tasks.filter((t) => t.acceptsUploads && !benchmarkTask(t));
  const sheet = openDialog({
    accountBound: true,
    title: '上传到哪道题？',
    className: 'upload-pick-sheet',
    body: tasks.length
      ? `<p class="sheet-text">每件作品都对应一道题目，请按它的提示词生成后上传。</p><div class="upload-picks">${tasks.map((t) => `<a class="upload-pick" href="#/submit/${esc(t.id)}"><b><span data-i18n-ignore>${esc(t.title)}</span></b><span>${t.results.filter(ctx.interactive).length} 件作品</span>${icon('next')}</a>`).join('')}</div>`
      : '<p class="sheet-text">暂时没有接受投稿的题目。</p>',
  });
  sheet.el.addEventListener('click', (e) => { if (e.target.closest('a')) sheet.close(); });
}

// ---- personal center: profile, activity, questions, works -------------------------------------
function mine(root, ctx) {
  const tab = Object.hasOwn(ME_TABS, ctx.param ?? '') ? ctx.param : 'overview';
  const path = `me?view=${tab}`;
  const empty = { questions: null, works: null, votes: 0, activity: null, receivedReactions: null, joinedAt: null, email: undefined, error: '' };
  // The first draw already shows this account's loading state, so the first load does not redraw it.
  const state = { owner: accountKey(), editing: false, filter: 'all', ...empty };
  const settle = (data, account) => Object.assign(state, data, account ? { email: account.user?.email ?? null } : {}, { error: '' });
  // A return to the page draws what it showed last time, and the arrival load redraws only if that changed.
  const known = platform.user ? recall(path) : null;
  if (known) settle(known, tab === 'overview' ? recall('auth/me') : null);
  let active = true, request = 0, reading = null, reloadQueued = false, controller;
  function load(afterWrite = false) {
    if (reading) {
      reloadQueued ||= afterWrite;
      return reading;
    }
    const task = read().finally(() => {
      if (reading !== task) return;
      reading = null;
      if (active && reloadQueued) { reloadQueued = false; void load(); }
    });
    reading = task;
    return task;
  }
  async function read() {
    clearTimeout(poll);
    const version = ++request;
    if (state.owner !== accountKey()) {
      Object.assign(state, { owner: accountKey(), editing: false, ...empty });
      draw();
    }
    if (!platform.user) return draw();
    const owner = state.owner;
    const reading = new AbortController();
    controller = reading;
    let timedOut = false;
    const deadline = setTimeout(() => { timedOut = true; reading.abort(); }, 15000);
    const before = JSON.stringify(state);
    try {
      const options = { signal: reading.signal };
      const [data, account] = await Promise.all([apiRemembered(path, options), tab === 'overview' ? apiRemembered('auth/me', options) : null]);
      if (!active || version !== request || owner !== accountKey()) return;
      settle(data, account);
    } catch (error) {
      if (!active || version !== request || owner !== accountKey() || error.name === 'AbortError' && !timedOut) return;
      state.error = timedOut ? '个人内容加载超时，请重试。' : error.message;
    } finally {
      clearTimeout(deadline);
    }
    if (!state.editing && (state.error || JSON.stringify(state) !== before)) draw();
    watch();
  }
  let poll = 0, polls = 0;
  function watch() {
    clearTimeout(poll);
    if (!active || tab !== 'works' || document.visibilityState === 'hidden' || polls >= 40 || !(state.works ?? []).some((w) => w.moderation?.status === 'pending')) return;
    poll = setTimeout(async () => {
      polls++;
      await load();
      watch();
    }, 15000);
  }
  const visibility = () => {
    if (document.visibilityState === 'hidden') clearTimeout(poll);
    else if (platform.user) void load();
  };
  document.addEventListener('visibilitychange', visibility);
  const reactionsKey = () => JSON.stringify((state.works ?? []).map(w => platform.reactions?.counts[`${w.task}/${w.id}`] ?? {}));
  let drawnReactions = '';
  // Filters by where each work stands; a group with nothing in it is left out.
  function worksList(works) {
    const questions = state.questions ?? [];
    const rows = works.map((w) => ({ w, group: authorStage(w, questions).group }));
    const counts = Object.fromEntries(Object.keys(AUTHOR_GROUPS).map((g) => [g, rows.filter((r) => r.group === g).length]));
    if (state.filter !== 'all' && !counts[state.filter]) state.filter = 'all';
    const chip = (key, label, n) => `<button class="chip" type="button" data-work-filter="${key}" aria-pressed="${state.filter === key}">${label}<span>${n}</span></button>`;
    const quota = uploadQuota(works);
    return `<div class="chips work-filters">${chip('all', '全部', works.length)}${Object.entries(AUTHOR_GROUPS).filter(([g]) => counts[g]).map(([g, label]) => chip(g, label, counts[g])).join('')}</div>
      ${quota.full ? `<p class="quota-note">${icon('clock')}<span>${esc(quota.hint)}</span></p>` : ''}
      <div class="work-list">${rows.filter((r) => state.filter === 'all' || r.group === state.filter).map((r) => workRow(ctx, r.w, { questions })).join('')}</div>`;
  }
  function draw() {
    const signedIn = Boolean(platform.user);
    const questions = state.questions ?? [];
    const works = state.works ?? [];
    const nav = signedIn ? accountNav(ctx, tab) : '';
    const quota = uploadQuota(works);
    const caption = !signedIn ? '' : tab === 'works'
      ? `<span class="upload-quota">${quota.cap && state.works ? `<span class="quota${quota.full ? ' is-full' : ''}" title="${esc(quota.hint)}">等待核验 <b>${quota.used}</b> / ${quota.cap}</span>` : ''}${uploadButton(quota)}</span>`
      : tab === 'questions' ? `<a class="btn sm" href="#/new">${icon('plus')}发起题目</a>`
      : `<span class="collection-caption">已参与 ${state.votes} 组盲评</span>`;
    const body = !signedIn ? `<div class="notice submissions-login">${icon('user')}<p>登录后查看你发起的题目与上传的作品。</p><button class="btn primary sm" data-auth="login">登录 / 注册</button></div>`
      : tab === 'overview' ? profileOverview(state)
      : tab === 'works' ? `<section class="submission-section">${state.works === null ? `<p class="muted">${state.error ? '作品暂时未能载入。' : '正在载入作品…'}</p>` : works.length
          ? worksList(works)
          : `<div class="submission-empty"><b>还没有上传作品</b><p>选一道题，上传你让模型生成的答案。</p>${uploadButton(quota)}</div>`}</section>`
      : `<section class="submission-section">${state.questions === null ? `<p class="muted">${state.error ? '题目暂时未能载入。' : '正在载入题目…'}</p>` : questions.length
          ? `<div class="submission-questions">${questions.map((question) => questionRow(ctx, question)).join('')}</div>`
          : `<div class="submission-empty"><b>还没有发起题目</b><p>写下同一份提示词，邀请不同模型给出答案。</p><a class="btn sm" href="#/new">发起题目</a></div>`}</section>`;
    root.innerHTML = `${ctx.pageStart({ ...ACCOUNT, section: 'me', heading: signedIn ? ME_TABS[tab] : '个人中心', caption, nav,
      crumbs: tab === 'overview' ? [{ text: '个人中心' }] : [{ text: '个人中心', href: '#/me' }, { text: ME_TABS[tab] }] })}
      ${state.error ? `<p class="form-error submissions-error" role="alert">${esc(state.error)} <button class="btn sm" type="button" data-account-retry>重试</button></p>` : ''}
      ${body}
    ${ctx.pageEnd()}`;
    const calendar = root.querySelector('.activity-scroll');
    if (calendar) calendar.scrollLeft = calendar.scrollWidth;
    ctx.settleImages();
    setPageTitle(['个人中心', ctx.DATA.title]);
    drawnReactions = reactionsKey();
  }
  root.onsubmit = async (event) => {
    const form = event.target.closest('[data-profile-form]');
    if (!form) return;
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    const errorLine = form.querySelector('[data-profile-error]');
    if (button.disabled) return;
    const owner = accountKey();
    const ready = working(button);
    errorLine.hidden = true;
    try {
      await api('me', { method: 'PATCH', body: { nickname: new FormData(form).get('nickname') } });
      if (owner !== accountKey()) return;
      state.editing = false;
      await refreshPlatform('profile');
      if (owner === accountKey()) toast('昵称已保存');
    } catch (error) {
      errorLine.textContent = error.message;
      errorLine.hidden = false;
      ready();
    }
  };
  root.onclick = async (e) => {
    const retry = e.target.closest('[data-account-retry]');
    if (retry) { retry.disabled = true; return load(); }
    if (e.target.closest('[data-edit-avatar]')) return pickAvatar();
    if (e.target.closest('[data-bind="email"]')) return openBindEmail({ change: Boolean(state.email) });
    const edit = e.target.closest('[data-edit-name], [data-edit-cancel]');
    if (edit) {
      state.editing = edit.matches('[data-edit-name]');
      draw();
      if (state.editing) root.querySelector('#profile-nickname')?.select();
      return;
    }
    const filter = e.target.closest('[data-work-filter]');
    if (filter) {
      state.filter = filter.dataset.workFilter;
      return draw();
    }
    const upload = e.target.closest('[data-upload]');
    if (upload?.getAttribute('aria-disabled') === 'true') return toast(uploadQuota(state.works ?? []).hint);
    if (upload) {
      if (await requireUser('登录后上传作品，并在这里跟进核验结果。')) pickTask(ctx);
      return;
    }
    const editButton = e.target.closest('[data-edit-work]');
    if (editButton) {
      const work = state.works?.find((w) => pickId(w) === editButton.dataset.editWork);
      if (work) editWork(ctx, work);
      return;
    }
    const questionButton = e.target.closest('[data-delete-question]');
    if (questionButton) {
      const question = state.questions?.find((q) => q.id === questionButton.dataset.deleteQuestion);
      if (question) await removeQuestion(question);
      return;
    }
    const button = e.target.closest('[data-delete]');
    if (!button) return;
    const work = state.works?.find((w) => pickId(w) === button.dataset.delete);
    if (work) await removeWork(work);
  };
  draw();
  const loading = load();
  const pending = tab === 'overview' ? state.activity === null : state[tab] === null;
  return {
    ready: pending ? loading : null,
    onPlatformChange(reason) {
      // Activity/session notifications already update shared controls. Only a mutation or
      // an explicit refresh invalidates this page's own response.
      if (reason === 'activity' && tab === 'works' && drawnReactions !== reactionsKey()) draw();
      if (['activity', 'session', 'session-ready', 'stale'].includes(reason)) return;
      return load(['profile', 'edit', 'delete', 'question', 'upload', 'review', 'refresh'].includes(reason));
    },
    destroy() { active = false; request++; controller?.abort(); clearTimeout(poll); document.removeEventListener('visibilitychange', visibility); root.onsubmit = null; },
  };
}

// ---- review queue -----------------------------------------------------------------------------
// Gallery pages open the same sheet as the review queue; saving refreshes the catalog.
export async function manageWork(ctx, task, id) {
  const owner = accountKey();
  const data = await api(`admin/works/${encodeURIComponent(task)}/${encodeURIComponent(id)}`);
  if (owner !== accountKey()) return;
  openWorkManagement(ctx, { ...ctx.packagedWork(task, id), ...data.work }, { questions: data.question ? [data.question] : [], audit: data.audit ?? [] });
}

const questionWaiting = (q) => ['pending', 'review'].includes(q.moderation?.status);

// A sample result sent with a new question; its content is reviewed right here, before the question.
function sampleRow(w) {
  return `<li>${esc(w.modelName)}${w.effort ? ` · ${esc(w.effort)}` : ''} · ${esc(w.title)}${moderationBadge(w.moderation, HELD.work[w.moderation?.status])}${w.scene ? `<a class="text-link" href="${esc(w.scene)}" target="_blank" rel="noopener">预览结果${icon('arrow')}</a>` : ''}${manageButton(w, { review: 'content', pending: 'auto' }[w.moderation?.status])}</li>`;
}

// For a question its author resubmitted: the last decision and what changed since.
const CHANGE_FIELDS = [['title', '标题'], ['summary', '测试简述'], ['category', '题目类型'], ['domains', '领域'], ['prompt', '完整提示词']];
const DIFF_LINES = { ' ': ['same', ''], '-': ['del', '−'], '+': ['add', '+'] };
function resubmission(q) {
  const before = q.moderation?.previous;
  if (!before) return '';
  const fields = CHANGE_FIELDS.filter(([key]) => Object.hasOwn(before, key) && JSON.stringify(before[key]) !== JSON.stringify(q[key]));
  const text = (key, value) => (key === 'category' ? categoryLabel(value) : key === 'domains' ? (value ?? []).join('、') : value ?? '');
  const changes = fields.filter(([key]) => key !== 'prompt')
    .map(([key, label]) => `<li><b>${label}</b><del><span data-i18n-ignore>${esc(text(key, before[key]))}</span></del><span><span data-i18n-ignore>${esc(text(key, q[key]))}</span></span></li>`).join('');
  const prompt = fields.some(([key]) => key === 'prompt') ? `<div class="line-diff" data-i18n-ignore>${lineDiff(before.prompt, q.prompt ?? '')
    .map(([op, line]) => `<div class="is-${DIFF_LINES[op][0]}"><span class="line-op">${DIFF_LINES[op][1]}</span><span>${esc(line)}</span></div>`).join('')}</div>` : '';
  const decided = [before.reviewer ? `<span data-i18n-ignore>${esc(before.reviewer)}</span>` : '', before.at ? `${dateHtml(before.at)} <span>拒绝</span>` : ''].filter(Boolean).join(' · ');
  return `${before.reason ? `<div class="question-history"><p class="question-history-head">${icon('alert')}上次意见${decided ? `<span>· ${decided}</span>` : ''}</p><p data-i18n-ignore>${esc(before.reason)}</p></div>` : ''}
    <div class="question-history"><p class="question-history-head">本次改动<span>· ${fields.length ? `<span class="names">${fields.map(([, label]) => `<span>${label}</span>`).join('')}</span>` : '<span>参考图、提交格式或示例结果</span>'}</span></p>${changes ? `<ul class="question-changes">${changes}</ul>` : ''}${prompt}</div>`;
}

// picked: as in workRow; only questions waiting for a decision can be batched.
function reviewQuestionRow(ctx, q, picked) {
  const status = q.moderation?.status ?? 'legacy';
  const shown = ['legacy', 'approved'].includes(status);
  const detail = [q.moderation?.reason, q.moderation?.categories?.length ? `类别：${q.moderation.categories.join('、')}` : '']
    .filter(Boolean).join(' · ');
  const samples = q.samples ?? [];
  return `<article class="submission-question review-question">
    ${picked === undefined ? '' : pickBox(q.id, q.title, picked)}
    <span class="submission-question-mark" aria-hidden="true">${icon('text')}</span>
    <div class="submission-question-body"><h3>${shown ? `<a href="#/${esc(q.id)}" data-i18n-ignore><span data-i18n-ignore>${esc(q.title)}</span></a>` : `<span data-i18n-ignore><span data-i18n-ignore>${esc(q.title)}</span></span>`}${moderationBadge(q.moderation, '', QUESTION_LABELS)}${q.moderation?.previous ? `<span class="badge">重新提交 · 第 ${q.moderation.round} 次</span>` : ''}</h3>
      <p class="summary" data-i18n-ignore>${esc(q.summary)}</p>
      <p class="work-meta"><span>${publisherHtml(ctx, q)}</span>${dateHtml(q.date)}<span>${q.works ?? 0} 件作品</span>${q.category ? `<span>${esc(categoryLabel(q.category))}</span>` : ''}${subcategoryOf(q) ? `<span>${esc(subcategoryOf(q))}</span>` : ''}${subcategoryOf(q) === 'PDF' ? `<span>${esc(TEMPLATE_LABELS.pdf)}</span>` : ''}${domainsOf(q).map((d) => `<span>${esc(d)}</span>`).join('')}</p>
      ${detail ? `<p class="result-reason${status === 'rejected' ? ' is-issue' : ''}">${icon(status === 'rejected' ? 'alert' : 'guide')}<span>${esc(detail)}</span></p>` : ''}
      ${resubmission(q)}
      ${samples.length ? `<ul class="question-samples">${samples.map(sampleRow).join('')}</ul>` : shown ? '' : '<p class="result-reason"><span>没有附带示例结果。</span></p>'}
      ${referenceSheet(q.references, { key: q.id, credit: q.referenceCredit })}
      <details class="prompt-peek"><summary>${icon('guide')}完整提示词</summary><pre>${esc(q.prompt)}</pre></details>
    </div>
    <div class="actions">
      <a class="btn sm" href="#/review/works?task=${encodeURIComponent(q.id)}">本题作品</a>
      ${isSenior() ? `<button class="btn sm" data-q-edit="${esc(q.id)}">编辑</button>` : ''}
      ${shown ? '' : `<button class="btn sm primary" data-q-decide="approved" data-q="${esc(q.id)}">通过</button>`}
      ${status === 'rejected' ? '' : `<button class="btn sm" data-q-decide="rejected" data-q="${esc(q.id)}">拒绝</button>`}
      ${isSenior() ? `<button class="icon-btn" data-q-delete="${esc(q.id)}" title="删除题目" aria-label="删除「${esc(q.title)}」">${icon('trash')}</button>` : ''}
    </div>
  </article>`;
}

// 全部题目: every question with where it stands and what its works are doing. buckets lists the
// review bucket of each of its works.
const CATALOG_FILTERS = { all: '全部', public: '已公开', waiting: '待审核', hidden: '未公开', closed: '不收投稿' };
const catalogIn = (q, filter) => ({ all: true, public: questionShown(q), waiting: questionWaiting(q),
  hidden: !questionShown(q) && !questionWaiting(q), closed: questionShown(q) && !q.acceptsUploads })[filter];
function catalogRow(ctx, q, buckets) {
  const n = (...names) => q.workCounts ? names.reduce((sum, key) => sum + (q.workCounts[key] ?? 0), 0) : buckets.filter((b) => names.includes(b)).length;
  const shown = questionShown(q), waiting = questionWaiting(q);
  const pool = platform.arena[q.id];
  const counts = [['已公开', n('verified')], ['待处理', n('content', 'auto', 'unverified')], ['存疑', n('questioned')], ['已撤下', n('off')]]
    .filter(([, k]) => k).map(([text, k]) => `<span>${text} ${k}</span>`).join('');
  return `<article class="submission-question review-question">
    <span class="submission-question-mark" aria-hidden="true">${icon('text')}</span>
    <div class="submission-question-body"><h3>${shown ? `<a href="#/${esc(q.id)}" data-i18n-ignore><span data-i18n-ignore>${esc(q.title)}</span></a>` : `<span data-i18n-ignore><span data-i18n-ignore>${esc(q.title)}</span></span>`}${shown ? '' : `<span class="status status-${waiting ? 'unverified' : 'questioned'}">${icon(waiting ? 'clock' : 'alert')}${waiting ? '待审核' : '未公开'}</span>`}${shown && !q.acceptsUploads ? '<span class="badge">不收投稿</span>' : ''}</h3>
      <p class="summary" data-i18n-ignore>${esc(q.summary)}</p>
      <p class="work-meta"><span>${publisherHtml(ctx, q)}</span>${q.date ? dateHtml(q.date) : ''}${q.category ? `<span>${esc(categoryLabel(q.category))}</span>` : ''}${subcategoryOf(q) ? `<span>${esc(subcategoryOf(q))}</span>` : ''}${subcategoryOf(q) === 'PDF' ? `<span>${esc(TEMPLATE_LABELS.pdf)}</span>` : ''}${domainsOf(q).map((d) => `<span>${esc(d)}</span>`).join('')}</p>
      <p class="work-meta"><span>${q.works ?? buckets.length} 件作品</span>${counts}${shown ? `<span>盲评池 ${pool?.works ?? 0} 件 · ${pool?.entries ?? 0} 个配置</span>` : ''}</p>
      ${q.moderation?.status === 'rejected' && q.moderation.reason ? `<p class="result-reason is-issue">${icon('alert')}<span><span data-i18n-ignore>${esc(q.moderation.reason)}</span></span></p>` : ''}
    </div>
    <div class="actions">
      <a class="btn sm" href="#/review/works?task=${encodeURIComponent(q.id)}">本题作品</a>
      <button class="btn sm" data-q-edit="${esc(q.id)}">编辑</button>
      ${waiting ? '<a class="btn sm primary" href="#/review/questions">去审核</a>'
        : shown ? `<button class="btn sm" data-q-decide="rejected" data-q="${esc(q.id)}">撤下</button>`
          : `<button class="btn sm" data-q-decide="approved" data-q="${esc(q.id)}">恢复公开</button>`}
      ${q.votes ? '' : `<button class="icon-btn" data-q-delete="${esc(q.id)}" title="删除题目" aria-label="删除「${esc(q.title)}」">${icon('trash')}</button>`}
    </div>
  </article>`;
}

// The question type and domains, shared with the publishing form.
function categoryFields(q) {
  return categoryField(q.category, subcategoryOf(q)) + domainField(platform, domainsOf(q));
}
function bindQuestionCategoryForm(form) {
  syncDomains(form);
  form.addEventListener('change', (event) => {
    if (event.target.matches?.('[name="domains"]')) { syncDomains(form); return; }
    if (event.target.matches?.('[name="category"]')) {
      const cat = event.target.value;
      const enabledSubs = subcategoriesOf(cat).filter((s) => !s.disabled);
      const currentSub = form.querySelector('[name="subcategory"]:checked')?.value ?? '';
      const nextSub = enabledSubs.some((s) => s.name === currentSub) ? currentSub : (enabledSubs[0]?.name ?? '');
      const picker = $('[data-subcategory-picker]', form);
      if (picker) picker.innerHTML = subcategoryFieldHtml(cat, nextSub);
    }
    if (event.target.matches?.('[name="category"], [name="subcategory"]')) {
      const cat = form.querySelector('[name="category"]:checked')?.value ?? '';
      const sub = form.querySelector('[name="subcategory"]:checked')?.value ?? '';
      const musicNotice = $('[data-music-category-notice]', form);
      if (musicNotice) musicNotice.toggleAttribute('data-selected', cat === '音乐');
      const pdfNotice = $('[data-pdf-subcategory-notice]', form);
      if (pdfNotice) {
        const isPdf = cat === '静态网页' && sub === 'PDF';
        pdfNotice.hidden = !isPdf;
        pdfNotice.toggleAttribute('data-selected', isPdf);
      }
    }
  });
}
// A PDF question takes the PDF format; leaving PDF (or the design category) restores the category's own.
function pdfTemplates(q, category, subcategory) {
  const wantPdf = category === '静态网页' && subcategory === 'PDF';
  if (wantPdf === Boolean(q.templates?.includes('pdf'))) return undefined;
  return wantPdf ? ['pdf'] : [...(categoryOf(category)?.templates ?? ['static'])];
}
const questionShown = (q) => ['legacy', 'approved'].includes(q.moderation?.status ?? 'legacy');

// Approving needs no reason and can correct the form and domains; rejecting requires a reason the author will read.
function decideQuestion(q, status, current = () => true) {
  const owner = accountKey();
  // Rejecting a public question takes it and its works off the site until it is approved again.
  const withdraw = status === 'rejected' && questionShown(q)
    ? `这道题已经公开${q.works ? `，有 ${q.works} 件作品` : ''}。撤下后作品随之不再公开，相关投票暂不计入排行榜；重新通过后恢复。` : '';
  return new Promise((resolve) => {
    let saved = false;
    const sheet = openDialog({
      accountBound: true,
      confirmClose: () => $('textarea', sheet.el).value.trim() && '写好的理由还没有提交，关闭后会丢失。',
      title: status === 'approved' ? '通过这道题？' : '拒绝这道题',
      className: status === 'approved' ? 'edit-work-sheet' : 'confirm-sheet',
      onClose: () => resolve(saved),
      body: `<form data-q-form novalidate>
        <p class="sheet-text">「${esc(q.title)}」${status === 'approved' ? '会公开到题库并开放投稿。' : withdraw ? '会从题库撤下，作者会看到下面的理由。' : '不会公开，作者会看到下面的理由。'}</p>
        ${withdraw ? `<p class="review-blocked">${icon('alert')}<span>${esc(withdraw)}</span></p>` : ''}
        ${status === 'approved' ? categoryFields(q) : ''}
        <label class="field"><span class="field-label">理由${status === 'rejected' ? '<i>*</i>' : '<small>选填</small>'}</span><textarea data-i18n-ignore class="input" name="reason" rows="3" maxlength="500"></textarea></label>
        <p class="form-error" role="alert"></p>
        <div class="sheet-actions"><button class="btn" type="button" data-sheet-close>取消</button><button class="btn primary${status === 'rejected' ? ' danger' : ''}" type="submit">${status === 'approved' ? '通过' : '拒绝'}</button></div>
      </form>`,
    });
    const form = $('[data-q-form]', sheet.el);
    bindQuestionCategoryForm(form);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const reason = form.reason.value.trim();
      const error = $('.form-error', form);
      if (status === 'rejected' && !reason) { error.textContent = '请写明拒绝理由'; form.reason.focus(); return; }
      const category = form.category?.value;
      if (status === 'approved' && !category) { error.textContent = '请选择题目类型'; $('[name="category"]', form).focus(); return; }
      // Only a checked option counts: a lone radio's value reads even when it is not chosen.
      const subcategory = form.querySelector('[name="subcategory"]:checked')?.value ?? '';
      const domains = $$('[name="domains"]:checked', form).map((box) => box.value);
      if (status === 'approved' && !domains.length) { error.textContent = '请选择所属领域'; return; }
      const button = $('[type="submit"]', form);
      if (button.disabled || owner !== accountKey()) return;
      const ready = working(button, '提交中…');
      try {
        const templates = pdfTemplates(q, category, subcategory);
        await api(`questions/${encodeURIComponent(q.id)}/moderation`, {
          method: 'POST',
          body: { status, reason, ...(category ? { category, domains, ...(subcategory ? { subcategory } : {}), ...(templates ? { templates } : {}) } : {}) },
        });
        saved = true;
        sheet.close();
        // Settle on success too, so the list refreshes even if the close event never arrives.
        resolve(true);
        if (owner === accountKey() && current()) toast(status === 'approved' ? '题目已通过' : '题目已拒绝');
      } catch (err) {
        error.textContent = err.message;
        ready();
      }
    });
  });
}

// Senior admins correct a question at any stage without changing its review status. A public
// question that already has works keeps its prompt, so those works still answer the same question.
// works: the question's works, for the cover choice.
function editQuestion(q, works = [], current = () => true) {
  const owner = accountKey();
  const locked = questionShown(q) && q.works > 0;
  const covers = works.filter((w) => w.status === 'verified');
  // Reference images belong to the prompt and lock with it.
  const refs = !locked && referencesEnabled() ? referenceEditor({ refs: q.references ?? [], credit: q.referenceCredit ?? '',
    prompt: () => $('[data-q-edit-form] [name="prompt"]')?.value ?? '' }) : null;
  return new Promise((resolve) => {
    let saved = false, edited = () => '';
    const sheet = openDialog({
      accountBound: true,
      confirmClose: () => edited() || refs?.changed() && '题目的改动还没有保存，关闭后会丢失。',
      title: '编辑题目',
      className: 'edit-work-sheet',
      onClose: () => { refs?.destroy(); resolve(saved); },
      body: `<form class="submit-form" data-q-edit-form novalidate>
        <label class="field"><span class="field-label">标题<i>*</i></span><input class="input" name="title" maxlength="70" required value="${esc(q.title)}"></label>
        <label class="field"><span class="field-label">测试简述<i>*</i></span><textarea data-i18n-ignore class="input" name="summary" maxlength="400" rows="2" required>${esc(q.summary ?? '')}</textarea></label>
        ${categoryFields(q)}
        <label class="field"><span class="field-label">完整提示词<i>*</i>${locked ? `<small>已有 ${q.works} 件作品，不能再改</small>` : ''}</span><textarea data-i18n-ignore class="input" name="prompt" maxlength="20000" rows="10" required${locked ? ' readonly' : ''}>${esc(q.prompt ?? '')}</textarea></label>
        ${refs ? '<div data-ref-host></div>' : referenceSheet(q.references, { key: q.id, credit: q.referenceCredit, still: true })}
        <label class="field"><span class="field-label"><input type="checkbox" name="acceptsUploads"${q.acceptsUploads ? ' checked' : ''}> 接受投稿</span><small>关闭后题目照常展示，上传入口停用</small></label>
        ${covers.length ? `<label class="field"><span class="field-label">封面作品<small>题库卡片显示这件作品</small></span><select class="input" name="cover"><option value="">自动（票选代表作，否则按默认规则）</option>${covers.map((w) => `<option data-i18n-ignore value="${esc(w.id)}"${w.id === q.cover ? ' selected' : ''}>${esc(w.modelName)}${w.effort ? ` · ${esc(w.effort)}` : ''} · ${esc(w.title)}</option>`).join('')}</select></label>` : ''}
        <p class="fine">保存不改变审核状态，改动会写入审核记录。</p>
        <p class="form-error" role="alert"></p>
        <div class="sheet-actions"><button class="btn" type="button" data-sheet-close>取消</button><button class="btn primary" type="submit">保存</button></div>
      </form>`,
    });
    const form = $('[data-q-edit-form]', sheet.el);
    bindQuestionCategoryForm(form);
    refs?.mount($('[data-ref-host]', form));
    edited = unsaved(form, '题目的改动还没有保存，关闭后会丢失。');
    form.prompt.addEventListener('input', () => refs?.advise());
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const error = $('.form-error', form);
      if (refs?.blocker()) { error.textContent = refs.blocker(); return; }
      const body = {};
      for (const key of ['title', 'summary', 'prompt']) {
        const value = form.elements.namedItem(key).value;
        if (!value.trim()) { error.textContent = '标题、简述和提示词都不能为空'; return; }
        if (value.trim() !== (q[key] ?? '').trim()) body[key] = key === 'prompt' ? value : value.trim();
      }
      if (locked) delete body.prompt;
      const category = form.category.value;
      if (!category) { error.textContent = '请选择题目类型'; return; }
      if (category !== q.category) body.category = category;
      const subcategory = form.querySelector('[name="subcategory"]:checked')?.value ?? '';
      if (subcategory !== subcategoryOf(q)) body.subcategory = subcategory;
      const templates = pdfTemplates(q, category, subcategory);
      if (templates) body.templates = templates;
      const domains = $$('[name="domains"]:checked', form).map((box) => box.value);
      if (!domains.length) { error.textContent = '请选择所属领域'; return; }
      if ([...domains].sort().join('|') !== [...domainsOf(q)].sort().join('|')) body.domains = domains;
      if (form.acceptsUploads.checked !== Boolean(q.acceptsUploads)) body.acceptsUploads = form.acceptsUploads.checked;
      if (form.cover && (form.cover.value || null) !== (q.cover ?? null)) body.cover = form.cover.value || null;
      if (refs?.changed()) Object.assign(body, { references: refs.value(), referenceCredit: refs.credit() });
      if (!Object.keys(body).length) return sheet.close();
      const button = $('[type="submit"]', form);
      if (button.disabled || owner !== accountKey()) return;
      const ready = working(button);
      try {
        await api(`admin/questions/${encodeURIComponent(q.id)}/meta`, { method: 'POST', body });
        saved = true;
        sheet.close();
        resolve(true);
        if (owner === accountKey() && current()) toast(`已保存：${body.title ?? q.title}`);
      } catch (err) {
        error.textContent = err.message;
        ready();
      }
    });
  });
}

const REVIEW_SUMMARY = {
  questions: '题目只能人工审核，通过后进入题库并开放投稿。确认提示词是一项具体、可比较的生成任务；拒绝时写明理由，作者会看到。示例结果的内容可以在题目里直接审核。',
  content: '只判断能否公开。自动审核没能确定的投稿在这里由人决定：通过后转入「作品核验」，拒绝时写明理由，作者会看到。针对审查模型的提示词注入会被自动拒绝、不进这里；要复查或改判，到「已处理」的「机审拒绝」「疑似注入」。',
  unverified: '内容已通过、还没核验的投稿，最早的在前。核对能否运行、是否符合题目、生成信息是否可信。通过即公开到展览馆，单轮生成且无人工介入的同时进入盲评；无法核实的标记存疑并写明原因。',
  done: '已有结论的作品，每行写明现在在哪里显示。需要改信息或改判时点「管理」；存疑与拒绝的原因对作者可见。',
  log: '最近的审核与管理操作。',
  catalog: '站内的全部题目：发布者、公开状态和作品情况。可以编辑、开关投稿、指定封面、撤下或恢复；已有投票的题目不能删除。',
  works: '查找站内任意作品。信息、展示设置和审核结论都在「管理」里处理；「保存修改」不改变审核结论。',
  members: '站内的全部账号：角色、邮箱和参与情况。可以把成员设为普通或高级管理员，也可以撤销；自己和服务器固定的账号除外。调整即时生效，并记入操作记录。',
};
const WORK_FILTERS = { all: '全部', public: '已公开', content: '内容审核中', unverified: '待核验', questioned: '存疑', off: '已撤下', rejected: '已拒绝' };
const ARENA_FILTERS = { all: '全部盲评状态', in_pool: '在盲评池', off: '已关闭盲评', not_qualified: '生成方式不符', not_ready: '尚不能盲评' };
const REVIEW_EMPTY = { questions: '没有待审核的题目', content: '没有等待人工审核内容的投稿', unverified: '没有等待核验的投稿' };
// Batch decisions per queue: [status, button, done, what it means]. Each item succeeds or fails on its own.
const BULK = {
  content: { path: 'admin/works/batch-moderation', unit: '件', actions: [
    ['approved', '内容通过', '内容已通过', '内容放行后转入「作品核验」；新题目的示例结果等题目通过后再进入。'],
    ['rejected', '拒绝', '内容已拒绝', '作品不会公开，作者会看到理由。']] },
  unverified: { path: 'admin/works/batch-review', unit: '件', actions: [
    ['verified', '通过核验', '已通过核验', '通过核验即公开到展览馆，单轮生成且无人工介入的同时进入盲评。'],
    ['questioned', '标记存疑', '已标记存疑', '存疑原因对作者与访客可见。']] },
  questions: { path: 'admin/questions/batch-moderation', unit: '道', actions: [
    ['approved', '通过', '已通过', '公开到题库并开放投稿，沿用作者选的题目类型和领域。'],
    ['rejected', '拒绝', '已拒绝', '题目不会公开，作者会看到理由。']] },
};

const REVIEW_PAGE_SIZE = 50;
let reviewPreferencesOwner = '';
const reviewPreferences = new Map();

function review(root, ctx) {
  const [routeTab = '', routeQuery = ''] = (ctx.param ?? '').split('?');
  const owner = accountKey();
  if (reviewPreferencesOwner !== owner) { reviewPreferences.clear(); reviewPreferencesOwner = owner; }
  const rememberedPreferences = reviewPreferences.get(routeTab);
  const allowed = { ...todoTabs(), ...DONE_TABS, ...manageTabs() };
  const requestedPanel = Object.hasOwn(allowed, routeTab) ? routeTab : Object.hasOwn(FILTER_TABS, routeTab) ? 'done' : 'default';
  const state = { works: null, audit: [], questions: [], error: '', tab: requestedPanel === 'default' ? 'unverified' : requestedPanel,
    resolvedPanel: null, counts: null, filterCounts: {}, total: 0, scopeTotal: 0, autoTotal: 0, questionChoices: [], domainChoices: [],
    filter: FILTER_TABS[routeTab] ?? 'all', picked: new Set(), pages: {},
    catalog: { filter: 'all', query: '', category: '', domain: '', sort: 'latest' }, members: membersState(),
    managed: { filter: 'all', query: new URLSearchParams(routeQuery).get('q') ?? '', task: new URLSearchParams(routeQuery).get('task') ?? '', arena: 'all', sort: 'latest' } };
  if (rememberedPreferences) {
    state.filter = rememberedPreferences.filter;
    state.pages = { ...rememberedPreferences.pages };
    Object.assign(state.catalog, rememberedPreferences.catalog);
    Object.assign(state.managed, rememberedPreferences.managed);
    Object.assign(state.members, rememberedPreferences.members);
  }
  if (routeQuery) Object.assign(state.managed, { query: new URLSearchParams(routeQuery).get('q') ?? '', task: new URLSearchParams(routeQuery).get('task') ?? '' });
  const rememberPreferences = () => reviewPreferences.set(routeTab, { filter: state.filter, pages: { ...state.pages }, catalog: { ...state.catalog }, managed: { ...state.managed },
    members: Object.fromEntries(['filter', 'query', 'email', 'active', 'sort'].map((key) => [key, state.members[key]])) });
  // Each response already contains one page; never slice it again on the client.
  const pageItems = (items) => items;
  const pagination = (items, key = state.tab) => {
    const total = key === 'auto' ? state.autoTotal : state.total;
    const pages = Math.max(1, Math.ceil(total / REVIEW_PAGE_SIZE)), page = state.pages[key] ?? 1;
    return pages > 1 ? `<nav class="review-pagination" aria-label="列表分页"><button type="button" class="btn sm" data-review-page="${esc(key)}" data-page="${page - 1}"${page === 1 ? ' disabled' : ''}>上一页</button><span>第 ${page} / ${pages} 页 · 共 ${total} 项</span><button type="button" class="btn sm" data-review-page="${esc(key)}" data-page="${page + 1}"${page === pages ? ' disabled' : ''}>下一页</button></nav>` : '';
  };
  const mergeWork = (w) => ({ ...ctx.packagedWork(w.task, w.id), ...w });
  const settle = (data, members = false) => {
    if (members) Object.assign(state.members, { list: data.users, error: '', total: data.total, scopeTotal: data.scopeTotal, filterCounts: data.filterCounts, paged: true });
    const questions = data.questions ?? [];
    Object.assign(state, { works: [...new Map([...(data.works ?? []), ...(data.autoWorks ?? []), ...questions.flatMap((q) => q.samples ?? [])].map((w) => [pickId(w), mergeWork(w)])).values()],
      questions, audit: data.audit ?? [], error: '', counts: data.counts ?? state.counts, filterCounts: data.filterCounts ?? {},
      total: data.total ?? 0, scopeTotal: data.scopeTotal ?? data.total ?? 0, autoTotal: data.autoTotal ?? 0,
      questionChoices: data.questionChoices ?? [], domainChoices: data.domainChoices ?? [], resolvedPanel: members ? 'members' : data.panel });
    state.pages[members ? 'members' : data.panel] = data.page ?? 1;
    if (data.autoPage) state.pages.auto = data.autoPage;
  };
  function listPath() {
    const panel = state.resolvedPanel ?? requestedPanel;
    const values = panel === 'members' ? state.members : panel === 'works' ? state.managed : panel === 'catalog' ? state.catalog : {};
    const params = new URLSearchParams({ page: String(state.pages[panel] ?? 1), pageSize: String(REVIEW_PAGE_SIZE) });
    if (panel !== 'members') params.set('panel', panel);
    if (panel === 'content') params.set('autoPage', String(state.pages.auto ?? 1));
    for (const key of ['filter', 'task', 'arena', 'sort', 'category', 'domain', 'email', 'active']) {
      let value = values[key];
      if (key === 'email' && value === 'none') value = 'unbound';
      if (value) params.set(key, value);
    }
    if (values.query) params.set('q', values.query);
    if (panel === 'done') params.set('filter', state.filter);
    if (panel !== 'members' && globalThis.SAME_PROMPT_CONFIG?.guidedVoting === true) params.set('guided', '1');
    return `${panel === 'members' ? 'admin/users' : 'review'}?${params}`;
  }
  const known = isStaff() ? recall(listPath()) : null;
  if (known) settle(known, requestedPanel === 'members');
  let active = true, request = 0, controller = null, loadingRequest = null, searchTimer = null;
  let detailRequest = 0, detailController = null, detailPromise = null, detailPath = '', advance = null, openingDetail = '';
  const detailQuestions = new Map();
  const questionContext = () => [...new Map([...state.questionChoices, ...state.questions, ...detailQuestions.values()].map((q) => [q.id, q])).values()];
  const current = () => active && owner === accountKey() && isStaff();
  // A decision redraws this list at once. The public catalog, which is far larger, is read again when
  // the reviewer pauses or leaves, so working through a queue does not read it once per item.
  let staleTimer = 0, stale = '';
  function later(reason) { stale = reason; clearTimeout(staleTimer); staleTimer = setTimeout(catchUp, 5000); }
  function catchUp() {
    clearTimeout(staleTimer);
    const reason = stale;
    stale = '';
    if (reason && owner === accountKey()) void refreshPlatform(reason);
  }
  // The button last used: a decision that takes its row off the list hands the focus to the next row.
  let place = null;
  const focusPlace = () => { if (document.activeElement === document.body) atSpot(root, place)?.focus({ preventScroll: true }); };
  function cancelDetail() { detailRequest++; detailController?.abort(); detailController = null; detailPromise = null; detailPath = ''; openingDetail = ''; }
  function cancelLoad(cancelDetails = true) {
    request++; controller?.abort(); controller = null; loadingRequest = null;
    if (cancelDetails) { cancelDetail(); advance = null; }
  }
  // A failed first read replaces the list; a failed refresh keeps the last list under a notice.
  const failureHtml = (whole) => (!state.error ? '' : whole
    ? `<div class="board-empty review-error" role="alert">${icon('alert')}<p class="board-empty-title">审核列表没有载入</p><p>${esc(state.error)}</p><button type="button" class="btn sm" data-review-retry>${icon('reload')}重试</button></div>`
    : `<div class="review-load-error" role="alert">${icon('alert')}<span>${esc(state.error)}</span><button type="button" class="btn sm ghost" data-review-retry>重试</button></div>`);
  function paintResults() {
    const key = state.tab === 'members' ? 'member' : state.tab === 'works' ? 'managed' : state.tab === 'catalog' ? 'catalog' : '';
    const results = key && root.querySelector(`[data-${key}-results]`);
    if (!results || state.works === null) return draw();
    const chips = root.querySelector(`[data-${key}-chips]`);
    chips.innerHTML = key === 'member' ? memberChips(state.members) : key === 'managed' ? managedChips() : catalogChips();
    results.ariaBusy = null;
    results.innerHTML = state.error ? failureHtml(false)
      : key === 'member' ? memberResults(state.members) + pagination(state.members.list, 'members') : key === 'managed' ? managedResults() : catalogResults();
    const heading = root.querySelector('.work-manage-heading h3 span');
    if (heading) heading.textContent = String(state.scopeTotal);
    syncBulk();
    ctx.settleImages();
    rememberPreferences();
  }
  function load(arriving = false, replace = false, partial = false, preserveDetail = false) {
    if (loadingRequest && !replace) return loadingRequest;
    if (replace) cancelLoad(!preserveDetail);
    const version = ++request;
    state.error = '';
    if (!current()) { draw(); return Promise.resolve(); }
    const path = listPath(), members = path.startsWith('admin/users?');
    const reading = new AbortController();
    controller = reading;
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; reading.abort(); }, 15000);
    const before = JSON.stringify(state);
    const results = partial && root.querySelector(`[data-${state.tab === 'members' ? 'member' : state.tab === 'works' ? 'managed' : 'catalog'}-results]`);
    // The rows stay, dimmed, until the new ones are here.
    const waiting = results || replace && !preserveDetail && root.querySelector('[data-review-list]');
    if (waiting) waiting.ariaBusy = 'true';
    loadingRequest = (async () => {
      try {
        let data = await apiRemembered(path, { signal: reading.signal });
        if (!current() || version !== request) return;
        const panel = members ? 'members' : data.panel;
        const last = Math.max(1, Math.ceil(data.total / REVIEW_PAGE_SIZE));
        const lastAuto = Math.max(1, Math.ceil((data.autoTotal ?? 0) / REVIEW_PAGE_SIZE));
        // Decisions and deletions can remove the last row of the last page.
        if (data.page > last || panel === 'content' && data.autoPage > lastAuto) {
          state.resolvedPanel = panel;
          state.pages[panel] = Math.min(data.page, last);
          state.pages.auto = Math.min(data.autoPage ?? 1, lastAuto);
          data = await apiRemembered(listPath(), { signal: reading.signal });
          if (!current() || version !== request) return;
        }
        settle(data, members);
      } catch (error) {
        if (!current() || version !== request) return;
        state.error = timedOut ? '审核列表加载超时，请重试。' : error.message;
      } finally {
        clearTimeout(timer);
        if (version === request) { controller = null; loadingRequest = null; }
      }
      if (!current() || version !== request) return;
      if (!arriving || JSON.stringify(state) !== before) partial ? keepFocus(root, paintResults) : draw();
      ctx.settleImages();
      if (advance) {
        const { bucket, doneKey } = advance;
        advance = null;
        const next = queue(bucket).find((w) => pickId(w) !== doneKey && canDecide(w));
        if (next) void open(next, bucket);
      }
    })();
    return loadingRequest;
  }
  // Details are fetched only for an explicit open. Repeated clicks share the read; a new
  // selection, route change or identity change cancels it before it can open a stale sheet.
  function readDetail(path) {
    if (detailPromise && detailPath === path) return detailPromise;
    const opening = openingDetail;
    cancelDetail();
    openingDetail = opening;
    const version = ++detailRequest, reading = new AbortController();
    detailController = reading; detailPath = path;
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; reading.abort(); }, 15000);
    detailPromise = api(path, { signal: reading.signal }).then((data) => current() && version === detailRequest ? data : null, (error) => {
      if (current() && version === detailRequest) toast(timedOut ? '详情加载超时，请重试。' : error.message, { error: true });
      return null;
    }).finally(() => {
      clearTimeout(timer);
      if (version === detailRequest) { detailController = null; detailPromise = null; detailPath = ''; }
    });
    return detailPromise;
  }
  const workDetail = (work) => readDetail(`admin/works/${encodeURIComponent(work.task)}/${encodeURIComponent(work.id)}`);
  const filterCount = (filter) => state.filterCounts[filter] ?? 0;
  const queue = (bucket) => (state.works ?? []).filter((w) => bucket === 'done' ? true : (w.bucket ?? reviewBucket(ctx, w, state.questions)) === bucket);
  const waitingQuestions = () => state.questions;
  const tabCount = (id) => state.counts?.[id] ?? 0;
  // Batch switches on the decided list: only where every row needs the same next step.
  const doneBulk = () => (state.tab === 'done' ? { noarena: 'arena-on', off: 'restore' }[state.filter] : null);
  // What the batch checkboxes of the current queue can select.
  const pickable = () => (state.tab === 'questions' ? pageItems(waitingQuestions()).map((q) => q.id)
    : state.tab === 'works' ? pageItems(managedWorks()).filter(displayReady).filter(canDecide).map(pickId)
    : state.tab === 'done' ? (doneBulk() ? pageItems(queue('done')).filter(canDecide).filter((w) => doneBulk() !== 'arena-on' || w.arena?.state === 'off').map(pickId) : [])
      : BULK[state.tab] ? pageItems(queue(state.tab)).filter(canDecide).map(pickId) : []);
  const taskOf = (w) => ctx.DATA.tasks.find((t) => t.id === w.task) ?? state.questions?.find((q) => q.id === w.task) ?? state.questionChoices.find((q) => q.id === w.task);
  const displayReady = (w) => w.status === 'verified' && !held(w) && !w.entertainment_route && ctx.DATA.tasks.some((t) => t.id === w.task);
  const arenaState = (w) => !displayReady(w) ? 'not_ready' : w.arena?.state ?? 'not_ready';
  const managedWorks = () => state.works ?? [];
  function managedRow(w) {
    const key = esc(pickId(w)), task = taskOf(w), model = ctx.modelOf(w);
    const bucket = w.bucket ?? reviewBucket(ctx, w, state.questions ?? []);
    const hidden = !ctx.inGallery(w.task, w.id);
    const href = hidden && w.scene ? esc(w.scene) : `#/${esc(w.task)}/${esc(w.id)}`;
    const issue = ['questioned', 'rejected'].includes(bucket);
    const checkLabel = held(w) ? '内容' : bucket === 'sample' || !ctx.DATA.tasks.some((t) => t.id === w.task) ? '题目' : '核验';
    const checkText = held(w) ? { pending: '自动审核中', review: '待人工复核', rejected: '未通过' }[w.moderation.status]
      : checkLabel === '题目' ? bucket === 'rejected' ? '未通过 / 未公开' : '尚未公开'
        : { unverified: '待核验', questioned: '存疑', verified: '已验证', off: '已验证', rejected: '未通过' }[bucket] ?? '待核验';
    const ready = displayReady(w), selectable = ready && canDecide(w);
    const arena = arenaState(w), arenaText = { in_pool: '在盲评池', off: '已关闭', not_qualified: '生成方式不符', not_ready: '尚不能盲评' }[arena] ?? '尚不能盲评';
    const pickHint = !canDecide(w) ? '需要管理员权限' : !ready ? '通过审核并公开题目后可批量管理展示' : `选择「${w.title}」`;
    return `<article class="work-row is-pickable work-managed-row" data-status="${esc(w.status)}">
      <label class="row-pick"><input type="checkbox"${selectable ? ` data-pick="${key}"` : ' disabled'}${state.picked.has(pickId(w)) ? ' checked' : ''} aria-label="${esc(pickHint)}" title="${esc(pickHint)}"></label>
      ${thumb(ctx, w, { link: false })}<div class="work-main">
        <p class="result-model">${brandMark(model, 'brand-mark sm')}<b data-i18n-ignore>${esc(model.name)}</b>${w.effort ? `<span class="badge" data-i18n-ignore>${esc(w.effort)}</span>` : ''}</p>
        <h3><a href="${href}"${hidden && w.scene ? ' target="_blank" rel="noopener"' : ''} data-i18n-ignore>${esc(w.title)}</a></h3>
        <p class="work-meta"><span data-i18n-ignore>${esc(task?.title ?? w.task)}</span> · ${publisherHtml(ctx, w)}${w.addedAt ? ` · ${dateHtml(w.addedAt)}` : ''}${w.mine ? ' · 本人作品' : ''}</p>
        <p class="work-state"><span${issue ? ' class="is-issue"' : ''}><small>${checkLabel}</small>${esc(checkText)}</span><span${ready && galleryOn(w) ? '' : ' class="is-muted"'}><small>展览馆</small>${ready && galleryOn(w) ? '已公开' : '未公开'}</span><span${arena === 'in_pool' ? '' : ' class="is-muted"'}${w.arena?.reason ? ` title="${esc(w.arena.reason)}"` : ''}><small>盲评</small>${arenaText}</span></p>
      </div><div class="work-side"><button class="btn sm" type="button" data-manage-work="${key}">管理</button></div>
    </article>`;
  }
  function managedChips() {
    return Object.entries(WORK_FILTERS).map(([id, label]) => `<button class="chip" type="button" data-managed-filter="${id}" aria-pressed="${state.managed.filter === id}">${label}<span>${state.filterCounts[id] ?? 0}</span></button>`).join('');
  }
  function managedResults() {
    const works = managedWorks(), total = state.scopeTotal;
    const bulk = pickable().length ? `<div class="bulk-bar" data-bulk-bar><label class="row-pick"><input type="checkbox" data-pick-all aria-label="全选当前页可管理的作品"></label><span data-bulk-count></span><span class="bulk-actions">${['gallery-on', 'hide', 'arena-off'].map((action, i) => `<button class="btn sm${i ? '' : ' primary'}" type="button" data-bulk-face="${action}" disabled>${FACE_ACTIONS[action][0]}</button>`).join('')}</span></div>` : '';
    return `<p class="work-manage-list-meta">显示 ${state.total} / ${total} 件作品${works.some((w) => !canDecide(w)) ? ' · 需要管理员权限' : ''}</p>${bulk}
      ${works.length ? `<div class="work-list">${pageItems(works).map(managedRow).join('')}</div>${pagination(works)}` : '<div class="board-empty"><p class="board-empty-title">没有匹配的作品</p><button class="btn sm" type="button" data-managed-reset>清除筛选</button></div>'}`;
  }
  function managedList() {
    const taskTitles = new Map([...ctx.DATA.tasks, ...state.questionChoices, ...state.questions].map((t) => [t.id, t.title]));
    for (const w of state.works ?? []) if (!taskTitles.has(w.task)) taskTitles.set(w.task, w.task);
    const options = (items, current) => items.map(([id, label]) => `<option value="${esc(id)}"${id === current ? ' selected' : ''}>${esc(label)}</option>`).join('');
    return `<div class="work-management"><div class="work-manage-heading"><h3>全部作品<span>${state.scopeTotal}</span></h3></div>
      <div class="work-manage-tools"><label class="collection-search">${icon('search')}<input type="search" data-managed-search aria-label="搜索作品、模型或发布者" placeholder="搜索作品、模型或发布者" value="${esc(state.managed.query)}"></label>
        <select name="task" data-managed-select aria-label="按题目筛选">${options([['', '全部题目'], ...taskTitles], state.managed.task)}</select>
        <select name="arena" data-managed-select aria-label="按盲评状态筛选">${options(Object.entries(ARENA_FILTERS), state.managed.arena)}</select>
        <select name="sort" data-managed-select aria-label="作品排序">${options([['latest', '最新在前'], ['oldest', '最早在前'], ['title', '按作品名称']], state.managed.sort)}</select></div>
      <div class="chips work-manage-filters" data-managed-chips>${managedChips()}</div><div class="work-manage-results" data-managed-results>${managedResults()}</div></div>`;
  }
  // Preserve input focus while filters and search redraw only the result area.
  function updateManaged() {
    if (!active || owner !== accountKey() || !root.querySelector('[data-managed-results]')) return;
    clearTimeout(searchTimer);
    state.pages.works = 1;
    state.picked.clear();
    rememberPreferences();
    return load(false, true, true);
  }
  // 全部题目, laid out like 全部作品: the search and selects set the scope the chips count within.
  const catalogQuestions = () => state.questions;
  function catalogChips() {
    return Object.entries(CATALOG_FILTERS).map(([id, label]) => `<button class="chip" type="button" data-catalog-filter="${id}" aria-pressed="${state.catalog.filter === id}">${label}<span>${state.filterCounts[id] ?? 0}</span></button>`).join('');
  }
  function catalogResults() {
    const questions = catalogQuestions(), total = state.scopeTotal;
    const buckets = new Map();
    for (const w of state.works ?? []) {
      if (!buckets.has(w.task)) buckets.set(w.task, []);
      buckets.get(w.task).push(reviewBucket(ctx, w, state.questions ?? []));
    }
    return `<p class="work-manage-list-meta">显示 ${state.total} / ${total} 道题目</p>
      ${questions.length ? `<div class="submission-questions">${pageItems(questions).map((q) => catalogRow(ctx, q, buckets.get(q.id) ?? [])).join('')}</div>${pagination(questions)}` : '<div class="board-empty"><p class="board-empty-title">没有匹配的题目</p><button class="btn sm" type="button" data-catalog-reset>清除筛选</button></div>'}`;
  }
  function catalogList() {
    const domains = state.domainChoices;
    const options = (items, current) => items.map(([id, label]) => `<option value="${esc(id)}"${id === current ? ' selected' : ''}>${esc(label)}</option>`).join('');
    return `<div class="work-management"><div class="work-manage-heading"><h3>全部题目<span>${state.scopeTotal}</span></h3></div>
      <div class="work-manage-tools"><label class="collection-search">${icon('search')}<input type="search" data-catalog-search aria-label="搜索题目、提示词或发布者" placeholder="搜索题目、提示词或发布者" value="${esc(state.catalog.query)}"></label>
        <select name="category" data-catalog-select aria-label="按题目类型筛选">${options([['', '全部类型'], ...CATEGORIES.filter((c) => c.judging !== 'benchmark' || globalThis.SAME_PROMPT_CONFIG?.guidedVoting === true).map((c) => [c.name, c.label])], state.catalog.category)}</select>
        <select name="domain" data-catalog-select aria-label="按领域筛选">${options([['', '全部领域'], ...domains.map((d) => [d, d])], state.catalog.domain)}</select>
        <select name="sort" data-catalog-select aria-label="题目排序">${options([['latest', '最新在前'], ['oldest', '最早在前'], ['title', '按题目名称'], ['works', '作品最多']], state.catalog.sort)}</select></div>
      <div class="chips work-manage-filters" data-catalog-chips>${catalogChips()}</div><div class="work-manage-results" data-catalog-results>${catalogResults()}</div></div>`;
  }
  // Preserve input focus while filters and search redraw only the result area.
  function updateCatalog() {
    if (!active || owner !== accountKey() || !root.querySelector('[data-catalog-results]')) return;
    clearTimeout(searchTimer);
    state.pages.catalog = 1;
    state.picked.clear();
    rememberPreferences();
    return load(false, true, true);
  }
  const draw = () => keepFocus(root, render);
  function render() {
    clearTimeout(searchTimer);
    if (!platform.user) return signedOut(root, ctx, '请先登录管理员账号');
    if (!isStaff()) {
      root.innerHTML = `${ctx.pageStart({ ...ACCOUNT, section: 'me', heading: '审核', nav: accountNav(ctx, 'review'), crumbs: [{ text: '个人中心', href: '#/me' }, { text: '审核' }] })}<section class="account-empty">${icon('shield')}<h2>只有管理员可以审核作品</h2><p>管理员由高级管理员授予。</p><a class="btn primary" href="#/questions">回到题库${icon('right')}</a></section>${ctx.pageEnd()}`;
      return;
    }
    // Without a tab in the address, open the first queue that has work waiting.
    const todo = todoTabs(), manage = manageTabs();
    const tab = state.resolvedPanel ?? state.tab;
    if (state.works !== null) platform.review = {
      questions: tabCount('questions'), content: tabCount('content'), unverified: tabCount('unverified'),
    };
    // The selection belongs to one queue and drops what has left it.
    if (state.tab !== tab) state.picked.clear();
    state.tab = tab;
    const ids = pickable();
    for (const id of state.picked) if (!ids.includes(id)) state.picked.delete(id);
    const bulkButtons = doneBulk() ? `<button class="btn sm primary" type="button" data-bulk-face="${doneBulk()}" disabled>${FACE_ACTIONS[doneBulk()][0]}</button>`
      : (BULK[tab]?.actions ?? []).map(([status, label], i) => `<button class="btn sm${i ? '' : ' primary'}" type="button" data-bulk="${status}" disabled>${label}</button>`).join('');
    const bulk = bulkButtons && ids.length ? `<div class="bulk-bar" data-bulk-bar><label class="row-pick"><input type="checkbox" data-pick-all aria-label="全选当前页"></label><span data-bulk-count></span><span class="bulk-actions">${bulkButtons}</span></div>` : '';
    const works = state.works ?? [];
    const byKey = new Map(works.map((w) => [pickId(w), w]));
    const questions = state.questions ?? [];
    const questionTitles = new Map([...ctx.DATA.tasks, ...state.questionChoices, ...questions].map((q) => [q.id, q.title]));
    const rows = (bucket) => pageItems(queue(bucket), bucket).map((w) => workRow(ctx, w, { bucket: bucket === 'done' ? w.bucket ?? reviewBucket(ctx, w, questions) : bucket, questions,
      picked: bucket === tab && ids.includes(pickId(w)) ? state.picked.has(pickId(w)) : undefined })).join('');
    // An empty queue points to the next one that still has work.
    const count = (id) => state.counts?.[id] ?? platform.review?.[id];
    const nextQueue = Object.hasOwn(todo, tab) ? Object.keys(todo).find((id) => id !== tab && count(id) > 0) : undefined;
    const empty = (text) => `<div class="board-empty review-empty"><p class="board-empty-title">${text}</p>${nextQueue ? `<p>其他队列还有待处理的项目。</p>
      <a class="btn sm" href="#/review/${nextQueue}"><span>${todo[nextQueue]}</span><span class="review-count is-due">${count(nextQueue)}</span>${icon('right')}</a>` : ''}</div>`;
    // A logged work links to its gallery page, or to its preview while it is not in the gallery.
    const auditWork = (w, id) => !w ? `<span class="muted">${esc(id)}（已删除）</span>`
      : ctx.inGallery(w.task, w.id) ? `<a href="#/${esc(w.task)}/${esc(w.id)}" data-i18n-ignore>${esc(w.title)}</a>`
        : w.scene ? `<a href="${esc(w.scene)}" target="_blank" rel="noopener" data-i18n-ignore>${esc(w.title)}</a>` : esc(w.title);
    let list;
    if (tab === 'log') {
      list = state.audit.length ? `<ol class="audit">${state.audit.map((row) => `<li>${timeHtml(row.at)}<span class="audit-actor" data-i18n-ignore>${esc(row.actor)}</span><b>${esc(ACTIONS[row.action] ?? row.action)}</b><span class="audit-work" data-i18n-ignore>${!row.work && row.action?.startsWith('question-') && row.task ? esc(questionTitles.get(row.task) ?? row.task) : ''}${row.work ? auditWork(byKey.get(`${row.task}/${row.work}`), row.work) : ''}${row.detail ? ` · <span data-i18n-ignore>${esc(row.detail)}</span>` : ''}</span></li>`).join('')}</ol>${pagination(state.audit)}` : '<p class="muted">还没有记录。</p>';
    } else if (tab === 'questions') {
      const waiting = waitingQuestions();
      list = `${waiting.length ? `${bulk}<div class="submission-questions">${pageItems(waiting).map((q) => reviewQuestionRow(ctx, q, state.picked.has(q.id))).join('')}</div>${pagination(waiting)}` : empty(REVIEW_EMPTY.questions)}
          ${isSenior() ? '<p class="fine">处理过的题目在<a href="#/review/catalog">全部题目</a>里。</p>' : ''}`;
    } else if (tab === 'catalog') {
      list = catalogList();
    } else if (tab === 'works') {
      list = managedList();
    } else if (tab === 'members') {
      list = memberList(state.members, state.members.list ? pagination(state.members.list, 'members') : '');
    } else if (tab === 'content') {
      const waiting = rows('content'), auto = rows('auto');
      list = `${waiting ? `${bulk}<div class="work-list">${waiting}</div>${pagination(queue('content'), 'content')}` : empty(REVIEW_EMPTY.content)}
        ${auto ? `<h3 class="review-subhead">自动审核中 · ${state.autoTotal}<small>完成后会自动转入「作品核验」或回到这里，也可以提前人工审核</small></h3><div class="work-list is-muted">${auto}</div>${pagination(queue('auto'), 'auto')}` : ''}`;
    } else if (tab === 'done') {
      const chips = `<div class="chips work-filters">${Object.entries(DONE_FILTERS).map(([id, text]) => `<button class="chip" type="button" data-filter="${id}" aria-pressed="${id === state.filter}">${text}<span>${filterCount(id)}</span></button>`).join('')}</div>`;
      const shown = rows('done');
      list = `${chips}${shown ? `${bulk}<div class="work-list">${shown}</div>${pagination(queue('done'))}` : empty(state.filter === 'all' ? '还没有核验过的作品' : `没有${DONE_FILTERS[state.filter]}的作品`)}`;
    } else {
      const shown = rows(tab);
      list = shown ? `${bulk}<div class="work-list">${shown}</div>${pagination(queue(tab))}` : empty(REVIEW_EMPTY[tab]);
    }
    // One row of tabs: the queues with what is waiting, then what has been decided, then management.
    const link = ([id, text], counted) => {
      const n = counted ? count(id) : undefined;
      return `<a href="#/review/${id}"${id === tab ? ' aria-current="page"' : ''}><span>${text}</span>${n === undefined ? '' : `<span class="review-count${n ? ' is-due' : ''}">${n}</span>`}</a>`;
    };
    const groups = [Object.entries(todo).map((entry) => link(entry, true)), Object.entries(DONE_TABS).map((entry) => link(entry, false)),
      Object.entries(manage).map((entry) => link(entry, false))].filter((group) => group.length);
    const due = Object.keys(todo).map(count);
    const caption = due.every((n) => n === undefined) ? '' : due.some((n) => n > 0) ? `<span class="collection-caption">待处理 ${due.reduce((sum, n) => sum + (n ?? 0), 0)} 项</span>`
      : '<span class="collection-caption">没有待处理的项目</span>';
    root.innerHTML = `${ctx.pageStart({ ...ACCOUNT, section: 'me', heading: '审核', nav: accountNav(ctx, 'review'),
      crumbs: [{ text: '个人中心', href: '#/me' }, { text: '审核' }], caption: caption || '<span class="collection-caption">审核与管理</span>' })}
      <section class="submission-section review-page">
        <nav class="review-nav" aria-label="审核分类">${groups.map((group) => group.join('')).join('<span class="review-nav-divider" aria-hidden="true"></span>')}</nav>
        <p class="review-hint">${REVIEW_SUMMARY[tab]}</p>
        ${failureHtml(state.works === null)}
        ${state.works === null ? state.error ? '' : '<p class="muted review-loading">正在载入…</p>' : `<div data-review-list>${list}</div>`}
      </section>
    ${ctx.pageEnd()}`;
    showCurrentTabs(root);
    setPageTitle(['审核', ctx.DATA.title]);
    syncBulk();
    rememberPreferences();
  }
  // Updates the batch bar in place, so ticking boxes keeps the scroll position.
  function syncBulk() {
    const bar = root.querySelector('[data-bulk-bar]');
    if (!bar) return;
    const n = state.picked.size, total = pickable().length;
    const all = bar.querySelector('[data-pick-all]');
    all.checked = n > 0 && n === total;
    all.indeterminate = n > 0 && n < total;
    const unit = BULK[state.tab]?.unit ?? '件';
    const faces = Boolean(bar.querySelector('[data-bulk-face]'));
    bar.querySelector('[data-bulk-count]').textContent = `${n ? `已选 ${n} ${unit}` : `全选当前页（${total} ${unit}）`}${faces && (n > 200 || total > 200) ? ' · 每批最多 200 件，请缩小选择范围' : ''}`;
    $$('[data-bulk], [data-bulk-face]', bar).forEach((button) => { button.disabled = !n || faces && n > 200; });
  }
  // After a decision in a queue, the oldest remaining work of that queue opens right away.
  const nextIn = (bucket, doneKey) => () => {
    if (!active || owner !== accountKey()) return '';
    const next = queue(bucket).find((w) => pickId(w) !== doneKey && canDecide(w));
    focusPlace();
    if (next) { open(next, bucket); return ''; }
    if ((state.counts?.[bucket] ?? 0) > 0) {
      advance = { bucket, doneKey };
      void load(false, true, false, true);
      return '';
    }
    return bucket === 'content' ? ' · 内容队列已清空' : ' · 核验队列已清空';
  };
  function changedWork(work) {
    if (!active || owner !== accountKey()) return;
    cancelLoad();
    const current = state.works?.find((item) => pickId(item) === pickId(work));
    if (current) {
      const before = current.bucket;
      Object.assign(current, work);
      current.bucket = reviewBucket(ctx, current, questionContext());
      if (before !== current.bucket && state.counts) {
        if (Object.hasOwn(state.counts, before)) state.counts[before] = Math.max(0, state.counts[before] - 1);
        if (Object.hasOwn(state.counts, current.bucket)) state.counts[current.bucket]++;
      }
    }
    draw();
  }
  const removedWork = (key) => () => {
    cancelLoad();
    state.works = state.works?.filter((w) => pickId(w) !== key) ?? null;
    draw();
    focusPlace();
  };
  // bucket: the queue the work was opened from; a verdict there opens that queue's next work.
  async function open(work, bucket = null) {
    const key = pickId(work);
    if (openingDetail === key) return;
    openingDetail = key;
    try {
      const data = await workDetail(work);
      if (!data || !current() || openingDetail !== key) return;
      if (data.question) detailQuestions.set(data.question.id, data.question);
      const full = mergeWork(data.work), questions = questionContext();
      openWorkManagement(ctx, full, { questions, audit: data.audit ?? [], onChanged: changedWork, onRemoved: removedWork(key), refresh: later,
        onDecided: ['content', 'unverified'].includes(bucket) ? nextIn(bucket, key) : undefined });
    } finally { if (openingDetail === key) openingDetail = ''; }
  }
  // One face switch for a row, or for every selected row of the decided list (all or none).
  let switchingFaces = false;
  async function switchFaces([label, faces, done], works, undoable = true) {
    if (!works.length || switchingFaces) return;
    if (works.some((w) => !canDecide(w))) return toast('需要管理员权限');
    switchingFaces = true;
    try {
      if (works.length > 1 && !(await confirmDialog({ accountBound: true, title: `${label} ${works.length} 件？`, message: works.map((w) => `「${w.title}」`).join('、'), confirm: label }))) return;
      if (!active && works.length > 1 || owner !== accountKey()) return;
      if (works.length > 1) {
        await api('admin/works/batch-face-settings', { method: 'POST', body: { works: works.map(({ task, id }) => ({ task, id })), ...faces } });
        if (owner !== accountKey()) return;
        toast(`${works.length} 件${done}`);
        if (active) { state.picked.clear(); void load(false, true, false, true); }
      } else {
        const work = await switchFace(works[0], faces, `${done}：${works[0].title}`,
          undoable && ((before) => switchFaces(['', before, '已撤销'], [{ ...works[0], ...before }], false)));
        if (owner !== accountKey()) return;
        const changed = Object.assign({ ...works[0] }, work);
        updateRememberedReviewWork(changed);
        changedWork(changed);
      }
      later('review');
      if (!active) catchUp();
    } catch (error) {
      toast(error.message, { error: true });
    } finally {
      switchingFaces = false;
      if (active && owner === accountKey()) syncBulk();
    }
  }
  // One decision for every selected item of the current queue. The server decides each item on
  // its own; the ones that failed stay selected and are listed with their reasons.
  function bulkDecide(status) {
    const tab = state.tab, { path, unit, actions } = BULK[tab];
    const [, label, done, meaning] = actions.find(([s]) => s === status);
    const keyOf = (item) => (tab === 'questions' ? item.id : pickId(item));
    const items = [...state.picked].map((id) => (tab === 'questions' ? state.questions : state.works).find((item) => keyOf(item) === id)).filter(Boolean);
    const needsReason = ['rejected', 'questioned'].includes(status);
    let extra = '';
    if (tab === 'unverified' && status === 'verified') {
      const noEffort = items.filter((w) => !w.effort).length, noProvider = items.filter((w) => !ctx.providerOf(w)).length;
      const missing = [noEffort && `${noEffort} 件缺推理档位`, noProvider && `${noProvider} 件缺服务商`].filter(Boolean).join('、');
      extra = `<p class="sheet-text">${missing ? `其中 ${missing}，可以在下面统一补上，否则会失败。` :'所选作品的推理档位和服务商都已登记。'}</p>
        <div class="field-row">
          <label class="field"><span class="field-label">推理档位<small>留空保持各自原值</small></span><input class="input" name="effort" maxlength="20" data-suggest="bulk-efforts" role="combobox" aria-autocomplete="list" aria-expanded="false" autocomplete="off"><datalist id="bulk-efforts">${effortOptions().map((e) => `<option value="${esc(e)}"></option>`).join('')}</datalist></label>
          <label class="field"><span class="field-label">服务商<small>留空保持各自原值</small></span><select class="input" name="providerId"><option value="">保持原值</option>${[...ctx.PROVIDERS.values()].map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></label>
        </div>
        <p class="fine">填写的项会覆盖所选全部作品的对应信息；其他必填信息不完整的作品会保留待处理，需要逐件打开补齐。</p>`;
    }
    if (tab === 'questions' && status === 'approved') {
      const missing = items.filter((q) => !q.category || !domainsOf(q).length).length;
      if (missing) extra = `<p class="sheet-text">其中 ${missing} 道还没有题目类型或领域，会失败，需要先编辑或单独通过。</p>`;
    }
    const name = (item) => esc(item.title) + (tab === 'questions' ? '' : ` <span>${esc(item.modelName ?? '')}</span>`);
    const sheet = openDialog({
      accountBound: true,
      confirmClose: () => $('textarea', sheet.el).value.trim() && '写好的理由还没有提交，关闭后会丢失。',
      title: `${label} ${items.length} ${unit}`,
      className: 'confirm-sheet bulk-sheet',
      body: `<form novalidate>
        <p class="sheet-text">${esc(meaning)}</p>
        <ul class="bulk-list">${items.map((item) => `<li>${name(item)}</li>`).join('')}</ul>
        ${extra}
        <label class="field"><span class="field-label">${status === 'questioned' ? '存疑原因' : '理由'}${needsReason ? '<i>*</i><small>所选各项共用</small>' : '<small>选填</small>'}</span><textarea data-i18n-ignore class="input" name="reason" rows="3" maxlength="500"></textarea></label>
        <p class="form-error" role="alert"></p>
        <div class="sheet-actions"><button class="btn" type="button" data-sheet-close>取消</button><button class="btn primary${status === 'rejected' ? ' danger' : ''}" type="submit">${label}</button></div>
      </form>`,
    });
    const form = $('form', sheet.el);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const error = $('.form-error', form);
      const reason = form.reason.value.trim();
      if (needsReason && !reason) { error.textContent = status === 'questioned' ? '请写明存疑原因，作者和访客都会看到' : '请写明拒绝理由'; form.reason.focus(); return; }
      const meta = {};
      if (form.effort?.value.trim()) meta.effort = form.effort.value.trim();
      if (form.providerId?.value) meta.providerId = form.providerId.value;
      const incomplete = [];
      const ready = tab === 'unverified' && status === 'verified' ? items.filter((w) => {
        const fields = document.createElement('form');
        const task = ctx.DATA.tasks.find((t) => t.id === w.task) ?? state.questions?.find((q) => q.id === w.task);
        fields.innerHTML = workFieldsHtml(ctx, task, { ...w, ...(meta.effort ? { effort: meta.effort } : {}), ...(meta.providerId ? { provider: meta.providerId } : {}) });
        const { error: problem } = readWorkFields(fields, task);
        if (problem) incomplete.push({ task: w.task, id: w.id, ok: false, error: { message: problem } });
        return !problem;
      }) : items;
      const body = tab === 'questions' ? { ids: items.map((q) => q.id), status, reason }
        : { works: ready.map(({ task, id }) => ({ task, id })), status, reason, ...(Object.keys(meta).length ? { meta } : {}) };
      const button = $('[type="submit"]', form);
      if (button.disabled || owner !== accountKey()) return;
      const release = working(button, '提交中…');
      let results = [];
      try {
        if (ready.length) ({ results } = await api(path, { method: 'POST', body }));
        results.push(...incomplete);
      } catch (err) {
        error.textContent = err.status === 404 ? '后端暂不支持批量处理。' : err.message;
        release();
        return;
      }
      sheet.close();
      if (!active || owner !== accountKey()) {
        if (owner === accountKey()) await refreshPlatform(tab === 'questions' ? 'question' : 'review');
        return;
      }
      const failed = results.filter((r) => !r.ok);
      const resultKey = (r) => (tab === 'questions' ? r.id : `${r.task}/${r.id}`);
      state.picked = new Set(failed.map(resultKey));
      const succeeded = results.length - failed.length;
      if (failed.length) {
        const title = (r) => items.find((item) => keyOf(item) === resultKey(r))?.title ?? r.id;
        openDialog({
          accountBound: true,
          title: `${succeeded} ${unit}${done}，${failed.length} ${unit}未处理`,
          className: 'confirm-sheet bulk-sheet',
          body: `<p class="sheet-text">未处理的仍保持选中，可以单独打开处理。</p>
            <ul class="bulk-list">${failed.map((r) => `<li>${esc(title(r))} <span>${esc(r.error?.message ?? '处理失败')}</span></li>`).join('')}</ul>
            <div class="sheet-actions"><button class="btn primary" type="button" data-sheet-close>知道了</button></div>`,
        });
      } else {
        toast(`${succeeded} ${unit}${done}`);
      }
      later(tab === 'questions' ? 'question' : 'review');
      await load(false, true, false, true);
    });
  }
  // Question edits, decisions and deletions; returns false when the click is not one of them.
  async function questionAction(e) {
    const decide = e.target.closest('[data-q-decide]');
    const remove = e.target.closest('[data-q-delete]');
    const edit = e.target.closest('[data-q-edit]');
    const id = decide?.dataset.q ?? remove?.dataset.qDelete ?? edit?.dataset.qEdit;
    let q = id && state.questions?.find((item) => item.id === id);
    if (!q) return false;
    const action = edit ?? decide ?? remove;
    if (action.disabled) return true;
    action.disabled = true;
    const path = `questions/${encodeURIComponent(q.id)}`;
    try {
      if (edit) {
        const data = await readDetail(`admin/questions/${encodeURIComponent(q.id)}`);
        if (!data || !current()) return true;
        q = data.question;
        if (!(await editQuestion(q, data.works ?? [], current))) return true;
      }
      if (decide && !(await decideQuestion(q, decide.dataset.qDecide, () => active))) return true;
      if (remove) {
        if (!(await confirmDialog({ accountBound: true, title: '删除这道题？', message: `「${q.title}」会从题库中移除并写入审核记录${q.works ? `，${q.works} 件作品随之删除` : ''}。已有投票的题目不能删除。`, confirm: '删除', danger: true }))) return true;
        if (!active || owner !== accountKey()) return true;
        await api(path, { method: 'DELETE' });
        if (active && owner === accountKey()) toast('题目已删除');
      }
    } catch (err) {
      if (active && owner === accountKey()) toast(err.message, { error: true });
      return true;
    } finally {
      action.disabled = false;
    }
    if (owner !== accountKey()) return true;
    later('question');
    if (!active) { catchUp(); return true; }
    if (state.tab === 'questions' && !edit) {
      // The decided question leaves the queue at once; the next page of the queue follows.
      state.questions = state.questions.filter((item) => item !== q);
      state.total--;
      if (state.counts) state.counts.questions = Math.max(0, state.counts.questions - 1);
      draw();
    }
    focusPlace();
    await load(false, true, state.tab === 'catalog', true);
    focusPlace();
    return true;
  }
  function updateMembers() {
    if (!current() || !root.querySelector('[data-member-results]')) return;
    clearTimeout(searchTimer);
    state.pages.members = 1;
    rememberPreferences();
    return load(false, true, true);
  }
  root.onchange = (e) => {
    const memberSelect = e.target.closest('[data-member-select]');
    if (memberSelect) {
      state.members[memberSelect.name] = memberSelect.value;
      return updateMembers();
    }
    const select = e.target.closest('[data-managed-select]');
    if (select) {
      state.managed[select.name] = select.value;
      return updateManaged();
    }
    const catalogSelect = e.target.closest('[data-catalog-select]');
    if (catalogSelect) {
      state.catalog[catalogSelect.name] = catalogSelect.value;
      return updateCatalog();
    }
    const box = e.target.closest('[data-pick], [data-pick-all]');
    if (!box) return;
    if (box.dataset.pick !== undefined) {
      if (box.checked) state.picked.add(box.dataset.pick);
      else state.picked.delete(box.dataset.pick);
    } else {
      state.picked = new Set(box.checked ? pickable() : []);
      $$('[data-pick]', root).forEach((item) => { item.checked = box.checked; });
    }
    syncBulk();
  };
  // Typing in a management list redraws its results only, so the search keeps its focus. An input
  // method's unfinished text is not searched.
  root.oninput = (e) => {
    if (e.isComposing) return;
    const memberSearch = e.target.closest('[data-member-search]');
    if (memberSearch) {
      state.members.query = memberSearch.value.trim();
      clearTimeout(searchTimer);
      searchTimer = setTimeout(updateMembers, 150);
      return;
    }
    const managed = e.target.closest('[data-managed-search]');
    if (managed) {
      state.managed.query = managed.value.trim();
      clearTimeout(searchTimer);
      searchTimer = setTimeout(updateManaged, 150);
      return;
    }
    const search = e.target.closest('[data-catalog-search]');
    if (!search) return;
    state.catalog.query = search.value.trim();
    clearTimeout(searchTimer);
    searchTimer = setTimeout(updateCatalog, 150);
  };
  root.addEventListener?.('compositionend', root.oninput);
  root.onclick = async (e) => {
    place = spotOf(root, e.target) ?? place;
    if (e.target.closest('[data-review-retry]')) {
      state.error = '';
      draw();
      return load(false, true);
    }
    const paging = e.target.closest('[data-review-page]');
    if (paging) {
      clearTimeout(searchTimer);
      state.pages[paging.dataset.reviewPage] = Number(paging.dataset.page);
      state.picked.clear();
      rememberPreferences();
      await load(false, true, ['members', 'works', 'catalog'].includes(state.tab));
      return showTop(root.querySelector('[data-review-list]'));
    }
    const managedFilter = e.target.closest('[data-managed-filter]');
    if (managedFilter) {
      state.managed.filter = managedFilter.dataset.managedFilter;
      return updateManaged();
    }
    if (e.target.closest('[data-managed-reset]')) {
      Object.assign(state.managed, { filter: 'all', query: '', task: '', arena: 'all' });
      state.pages.works = 1;
      state.picked.clear();
      draw();
      return load(false, true);
    }
    const memberFilter = e.target.closest('[data-member-filter]');
    if (memberFilter) {
      state.members.filter = memberFilter.dataset.memberFilter;
      return updateMembers();
    }
    if (e.target.closest('[data-member-reset]')) {
      Object.assign(state.members, { filter: 'all', query: '', email: '', active: '' });
      state.pages.members = 1;
      draw();
      return load(false, true);
    }
    const manageMember = e.target.closest('[data-manage-member]');
    if (manageMember) {
      const member = state.members.list?.find((m) => m.id === manageMember.dataset.manageMember);
      if (member) openMember(member, { audit: state.audit, onSaved: () => { later('review'); void load(false, true, true, true); } });
      return;
    }
    const manageWork = e.target.closest('[data-manage-work]');
    if (manageWork) {
      const w = state.works?.find((item) => pickId(item) === manageWork.dataset.manageWork);
      if (!w) return;
      // Verdicts in a queue open its next work; 全部作品 and a sample inside its question card do not.
      const bucket = state.tab === 'works' || manageWork.closest('.review-question') ? null : reviewBucket(ctx, w, state.questions ?? []);
      manageWork.disabled = true;
      try { await open(w, bucket); }
      finally { manageWork.disabled = false; }
      return;
    }
    const bulk = e.target.closest('[data-bulk]');
    if (bulk) return bulkDecide(bulk.dataset.bulk);
    const filter = e.target.closest('[data-filter]');
    if (filter) {
      state.filter = filter.dataset.filter;
      state.pages.done = 1;
      state.picked.clear();
      return load(false, true);
    }
    const catalogFilter = e.target.closest('[data-catalog-filter]');
    if (catalogFilter) {
      state.catalog.filter = catalogFilter.dataset.catalogFilter;
      return updateCatalog();
    }
    if (e.target.closest('[data-catalog-reset]')) {
      Object.assign(state.catalog, { filter: 'all', query: '', category: '', domain: '' });
      state.pages.catalog = 1;
      draw();
      return load(false, true);
    }
    const bulkFace = e.target.closest('[data-bulk-face]');
    if (bulkFace) return switchFaces(FACE_ACTIONS[bulkFace.dataset.bulkFace], (state.works ?? []).filter((w) => state.picked.has(pickId(w))));
    const face = e.target.closest('[data-face]');
    if (face) {
      const work = state.works?.find((w) => pickId(w) === face.dataset.work);
      return work && switchFaces(FACE_ACTIONS[face.dataset.face], [work]);
    }
    if (await questionAction(e)) return;
    const button = e.target.closest('[data-delete]');
    const work = button && state.works?.find((w) => pickId(w) === button.dataset.delete);
    if (!work) return;
    button.disabled = true;
    try { await withdrawWork(work, Boolean(ctx.packagedWork(work.task, work.id)), { isCurrent: current, onRemoved: removedWork(pickId(work)), refresh: later }); }
    catch (error) { if (current()) toast(error.message, { error: true }); }
    finally { button.disabled = false; }
  };
  draw();
  const loading = load(true);
  return { review: true, ready: state.works === null ? loading : null,
    onPlatformChange(reason) {
      if (['activity', 'session', 'session-ready', 'stale'].includes(reason)) return;
      if (reason === 'reconnect' && !state.error && state.works !== null) return;
      return load(false, true, false, ['review', 'question', 'delete'].includes(reason));
    },
    destroy() {
      rememberPreferences(); active = false; cancelLoad(); clearTimeout(searchTimer); catchUp();
      root.removeEventListener?.('compositionend', root.oninput);
      root.onclick = null; root.onchange = null; root.oninput = null;
    } };
}

// Unified user profile (#/u/<id>[/<tab>]) and fused personal center (#/me[/<tab>]) in guided-trial.
function profileNav(ctx, userId, isSelf, current, counts) {
  const base = `#/u/${encodeURIComponent(userId)}`;
  return ctx.sideNav(isSelf ? '个人中心' : '用户主页', [
    [base, 'user', PROFILE_TABS.overview, current === 'overview'],
    [`${base}/works`, 'grid', isSelf ? ME_TABS.works : PROFILE_TABS.works, current === 'works', counts?.works || undefined],
    [`${base}/questions`, 'text', isSelf ? ME_TABS.questions : PROFILE_TABS.questions, current === 'questions', counts?.questions || undefined],
    ...(isSelf && isStaff() ? [['#/review', 'shield', '审核', false, reviewCount() || undefined]] : []),
    ...(!isSelf && isSenior() ? [['#/review/members', 'shield', '全部成员', false]] : []),
  ]);
}

function publicLevelLine(u) {
  const level = u.level ?? levelOf(u);
  const since = u.levelSince ? `<time data-i18n-date="${esc(u.levelSince)}">${esc(formatDate(u.levelSince))}</time>` : '';
  const badge = `<span class="sr">等级 ${level}</span>${levelBadge(level)}`;
  const trusted = u.trusted ? ' <span class="badge is-accent">可信成员</span>' : '';
  if (level === 1) {
    const how = u.levelSource === 'exam' ? '<span>通过资格考试</span>' : u.levelSource === 'admin' ? '<span>由管理员设为 Lv1</span>' : '';
    return `<p class="profile-level"><span>${badge}</span>${trusted}${how ? `<span>${since ? `${since} ` : ''}${how}</span>` : ''}</p>`;
  }
  return `<p class="profile-level"><span>${badge}</span>${trusted}</p>`;
}

function adminMemberSummary(m) {
  const { verified = 0, questioned = 0, pending = 0, rejected = 0 } = m.works ?? {};
  const total = verified + questioned + pending + rejected;
  const parts = [`已核验 ${verified}`, questioned && `存疑 ${questioned}`, pending && `待审 ${pending}`, rejected && `拒绝 ${rejected}`].filter(Boolean).map((text) => `<span>${text}</span>`).join(' · ');
  const examLine = m.exam?.passedAt ? `通过考试 · ${dateHtml(m.exam.passedAt)}`
    : m.exam?.attempts ? `${m.exam.attempts} 次 · 最高 ${m.exam.bestCorrect}/${m.exam.questionCount}` : '未参加';
  const quota = m.pendingLimit === null ? '不限' : `${m.pendingLimit} 件${m.trusted ? ' · 可信成员' : ''}`;
  return `<section class="profile-bindings profile-admin-card" aria-labelledby="admin-member-title">
    <div class="profile-section-head">
      <div><h2 id="admin-member-title">成员管理</h2><p>仅高级管理员可见 · 调整等级即时生效并记入审核记录</p></div>
    </div>
    <dl class="facts profile-admin-facts">
      <div><dt>登录账号</dt><dd data-i18n-ignore>@${esc(m.name)}${m.fixed ? ' · <span>服务器固定</span>' : ''}</dd></div>
      <div><dt>邮箱</dt><dd>${m.email ? `<span data-i18n-ignore>${esc(m.email)}</span> · <span>${m.emailVerified ? '已验证' : '未验证'}</span>` : '未绑定'}</dd></div>
      <div><dt>最近活跃</dt><dd>${m.lastSeenAt ? timeHtml(m.lastSeenAt) : '暂无活跃记录'}</dd></div>
      <div><dt>投稿概览</dt><dd><span>${total} 件</span>${total ? ` · ${parts}` : ''}</dd></div>
      ${(m.level ?? 0) < 2 ? `<div><dt>资格考试</dt><dd>${examLine}</dd></div>` : ''}
      <div><dt>待审额度</dt><dd>${quota}</dd></div>
    </dl>
  </section>`;
}

function profileWorkRow(ctx, w, { staff = false, questions = [] } = {}) {
  const task = ctx.DATA.tasks.find((t) => t.id === w.task) ?? questions.find((q) => q.id === w.task);
  const model = ctx.modelOf({ model: w.model, modelName: w.modelName, vendor: w.vendor });
  const inGallery = ctx.inGallery(w.task, w.id);
  const href = inGallery ? `#/${esc(w.task)}/${esc(w.id)}` : (w.scene ? esc(w.scene) : '');
  const variant = task?.promptVariants?.find((v) => v.id === w.promptVariant);
  const bucket = staff ? (w.bucket ?? reviewBucket(ctx, w, questions)) : null;
  const taskLink = ctx.DATA.tasks.some((t) => t.id === w.task)
    ? `<a class="author-inline-link" href="#/${esc(w.task)}" data-i18n-ignore>${esc(task?.title ?? w.task)}</a>`
    : `<span data-i18n-ignore>${esc(task?.title ?? w.task)}</span>`;
  return `<article class="work-row" data-status="${esc(w.status)}">
    ${thumb(ctx, w, { link: inGallery })}
    <div class="work-main">
      <p class="result-model">${brandMark(model, 'brand-mark sm')}<b data-i18n-ignore>${esc(w.modelName)}</b>${w.effort ? `<span class="badge" data-i18n-ignore>${esc(w.effort)}</span>` : ''}${staff ? moderationBadge(w.moderation, HELD.work[w.moderation?.status]) : ''}${statusBadge(w.status, { always: true, reason: w.reason })}</p>
      <h3>${href ? `<a href="${href}"${inGallery ? '' : ' target="_blank" rel="noopener"'} data-i18n-ignore>${esc(w.title)}</a>` : `<span data-i18n-ignore>${esc(w.title)}</span>`}</h3>
      <p class="work-meta">${taskLink}${variant ? ` · <span data-i18n-ignore>${esc(variant.label)}</span>` : ''}${ctx.sourceLine(w) ? ` · ${sourceHtml(ctx, w)}` : w.tool ? ` · 作者原始声明：<span data-i18n-ignore>${esc(w.tool)}</span>` : ''}${w.addedAt ? ` · ${dateHtml(w.addedAt)}` : ''}</p>
      ${staff ? `${contentNote(w) || (bucket === 'rejected' ? `<p class="result-reason is-issue">${icon('alert')}<span>所属题目未通过审核，作品不会公开。</span></p>` : '')}
        ${['verified', 'off'].includes(bucket) ? `<p class="result-reason${bucket === 'off' ? ' is-issue' : ''}">${icon(bucket === 'off' ? 'alert' : 'check')}<span>${doneHtml(w)}</span></p>` : ''}` : ''}
      ${w.reason ? `<p class="result-reason is-issue">${icon('alert')}<span data-i18n-ignore>${esc(w.reason)}</span></p>` : ''}
    </div>
    <div class="work-side">
      ${reactionSummary(w)}
      ${staff ? `<div class="actions">${adminAction(w, bucket)}</div>` : ''}
    </div>
  </article>`;
}

function profileQuestionRow(ctx, q, { canManage = false } = {}) {
  const shown = questionShown(q), waiting = questionWaiting(q);
  const worksCount = q.works ?? ctx.DATA.tasks.find((item) => item.id === q.id)?.results.filter(ctx.interactive).length ?? 0;
  return `<article class="submission-question${canManage ? ' review-question' : ''}">
    <span class="submission-question-mark" aria-hidden="true">${icon('text')}</span>
    <div class="submission-question-body">
      <h3>${shown ? `<a href="#/${esc(q.id)}" data-i18n-ignore>${esc(q.title)}</a>` : `<span data-i18n-ignore>${esc(q.title)}</span>`}${canManage && !shown ? `<span class="status status-${waiting ? 'unverified' : 'questioned'}">${icon(waiting ? 'clock' : 'alert')}${waiting ? '待审核' : '未公开'}</span>` : ''}${shown && q.acceptsUploads === false ? '<span class="badge">不收投稿</span>' : ''}</h3>
      <p class="summary" data-i18n-ignore>${esc(q.summary)}</p>
      <p class="work-meta">${[categoryLabel(q.category), subcategoryOf(q), ...(subcategoryOf(q) === 'PDF' ? [TEMPLATE_LABELS.pdf] : []), ...domainsOf(q)].filter(Boolean).map((label) => `<span>${esc(label)}</span>`).join('')}${q.date ? dateHtml(q.date) : ''}${shown || canManage ? `<span>${worksCount} 件作品</span>` : ''}${canManage && q.votes ? `<span>${q.votes} 票</span>` : ''}</p>
      ${canManage && q.moderation?.status === 'rejected' && q.moderation.reason ? `<p class="result-reason is-issue">${icon('alert')}<span data-i18n-ignore>${esc(q.moderation.reason)}</span></p>` : ''}
    </div>
    <div class="actions">
      ${canManage ? `<button class="btn sm" type="button" data-q-edit="${esc(q.id)}">编辑</button>
        ${waiting ? `<button class="btn sm primary" type="button" data-q-decide="approved" data-q="${esc(q.id)}">通过</button><button class="btn sm" type="button" data-q-decide="rejected" data-q="${esc(q.id)}">拒绝</button>`
          : shown ? `<button class="btn sm" type="button" data-q-decide="rejected" data-q="${esc(q.id)}">撤下</button>`
            : `<button class="btn sm" type="button" data-q-decide="approved" data-q="${esc(q.id)}">恢复公开</button>`}
        ${q.votes ? '' : `<button class="icon-btn" type="button" data-q-delete="${esc(q.id)}" title="删除题目" aria-label="删除「${esc(q.title)}」">${icon('trash')}</button>`}`
        : `${shown ? `<a class="btn sm" href="#/${esc(q.id)}">查看题目${icon('next')}</a>` : ''}`}
    </div>
  </article>`;
}

// The search, filter and page of each list, so coming back from a work returns to the same place. One
// account's searches are never kept for the next.
const profileLists = new Map();
let profileListsOwner = '';
// A short list needs no search.
const SEARCH_FROM = 9;

function userProfile(root, ctx, { userId, tab: rawTab, fromMe = false }) {
  const tab = Object.hasOwn(PROFILE_TABS, rawTab ?? '') ? rawTab : 'overview';
  let targetId = fromMe ? (platform.user?.id ?? '') : (userId ?? '');
  const empty = {
    user: null, viewer: null, counts: { questions: 0, works: 0 }, votes: 0,
    activity: null, receivedReactions: null, joinedAt: null, email: undefined,
    adminMember: null, roleAudit: [],
    works: null, questions: null, total: 0, scopeTotal: 0, page: 1, pageSize: PROFILE_PAGE_SIZE,
    filterCounts: {}, error: '', notFound: false,
  };
  const state = { owner: accountKey(), editing: false, filter: 'all', query: '', shown: PROFILE_PAGE_SIZE, ...empty };
  if (profileListsOwner !== state.owner) { profileLists.clear(); profileListsOwner = state.owner; }
  const listKey = `${targetId}/${tab}`;
  Object.assign(state, profileLists.get(listKey));
  let active = true, request = 0, reading = null, reloadQueued = false, controller = null, searchTimer = null, listOnly = false;
  let detailRequest = 0, detailController = null, openingDetail = '';

  const isSelf = () => Boolean(platform.user && targetId && platform.user.id === targetId);
  const current = () => active && state.owner === accountKey();

  function cancelDetail() { detailRequest++; detailController?.abort(); detailController = null; openingDetail = ''; }

  // The server sends an author all of their works at once, with the stage of each: they are searched and
  // filtered here. Every other list comes a page at a time.
  const localList = () => tab === 'works' && isSelf() && !isStaff();
  function buildPath() {
    const params = new URLSearchParams({ view: tab });
    if (tab === 'questions' || tab === 'works' && !localList()) {
      params.set('page', String(state.page));
      params.set('pageSize', String(PROFILE_PAGE_SIZE));
      if (state.filter && state.filter !== 'all') params.set('filter', state.filter);
      if (state.query) params.set('q', state.query);
    }
    return `guided/users/${encodeURIComponent(targetId)}?${params}`;
  }

  function load(afterWrite = false) {
    if (reading) {
      reloadQueued ||= afterWrite;
      return reading;
    }
    const task = read().finally(() => {
      if (reading !== task) return;
      reading = null;
      if (active && reloadQueued) { reloadQueued = false; void load(); }
    });
    reading = task;
    return task;
  }

  async function read() {
    clearTimeout(poll);
    const version = ++request;
    if (state.owner !== accountKey()) {
      if (fromMe) targetId = platform.user?.id ?? '';
      Object.assign(state, { owner: accountKey(), editing: false, filter: 'all', query: '', shown: PROFILE_PAGE_SIZE, ...empty });
      draw();
    }
    if (!targetId) {
      state.notFound = !fromMe;
      return draw();
    }
    const owner = state.owner;
    const abort = new AbortController();
    controller = abort;
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; abort.abort(); }, 15000);
    const before = JSON.stringify(state);
    try {
      let data = await apiRemembered(buildPath(), { signal: abort.signal });
      if (!active || version !== request || owner !== accountKey()) return;
      // The last row of the last page is gone: show the page before it.
      if (data.page > 1 && !data[tab].length) {
        state.page = Math.max(1, Math.ceil(data.total / PROFILE_PAGE_SIZE));
        data = await apiRemembered(buildPath(), { signal: abort.signal });
        if (!active || version !== request || owner !== accountKey()) return;
      }
      Object.assign(state, data, { error: '', notFound: false });
      if (isSelf() && tab === 'overview' && data.email !== undefined) state.email = data.email;
    } catch (error) {
      if (!active || version !== request || owner !== accountKey() || (error.name === 'AbortError' && !timedOut)) return;
      if (error.status === 404) {
        state.notFound = true;
        state.error = '';
      } else {
        state.error = timedOut ? '用户主页加载超时，请重试。' : error.message;
      }
    } finally {
      clearTimeout(timer);
      if (controller === abort) controller = null;
    }
    const partial = listOnly && !state.error && !state.notFound && root.querySelector('[data-profile-list]');
    listOnly = false;
    if (partial) paintList();
    else if (!state.editing && (state.error || state.notFound || JSON.stringify(state) !== before)) draw();
    watch();
  }
  // Another search, filter or page redraws the chips and rows only: the search box stays as it is, so
  // typing, and an input method's unfinished text, is never interrupted.
  function listChanged({ page = 1, shown = PROFILE_PAGE_SIZE } = {}) {
    Object.assign(state, { page, shown });
    profileLists.set(listKey, { filter: state.filter, query: state.query, page, shown });
    if (localList()) return paintList();
    const list = root.querySelector('[data-profile-list]');
    if (list) list.ariaBusy = 'true';
    listOnly = true;
    return load(true);
  }
  function paintList() {
    const list = root.querySelector('[data-profile-list]');
    keepFocus(root, () => { list.ariaBusy = null; list.innerHTML = tab === 'works' ? worksList() : questionsList(); });
    ctx.settleImages();
    drawnReactions = reactionsKey();
  }

  let poll = 0, polls = 0;
  function watch() {
    clearTimeout(poll);
    if (!active || !isSelf() || tab !== 'works' || document.visibilityState === 'hidden' || polls >= 40 || !(state.works ?? []).some((w) => w.moderation?.status === 'pending')) return;
    poll = setTimeout(async () => {
      polls++;
      await load();
      watch();
    }, 15000);
  }
  const visibility = () => {
    if (document.visibilityState === 'hidden') clearTimeout(poll);
    else if (targetId) void load();
  };
  document.addEventListener('visibilitychange', visibility);

  const reactionsKey = () => JSON.stringify((state.works ?? []).map((w) => platform.reactions?.counts[`${w.task}/${w.id}`] ?? {}));
  let drawnReactions = '';

  function paginationHtml() {
    const pages = Math.max(1, Math.ceil((state.total ?? 0) / (state.pageSize || PROFILE_PAGE_SIZE)));
    if (pages <= 1) return '';
    return `<nav class="review-pagination" aria-label="列表分页"><button type="button" class="btn sm" data-profile-page="${state.page - 1}"${state.page <= 1 ? ' disabled' : ''}>上一页</button><span>第 ${state.page} / ${pages} 页 · 共 ${state.total} 项</span><button type="button" class="btn sm" data-profile-page="${state.page + 1}"${state.page >= pages ? ' disabled' : ''}>下一页</button></nav>`;
  }

  function renderOverview() {
    const self = isSelf();
    const u = state.user ?? (self ? { ...platform.user, nickname: platform.user.nickname || platform.user.name } : null);
    if (!u) return `<p class="muted">${state.error ? '资料暂时未能载入。' : '正在载入用户资料…'}</p>`;
    const name = u.nickname || u.name || '';
    const activity = state.activity;
    const received = state.receivedReactions;
    const canManageRole = Boolean(state.viewer?.canManageRole && !self && state.adminMember);
    return `<section class="profile-settings" aria-label="个人资料">
      ${self && platform.site?.avatars?.length
        ? `<button class="avatar profile-avatar" type="button" data-edit-avatar tabindex="-1" aria-hidden="true">${avatarFace(u.avatar, name)}<span class="avatar-change">更换</span></button>`
        : `<span class="avatar profile-avatar" role="img" aria-label="${esc(name)}的头像">${avatarFace(u.avatar, name)}</span>`}
      <div class="profile-main">
        ${self && state.editing ? `<form class="profile-form" data-profile-form>
          <label class="field-label" for="profile-nickname">昵称</label>
          <div class="profile-name-row"><input class="input" id="profile-nickname" name="nickname" value="${esc(name)}" required maxlength="24" autocomplete="nickname"><button class="btn primary" type="submit">保存</button><button class="btn" type="button" data-edit-cancel>取消</button></div>
          <p class="form-error" data-profile-error role="alert" hidden></p>
        </form>` : `<p class="profile-name"><b data-i18n-ignore>${esc(name)}</b>${self ? `<button class="btn sm ghost" type="button" data-edit-name>编辑昵称</button>${platform.site?.avatars?.length ? '<button class="btn sm ghost" type="button" data-edit-avatar>更换头像</button>' : ''}` : ''}</p>`}
        <p class="profile-account">${self ? `<span>登录账号</span> <span data-i18n-ignore>${esc(platform.user.name)}</span> · ` : state.adminMember ? `<span data-i18n-ignore>@${esc(state.adminMember.name)}</span> · ` : ''}${state.joinedAt || u.joinedAt ? `<span>加入</span> ${dateHtml(state.joinedAt ?? u.joinedAt)}` : ''}</p>
        ${self ? levelLine(platform.user) : publicLevelLine(u)}
      </div>
      ${self ? '<button class="link profile-logout" type="button" data-logout>退出登录</button>'
        : canManageRole ? '<button class="btn sm" type="button" data-manage-member>管理等级</button>' : ''}
    </section>
    ${self ? `<section class="profile-bindings" aria-labelledby="bindings-title">
      <div class="profile-section-head"><h2 id="bindings-title">账号绑定</h2><p>注册时绑定，用于找回密码与账号安全验证，可随时更换</p></div>
      <div class="binding-list">
        <div class="binding-row"><span class="binding-icon">${icon('mail')}</span><div class="binding-main"><b>邮箱</b><span>${state.email === undefined ? '正在载入…' : state.email ? esc(maskEmail(state.email)) : '未绑定 · 绑定后才能上传和发起题目'}</span></div>
          <button class="btn sm" type="button" data-bind="email"${state.email === undefined ? ' disabled' : ''}>${state.email ? '更换' : '绑定'}</button></div>
      </div>
    </section>` : ''}
    ${canManageRole ? adminMemberSummary(state.adminMember) : ''}
    <section class="profile-activity" aria-labelledby="activity-title">
      <div class="profile-section-head"><h2 id="activity-title">活跃热力图</h2><p>近一年 <b>${activity ? activity.total : '—'}</b> 次参与 · <b>${activity ? activity.activeDays : '—'}</b> 天活跃</p></div>
      ${activity ? activityCalendar(activity) : `<p class="muted">${state.error ? '活跃记录暂时未能载入。' : '正在载入活跃记录…'}</p>`}
      <div class="activity-foot"><p data-activity-day>发起题目、提交作品、盲评与送出表情 · 北京时间</p><div class="activity-legend" aria-hidden="true">少${[0, 1, 2, 3, 4].map((level) => `<span class="activity-day" data-level="${level}"></span>`).join('')}多</div></div>
    </section>
    <section class="profile-reactions" aria-labelledby="received-title">
      <div><h2 id="received-title">获得的表情</h2><p>作品收到了 <b>${received ? received.total : '—'}</b> 个回应</p></div>
      <div class="received-emojis">${platform.site.emojis.map((emoji) => `<div class="received-emoji" title="${stickerName(emoji)}">${sticker(emoji)}<b>${received ? received.counts[emoji] ?? 0 : '—'}</b></div>`).join('')}</div>
    </section>`;
  }

  const chipRow = (filters, counts) => {
    const used = Object.entries(filters).filter(([key]) => key === 'all' || key === state.filter || counts?.[key] > 0);
    return used.length > 1 ? `<div class="chips work-filters">${used.map(([key, label]) => `<button class="chip" type="button" data-profile-filter="${key}" aria-pressed="${state.filter === key}">${label}<span>${counts?.[key] ?? 0}</span></button>`).join('')}</div>` : '';
  };
  const noMatch = (title) => `<div class="board-empty"><p class="board-empty-title">${title}</p><button class="btn sm" type="button" data-profile-reset>清除筛选</button></div>`;
  // The search is part of the page, the chips and rows of the list that is redrawn (paintList).
  const listSection = (total, label, list) => `<section class="submission-section">
      ${total >= SEARCH_FROM || state.query ? `<div class="profile-list-tools"><label class="collection-search">${icon('search')}<input type="search" data-profile-search aria-label="${label}" placeholder="${label}" value="${esc(state.query)}"></label></div>` : ''}
      <div data-profile-list>${list}</div>
    </section>`;
  const emptyList = (title, text, action = '') => `<section class="submission-section"><div class="submission-empty"><b>${title}</b><p>${text}</p>${action}</div></section>`;
  // What a Lv0 member needs before the first upload or question.
  const examLink = `<a class="btn sm" href="#/exam">去考试${icon('right')}</a>`;

  function renderWorks() {
    if (state.works === null) return `<section class="submission-section"><p class="muted">${state.error ? '作品暂时未能载入。' : '正在载入作品…'}</p></section>`;
    if (!state.counts.works) {
      if (!isSelf()) return emptyList('还没有作品', '这位用户还没有公开作品。');
      return can('canSubmitWork') ? emptyList('还没有上传作品', '选一道题，上传你让模型生成的答案。', uploadButton(uploadQuota([])))
        : emptyList('还没有上传作品', '通过资格考试升为 Lv1 后，就可以上传作品。', examLink);
    }
    return listSection(state.counts.works, '搜索作品、模型或题目', worksList());
  }

  function worksList() {
    const works = state.works ?? [], questions = state.questions ?? [];
    if (!localList()) {
      const staff = Boolean(state.viewer?.canManageWorks);
      return chipRow(staff ? WORK_FILTERS : PUBLIC_WORK_FILTERS, state.filterCounts) + (works.length
        ? `<div class="work-list">${works.map((w) => profileWorkRow(ctx, w, { staff, questions })).join('')}</div>${paginationHtml()}`
        : noMatch('没有匹配的作品'));
    }
    // An author's own works: each with the stage it is at, 30 more at a time.
    const quota = uploadQuota(works), titles = new Map([...ctx.DATA.tasks, ...questions].map((q) => [q.id, q.title]));
    const words = state.query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const found = works.filter((w) => { const text = `${w.title} ${w.modelName} ${w.effort ?? ''} ${titles.get(w.task) ?? ''}`.toLocaleLowerCase(); return words.every((word) => text.includes(word)); })
      .map((w) => ({ w, group: authorStage(w, questions).group }));
    const counts = Object.fromEntries(Object.keys(AUTHOR_GROUPS).map((group) => [group, found.filter((row) => row.group === group).length]));
    const rows = found.filter((row) => state.filter === 'all' || row.group === state.filter), rest = rows.length - state.shown;
    return `${chipRow({ all: '全部', ...AUTHOR_GROUPS }, { all: found.length, ...counts })}
      ${quota.full ? `<p class="quota-note">${icon('clock')}<span>${esc(quota.hint)}</span></p>` : ''}
      ${rows.length ? `<div class="work-list">${rows.slice(0, state.shown).map((row) => workRow(ctx, row.w, { questions })).join('')}</div>` : noMatch('没有匹配的作品')}
      ${rest > 0 ? `<p class="review-pagination"><span>已显示 ${state.shown} / ${rows.length} 件</span><button class="btn sm" type="button" data-profile-more>再显示 ${Math.min(rest, PROFILE_PAGE_SIZE)} 件</button></p>` : ''}`;
  }

  function renderQuestions() {
    if (state.questions === null) return `<section class="submission-section"><p class="muted">${state.error ? '题目暂时未能载入。' : '正在载入题目…'}</p></section>`;
    if (!state.counts.questions) {
      if (!isSelf()) return emptyList('还没有发起题目', '这位用户还没有公开题目。');
      return can('canSubmitQuestion') ? emptyList('还没有发起题目', '写下同一份提示词，邀请不同模型给出答案。', '<a class="btn sm" href="#/new">发起题目</a>')
        : emptyList('还没有发起题目', '通过资格考试升为 Lv1 后，就可以发起题目。', examLink);
    }
    // The server searches questions for their author and for senior administrators.
    const searchable = isSelf() || state.viewer?.canManageQuestions;
    return listSection(searchable ? state.counts.questions : 0, '搜索题目', questionsList());
  }

  function questionsList() {
    const questions = state.questions ?? [], canManage = Boolean(state.viewer?.canManageQuestions), author = isSelf() && !canManage;
    const filters = author ? { ...PROFILE_QUESTION_FILTERS, rejected: QUESTION_LABELS.rejected } : canManage ? PROFILE_QUESTION_FILTERS : {};
    return chipRow(filters, state.filterCounts) + (questions.length
      ? `<div class="submission-questions">${questions.map((q) => (author ? questionRow(ctx, q) : profileQuestionRow(ctx, q, { canManage }))).join('')}</div>${paginationHtml()}`
      : noMatch('没有匹配的题目'));
  }

  const draw = () => keepFocus(root, render);
  function render() {
    if (fromMe && !platform.user) {
      root.innerHTML = `${ctx.pageStart({ ...ACCOUNT, section: 'me', heading: '个人中心', crumbs: [{ text: '个人中心' }] })}<div class="notice submissions-login">${icon('user')}<p>登录后查看你发起的题目与上传的作品。</p><button class="btn primary sm" data-auth="login">登录 / 注册</button></div>${ctx.pageEnd()}`;
      setPageTitle(['个人中心', ctx.DATA.title]);
      return;
    }
    if (state.notFound) {
      root.innerHTML = `${ctx.pageStart({ title: '用户主页', description: '', section: '', heading: '找不到用户', crumbs: [{ text: '用户主页' }] })}<section class="account-empty">${icon('user')}<h2>找不到这位用户</h2><p>该用户不存在，或主页地址有误。</p><a class="btn primary" href="#/questions">回到题库${icon('right')}</a></section>${ctx.pageEnd()}`;
      setPageTitle(['找不到用户', ctx.DATA.title]);
      return;
    }
    const self = isSelf();
    const u = state.user;
    const displayName = u?.nickname || (self ? (platform.user?.nickname || platform.user?.name) : '') || '用户主页';
    const baseHref = `#/u/${encodeURIComponent(targetId)}`;
    const tabLabel = self ? ME_TABS[tab] : PROFILE_TABS[tab];
    const sideTitle = self ? ACCOUNT.title : displayName;
    const sideDescription = self ? ACCOUNT.description
      : u ? `${levelText(u.level)} · 发起 ${state.counts?.questions ?? 0} 道题 · ${state.counts?.works ?? 0} 件作品` : '';
    const nav = targetId ? profileNav(ctx, targetId, self, tab, state.counts) : '';
    const quota = self ? uploadQuota(state.works ?? []) : null;
    const caption = tab === 'works'
      ? (self ? `<span class="upload-quota">${quota.cap && state.works ? `<span class="quota${quota.full ? ' is-full' : ''}" title="${esc(quota.hint)}">等待核验 <b>${quota.used}</b> / ${quota.cap}</span>` : ''}${uploadButton(quota)}</span>`
        : `<span class="collection-caption">共 ${state.counts?.works ?? 0} 件作品</span>`)
      : tab === 'questions'
        ? (self ? `<a class="btn sm" href="#/new">${icon('plus')}发起题目</a>` : `<span class="collection-caption">共 ${state.counts?.questions ?? 0} 道题目</span>`)
        : `<span class="collection-caption">已参与 ${state.votes ?? 0} 组盲评</span>`;
    const crumbs = self
      ? (tab === 'overview' ? [{ text: '个人中心' }] : [{ text: '个人中心', href: baseHref }, { text: tabLabel }])
      : (tab === 'overview' ? [{ text: displayName, original: Boolean(u) }] : [{ text: displayName, original: Boolean(u), href: baseHref }, { text: tabLabel }]);
    const body = tab === 'overview' ? renderOverview() : tab === 'works' ? renderWorks() : renderQuestions();

    root.innerHTML = `${ctx.pageStart({ title: sideTitle, description: sideDescription, section: self ? 'me' : '', heading: tabLabel, caption, nav, crumbs })}
      ${state.error ? `<p class="form-error submissions-error" role="alert">${esc(state.error)} <button class="btn sm" type="button" data-account-retry>重试</button></p>` : ''}
      ${body}
    ${ctx.pageEnd()}`;
    showCurrentTabs(root);
    const calendar = root.querySelector('.activity-scroll');
    if (calendar) calendar.scrollLeft = calendar.scrollWidth;
    ctx.settleImages();
    setPageTitle(self ? ['个人中心', ctx.DATA.title] : [{ text: displayName, original: Boolean(u) }, ctx.DATA.title]);
    drawnReactions = reactionsKey();
  }

  async function readDetail(path) {
    const opening = openingDetail;
    cancelDetail();
    openingDetail = opening;
    const version = ++detailRequest, abort = new AbortController();
    detailController = abort;
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; abort.abort(); }, 15000);
    try {
      const data = await api(path, { signal: abort.signal });
      return current() && version === detailRequest ? data : null;
    } catch (error) {
      if (current() && version === detailRequest && error.name !== 'AbortError') toast(timedOut ? '详情加载超时，请重试。' : error.message, { error: true });
      return null;
    } finally {
      clearTimeout(timer);
      if (version === detailRequest) detailController = null;
    }
  }

  // Every staff action on a work opens the review queue's 管理作品 sheet.
  async function openWorkSheet(work) {
    const key = pickId(work);
    if (openingDetail === key) return;
    openingDetail = key;
    try {
      const data = await readDetail(`admin/works/${encodeURIComponent(work.task)}/${encodeURIComponent(work.id)}`);
      if (!data || !current() || openingDetail !== key) return;
      const full = { ...ctx.packagedWork(data.work.task, data.work.id), ...data.work };
      const questions = [...new Map([...(state.questions ?? []), ...(data.question ? [data.question] : [])].map((q) => [q.id, q])).values()];
      const onChanged = () => { void load(true); };
      openWorkManagement(ctx, full, { questions, audit: data.audit ?? [], onChanged, onRemoved: onChanged });
    } finally { if (openingDetail === key) openingDetail = ''; }
  }

  root.onsubmit = async (event) => {
    const form = event.target.closest('[data-profile-form]');
    if (!form || !isSelf()) return;
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    const errorLine = form.querySelector('[data-profile-error]');
    const ready = working(button);
    errorLine.hidden = true;
    try {
      await api('me', { method: 'PATCH', body: { nickname: new FormData(form).get('nickname') } });
      state.editing = false;
      await refreshPlatform('profile');
      toast('昵称已保存');
    } catch (error) {
      errorLine.textContent = error.message;
      errorLine.hidden = false;
      ready();
    }
  };

  root.oninput = (e) => {
    const search = e.target.closest('[data-profile-search]');
    if (!search || e.isComposing) return;
    state.query = search.value.trim();
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { void listChanged(); }, localList() ? 80 : 250);
  };
  root.addEventListener('compositionend', root.oninput);

  root.onclick = async (e) => {
    const retry = e.target.closest('[data-account-retry]');
    if (retry) { retry.disabled = true; return load(true); }
    if (isSelf() && e.target.closest('[data-edit-avatar]')) return pickAvatar();
    // A finger has no pointer to rest on a day: tapping one writes its count under the map.
    const day = e.target.closest('.activity-scroll .activity-day');
    if (day) {
      $('.activity-day.is-picked', root)?.classList.remove('is-picked');
      day.classList.add('is-picked');
      root.querySelector('[data-activity-day]').textContent = day.title;
      return;
    }
    if (isSelf() && e.target.closest('[data-bind="email"]')) return openBindEmail({ change: Boolean(state.email) });
    const editName = isSelf() && e.target.closest('[data-edit-name], [data-edit-cancel]');
    if (editName) {
      state.editing = editName.matches('[data-edit-name]');
      draw();
      if (state.editing) root.querySelector('#profile-nickname')?.select();
      return;
    }
    const filter = e.target.closest('[data-profile-filter]');
    if (filter) {
      state.filter = filter.dataset.profileFilter;
      return listChanged();
    }
    if (e.target.closest('[data-profile-reset]')) {
      Object.assign(state, { filter: 'all', query: '' });
      const search = root.querySelector('[data-profile-search]');
      if (search) { search.value = ''; search.focus(); }
      return listChanged();
    }
    const pageBtn = e.target.closest('[data-profile-page]');
    if (pageBtn && !pageBtn.disabled) {
      await listChanged({ page: Number(pageBtn.dataset.profilePage) });
      return showTop(root.querySelector('[data-profile-list]'));
    }
    if (e.target.closest('[data-profile-more]')) {
      const from = state.shown;
      listChanged({ shown: from + PROFILE_PAGE_SIZE });
      // On with the first of the new rows.
      $('h3 a', $$('article', root)[from])?.focus({ preventScroll: true });
      return;
    }
    const manageMember = e.target.closest('[data-manage-member]');
    if (manageMember && state.adminMember) {
      openMember(state.adminMember, { audit: state.roleAudit ?? [], onSaved: () => refreshPlatform('review') });
      return;
    }
    const upload = e.target.closest('[data-upload]');
    if (upload?.getAttribute('aria-disabled') === 'true') return toast(uploadQuota(state.works ?? []).hint);
    if (upload) {
      if (await requireUser('登录后上传作品，并在这里跟进核验结果。')) pickTask(ctx);
      return;
    }
    const editWorkBtn = e.target.closest('[data-edit-work]');
    if (editWorkBtn) {
      const work = state.works?.find((w) => pickId(w) === editWorkBtn.dataset.editWork);
      if (work) editWork(ctx, work);
      return;
    }
    const deleteOwnQuestion = e.target.closest('[data-delete-question]');
    if (deleteOwnQuestion) {
      const q = state.questions?.find((item) => item.id === deleteOwnQuestion.dataset.deleteQuestion);
      if (q) await removeQuestion(q);
      return;
    }
    const deleteOwnWork = e.target.closest('[data-delete]');
    if (deleteOwnWork) {
      const work = state.works?.find((w) => pickId(w) === deleteOwnWork.dataset.delete);
      if (!work) return;
      if (!state.viewer?.canManageWorks || isSelf() && !isStaff()) return void await removeWork(work);
      deleteOwnWork.disabled = true;
      try { await withdrawWork(work, Boolean(ctx.packagedWork(work.task, work.id)), { isCurrent: current, onRemoved: () => { void load(true); } }); }
      catch (error) { if (current()) toast(error.message, { error: true }); }
      finally { deleteOwnWork.disabled = false; }
      return;
    }
    // Staff work actions on profile
    const manageWork = e.target.closest('[data-manage-work]');
    if (manageWork) {
      const work = state.works?.find((w) => pickId(w) === manageWork.dataset.manageWork);
      if (!work) return;
      manageWork.disabled = true;
      try { await openWorkSheet(work); }
      finally { manageWork.disabled = false; }
      return;
    }
    const faceBtn = e.target.closest('[data-face]');
    if (faceBtn) {
      const work = state.works?.find((w) => pickId(w) === faceBtn.dataset.work);
      const spec = FACE_ACTIONS[faceBtn.dataset.face];
      if (!work || !spec) return;
      faceBtn.disabled = true;
      try {
        await switchFace(work, spec[1], `${spec[2]}：${work.title}`, (before) => switchFace(work, before, `已撤销：${work.title}`)
          .then(() => refreshPlatform('review'), (error) => toast(error.message, { error: true })));
        await refreshPlatform('review');
      } catch (err) {
        toast(err.message, { error: true });
      } finally { faceBtn.disabled = false; }
      return;
    }
    // Senior admin question actions on profile
    const qEdit = e.target.closest('[data-q-edit]');
    const qDecide = e.target.closest('[data-q-decide]');
    const qDelete = e.target.closest('[data-q-delete]');
    const qBtn = qEdit ?? qDecide ?? qDelete;
    if (qBtn) {
      const qid = qEdit?.dataset.qEdit ?? qDecide?.dataset.q ?? qDelete?.dataset.qDelete;
      let q = state.questions?.find((item) => item.id === qid);
      if (!q || qBtn.disabled) return;
      qBtn.disabled = true;
      try {
        if (qEdit) {
          const data = await readDetail(`admin/questions/${encodeURIComponent(q.id)}`);
          if (!data || !current()) return;
          if (!(await editQuestion(data.question, data.works ?? [], current))) return;
        } else if (qDecide) {
          if (!(await decideQuestion(q, qDecide.dataset.qDecide, current))) return;
        } else if (qDelete) {
          if (!(await confirmDialog({ title: '删除这道题？', message: `「${q.title}」会从题库中移除并写入审核记录${q.works ? `，${q.works} 件作品随之删除` : ''}。已有投票的题目不能删除。`, confirm: '删除', danger: true }))) return;
          if (!current()) return;
          await api(`questions/${encodeURIComponent(q.id)}`, { method: 'DELETE' });
          if (current()) toast('题目已删除');
        }
        if (current()) await refreshPlatform('question');
      } catch (err) {
        if (current()) toast(err.message, { error: true });
      } finally { qBtn.disabled = false; }
    }
  };

  // Coming back to a page draws what it showed last time; the arrival read redraws only what changed.
  const known = targetId ? recall(buildPath()) : null;
  if (known) Object.assign(state, known);
  draw();
  const loading = load();
  return {
    ready: targetId && !known ? loading : null,
    onPlatformChange(reason) {
      if (reason === 'activity' && tab === 'works' && drawnReactions !== reactionsKey()) draw();
      if (['activity', 'session', 'session-ready', 'stale'].includes(reason)) return;
      return load(['profile', 'edit', 'delete', 'question', 'upload', 'review', 'refresh', 'identity'].includes(reason));
    },
    destroy() {
      active = false;
      request++;
      controller?.abort();
      cancelDetail();
      clearTimeout(poll);
      clearTimeout(searchTimer);
      document.removeEventListener('visibilitychange', visibility);
      root.removeEventListener('compositionend', root.oninput);
      root.onsubmit = null;
      root.oninput = null;
      root.onclick = null;
    },
  };
}
