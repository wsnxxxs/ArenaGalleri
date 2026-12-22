// Reads a pasted usage record into the raw numbers an administrator saves (token-cost design §5.6).
// Pure functions: no DOM, no network. The pasted text itself is never kept.
//
// Recognised: Claude Code's /cost summary, Codex's closing "Token usage" line and its session log
// (token_count events), and the usage objects of the Anthropic, OpenAI (Responses and Chat
// Completions) and Gemini APIs, alone, in an array, in JSON Lines, inside a larger response or copied
// with text around them, and plain words with their numbers ("input 31k, output 6.1k"). The site's own
// shape ({ input, cacheRead, … }, as the backfill scripts print it) is read as is.
//
// Every result uses the site's fields: input is input that missed the cache. OpenAI and Gemini count
// cached input inside their input totals, so the cached part is taken out; reasoning is part of
// output. Formats are checked against today's tool output and may drift; unknown text gives null.

import { SOURCES } from './usage.js';

const FIELDS = ['input', 'cacheRead', 'cacheWrite', 'output', 'reasoning', 'requests', 'durationSec'];
const SUFFIX = { k: 1e3, m: 1e6, b: 1e9, 万: 1e4, 亿: 1e8 };

// "31k", "1.6M", "1,600,000", "3.1万" → a non-negative number; "" → undefined; anything else → null.
export function parseAmount(text) {
  const raw = String(text ?? '').trim().replace(/[\s_]/g, '');
  if (!raw) return undefined;
  const match = raw.replace(/,(?=\d{3}(\D|$))/g, '').match(/^(\d+(?:\.\d+)?|\.\d+)([kKmMbB万亿])?$/);
  if (!match) return null;
  const amount = Number(match[1]) * (match[2] ? SUFFIX[match[2].toLowerCase()] : 1);
  return Number.isFinite(amount) ? amount : null;
}
const count = (value) => { const n = parseAmount(value); return n == null ? null : Math.round(n); };
const tokens = (n) => (Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined);
const tidy = (usage) => Object.fromEntries(FIELDS.filter((key) => Number.isFinite(usage[key])).map((key) => [key, key === 'durationSec' ? usage[key] : Math.round(usage[key])]));
const add = (sum, part) => { for (const key of FIELDS) if (Number.isFinite(part[key])) sum[key] = (sum[key] ?? 0) + part[key]; return sum; };

