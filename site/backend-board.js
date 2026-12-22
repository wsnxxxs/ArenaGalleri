import { $, brandMark, esc, formatDate, icon, pad, store } from './ui.js';
import { modelName, nextSort, ordered, redraw, sortHead } from './board-tools.js';
import { apiRemembered, recall, toast } from './platform.js';
import { textMatches } from './match.js';
import { formatTokens } from './usage.js';

export const BACKEND_TIERS = [
  { tier: 'EZ', slug: 'ez', name: '基础维护卷', weight: 1, languages: ['Python'], languageLabel: 'Python', status: '头部基本解决' },
  { tier: 'HD', slug: 'hd', name: '底层系统卷', weight: 2, languages: ['Go', 'C'], languageLabel: 'Go + C', status: '头部基本解决' },
  { tier: 'IN', slug: 'in', name: '高耦合排障卷', weight: 1, languages: ['Python'], languageLabel: 'Python', status: '深水区分化' },
  { tier: 'AT', slug: 'at', name: '架构演进卷', weight: 2, languages: ['Python'], languageLabel: 'Python', status: '头部基本解决' },
];

const TIER_MAP = new Map(BACKEND_TIERS.map((item) => [item.tier, item]));
const UNRELIABLE_STORE_KEY = 'backend-board-show-unreliable';

export const backendPath = (tier) => `leaderboard/backend${tier ? `?tier=${encodeURIComponent(String(tier).toUpperCase())}` : ''}`;
export function backendTierMeta(tier) {
  const key = String(tier ?? '').trim().toUpperCase();
  return TIER_MAP.get(key) ?? null;
}

const num = (value) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
};

const formatScore = (value, digits = 2) => (value == null ? '—' : value.toFixed(digits));
const rowName = (row) => String(row?.name ?? row?.modelName ?? row?.model ?? '').trim();
const isUnreliableRow = (row) => Boolean(row?.unreliable || row?.status === 'unreliable');
// What the server says about a run, as [paper, words]: one paper's note stands alone.
function rowNotes(row, isTier = false) {
  const direct = String(row?.note ?? row?.missing ?? row?.remark ?? '').trim();
  if (direct) return [['', direct]];
  if (isTier) return [];
  if (Array.isArray(row?.hours) && row.hours.length === 4) return [['', row.hours.map((h) => `${h}h`).join(' / ')]];
  const papers = new Map();
  for (const { tier } of BACKEND_TIERS) {
    const words = String(row?.[`${tier.toLowerCase()}Note`] ?? '').trim();
    if (words) papers.set(words, [...(papers.get(words) ?? []), tier]);
  }
  return [...papers].map(([words, tiers]) => [tiers.join('/'), words]);
}
const noteHtml = (notes) => notes.map(([papers, words]) => `${papers ? `<span data-i18n-ignore>${esc(papers)}</span> ` : ''}<span>${esc(words)}</span>`).join(' · ');

function tierScore(row, code) {
  const raw = row?.scores?.[code] ?? row?.tiers?.[code] ?? row?.parts?.[code] ?? row?.[code] ?? row?.[code.toLowerCase()];
  if (raw && typeof raw === 'object') return num(raw.score ?? raw.value);
  return num(raw);
}

function compositeTotal(row) {
  const explicit = num(row?.total600 ?? row?.totalScore ?? row?.compositeScore ?? row?.total ?? row?.score);
  if (explicit != null) return explicit;
  const parts = BACKEND_TIERS.map((t) => ({ weight: t.weight, score: tierScore(row, t.tier) }));
  if (parts.every((p) => p.score != null)) {
    return parts.reduce((sum, p) => sum + p.score * p.weight, 0);
  }
  return null;
}

function formatTokenValue(row, isTier = false) {
  const millions = num(isTier ? (row?.tokensM ?? row?.totalTokensM) : (row?.totalTokensM ?? row?.tokensM));
  if (millions != null) return `${millions.toFixed(2)}M`;
  const raw = isTier ? (row?.tokens ?? row?.totalTokens ?? row?.token) : (row?.totalTokens ?? row?.tokens ?? row?.token);
  if (typeof raw === 'string' && raw.trim()) return esc(raw.trim());
  const n = num(raw);
  return n == null ? '—' : esc(formatTokens(n));
}

