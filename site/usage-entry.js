// The administrators' 「用量」 block (token-cost design §5.6): in the upload form an administrator
// fills in, in 「管理 · 全部作品」 and from the preview drawer. Readers and ordinary members never see
// it, and the server only takes writes from administrators.
//
// A pasted tool summary or API usage is read in the browser as soon as it is pasted (usage-paste.js) and
// only the numbers are kept; text that cannot be read stays, with the reason beside it. Fields take 31k,
// 1.6M or 3.1万 and show the full number once left. Numbers that look mistyped are marked in red but never
// stop a save; text that is not a number does, since the server would refuse it. Converted amounts appear
// only while the server's switch is on.
import { $, $$, esc, formatTime, icon } from './ui.js';
import { accountVersion, api, metricsInfo, openDialog, refreshPlatform, toast } from './platform.js';
import { KINDS, parseAmount, parseDuration, problemOf, recognize, warnings } from './usage-paste.js';
import { PAID_BASIS, SOURCES, costOf, costShown, formatMoney, formatTokens, priceFor, tokensOf } from './usage.js';
import { currencyNow, loadPricing, pricingNow } from './usage-view.js';

// Fields in the order of the form: tokens, then the run. Time is entered in minutes and stored in seconds.
const FIELDS = [
  ['input', '输入', '31k'], ['cacheRead', '缓存读取', '1.6M'], ['cacheWrite', '缓存写入'], ['output', '输出（含推理）', '6.1k'],
  ['reasoning', '其中推理（选填）'], ['requests', '请求次数'], ['durationSec', '生成耗时（分钟）', '35 或 35m 8s'],
];
const PAID = { '': '—', ...PAID_BASIS };
// Where recognised numbers usually come from; the administrator can change it.
const SOURCE_OF = { 'claude-code': 'harness', codex: 'harness', anthropic: 'api', openai: 'api', gemini: 'api', mixed: 'api' };
const finite = (n) => typeof n === 'number' && Number.isFinite(n);
const shown = (key, value) => (!finite(value) ? '' : key === 'durationSec' ? String(Math.round((value / 60) * 10) / 10) : value.toLocaleString('en'));

// A field's text in the unit it is stored in; undefined when empty, null when it is not a number.
function readValue(key, text) {
  const n = parseAmount(text);
  if (key !== 'durationSec') return n == null ? n : Math.round(n);
  return n === null ? parseDuration(text) : n === undefined ? n : Math.round(n * 60 * 1000) / 1000;
}

// fold: closed to one line, for the upload form, where it is optional and rarely used. titled: false in a
// sheet that is already called 「用量」.
export function usageEntryHtml({ fold = false, titled = true } = {}) {
  const body = `<p class="field-hint">粘贴工具结束时显示的用量统计，或 API 返回的 usage，数字会自动填进下面。原文不保存；数字随表单一起保存，不进审核队列。</p>
    <textarea class="input usage-paste" rows="3" data-usage-paste autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="粘贴用量统计" placeholder="Total cost: … / Token usage: … / {&quot;usage&quot;: …}"></textarea>
    <p class="usage-recognize"><button class="btn sm" type="button" data-usage-recognize disabled>识别</button><span class="fine" role="status" data-usage-status></span></p>
    <details class="fold"><summary>${icon('next')}能识别哪些内容</summary><ul class="plain"><li>Claude Code 的 /cost 统计、Codex 结束时的 Token usage 一行，以及两者的会话日志（JSONL）。</li><li>Anthropic、OpenAI、Gemini 接口返回的 usage，可以是整段响应、多段响应或其中一截。</li><li>写明名称的数字，如「输入 31k，缓存读取 1.6M，输出 6.1k」。</li></ul></details>
    <p class="usage-model" hidden><span class="field-label">模型（取自作品信息）</span><b data-usage-model data-i18n-ignore></b></p>
    <div class="usage-grid">
      ${FIELDS.map(([key, label, example = '']) => `<label class="field" data-usage-field="${key}"><span class="field-label">${label}</span><input class="input" name="usage_${key}" inputmode="decimal" autocomplete="off" enterkeyhint="next" placeholder="${example}"><span class="field-hint usage-warn" data-usage-warn="${key}"></span></label>`).join('')}
      <div class="field usage-paid"><span class="field-label">实付（选填）</span>
        <span class="usage-paid-row"><span class="usage-paid-money" data-usage-money></span>
        <select class="input" name="usage_paidBasis" aria-label="实付方式">${Object.entries(PAID).map(([value, text]) => `<option value="${value}">${text}</option>`).join('')}</select></span></div>
    </div>
    <fieldset class="field usage-source"><legend class="field-label">数字的来源</legend><div class="seg">${Object.entries(SOURCES).map(([value, text]) => `<label><input type="radio" name="usage_source" value="${value}"><span>${text}</span></label>`).join('')}</div></fieldset>
    <div class="usage-sum" data-usage-sum></div>
    <p class="field-hint usage-error" role="alert" data-usage-error></p>
    <p class="fine" data-usage-meta>录入人与时间记进这件作品的管理记录，读者看不到。</p>`;
  const title = '<h3 class="mini-heading">用量<span class="badge">仅管理员</span></h3>';
  return fold ? `<details class="usage-entry" data-usage-entry><summary>${icon('next')}${title}<small>选填 · token、请求次数与耗时</small></summary><div>${body}</div></details>`
    : `<section class="usage-entry" data-usage-entry>${titled ? title : ''}${body}</section>`;
}

