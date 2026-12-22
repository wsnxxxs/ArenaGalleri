import { translateText } from './i18n.js';
// Questions sit on two axes. The category is the kind of work asked for (writing, reasoning, design, 3D, games):
// it groups the library and the leaderboard, decides which submission formats a question accepts and
// how its works are judged. Stored names stay as they are, so links and votes keep working; `label` is
// what readers see. `judging: 'ai'` keeps a category out of blind comparison and the leaderboard; its
// works will carry an AI grade (see aiScoreOf) once grading opens.
// Domains say what a question is about (数学, 化学, 建筑…): one or two per question, for browsing only.
export const CATEGORIES = [
  {
    name: '文学', label: '语言', note: '模仿写作、网文、碎片文段与主题小说', slug: 'text', glyph: 'text', templates: ['text'], judging: 'vote',
    subcategories: [
      { name: '模仿写作', label: '模仿写作' },
      { name: '网文', label: '网文' },
      { name: '碎片文段', label: '碎片文段' },
      { name: '主题小说', label: '主题小说' },
    ],
  },
  {
    name: '推理', label: '推理', note: '数学、物理、电路与逻辑 · AI 评分', slug: 'reasoning', glyph: 'reason', templates: ['text'], judging: 'ai',
    subcategories: [
      { name: '数学', label: '数学' },
      { name: '物理', label: '物理' },
      { name: '电路', label: '电路' },
      { name: '逻辑', label: '逻辑' },
    ],
  },
  {
    name: '静态网页', label: '设计', note: '网页、像素画与 PDF 文档排版', slug: 'page', glyph: 'desktop', templates: ['static'], judging: 'vote',
    subcategories: [
      { name: '网页', label: '网页' },
      { name: '像素画', label: '像素画' },
      // Word, PPT and Excel were merged into PDF; questions still stored with them read as PDF.
      { name: 'PDF', label: 'PDF', templates: ['pdf'], aliases: ['Word', 'PPT', 'Excel'] },
    ],
  },
  {
    name: '建模', label: '三维', note: '三维场景、模型与模拟', slug: 'model', glyph: 'cube', templates: ['static'], judging: 'vote',
    subcategories: [
      { name: 'Three.js', label: 'Three.js' },
      { name: 'Blender', label: 'Blender（暂无）', disabled: true },
    ],
  },
  {
    name: '游戏', label: '游戏', note: '打开即玩的网页游戏：玩法、操作与关卡', slug: 'game', glyph: 'game', templates: ['static'], judging: 'vote',
    subcategories: [],
  },
  {
    name: '音乐', label: '音乐', note: '旋律、编曲与音频合成', slug: 'music', glyph: 'music', templates: ['audio'], judging: 'vote',
    subcategories: [
      { name: '氛围音乐', label: '氛围音乐' },
      { name: '电音', label: '电音' },
      { name: '词曲', label: '词曲' },
    ],
  },
  {
    name: '后端', label: '后端', note: '离线闭卷后端工程基准 · 仅展示排名数据', slug: 'backend', glyph: 'terminal', templates: [], judging: 'benchmark', publish: false,
    subcategories: [],
  },
];
export const TEMPLATE_LABELS = { text: '纯文本 / Markdown', static: '单个 HTML 文件', audio: '单个 MP3 音频', pdf: '单个 PDF 文件' };
// The backend may send its own list in bootstrap (`domains`); this one stands in without it.
export const DOMAIN_GROUPS = [
  { title: '理工与健康', domains: ['数学', '物理', '化学', '生物', '天文', '计算机技术', '工程技术', '医学健康', '地理环境'] },
  { title: '人文与社会', domains: ['文学艺术', '哲学', '历史文化', '教育学习', '经济金融', '商业管理', '法律政务', '社会生活'] },
  { title: '空间与产品', domains: ['建筑', '自然景观', '交通与机械', '产品与品牌'] },
  { title: '生活与娱乐', domains: ['游戏娱乐', '生活服务', '餐饮美食', '旅游出行', '运动体育'] },
  { title: '其他', domains: ['其他'] },
];
export const DOMAINS = DOMAIN_GROUPS.flatMap((group) => group.domains);
export const MAX_DOMAINS = 2;

