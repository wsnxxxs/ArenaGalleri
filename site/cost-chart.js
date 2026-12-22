// The leaderboard's cost chart (#/leaderboard/cost; token-cost design §5.5): score against cost
// multiple on a log scale, the frontier of entries nothing beats on both, the steps along it and the
// full numbers in a folded table. leaderboard.js decides when it shows.
import { esc } from './ui.js';
import { formatMoney, formatMultiple } from './usage.js';

const M = { left: 52, right: 16, top: 34, bottom: 52 };
const fmt = (n) => Math.round(n).toLocaleString('en');
const STATUS = { front: '前沿', firm: '', provisional: '暂定', insufficient: '样本不足', unrated: '无评分' };

// About how wide a name is at the chart's 11.5px: a full-width character takes the whole size.
const nameWidth = (text) => [...text].reduce((sum, ch) => sum + (/[\u2e80-\u9fff\uff00-\uffef]/.test(ch) ? 11.5 : 6.4), 0);
// Frontier names go to the first side of their dot that is clear of the plot's edges, the dots, the
// frontier line and the other names. A name with no room is left out: the readout, the path below and the table carry it.
export function placeNames(front, dots, { left, right, top, bottom }) {
  const taken = dots.map(({ x, y }) => [x - 6, y - 6, x + 6, y + 6]);
  front.slice(1).forEach(({ x, y }, i) => taken.push([front[i].x, front[i].y - 1, x, front[i].y + 1], [x - 1, y, x + 1, front[i].y]));
  return front.flatMap(({ x, y, name }) => {
    const width = nameWidth(name);
    const spot = [['end', x - 8, y - 9], ['end', x - 10, y + 4], ['middle', x, y - 11], ['start', x + 8, y - 9], ['start', x + 8, y + 17], ['start', x + 10, y + 4]]
      .map(([anchor, tx, ty]) => {
        const from = anchor === 'end' ? tx - width : anchor === 'middle' ? tx - width / 2 : tx;
        return { name, anchor, x: tx, y: ty, box: [from, ty - 10, from + width, ty + 3] };
      })
      .find(({ box: [x1, y1, x2, y2] }) => x1 >= left && x2 <= right && y1 >= top && y2 <= bottom
        && !taken.some(([a1, b1, a2, b2]) => x1 < a2 && x2 > a1 && y1 < b2 && y2 > b1));
    if (spot) taken.push(spot.box);
    return spot ? [spot] : [];
  });
}