// What the fields say (texts: field → text). A field still showing the text a loaded or recognised value
// was shown as (exact) keeps that value exactly; typed minutes become seconds. paid comes from the amount
// fields when they are drawn, otherwise from the record as loaded, so a save never drops it.
export function readFields(texts, exact, { amount: amountText = '', currency = 'USD', basis = '' } = {}) {
  const usage = {}, bad = [];
  for (const [key] of FIELDS) {
    const text = texts[key] ?? '';
    if (exact[key] && text === exact[key].text) { if (finite(exact[key].value)) usage[key] = exact[key].value; continue; }
    const n = readValue(key, text);
    if (n === null) bad.push(key);
    else if (n !== undefined) usage[key] = n;
  }
  const amount = parseAmount(amountText);
  if (amount === null) bad.push('paidAmount');
  const paid = basis ? { basis, ...(finite(amount) ? { amount, currency } : {}) } : null;
  return { usage, paid, bad, amountWithoutBasis: finite(amount) && !basis };
}

// The amount paid and its currency are amounts too: they are drawn only while the server shows amounts.
const MONEY = `<input class="input" name="usage_paidAmount" inputmode="decimal" placeholder="金额" aria-label="实付金额" autocomplete="off">
  <select class="input" name="usage_paidCurrency" aria-label="实付币种"><option value="USD">USD</option><option value="CNY">CNY</option></select>`;

