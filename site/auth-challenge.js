import { loadTurnstile, mountTurnstile } from './turnstile.js';

export const AUTH_CHALLENGE_FIELD = `<div class="auth-turnstile" hidden></div>
  <p class="auth-turnstile-status" role="status"></p>
  <button type="button" class="link auth-turnstile-retry" data-turnstile-retry hidden>重新验证</button>`;

const LOAD_FAILED = '人机验证加载失败，请检查网络后重试。';

export function authChallenge(sheet, form, readConfig) {
  const host = form.querySelector('.auth-turnstile');
  const status = form.querySelector('.auth-turnstile-status');
  const button = form.querySelector('[data-turnstile-retry]');
  let widget;
  let pending;
  let generation = 0;
  let timer;

  const show = (message, retry) => {
    status.textContent = message;
    button.hidden = !retry;
    button.disabled = false;
  };
  function retry() {
    const attempt = ++generation;
    const current = () => attempt === generation && sheet.el.isConnected;
    clearTimeout(timer);
    widget?.remove();
    widget = undefined;
    host.hidden = true;
    status.textContent = '正在加载人机验证…';
    button.disabled = true;
    pending = (async () => {
      const { siteKey } = await readConfig();
      if (!current()) return undefined;
      if (siteKey === null) { show('', false); return null; }
      if (typeof siteKey !== 'string' || !siteKey) throw new Error(LOAD_FAILED);
      await loadTurnstile();
      if (!current()) return undefined;
      host.hidden = false;
      const update = (message) => {
        if (!current()) return;
        clearTimeout(timer);
        if (widget.token) { show('', false); return; }
        show(message || '正在进行人机验证…', true);
        if (!message) timer = setTimeout(() => {
          if (current() && !widget.token) show('验证等待时间较长，可以继续等待或重新验证。', true);
        }, 20000);
      };
      // A widget may call back during render. Read its current token after mounting finishes.
      const mounted = mountTurnstile(host, siteKey, (message) => queueMicrotask(() => {
        if (current() && widget === mounted) update(message);
      }));
      widget = mounted;
      update('');
      return {
        get token() { return mounted.token; },
        reset() {
          if (!current()) return;
          try { mounted.reset(); update(''); }
          catch { update(LOAD_FAILED); }
        },
      };
    })().catch(() => {
      if (current()) { host.hidden = true; show(LOAD_FAILED, true); }
      return undefined;
    });
  }
  button.addEventListener('click', retry);
  sheet.el.addEventListener('close', () => {
    generation++;
    clearTimeout(timer);
    widget?.remove();
    pending = undefined;
  });
  retry();
  return {
    retry,
    async getWidget() {
      // null explicitly disables the gate; missing/stale/unavailable means do not submit.
      const request = pending;
      const result = await request;
      return request === pending && sheet.el.isConnected ? result : undefined;
    },
  };
}