function formatBrs(row) {
  const raw = row?.brs ?? row?.brsHealth ?? row?.health ?? row?.diffHealth;
  if (raw == null || raw === '') return '—';
  if (typeof raw === 'object') {
    const label = raw.label ?? raw.status ?? '';
    const value = raw.value ?? raw.score;
    if (label && value != null) return `${esc(label)} · ${esc(value)}`;
    return esc(label || (value ?? '—'));
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const pct = raw > 0 && raw <= 1 ? raw * 100 : raw;
    return `${Number(pct.toFixed(1))}%`;
  }
  return esc(String(raw));
}

function scoreBar(score, max) {
  if (score == null || !(max > 0)) return '';
  const pct = Math.max(0, Math.min(100, (score / max) * 100));
  return `<span class="range backend-range" aria-hidden="true"><i style="left:0;width:${pct.toFixed(2)}%;background:var(--ink-2)"></i><em style="left:${pct.toFixed(2)}%"></em></span>`;
}

function languagePills(languages) {
  return (languages ?? []).map((lang) => `<span class="tag-lang" data-i18n-ignore>${esc(lang)}</span>`).join('');
}

function backendNotes(isTier) {
  return `<details class="board-notes">
    <summary>计分方法${icon('next')}</summary>
    <dl>
      <div><dt>合成公式</dt><dd><span>Total = EZ×1 + HD×2 + IN×1 + AT×2，满分 600，同步换算为 100.00 百分制。</span><span class="en-gap">${isTier ? '当前页面展示单卷实测成绩，总分与加权汇总见「合成总榜」。' : 'EZ（基础维护卷，Python）×1、HD（底层系统卷，Go + C）×2、IN（高耦合排障卷，Python）×1、AT（架构演进卷，Python）×2。'}</span></dd></div>
      <div><dt>BRS 与 Diff</dt><dd>BRS 健康度衡量模型在多轮迭代修复与长链路改动中的回归稳定性；Diff 纪律要求补丁收敛在目标范围，避免越界改动或破坏既有测试约定。</dd></div>
      <div><dt>不可靠参考项</dt><dd>标注「灰测」或「V3转算」的条目来自灰度评测窗口或旧版 V3 基准分数折算，样本或题目口径不完全一致；默认显示供参考，取消勾选即可只看同口径正式实测。</dd></div>
      <div><dt>未完赛条目</dt><dd>缺卷或仅测单卷的模型不参与 4 卷合成总榜排名，单独列在「未完赛参考（缺卷）」区域。</dd></div>
    </dl>
  </details>`;
}