// Binds a block drawn by usageEntryHtml. `modelOf()` gives the work's current model { id, name } for
// the conversion; `draft` (any object) keeps what was typed across redraws of the form around it.
// read() → { usage, changed, error }: usage null means the record is to be removed.
export function bindUsageEntry(block, { modelOf = () => null, draft = {} } = {}) {
  let initial = null, source = draft.source ?? null, recognised = draft.recognised ?? null;
  // exact: per field, the text a stored or recognised value was shown as and that value. While the field
  // still shows that text, the value is saved as it was: 35m 7.9s stays 2107.9 seconds, not 35.1 minutes.
  const exact = draft.exact ??= {};
  // money: the paid amount and currency while their fields are not drawn; a record keeps them on save.
  let money = draft.money ?? { amount: '', currency: 'USD' };
  const input = (key) => block.querySelector(`[name="usage_${key}"]`);
  const status = $('[data-usage-status]', block), sum = $('[data-usage-sum]', block), problem = $('[data-usage-error]', block);

  function setSource(value) {
    source = value;
    draft.source = value;
    $$('[name="usage_source"]', block).forEach((option) => { option.checked = option.value === value; });
  }
  function setExact(key, value) {
    input(key).value = shown(key, value);
    exact[key] = { text: input(key).value, value: finite(value) ? value : undefined };
  }
  function values() {
    const shownMoney = Boolean(input('paidAmount'));
    return readFields(Object.fromEntries(FIELDS.map(([key]) => [key, input(key).value])), exact, {
      amount: shownMoney ? input('paidAmount').value : money.amount, currency: shownMoney ? input('paidCurrency').value : money.currency,
      basis: input('paidBasis').value });
  }
  // Draws or removes the amount and currency fields with the switch, keeping what they held.
  function syncMoney() {
    const slot = $('[data-usage-money]', block), want = costShown(pricingNow());
    if (want && !slot.firstChild) {
      slot.innerHTML = MONEY;
      input('paidAmount').value = money.amount;
      input('paidCurrency').value = money.currency;
    } else if (!want && slot.firstChild) slot.replaceChildren();
    if (input('paidAmount')) money = { amount: input('paidAmount').value, currency: input('paidCurrency').value };
    draft.money = money;
  }
  function refresh() {
    syncMoney();
    const { usage, bad } = values();
    for (const [key] of FIELDS) {
      const note = $(`[data-usage-warn="${key}"]`, block);
      note.textContent = bad.includes(key) ? '无法识别这个数字' : warnings(usage).find((w) => w.field === key)?.text ?? '';
      note.classList.toggle('is-issue', Boolean(note.textContent));
    }
    const model = modelOf();
    $('[data-usage-model]', block).textContent = model?.name ?? '';
    $('.usage-model', block).hidden = !model?.name;
    const pricing = pricingNow(), tokens = tokensOf(usage);
    const cost = costShown(pricing) ? costOf(usage, priceFor(pricing, model?.id), pricing.fx) : null;
    const tool = recognised?.shown && costShown(pricing) ? `<span>工具显示</span> <span class="usage-mono">$${esc(recognised.shown.amount)}</span>` : '';
    sum.innerHTML = cost
      ? `<p><span><span>按</span> <span data-i18n-ignore>${esc(model?.name ?? '')}</span> <span>官方标价折算</span></span><b>${esc(formatMoney(cost.total, currencyNow(), pricing.fx))}</b></p>
        <p class="fine"><span>${esc(`合计 ${formatTokens(tokens)} token`)}</span>${pricing.asOf ? ` · <span>${esc(`价格表 ${pricing.asOf}`)}</span>` : ''}${tool ? ` · ${tool}` : ''}</p>`
      : finite(tokens) ? `<p><span>${esc(`合计 ${formatTokens(tokens)} token`)}</span>${costShown(pricing) && model ? ' <span class="fine">未定价，只记 token</span>' : ''}</p>` : '';
    draft.texts = Object.fromEntries([...FIELDS.map(([key]) => key), 'paidBasis'].map((key) => [key, input(key).value]));
  }
  // Fills the fields from a record; loaded records become the baseline for "changed".
  function fill(usage, { baseline = false } = {}) {
    for (const [key] of FIELDS) setExact(key, usage?.[key]);
    money = { amount: finite(usage?.paid?.amount) ? String(usage.paid.amount) : '', currency: usage?.paid?.currency ?? 'USD' };
    $('[data-usage-money]', block).replaceChildren();
    input('paidBasis').value = usage?.paid?.basis ?? '';
    if (baseline) {
      initial = usage ?? null;
      setSource(usage?.source ?? null);
    }
    refresh();
  }

  // Says beside the text what was read and where it went, or why nothing was.
  function report(result, problem = '') {
    const names = (list) => `<span class="names">${list.map(([, label]) => `<span>${label}</span>`).join('')}</span>`;
    status.classList.toggle('is-issue', Boolean(problem));
    if (problem) { status.innerHTML = `${icon('alert')}<span>${esc(problem)}</span>`; return; }
    const found = FIELDS.filter(([key]) => finite(result.usage[key])), missing = FIELDS.filter(([key]) => !finite(result.usage[key]));
    status.innerHTML = `${icon('check')}<span><b>${esc(KINDS[result.kind] ?? result.kind)}</b>${result.parts > 1 ? ` · <span>${esc(`合计 ${result.parts} 段`)}</span>` : ''} · <span>已填入：</span>${names(found)}${missing.length ? `<br><span>没有找到：</span>${names(missing)}` : ''}${
      result.skipped ? `<br><span>${esc(`有 ${result.skipped} 行没有读懂，已跳过`)}</span>` : ''}${
      result.kind === 'text' ? '<br><span>请核对「输入」是否已经扣除缓存读取。</span>' : ''}</span>`;
  }
  const paste = $('[data-usage-paste]', block), button = $('[data-usage-recognize]', block);
  function takePaste() {
    const result = recognize(paste.value);
    if (!result) return report(null, problemOf(paste.value));
    if (result.reset) return report(null, '检测到计数器重置，建议用回填脚本');
    recognised = result;
    draft.recognised = result;
    // Only what the paste contains replaces a field; numbers typed by hand for the rest stay.
    for (const [key] of FIELDS) {
      const read = finite(result.usage[key]);
      if (read) setExact(key, result.usage[key]);
      input(key).closest('.field').classList.toggle('is-filled', read);
    }
    if (result.usage.source && SOURCES[result.usage.source]) setSource(result.usage.source);
    // Loose words do not tell where they came from; that stays with the administrator.
    else if (result.kind !== 'text' && (!source || SOURCE_OF[result.kind])) setSource(SOURCE_OF[result.kind] ?? 'log');
    // The pasted text is not kept: only the numbers move into the fields.
    paste.value = '';
    button.disabled = true;
    report(result);
    refresh();
    block.dispatchEvent(new Event('change', { bubbles: true }));
  }

  block.addEventListener('input', (e) => {
    if (e.target === paste) {
      button.disabled = !paste.value.trim();
      if (!paste.value.trim()) status.replaceChildren();
      // Pasted or dropped text is complete; typed text waits for the button.
      else if (/^insertFrom(?:Paste|Drop)/.test(e.inputType ?? '')) takePaste();
    } else if (e.target.name?.startsWith('usage_')) { e.target.closest('.field')?.classList.remove('is-filled'); refresh(); }
  });
  block.addEventListener('change', (e) => {
    const key = e.target.name?.startsWith('usage_') ? e.target.name.slice(6) : '';
    if (!key) return;
    if (key === 'source') setSource(e.target.value);
    // A readable number settles into the way a loaded one is shown; its exact value is kept.
    else if (FIELDS.some(([name]) => name === key) && e.target.value !== exact[key]?.text) {
      const value = readValue(key, e.target.value);
      if (value != null) setExact(key, value);
    }
    refresh();
  });
  button.addEventListener('click', takePaste);

  // Back from a redraw: the typed text and the chosen source come back.
  if (draft.texts) {
    for (const [key, value] of Object.entries(draft.texts)) if (input(key)) input(key).value = value;
    setSource(source);
    if (Object.values(draft.texts).some(Boolean)) block.setAttribute('open', '');
  }
  refresh();

  return {
    fill,
    refresh,
    setLoading(value) { block.inert = value; block.setAttribute('aria-busy', String(value)); },
    // After a failed read nothing in the block can be edited or saved, and it says why.
    disable(text) {
      $$('input, select, textarea, button', block).forEach((control) => { control.disabled = true; });
      block.classList.add('is-disabled');
      problem.textContent = text;
    },
    showMeta(record) {
      // An account name stays as written; the fallback for imports is interface text and translates.
      const who = (actor) => (actor?.name ? `<span data-i18n-ignore>${esc(actor.name)}</span>` : '<span>系统导入</span>');
      $('[data-usage-meta]', block).innerHTML = record?.createdAt
        ? `<span>录入</span> ${who(record.createdBy)} · <span data-i18n-time="${esc(record.createdAt)}">${formatTime(record.createdAt)}</span>${record.updatedAt && record.updatedAt !== record.createdAt ? ` · <span>修改</span> ${who(record.updatedBy)} · <span data-i18n-time="${esc(record.updatedAt)}">${formatTime(record.updatedAt)}</span>` : ''} · <span>读者看不到录入人与时间。</span>`
        : '录入人与时间记进这件作品的管理记录，读者看不到。';
    },
    read() {
      const { usage, paid, bad, amountWithoutBasis } = values();
      const empty = !Object.keys(usage).length && !paid;
      problem.textContent = '';
      const fail = (text, name) => {
        problem.textContent = text;
        if (block.matches('details')) block.open = true;
        block.querySelector(`[name="usage_${name}"]`)?.focus();
        return { error: text };
      };
      if (bad.length) return fail('用量里有无法识别的数字，请改正或清空', bad[0]);
      if (amountWithoutBasis) return fail('填写实付金额时请选择实付方式', 'paidBasis');
      if (!empty && !source) return fail('请选择数字的来源', 'source');
      const next = empty ? null : { ...usage, ...(paid ? { paid } : {}), source };
      const same = JSON.stringify(normal(next)) === JSON.stringify(normal(initial));
      return { usage: next, changed: !same };
    },
  };
}
const ORDER = ['input', 'cacheRead', 'cacheWrite', 'output', 'reasoning', 'requests', 'durationSec', 'paid', 'source'];
const normal = (usage) => (usage ? Object.fromEntries(ORDER.filter((key) => usage[key] != null).map((key) => [key, key === 'paid' ? { basis: usage.paid.basis, amount: usage.paid.amount, currency: usage.paid.amount == null ? undefined : usage.paid.currency } : usage[key]])) : null);