// "35m 7.9s", "1h 2m 3s", "500ms", "16:20" → seconds.
export function parseDuration(text) {
  const raw = String(text ?? '').trim();
  const clock = raw.match(/^(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/);
  if (clock) {
    if (+clock[3] >= 60 || (clock[1] != null && +clock[2] >= 60)) return null;
    const seconds = Number(clock[1] ?? 0) * 3600 + Number(clock[2]) * 60 + Number(clock[3]);
    return Number.isFinite(seconds) ? seconds : null;
  }
  const piece = /(\d+(?:\.\d+)?)\s*(milliseconds?|ms|毫秒|hours?|hrs?|h|小时|minutes?|mins?|m|分钟|分|seconds?|secs?|s|秒)\s*/giy;
  let seconds = 0;
  while (piece.lastIndex < raw.length) {
    const match = piece.exec(raw);
    if (!match) return null;
    const unit = match[2].toLowerCase();
    const factor = /^(ms|milli|毫秒)/.test(unit) ? 0.001 : /^(h|小时)/.test(unit) ? 3600 : /^(m|分)/.test(unit) ? 60 : 1;
    seconds += Number(match[1]) * factor;
  }
  return raw && Number.isFinite(seconds) ? seconds : null;
}

// ---- tool summaries (plain text) ----------------------------------------------------------

// Claude Code /cost: a line per model with input, output, cache read and cache write, plus the totals.
function claudeCode(text) {
  if (!/Usage by model|Total duration \(wall\)|Total cost:/i.test(text)) return null;
  const usage = {};
  let lines = 0;
  for (const line of text.split(/\r?\n/)) {
    const found = [...line.matchAll(/([\d.,]+\s*[kmb]?)\s+(input|output|cache read|cache write)\b/gi)];
    if (!found.length) continue;
    lines++;
    const part = {};
    for (const [, n, kind] of found) part[{ input: 'input', output: 'output', 'cache read': 'cacheRead', 'cache write': 'cacheWrite' }[kind.toLowerCase()]] = count(n);
    add(usage, part);
  }
  const wall = text.match(/Total duration \(wall\):\s*([^\n]+)/i);
  if (wall) usage.durationSec = parseDuration(wall[1]) ?? undefined;
  const cost = text.match(/Total cost:\s*\$\s*([\d.,]+)/i);
  if (!lines && !wall) return null;
  return { kind: 'claude-code', usage: tidy(usage), parts: lines, ...(cost ? { shown: { amount: Number(cost[1].replace(/,/g, '')), currency: 'USD' } } : {}) };
}

// Codex's closing line: "Token usage: total=… input=… (+ … cached) output=… (reasoning …)". The input
// it prints already leaves out the cached part, which follows in brackets.
function codexLine(text) {
  const line = text.match(/Token usage:\s*total=([\d,.]+[kmb]?)\s+input=([\d,.]+[kmb]?)(?:\s*\(\+\s*([\d,.]+[kmb]?)\s*cached\))?\s+output=([\d,.]+[kmb]?)(?:\s*\(reasoning\s+([\d,.]+[kmb]?)\))?/i);
  if (!line) return null;
  const usage = { input: count(line[2]), cacheRead: line[3] ? count(line[3]) : undefined, output: count(line[4]), reasoning: line[5] ? count(line[5]) : undefined };
  return { kind: 'codex', usage: tidy(usage), parts: 1 };
}

// Words with a number beside each: "Input tokens: 31,000", "31k input + 6.1k output", "输入 3.1万，输出 6100".
// The label that comes first in a segment names it ("cached input" is a cache read). A field named twice
// cannot be told apart from a total, so then nothing is read.
const LABELS = [
  ['cacheWrite', /cache[\s_-]*(?:write|creation)|缓存(?:写入|创建)/i],
  ['cacheRead', /(?:prompt[\s_-]*)?cache[\s_-]*(?:read|hit)|cached|缓存/i],
  ['reasoning', /reasoning|thinking|thoughts|推理|思考/i],
  ['input', /(?:prompt[\s_-]*)?cache[\s_-]*miss|input|prompt|输入/i],
  ['output', /output|completion|输出/i],
  ['requests', /requests?\b|api calls|请求(?:次数|数)?/i],
  ['durationSec', /duration|elapsed|耗时|用时|时长/i],
];
const NUMBER = /(?:\d[\d,]*(?:\.\d+)?|\.\d+)\s*(?:[kmb](?![a-z])|[万亿])?/gi;
function labelled(text) {
  const usage = {};
  for (const segment of text.replace(/[(（][^()（）\d]*[)）]/g, '').split(/[\n;；，、|·+()（）]|,(?!\d)/)) {
    const [first] = LABELS.map(([key, pattern]) => ({ key, match: segment.match(pattern) })).filter((l) => l.match)
      .sort((a, b) => a.match.index - b.match.index || b.match[0].length - a.match[0].length);
    if (!first) continue;
    const end = first.match.index + first.match[0].length;
    const after = segment.slice(end).replace(/^[^\d.]*/, '');
    const value = first.key === 'durationSec' ? parseDuration(after)
      : count(after.match(NUMBER)?.[0] ?? segment.slice(0, first.match.index).match(NUMBER)?.at(-1) ?? 'none');
    if (value === null) continue;
    if (first.key in usage) return null;
    usage[first.key] = value;
  }
  return ['input', 'cacheRead', 'cacheWrite', 'output'].filter((key) => key in usage).length > 1 ? { kind: 'text', usage: tidy(usage), parts: 1 } : null;
}

// ---- API usage objects (JSON) -------------------------------------------------------------

const has = (o, ...keys) => o && typeof o === 'object' && keys.every((key) => Number.isFinite(o[key]));
const RECOGNISERS = [
  // The site's own record, as the backfill scripts print it.
  ['site', (o) => (has(o, 'output') && ('input' in o || 'cacheRead' in o) && !('output_tokens' in o))
    || (Object.hasOwn(SOURCES, o.source) && FIELDS.some((key) => has(o, key))),
    (o) => Object.fromEntries(FIELDS.map((key) => [key, Number.isFinite(o[key]) ? o[key] : undefined]))],
  // Codex session totals; input_tokens counts cached input too.
  ['codex', (o) => has(o, 'input_tokens', 'output_tokens') && 'cached_input_tokens' in o,
    (o) => ({ input: tokens(o.input_tokens - (o.cached_input_tokens ?? 0)), cacheRead: tokens(o.cached_input_tokens), output: tokens(o.output_tokens), reasoning: tokens(o.reasoning_output_tokens) })],
  // Anthropic Messages: input_tokens leaves out both cache reads and cache writes.
  ['anthropic', (o) => has(o, 'input_tokens', 'output_tokens') && ('cache_read_input_tokens' in o || 'cache_creation_input_tokens' in o || !('input_tokens_details' in o || 'total_tokens' in o)),
    (o) => ({ input: tokens(o.input_tokens), cacheRead: tokens(o.cache_read_input_tokens), cacheWrite: tokens(o.cache_creation_input_tokens), output: tokens(o.output_tokens) })],
  // OpenAI Responses: input_tokens includes input_tokens_details.cached_tokens.
  ['openai', (o) => has(o, 'input_tokens', 'output_tokens'),
    (o) => { const cached = o.input_tokens_details?.cached_tokens ?? 0; return { input: tokens(o.input_tokens - cached), cacheRead: tokens(o.input_tokens_details?.cached_tokens), output: tokens(o.output_tokens), reasoning: tokens(o.output_tokens_details?.reasoning_tokens) }; }],
  // OpenAI Chat Completions: prompt_tokens includes prompt_tokens_details.cached_tokens.
  ['openai', (o) => has(o, 'prompt_tokens', 'completion_tokens'),
    (o) => { const cached = o.prompt_tokens_details?.cached_tokens ?? o.prompt_cache_hit_tokens ?? 0; return { input: tokens(o.prompt_tokens - cached), cacheRead: tokens(o.prompt_tokens_details?.cached_tokens ?? o.prompt_cache_hit_tokens), output: tokens(o.completion_tokens), reasoning: tokens(o.completion_tokens_details?.reasoning_tokens) }; }],
  // Gemini usageMetadata: promptTokenCount includes cached content; thoughts are billed as output.
  ['gemini', (o) => has(o, 'promptTokenCount') && ('candidatesTokenCount' in o || 'thoughtsTokenCount' in o),
    (o) => { const cached = o.cachedContentTokenCount ?? 0, thoughts = o.thoughtsTokenCount ?? 0;
      return { input: tokens(o.promptTokenCount - cached), cacheRead: tokens(o.cachedContentTokenCount), output: tokens((o.candidatesTokenCount ?? 0) + thoughts), reasoning: tokens(o.thoughtsTokenCount) }; }],
];

// Every usage object in a parsed value, outermost first; a matched object is not searched further. id is
// the response it belongs to: session logs and streams repeat one, with the last count being the whole.
function collect(value, found = [], depth = 0, response = null) {
  if (depth > 8 || !value || typeof value !== 'object') return found;
  if (Array.isArray(value)) { for (const item of value) collect(item, found, depth + 1, response); return found; }
  const id = value.usage || value.usageMetadata ? value.id ?? value.responseId ?? response : response;
  // A Codex token_count event carries the running total and the last turn; keep only the total.
  if (value.total_token_usage && typeof value.total_token_usage === 'object') {
    found.push({ codexTotal: value.total_token_usage });
    return found;
  }
  for (const [kind, test, read] of RECOGNISERS) if (test(value)) { found.push({ kind, usage: read(value), source: value.source, id }); return found; }
  for (const child of Object.values(value)) collect(child, found, depth + 1, id);
  return found;
}

// Three ways to find JSON in what was pasted: all of it, one value a line, or objects with text around them.
// Each gives { values, skipped }: skipped counts lines that look like JSON but cannot be read.
const parsed = (text) => { try { return JSON.parse(text); } catch { return undefined; } };
const whole = (text) => ({ values: [parsed(text)].filter((value) => value !== undefined), skipped: 0 });
function byLine(text) {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter((line) => /^[[{]/.test(line));
  const values = lines.map(parsed).filter((value) => value !== undefined);
  return { values, skipped: lines.length - values.length };
}
function embedded(text) {
  const values = [];
  let open = 0; // unclosed braces: each costs a scan to the end, so a truncated file gives up early
  for (let i = text.indexOf('{'); i >= 0 && open < 50; i = text.indexOf('{', i + 1)) {
    let depth = 0, quoted = false, j = i;
    for (; j < text.length; j++) {
      const char = text[j];
      if (quoted) { if (char === '\\') j++; else if (char === '"') quoted = false; }
      else if (char === '"') quoted = true;
      else if (char === '{') depth++;
      else if (char === '}' && --depth === 0) break;
    }
    if (depth) { open++; continue; }
    const value = parsed(text.slice(i, j + 1).replace(/,(\s*[}\]])/g, '$1'));
    if (value !== undefined) { values.push(value); i = j; }
  }
  return { values, skipped: 0 };
}
// The events of a streamed answer: only their last part holds the full count, so they are not added up.
const streamed = (text) => /^\s*data:|"type"\s*:\s*"message_(?:start|delta)"/m.test(text);

function fromJson(values) {
  const all = values.flatMap((value) => collect(value));
  const found = all.filter((item, i) => !item.id || !all.slice(i + 1).some((later) => later.id === item.id));
  if (!found.length) return null;
  // A Codex log repeats a running total: the last one is the session. A request is a step up in
  // total_tokens, as scripts/codex-log-usage.mjs counts it. A counter that goes down was reset, and its
  // segments cannot be added up safely here: nothing is filled, and the backfill script is suggested.
  const totals = found.filter((item) => item.codexTotal).map((item) => item.codexTotal);
  if (totals.length) {
    const COUNTERS = ['input_tokens', 'cached_input_tokens', 'output_tokens', 'reasoning_output_tokens', 'total_tokens'];
    let requests = 0;
    for (let i = 0; i < totals.length; i++) {
      const before = totals[i - 1] ?? {};
      if (COUNTERS.some((key) => Number.isFinite(before[key]) && Number.isFinite(totals[i][key]) && totals[i][key] < before[key])) return { kind: 'codex', usage: {}, parts: totals.length, reset: true };
      if (Number.isFinite(totals[i].total_tokens) && totals[i].total_tokens > (before.total_tokens ?? 0)) requests++;
    }
    const read = RECOGNISERS.find(([kind]) => kind === 'codex')[2];
    const usage = tidy({ ...read({ cached_input_tokens: 0, ...totals.at(-1) }) });
    if (totals.every((total) => Number.isFinite(total.total_tokens))) usage.requests = requests;
    return { kind: 'codex', usage, parts: totals.length };
  }
  const kinds = new Set(found.map((item) => item.kind));
  const usage = tidy(found.reduce((sum, item) => add(sum, item.usage), {}));
  if (kinds.size === 1 && kinds.has('site') && Object.hasOwn(SOURCES, found[0].source) && found.every((item) => item.source === found[0].source)) usage.source = found[0].source;
  // Several API responses are several requests; a single site record keeps its own count.
  if (!kinds.has('site') && found.length > 1) usage.requests = found.length;
  if (!kinds.has('site') && found.length === 1) usage.requests = 1;
  return { kind: kinds.size === 1 ? [...kinds][0] : 'mixed', usage, parts: found.length };
}

export const KINDS = { 'claude-code': 'Claude Code 会话统计', codex: 'Codex 会话统计', anthropic: 'Anthropic usage', openai: 'OpenAI usage', gemini: 'Gemini usageMetadata', site: '用量记录', mixed: '多段 usage', text: '带标签的数字' };

// The text of a copied code block, without its fence.
const unfenced = (text) => text.trim().replace(/^```\w*\n([\s\S]*?)\n?```$/, '$1').trim();

// The numbers in a pasted record: { kind, usage, parts, skipped?, shown?, reset? } or null when nothing is
// recognised. parts counts the model lines or responses that were added together; skipped, the lines that
// could not be read; shown is a tool's own total cost; reset marks a Codex log whose counters went down,
// which gives no numbers.
export function recognize(text) {
  const raw = unfenced(String(text ?? ''));
  if (!raw || streamed(raw)) return null;
  const useful = (result) => (result && (result.reset || Object.keys(result.usage).length) ? result : null);
  for (const read of raw.includes('{') ? [whole, byLine, embedded] : []) {
    const { values, skipped } = read(raw);
    const result = useful(fromJson(values));
    if (result) return skipped ? { ...result, skipped } : result;
  }
  return useful(codexLine(raw) ?? claudeCode(raw) ?? (raw.includes('{') ? null : labelled(raw)));
}

// Why nothing was recognised, said beside the pasted text.
export function problemOf(text) {
  const raw = unfenced(String(text ?? ''));
  if (streamed(raw)) return '这是流式响应的逐条记录，请只粘贴最后完整的 usage 部分';
  if (raw.includes('{')) {
    return [whole, byLine, embedded].some((read) => read(raw).values.length) ? 'JSON 里没有找到 usage 数据' : '这段 JSON 不完整，请从第一个 { 复制到最后一个 }';
  }
  if (/[$¥]\s*\d/.test(raw)) return '只找到了金额，没有找到 token 数';
  return '没有识别出用量，可以直接在下面填写';
}

// Numbers that look mistyped. Shown in red beside the field; saving is never blocked by them.
export function warnings(usage) {
  const out = [];
  const n = (key) => (Number.isFinite(usage?.[key]) ? usage[key] : null);
  const total = ['input', 'cacheRead', 'cacheWrite', 'output'].reduce((sum, key) => sum + (n(key) ?? 0), 0);
  if (n('reasoning') !== null && n('output') !== null && n('reasoning') > n('output')) out.push({ field: 'reasoning', text: '其中推理不能大于输出' });
  for (const key of ['input', 'output']) {
    if (n(key) !== null && n(key) > 0 && n(key) < 100 && total - n(key) > 10_000) out.push({ field: key, text: '数字很小，是不是漏写了 k？' });
  }
  if (total > 2e9) out.push({ field: 'cacheRead', text: '合计超过 20 亿 token，检查单位' });
  if (n('requests') !== null && n('requests') > 10_000) out.push({ field: 'requests', text: '请求次数异常多，检查单位' });
  if (n('durationSec') !== null && n('durationSec') > 48 * 3600) out.push({ field: 'durationSec', text: '生成耗时超过 48 小时，这里填的是分钟' });
  return out;
}