export function mountBackendBoard(container, ctx = {}) {
  const tier = ctx.tier ? String(ctx.tier).toUpperCase() : null;
  const fallback = ctx.task?.benchmark ?? null;
  const asked = ctx.state ?? {};
  let destroyed = false;
  let request = null;
  let currentData = null;
  let text = asked.q ?? '';
  let query = text.trim().toLowerCase();
  let sort = asked.sort || 'score';
  let showUnreliable = store.get(UNRELIABLE_STORE_KEY) !== 'false';
  const saveState = () => ctx.onState?.({ sort: sort === 'score' ? '' : sort, q: text.trim() });

  const resolveModel = (row) => {
    const input = { model: row?.model, modelName: rowName(row), vendor: row?.vendor };
    if (typeof ctx.DATA?.model === 'function') return ctx.DATA.model(input);
    if (typeof ctx.modelOf === 'function') return ctx.modelOf(input);
    return { name: input.modelName, vendor: input.vendor ?? '', logo: '' };
  };

  // `extra` lines under the name stand in for the columns a narrow table drops.
  const modelCell = (row, m, key, extra) => {
    const sub = [m.vendor, row?.harness].filter(Boolean).map((part) => `<span data-i18n-ignore>${esc(part)}</span>`).join(' · ');
    return `<td class="c-model"><span class="board-model">${brandMark(m, 'brand-mark sm')}<span class="board-name">${modelName(m, key, rowName(row) || m.name)}${row?.effort ? `<span class="badge" data-i18n-ignore>${esc(row.effort)}</span>` : ''}${row?.badge ? `<span class="badge${isUnreliableRow(row) ? ' provisional' : ''}">${esc(row.badge)}</span>` : ''}${sub ? `<small>${sub}</small>` : ''}${extra}</span></span></td>`;
  };

  const normalizeTiers = (data) => {
    const raw = Array.isArray(data?.tiers) ? data.tiers : null;
    return BACKEND_TIERS.map((base) => {
      const found = raw?.find((item) => String(item?.tier ?? item?.code ?? '').toUpperCase() === base.tier);
      return {
        ...base,
        ...found,
        tier: base.tier,
        slug: base.slug,
        languages: Array.isArray(found?.languages) && found.languages.length ? found.languages : base.languages,
        languageLabel: found?.languageLabel ?? base.languageLabel,
        weight: num(found?.weight) ?? base.weight,
        status: found?.statusLabel ?? found?.status ?? base.status,
      };
    });
  };

  // One table for the composite and for a single paper; a run that skipped papers keeps its scores in a
  // group of its own below the ranking.
  function render(data) {
    const tiers = tier ? [] : normalizeTiers(data), max = tier ? 100 : 600;
    const reliable = (list) => (Array.isArray(list) ? list : []).filter((row) => showUnreliable || !isUnreliableRow(row));
    const rows = reliable(data.rows), partial = tier ? [] : reliable(data.partialRows ?? data.partial);
    const scoreOf = (row) => tier ? num(row?.score ?? row?.totalScore) : compositeTotal(row);
    const tokensOf = (row) => num((tier ? row?.tokensM ?? row?.totalTokensM : row?.totalTokensM ?? row?.tokensM) ?? row?.totalTokens ?? row?.tokens);
    const values = { tokens: tokensOf, brs: (row) => num(row?.brs), ...Object.fromEntries(tiers.map((item) => [item.tier, (row) => tierScore(row, item.tier)])) };
    const columns = 5 + (tier ? 1 : tiers.length);
    const rowHtml = (ranked) => (row, index) => {
      const m = resolveModel(row), score = scoreOf(row), notes = rowNotes(row, Boolean(tier));
      const rank = !ranked ? null : showUnreliable && num(row?.rank) != null ? num(row.rank) : places.get(row);
      const pct = tier ? null : num(row?.total100 ?? row?.percentScore ?? row?.avgScore ?? row?.score100) ?? (score != null ? score / 6 : null);
      const cls = [ranked ? '' : 'is-partial', isUnreliableRow(row) ? 'is-unreliable' : '', rank === 1 ? 'is-first' : ''].filter(Boolean).join(' ');
      const search = [rowName(row), m?.vendor, row?.effort, row?.harness, row?.badge, ...notes.flat()].filter(Boolean).join(' ').toLowerCase();
      const key = `${rowName(row)}|${row?.effort ?? ''}|${row?.harness ?? ''}|${index}`;
      const papers = tiers.length ? `<small class="board-parts" data-i18n-ignore>${tiers.map((item) => `<span class="board-part">${item.tier} ${formatScore(tierScore(row, item.tier), 1)}</span>`).join(' · ')}</small>` : '';
      return `<tr${cls ? ` class="${cls}"` : ''} data-backend-row="${esc(search)}">
        <td class="c-rank${rank && rank <= 3 ? ' is-top' : ''}">${rank ? pad(rank) : '—'}</td>
        ${modelCell(row, m, key, `${papers}${notes.length ? `<small class="board-remark">${noteHtml(notes)}</small>` : ''}`)}
        <td class="c-score"><span class="backend-score-values"><b>${formatScore(score)}</b>${pct == null || !ranked ? '' : `<small>${formatScore(pct)} / 100</small>`}</span>${ranked ? scoreBar(score, max) : ''}</td>
        ${tier ? `<td class="c-brs">${formatBrs(row)}</td>` : tiers.map((item) => `<td class="c-part">${formatScore(tierScore(row, item.tier))}</td>`).join('')}
        <td class="c-tokens">${formatTokenValue(row, Boolean(tier))}</td>
        <td class="c-note">${notes.length ? noteHtml(notes) : '—'}</td>
      </tr>`;
    };
    const places = new Map(rows.map((row, index) => [row, index + 1]));
    const table = rows.length || partial.length
      ? `<div class="board-wrap is-fit"><table class="board backend-table">
          <thead><tr><th class="c-rank" scope="col">名次</th><th class="c-model" scope="col">模型 · 档位 · Harness</th>
            ${sortHead('c-score', 'score', tier ? '得分 / 100' : '合成总分 / 600', sort)}
            ${tier ? sortHead('c-brs', 'brs', 'BRS 健康度', sort) : tiers.map((item) => sortHead('c-part', item.tier, `${item.tier} ×${item.weight}`, sort)).join('')}
            ${sortHead('c-tokens', 'tokens', tier ? 'Token' : '总 Token', sort)}<th class="c-note" scope="col">备注</th></tr></thead>
          <tbody>${ordered(rows, sort, values).map(rowHtml(true)).join('')}</tbody>
          ${partial.length ? `<tbody class="board-group is-open" data-backend-partial>
            <tr class="board-group-head"><th colspan="${columns}" scope="rowgroup"><p><b>未完赛参考（缺卷）</b><span class="board-group-count">${partial.length}</span><span class="board-group-note">缺卷或仅测单卷的模型不计入 4 卷合成总榜名次，仅作横向参考。</span></p></th></tr>
            ${ordered(partial, sort, values).map(rowHtml(false)).join('')}</tbody>` : ''}
        </table></div>`
      : '<div class="board-empty"><p class="board-empty-title">暂无可显示的模型条目</p><p>勾选「显示不可靠参考项（灰测 / V3转算）」或等待新数据发布。</p></div>';
    return `<div class="backend-board">${tier ? tierLead(data) : compositeLead(tiers)}
      <div class="collection-toolbar board-toolbar"><label class="collection-search">${icon('search')}<input type="search" data-backend-search aria-label="搜索模型、档位、Harness 或备注" placeholder="搜索模型、档位、Harness 或备注" value="${esc(text)}"></label></div>
      <div class="board-status">${data?.updatedAt ? `<p class="board-meta"><span>数据日期</span> <time data-i18n-date="${esc(data.updatedAt)}">${esc(formatDate(data.updatedAt))}</time></p>` : ''}
        <label class="board-sample-toggle"><input type="checkbox" data-backend-unreliable${showUnreliable ? ' checked' : ''}><span>显示不可靠参考项（灰测 / V3转算）</span></label>
        ${ctx.onState ? `<button class="text-action" type="button" data-board-copy>${icon('link')}<span>复制链接</span></button>` : ''}</div>
      ${table}
      <p class="muted filter-empty" data-backend-none hidden>没有匹配的模型，请换个关键词。</p>
      ${backendNotes(Boolean(tier))}</div>`;
  }

  // The page heading names the board, so the lines above the table hold only what it adds.
  const compositeLead = (tiers) => `<p class="backend-formula"><code data-i18n-ignore>Total = ${tiers.map((item) => `${item.tier}×${item.weight}`).join(' + ')}</code><span>满分 600 / 百分制 100.00</span></p>
    <nav class="backend-tiers" aria-label="后端分卷入口">${tiers.map((item) => `<a class="backend-tier-pill" href="#/leaderboard/backend/${esc(item.slug)}">
      <span class="backend-tier-top"><span class="backend-tier-code" data-i18n-ignore>${esc(item.tier)}</span><span class="backend-tier-weight">×${item.weight}</span></span>
      <strong class="backend-tier-name">${esc(item.name)}</strong>
      <span class="backend-tier-langs">${languagePills(item.languages)}<span class="backend-tier-status">${esc(item.status)}</span></span>
    </a>`).join('')}</nav>`;
  function tierLead(data) {
    const base = backendTierMeta(data?.tier ?? tier);
    const info = Array.isArray(data?.tiers) ? data.tiers.find((item) => String(item?.code ?? item?.tier ?? '').toUpperCase() === base?.tier) : null;
    const languages = Array.isArray(data?.languages) && data.languages.length ? data.languages : info?.languages ?? base?.languages;
    const status = data?.statusLabel ?? info?.statusLabel ?? data?.status ?? base?.status;
    return `<div class="backend-formula"><span class="backend-tier-langs">${languagePills(languages)}</span><span>总榜权重 ×${num(data?.weight) ?? base?.weight ?? 1}</span>${status ? `<span>${esc(status)}</span>` : ''}
      <a class="text-link" href="#/leaderboard/backend">查看合成总榜${icon('right')}</a></div>`;
  }

  function applyQuery() {
    const rows = [...container.querySelectorAll('[data-backend-row]')];
    let shown = 0;
    for (const row of rows) {
      const visible = textMatches(query, row.dataset.backendRow ?? '');
      row.hidden = !visible;
      if (visible) shown++;
    }
    const partial = $('[data-backend-partial]', container);
    if (partial) {
      const hasPartial = [...partial.querySelectorAll('[data-backend-row]')].some((row) => !row.hidden);
      partial.hidden = !hasPartial;
    }
    const none = $('[data-backend-none]', container);
    if (none) none.hidden = shown > 0 || !rows.length;
  }

  function draw(data) {
    if (destroyed) return;
    currentData = data;
    redraw(container, render(data));
    applyQuery();
    ctx.onLoad?.(data);
  }

  function load() {
    if (destroyed) return Promise.resolve();
    const path = backendPath(tier);
    if (request?.path === path) return request.promise;
    request?.controller.abort();
    const controller = new AbortController();
    const reading = { path, controller, promise: null };
    request = reading;
    container.setAttribute('aria-busy', 'true');
    // A board read before draws at once; the fresh answer replaces it only when it differs.
    const known = recall(path);
    if (known && known !== currentData) draw(known);
    // As in leaderboard.js: the deadline also covers reading the body, and a timeout shows its own message.
    let reject;
    const cancelled = new Promise((_, fail) => { reject = fail; });
    controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true });
    const timer = setTimeout(() => controller.abort(new DOMException('连接超时，请重试。', 'TimeoutError')), 15000);
    reading.promise = (async () => {
      try {
        const data = await Promise.race([apiRemembered(path, { signal: controller.signal }), cancelled]);
        if (destroyed || request !== reading || controller.signal.aborted) return;
        if (!data || !Array.isArray(data.rows)) throw new Error('服务暂时不可用，请稍后重试。');
        if (JSON.stringify(data) !== JSON.stringify(currentData)) draw(data);
        return data;
      } catch (error) {
        if (error?.name === 'AbortError' || destroyed || request !== reading || currentData) return;
        if (tier && fallback && Array.isArray(fallback.rows)) {
          const data = { ...fallback, tier };
          draw(data);
          return data;
        }
        container.innerHTML = `<div class="board-empty" data-board-error role="status"><p class="board-empty-title">后端榜单暂时无法载入</p><p>${esc(error.message)}</p><div class="board-empty-actions"><button class="btn sm" type="button" data-backend-retry>重试加载</button></div></div>`;
      } finally {
        clearTimeout(timer);
        if (request === reading) {
          request = null;
          container.removeAttribute('aria-busy');
        }
      }
    })();
    return reading.promise;
  }

  const onInput = (event) => {
    if (!event.target.matches('[data-backend-search]')) return;
    text = event.target.value;
    query = text.trim().toLowerCase();
    applyQuery();
    saveState();
  };

  const onChange = (event) => {
    if (!event.target.matches('[data-backend-unreliable]')) return;
    showUnreliable = event.target.checked;
    store.set(UNRELIABLE_STORE_KEY, String(showUnreliable));
    if (currentData) draw(currentData);
  };

  const onClick = (event) => {
    if (event.target.closest('[data-backend-retry]')) return void load();
    if (event.target.closest('[data-board-copy]')) {
      ctx.flushState?.();
      return void navigator.clipboard?.writeText(location.href).then(() => toast('已复制链接'), () => {});
    }
    const column = event.target.closest('[data-board-sort]');
    if (!column) return;
    sort = nextSort(sort, column.dataset.boardSort, column.dataset.boardSort === 'tokens');
    saveState();
    if (currentData) draw(currentData);
  };

  container.addEventListener('input', onInput);
  container.addEventListener('change', onChange);
  container.addEventListener('click', onClick);
  const ready = load();

  return {
    ready,
    reload: load,
    destroy() {
      destroyed = true;
      request?.controller.abort();
      container.removeEventListener('input', onInput);
      container.removeEventListener('change', onChange);
      container.removeEventListener('click', onClick);
    },
  };
}