const path = (task, id) => `admin/works/${encodeURIComponent(task)}/${encodeURIComponent(id)}/usage`;
export const readUsage = (task, id) => api(path(task, id));
// Saves a read() result: a record replaces the old one, null removes it. The visit's one metrics read
// (platform.js metricsInfo) takes the change too, so pages redrawn after the catalog refresh show it.
export async function saveUsage(task, id, usage) {
  const saved = await (usage ? api(path(task, id), { method: 'PUT', body: usage }) : api(path(task, id), { method: 'DELETE' }));
  const info = await metricsInfo();
  if (info.supported) {
    const works = (info.usage[task] ??= {});
    if (usage) works[id] = usage; else delete works[id];
  }
  return saved;
}

// Loads a work's record into a bound block. True when the block may be saved: the record was read,
// or there is none (404). After any other failure the block stays empty and must not be saved, so an
// unread record is never overwritten.
export async function loadInto(entry, task, id) {
  const owner = accountVersion();
  entry.setLoading(true);
  void loadPricing().then(() => { if (owner === accountVersion()) entry.refresh(); });
  try {
    const { usage } = await readUsage(task, id);
    if (owner !== accountVersion()) return false;
    entry.fill(usage, { baseline: true });
    entry.showMeta(usage);
    return true;
  } catch (error) {
    if (owner !== accountVersion()) return false;
    entry.fill(null, { baseline: true });
    if (error.status === 404) return true;
    entry.disable(`用量没有读出（${error.message}），这次保存不会改动用量。关闭后重新打开再录入。`);
    return false;
  } finally {
    if (owner === accountVersion()) entry.setLoading(false);
  }
}