// x: 'multiple' (×, 1× is the question's median) or 'cost' (median cost per work, in CNY).
// points: [{ key, name, model, x, y, status, frontier, works }]. A log axis has no place for 0: callers
// list zero-cost entries beside the chart, and anything not finite and positive is left out here.
// The chart is drawn at the width it is shown at, so its text keeps its size on a phone.
export const plottable = (p) => Number.isFinite(p.x) && p.x > 0 && Number.isFinite(p.y);
export function scatter(all, { x = 'multiple', connect = false, currency = 'CNY', fx, width = 880 } = {}) {
  const points = all.filter(plottable);
  if (!points.length) return '';
  const narrow = width < 560, W = Math.round(width), H = narrow ? 380 : 440;
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const lo = Math.min(...xs, x === 'multiple' ? 1 : Infinity) / 1.25, hi = Math.max(...xs, x === 'multiple' ? 1 : -Infinity) * 1.25;
  const yStep = (Math.max(...ys) - Math.min(...ys)) > 300 ? 100 : 50;
  const yLo = Math.floor((Math.min(...ys) - 10) / yStep) * yStep, yHi = Math.ceil((Math.max(...ys) + 10) / yStep) * yStep;
  const px = (v) => M.left + Math.log(v / lo) / Math.log(hi / lo) * (W - M.left - M.right);
  const py = (v) => H - M.bottom - (v - yLo) / Math.max(yHi - yLo, 1) * (H - M.top - M.bottom);
  // Ticks at 1, 2 and 5 of each decade in range, or fewer where their labels would touch.
  const ticksAt = (marks) => {
    const ticks = [];
    for (let d = 10 ** Math.floor(Math.log10(lo)), n = 0; d <= hi && n < 12; d *= 10, n++) for (const m of marks) if (d * m >= lo && d * m <= hi) ticks.push(d * m);
    return ticks;
  };
  const xTicks = [[1, 2, 5], [1, 3], [1]].map(ticksAt).find((ticks) => ticks.every((v, i) => !i || px(v) - px(ticks[i - 1]) >= 46)) ?? [];
  const yTicks = []; for (let v = yLo; v <= yHi && yTicks.length < 40; v += yStep) yTicks.push(v);
  const xLabel = (v) => x === 'multiple' ? formatMultiple(v).replace(/(\.\d*?[1-9])0+×$/, '$1×').replace(/\.0+×$/, '×') : formatMoney(v, currency, fx);
  const front = points.filter((p) => p.frontier).sort((a, b) => a.x - b.x);
  const steps = front.slice(1).map((p, i) => `L${px(p.x).toFixed(1)},${py(front[i].y).toFixed(1)} L${px(p.x).toFixed(1)},${py(p.y).toFixed(1)}`).join(' ');
  const byModel = new Map();
  if (connect) for (const p of points) byModel.set(p.model, [...(byModel.get(p.model) ?? []), p]);
  const links = [...byModel.values()].filter((list) => list.length > 1)
    .map((list) => `<polyline class="cc-link" points="${list.sort((a, b) => a.x - b.x).map((p) => `${px(p.x).toFixed(1)},${py(p.y).toFixed(1)}`).join(' ')}"></polyline>`).join('');
  const dot = (p) => {
    const status = p.status === 'provisional' ? 'provisional' : p.frontier ? 'front' : 'firm';
    return `<circle class="cc-dot${status === 'provisional' ? ' is-provisional' : status === 'front' ? ' is-front' : ''}" cx="${px(p.x).toFixed(1)}" cy="${py(p.y).toFixed(1)}" r="${p.frontier ? 4.5 : 3.8}" data-name="${esc(p.name)}" data-cost="${esc(x === 'multiple' ? formatMultiple(p.x) : formatMoney(p.x, currency, fx))}" data-score="${fmt(p.y)}" data-works="${p.works ?? ''}" data-status="${STATUS[status]}"></circle>`;
  };
  const at = (p) => ({ x: px(p.x), y: py(p.y), name: p.name });
  const names = placeNames(front.map(at), points.map(at), { left: M.left + 2, right: W - 2, top: 12, bottom: H - M.bottom })
    .map((spot) => `<text class="cc-name" x="${spot.x.toFixed(1)}" y="${spot.y.toFixed(1)}" text-anchor="${spot.anchor}" data-i18n-ignore>${esc(spot.name)}</text>`).join('');
  const xTitle = narrow ? (x === 'multiple' ? '花费倍数（对数刻度）→ 更贵' : '单件中位花费 → 更贵')
    : x === 'multiple' ? '花费倍数（对数刻度，同题中位 = 1×）→ 更贵' : '单件中位花费（对数刻度）→ 更贵';
  return `<p class="cost-read" data-cost-read role="status"><span>点图上的圆点，或选中图后按左右方向键，查看每个条目。</span></p>
  <svg class="cost-chart" viewBox="0 0 ${W} ${H}" role="group" tabindex="0" data-cost-chart aria-label="评分与花费散点图，前沿 ${front.length} 个">
    <g class="cc-grid">${xTicks.map((v) => `<line x1="${px(v).toFixed(1)}" x2="${px(v).toFixed(1)}" y1="${M.top}" y2="${H - M.bottom}"></line>`).join('')}${yTicks.map((v) => `<line x1="${M.left}" x2="${W - M.right}" y1="${py(v).toFixed(1)}" y2="${py(v).toFixed(1)}"></line>`).join('')}</g>
    ${x === 'multiple' ? `<line class="cc-median" x1="${px(1).toFixed(1)}" x2="${px(1).toFixed(1)}" y1="${M.top}" y2="${H - M.bottom}"></line><text class="cc-note" x="${(px(1) + (px(1) > W - 110 ? -6 : 6)).toFixed(1)}" y="${H - M.bottom - 8}" text-anchor="${px(1) > W - 110 ? 'end' : 'start'}">同题中位</text>` : ''}
    <g class="cc-axis" aria-hidden="true">${xTicks.map((v) => `<text x="${px(v).toFixed(1)}" y="${H - M.bottom + 18}" text-anchor="middle">${xLabel(v)}</text>`).join('')}${yTicks.map((v) => `<text x="${M.left - 8}" y="${(py(v) + 4).toFixed(1)}" text-anchor="end">${fmt(v)}</text>`).join('')}</g>
    <text class="cc-title" x="${M.left - 8}" y="${M.top - 16}" text-anchor="end">评分 ↑</text>
    <text class="cc-title" x="${((M.left + W - M.right) / 2).toFixed(1)}" y="${H - 10}" text-anchor="middle">${xTitle}</text>
    ${links}
    ${front.length > 1 ? `<path class="cc-front" d="M${px(front[0].x).toFixed(1)},${py(front[0].y).toFixed(1)} ${steps}"></path>` : ''}
    ${points.filter((p) => !p.frontier).map(dot).join('')}${front.map(dot).join('')}
    ${names}
  </svg>`;
}