export const categoryOf = (name) => CATEGORIES.find((c) => c.name === name) ?? null;
export const categoryLabel = (name) => categoryOf(name)?.label ?? name ?? '';
export const subcategoriesOf = (name) => categoryOf(name)?.subcategories ?? [];
export const subcategoryOf = (task) => {
  const sub = typeof task?.subcategory === 'string' ? task.subcategory.trim() : '';
  // Some design questions recorded their PDF format before they had a subcategory.
  if (!sub && task?.category === '静态网页' && task.templates?.includes('pdf')) return 'PDF';
  return (sub && subcategoriesOf(task?.category).find((s) => !s.disabled && (s.name === sub || s.aliases?.includes(sub))))?.name ?? '';
};
// Unknown categories are judged by vote, as every category was before AI grading.
export const aiJudged = (task) => categoryOf(task?.category)?.judging === 'ai';
export const benchmarkTask = (task) => Boolean(task?.benchmarkOnly || categoryOf(task?.category)?.judging === 'benchmark');
// Music is compared in guided matches only; the ordinary blind pool does not take it yet.
export const votedTask = (task) => !aiJudged(task) && !benchmarkTask(task)
  && (task?.category !== '音乐' || globalThis.SAME_PROMPT_CONFIG?.guidedVoting === true);
export const catalogQuestionsForBuild = (tasks, guided) => guided ? tasks : tasks.filter((task) => !benchmarkTask(task));
export const publishableCategories = () => CATEGORIES.filter((c) => c.publish !== false);
// Only design questions take PDF; a question moved to another category keeps no PDF format.
export const pdfTask = (task) => task?.category === '静态网页' && (subcategoryOf(task) === 'PDF' || Boolean(task.templates?.includes('pdf')));
// Reserved for AI grading: { score, max, judge, rationale } on a work, null until a grade arrives.
export function aiScoreOf(work) {
  const grade = work?.aiScore;
  if (!grade || !Number.isFinite(grade.score) || !(grade.max > 0)) return null;
  return { score: grade.score, max: grade.max, judge: grade.judge ?? '', rationale: grade.rationale ?? '' };
}
// Questions that predate formats take their category's; the category itself is never a tag.
// Pages arrive as one HTML file only: questions stored with the retired ZIP format `vite` take `static`.
export function templatesOf(task) {
  if (benchmarkTask(task)) return [];
  if (pdfTask(task)) return ['pdf'];
  const own = (task?.templates ?? []).filter((type) => type !== 'pdf');
  return [...new Set((own.length ? own : categoryOf(task?.category)?.templates ?? ['static'])
    .map((type) => (type === 'vite' ? 'static' : type)))];
}
export const domainsOf = (task) => task.domains ?? [];
export const domainList = (platform) => (platform?.domains?.length ? platform.domains : DOMAINS);
// Groups organize the picker only; the API's list remains authoritative for allowed values.
export function domainGroups(platform) {
  const list = domainList(platform);
  const groups = (platform?.domainGroups ?? DOMAIN_GROUPS)
    .map((group) => ({ ...group, domains: group.domains.filter((name) => list.includes(name)) }))
    .filter((group) => group.domains.length);
  const listed = groups.flatMap((group) => group.domains);
  const other = list.filter((name) => !listed.includes(name));
  return other.length ? [...groups, { title: '其他领域', domains: other }] : groups;
}
// Questions carry no tags of their own: a search looks through their words and every version of
// the prompt, where a stack such as Three.js is already named. Each space-separated word must appear.
// Letters fold to lower case and spaces, dots, hyphens and underscores drop out, so threejs finds
// Three.js; `at` maps each folded character back to the original for the snippet.
function fold(text, withOffsets = false) {
  let folded = '';
  const at = withOffsets ? [] : null;
  for (let i = 0; i < text.length; i++) {
    const char = text[i].toLowerCase();
    if (/[\s.\-_]/.test(char)) continue;
    folded += char;
    if (at) for (let n = 0; n < char.length; n++) at.push(i);
  }
  return { folded, at };
}
const SNIPPET = { before: 18, after: 36 };

