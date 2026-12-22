// The one sheet where staff manage a work: what it is, how it was made, where it shows and the
// review step it waits for. Review queues, 全部作品 and gallery pages all open it.
import { $, $$, brandMark, esc, formatBytes, formatTime, icon, img } from './ui.js';
import { accountVersion, api, byStaff, canDecide, isSenior, metricsInfo, moderationBadge, openDialog, platform, refreshPlatform, riskLabels, ROLE_LABELS, setFaces, statusBadge, toast, updateRememberedReviewWork, working } from './platform.js';
import { benchmarkTask, templatesOf } from './categories.js';
import { onWorkFieldChange, readWorkFields, registeredModel, workFieldsHtml } from './work-fields.js';
import { bindUsageEntry, loadInto, saveUsage, usageEntryHtml } from './usage-entry.js';
import { loadPricing } from './usage-view.js';

const held = (w) => ['pending', 'review', 'rejected'].includes(w.moderation?.status);
const flagsOf = (w) => ({
  show_gallery: Boolean(w.show_gallery ?? ['show2', 'both'].includes(w.audience)),
  show_arena: Boolean(w.show_arena ?? ['show1', 'both'].includes(w.audience)),
});
// Audit labels for work actions; the review center's 操作记录 adds question and role actions.
export const WORK_ACTIONS = { submit: '提交作品', verified: '通过核验', questioned: '标记存疑', unverified: '退回未验证', delete: '下架作品',
  'delete-followup': '下架后处理', 'content-review': '内容审核', 'content-retry': '重新自动审核', meta: '编辑信息', 'face-settings': '调整展示设置' };
// Footer verdicts per review step: [action, label, style, icon]. Negative ones sit left of 保存修改, the positive one right.
const VERDICTS = {
  retry: ['重新自动审核', 'ghost', ''], rejected: ['拒绝', 'danger', 'close'], approved: ['内容通过', 'primary', 'check'],
  questioned: ['标记存疑', '', 'alert'], verified: ['通过核验', 'primary', 'check'],
};

function auditDetail(row) {
  if (row.action !== 'face-settings') return row.detail ?? '';
  try {
    const faces = JSON.parse(row.detail);
    return [['show_gallery', '展览馆'], ['show_arena', '盲评']]
      .filter(([key]) => Object.hasOwn(faces, key)).map(([key, label]) => `<span>${esc(`${label}${faces[key] ? '开启' : '关闭'}`)}</span>`).join(' · ');
  } catch { return `<span data-i18n-ignore>${esc(row.detail ?? '')}</span>`; }
}

// Rows as [state, label, detail]; the sheet lists only what needs a look.
function trialRows(trial) {
  if (!trial || trial.loaded === undefined) return [['info', '试加载', '没有记录']];
  return [
    trial.loaded ? ['ok', '页面载入', `${((trial.loadMs ?? 0) / 1000).toFixed(1)} 秒`] : ['fail', '页面载入', '作者提交时页面未完成载入'],
    trial.errors ? ['warn', '脚本错误', `${trial.errors} 条：${trial.errorSamples?.[0] ?? ''}`] : ['ok', '脚本错误', '没有'],
    trial.failedResources?.length ? ['warn', '资源加载', trial.failedResources.join('、')] : ['ok', '资源加载', '全部载入'],
    trial.blocked?.length ? ['warn', '外部请求', `被拦截：${trial.blocked.join('、')}`] : ['ok', '外部请求', '没有被拦截的请求'],
    trial.canvases || trial.media || trial.words > 20 ? ['ok', '画面内容', trial.canvases ? `${trial.canvases} 个画布` : '有可见内容'] : ['warn', '画面内容', '可能是空白页面'],
  ];
}

// A fold row of the sheet's left column: title, a short tally, and a chevron.
const foldRow = (title, tally, body, { open = false, tone = '' } = {}) => `<details class="work-manage-more"${open ? ' open' : ''}>
  <summary><span class="work-manage-more-title">${title}</span><span class="work-manage-more-tally${tone ? ` is-${tone}` : ''}">${tally}</span>${icon('next')}</summary>${body}</details>`;
const plainRow = (title, tally, mark = '') => `<div class="work-manage-more is-plain"><span class="work-manage-more-title">${title}</span><span class="work-manage-more-tally">${mark ? icon(mark) : ''}${tally}</span></div>`;

