// The description of an upload, shared by submission, author editing and admin review.
// Field names follow the API body of POST /api/works and PATCH /api/works/:task/:id.
import { $, byName, esc, icon, reducedMotion } from './ui.js';
import { isStaff, platform } from './platform.js';
import { closestEntry, exactModel } from './match.js';
import { focusQuietly, optionItem } from './suggest.js';

const GENERATION_MODES = [
  ['single-turn', '一轮（智能体自主迭代也算一轮）'],
  ['multi-turn', '多轮'],
];
const INTERVENTIONS = [
  ['none', '只给了题目提示词，没有改代码'],
  ['prompt-guided', '追加过人工提示，但没有改代码'],
  ['code-edited', '人工改过代码'],
];

// Efforts the site offers on top of the server's list; free text still accepts any other.
export const effortOptions = () => ['Default', ...new Set([...(platform.site?.efforts ?? []), 'Ultra', 'Ultracode', 'Persistent'])];
// The suggestion list behind a datalist (see suggest.js); the datalist still names registered entries.
const suggest = (list) => `data-suggest="${list}" role="combobox" aria-autocomplete="list" aria-haspopup="listbox" aria-expanded="false" ${PLAIN}`;
// Names and labels: no autofill or autocorrect, and Enter moves on to the next field (nextFieldOnEnter).
const PLAIN = 'autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="next"';

const option = (value, text, selected) => `<option value="${esc(value)}"${selected ? ' selected' : ''}>${esc(text)}</option>`;
let workInputId = 0;

// How many works on the site use each model, harness and effort, and when a model's first
// work arrived (the registry has no release dates). Suggestions put common and new ones first.
let usageSnapshot;
let usageStats;
function usage(ctx) {
  if (usageSnapshot === ctx.DATA.tasks) return usageStats;
  const count = (map, key) => key && map.set(key, (map.get(key) ?? 0) + 1);
  const models = new Map(), harnesses = new Map(), efforts = new Map(), since = new Map();
  for (const r of ctx.DATA.tasks.flatMap((t) => t.results)) {
    const model = ctx.modelOf(r).name;
    count(models, model);
    const added = Date.parse(r.addedAt);
    if (added && !(since.get(model) <= added)) since.set(model, added);
    count(harnesses, ctx.harnessOf(r)?.name);
    count(efforts, String(r.effort ?? '').trim().toLowerCase());
  }
  usageSnapshot = ctx.DATA.tasks;
  usageStats = { models, harnesses, efforts, since };
  return usageStats;
}
const used = (map, key) => ` data-count="${map.get(key) ?? 0}"`;

function modelOptions(ctx, use) {
  return [...ctx.DATA.models].sort((a, b) => byName(a.name, b.name)).map((m) => `<option value="${esc(m.name)}" data-model-id="${esc(m.id)}" data-model-names="${esc(JSON.stringify({ aliases: m.aliases, legacyIds: m.legacyIds }))}"${used(use.models, m.name)}${use.since.has(m.name) ? ` data-since="${use.since.get(m.name)}"` : ''}>${esc(m.vendor)}</option>`).join('');
}

// A name that matches no registered model is a custom model and carries its own vendor.
export const registeredModel = (form, name) => exactModel(name, formModels(form))?.modelId;
// An unregistered name written like a registered model asks whether that model was meant, so
// one model does not end up as two leaderboard rows.
const guessHtml = (name, models) => {
  const guess = name && !models.some((m) => m.value === name) ? closestEntry(name, models) : null;
  return guess ? `是否指 <button class="link" type="button" data-i18n-ignore data-use-model="${esc(guess.value)}">${esc(guess.value)}</button>？` : '';
};
const formModels = (form) => [...$('datalist[data-models]', form).options].map(optionItem);
// Its vendor field starts from the vendor its name suggests (see models.js); set by workFieldsHtml.
let guessVendor = () => '';

function harnessOptions(ctx, selected, use) {
  const listed = [...ctx.HARNESSES.values()].filter((h) => h.listed || h.id === selected);
  if (selected && !ctx.HARNESSES.has(selected)) listed.push({ id: selected, name: selected });
  // The data registry orders common tools first; keep that order in every work form.
  return listed.map((h) => `<option value="${esc(h.name)}" data-harness-id="${esc(h.id)}"${used(use.harnesses, h.name)}></option>`).join('')
    + ['Pi', 'OMP', 'Xiaomi MiMo Desktop', 'Xiaomi MiMo Code']
      .filter((name) => !listed.some((h) => h.name === name))
      .map((name) => `<option value="${esc(name)}"${used(use.harnesses, name)}></option>`).join('');
}

