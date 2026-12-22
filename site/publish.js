// Publish a question: 01 describe it (title / summary / form / domains / prompt / formats), then either
// submit it alone or attach an optional first result through the shared upload steps. The
// question waits for an admin; an attached result also goes through content moderation.
// The result steps sit on their own history entry: going back edits the question and keeps the
// attached result, which is checked again when the prompt or the format changed.
// #/new/<id> reopens the author's rejected question in the same form to resubmit it.
// What is typed is kept in this tab (drafts.js) until the question is submitted or cleared.
import { $, $$, esc, formatDate, icon, pad, reducedMotion } from './ui.js';
import { setPageTitle } from './i18n.js';
import { accountVersion, api, can, confirmDialog, moderationBadge, needsEmail, openDialog, platform, refreshPlatform, requireUser, reviewVerdict, toast } from './platform.js';
import { resolveApiMedia } from './platform-api.js';
import { levelGate } from './level-gate.js';
import { contentStage, moderated, stageTrack, uploadFlow } from './submit.js';
import { TEMPLATE_LABELS, categoryLabel, categoryOf, subcategoriesOf, subcategoryOf } from './categories.js';
import { categoryField, domainField, subcategoryFieldHtml, syncDomains } from './question-fields.js';
import { linkReferences, referenceEditor, referenceSheet, referencesEnabled } from './references.js';
import { replaceReferenceNote } from './reference-files.js';
import { LIMIT_COUNT, nextFieldOnEnter, overLimit, showProblems, syncCount } from './work-fields.js';
import { DRAFT_NOTE, draftStore, showDraftNote, signInAgain } from './drafts.js';
// Uploads staged for a question that does not exist yet.
const NEW_QUESTION = '__new__';
const TEXTS = ['title', 'summary', 'prompt'];
const blank = () => ({ title: '', summary: '', category: '', subcategory: '', domains: [], prompt: '', templates: [] });
// The prompt box says what a category's prompt has to spell out.
const PROMPT_PLACEHOLDERS = {
  音乐: '粘贴完整提示词，并明确要求模型制作音乐且导出为单个 .mp3 文件。',
  PDF: '粘贴完整提示词，并明确要求模型生成并导出为单个 .pdf 文件。',
  游戏: '粘贴完整提示词，写明玩法、操作方式和胜负条件，并要求交出单个打开即可游玩的 HTML 文件。',
};
const promptPlaceholder = ({ category, subcategory }) => PROMPT_PLACEHOLDERS[category === '静态网页' ? subcategory : category] ?? '粘贴所有参与模型需要使用的同一份完整提示词。';
const PREVIEW_REFS = 'question-preview';
// kept: the result held while the question is edited; its steps lead back to it.
const sideSteps = (current, kept = null) => `<ol class="side-steps">${['题目信息', '选择文件', '试加载', '结果信息'].map((label, i) => {
  const text = `<span>0${i + 1}</span>${label}`;
  const done = kept && (i === 1 || (i === 2 && kept.confirmed));
  return `<li${i === current ? ' aria-current="step"' : ''}${done ? ' class="is-done"' : ''}>${kept && i > 0 ? `<button type="button" data-act="to-sample">${text}</button>` : text}</li>`;
}).join('')}</ol>`;