// Admins use the upload fields, but may save incomplete records; only passing verification needs a
// complete one. Values are compared to the last save so untouched legacy blanks stay untouched.
function createEditor(form, task, w) {
  let saved = readWorkFields(form, task, { requireComplete: false }).body ?? {};
  form.addEventListener('change', (event) => onWorkFieldChange(form, event.target));
  return {
    collect(requireComplete = false) {
      const { body, error } = readWorkFields(form, task, { requireComplete });
      if (!body) throw new Error(error);
      const meta = Object.fromEntries(Object.entries(body).filter(([key, value]) => value !== saved[key]));
      // Model and Harness alternatives are one choice; send their full new identity.
      for (const keys of [['modelId', 'modelName', 'vendor'], ['harnessId', 'harnessOther']]) {
        if (keys.some((key) => Object.hasOwn(meta, key))) {
          for (const key of keys) if (Object.hasOwn(body, key)) meta[key] = body[key];
        }
      }
      return meta;
    },
    // Returns whether anything was sent.
    async save(meta) {
      const values = readWorkFields(form, task, { requireComplete: false }).body;
      if (Object.keys(meta).length) {
        const owner = accountVersion();
        const { work } = await api(`admin/works/${encodeURIComponent(w.task)}/${encodeURIComponent(w.id)}/meta`, { method: 'POST', body: meta });
        Object.assign(w, work);
        if (owner === accountVersion()) updateRememberedReviewWork(w);
      }
      saved = values;
      return Object.keys(meta).length > 0;
    },
  };
}

