// The list of keyboard shortcuts, opened with ? or from the viewer's guide.
import { openDialog } from './platform.js';

const search = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl+K';
// Blind review has four answers in the guided build and three elsewhere (arena.js).
const answers = globalThis.SAME_PROMPT_CONFIG?.guidedVoting === true
  ? [['A', 'A 更好'], ['S', '都很好'], ['X', '都不好'], ['D', 'B 更好']]
  : [['A', 'A 更好'], ['S', '不分伯仲'], ['D', 'B 更好']];
const GROUPS = [
  ['全站', [[`${search} /`, '快速搜索'], ['?', '快捷键列表'], ['Esc', '关闭弹窗']]],
  ['在线预览', [['← →', '切换作品'], ['G', '操作指南'], ['S', '并排对比'], ['X', '交换两件作品'], ['R', '重新载入'], ['F', '全屏']]],
  ['截图大图', [['← →', '切换图片'], ['↑ ↓', '切换拍摄条件'], ['Home End', '第一张 / 最后一张']]],
  ['盲评', [...answers, ['1 2 3', '只看 A / 并排 / 只看 B'], ['N', '下一组']]],
];

export function openShortcuts() {
  const list = GROUPS.map(([name, keys]) => `<section><h3>${name}</h3><dl>${keys.map(([key, text]) => `<div><dt>${key.split(' ').map((part) => `<kbd data-i18n-ignore>${part}</kbd>`).join('')}</dt><dd>${text}</dd></div>`).join('')}</dl></section>`).join('');
  openDialog({ title: '快捷键', className: 'shortcuts-sheet', body: `<div class="shortcuts">${list}</div><p class="fine">点进作品画面后，键盘归作品使用；点一下顶栏就能恢复。</p>` });
}