// One dot is read at a time, in the line above the chart: the nearest one under the pointer or a tap, or
// the next to the left or right by arrow key. Listens on the board, whose chart is drawn again and again.
export function bindChart(container) {
  const dots = (svg) => [...svg.querySelectorAll('.cc-dot')].sort((a, b) => a.cx.baseVal.value - b.cx.baseVal.value);
  const pick = (svg, dot) => {
    if (!dot || dot.classList.contains('is-picked')) return;
    svg.querySelector('.is-picked')?.classList.remove('is-picked');
    dot.classList.add('is-picked');
    const { name, cost, score, works, status } = dot.dataset;
    container.querySelector('[data-cost-read]').innerHTML = `<b data-i18n-ignore>${esc(name)}</b> <span>花费 ${cost}</span> · <span>评分 ${score}</span>${works ? ` · <span>${works} 件</span>` : ''}${status ? ` · <span>${status}</span>` : ''}`;
  };
  const onPointer = (event) => {
    const svg = event.target.closest?.('[data-cost-chart]');
    if (!svg) return;
    let best = null, near = event.pointerType === 'mouse' ? 26 : 44;
    for (const dot of dots(svg)) {
      const box = dot.getBoundingClientRect(), away = Math.hypot(box.x + box.width / 2 - event.clientX, box.y + box.height / 2 - event.clientY);
      if (away < near) { best = dot; near = away; }
    }
    pick(svg, best);
  };
  const onKey = (event) => {
    const svg = event.target.closest?.('[data-cost-chart]'), step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
    if (!svg || (!step && !['Home', 'End'].includes(event.key))) return;
    event.preventDefault();
    const list = dots(svg), now = list.findIndex((dot) => dot.classList.contains('is-picked'));
    pick(svg, list[event.key === 'Home' ? 0 : event.key === 'End' ? list.length - 1 : now < 0 ? 0 : Math.min(list.length - 1, Math.max(0, now + step))]);
  };
  for (const type of ['pointermove', 'pointerdown']) container.addEventListener(type, onPointer);
  container.addEventListener('keydown', onKey);
  return () => {
    for (const type of ['pointermove', 'pointerdown']) container.removeEventListener(type, onPointer);
    container.removeEventListener('keydown', onKey);
  };
}

// Each step along the frontier reads "this many times the cost, this many more points".
export function frontierSteps(front, { x = 'multiple', currency = 'CNY', fx } = {}) {
  if (!front.length) return '';
  const value = (p) => x === 'multiple' ? formatMultiple(p.x) : formatMoney(p.x, currency, fx);
  // A step from a zero-cost entry has no ratio; it says so and gives the score difference only.
  const ratio = (p, prev) => prev.x > 0 ? `<span>×${(p.x / prev.x).toFixed(1)}</span>` : '<span>从零花费起</span>';
  return `<ol class="cost-path" aria-label="前沿路径">${front.map((p, i) => `${i ? `<li class="cost-step" aria-hidden="true">${ratio(p, front[i - 1])}<span>+${fmt(p.y - front[i - 1].y)}</span></li>` : ''}
    <li class="cost-node"><b data-i18n-ignore>${esc(p.name)}</b><small>${value(p)} · ${fmt(p.y)}</small></li>`).join('')}</ol>`;
}

// rows: [{ name, works, tasks, multiple, medianCost, score?, status, frontier }]
export function costTable(rows, { currency = 'CNY', fx, scored = true } = {}) {
  return `<div class="board-wrap"><table class="board cost-table">
    <thead><tr><th class="c-model" scope="col">名称</th><th scope="col">花费倍数</th><th scope="col">单件中位</th><th scope="col">计入件数</th><th scope="col">题数</th>${scored ? '<th scope="col">评分</th>' : ''}<th scope="col">状态</th></tr></thead>
    <tbody>${rows.map((r) => `<tr><td class="c-model"><b data-i18n-ignore>${esc(r.name)}</b></td><td>${formatMultiple(r.multiple)}</td><td>${formatMoney(r.medianCost, currency, fx)}</td>
      <td><span data-i18n-number="${r.works}">${r.works}</span></td><td><span data-i18n-number="${r.tasks}">${r.tasks}</span></td>${scored ? `<td>${r.score == null ? '—' : fmt(r.score)}</td>` : ''}
      <td>${r.frontier ? '<span class="badge cost-tag">前沿</span>' : STATUS[r.status] ? `<span class="badge cost-tag is-soft">${STATUS[r.status]}</span>` : ''}</td></tr>`).join('')}</tbody>
  </table></div>`;
}