export function mount(root, ctx) {
  let question = blank();
  // showing: 'form', 'upload' (the flow is on screen) or 'done'. skipGuard: the next popstate is our own back.
  let flow = null, flowTask = null, active = true, showing = 'form', skipGuard = false, proceed = null;
  // Resubmitting: the rejected question as last submitted, its sample results and whether to drop them.
  const resubmitId = ctx.param;
  let original = null, samples = [], removeSamples = false;
  let readController = null, readRun = 0, readPending = null, loadedOwner = null;
  // A member below Lv1 reads the way to the qualification test where the form would be.
  let stopGate = null;
  const gated = () => !original && Boolean(platform.user) && !can('canSubmitQuestion');
  // restored: the form came back from its draft, which it says once at the top.
  let restored = false;
  const draft = draftStore(resubmitId ? `resubmit:${resubmitId}` : 'question', { read: snapshot,
    busy: () => Boolean(refs?.uploading()), onState: (kept) => showDraftNote(root, kept) });
  function readForm(form = $('.publish-form', root)) {
    const data = new FormData(form), text = (name) => String(data.get(name) ?? '');
    return { title: text('title'), summary: text('summary'), category: text('category'), subcategory: text('subcategory').trim(),
      domains: data.getAll('domains'), prompt: text('prompt'), templates: data.getAll('templates') };
  }
  function snapshot() {
    if (showing === 'done') return null;
    const { references, referenceCredit, ...typed } = showing === 'form' ? readForm() : question;
    const images = refs?.snapshot();
    const untouched = original
      ? [...TEXTS, 'category'].every((key) => typed[key].trim() === (original[key] ?? '').trim()) && typed.subcategory === subcategoryOf(original)
        && typed.domains.join() === (original.domains ?? []).join() && !refs?.changed()
      : ![...TEXTS, 'category'].some((key) => typed[key].trim()) && !typed.domains.length && !images?.items.length;
    return untouched ? null : { ...typed, images, round: original?.moderation?.round ?? null };
  }
  // Fills the form from the account's draft in this tab. A draft of an earlier round of review is out of date.
  function restoreDraft() {
    const saved = draft.load();
    restored = Boolean(saved) && saved.round === (original?.moderation?.round ?? null);
    const { images = null, round, ...typed } = restored ? saved : {};
    if (restored) question = { ...blank(), ...typed };
    else if (!original) question = blank();
    refs?.destroy();
    refs = newEditor(images);
  }
  function showGate() {
    showing = 'gate';
    stopGate?.();
    root.innerHTML = `${ctx.pageStart({ title: '发起题目', section: 'new', heading: '让每份答案，从同一题开始',
      description: '写清要测试的能力，提供完整提示词；也可以附上一份模型结果展示它的效果。' })}
      <section class="block wrap publish-layout"><div>${draft.load() ? `<div class="notice draft-restored">${icon('check')}<p>你写的题目已保存在这个标签页，通过考试后回到这里会自动恢复。</p></div>` : ''}<div data-gate></div></div></section>${ctx.pageEnd()}`;
    setPageTitle(['发起题目', ctx.DATA.title]);
    stopGate = levelGate($('[data-gate]', root), 'question');
  }
  // Reference images upload as they are picked and outlive a return to the form.
  const promptArea = () => $('.publish-form [name="prompt"]', root);
  // section: the text is the 【参考图】 section and replaces an earlier one.
  function insertNote(text, { section = true } = {}) {
    const area = promptArea();
    if (!area) return;
    const replaced = section ? replaceReferenceNote(area.value, text) : null;
    // The form follows an insertion as it follows typing.
    const typed = () => area.dispatchEvent(new Event('input', { bubbles: true }));
    if (replaced !== null) { area.value = replaced; area.focus(); typed(); return; }
    const start = area.selectionStart ?? area.value.length, end = area.selectionEnd ?? start;
    const before = area.value.slice(0, start), after = area.value.slice(end);
    // The section stands as its own paragraph wherever the cursor is.
    const lead = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
    const block = `${lead}${text}${!after || after.startsWith('\n') ? '' : '\n\n'}`;
    area.value = before + block + after;
    area.focus();
    area.setSelectionRange(before.length + block.length, before.length + block.length);
    typed();
  }
  const newEditor = (images = null) => (referencesEnabled() ? referenceEditor({ refs: original?.references ?? [], credit: original?.referenceCredit ?? '', draft: images,
    prompt: () => promptArea()?.value ?? question.prompt, insert: insertNote, onChange: () => draft.save() }) : null);
  let refs = null;

  // Formats follow the category: a text question takes text, PDF subcategory takes a single PDF, web and 3D take one HTML file.
  function formatField() {
    const category = categoryOf(question.category);
    if (!category) return '<span class="field-label">允许的提交格式<i>*</i></span><p class="fine">选择题目类型后显示可用格式。</p>';
    const isPdf = question.category === '静态网页' && question.subcategory === 'PDF';
    const templates = isPdf ? ['pdf'] : category.templates;
    const [only] = templates;
    if (templates.length === 1) return `<span class="field-label">提交格式</span><input type="hidden" name="templates" value="${only}"><p class="format-fixed">${esc(TEMPLATE_LABELS[only])}</p><p class="fine">${only === 'text' ? '直接粘贴原文，或上传 .txt / .md 文件，站内按统一版式展示；Markdown 支持表格与 LaTeX 公式。' : only === 'audio' ? '必须只上传一个 .mp3 音频文件（不接受压缩包或其他音频格式）；双盲测试将使用统一播放器展示播放键、进度条与全程频谱。' : only === 'pdf' ? '必须只上传一个 .pdf 文件，不接受 .html 或其他格式。' : question.category === '游戏' ? '上传单个 .html 文件，脚本、图片与音效写进页面，打开即可游玩。' : '上传单个 .html 文件，资源需写进页面。'}</p>`;
    return `<span class="field-label">允许的提交格式<i>*</i></span><div class="format-options">
      ${templates.map((value) => `<label><input type="checkbox" name="templates" value="${value}"${question.templates.includes(value) ? ' checked' : ''}>${TEMPLATE_LABELS[value]}</label>`).join('')}
    </div>`;
  }

  // The page around a resubmission: where it sits under 我的题目 and which round this is.
  function resubmitPage() {
    const round = original?.moderation?.round ?? 1;
    return { title: '重新提交', section: 'me', heading: '按审核意见修改', description: '修改后重新提交，管理员会对照上次意见审核。',
      crumbs: [{ text: '个人中心', href: '#/me' }, { text: '我的题目', href: '#/me/questions' }, { text: '修改后重新提交' }],
      meta: original ? `<ol class="side-steps"><li><span>${pad(round)}</span><span data-i18n-date="${esc(original.moderation.at)}">${esc(formatDate(original.moderation.at))}</span> <span>未通过</span></li><li aria-current="step"><span>${pad(round + 1)}</span>本次修改</li></ol>` : '' };
  }
  function showResubmitNote(title, text, login = false, retry = false) {
    root.innerHTML = `${ctx.pageStart(resubmitPage())}<section class="account-empty">${icon('text')}<h2>${esc(title)}</h2><p>${esc(text)}</p>
      <div class="actions">${login ? '<button class="btn primary" data-auth="login">登录 / 注册</button>' : retry ? '<button class="btn primary" type="button" data-resubmit-retry>重试加载</button>' : ''}<a class="btn${login || retry ? '' : ' primary'}" href="#/me/questions">回到我的题目</a></div></section>${ctx.pageEnd()}`;
    root.oninput = root.onchange = root.onsubmit = null;
    root.onclick = event => { if (event.target.closest('[data-resubmit-retry]')) void loadResubmit(); };
  }
  // The rejected question as its author last sent it.
  const submitted = () => ({ title: original.title, summary: original.summary ?? '', category: original.category ?? '', subcategory: subcategoryOf(original),
    domains: original.domains ?? [], prompt: original.prompt ?? '', templates: original.category === '静态网页' && subcategoryOf(original) === 'PDF' ? ['pdf'] : (original.templates ?? []) });
  function loadResubmit() {
    const owner = accountVersion();
    if (loadedOwner !== null && loadedOwner !== owner) {
      original = null; samples = []; question = blank();
      refs?.destroy(); refs = null;
      loadedOwner = null;
    }
    if (loadedOwner === owner && (original || flow || showing === 'done')) return Promise.resolve();
    if (readPending && readPending.owner === owner) return readPending.promise;
    readController?.abort();
    const run = ++readRun;
    if (!platform.user) {
      original = null;
      refs?.destroy(); refs = null;
      showResubmitNote('登录后修改你的题目', '只有题目的发起人可以修改后重新提交。', true);
      return Promise.resolve();
    }
    const controller = new AbortController();
    readController = controller;
    const reading = { owner, promise: null };
    readPending = reading;
    const current = () => active && run === readRun && owner === accountVersion();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 15000);
    showResubmitNote('正在载入题目…', '');
    reading.promise = (async () => { try {
      const params = new URLSearchParams({ view: 'resubmit', question: resubmitId });
      const data = resolveApiMedia(await api(`me?${params}`, { signal: controller.signal }), 'question');
      if (!current() || controller.signal.aborted) return;
      const found = data.question;
      if (!found || found.id !== resubmitId || !Array.isArray(data.works)) throw new Error('服务暂时不可用，请稍后重试。');
      if (found.moderation?.status !== 'rejected' || !found.resubmittable) {
        return showResubmitNote('这道题不能修改后重新提交', found.moderation?.status === 'pending' ? '它已经在等待审核。' : '只有未通过审核、且从未公开的题目可以修改后重新提交。');
      }
      original = found;
      loadedOwner = owner;
      samples = data.works ?? [];
      removeSamples = false;
      question = submitted();
      restoreDraft();
      showForm();
    } catch (err) {
      if (!current() || err.name === 'AbortError' && !timedOut) return;
      original = null; loadedOwner = null;
      if (err.status === 404) showResubmitNote('没有找到这道题', '它可能已经被删除。');
      else showResubmitNote('题目暂时未能载入', timedOut ? '连接超时，请重试。' : err.message, false, true);
    } finally {
      clearTimeout(timer);
      if (readPending === reading) { readPending = null; readController = null; }
    } })();
    return reading.promise;
  }
  // The sample results kept with a resubmitted question, or dropped with it.
  function sampleField() {
    if (!samples.length) return '';
    return `<div class="field publish-samples" data-samples><span class="field-label">示例结果</span>
      <ul class="question-samples">${samples.map((work) => `<li${removeSamples ? ' class="is-removed"' : ''}><span data-i18n-ignore>${esc(work.modelName)}${work.effort ? ` · ${esc(work.effort)}` : ''} · ${esc(work.title)}</span>${moderationBadge(work.moderation)}${work.scene && !removeSamples ? `<a class="text-link" href="${esc(work.scene)}" target="_blank" rel="noopener">预览结果${icon('arrow')}</a>` : ''}</li>`).join('')}</ul>
      <p class="fine">${removeSamples ? '重新提交后，示例结果会被删除。' : '示例结果保留不变，题目通过后作为第一份作品展示。如果它和修改后的提示词不再对应，可以先移除。'}</p>
      <div><button class="btn sm" type="button" data-act="toggle-samples">${removeSamples ? '保留示例结果' : '移除示例结果'}</button></div></div>`;
  }
  const changedMark = (name) => (original ? `<span class="badge" data-changed="${name}" hidden>已修改</span>` : '');
  // What a visitor needs before a question can be sent, said before they write it.
  function authNotice() {
    if (!platform.user) return `${icon('user')}<p><b>发起题目需要 Lv1 认证成员</b><span>登录后通过资格考试即可。可以先写，内容会保留。</span></p><button class="btn sm" type="button" data-auth="login">登录 / 注册</button>`;
    if (needsEmail()) return `${icon('mail')}<p>账号需要先绑定邮箱，才能发起题目。</p><button class="btn sm" type="button" data-bind-email>绑定邮箱</button>`;
    return '';
  }
  function syncAuth() {
    const notice = $('[data-publish-auth]', root);
    if (!notice) return;
    notice.innerHTML = authNotice();
    notice.hidden = !notice.innerHTML;
  }
  const label = (name, text) => `<span class="field-label">${text}<i>*</i>${changedMark(name)}${LIMIT_COUNT}</span>`;

  function showForm() {
    if (gated()) return showGate();
    showing = 'form';
    const note = original ? resubmitPage() : { title: '发起题目', section: 'new', heading: '让每份答案，从同一题开始',
      description: '写清要测试的能力，提供完整提示词；也可以附上一份模型结果展示它的效果。', meta: sideSteps(0) };
    root.innerHTML = `${ctx.pageStart({ ...note, meta: `${note.meta}${DRAFT_NOTE}` })}
      <section class="block wrap publish-layout">
        <form class="publish-form" novalidate>
          ${restored ? `<div class="notice draft-restored" data-draft-restored>${icon('clock')}<p>已恢复你上次没写完的内容。</p><button class="btn sm" type="button" data-act="forget-draft">清空重写</button></div>` : ''}
          <div data-sample-kept></div>
          ${original ? `${reviewVerdict(original.moderation)}<p class="fine">下面是你上次提交的内容，改过的项会标出「已修改」。</p>`
            : '<div class="notice publish-auth has-lead" data-publish-auth hidden></div><div data-form-gate></div>'}
          <label class="field">${label('title', '题目标题')}<input class="input" name="title" required data-limit="70" autocomplete="off" enterkeyhint="next" placeholder="例如：体素中国古典建筑群" value="${esc(question.title)}"></label>
          <label class="field">${label('summary', '测试简述')}<textarea class="input" name="summary" required data-limit="400" rows="3" placeholder="需要完成什么？能测出模型的哪些能力？">${esc(question.summary)}</textarea></label>
          ${categoryField(question.category, question.subcategory)}
          ${domainField(platform, question.domains)}
          <div class="field"><div class="field-head"><label for="publish-prompt">${label('prompt', '完整提示词')}</label>
              <div class="seg" role="group" aria-label="提示词显示方式"><button type="button" data-prompt-view="edit" aria-pressed="true">编写</button><button type="button" data-prompt-view="preview" aria-pressed="false">预览</button></div></div>
            <textarea class="input" id="publish-prompt" name="prompt" required data-limit="20000" rows="12" placeholder="${promptPlaceholder(question)}">${esc(question.prompt)}</textarea>
            <div class="prompt-preview" data-prompt-preview hidden></div>
            <p class="fine music-prompt-guide" data-music-prompt-guide${question.category === '音乐' ? '' : ' hidden'}><b>音乐题提示词要求：</b><span>提示词中须明确要求模型导出单个 .mp3 音频文件。</span><button class="link" type="button" data-act="insert-mp3-note">插入导出 MP3 要求</button></p><p class="fine music-prompt-guide" data-pdf-prompt-guide${question.category === '静态网页' && question.subcategory === 'PDF' ? '' : ' hidden'}><b>PDF 题提示词要求：</b><span>建议在提示词中明确要求模型生成并导出为单个 .pdf 文件。</span><button class="link" type="button" data-act="insert-pdf-note">插入导出 PDF 要求</button></p><p class="fine">题库搜索会匹配提示词全文，技术栈、主题等写在提示词里即可，不另设标签。</p></div>
          ${refs ? '<div data-ref-host></div>' : ''}
          <div class="field" data-formats>${formatField()}</div>
          ${original ? sampleField() : ''}
          <p class="form-error" role="alert"></p>
          ${original ? `<div class="form-actions"><button class="btn primary" type="submit" value="resubmit">重新提交审核${icon('right')}</button><a class="btn" href="#/me/questions">取消</a><span class="fine">内容和上次相同时不能提交。</span></div>`
            : `<div class="form-actions" data-form-actions></div>`}
          ${DRAFT_NOTE}
        </form>
        ${original ? '<aside class="publish-note"><h3>重新提交会怎样</h3><p>题目回到「等待人工审核」，管理员会看到上次意见和你改了哪些地方。</p><p>不再检查发起资格；重新进入待审，计入待审数量。</p><p>通过前只有你能看到。也可以回到「我的题目」删除这道题。</p></aside>'
          : '<aside class="publish-note"><h3>一道可比较的题目</h3><p>简述说明测试目标。<br>类型决定提交格式，领域方便读者找到它。<br>提示词作为所有作品的共同依据。</p><p>可以选择附上一份用这份提示词生成的模型结果，让管理员和大家更快看到它能做出什么。</p><p>题目由管理员人工审核，示例结果另做内容审核；通过前只有你能看到。测试文字、灌水或广告不会通过。</p></aside>'}
      </section>${ctx.pageEnd()}`;
    setPageTitle([original ? '修改后重新提交' : '发起题目', ctx.DATA.title]);
    const form = $('.publish-form', root);
    const error = $('.form-error', form);
    syncAuth();
    syncKept();
    syncDomains(form);
    if (refs) refs.mount($('[data-ref-host]', form));
    $$('[data-limit]', form).forEach(syncCount);
    showDraftNote(root, restored);
    const markChanged = () => {
      for (const name of original ? TEXTS : []) $(`[data-changed="${name}"]`, form).hidden = $(`[name="${name}"]`, form).value.trim() === (original[name] ?? '').trim();
    };
    markChanged();
    const syncCategoryHints = () => {
      const isMusic = question.category === '音乐';
      const isPdf = question.category === '静态网页' && question.subcategory === 'PDF';
      const musicNotice = $('[data-music-category-notice]', form);
      if (musicNotice) musicNotice.toggleAttribute?.('data-selected', isMusic);
      const pdfNotice = $('[data-pdf-subcategory-notice]', form);
      if (pdfNotice) {
        pdfNotice.hidden = !isPdf;
        pdfNotice.toggleAttribute?.('data-selected', isPdf);
      }
      const guide = $('[data-music-prompt-guide]', form);
      if (guide) guide.hidden = !isMusic;
      const pdfGuide = $('[data-pdf-prompt-guide]', form);
      if (pdfGuide) pdfGuide.hidden = !isPdf;
      const area = $('[name="prompt"]', form);
      if (area) area.placeholder = promptPlaceholder(question);
    };
    // 预览 shows the prompt as the question page will: verbatim, after its reference images.
    function setPromptView(view) {
      const preview = view === 'preview', area = promptArea(), box = $('[data-prompt-preview]', form);
      if (!box || preview === !box.hidden) return;
      if (preview) {
        const images = refs?.previews() ?? [];
        box.innerHTML = `${referenceSheet(images, { key: PREVIEW_REFS, credit: refs?.credit(), download: false })}${area.value.trim()
          ? `<pre data-i18n-ignore>${linkReferences(area.value.trim(), images, PREVIEW_REFS)}</pre>` : '<p class="fine">还没有填写提示词。</p>'}`;
      }
      area.hidden = preview;
      box.hidden = !preview;
      $$('[data-prompt-view]', form).forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.promptView === view)));
    }
    // Any edit answers a refusal by the server; the problems found here clear themselves (work-fields.js).
    const edited = () => { if (!$('.has-problem', form)) error.textContent = ''; draft.save(); };
    root.oninput = (event) => { if (event.target.matches('[name="prompt"]')) refs?.advise(); markChanged(); edited(); };
    root.onchange = (event) => {
      edited();
      if (event.target.matches('[name="domains"]')) { syncDomains(form); return; }
      if (event.target.matches('[name="subcategory"]')) {
        question.subcategory = event.target.value;
        if (question.category === '静态网页') {
          question.templates = question.subcategory === 'PDF' ? ['pdf'] : ['static'];
          $('[data-formats]', form).innerHTML = formatField();
        }
        syncCategoryHints();
        return;
      }
      if (!event.target.matches('[name="category"]')) return;
      question.category = event.target.value;
      const enabledSubs = subcategoriesOf(question.category).filter((s) => !s.disabled);
      if (!enabledSubs.some((s) => s.name === question.subcategory)) question.subcategory = enabledSubs[0]?.name ?? '';
      const subHost = $('[data-subcategory-picker]', form);
      if (subHost) subHost.innerHTML = subcategoryFieldHtml(question.category, question.subcategory);
      question.templates = question.category === '静态网页' && question.subcategory === 'PDF'
        ? ['pdf']
        : [...categoryOf(question.category).templates];
      $('[data-formats]', form).innerHTML = formatField();
      syncCategoryHints();
    };
    root.onclick = async (event) => {
      const view = event.target.closest('[data-prompt-view]');
      if (view) return setPromptView(view.dataset.promptView);
      const act = event.target.closest('[data-act]')?.dataset.act;
      if (act?.startsWith('insert-')) {
        setPromptView('edit');
        insertNote(act === 'insert-mp3-note' ? '请通过代码制作完整音乐，并导出为单个标准的 .mp3 音频文件。' : '请生成并导出为单个标准的 .pdf 文档文件。', { section: false });
      }
      if (act === 'to-sample') form.requestSubmit($('button[value="sample"]', form));
      if (act === 'toggle-samples') { removeSamples = !removeSamples; $('[data-samples]', form).outerHTML = sampleField(); }
      if (act === 'forget-draft' && await confirmDialog({ title: '清空已填写的内容？', message: original ? '表单会回到你上次提交的内容。' : '题目信息和参考图都会清空，不能恢复。', confirm: '清空重写', danger: true }) && active) {
        draft.clear();
        if (original) question = submitted();
        restoreDraft();
        showForm();
        scrollTo({ top: 0 });
      }
    };
    root.onkeydown = nextFieldOnEnter;
    async function submitQuestion(mode, { fromHistory = false } = {}) {
      error.textContent = '';
      setPromptView('edit');
      const typed = readForm(form), { category, subcategory, domains } = typed;
      const [title, summary, prompt] = TEXTS.map((name) => typed[name].trim());
      const templates = category === '静态网页' && subcategory === 'PDF'
        ? ['pdf']
        : category === '静态网页' && (subcategory === '网页' || subcategory === '像素画')
          ? ['static']
          : typed.templates;
      const problems = [];
      const need = (ok, name, message, more) => { if (!ok) problems.push({ name, message, ...more }); };
      const fits = (name, message) => need(!overLimit(form.elements[name]), name, message, { missing: false });
      need(title, 'title', '请填写题目标题');
      fits('title', '题目标题最多 70 字，请删减');
      need(summary, 'summary', '请填写测试简述');
      fits('summary', '测试简述最多 400 字，请删减');
      need(categoryOf(category), 'category', '请选择题目类型');
      need(domains.length, 'domains', '请选择所属领域');
      need(prompt, 'prompt', '请填写完整提示词');
      fits('prompt', '完整提示词最多 20000 字，请删减');
      need(!prompt || category !== '音乐' || /mp3/i.test(prompt), 'prompt', '音乐题的完整提示词中须明确要求导出 MP3（请包含 .mp3 或 MP3 导出说明）',
        { missing: false, solved: () => /mp3/i.test(form.elements.prompt.value) });
      need(!categoryOf(category) || templates.length, 'templates', '请至少选择一种提交格式');
      if (showProblems(form, problems, error)) return false;
      if (refs?.blocker()) { error.textContent = refs.blocker(); return false; }
      try {
        if (!(await requireUser('登录后继续，已填写的内容会保留')) || !active) return false;
      } catch (err) { error.textContent = err.message; return false; }
      const owner = accountVersion();
      const here = () => active && $('.publish-form', root) === form;
      const current = () => here() && owner === accountVersion();
      if (!current()) return false;
      const before = JSON.stringify(question);
      question = { title, summary, category, subcategory, domains, prompt,
        templates, ...(refs?.value().length ? { references: refs.value(), referenceCredit: refs.credit() } : {}) };
      if (mode === 'sample') { draft.flush(); enterSample({ fromHistory, changed: before !== JSON.stringify(question) }); return true; }
      const kept = flow?.kept();
      if (kept && !(await confirmDialog({ accountBound: true, title: '单独提交题目？', message: `已附上的示例结果「${kept.file}」会被丢弃，题目单独进入审核。`, confirm: '丢弃示例并提交' }))) return false;
      if (!current()) return false;
      const buttons = $$('button[type="submit"]', form);
      const lock = (disabled) => buttons.forEach((button) => { button.disabled = disabled; });
      lock(true);
      // The form stays as it was after any failure; after an expired session it waits for the sign-in.
      const failed = (err) => {
        if (here()) lock(false);
        if (current()) error.textContent = err.message;
        return false;
      };
      if (original) {
        // Unchanged references stay out of the request; the server rejects a resubmission that changes nothing.
        try {
          const { question: saved } = await api(`questions/${encodeURIComponent(original.id)}/resubmit`, { method: 'POST',
            body: { title, summary, category, domains, prompt, templates,
              ...(subcategory !== (original.subcategory ?? '') ? { subcategory } : {}),
              ...(refs?.changed() ? { references: refs.value(), referenceCredit: refs.credit() } : {}), removeSamples } });
          if (!current()) return false;
          draft.clear();
          toast('已重新提交，等待人工审核');
          await refreshPlatform('question');
          if (current()) showResubmitted(saved);
          return true;
        } catch (err) { return failed(err); }
      }
      try {
        const result = await api('questions', { method: 'POST', body: question });
        if (!current()) return false;
        draft.clear();
        toast('题目已提交，等待人工审核');
        flow?.drop();
        flow = null;
        await refreshPlatform('question');
        if (current()) showDone(result);
        return true;
      } catch (err) {
        if (err.code === 'level_required' && current()) {
          // Demoted while writing: the block replaces the form's top, what was typed stays.
          stopGate?.();
          const host = $('[data-form-gate]', root);
          if (host) { stopGate = levelGate(host, 'question'); host.scrollIntoView({ block: 'center' }); }
        }
        return failed(err);
      }
    }
    // Keep the form locked through authorization, confirmation and the write.
    let submitting = false;
    proceed = async (mode, options) => {
      if (submitting) return false;
      submitting = true;
      try { return await submitQuestion(mode, options); }
      finally { submitting = false; }
    };
    root.onsubmit = (event) => {
      if (event.target !== form) return;
      event.preventDefault();
      void proceed(event.submitter?.value === 'sample' ? 'sample' : 'plain');
    };
  }

  // A picture dropped or pasted anywhere on the form joins the reference images. Any other file is refused
  // here, or the browser would open it in place of the page.
  function takeImages(files) {
    void refs?.add(files);
    $('[data-ref-host]', root)?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }
  const onDrop = (event) => {
    if (showing !== 'form' || event.defaultPrevented || ![...(event.dataTransfer?.types ?? [])].includes('Files')) return;
    event.preventDefault();
    if (event.type === 'drop') takeImages([...event.dataTransfer.files]);
  };
  const onPaste = (event) => {
    const { files = [], types = [] } = event.clipboardData ?? {};
    // Text copied from an office program brings a picture of itself along; the text is what is meant.
    if (showing !== 'form' || !refs || !files.length || [...types].includes('text/plain')) return;
    event.preventDefault();
    takeImages([...files]);
  };
  const pageEvents = { dragover: onDrop, drop: onDrop, paste: onPaste };
  Object.entries(pageEvents).forEach(([type, listener]) => addEventListener(type, listener));

  // The form says what it holds of a result left to edit the question, and leads back to it.
  function syncKept() {
    if (original) return;
    const form = $('.publish-form', root);
    if (!form) return;
    const kept = flow?.kept();
    $('[data-sample-kept]', form).innerHTML = kept ? `<div class="notice sample-kept">${icon('file')}<p><b>示例结果已保留</b>${['<span data-i18n-ignore>' + esc(kept.file) + '</span>', kept.confirmed ? '<span>试加载已确认</span>' : '<span>试加载待确认</span>', ...(kept.filled ? ['<span>结果信息已填写</span>'] : [])].join(' · ')}。改完题目后回到示例继续；改了提示词需要重新确认试加载。</p><button class="btn sm" type="button" data-act="to-sample">回到示例结果${icon('right')}</button></div>` : '';
    $('[data-form-actions]', form).innerHTML = `${kept
      ? `<button class="btn primary" type="submit" value="sample">回到示例结果${icon('right')}</button><button class="btn" type="submit" value="plain">单独提交题目</button>`
      : `<button class="btn primary" type="submit" value="plain">单独提交题目</button><button class="btn" type="submit" value="sample">附上示例结果${icon('right')}</button>`}<a class="btn" href="#/questions">取消</a><span class="fine">发起即表示你同意 <a href="#/terms" target="_blank" rel="noopener">《使用条款》</a> 与 <a href="#/privacy" target="_blank" rel="noopener">《隐私政策》</a>。</span>`;
    $('.side-steps', root).outerHTML = sideSteps(0, kept);
  }

  let sampleHash;
  function enterSample({ fromHistory = false, changed = false } = {}) {
    sampleHash = location.hash;
    if (!fromHistory) history.pushState({ ...history.state, publish: 'sample' }, '');
    showing = 'upload';
    if (!flow) { showUpload(); scrollTo({ top: 0 }); return; }
    Object.assign(flowTask, { title: question.title, category: question.category, subcategory: question.subcategory, prompt: question.prompt, templates: question.templates });
    if (flow.resume()) { $('[data-sample-notice]', root)?.scrollIntoView({ block: 'center' }); return; }
    scrollTo({ top: 0 });
    if (changed) toast('题目信息已更新，示例结果已保留');
  }

  // Leaving the result steps mid-upload ends the upload; asked first, staying is the default.
  function confirmLeave() {
    return new Promise((resolve) => {
      let leave = false;
      const sheet = openDialog({ accountBound: true, title: '文件还在上传', className: 'confirm-sheet',
        body: '<p class="sheet-text">返回修改题目会中断这次上传。题目内容会保留，改完后需要重新选择文件。</p><div class="sheet-actions"><button class="btn" type="button" data-leave>中断并返回</button><button class="btn primary" type="button" data-sheet-close>继续上传</button></div>',
        onClose: () => resolve(leave) });
      $('[data-leave]', sheet.el).addEventListener('click', () => { leave = true; sheet.close(); });
    });
  }
  function backToForm() {
    flow.suspend();
    if (!flow.kept()) { flow.destroy(); flow = null; }
    showForm();
    scrollTo({ top: 0 });
  }
  async function editQuestion() {
    if (flow.uploading() && !(await confirmLeave())) return;
    if (!active || showing !== 'upload') return;
    if (history.state?.publish !== 'sample') return backToForm();
    skipGuard = true;
    history.back();
  }
  // Back from the result steps edits the question; forward from the form returns to them.
  const onPopState = (event) => {
    if (!active) return;
    if (event.state?.publish === 'sample') {
      if (showing === 'form') void proceed('sample', { fromHistory: true }).then((moved) => { if (!moved && active) history.back(); });
      return;
    }
    if (showing !== 'upload' || location.hash !== sampleHash) return;
    // The pending write owns this sample. Returning to its editor could submit it again.
    if (flow.submitting()) { history.pushState({ ...history.state, publish: 'sample' }, ''); return; }
    if (skipGuard) { skipGuard = false; backToForm(); return; }
    // A submitted question is not edited again; back goes on to where the author came from.
    if (flow.finished()) { history.back(); return; }
    if (!flow.uploading()) { backToForm(); return; }
    void confirmLeave().then((leave) => {
      if (!active || showing !== 'upload') return;
      if (leave) backToForm();
      else history.pushState({ ...history.state, publish: 'sample' }, '');
    });
  };
  addEventListener('popstate', onPopState);
  // A return to this page from elsewhere starts on the form, whichever of its entries it lands on.
  if (history.state?.publish) history.replaceState({ ...history.state, publish: null }, '');

  function brief() {
    return `<section class="step is-done" data-step="0">
      <header class="step-head"><span class="num">01</span><h2>题目信息</h2><button class="btn sm step-action" type="button" data-act="edit-question">${icon('prev')}修改题目</button><p>管理员会对照这些内容人工审核</p></header>
      <div class="step-body question-brief">
        <h3 data-i18n-ignore>${esc(question.title)}</h3>
        <p data-i18n-ignore>${esc(question.summary)}</p>
        <p class="work-meta">${[esc(categoryLabel(question.category)), question.subcategory ? esc(question.subcategory) : '', ...question.domains.map(esc), question.templates.map((t) => TEMPLATE_LABELS[t]).join(' / ')].filter(Boolean).join(' · ')}</p>
        ${refs ? referenceSheet(refs.previews(), { key: 'new-question', download: false }) : ''}
        <details class="prompt-peek"><summary>${icon('guide')}完整提示词 · 示例结果需按它生成</summary><pre>${esc(question.prompt)}</pre></details>
      </div>
    </section>`;
  }

  // A question always waits for a person; its sample result is moderated alongside it.
  function questionStages(work) {
    const status = work?.moderation?.status;
    const sample = !work ? null : status === 'rejected' ? '未通过内容审核，不会展示'
      : status === 'review' ? '等待人工复核' : status === 'pending' ? contentStage()[1] : '已通过';
    return [['题目审核', '管理员人工审核，通过前仅你可见'], ...(sample ? [['示例结果', sample]] : []),
      ['进入题库', work ? '示例结果作为第一份作品展示' : '其他人可以上传各自的结果']];
  }
  function done({ question: saved, work }) {
    const q = saved.moderation?.status ?? 'pending';
    const sampleWaiting = work && ['pending', 'review'].includes(work.moderation?.status);
    const passed = ['approved', 'legacy'].includes(q);
    const current = !passed ? 0 : sampleWaiting ? 1 : -1;
    const view = q === 'rejected'
      ? ['未通过', `「${saved.title}」没有通过审核`, '题目不会公开。可以在「我的题目」按意见修改后重新提交。']
      : !passed ? ['等待人工审核', `「${saved.title}」已提交审核`, work ? '管理员审核题目的同时，示例结果做内容审核。通过前只有你能看到，这一页会自动更新。' : '管理员审核通过后，题目进入题库并开放投稿。']
      : sampleWaiting ? ['题目已通过', `「${saved.title}」已进入题库`, '示例结果还在内容审核，通过后作为第一份作品展示。']
      : ['已公开', `「${saved.title}」已进入题库`, '其他人现在可以上传各自模型的结果。'];
    const reason = q === 'rejected' && saved.moderation?.reason ? `<p class="result-reason">${icon('alert')}<span><span>原因：</span><span data-i18n-ignore>${esc(saved.moderation.reason)}</span></span></p>` : '';
    const stages = questionStages(work);
    return `<section class="submit-done">
      <p class="kicker"><span class="num">已提交</span><span>${view[0]}</span></p>
      <h2>${esc(view[1])}</h2><p>${view[2]}</p>${reason}
      ${q === 'rejected' ? '' : stageTrack(stages, current < 0 ? stages.length - 1 : current, { row: true })}
      <div class="actions"><a class="btn primary" href="#/me/questions">查看我的题目${icon('right')}</a>${work?.scene && q !== 'rejected' ? `<a class="btn" href="${esc(work.scene)}" target="_blank" rel="noopener">预览示例结果${icon('arrow')}</a>` : ''}<button class="btn" type="button" data-act="new-question">再发起一道题</button></div>
    </section>`;
  }

  // Shown after a question is submitted without a result; the upload flow draws its own.
  function showDone(result) {
    showing = 'done';
    root.innerHTML = `${ctx.pageStart({ title: '发起题目', section: 'new', heading: '题目已提交审核' })}
      <section class="block wrap">${done(result)}</section>${ctx.pageEnd()}`;
    root.onclick = (event) => {
      if (event.target.closest('[data-act="new-question"]')) newQuestion();
    };
    scrollTo({ top: 0 });
  }
  function newQuestion() {
    flow?.destroy();
    flow = null;
    draft.clear();
    restoreDraft();
    showForm();
  }
  function showResubmitted(saved) {
    showing = 'done';
    const kept = samples.length && !removeSamples;
    root.innerHTML = `${ctx.pageStart({ ...resubmitPage(), heading: '已重新提交审核' })}<section class="block wrap"><section class="submit-done">
      <p class="kicker"><span class="num">已重新提交</span><span>第 ${saved.moderation?.round ?? 2} 次 · 等待人工审核</span></p>
      <h2>${esc(`「${saved.title}」已重新提交审核`)}</h2><p>管理员会对照上次意见审核，通过后进入题库并开放投稿。通过前只有你能看到。</p>
      ${stageTrack([['按意见修改', '已完成'], ['题目审核', '管理员人工审核，通过前仅你可见'], ['进入题库', kept ? '示例结果作为第一份作品展示' : '其他人可以上传各自的结果']], 1, { row: true })}
      <div class="actions"><a class="btn primary" href="#/me/questions">查看我的题目${icon('right')}</a></div>
    </section></section>${ctx.pageEnd()}`;
    root.onclick = null;
    root.onsubmit = null;
    scrollTo({ top: 0 });
  }

  function showUpload() {
    flowTask = { id: NEW_QUESTION, title: question.title, category: question.category, subcategory: question.subcategory, prompt: question.prompt, templates: question.templates, promptVariants: [] };
    flow = uploadFlow(root, ctx, {
      task: flowTask,
      draftTask: NEW_QUESTION,
      lead: { label: '题目信息', html: brief, act: 'edit-question' },
      page: (finished) => ({ title: '发起题目', section: 'new', heading: finished ? '题目已提交审核' : '附上一份示例结果',
        description: '选填：用这道题的提示词让模型生成一份结果，展示题目的效果。' }),
      fileNote: '上传用这份提示词让模型生成的结果',
      infoLabel: '结果信息',
      submitLabel: '提交题目与结果',
      submitNote: '通过审核前只有你能看到题目和结果。',
      stages: [['题目审核', '管理员人工审核，通过前仅你可见'], ['示例结果', moderated() ? contentStage()[1] : '随题目一起公开'], ['进入题库', '示例结果作为第一份作品展示']],
      waiting: ({ question: saved, work }) => ['pending', 'review'].includes(saved.moderation?.status ?? 'pending') || ['pending', 'review'].includes(work?.moderation?.status),
      async submit({ draftId, confirmed, ...work }) {
        const owner = accountVersion();
        const result = await api('questions', { method: 'POST', body: { ...question, draftId, confirmed, work } });
        if (!active || owner !== accountVersion()) return result;
        draft.clear();
        toast('题目已提交，等待人工审核');
        await refreshPlatform('question');
        return result;
      },
      done,
      onAct(act) {
        if (act === 'edit-question') void editQuestion();
        if (act === 'new-question') newQuestion();
      },
    });
  }

  if (!resubmitId) restoreDraft();
  const ready = resubmitId ? loadResubmit() : showForm();
  return {
    ready,
    onPlatformChange(reason) {
      const change = draft.follow();
      if (change === 'expired' && (showing === 'upload' || showing === 'form' && snapshot())) void signInAgain();
      if (resubmitId) {
        if (change !== 'expired' && (reason === 'session' || reason === 'identity')) void loadResubmit();
        return;
      }
      if (change === 'changed' || change === 'adopted' && showing === 'form' && !snapshot()) {
        // Nothing of the earlier account stays; the new one finds its own draft.
        flow?.destroy();
        flow = null;
        restoreDraft();
        showForm();
        return;
      }
      if (showing === 'upload') { flow.onPlatformChange(reason); return; }
      syncAuth();
      // A result held for the form follows the account too.
      if (flow) {
        flow.onPlatformChange(reason);
        if (!flow.kept()) { flow.destroy(); flow = null; }
        syncKept();
      }
      // Passing the test (or a demotion) swaps the block and the form; what was typed waits in both.
      if (['form', 'gate'].includes(showing) && gated() !== (showing === 'gate')) {
        if (showing === 'form') question = { ...question, ...readForm() };
        showForm();
      }
    },
    destroy() {
      active = false;
      readRun++;
      readController?.abort();
      draft.destroy();
      removeEventListener('popstate', onPopState);
      Object.entries(pageEvents).forEach(([type, listener]) => removeEventListener(type, listener));
      stopGate?.();
      flow?.destroy();
      refs?.destroy();
      root.oninput = null;
      root.onclick = null;
      root.onchange = null;
      root.onsubmit = null;
      root.onkeydown = null;
    },
  };
}