const registeredHarness = (form, name) => [...$('datalist[data-harnesses]', form).options].find((o) => o.value === name)?.dataset.harnessId;

function providerOptions(ctx, selected) {
  return [...ctx.PROVIDERS.values()].map((p) => option(p.id, p.name, p.id === selected)).join('');
}

// work is an existing upload when editing; its values prefill the form. Required facts stay
// in view; the optional ones fold away (open when editing a work that already has them).
// extra is appended inside the fold, e.g. the submit page's cover picker.
// expanded keeps optional information visible during admin review.
export function workFieldsHtml(ctx, task, work = null, { extra = '', expanded = false } = {}) {
  // Staff upload mostly standard works by hand, so a new upload starts from the usual answers.
  const w = work ?? (isStaff() ? { provider: 'official', generationMode: 'single-turn', humanIntervention: 'none' } : {});
  const variants = task?.promptVariants ?? [];
  const modelName = ctx.MODELS.get(w.model)?.name ?? w.modelName ?? '';
  const custom = Boolean(modelName) && ![...ctx.DATA.models].some((m) => m.name === modelName);
  guessVendor = (name) => ctx.modelOf({ modelName: name }).vendor;
  const guess = custom && !w.vendor ? guessVendor(modelName) : '';
  const efforts = effortOptions();
  const use = usage(ctx);
  const inputId = ++workInputId;
  const modelList = `work-models-${inputId}`;
  const effortList = `work-efforts-${inputId}`;
  const harnessList = `work-harnesses-${inputId}`;
  const harnessName = ctx.HARNESSES.get(w.harness)?.name ?? w.harnessName ?? w.harness ?? '';
  const provider = ctx.providerOf(w)?.id ?? '';
  const filled = ['summary', 'note'].some((key) => w[key]);
  // A title that is only the default name follows later model and effort edits.
  const autoTitle = Boolean(w.title) && w.title === defaultTitle(modelName, w.effort ?? '');
  return `
    <label class="field"><span class="field-label">作品标题<small>选填</small></span><input class="input" name="title" maxlength="40" autocomplete="off" enterkeyhint="next" placeholder="例如：云山古刹" value="${esc(w.title ?? '')}"${autoTitle ? ` data-auto-title="${esc(w.title)}"` : ''}><span class="field-hint">不填则显示为「模型名称 · 推理档位」。</span></label>
    ${variants.length ? `<label class="field"><span class="field-label">提示词版本<i>*</i></span><select class="input" name="promptVariant" required><option value="">选择生成时用的版本</option>${variants.map((v) => option(v.id, v.label, v.id === w.promptVariant).replace('<option ', '<option data-i18n-ignore ')).join('')}</select><span class="field-hint">展厅会把同一模型的各版本合成一张卡片，可切换对比。</span></label>` : ''}
    ${work ? '' : `<div class="notice" role="note" id="${modelList}-notice">${icon('alert')}<p><b>如果需要提交Helium的作品，请先区分4 Helium和Helium！</b><span>我们有两个不同的模型ID；我们暂不知道区别，但是先按照官方口径区分。</span></p></div>`}
    <div class="field-row">
      <label class="field"><span class="field-label">模型名称<i>*</i></span><input class="input" name="modelName"${work ? '' : ` aria-describedby="${modelList}-notice"`} required maxlength="60" ${suggest(modelList)} value="${esc(modelName)}" placeholder="选择或填写模型名称"><datalist data-i18n-ignore id="${modelList}" data-models>${modelOptions(ctx, use)}</datalist><span class="field-hint">输入名称或版本号查找，如 56 即 5.6；列表里没有就直接输入新模型名称。</span><span class="field-hint model-guess" data-model-guess role="status">${guessHtml(modelName, ctx.DATA.models.map((m) => ({ value: m.name, aliases: m.aliases, legacyIds: m.legacyIds })))}</span></label>
      <label class="field"><span class="field-label">推理档位<i>*</i></span><input class="input" name="effort" required maxlength="20" ${suggest(effortList)} value="${esc(w.effort ?? '')}" placeholder="选择或填写档位"><datalist id="${effortList}">${efforts.map((e) => `<option value="${esc(e)}"${used(use.efforts, e.toLowerCase())}>${e === 'Default' ? '默认（Default）' : esc(e)}</option>`).join('')}</datalist><span class="field-hint">可选常用档位，也可直接手填；使用默认设置请填 Default。</span></label>
    </div>
    <label class="field" data-other-model${custom ? '' : ' hidden'}><span class="field-label">模型厂商</span><input class="input" name="vendor" maxlength="40" ${PLAIN} placeholder="例如 OpenAI、DeepSeek" value="${esc(custom ? w.vendor || guess : '')}" data-guess="${esc(guess)}"><span class="field-hint">这是未登记的自定义模型，填写厂商便于展厅归类；能从名称判断时已预填，可修改，不清楚可留空。</span></label>
    <div class="field-row">
      <label class="field"><span class="field-label">Harness<i>*</i></span><input class="input" name="harnessName" required maxlength="40" ${suggest(harnessList)} value="${esc(harnessName)}" placeholder="选择或填写 Harness"><datalist data-i18n-ignore id="${harnessList}" data-harnesses>${harnessOptions(ctx, w.harness, use)}</datalist><span class="field-hint">选择生成用的工具或环境；列表里没有就直接填写名称。</span></label>
      <label class="field"><span class="field-label">服务商<i>*</i></span><select class="input" name="providerId" required><option value="">选择服务商</option>${providerOptions(ctx, provider)}</select><span class="field-hint">「官方」指模型厂商自己的 API、网页或 App。</span></label>
    </div>
    <div class="field-row">
      <label class="field"><span class="field-label">生成方式<i>*</i></span><select class="input" name="generationMode" required><option value="">请选择</option>${GENERATION_MODES.map(([value, text]) => option(value, text, value === w.generationMode)).join('')}</select></label>
      <label class="field"><span class="field-label">人工介入<i>*</i></span><select class="input" name="humanIntervention" required><option value="">请选择</option>${INTERVENTIONS.map(([value, text]) => option(value, text, value === w.humanIntervention)).join('')}</select></label>
    </div>
    <p class="field-hint">只发了一次题目提示词、也没有改代码的作品会进入盲评；多轮或有人工介入的作品只在展厅展示。</p>
    <details class="more-fields"${expanded || filled ? ' open' : ''}><summary>${icon('next')}补充信息<small>选填 · 简介与补充说明，填了核验更快</small></summary><div class="step-body">
      <label class="field"><span class="field-label">简介${LIMIT_COUNT}</span><textarea class="input" name="summary" data-limit="200" rows="2" placeholder="一两句话介绍作品的看点">${esc(w.summary ?? '')}</textarea></label>
      <label class="field"><span class="field-label">补充说明${LIMIT_COUNT}</span><textarea class="input" name="note" data-limit="1000" rows="3" placeholder="对话轮次、追加了哪些提示、改了哪些代码等。">${esc(w.note ?? '')}</textarea></label>
      ${extra}
    </div></details>`;
}

