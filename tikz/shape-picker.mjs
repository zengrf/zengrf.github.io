import { button, el } from './dom.mjs';
import { presetById, presetPath, shapePresets } from './shape-presets.mjs';

const svgNS = 'http://www.w3.org/2000/svg';
const categories = [...new Set(shapePresets.map((shape) => shape.group))];

export function shapeThumbnail(id) {
  const shape = presetById(id);
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '-36 -25 72 50');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.classList.add('shape-thumbnail');
  if (!shape) return svg;
  const width = Math.min(61, 39 * shape.aspect);
  const height = width / shape.aspect;
  const path = document.createElementNS(svgNS, 'path');
  path.setAttribute('d', presetPath(id, -width / 2, -height / 2, width / 2, height / 2));
  path.setAttribute('transform', 'scale(1,-1)');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.5');
  path.setAttribute('stroke-linejoin', 'round');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('vector-effect', 'non-scaling-stroke');
  path.setAttribute('fill-rule', 'evenodd');
  svg.append(path);
  return svg;
}

export function openShapePicker({
  trigger,
  active,
  onChoose,
  onSurfacePlot,
  hint = 'Choose a shape, then click or drag on the canvas.',
}) {
  const existing = document.querySelector('#shape-picker[open]');
  if (existing) return existing;
  const previousFocus = document.activeElement;
  const dialog = el('dialog', {
    id: 'shape-picker',
    class: 'studio-dialog shape-picker',
    'aria-labelledby': 'shape-picker-title',
  });
  const close = button('Close', () => finish(), { 'aria-label': 'Close shapes' });
  const heading = el(
    'header',
    { class: 'shape-heading' },
    el('h2', { id: 'shape-picker-title' }, 'Shapes'),
    close,
  );
  const search = el('input', {
    type: 'search',
    placeholder: 'Search shapes',
    'aria-label': 'Search shapes',
    spellcheck: 'false',
    autocomplete: 'off',
    enterkeyhint: 'go',
  });
  const categorySelect = el('select', { 'aria-label': 'Shape category' });
  const sidebar = el('div', { class: 'shape-categories', role: 'group', 'aria-label': 'Shape categories' });
  const results = el('div', { class: 'shape-results' });
  const status = el('span', { class: 'sr-only', role: 'status' });
  const mobile = matchMedia('(max-width: 640px)');
  let category = '',
    finished = false,
    buttons = [];

  function position() {
    const viewport = window.visualViewport;
    const height = viewport?.height ?? window.innerHeight;
    const width = viewport?.width ?? window.innerWidth;
    const obscured = Math.max(0, window.innerHeight - (viewport?.offsetTop || 0) - height);
    const gap = mobile.matches ? 0 : 12;
    const anchor = trigger?.getClientRects().length ? trigger.getBoundingClientRect() : null;
    const left = mobile.matches ? 0 : Math.max(gap, Math.min(anchor?.right + 7 || gap, width - 690 - gap));
    dialog.style.left = (viewport?.offsetLeft || 0) + left + 'px';
    dialog.style.bottom = obscured + gap + 'px';
    dialog.style.width = Math.min(mobile.matches ? width : 690, width - 2 * gap) + 'px';
    dialog.style.height = Math.min(540, height - 2 * gap, Math.max(280, height * 0.73)) + 'px';
  }

  function cleanup() {
    if (finished) return;
    finished = true;
    window.removeEventListener('resize', position);
    window.visualViewport?.removeEventListener('resize', position);
    window.visualViewport?.removeEventListener('scroll', position);
    dialog.remove();
    trigger?.setAttribute('aria-expanded', 'false');
    const id = dialog.returnValue;
    if (id === 'plot-surface' && onSurfacePlot) onSurfacePlot();
    else if (presetById(id)) onChoose(id);
    else {
      const restore = [
        previousFocus,
        trigger,
        document.querySelector('.plot-host:not([hidden]) [role="application"]'),
        document.querySelector('.compiled-board:not([hidden]) .compiled-tools button'),
        document.querySelector('#canvas'),
        document.querySelector('[data-action="actions"]'),
      ].find(
        (node) =>
          node &&
          node !== document.body &&
          !node.disabled &&
          node.isConnected &&
          node.getClientRects().length,
      );
      restore?.focus({ preventScroll: true });
    }
  }

  function finish(id = '') {
    if (!dialog.open) return;
    dialog.close(id);
    cleanup();
  }

  function setCategory(next) {
    category = next;
    categorySelect.value = next;
    for (const tab of sidebar.children) {
      const selected = tab.dataset.category === next;
      tab.setAttribute('aria-pressed', String(selected));
      tab.tabIndex = selected ? 0 : -1;
    }
    render();
  }

  for (const key of ['', ...categories]) {
    const label = key || 'All shapes';
    categorySelect.append(el('option', { value: key }, label));
    const categoryButton = button(label, () => setCategory(key));
    categoryButton.dataset.category = key;
    sidebar.append(categoryButton);
  }
  categorySelect.onchange = () => setCategory(categorySelect.value);
  sidebar.onkeydown = (event) => {
    const tabs = [...sidebar.children];
    const i = tabs.indexOf(event.target);
    if (i < 0) return;
    const next = {
      ArrowDown: Math.min(i + 1, tabs.length - 1),
      ArrowUp: Math.max(0, i - 1),
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const tab = tabs[next];
    setCategory(tab.dataset.category);
    tab.focus();
  };

  function focusTile(tile) {
    if (!tile) return;
    for (const b of buttons) b.tabIndex = b === tile ? 0 : -1;
    tile.focus({ preventScroll: true });
    tile.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function render() {
    const terms = search.value
      .toLowerCase()
      .trim()
      .split(/[\s-]+/)
      .filter(Boolean);
    const matches = shapePresets.filter((shape) => {
      if (category && shape.group !== category) return false;
      const text = [shape.label, shape.id, shape.group, shape.keywords || '']
        .join(' ')
        .toLowerCase()
        .replaceAll('-', ' ');
      return terms.every((word) => text.includes(word));
    });
    const content = document.createDocumentFragment();
    buttons = [];
    for (const group of categories) {
      const shapes = matches.filter((shape) => shape.group === group);
      if (!shapes.length) continue;
      const section = el('section', { 'aria-label': group });
      if (!category) section.append(el('h3', {}, group));
      const grid = el('div', { class: 'shape-grid' });
      for (const shape of shapes) {
        const tile = button('', () => finish(shape.id), {
          class: 'shape-tile',
          title: shape.label,
          'aria-pressed': String(shape.id === active),
          tabindex: '-1',
        });
        tile.dataset.preset = shape.id;
        tile.append(shapeThumbnail(shape.id), el('span', {}, shape.label));
        grid.append(tile);
        buttons.push(tile);
      }
      section.append(grid);
      content.append(section);
    }
    if (buttons.length) (buttons.find((b) => b.dataset.preset === active) || buttons[0]).tabIndex = 0;
    else
      content.append(
        el(
          'div',
          { class: 'shape-empty' },
          el('p', {}, 'No matching shapes.'),
          button('Clear filters', () => {
            search.value = '';
            setCategory('');
            search.focus();
          }),
        ),
      );
    results.replaceChildren(content);
    results.scrollTop = 0;
    status.textContent = matches.length === 1 ? '1 shape' : matches.length + ' shapes';
  }

  results.onfocusin = (event) => {
    const tile = event.target.closest('.shape-tile');
    if (tile) for (const b of buttons) b.tabIndex = b === tile ? 0 : -1;
  };

  results.onkeydown = (event) => {
    const i = buttons.indexOf(event.target);
    if (i < 0) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      finish(buttons[i].dataset.preset);
      return;
    }
    let next;
    if (event.key === 'Home') next = buttons[0];
    else if (event.key === 'End') next = buttons.at(-1);
    else if (event.key === 'ArrowLeft') next = buttons[Math.max(0, i - 1)];
    else if (event.key === 'ArrowRight') next = buttons[Math.min(i + 1, buttons.length - 1)];
    else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      const current = buttons[i].getBoundingClientRect();
      const sign = event.key === 'ArrowDown' ? 1 : -1;
      // Measure the visible columns; headings and wrapped labels can change row heights.
      let rowDistance = Infinity,
        columnDistance = Infinity;
      for (const tile of buttons) {
        const rect = tile.getBoundingClientRect();
        const y = sign * (rect.top - current.top),
          x = Math.abs(rect.left - current.left);
        if (y > 1 && (y < rowDistance - 1 || (Math.abs(y - rowDistance) < 1 && x < columnDistance))) {
          next = tile;
          rowDistance = y;
          columnDistance = x;
        }
      }
      if (!next && sign < 0) search.focus();
    } else return;
    event.preventDefault();
    focusTile(next);
  };
  search.oninput = render;
  search.onkeydown = (event) => {
    if (event.isComposing || !buttons.length) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusTile(buttons[0]);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      finish(buttons[0].dataset.preset);
    }
  };

  let drag;
  heading.onpointerdown = (event) => {
    if (!mobile.matches || event.pointerType !== 'touch' || event.target.closest('button')) return;
    drag = { id: event.pointerId, start: event.clientY };
    heading.setPointerCapture(event.pointerId);
  };
  heading.onpointermove = (event) => {
    if (drag?.id === event.pointerId)
      dialog.style.transform = 'translateY(' + Math.max(0, event.clientY - drag.start) + 'px)';
  };
  heading.onpointerup = (event) => {
    if (drag?.id !== event.pointerId) return;
    if (event.clientY - drag.start > 64) finish();
    drag = undefined;
    dialog.style.transform = '';
  };
  heading.onpointercancel = () => {
    drag = undefined;
    dialog.style.transform = '';
  };
  const outside = (event) => {
    if (event.target !== dialog) return false;
    const r = dialog.getBoundingClientRect();
    return (
      event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom
    );
  };
  let backdropPress = false;
  dialog.addEventListener('pointerdown', (event) => {
    backdropPress = outside(event);
  });
  dialog.addEventListener('click', (event) => {
    if (backdropPress && outside(event)) finish();
  });
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    finish();
  });
  dialog.addEventListener('close', cleanup, { once: true });

  dialog.append(
    heading,
    el('div', { class: 'shape-filters' }, search, categorySelect),
    el('div', { class: 'shape-browser' }, sidebar, results),
    el(
      'div',
      { class: 'shape-footer' },
      el('p', { class: 'shape-hint' }, hint),
      onSurfacePlot
        ? button('Plot a surface…', () => finish('plot-surface'), { class: 'shape-surface-action' })
        : null,
    ),
    status,
  );
  setCategory('');
  document.body.append(dialog);
  trigger?.setAttribute('aria-controls', dialog.id);
  trigger?.setAttribute('aria-expanded', 'true');
  position();
  window.addEventListener('resize', position);
  window.visualViewport?.addEventListener('resize', position);
  window.visualViewport?.addEventListener('scroll', position);
  dialog.showModal();
  if (active) buttons.find((tile) => tile.dataset.preset === active)?.scrollIntoView({ block: 'nearest' });
  if (!mobile.matches) search.focus({ preventScroll: true });
  else close.focus({ preventScroll: true });
  return dialog;
}
