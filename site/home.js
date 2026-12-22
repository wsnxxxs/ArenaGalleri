import { locale, setPageTitle, t as translate } from './i18n.js';
import { $$, esc, icon, img, brandMark, reducedMotion } from './ui.js';
import { catalogState, isSenior, platform } from './platform.js';
import { previewScreenshotOf, previewZoomKind } from './work-preview-media.js';
import { latestAnnouncement, announcementShortDate } from './announcements.js';

// Platform not ruled out: the news pill's row is held open even before there is anything to show.
const newsSpace = () => ['loading', 'ready'].includes(catalogState());
// Sorting asks for the same few thousand dates again and again; each is parsed once.
const times = new Map();
const time = ({ addedAt }) => {
  if (!times.has(addedAt)) times.set(addedAt, Date.parse(addedAt) || 0);
  return times.get(addedAt);
};
// Short tab names: "机械键盘 · 交互式产品配置器" → "机械键盘".
const shortTitle = (t) => t.title.split(' · ')[0];
// 36 → 三十六, so the count reads in the same register as 「回字有四样写法」.
const DIGITS = '零一二三四五六七八九';
const hanzi = (n) => (n < 10 ? DIGITS[n] : n < 100 ? `${n >= 20 ? DIGITS[Math.floor(n / 10)] : ''}十${n % 10 ? DIGITS[n % 10] : ''}` : String(n));
// A plain-text line of the prompt, skipping section heads such as 【任务】 and list markers.
const promptLine = (t) => (t.promptPending || !t.prompt ? t.summary : t.prompt.split(/\r?\n/).map((line) => line.trim())
  .filter((line) => line && !/^(【.*】|#)/.test(line)).map((line) => line.replace(/^(-|\d+[.、])\s*/, '')).join(' ').slice(0, 120));
// Resting places in the deck, front card first: the rest fan out behind it.
const SLOTS = [
  'translate(0, 0) rotate(0deg) scale(1)',
  'translate(9%, -6%) rotate(3deg) scale(.93)',
  'translate(-8%, -4%) rotate(-3.5deg) scale(.89)',
  'translate(16%, -11%) rotate(6deg) scale(.84)',
  'translate(-15%, -9%) rotate(-6.5deg) scale(.8)',
];
// Long enough to look at each shot; a question shows three of its answers before the next one comes up.
const SHUFFLE = 4800;
const QUESTION = SHUFFLE * 3;
// Every move shares one curve that starts gently and settles softly; leaving ones only speed up.
const EASE = 'cubic-bezier(.45, 0, .2, 1)', EXIT = 'cubic-bezier(.5, 0, .75, 0)';
const MOVE = 900, LEAVE = 520, SWAP = 400;
// Below the front of the stack, where a card goes as it leaves; behind the stack, where new cards come from.
const OUT = 'translate(3%, 14%) rotate(-2deg) scale(.95)';
const BEHIND = 'translate(0, -16%) scale(.74)';
// Headline couplets: an old story of one thing done many ways, then this question's answer count at {n}.
// Each line stays short enough to sit on one line; the font shrinks to the longer of the two.
// The last field picks the typeface: song for classics and poetry, kai for the painting and anecdote stories,
// wei for Western art, hei for sayings. Their woff2 subsets hold only this file's characters, so after
// adding a character, rerun scripts/verse-fonts.py.
const VERSES = [
  ['回字有四样写法，', '这道题有{n}种', '鲁迅《孔乙己》', 'song'],
  ['一月在天，万川各映其影；', '一题在此，{n}份各成其页', '朱熹 · 月印万川', 'song'],
  ['同一阵风，吹过万窍；', '同一道题，吹出{n}种声音', '《庄子·齐物论》夫吹万不同', 'song'],
  ['君子和而不同，', '这道题，{n}份各不相同', '《论语·子路》', 'song'],
  ['《兰亭》满纸「之」字，笔笔不同；', '这道题{n}份答卷，亦然', '王羲之《兰亭集序》', 'kai'],
  ['同临一本《兰亭》，虞褚各异；', '同接一道题，{n}份各异', '唐摹《兰亭》诸本', 'kai'],
  ['同一个词牌，千家填出千种词；', '同一道题，写出{n}张网页', '词牌与填词', 'song'],
  ['《璇玑图》八百余字，读出七千余首；', '一道题，写出{n}张网页', '苏蕙《璇玑图》', 'song'],
  ['李白说，眼前有景道不得；', '这道题，{n}份都道了', '相传李白题黄鹤楼', 'song'],
  ['谢安问雪，得两答：撒盐、柳絮；', '这一问，得{n}答', '《世说新语·言语》', 'kai'],
  ['嘉陵三百里，吴一日，李数月；', '同一道题，{n}份各有快慢', '朱景玄《唐朝名画录》', 'kai'],
  ['夫子问：盍各言尔志？', '一道题，{n}份各言其志', '《论语·公冶长》', 'song'],
  ['野水无人渡，众工只画空舟；', '{n}份答卷，看谁画出那支笛', '邓椿《画继》', 'kai'],
  ['旗亭画壁，三位诗人听曲较高下；', '这道题，{n}份同台较高下', '薛用弱《集异记》', 'kai'],
  ['贾岛为一个字，推敲了半日；', '这道题，{n}份各落其笔', '《刘公嘉话》', 'kai'],
  ['盲人摸象，各执一端；', '{n}份答卷，摸同一头象', '《大般涅槃经》', 'kai'],
  ['一段咏叹调，巴赫写出三十段变奏；', '一道题，写出{n}种解法', '巴赫《哥德堡变奏曲》', 'wei'],
  ['一件小事，格诺写了九十九遍；', '这道题，被写了{n}遍', '雷蒙·格诺《风格练习》', 'wei'],
  ['一座教堂，莫奈画了三十余次；', '一道题，交出{n}份', '莫奈《鲁昂大教堂》', 'wei'],
  ['一座富士山，画成三十六景；', '一道题，写成{n}张网页', '葛饰北斋《富岳三十六景》', 'wei'],
  ['一千个读者，一千个哈姆雷特；', '一道题，{n}张网页', '西谚', 'wei'],
  ['横看成岭侧成峰，', '同一道题，{n}种网页', '苏轼《题西林壁》', 'song'],
  ['八仙过海，各显神通；', '这回过海的，有{n}份', '俗语', 'hei'],
  ['龙生九子，各有不同；', '这道题，生了{n}个', '俗语', 'hei'],
  ['照葫芦画瓢，', '一个葫芦，画出{n}只瓢', '俗语', 'hei'],
  ['一样米养百样人，', '一道题，养出{n}张网页', '俗语', 'hei'],
  ['标准答案只有一个，', '这道题有{n}个', '考场', 'hei'],
  ['一题多解是数学课上的事，', '这道题，解出{n}种', '课堂', 'hei'],
  ['殊途同归？这里是同途殊归：', '一个起点，{n}个终点', '反用《周易·系辞》', 'song'],
  ['百家争鸣在两千年前，', '今天，{n}份同题争鸣', '先秦诸子', 'song'],
];
const FACES = { song: 'Verse Song', kai: 'Verse Kai', wei: 'Verse Wei', hei: 'Verse Hei' };
// A random item of the list, leaving out the ones in `recent`.
const pick = (list, recent = []) => {
  const pool = list.filter((item) => !recent.includes(item));
  return pool[Math.floor(Math.random() * pool.length)];
};
const typeface = (verse) => document.fonts.load(`1em "${FACES[verse[3]]}"`).catch(() => {});
// The couplet that opens a visit is picked as this module arrives, so its typeface is on its way
// before the page is drawn.
const OPENING = pick(VERSES);
if (locale() !== 'en' && /^#?\/?$/.test(location.hash)) void typeface(OPENING);

// Spiral thumbs-up poster art (adapted from spiral-thumb.html) + WeChat reward QR card.
const SUPPORT_QR_SRC = 'assets/support-qr.jpg';
const SUPPORT_SPIRAL_FALLBACK = 'assets/support-spiral-fallback.png';
const SPIRAL_ART = {
  width: 780,
  height: 680,
  field: { left: 0, right: 750, top: 28, bottom: 652, rows: 24 },
  hand: { centerX: 410, centerY: 340, height: 652, maxWidth: 592, angle: -15 },
  wire: {
    pitch: 15.1, radiusX: 8.5, radiusY: 12.2,
    baseWidth: 1.7, coilWidth: 2.45, baseColor: '#a86958', coilRGB: '234,116,86',
  },
};
let cachedSpiralScanlines;

function buildSpiralScanlines() {
  if (cachedSpiralScanlines !== undefined) return cachedSpiralScanlines;
  try {
    const bitmap = document.createElement('canvas');
    const pen = bitmap.getContext('2d', { willReadFrequently: true });
    if (!pen) return (cachedSpiralScanlines = null);
    const font = '560px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", emoji, sans-serif';
    pen.font = font;
    const m = pen.measureText('👍');
    const glyphW = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
    const glyphH = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
    const size = Math.ceil(Math.hypot(glyphW, glyphH)) + 12;
    if (!Number.isFinite(size) || size < 64) return (cachedSpiralScanlines = null);
    bitmap.width = bitmap.height = size;
    pen.font = font;
    pen.textBaseline = 'alphabetic';
    pen.fillStyle = '#ffcc44';
    pen.translate(size / 2, size / 2);
    pen.rotate(SPIRAL_ART.hand.angle * Math.PI / 180);
    pen.fillText('👍', (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2,
      (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
    const { width, height, data } = pen.getImageData(0, 0, size, size);
    const inside = new Uint8Array(width * height);
    const tones = new Uint8Array(inside.length);
    const histogram = new Uint32Array(256);
    let opaque = 0, left = width, right = 0, top = height, bottom = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x, p = i * 4, alpha = data[p + 3];
        if (alpha < 48) continue;
        inside[i] = 1;
        tones[i] = Math.round(0.213 * data[p] + 0.715 * data[p + 1] + 0.072 * data[p + 2]);
        if (alpha > 240) { histogram[tones[i]]++; opaque++; }
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
    if (opaque < 400 || right <= left || bottom <= top) return (cachedSpiralScanlines = null);
    const distanceInside = (mask) => {
      const field = new Float32Array(mask.length);
      const diag = Math.SQRT2;
      for (let y = 1; y < height - 1; y++) {
        for (let x = 1; x < width - 1; x++) {
          const i = y * width + x;
          if (!mask[i]) continue;
          field[i] = Math.min(field[i - 1] + 1, field[i - width] + 1,
            field[i - width - 1] + diag, field[i - width + 1] + diag);
        }
      }
      for (let y = height - 2; y > 0; y--) {
        for (let x = width - 2; x > 0; x--) {
          const i = y * width + x;
          if (!mask[i]) continue;
          field[i] = Math.min(field[i], field[i + 1] + 1, field[i + width] + 1,
            field[i + width - 1] + diag, field[i + width + 1] + diag);
        }
      }
      return field;
    };
    const percentile = (fraction) => {
      const target = opaque * fraction;
      let sum = 0;
      for (let tone = 0; tone < 256; tone++) {
        sum += histogram[tone];
        if (sum >= target) return tone;
      }
      return 255;
    };
    const shadow = percentile(0.04), light = percentile(0.90), toneRange = light - shadow;
    const gHeight = bottom - top + 1, gWidth = right - left + 1;
    const raised = inside.slice();
    const probe = Math.max(2, Math.round(gHeight * 0.005));
    const colorStep = (a, b) => {
      if (!inside[a] || !inside[b]) return 0;
      const p = a * 4, q = b * 4;
      return Math.max(Math.abs(data[p] - data[q]), Math.abs(data[p + 1] - data[q + 1]), Math.abs(data[p + 2] - data[q + 2]));
    };
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const i = y * width + x;
        if (!inside[i]) continue;
        if (Math.max(colorStep(i - probe, i + probe), colorStep(i - probe * width, i + probe * width)) > 15) raised[i] = 0;
      }
    }
    const contour = distanceInside(inside);
    const details = distanceInside(raised);
    const heightMap = new Float32Array(inside.length);
    for (let i = 0; i < inside.length; i++) {
      if (!inside[i]) continue;
      const edge = Math.sin(Math.min(1, contour[i] / (gHeight * 0.030)) * Math.PI / 2);
      const pad = 1 - Math.exp(-details[i] / (gHeight * 0.017));
      const value = toneRange < 12 ? 1 : Math.max(0, Math.min(1, (tones[i] - shadow) / toneRange));
      heightMap[i] = edge * (0.22 + 0.78 * pad) * (0.76 + 0.24 * value);
    }
    const scale = Math.min(SPIRAL_ART.hand.height / gHeight, SPIRAL_ART.hand.maxWidth / gWidth);
    const midX = (left + right) / 2, midY = (top + bottom) / 2;
    const sampleHand = (x, y) => {
      const u = (x - SPIRAL_ART.hand.centerX) / scale + midX;
      const v = (y - SPIRAL_ART.hand.centerY) / scale + midY;
      if (u < left || u > right || v < top || v > bottom) return 0;
      const ix = Math.floor(u), iy = Math.floor(v), i = iy * width + ix;
      const du = u - ix, dv = v - iy;
      const above = heightMap[i] * (1 - du) + heightMap[i + 1] * du;
      const below = heightMap[i + width] * (1 - du) + heightMap[i + width + 1] * du;
      return above * (1 - dv) + below * dv;
    };
    const { left: fLeft, right: fRight, top: fTop, bottom: fBottom, rows } = SPIRAL_ART.field;
    const wire = SPIRAL_ART.wire;
    const count = Math.ceil((fRight - fLeft) / 0.55);
    cachedSpiralScanlines = Array.from({ length: rows }, (_, row) => {
      const y = fTop + row * (fBottom - fTop) / (rows - 1);
      const path = new Path2D();
      const stops = [];
      path.moveTo(fLeft, y);
      for (let i = 0; i <= count; i++) {
        const progress = i / count;
        const x = fLeft + progress * (fRight - fLeft);
        const relief = sampleHand(x, y);
        const phase = (x - fLeft) * 2 * Math.PI / wire.pitch + row * 0.46;
        const depth = relief * Math.cos(phase);
        path.lineTo(x + wire.radiusX * relief * Math.sin(phase) - 0.9 * depth, y - wire.radiusY * depth);
        if (i % 7 === 0 || i === count) stops.push([progress, Math.min(1, 1.25 * relief)]);
      }
      return { path, stops };
    });
    return cachedSpiralScanlines;
  } catch {
    return (cachedSpiralScanlines = null);
  }
}

function mountSpiralCanvas(canvas) {
  if (!canvas) return () => {};
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return () => {};
  let disposed = false, painted = false, asked = false, fallbackImg = null;
  const drawFallback = () => {
    if (disposed || !fallbackImg?.complete || !fallbackImg.naturalWidth) return;
    const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const dpr = Math.max(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.max(1, Math.round(box.width * dpr));
    canvas.height = Math.max(1, Math.round(box.height * dpr));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(fallbackImg, 0, 0, canvas.width, canvas.height);
  };
  const render = () => {
    if (disposed) return;
    asked = true;
    const box = canvas.getBoundingClientRect();
    if (box.width < 20 || box.height < 20) return;
    const scanlines = buildSpiralScanlines();
    if (!scanlines) {
      if (!fallbackImg) {
        fallbackImg = new Image();
        fallbackImg.onload = drawFallback;
        fallbackImg.src = SUPPORT_SPIRAL_FALLBACK;
      } else drawFallback();
      return;
    }
    const ratio = Math.max(window.devicePixelRatio || 1, Math.min(2, SPIRAL_ART.width / box.width));
    const width = Math.max(1, Math.round(box.width * ratio));
    const height = Math.max(1, Math.round(box.height * ratio));
    if (painted && canvas.width === width && canvas.height === height) return;
    canvas.width = width;
    canvas.height = height;
    ctx.setTransform(width / SPIRAL_ART.width, 0, 0, height / SPIRAL_ART.height, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, SPIRAL_ART.width, SPIRAL_ART.height);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'butt';
    for (const { path, stops } of scanlines) {
      ctx.lineWidth = SPIRAL_ART.wire.baseWidth;
      ctx.strokeStyle = SPIRAL_ART.wire.baseColor;
      ctx.stroke(path);
      const grad = ctx.createLinearGradient(SPIRAL_ART.field.left, 0, SPIRAL_ART.field.right, 0);
      for (const [t, alpha] of stops) grad.addColorStop(t, `rgba(${SPIRAL_ART.wire.coilRGB},${alpha})`);
      ctx.lineWidth = SPIRAL_ART.wire.coilWidth;
      ctx.strokeStyle = grad;
      ctx.stroke(path);
    }
    painted = true;
  };
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { if (asked) render(); }) : null;
  observer?.observe(canvas);
  // This card starts out of sight, so its drawing waits for a quiet moment after the page has settled
  // (turning to the card draws it at once).
  const idle = globalThis.requestIdleCallback ?? ((callback) => setTimeout(callback, 50));
  const warm = setTimeout(() => idle(() => { if (!disposed) { buildSpiralScanlines(); idle(render); } }), 2500);
  return {
    paint: render,
    destroy() {
      disposed = true;
      observer?.disconnect();
      clearTimeout(warm);
    },
  };
}

const supportTitleHtml = () => (locale() === 'en'
  ? '<span class="home-support-title-a">ArenaGalleri is self-funded.</span><span class="home-support-title-b">If you like it, <em>help keep it running</em><span class="home-support-stop">.</span></span>'
  : '<span class="home-support-title-a">亿模亿样由我们自费维持，</span><span class="home-support-title-b">觉得不错，欢迎<em>支持运维</em><span class="home-support-stop">。</span></span>');

const supportCardMarkup = () => `<section class="home-support home-hero-slide" data-hero-slide="1" aria-labelledby="home-support-title" aria-hidden="true" inert>
  <div class="home-support-poster">
    <div class="home-support-art">
      <canvas class="home-support-canvas" width="780" height="680" role="img" aria-label="金黄螺线构成的点赞手势"></canvas>
    </div>
    <div class="home-support-content">
      <h2 id="home-support-title" class="home-support-title" data-i18n-ignore>${supportTitleHtml()}</h2>
      <p class="home-support-lede">服务器与模型评测均为自费承担；赞赏纯属自愿，不绑定任何功能，免费使用不受影响。</p>
      <figure class="home-support-qr-wrap">
        <div class="home-support-qr-disc">
          <img class="home-support-qr-img" src="${SUPPORT_QR_SRC}" alt="亿模亿样微信自愿赞赏码" loading="lazy" decoding="async" />
        </div>
        <figcaption class="home-support-qr-cap">微信扫码赞赏</figcaption>
      </figure>
    </div>
  </div>
  <div class="home-support-band">
    <p class="home-support-legal">自愿无偿赠与，非公开募捐或慈善捐赠，不绑定权益、影响榜单或开具发票；原则上不退还，未成年人须经监护人同意。</p>
    <a class="home-support-band-link" href="#/terms">使用条款${icon('right')}</a>
  </div>
</section>`;

const heroCarouselPager = () => `<div class="home-card-pager" role="tablist" aria-label="首页展示卡片">
  <button type="button" class="home-card-pager-arrow" data-hero-card-prev aria-label="上一张卡片" disabled>${icon('prev')}</button>
  <div class="home-card-dots">
    <button type="button" class="home-card-dot" role="tab" aria-selected="true" data-hero-card="0"><small>01</small><span>作品展台</span></button>
    <button type="button" class="home-card-dot" role="tab" aria-selected="false" data-hero-card="1"><small>02</small><span>支持运维</span></button>
  </div>
  <button type="button" class="home-card-pager-arrow" data-hero-card-next aria-label="下一张卡片">${icon('next')}</button>
</div>`;

function bindHeroCarousel(root) {
  const shell = root.querySelector('[data-hero-carousel]');
  const frame = shell?.querySelector('.home-hero-frame');
  const track = shell?.querySelector('[data-hero-track]');
  const slides = shell ? $$('[data-hero-slide]', shell) : [];
  const spiral = mountSpiralCanvas(shell?.querySelector('.home-support-canvas'));
  // The reward code is a private asset copied in at deploy; without it the card drops the code, not a broken image.
  const qr = shell?.querySelector('.home-support-qr-img');
  const dropQr = () => { qr.closest('.home-support-qr-wrap').hidden = true; };
  if (qr) { qr.addEventListener('error', dropQr, { once: true }); if (qr.complete && !qr.naturalWidth) dropQr(); }
  let index = 0;
  const apply = (next) => {
    if (!track || !slides.length) return;
    index = Math.max(0, Math.min(slides.length - 1, next));
    track.style.setProperty('--card-index', String(index));
    slides.forEach((slide, i) => {
      const active = i === index;
      slide.setAttribute('aria-hidden', String(!active));
      slide.inert = !active;
    });
    if (index === 1) spiral?.paint?.();
    $$('[role="tab"][data-hero-card]', shell).forEach((tab) => {
      tab.setAttribute('aria-selected', String(+tab.dataset.heroCard === index));
      tab.tabIndex = +tab.dataset.heroCard === index ? 0 : -1;
    });
    $$('[data-hero-card-prev]', shell).forEach((btn) => { btn.disabled = index <= 0; });
    $$('[data-hero-card-next]', shell).forEach((btn) => { btn.disabled = index >= slides.length - 1; });
  };
  const syncTitle = () => {
    const title = shell?.querySelector('#home-support-title');
    if (title) title.innerHTML = supportTitleHtml();
  };
  const onClick = (event) => {
    if (event.target.closest('[data-hero-card-prev]')) { apply(index - 1); return; }
    if (event.target.closest('[data-hero-card-next]')) { apply(index + 1); return; }
    const target = event.target.closest('[data-hero-card]');
    if (target) apply(+target.dataset.heroCard);
  };
  const onKeydown = (event) => {
    const tabs = $$('[role="tab"][data-hero-card]', shell);
    const at = tabs.indexOf(document.activeElement);
    const next = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[event.key];
    if (at < 0 || next === undefined) return;
    event.preventDefault();
    apply(next);
    tabs[index].focus();
  };
  let touchStart = null;
  const onTouchStart = (event) => {
    if (event.touches.length !== 1 || event.target.closest('.home-tabs')) { touchStart = null; return; }
    touchStart = { x: event.touches[0].clientX, y: event.touches[0].clientY };
  };
  const onTouchEnd = (event) => {
    if (!touchStart || !event.changedTouches.length) return;
    const dx = event.changedTouches[0].clientX - touchStart.x;
    const dy = event.changedTouches[0].clientY - touchStart.y;
    touchStart = null;
    if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.4) apply(index + (dx < 0 ? 1 : -1));
  };
  shell?.addEventListener('click', onClick);
  shell?.querySelector('.home-card-pager')?.addEventListener('keydown', onKeydown);
  frame?.addEventListener('touchstart', onTouchStart, { passive: true });
  frame?.addEventListener('touchend', onTouchEnd, { passive: true });
  window.addEventListener('localechange', syncTitle);
  apply(0);
  return {
    index: () => index,
    go: apply,
    destroy() {
      spiral?.destroy?.();
      window.removeEventListener('localechange', syncTitle);
    },
  };
}

// Open the home layout before the authoritative catalog arrives. Counts and
// work links stay out of this shell until the platform has supplied them.
function mountWaiting(root, ctx) {
  const failed = catalogState() === 'error';
  root.innerHTML = `${ctx.header([], false, '', { notice: false })}<main class="landing page home-pending">
    <div class="home-hero-shell" data-hero-carousel>
      <div class="home-hero-stage-row">
        <button type="button" class="home-card-nav is-prev" data-hero-card-prev aria-label="上一张卡片" disabled>${icon('prev')}</button>
        <div class="home-hero-frame">
          <div class="home-hero-track" data-hero-track>
            <section class="home-hero home-hero-slide" data-hero-slide="0" aria-labelledby="home-title">
      <div class="home-copy">
        <div class="home-verse" style="--len:10">
          <h1 id="home-title"><span class="home-verse-a">同一份提示词，</span><span class="home-verse-b">各有自己的答案<span class="home-stop">。</span></span></h1>
          <p class="home-cite">亿模亿样 · 模型效果对比</p>
        </div>
        <p class="home-lede">同一份提示词交给不同的 AI 模型，并排打开，<span>差距一眼可见。</span></p>
        <div class="home-actions"><a class="btn home-enter" href="#/questions"><span>浏览全部题目</span>${icon('right')}</a><a class="home-link" href="#/arena">进入盲评${icon('right')}</a></div>
        <p class="home-proof">${failed ? '连接恢复后，最新作品会显示在这里。' : '先看看这里，最新作品马上呈上。'}</p>
      </div>
      <div class="home-stage">
        <div class="home-deck-frame">
          <div class="home-deck home-pending-deck" aria-busy="${!failed}" aria-label="作品展示区">
            <div class="home-window home-placeholder" aria-hidden="true"><span class="home-window-bar"><span class="home-window-dots"><i></i><i></i><i></i></span></span><span class="home-window-shot"></span></div>
            <div class="home-pending-status" role="status">
              <span class="spinner" aria-hidden="true"${failed ? ' hidden' : ''}></span>
              <strong>${failed ? '作品暂时未能载入' : '正在摆好作品…'}</strong>
              <p>${failed ? esc(platform.mismatch ? '页面版本已更新，请刷新后继续。' : platform.connectionError?.message) : '最新题目与作品正在加载'}</p>
              ${failed ? platform.mismatch ? '<button type="button" class="btn sm" data-reload>刷新页面</button>' : '<button type="button" class="btn sm" data-platform-reconnect>重新连接</button>' : ''}
            </div>
          </div>
          <div class="home-slip home-pending-slip" aria-hidden="true"><span class="home-slip-kicker">提示词</span><span></span><span></span></div>
        </div>
      </div>
      <div class="home-foot"><span class="home-pending-caption">同一道题，多种表达。</span></div>
            </section>
            ${supportCardMarkup()}
          </div>
        </div>
        <button type="button" class="home-card-nav is-next" data-hero-card-next aria-label="下一张卡片">${icon('next')}</button>
      </div>
      ${heroCarouselPager()}
    </div>
    <section class="home-recent" aria-label="最近收录"><div class="home-recent-head"><h2>最近收录</h2></div><p class="muted">${failed ? '等待重新连接' : '作品加载后将在这里更新'}</p></section>
  </main>${ctx.footer()}`;
  const retry = root.querySelector('[data-platform-reconnect]');
  const update = () => {
    if (!retry) return;
    const seconds = Math.max(0, Math.ceil(((platform.connectionError?.retryAt ?? 0) - Date.now()) / 1000));
    retry.disabled = platform.connecting || seconds > 0;
    retry.textContent = platform.connecting ? '正在连接…' : seconds ? `${seconds} 秒后可重试` : '重新连接';
    root.querySelector('.home-pending-deck').setAttribute('aria-busy', String(platform.connecting));
    root.querySelector('.spinner').hidden = !platform.connecting;
  };
  update();
  const timer = retry ? setInterval(update, 1000) : null;
  const carousel = bindHeroCarousel(root);
  setPageTitle([ctx.DATA.title, ctx.DATA.subtitle]);
  return { destroy() { if (timer) clearInterval(timer); carousel.destroy(); } };
}

export function mount(root, ctx) {
  const catalogReady = () => ['ready', 'static'].includes(catalogState());
  // The home page shows each answer's rendered model where there is one, not a screenshot of its interface.
  const shotOf = (t, r) => r.previewMode === 'screenshot'
    ? previewScreenshotOf(t, r)
    : r.previewPoster || previewScreenshotOf(t, r);
  // Kept until the catalog brings a new list of works: the tabs, the deck and the strip all ask for them.
  let answers = new Map(), answersFrom = null;
  const answersOf = (t) => {
    if (answersFrom !== platform.works) { answers = new Map(); answersFrom = platform.works; }
    if (!answers.has(t)) answers.set(t, t.results.filter((r) => ctx.interactive(r) && shotOf(t, r))
      .sort((a, b) => (a.status === 'verified' ? 0 : 1) - (b.status === 'verified' ? 0 : 1) || time(b) - time(a)));
    return answers.get(t);
  };
  // Each couplet sets a handful of old variants against the answers, so only questions with more than four lead.
  const decksOf = (tasks) => tasks.filter((t) => answersOf(t).length > 4).sort((a, b) => answersOf(b).length - answersOf(a).length);
  let decks = decksOf(catalogReady() ? ctx.DATA.tasks : ctx.heroArchive());
  if (!catalogReady() && !decks.length) return mountWaiting(root, ctx);
  const recentOf = () => ctx.DATA.tasks.flatMap((task) => answersOf(task).map((work) => ({ task, work })))
    .sort((a, b) => time(b.work) - time(a.work)).slice(0, 12);
  const connectionMarkup = () => {
    if (platform.mismatch) return '页面已更新 <button type="button" class="link" data-reload>刷新页面</button>';
    if (platform.connectionError && !platform.connecting && catalogState() !== 'static') return '最新题库暂未连上 <button type="button" class="link" data-platform-reconnect>重新连接</button>';
    if (!catalogReady()) return '<span class="spinner" aria-hidden="true"></span>首页作品预览 · 正在更新题库';
    return '';
  };
  const proofMarkup = () => {
    if (!catalogReady()) return '<span class="home-proof-counts"></span>';
    const vendors = new Map();
    ctx.DATA.tasks.forEach((t) => t.results.filter(ctx.interactive).forEach((r) => {
      const m = ctx.modelOf(r);
      if (m.vendor && m.logo) vendors.set(m.vendor, { m, n: (vendors.get(m.vendor)?.n ?? 0) + 1 });
    }));
    const marks = [...vendors.values()].sort((a, b) => b.n - a.n).slice(0, 7);
    const exhibited = ctx.exhibitedModels(), vendorCount = new Set(exhibited.map((m) => m.vendor)).size;
    const totalWorks = ctx.DATA.tasks.reduce((n, t) => n + t.results.filter(ctx.interactive).length, 0);
    return `<span class="home-proof-marks" aria-hidden="true">${marks.map(({ m }) => brandMark(m, 'home-proof-mark')).join('')}</span><span class="home-proof-counts">${vendorCount} 家厂商 · ${exhibited.length} 个模型 · ${totalWorks} 份解答</span>`;
  };
  const first = decks[0], firstCount = first ? answersOf(first).length : 0;

  // Every answer is a small browser window: the model in the title bar, its first screen below.
  const windowCard = (task, work, attrs = '', eager = false) => {
    const shot = shotOf(task, work);
    const isPoster = work.previewMode !== 'screenshot' && Boolean(work.previewPoster);
    const zoom = isPoster ? '' : previewZoomKind(task, shot);
    return `<a class="home-window" data-home-task="${esc(task.id)}" data-home-work="${esc(work.id)}"${catalogReady() && ctx.inGallery(task.id, work.id) ? ` href="${ctx.viewHref(task, work.id)}"` : ' aria-disabled="true"'} aria-label="在线预览：${esc(work.title)}，${esc(ctx.label(work))}"${attrs}>
      <span class="home-window-bar"><span class="home-window-dots" aria-hidden="true"><i></i><i></i><i></i></span>${brandMark(ctx.modelOf(work), 'home-window-mark')}<b data-i18n-ignore>${esc(ctx.label(work))}</b></span>
      <span class="home-window-shot"${zoom ? ` data-preview-zoom="${zoom}"` : ''}>${isPoster ? img(shot, '', 'is-poster', eager).replace('<img ', '<img crossorigin="anonymous" ') : img(shot, '', '', eager)}</span>
    </a>`;
  };
  const posterFrames = new Map(), posterCanvas = document.createElement('canvas');
  const posterContext = posterCanvas.getContext('2d', { willReadFrequently: true });
  const fitPosters = (container) => $$('img.is-poster', container).forEach((image) => {
    const fit = () => {
      if (!image.naturalWidth) return;
      let frame = posterFrames.get(image.src);
      if (!frame) {
        const width = posterCanvas.width = image.naturalWidth, height = posterCanvas.height = image.naturalHeight;
        posterContext.drawImage(image, 0, 0);
        const pixels = posterContext.getImageData(0, 0, width, height).data;
        let left = width, top = height, right = -1, bottom = -1;
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
          if (pixels[(y * width + x) * 4 + 3] <= 8) continue;
          left = Math.min(left, x); top = Math.min(top, y);
          right = Math.max(right, x); bottom = Math.max(bottom, y);
        }
        if (right < left) return;
        // Fit the visible model into the same 8% inset, rather than adding
        // another margin around transparent space already inside its poster.
        const visibleWidth = right - left + 1, visibleHeight = bottom - top + 1;
        const scale = .84 / Math.max(visibleWidth, visibleHeight * 1.6);
        frame = {
          width: width * scale, height: height * scale * 1.6,
          left: (1 - visibleWidth * scale) / 2 - left * scale,
          top: (1 - visibleHeight * scale * 1.6) / 2 - top * scale * 1.6,
        };
        posterFrames.set(image.src, frame);
      }
      for (const [key, value] of Object.entries(frame)) image.style.setProperty(`--poster-${key}`, `${value * 100}%`);
    };
    image.onload = fit;
    if (image.complete) fit();
  });
  // Two matching copies make the strip loop without a jump. Only the first is keyboard-focusable.
  const stripMarkup = (recent = recentOf()) => [false, true].map((copy) => `<div class="home-stream-group"${copy ? ' aria-hidden="true"' : ''}>${recent.map(({ task, work }) =>
    `<div class="home-stream-item">${windowCard(task, work, copy ? ' tabindex="-1"' : '')}<span data-i18n-ignore class="home-stream-task">${esc(shortTitle(task))}</span></div>`).join('')}</div>`).join('');
  const tabsMarkup = (selected = 0) => decks.map((t, i) => `<button class="home-tab" role="tab" aria-selected="${i === selected}" tabindex="${i === selected ? 0 : -1}" data-home-tab="${i}"><small>${String(i + 1).padStart(2, '0')}</small><span data-i18n-ignore>${esc(shortTitle(t))}</span><span class="home-tab-count">${answersOf(t).length}</span></button>`).join('');
  const statusMarkup = () => `${proofMarkup()}<span class="home-connection" role="status">${connectionMarkup()}</span>`;
  // Keep the last generated markup, since image fitting, translation and tab
  // animation legitimately change the live DOM after it has been rendered.
  let lastProof = statusMarkup(), lastTabs = tabsMarkup(), lastStrip = catalogReady() ? stripMarkup() : '';

  root.innerHTML = `${ctx.header()}<main class="landing page">
    <div class="home-hero-shell" data-hero-carousel>
      <div class="home-hero-stage-row">
        <button type="button" class="home-card-nav is-prev" data-hero-card-prev aria-label="上一张卡片" disabled>${icon('prev')}</button>
        <div class="home-hero-frame">
          <div class="home-hero-track" data-hero-track>
            <section class="home-hero home-hero-slide" data-hero-slide="0" aria-labelledby="home-title">
      <div class="home-copy">
        <div class="home-news-slot" data-home-news${newsSpace() ? '' : ' hidden'}></div>
        <div class="home-verse${decks.length ? ' is-turning' : ''}">
          <h1 id="home-title"><span class="home-verse-a">回字有四样写法，</span><span class="home-verse-b">这道题有<em>${hanzi(firstCount)}</em>种<span class="home-stop">。</span></span></h1>
          <p class="home-cite">鲁迅《孔乙己》</p>
        </div>
        <p class="home-lede">同一份提示词交给不同的 AI 模型，并排打开，<span>差距一眼可见。</span></p>
        <div class="home-actions">
          <a class="btn home-enter" data-home-cta href="${first ? ctx.taskHref(first) : '#/questions'}"${first ? '' : ' hidden'}><span data-home-n>看看这 ${firstCount} 种</span>${icon('right')}</a>
          <a class="home-link" href="#/questions">浏览全部题目${icon('right')}</a>
        </div>
        <div class="home-proof">${lastProof}</div>
      </div>
      <div class="home-stage">
        <div class="home-deck-frame">
          <div class="home-deck"></div>
          <a class="home-slip" href="#"><span class="home-slip-kicker">提示词</span><b data-i18n-ignore></b><span data-i18n-ignore class="home-slip-text"></span></a>
        </div>
      </div>
      <div class="home-foot">
        <a class="home-scroll" href="#" data-scroll-next aria-label="向下查看最近收录"><span class="home-scroll-track" aria-hidden="true"><i></i></span></a>
        <div class="home-tabs" role="tablist" aria-label="选择题目">${lastTabs}</div>
        <button class="home-motion" type="button" data-autoplay aria-pressed="false">暂停轮播 <span aria-hidden="true">Ⅱ</span></button>
      </div>
            </section>
            ${supportCardMarkup()}
          </div>
        </div>
        <button type="button" class="home-card-nav is-next" data-hero-card-next aria-label="下一张卡片">${icon('next')}</button>
      </div>
      ${heroCarouselPager()}
    </div>
    <section class="home-recent" aria-label="最近收录">
      <div class="home-recent-head"><h2>最近收录</h2><button class="home-motion" type="button" data-motion aria-pressed="false">暂停流动 <span aria-hidden="true">Ⅱ</span></button></div>
      <div class="home-stream"><div class="home-stream-track">${lastStrip}</div></div>
    </section>
    <section class="home-blind" aria-labelledby="home-blind-title"${platform.available ? '' : ' hidden'}>
      <p class="home-blind-ab" aria-hidden="true"><i>A</i><span>vs</span><i>B</i></p>
      <div><h2 id="home-blind-title">先别看名字，只看作品。</h2><p>同一道题的两份解答匿名并排，选出更好的那一个，投票后揭晓模型并汇入排行榜。</p></div>
      <a class="btn" href="#/arena">开始盲评${icon('right')}</a>
    </section>
    <section class="home-blind home-team" aria-labelledby="home-team-title">
      <p class="home-blind-ab home-team-mark" aria-hidden="true"><i>1</i><span>+</span><i>N</i></p>
      <div><h2 id="home-team-title">想了解我们吗？</h2><p>亿模亿样不是一个人做出的平台，来认识背后的开发者团队。</p></div>
      <a class="btn" href="#/team">了解团队${icon('right')}</a>
    </section>
  </main>${ctx.footer()}`;

  fitPosters(root);
  const deck = root.querySelector('.home-deck'), slip = root.querySelector('.home-slip'), hero = root.querySelector('.home-hero');
  const carousel = bindHeroCarousel(root), heroShell = root.querySelector('[data-hero-carousel]') || hero;
  const cta = root.querySelector('[data-home-cta]'), autoplay = root.querySelector('[data-autoplay]');
  const verse = root.querySelector('.home-verse'), tabList = root.querySelector('.home-tabs');
  let current = 0, cards = [], elapsed = 0, sinceShuffle = 0, playing = !reducedMotion(), autoQuestion = playing, hovering = false;
  let turning = 0, dealt = 0;
  const sung = [];
  let currentVerse = VERSES[0], verseCount = firstCount;
  // The newest changelog entry, when it is recent; its space is kept once the platform may supply it so the headline stays put.
  let news = null, newsAsked = false, gone = false;
  const showNews = () => {
    const slot = root.querySelector('[data-home-news]');
    if (!slot) return;
    slot.hidden = !newsSpace();
    const en = locale() === 'en';
    const notice = latestAnnouncement();
    const announcement = notice ? `<button type="button" class="home-announcement" data-open-announcements aria-label="${esc(`${en ? 'Announcement: ' : '公告：'}${notice.title}`)}"><time datetime="${esc(notice.publishedAt)}">${announcementShortDate(notice)}</time><span>${en ? 'Notice' : '公告'}</span></button>`
      : isSenior() ? `<button type="button" class="home-announcement" data-open-announcements aria-label="${en ? 'Open announcements and publish the first one' : '打开公告并发布第一则'}">${icon('plus')}<span>${en ? 'Notice' : '公告'}</span></button>` : '';
    if (!news) { slot.innerHTML = announcement; return; }
    const { entry, view, mark, shortDate } = news;
    slot.innerHTML = `<a class="home-news" href="#/changelog/${entry.id}" data-i18n-original-attrs="aria-label" aria-label="${esc(`${en ? 'Latest update: ' : '最近更新：'}${shortDate} ${view.title}`)}">${mark ? `<span class="home-news-new" data-i18n-ignore>${en ? 'New' : '新'}</span>` : ''}<time class="home-news-date" datetime="${entry.publishedOn}">${shortDate}</time><span class="home-news-title" data-i18n-ignore>${esc(view.title)}</span>${icon('right')}</a>${announcement}`;
  };
  const askNews = () => {
    if (newsAsked || !platform.available) return;
    newsAsked = true;
    import('./changelog.js').then(async (changelog) => {
      const entry = await changelog.latestNews();
      if (!entry || gone) return;
      news = { entry, mark: changelog.unseen(entry), shortDate: changelog.shortDate(entry.publishedOn), get view() { return changelog.entryView(entry); } };
      showNews();
    }).catch(() => {});
  };
  showNews();
  askNews();
  window.addEventListener('announcementschange', showNews);
  const refreshLocale = () => {
    showNews();
    sing(verseCount, currentVerse);
    if (decks.length) cta.querySelector('[data-home-n]').textContent = translate('看看这 {count} 种', { count: answersOf(decks[current]).length });
  };
  window.addEventListener('localechange', refreshLocale);
  const refreshLinks = () => {
    $$('[data-home-work]', root).forEach((card) => {
      const task = ctx.DATA.tasks.find((t) => t.id === card.dataset.homeTask);
      const allowed = catalogReady() && task?.results.some((r) => r.id === card.dataset.homeWork && ctx.interactive(r));
      if (allowed) { card.href = ctx.viewHref(task, card.dataset.homeWork); card.removeAttribute('aria-disabled'); }
      else { card.removeAttribute('href'); card.setAttribute('aria-disabled', 'true'); }
    });
  };
  // Updating the catalog never replaces the visible hero, its current cards,
  // headline, or motion state. New answers join the next ordinary rotation.
  const updateCatalog = () => {
    const proof = root.querySelector('.home-proof');
    const nextProof = statusMarkup();
    if (nextProof !== lastProof) { proof.innerHTML = nextProof; lastProof = nextProof; }
    if (catalogReady()) {
      const next = decksOf(ctx.DATA.tasks), selectedId = decks[current]?.id;
      if (next.length) {
        const wasEmpty = !decks.length;
        decks = next;
        current = Math.max(0, decks.findIndex((t) => t.id === selectedId));
        const nextTabs = tabsMarkup();
        if (nextTabs !== lastTabs) {
          const left = tabList.scrollLeft, held = tabList.contains(document.activeElement);
          tabList.innerHTML = tabsMarkup(current);
          lastTabs = nextTabs;
          tabList.scrollLeft = left;
          if (held) tabList.children[current]?.focus({ preventScroll: true });
          tabList.children[current]?.style.setProperty('--progress', autoQuestion ? String(Math.min(elapsed / QUESTION, 1)) : '1');
        }
        // The first questions with enough answers fill the hero that opened empty.
        if (wasEmpty) { hero.classList.remove('is-empty'); show(current); }
      }
      const nextStrip = stripMarkup();
      if (nextStrip !== lastStrip) {
        recentSection.querySelector('.home-stream-track').innerHTML = nextStrip;
        lastStrip = nextStrip;
        fitPosters(recentSection);
      }
    }
    root.querySelector('.home-blind').hidden = !platform.available;
    askNews();
    showNews();
    refreshLinks();
    ctx.settleImages();
  };
  const retryTimer = setInterval(() => {
    const button = root.querySelector('.home-connection [data-platform-reconnect]');
    if (!button) return;
    const seconds = Math.max(0, Math.ceil(((platform.connectionError?.retryAt ?? 0) - Date.now()) / 1000));
    button.disabled = platform.connecting || seconds > 0;
    button.textContent = platform.connecting ? '正在连接…' : seconds ? `${seconds} 秒后可重试` : '重新连接';
  }, 1000);

  // A random couplet, not one of the last eight, set in its own typeface.
  // --len is the longer line in characters, which sizes the type.
  const sing = (n, [a, b, source, face]) => {
    currentVerse = [a, b, source, face]; verseCount = n;
    const [pre, post] = b.split('{n}'), count = hanzi(n);
    verse.dataset.face = locale() === 'en' ? '' : face;
    verse.querySelector('h1').innerHTML = locale() === 'en' ? `<span class="home-verse-a">One prompt.</span><span class="home-verse-b"><em>${n}</em> different answers.</span>` : `<span class="home-verse-a">${esc(a)}</span><span class="home-verse-b">${esc(pre)}<em>${count}</em>${esc(post)}<span class="home-stop">。</span></span>`;
    verse.querySelector('.home-cite').setAttribute('data-i18n-ignore', '');
    verse.querySelector('.home-cite').textContent = locale() === 'en' ? 'ArenaGalleri · Compare AI models' : source;
    verse.style.setProperty('--len', String(Math.max([...a].length, [...`${pre}${count}${post}。`].length)));
  };
  // The next couplet fades in once its typeface has loaded (or after 1.2s), so it never flashes in a
  // fallback font. The first one is what the reader came to see, so it waits 0.3s at most.
  const turn = (n) => {
    const opening = !sung.length, next = opening ? OPENING : pick(VERSES, sung);
    sung.push(next);
    if (sung.length > 8) sung.shift();
    const id = ++turning, wait = (ms) => new Promise((done) => setTimeout(done, ms));
    const loaded = Promise.race([typeface(next), wait(opening ? 300 : 1200)]);
    if (opening) {
      sing(n, next);
      const enter = () => { if (id === turning) verse.classList.remove('is-turning'); };
      if (locale() === 'en' || document.fonts.check(`1em "${FACES[next[3]]}"`)) enter();
      else loaded.then(enter);
      return;
    }
    verse.classList.add('is-turning');
    Promise.all([loaded, wait(reducedMotion() || !verse.dataset.face ? 0 : SWAP)]).then(() => {
      if (id !== turning) return;
      sing(n, next);
      // The old couplet left upward, so the new one rises from below.
      verse.classList.add('is-entering');
      verse.classList.remove('is-turning');
      void verse.offsetWidth;
      verse.classList.remove('is-entering');
    });
  };

  // One motion language for both changes: a card leaves by sliding down past the front of the stack,
  // and cards arrive from behind it. Every move starts where the card is now, so an interrupted one carries on.
  const slot = (k) => {
    const at = Math.min(k, SLOTS.length - 1);
    return { transform: SLOTS[at], filter: at ? `brightness(${1 - at * 0.12})` : 'brightness(1)', opacity: '1' };
  };
  const now = (card) => {
    const { transform, filter, opacity } = getComputedStyle(card);
    card.getAnimations().forEach((a) => a.cancel());
    return { transform, filter, opacity };
  };
  const place = () => cards.forEach((card, k) => {
    Object.assign(card.style, slot(k));
    card.style.zIndex = String(SLOTS.length - k);
    card.tabIndex = k ? -1 : 0;
    card.toggleAttribute('data-front', !k);
    card.toggleAttribute('data-media-warm', k === 1);
  });
  const show = (i) => {
    current = i; elapsed = 0; sinceShuffle = 0;
    const t = decks[i], works = answersOf(t);
    $$('[data-home-tab]', root).forEach((tab, k) => {
      tab.setAttribute('aria-selected', String(k === i));
      tab.tabIndex = k === i ? 0 : -1;
      tab.style.setProperty('--progress', k === i && autoQuestion ? '0' : '1');
    });
    // The headline and the number in the button follow the question in the deck.
    turn(works.length);
    cta.querySelector('[data-home-n]').textContent = translate('看看这 {count} 种', { count: works.length });
    cta.hidden = false;
    cta.href = ctx.taskHref(t);
    const old = cards, id = ++dealt, motion = !reducedMotion() && old.length > 0;
    const selected = tabList.children[i];
    tabList.scrollTo({ left: selected.offsetLeft - tabList.offsetLeft - 24, behavior: motion ? 'smooth' : 'auto' });
    // The old deck leaves front card first, above the new one; the slip changes as the couplet does.
    old.forEach((card, k) => {
      if (!motion) return card.remove();
      const z = String(20 - k);
      card.removeAttribute('data-front');
      card.animate([{ ...now(card), zIndex: z }, { transform: OUT, filter: 'brightness(1)', opacity: '0', zIndex: z }],
        { duration: LEAVE, delay: k * 60, easing: EXIT, fill: 'forwards' }).finished.then(() => card.remove(), () => {});
    });
    slip.classList.toggle('is-turning', motion);
    const relabel = () => {
      if (id !== dealt) return;
      slip.href = ctx.taskHref(t);
      slip.querySelector('b').textContent = t.title;
      slip.querySelector('.home-slip-text').textContent = promptLine(t);
      slip.classList.remove('is-turning');
    };
    if (motion) setTimeout(relabel, SWAP);
    else relabel();
    // The new deck rises from behind, back cards first, so the front card is the last to settle. The
    // deck a visit opens on is already in place: the page itself is arriving.
    const fresh = document.createElement('template');
    fresh.innerHTML = works.slice(0, SLOTS.length).map((w, k) => windowCard(t, w, '', k === 0)).join('');
    cards = [...fresh.content.children];
    deck.append(...cards);
    cards.forEach(fitPosters);
    place();
    if (motion) cards.forEach((card, k) => card.animate([{ transform: BEHIND, filter: 'brightness(.4)', opacity: '0' }, slot(k)],
      { duration: MOVE, delay: 180 + (cards.length - 1 - k) * 90, easing: EASE, fill: 'backwards' }));
  };
  // The front card slides down past the stack while the rest step forward, then tucks in at the back.
  const tuck = (moving) => {
    const start = new Map(cards.map((card) => [card, now(card)]));
    cards = [...cards.slice(moving.length), ...moving];
    sinceShuffle = 0;
    place();
    if (reducedMotion()) return;
    cards.forEach((card, k) => {
      const m = moving.indexOf(card), to = slot(k);
      if (m < 0) return card.animate([start.get(card), to], { duration: MOVE, delay: 120, easing: EASE, fill: 'backwards' });
      const z = String(10 - m), down = { transform: OUT, filter: 'brightness(1)', opacity: '1' };
      card.animate([
        { ...start.get(card), zIndex: z, easing: EASE },
        { ...down, zIndex: z, offset: .42 },
        { ...down, zIndex: '0', offset: .421, easing: EASE },
        { ...to, zIndex: '0' },
      ], { duration: MOVE + 500, delay: m * 90, fill: 'backwards' });
    });
  };
  const bringToFront = (card) => {
    const at = cards.indexOf(card);
    if (at > 0) tuck(cards.slice(0, at));
  };
  const setPlaying = (on) => {
    playing = on;
    autoplay.setAttribute('aria-pressed', String(!on));
    autoplay.innerHTML = on ? '暂停轮播 <span aria-hidden="true">Ⅱ</span>' : '继续轮播 <span aria-hidden="true">▷</span>';
  };

  // Cards shuffle and a random other question comes up on its own, pausing while the pointer or focus is on the hero.
  const TICK = 100;
  const timer = setInterval(() => {
    if (!decks.length || carousel.index() !== 0 || !playing || hovering || !heroVisible || document.visibilityState !== 'visible') return;
    sinceShuffle += TICK;
    if (autoQuestion) {
      elapsed += TICK;
      root.querySelector('[data-home-tab][aria-selected="true"]')?.style.setProperty('--progress', String(Math.min(elapsed / QUESTION, 1)));
      if (elapsed >= QUESTION) return show(decks.length > 1 ? pick([...decks.keys()], [current]) : current);
    }
    // No shuffle just before the question changes, so the two never overlap.
    const soon = autoQuestion && QUESTION - elapsed < SHUFFLE / 2;
    if (sinceShuffle >= SHUFFLE && cards.length > 1 && !soon) tuck([cards[0]]);
  }, TICK);
  const stage = root.querySelector('.home-stage');
  stage.addEventListener('pointerenter', () => { hovering = true; });
  stage.addEventListener('pointerleave', () => { hovering = false; });
  hero.addEventListener('focusin', () => { hovering = true; });
  hero.addEventListener('focusout', () => { hovering = false; });

  // The scroll cue on the fold fades once the page has moved; its click glides to the next section.
  const cue = root.querySelector('.home-scroll');
  const onScroll = () => {
    cue.classList.toggle('is-gone', scrollY > 60);
  };
  addEventListener('scroll', onScroll, { passive: true });

  // Keep only the visible strip and the hero moving. Deferred images enter the small viewport
  // margin as the strip moves; the second hero card is the only image warmed for the next turn.
  const recentSection = root.querySelector('.home-recent');
  let heroVisible = true, recentVisible = false;
  const syncMotion = () => { recentSection.querySelector('.home-stream-track').style.animationPlayState = document.hidden || !recentVisible ? 'paused' : ''; };
  const near = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.target === heroShell) heroVisible = entry.isIntersecting;
      else recentVisible = entry.isIntersecting;
    }
    syncMotion();
  });
  near.observe(heroShell); near.observe(recentSection);
  document.addEventListener('visibilitychange', syncMotion);


  root.onclick = (event) => {
    if (event.target.closest('[data-scroll-next]')) {
      event.preventDefault();
      root.querySelector('.home-recent').scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth' });
      return;
    }
    const back = event.target.closest('.home-deck .home-window:not([data-front])');
    if (back) { event.preventDefault(); bringToFront(back); return; }
    const tab = event.target.closest('[data-home-tab]');
    if (tab) { autoQuestion = false; show(+tab.dataset.homeTab); return; }
    if (event.target.closest('[data-autoplay]')) { setPlaying(!playing); return; }
    const button = event.target.closest('[data-motion]');
    if (!button) return;
    const paused = button.getAttribute('aria-pressed') !== 'true';
    button.setAttribute('aria-pressed', String(paused));
    button.innerHTML = paused ? '继续流动 <span aria-hidden="true">▷</span>' : '暂停流动 <span aria-hidden="true">Ⅱ</span>';
    root.querySelector('.home-recent').classList.toggle('is-paused', paused);
  };
  root.querySelector('.home-tabs').onkeydown = (event) => {
    const tabs = $$('[data-home-tab]', root), at = tabs.indexOf(document.activeElement);
    const next = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[event.key];
    if (at < 0 || next === undefined) return;
    event.preventDefault();
    const i = (next + tabs.length) % tabs.length;
    autoQuestion = false; show(i); tabs[i].focus();
  };
  if (reducedMotion()) setPlaying(false);
  // Each visit opens on a different question.
  if (decks.length) show(pick([...decks.keys()]));
  else hero.classList.add('is-empty');
  setPageTitle([ctx.DATA.title, ctx.DATA.subtitle]);
  return {
    home: true,
    onPlatformChange: updateCatalog,
    destroy() {
      clearInterval(timer);
      clearInterval(retryTimer);
      carousel.destroy();
      gone = true;
      window.removeEventListener('localechange', refreshLocale);
      window.removeEventListener('announcementschange', showNews);
      removeEventListener('scroll', onScroll);
      near.disconnect();
      document.removeEventListener('visibilitychange', syncMotion);
    },
  };
}