// onDecided runs after a review verdict and returns a note for its toast (the queue opens its next work).
// refresh reads the gallery's data again; the review queue does it once for a run of decisions.
export function openWorkManagement(ctx, w, { questions = [], audit = [], onChanged, onDecided, onRemoved, refresh = refreshPlatform } = {}) {
  const owner = accountVersion();
  const listed = ctx.DATA.tasks.find((t) => t.id === w.task);
  const task = listed ?? questions.find((q) => q.id === w.task);
  const packaged = Boolean(ctx.packagedWork(w.task, w.id));
  const m = w.moderation ?? {};
  const publisher = `<span data-i18n-ignore>${esc(w.author?.name ?? (byStaff(w) ? ctx.DATA.title : ''))}</span>${!w.author?.name && !byStaff(w) ? '<span>已注销的用户</span>' : ''}${byStaff(w) ? ` · <span>${esc(ROLE_LABELS[w.author?.role ?? 'admin'])}</span>` : ''}`;
  const screenshot = Object.values(w.captures ?? {})[0] ?? w.cover;
  const model = ctx.modelOf(w);
  const records = audit.filter((row) => row.task === w.task && row.work === w.id);
  const questionHidden = !listed || (task.moderation?.status && !['legacy', 'approved'].includes(task.moderation.status));
  // The step the work waits for: content review, its question's review, or verification.
  const stage = held(w) ? 'content' : questionHidden ? 'question' : 'verify';
  const allowed = canDecide(w);
  const blockedReason = held(w) ? '通过内容审核和作品核验后可开启。'
    : questionHidden ? '所属题目尚未公开，暂不能开启展示。'
      : w.status !== 'verified' ? '通过作品核验后可开启。'
        : w.entertainment_route ? '这是娱乐收件箱作品，暂不能开启展示。' : '';
  const ownReason = allowed ? '' : '需要管理员权限';
  const initial = flagsOf(w);
  const verdicts = !allowed ? [] : stage === 'content'
    ? [...(platform.site.contentModeration && platform.site.autoModeration !== false && m.status !== 'pending' ? ['retry'] : []), ...(m.status === 'rejected' ? [] : ['rejected']), 'approved']
    : stage === 'verify' ? ['questioned', ...(w.status === 'verified' ? [] : ['verified'])] : [];
  const deciding = verdicts.some((act) => VERDICTS[act][1] === 'primary');
  const verdictButton = (act) => { const [label, style, mark] = VERDICTS[act]; return `<button type="button" class="btn${style ? ` ${style}` : ''}" data-verdict="${act}">${mark ? icon(mark) : ''}${label}</button>`; };
  // Uploads can be re-homed to another question; package works keep the question the data pack gives them.
  const movable = !packaged && allowed;
  const homes = new Map([...ctx.DATA.tasks, ...questions].filter((q) => !benchmarkTask(q)).map((q) => [q.id, q.title]));
  if (!homes.has(w.task)) homes.set(w.task, task?.title ?? w.task);
  const homeHint = packaged ? '数据包作品的归属题目由数据仓库维护。' : !movable ? '需要管理员权限'
    : '改到其他题目后，这件作品的盲评记录、评论和表情一起迁移。';
  const source = !m.status || m.status === 'legacy' ? '' : m.status === 'pending' && m.source !== 'human' ? '<span>自动审核进行中</span>'
    : `<span>${m.source === 'human' ? '人工' : '自动'}</span> · <span data-i18n-ignore>${esc(m.source === 'human' ? m.reviewer ?? '' : m.model ?? '6 Luna')}</span>`;
  // Passing and optional checks stay out of the way; warnings and problems are listed.
  const checkRows = [...(w.checks ?? []).map((c) => [c.state, c.label, c.detail]), ...(w.trial ? trialRows(w.trial) : [])];
  const issues = checkRows.filter(([state]) => state === 'warn' || state === 'fail');
  const failed = issues.filter(([state]) => state === 'fail').length, warned = issues.length - failed;
  const checks = !checkRows.length ? '' : !issues.length ? plainRow('上传检查', '<span>没有警告或问题</span>', 'check')
    : foldRow('上传检查', [failed ? `<span>${failed} 项问题</span>` : '', warned ? `<span>${warned} 项警告</span>` : ''].filter(Boolean).join(' · '),
      `<ul class="checks">${issues.map(([state, label, detail]) => `<li class="check is-${state}">${icon(state === 'fail' ? 'close' : 'alert')}<span><b>${esc(label)}</b>${esc(detail)}</span></li>`).join('')}</ul>`,
      { open: stage === 'verify' && w.status !== 'verified' || failed > 0, tone: failed ? 'fail' : 'warn' });
  const history = !records.length ? plainRow('审核与管理记录', '<span>还没有记录</span>')
    : foldRow('审核与管理记录', `<span>${records.length} 条</span>`, `<ol class="audit">${records.map((row) => `<li><time data-i18n-time="${esc(row.at)}">${formatTime(row.at)}</time><span class="audit-actor" data-i18n-ignore>${esc(row.actor)}</span><b>${esc(WORK_ACTIONS[row.action] ?? row.action)}</b>${row.detail ? `<span${row.action === 'face-settings' ? '' : ' data-i18n-ignore'}>${row.action === 'face-settings' ? auditDetail(row) : esc(auditDetail(row))}</span>` : ''}</li>`).join('')}</ol>`);
  const step = stage === 'content' ? `<h3 class="mini-heading">内容审核</h3>
      <p class="fine"><span>这一步只看能否公开：违法、色情、仇恨、诈骗、恶意脚本等。作品质量和生成信息在「作品核验」里判断。</span>${listed ? '' : '<span>这是新题目的示例结果：题目和内容通过审核后，结果才会进入核验。</span>'}</p>
      <label class="field"><span class="field-label">理由<small>拒绝时必填，作者会看到</small></span><textarea data-i18n-ignore class="input" name="reason" rows="2" maxlength="500"></textarea></label>`
    : stage === 'verify' ? `<h3 class="mini-heading">作品核验</h3>
      <p class="fine">${w.status === 'verified' ? '已通过核验。发现生成信息不实等问题时，写明原因后标记存疑。' : '<span>核对上面的生成信息，必填项补齐后才能通过核验。</span><span>通过后公开到展览馆；单轮生成且无人工介入的作品同时进入盲评。</span>'}</p>
      ${w.status === 'verified' ? '' : '<label class="work-display-setting"><span><b>娱乐作品</b><small>开启后进竞技场收件箱，不进展览馆，也不进任何池子</small></span><input type="checkbox" role="switch" name="toInbox" aria-label="娱乐作品"></label>'}
      <label class="field"><span class="field-label">存疑原因<small>标记存疑时必填，作者与访客都能看到</small></span><textarea data-i18n-ignore class="input" name="reason" rows="2" maxlength="500">${esc(w.status === 'questioned' ? w.reason : '')}</textarea></label>`
      : '<h3 class="mini-heading">作品核验</h3><p class="fine">所属题目尚未公开，题目通过审核后这件作品才进入核验。</p>';
  const sheet = openDialog({
    accountBound: true,
    title: '管理作品',
    className: 'work-manage-sheet',
    confirmClose: () => (snapshot() === pristine && !usageEdited() ? '' : '作品信息、展示设置或填写的理由还没有保存，关闭后这些改动会丢失。'),
    body: `<form class="work-manage-form" novalidate>
      <div class="work-manage-body" data-autofocus tabindex="-1"><div class="work-manage-grid">
        <aside class="work-manage-facts">
          ${img(screenshot, `${w.title}预览`, 'work-manage-preview', true)}
          <div class="work-manage-heading"><p class="result-model">${brandMark(model)}<span data-i18n-ignore>${esc(model.name)}</span>${w.effort ? `<span class="badge" data-i18n-ignore>${esc(w.effort)}</span>` : ''}</p>
            <h3 data-i18n-ignore>${esc(w.title)}</h3><p class="muted" data-i18n-ignore>${esc(task?.title ?? w.task)}</p></div>
          <div class="actions work-manage-links">
            ${w.scene ? `<a class="btn sm" href="${esc(w.scene)}" target="_blank" rel="noopener">打开作品${icon('arrow')}</a>` : '<span class="fine">暂无可用的作品预览。</span>'}
            ${ctx.inGallery(w.task, w.id) ? `<a class="btn sm ghost" href="#/${esc(w.task)}/${esc(w.id)}">在展厅中查看</a>` : ''}
          </div>
          <dl class="facts">
            <div><dt>发布者</dt><dd>${publisher}${w.addedAt ? ` · <span data-i18n-time="${esc(w.addedAt)}">${formatTime(w.addedAt)}</span>` : ''}</dd></div>
            <div><dt>内容审核</dt><dd>${moderationBadge(m) || '已通过'}${source ? ` <span class="muted">${source}</span>` : ''}${m.reason ? `<p data-i18n-ignore>${esc(m.reason)}</p>` : ''}${m.categories?.length ? `<p>${esc(riskLabels(m.categories).join('、'))}</p>` : ''}${m.error ? `<p data-i18n-ignore>${esc(m.error)}</p>` : ''}</dd></div>
            <div><dt>作品核验</dt><dd>${statusBadge(w.status, { always: true })}${w.reviewer ? ` <span class="muted"><span data-i18n-ignore>${esc(w.reviewer)}</span> · <span data-i18n-time="${esc(w.reviewedAt)}">${formatTime(w.reviewedAt)}</span></span>` : ''}${w.reason ? `<p data-i18n-ignore>${esc(w.reason)}</p>` : ''}</dd></div>
            ${w.tool ? `<div><dt>原始声明</dt><dd data-i18n-ignore>${esc(w.tool)}</dd></div>` : ''}
            ${w.files ? `<div><dt>文件</dt><dd><span data-i18n-ignore>${esc(w.sourceName ?? '')}</span> · <span>${w.files} 个</span>${Number.isFinite(w.bytes) ? ` · <span data-i18n-ignore>${formatBytes(w.bytes)}</span>` : ''} · <span>入口</span> <span data-i18n-ignore>${esc(w.root ? `${w.root}/` : '')}${esc(w.entry ?? '')}</span></dd></div>` : ''}
          </dl>
          ${ownReason ? `<p class="fine work-manage-own">${esc(ownReason)}</p>` : ''}
          <div class="work-manage-folds">${checks}${history}</div>
        </aside>
        <section class="work-manage-fields">
          <h3 class="mini-heading">作品信息</h3>
          <label class="field"><span class="field-label">所属题目</span><select class="input" name="task"${movable ? '' : ' disabled'}>${[...homes].map(([id, title]) => `<option data-i18n-ignore value="${esc(id)}"${id === w.task ? ' selected' : ''}>${esc(title)}</option>`).join('')}</select><span class="field-hint">${homeHint}</span></label>
          ${workFieldsHtml(ctx, task, w, { expanded: true })}
          <div class="work-manage-section"><h3 class="mini-heading">展示设置</h3>
            <label class="work-display-setting"><span><b>展览馆公开展示</b><small data-gallery-hint></small></span><input type="checkbox" role="switch" name="show_gallery" aria-label="展览馆公开展示"${initial.show_gallery ? ' checked' : ''}></label>
            <label class="work-display-setting"><span><b>参加盲评</b><small data-arena-hint></small></span><input type="checkbox" role="switch" name="show_arena" aria-label="参加盲评"${initial.show_arena ? ' checked' : ''}></label>
          </div>
          <div class="work-manage-section work-review-step">${step}</div>
          <p class="fine work-display-note">「保存修改」只保存作品信息和展示设置，不改变审核结论。</p>
        </section>
      </div></div>
      <footer class="work-manage-actions">
        <p class="form-error" role="alert"></p>
        ${isSenior() ? `<button type="button" class="btn ghost danger" data-work-delete>${icon('trash')}下架作品</button>` : ''}
        <span class="spacer"></span>
        ${verdicts.filter((act) => VERDICTS[act][1] !== 'primary').map(verdictButton).join('')}
        <button type="submit" class="btn${deciding ? '' : ' primary'}">保存修改</button>
        ${verdicts.filter((act) => VERDICTS[act][1] === 'primary').map(verdictButton).join('')}
      </footer>
    </form>`,
  });
  const form = $('form', sheet.el);
  // What the admin changed since the sheet opened: every named field, switches included.
  const snapshot = () => JSON.stringify([...form.elements].filter((el) => el.name && !el.closest('[data-usage-entry]')).map((el) => [el.name, el.type === 'checkbox' ? el.checked : el.value]));
  let pristine = '';
  const editor = createEditor(form, task, w);
  // Usage is saved with the same button, after the work's information; the model for its conversion is
  // whatever the information fields say now. The block appears only once the server is known to keep
  // usage (GET /api/works/metrics answered); with an older server the sheet stays as it was.
  let usage = null, usageReady = false;
  // A number that cannot be read counts as an edit too: it would be lost all the same.
  const usageEdited = () => { const read = usageReady ? usage.read() : null; return Boolean(read?.changed || read?.error); };
  void metricsInfo().then((info) => {
    if (!info.supported || !form.isConnected) return;
    $('.work-manage-section', form).insertAdjacentHTML('beforebegin', usageEntryHtml());
    void loadPricing();
    usage = bindUsageEntry($('[data-usage-entry]', form), { modelOf: () => {
      const name = form.elements.modelName?.value.trim() || w.modelName;
      return { id: registeredModel(form, name) ?? (name === w.modelName ? w.model : null), name };
    } });
    form.addEventListener('input', (event) => { if (event.target.name === 'modelName') usage.refresh(); });
    void loadInto(usage, w.task, w.id).then((ok) => { usageReady = ok; });
  });
  const error = $('.form-error:not(.field-error)', form);
  let busy = false;
  // Text questions retain the backend's earlier blind-pool rules.
  const textTask = task && (task.kind === 'text' || templatesOf(task).every((type) => type === 'text'));
  const generationOkay = () => textTask || form.elements.generationMode.value === 'single-turn' && form.elements.humanIntervention.value === 'none';
  function syncSettings({ generationChanged = false } = {}) {
    const open = allowed && !blockedReason;
    const qualified = generationOkay();
    // Explicit generation edits remove an incompatible blind flag; viewing a legacy record does not rewrite it.
    if (generationChanged && open && !qualified) form.elements.show_arena.checked = false;
    form.elements.show_gallery.disabled = !open || busy;
    // An incompatible saved flag may be turned off, but cannot be turned back on.
    form.elements.show_arena.disabled = !open || !qualified && !form.elements.show_arena.checked || busy;
    $('[data-gallery-hint]', form).textContent = ownReason || blockedReason || '关闭后，展览馆不再展示这件作品。';
    $('[data-arena-hint]', form).textContent = ownReason || blockedReason || (qualified
      ? textTask ? '文本作品沿用本题的盲评规则。' : '只允许一轮生成且无人工介入的已验证作品。'
      : form.elements.generationMode.value === 'multi-turn' || ['prompt-guided', 'code-edited'].includes(form.elements.humanIntervention.value)
        ? '多轮生成或有人工介入，不能参加盲评。' : '请先填写一轮生成且无人工介入的生成信息。');
    $('[data-arena-hint]', form).classList.toggle('is-issue', !ownReason && !blockedReason && !qualified);
  }
  // button: the one that was pressed, which says what it is doing meanwhile.
  let ready = null;
  function setBusy(value, button, text) {
    busy = value;
    ready?.();
    ready = button ? working(button, text) : null;
    $('.work-manage-body', form).inert = value;
    $$('button', form).forEach((button) => { button.disabled = value; });
    syncSettings();
  }
  // A verdict that needs a reason points at the step's reason field.
  function needReason(message) {
    error.textContent = message;
    form.elements.reason?.focus();
  }
  form.addEventListener('change', (event) => {
    syncSettings({ generationChanged: ['generationMode', 'humanIntervention'].includes(event.target.name) });
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy || owner !== accountVersion()) return;
    error.textContent = '';
    let meta;
    try { meta = editor.collect(); } catch (err) { error.textContent = err.message; return; }
    // An unreadable number stops the save before anything is sent; a record that could not be loaded
    // is never overwritten.
    const measured = usageReady ? usage.read() : { changed: false };
    if (measured.error) { error.textContent = measured.error; return; }
    if (movable && form.elements.task.value !== w.task) meta.task = form.elements.task.value;
    const faces = {};
    if (allowed && !blockedReason) {
      for (const key of ['show_gallery', 'show_arena']) {
        const checked = form.elements[key].checked;
        if (checked !== initial[key] && (key !== 'show_arena' || !checked || generationOkay())) faces[key] = checked;
      }
    }
    setBusy(true, $('[type="submit"]', form));
    let metadataSaved = false, facesSaved = false, usageSaved = false;
    try {
      metadataSaved = await editor.save(meta);
      if (owner !== accountVersion()) { sheet.close(); return; }
      if (metadataSaved) onChanged?.(w);
      if (Object.keys(faces).length) {
        const { work } = await setFaces(w.task, w.id, faces);
        if (owner !== accountVersion()) { sheet.close(); return; }
        Object.assign(w, work);
        updateRememberedReviewWork(w);
        onChanged?.(w);
        facesSaved = true;
      }
      if (measured.changed) {
        await saveUsage(w.task, w.id, measured.usage);
        usageSaved = true;
        if (owner !== accountVersion()) { sheet.close(); return; }
      }
      sheet.close();
      toast(metadataSaved || Object.keys(faces).length || usageSaved ? `已保存：${w.title}` : usage ? '信息、展示设置与用量没有改动' : '信息与展示设置没有改动');
      await refresh('review');
    } catch (err) {
      const settingsDone = !Object.keys(faces).length || facesSaved;
      error.textContent = metadataSaved && settingsDone && measured.changed ? `作品信息与展示设置已保存，用量没有保存：${err.message}。请重试保存。`
        : metadataSaved ? `作品信息已保存，展示设置未保存：${err.message}。请重试保存。` : err.message;
      if (metadataSaved && owner === accountVersion()) await refresh('review');
    } finally { setBusy(false); }
  });
  // A verdict saves information edits first, then records the decision of the current step.
  async function decide(act) {
    if (busy || !allowed || !verdicts.includes(act)) return;
    error.textContent = '';
    const reason = form.elements.reason?.value.trim() ?? '';
    if (act === 'rejected' && !reason) return needReason('请写明拒绝理由');
    if (act === 'questioned' && !reason) return needReason('标记存疑时请写明原因，作者和访客都会看到');
    let meta;
    try { meta = editor.collect(act === 'verified'); } catch (err) { error.textContent = err.message; return; }
    const measured = usageReady ? usage.read() : { changed: false };
    if (measured.error) { error.textContent = measured.error; return; }
    if (movable && form.elements.task.value !== w.task) meta.task = form.elements.task.value;
    setBusy(true, $(`[data-verdict="${act}"]`, form), '提交中…');
    try {
      if (await editor.save(meta)) onChanged?.(w);
      if (owner !== accountVersion()) { sheet.close(); return; }
      if (measured.changed) await saveUsage(w.task, w.id, measured.usage);
      if (owner !== accountVersion()) { sheet.close(); return; }
      const path = `works/${encodeURIComponent(w.task)}/${encodeURIComponent(w.id)}`;
      const toInbox = form.elements.toInbox;
      const { work } = act === 'retry' ? await api(`${path}/moderation/retry`, { method: 'POST' })
        : stage === 'content' ? await api(`${path}/moderation`, { method: 'POST', body: { status: act, reason: reason || '人工复核通过' } })
          : await api(`${path}/review`, { method: 'POST', body: { status: act, reason: act === 'questioned' ? form.elements.reason.value : '', ...(act === 'verified' && toInbox ? { entertainment: toInbox.checked } : {}) } });
      Object.assign(w, work);
      if (owner !== accountVersion()) { sheet.close(); return; }
      updateRememberedReviewWork(w);
      onChanged?.(w);
      sheet.close();
      const note = onDecided?.() ?? '';
      toast(`${{ retry: '已重新提交自动审核', approved: listed ? '内容已通过，转入核验' : '内容已通过', rejected: '内容已拒绝，作者会看到理由',
        verified: '已通过核验', questioned: '已标记存疑' }[act]}：${w.title}${note}`);
      await refresh('review');
    } catch (err) { error.textContent = err.message; }
    finally { setBusy(false); }
  }
  sheet.el.addEventListener('click', (event) => {
    // Gallery links leave the sheet behind, after asking when there are edits.
    const link = event.target.closest('a[href^="#"]');
    if (link) {
      event.preventDefault();
      void sheet.requestClose().then((left) => { if (left) location.hash = link.getAttribute('href'); });
      return;
    }
    const verdict = event.target.closest('[data-verdict]');
    if (verdict) void decide(verdict.dataset.verdict);
  });
  $('[data-work-delete]', form)?.addEventListener('click', async () => {
    if (busy || !isSenior()) return;
    setBusy(true);
    error.textContent = '';
    try {
      await withdrawWork(w, packaged, { isCurrent: () => sheet.el.open, onRemoved: () => { sheet.close(); onRemoved?.(); }, refresh });
    } catch (err) { error.textContent = err.message; }
    finally { setBusy(false); }
  });
  syncSettings();
  pristine = snapshot();
  return sheet;
}

