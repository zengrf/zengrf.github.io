import { button, el } from './dom.mjs';

let dismissCurrent;
export function openViewportMenu(board, point, entries) {
  dismissCurrent?.(false);
  const menu = el('div', { class: 'viewport-menu', role: 'menu', 'aria-label': 'Canvas actions' });
  const controller = new AbortController();
  const { signal } = controller;
  function dismiss(restoreFocus = true) {
    controller.abort();
    menu.remove();
    if (dismissCurrent === dismiss) dismissCurrent = undefined;
    if (restoreFocus && board.isConnected) board.focus({ preventScroll: true });
  }
  const buttons = entries.map(([label, run]) =>
    button(
      label,
      () => {
        dismiss();
        run();
      },
      { role: 'menuitem', tabindex: -1 },
    ),
  );
  if (!buttons.length) return;
  dismissCurrent = dismiss;
  menu.append(...buttons);
  (board.closest('dialog[open]') || document.body).append(menu);
  const { width, height } = menu.getBoundingClientRect();
  const viewport = window.visualViewport;
  const left = viewport?.offsetLeft || 0,
    top = viewport?.offsetTop || 0;
  menu.style.left =
    Math.max(left + 4, Math.min(point.x, left + (viewport?.width || innerWidth) - width - 4)) + 'px';
  menu.style.top =
    Math.max(top + 4, Math.min(point.y, top + (viewport?.height || innerHeight) - height - 4)) + 'px';
  buttons[0].focus({ preventScroll: true });
  menu.onkeydown = (e) => {
    const i = buttons.indexOf(document.activeElement);
    if (e.key === 'Escape') dismiss();
    else if (e.key === 'Tab') {
      dismiss();
      return;
    } else if (['Home', 'End', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
      const n = buttons.length;
      const next =
        e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : (i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
      buttons[next].focus({ preventScroll: true });
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!menu.contains(e.target)) dismiss(false);
    },
    { capture: true, signal },
  );
  document.addEventListener(
    'focusin',
    (e) => {
      if (!menu.contains(e.target)) dismiss(false);
    },
    { signal },
  );
  window.addEventListener('blur', () => dismiss(false), { signal });
  window.addEventListener('resize', () => dismiss(false), { signal });
}