const defaultTitle = (modelName, effort) => [modelName.trim(), effort.trim()].filter(Boolean).join(' · ').slice(0, 40);

// Pressing a button ends the typing before it. What that shows or hides waits until the pointer is up again:
// the button would otherwise move away from under its own click.
let pressed = false;
if (typeof document !== 'undefined') for (const type of ['pointerdown', 'pointerup', 'pointercancel']) document.addEventListener(type, () => { pressed = type === 'pointerdown'; }, true);
function whenReleased(show) {
  if (pressed) setTimeout(whenReleased, 50, show);
  else show();
}

// Shows the "other" inputs that belong to the changed field.
export function onWorkFieldChange(form, target) {
  const title = form.elements.title;
  if (['modelName', 'effort'].includes(target.name) && title?.dataset.autoTitle && title.value === title.dataset.autoTitle) {
    const name = form.elements.modelName.value;
    title.value = title.dataset.autoTitle = defaultTitle(exactModel(name, formModels(form))?.value ?? name, form.elements.effort.value);
  }
  if (target.name === 'modelName') {
    const name = target.value.trim();
    whenReleased(() => {
      $('[data-other-model]', form).hidden = !name || Boolean(registeredModel(form, name));
      $('[data-model-guess]', form).innerHTML = guessHtml(name, formModels(form));
    });
    // Refill only a vendor the uploader has not typed themselves.
    const vendor = form.elements.vendor;
    if (!vendor.value.trim() || vendor.value === vendor.dataset.guess) vendor.value = vendor.dataset.guess = name ? guessVendor(name) : '';
    return;
  }
}