const searchWords = (query) => query.split(/\s+/).map((word) => fold(word).folded).filter(Boolean);
// The separator survives folding, so a word cannot run from the title into the summary.
const questionText = (task) => fold([
  task.title,
  task.summary,
  categoryLabel(task.category),
  translateText(categoryLabel(task.category)),
  subcategoryOf(task),
  translateText(subcategoryOf(task)),
  ...(Array.isArray(task.languages) ? task.languages : []),
  task.languageLabel,
  task.benchmark?.tier,
  ...domainsOf(task),
  ...domainsOf(task).map(translateText),
].join('|')).folded;
const promptTexts = (task) => [task.prompt ?? '', ...(task.promptVariants ?? []).map((variant) => variant.prompt ?? '')]
  .filter(Boolean).map((text) => ({ text, ...fold(text, true) }));

// Null when a word is missing. Prompt text is indexed only if the other fields did not match.
function matchQuestion(task, words, fields, promptsOf) {
  if (!words.length) return { inPrompt: false };
  const own = fields(task);
  const promptOnly = words.filter((word) => !own.includes(word));
  if (!promptOnly.length) return { inPrompt: false };
  const prompts = promptsOf(task);
  if (promptOnly.some((word) => !prompts.some(({ folded }) => folded.includes(word)))) return null;
  const word = promptOnly[0];
  const { text, folded, at } = prompts.find((prompt) => prompt.folded.includes(word));
  const index = folded.indexOf(word);
  const start = at[index], end = at[index + word.length - 1] + 1;
  const from = Math.max(0, start - SNIPPET.before), to = Math.min(text.length, end + SNIPPET.after);
  const flat = (part) => part.replace(/\s+/g, ' ');
  return { inPrompt: true, snippet: { before: `${from > 0 ? '…' : ''}${flat(text.slice(from, start))}`, hit: flat(text.slice(start, end)), after: `${flat(text.slice(end, to))}${to < text.length ? '…' : ''}` } };
}
export const searchMatch = (task, query) => matchQuestion(task, searchWords(query), questionText, promptTexts);

// A library mount keeps the index across keystrokes and discards it when its catalog or locale changes.
export function createQuestionSearch() {
  const memoize = (read) => {
    const cache = new WeakMap();
    return (task) => {
      if (!cache.has(task)) cache.set(task, read(task));
      return cache.get(task);
    };
  };
  const fields = memoize(questionText), prompts = memoize(promptTexts);
  return (query) => {
    const words = searchWords(query);
    return (task) => matchQuestion(task, words, fields, prompts);
  };
}

export const matchesQuery = (task, query) => searchMatch(task, query) !== null;

// Categories present in the data, known ones first; an unknown category still gets a view.
export function tracksOf(tasks, { alwaysInclude = [] } = {}) {
  const present = [...new Set([...tasks.map((t) => t.category).filter(Boolean), ...alwaysInclude])];
  const known = CATEGORIES.filter(({ name }) => present.includes(name)).map(({ name, label, slug, glyph }) => ({ name, label, slug, glyph }));
  const other = present.filter((name) => !categoryOf(name)).map((name) => ({ name, label: name, slug: name, glyph: 'grid' }));
  return [...known, ...other].map((track) => {
    const groupTasks = tasks.filter((t) => t.category === track.name);
    const subcategories = subcategoriesOf(track.name).map((sub) => ({
      ...sub,
      count: sub.disabled ? 0 : groupTasks.filter((t) => subcategoryOf(t) === sub.name).length,
    }));
    return { ...track, tasks: groupTasks, subcategories };
  });
}

// Domains present in the data, in the list's order; ones off the list follow.
export function domainsIn(tasks, list = DOMAINS) {
  const present = new Set(tasks.flatMap(domainsOf));
  return [...list.filter((d) => present.has(d)), ...[...present].filter((d) => !list.includes(d))]
    .map((name) => ({ name, tasks: tasks.filter((t) => domainsOf(t).includes(name)) }));
}