// Senior admins take a work down from its sheet or a queue row; both ask the same questions.
// Returns whether the work was taken down.
export async function withdrawWork(w, packaged, { isCurrent = () => true, onRemoved, refresh = refreshPlatform } = {}) {
  const owner = accountVersion();
  const body = await withdrawDialog(w, packaged);
  if (!body || !isCurrent() || owner !== accountVersion()) return false;
  await api(`works/${encodeURIComponent(w.task)}/${encodeURIComponent(w.id)}`, { method: 'DELETE', body });
  if (owner !== accountVersion()) return true;
  onRemoved?.();
  toast(body.void ? '作品已下架，对局已作废' : '作品已下架');
  await refresh('delete');
  return true;
}

// Withdrawal keeps counted ballots; voiding drops them (reason shown in the audit log) and purging
// erases hosted files. Vote-free uploads lose their files either way.
function withdrawDialog(w, packaged) {
  return new Promise((resolve) => {
    let answer = null;
    const sheet = openDialog({
      accountBound: true,
      confirmClose: () => $('textarea', sheet.el).value.trim() && '写好的理由还没有提交，关闭后会丢失。',
      title: '下架这件作品？',
      className: 'confirm-sheet',
      body: `<form class="withdraw-form">
        <p class="sheet-text">「${esc(w.title)}」会从展厅和盲评中下架。已计入的盲评票默认继续保留在榜单中。操作会记入审核记录。</p>
        <label class="work-display-setting"><span><b>作废它参与的对局</b><small>冒名、作弊或生成方式不实时使用，相关票从榜单移出</small></span><input type="checkbox" role="switch" name="void"></label>
        <label class="field" hidden data-void-reason><span class="field-label">作废原因</span><textarea class="input" name="reason" rows="2" maxlength="500"></textarea></label>
        ${packaged ? '<p class="fine">数据包中的原始资源由数据仓库维护，不会删除。</p>' : '<label class="work-display-setting"><span><b>清除托管文件</b><small>侵权、违法或隐私问题时使用，删除后无法恢复；没有对局记录的作品总会清除</small></span><input type="checkbox" role="switch" name="purge"></label>'}
        <p class="form-error" role="alert"></p>
        <div class="sheet-actions"><button class="btn" type="button" data-sheet-close>取消</button><button class="btn primary danger" type="submit">下架</button></div>
      </form>`,
      onClose: () => resolve(answer),
    });
    const form = $('form', sheet.el);
    form.void.addEventListener('change', () => { $('[data-void-reason]', form).hidden = !form.void.checked; });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const reason = form.reason.value.trim();
      if (form.void.checked && !reason) { $('.form-error', form).textContent = '作废对局时请写明原因'; return; }
      answer = { ...(form.void.checked ? { void: true, reason } : {}), ...(form.purge?.checked ? { purge: true } : {}) };
      sheet.close();
    });
  });
}