// ---- limits and problems, shared with the question form (publish.js) ------------------------

// How long a text may be. The field takes more than that, so pasting never cuts a text silently; the count
// shows near the limit and turns vermilion past it.
export const LIMIT_COUNT = '<small class="field-count" data-count hidden></small>';
export const overLimit = (input) => Boolean(input?.dataset?.limit) && input.value.trim().length > Number(input.dataset.limit);
export function syncCount(input) {
  const count = $('[data-count]', input.closest('.field'));
  if (!count) return;
  const limit = Number(input.dataset.limit), length = input.value.trim().length;
  count.hidden = length < limit * 0.8;
  count.textContent = `${length.toLocaleString('en')} / ${limit.toLocaleString('en')}`;
  count.classList.toggle('is-over', length > limit);
}

const fieldOf = (form, name) => {
  const found = form.elements[name];
  return found && !found.tagName ? found[0] : found;
};
const boxOf = (form, name) => fieldOf(form, name)?.closest('.field, .confirm');
const answered = (form, name) => {
  const found = form.elements[name];
  if (!found) return true;
  if (!found.tagName) return [...found].some((el) => el.checked);
  return ['checkbox', 'radio'].includes(found.type) ? found.checked : Boolean(found.value.trim());
};
const marked = new WeakMap(); // form → { list, line } while it shows problems

const headline = (list) => (list.length === 1 ? list[0].message
  : list.every((p) => p.missing !== false) ? `还有 ${list.length} 项需要填写` : `有 ${list.length} 项需要修改`);
