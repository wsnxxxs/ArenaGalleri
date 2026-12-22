import { languageButton } from './i18n.js';
import { $, backdropClick, esc, icon, LOGO } from './ui.js';
import { authMascot, bindAuthMascot } from './auth-mascot.js';

let nextTitle = 0;

const authBrand = `<aside class="auth-brand" aria-hidden="true">
  <div class="auth-brand-name">${LOGO}<span>亿模亿样</span></div>
  <p class="auth-brand-copy"><span>同一份提示词，</span><span>看见不同的答案。</span></p>
</aside>`;

// Keep authentication outside the native top layer so password-manager menus can work.
export function openAuthDialog({ title, body, className = '', onClose }) {
  const returnFocus = document.activeElement;
  const overlay = document.createElement('div');
  overlay.className = 'auth-overlay';
  const panel = document.createElement('div');
  const titleId = `auth-dialog-title-${++nextTitle}`;
  panel.className = `sheet ${className}`;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', titleId);
  panel.tabIndex = -1;
  const content = `<div class="sheet-in">
    <header class="sheet-head"><h2 id="${titleId}">${esc(title)}</h2><button class="icon-btn" type="button" data-sheet-close aria-label="关闭">${icon('close')}</button></header>
    <div class="sheet-body">${body}</div>
    ${languageButton()}
  </div>`;
  panel.innerHTML = panel.classList.contains('auth-entry')
    ? `${authMascot}<div class="auth-entry-scroll">${authBrand}${content}</div>` : content;
  const previous = [...document.querySelectorAll('.auth-overlay')].at(-1);
  // Only our own page and previous sheet become inert; extension nodes stay interactive.
  const background = [$('#app'), $('#lightbox'), previous].filter(Boolean)
    .map((el) => ({ el, inert: el.inert }));
  background.forEach(({ el }) => { el.inert = true; });
  overlay.append(panel);
  document.body.append(overlay);
  bindAuthMascot(panel);
  const isTop = () => [...document.querySelectorAll('.auth-overlay')].at(-1) === overlay;
  const close = () => {
    if (!panel.isConnected || !isTop()) return;
    overlay.remove();
    background.forEach(({ el, inert }) => { el.inert = inert; });
    panel.dispatchEvent(new Event('close'));
    // Signing in redraws the page, now or once the account is read: without its opener the focus goes to
    // the account control.
    let held = returnFocus?.isConnected && returnFocus !== document.body ? returnFocus : $('[data-account] :is(a, button)');
    held?.focus({ preventScroll: true });
    const redraws = new MutationObserver(() => {
      if (held?.isConnected || document.activeElement !== document.body) return;
      held = $('[data-account] :is(a, button)');
      held?.focus({ preventScroll: true });
    });
    redraws.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => redraws.disconnect(), 5000);
    onClose?.();
  };
  const fromBackdrop = backdropClick(overlay);
  overlay.addEventListener('click', (event) => {
    if (fromBackdrop(event) || event.target.closest('[data-sheet-close]')) close();
  });
  panel.addEventListener('keydown', (event) => {
    if (!isTop()) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === 'Tab') {
      const focusable = [...panel.querySelectorAll('button, input, select, textarea, a[href], iframe, [tabindex]')]
        .filter((el) => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length);
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || (event.shiftKey && (document.activeElement === first || document.activeElement === panel))
        || (!event.shiftKey && document.activeElement === last)) {
        event.preventDefault();
        (event.shiftKey ? last ?? panel : first ?? panel).focus();
      }
    }
  });
  panel.focus();
  return { el: panel, close, setTitle: (text) => { $('.sheet-head h2', panel).textContent = text; } };
}