// The drawer's 「编辑」/「录入」: the block alone in a sheet.
export function openUsageSheet(work, { modelName } = {}) {
  const owner = accountVersion();
  let ready = false, saving = false, entry = null;
  // A number that cannot be read counts as an edit too: it would be lost all the same.
  const edited = () => { const read = ready ? entry.read() : null; return Boolean(read?.changed || read?.error); };
  const sheet = openDialog({
    title: '用量',
    className: 'usage-sheet',
    accountBound: true,
    confirmClose: () => (edited() ? '填写的用量还没有保存，关闭后会丢失。' : ''),
    body: `<form novalidate data-usage-form>${usageEntryHtml({ titled: false })}
      <div class="sheet-actions"><button class="btn" type="button" data-sheet-close>取消</button><button class="btn primary" type="submit" disabled>保存</button></div></form>`,
  });
  const form = $('[data-usage-form]', sheet.el);
  entry = bindUsageEntry($('[data-usage-entry]', form), { modelOf: () => ({ id: work.model, name: modelName ?? work.modelName }) });
  void loadInto(entry, work.task, work.id).then((ok) => { ready = ok; $('[type="submit"]', form).disabled = !ok; });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!ready || saving || !sheet.el.open || owner !== accountVersion()) return;
    const { usage, changed, error } = entry.read();
    if (error) return;
    if (!changed) { sheet.close(); return; }
    const button = $('[type="submit"]', form);
    saving = true;
    button.disabled = true;
    try {
      await saveUsage(work.task, work.id, usage);
      if (owner !== accountVersion()) return;
      sheet.close();
      toast(usage ? '用量已保存' : '用量记录已删除');
      await refreshPlatform('edit');
    } catch (err) {
      $('[data-usage-error]', form).textContent = err.message;
      button.disabled = false;
    } finally {
      saving = false;
    }
  });
  return sheet;
}