function drawLine(form) {
  const { list, line } = marked.get(form);
  if (!line) return;
  line.innerHTML = list.length < 2 ? esc(list[0]?.message ?? '') : `<span>${headline(list)}</span>${list.map((p) => {
    const label = boxOf(form, p.name)?.querySelector('.field-label')?.firstChild?.textContent.replace(/\s*\*$/, '') ?? p.label ?? '';
    return label ? ` <button class="link" type="button" data-problem="${esc(p.name)}">${esc(label)}</button>` : '';
  }).join('')}`;
}
function unmark(form, name) {
  const box = boxOf(form, name);
  box?.classList.remove('has-problem');
  box?.querySelector('.field-error')?.remove();
  fieldOf(form, name)?.removeAttribute('aria-invalid');
}
export function clearProblems(form) {
  const shown = marked.get(form);
  shown?.list.forEach((p) => unmark(form, p.name));
  if (shown?.line) shown.line.textContent = '';
  marked.delete(form);
}
export function goToProblem(form, name) {
  const input = fieldOf(form, name), box = boxOf(form, name);
  if (!input) return;
  input.closest('details')?.setAttribute('open', '');
  box.scrollIntoView?.({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
  focusQuietly(input);
}
// Marks every problem at its own field, between the label and the box so a suggestion list never covers it,
// and moves to the first. problems: [{ name, message, missing?, solved? }] in form order. line, the text by
// the submit button, counts them and links to each; both shrink as the fields are filled in.
export function showProblems(form, problems, line = null) {
  clearProblems(form);
  if (!problems.length) return '';
  marked.set(form, { list: [...problems], line });
  for (const { name, message } of problems) {
    const input = fieldOf(form, name), box = boxOf(form, name);
    if (!input) continue;
    input.setAttribute('aria-invalid', 'true');
    input.closest('details')?.setAttribute('open', '');
    box.classList.add('has-problem');
    const text = `<p class="form-error field-error">${esc(message)}</p>`;
    const label = box.querySelector('.field-head, .field-label');
    if (label) label.insertAdjacentHTML('afterend', text);
    else box.insertAdjacentHTML('beforeend', text);
  }
  drawLine(form);
  if (form.isConnected) goToProblem(form, problems[0].name);
  return headline(problems);
}
function recheck(form, name) {
  const shown = marked.get(form), problem = shown?.list.find((p) => p.name === name);
  const solved = () => (problem.missing === false ? !overLimit(form.elements[name]) : answered(form, name));
  if (!problem || !(problem.solved ?? solved)()) return;
  shown.list = shown.list.filter((p) => p !== problem);
  unmark(form, name);
  drawLine(form);
}

// Enter in a one-line field goes to the next one: these forms are long, and a send belongs to its button.
export function nextFieldOnEnter(event) {
  const input = event.target;
  if (event.key !== 'Enter' || event.defaultPrevented || event.isComposing || !input.matches?.('input.input')) return;
  event.preventDefault();
  const fields = [...input.form.elements].filter((el) => el.matches('.input, input[type="checkbox"], input[type="radio"]') && !el.disabled && el.offsetParent);
  fields[fields.indexOf(input) + 1]?.focus();
}

// Checks the form: { body, problems }, with body the API's fields. Admin saves and negative decisions may
// keep existing missing selections (requireComplete false).
export function checkWorkFields(form, task, { requireComplete = true } = {}) {
  const data = Object.fromEntries(new FormData(form));
  const text = (name) => (data[name] ?? '').trim();
  const modelName = text('modelName');
  const model = exactModel(modelName, formModels(form));
  const modelId = model?.modelId;
  const harnessName = text('harnessName');
  const harnessId = registeredHarness(form, harnessName);
  const title = text('title') || defaultTitle(model?.value ?? modelName, text('effort'));
  const problems = [];
  const need = (ok, name, message) => { if (requireComplete && !ok) problems.push({ name, message }); };
  need(!(task?.promptVariants ?? []).length || data.promptVariant, 'promptVariant', '请选择生成时用的提示词版本');
  need(modelName, 'modelName', '请选择或填写模型名称');
  need(text('effort'), 'effort', '请选择或填写推理档位');
  need(harnessName, 'harnessName', '请选择或填写 Harness');
  need(['official', 'unofficial'].includes(data.providerId), 'providerId', '请选择服务商');
  need(data.generationMode, 'generationMode', '请选择生成方式');
  need(data.humanIntervention, 'humanIntervention', '请选择人工介入程度');
  if (!title && !requireComplete) problems.push({ name: 'modelName', message: '请填写作品标题，或填写模型名称作为默认标题' });
  // An older record may hold a longer text; only one typed here is asked to be shorter.
  for (const [name, message] of [['summary', '简介最多 200 字，请删减'], ['note', '补充说明最多 1000 字，请删减']]) {
    const input = form.elements[name];
    if (overLimit(input) && input.value !== input.defaultValue) problems.push({ name, message, missing: false });
  }
  return { problems, body: {
    title,
    summary: data.summary ?? '',
    ...(data.promptVariant !== undefined ? { promptVariant: data.promptVariant } : {}),
    ...(modelId ? { modelId } : { modelName, vendor: text('vendor') }),
    effort: text('effort'),
    ...(harnessId ? { harnessId } : harnessName ? { harnessOther: harnessName } : { harnessId: '' }),
    providerId: data.providerId,
    generationMode: data.generationMode,
    humanIntervention: data.humanIntervention,
    note: data.note ?? '',
  } };
}
// The same check for the dialogs that edit a work: { body }, or { error } after marking the fields.
export function readWorkFields(form, task, options) {
  const { body, problems } = checkWorkFields(form, task, options);
  const error = showProblems(form, problems, $('.form-error:not(.field-error)', form));
  return error ? { error } : { body };
}

if (typeof document !== 'undefined') {
  for (const type of ['input', 'change']) document.addEventListener(type, (e) => {
    if (e.target.dataset?.limit) syncCount(e.target);
    if (e.target.form && marked.has(e.target.form)) recheck(e.target.form, e.target.name);
  });
  document.addEventListener('click', (e) => {
    const link = e.target.closest?.('[data-problem]');
    if (link?.form) goToProblem(link.form, link.dataset.problem);
  });
}

// Taking the suggested model fills it in as if it had been picked from the list.
if (typeof document !== 'undefined') document.addEventListener('click', (e) => {
  const button = e.target.closest?.('[data-use-model]');
  const input = button?.closest('form')?.elements.modelName;
  if (!input) return;
  e.preventDefault();
  input.value = button.dataset.useModel;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
});
