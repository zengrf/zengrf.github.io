import { button, el, field, modal } from './dom.mjs';
import { surfacePresets, surfaceDefaults, surfaceScene } from './surface-model.mjs';
import { attachViewportGestures, isMacPlatform } from './viewport-gestures.mjs';
import { openViewportMenu } from './viewport-menu.mjs';

const ns = 'http://www.w3.org/2000/svg';
const byId = new Map(surfacePresets.map((p) => [p.id, p]));
const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
const angle = (x) => ((((Math.round(x) + 180) % 360) + 360) % 360) - 180;
let sequence = 0;
function svg(tag, attrs) {
  const node = document.createElementNS(ns, tag);
  for (const [key, value] of Object.entries(attrs))
    if (value !== undefined && value !== null) node.setAttribute(key, String(value));
  return node;
}
function renderSurface(board, model, arrowId, interactive) {
  const scene = surfaceScene(model, { interactive });
  if (!scene.paths.some((p) => p.kind !== 'axis' && p.points?.length > 1))
    throw new Error('No surface is visible in this domain.');
  const b = scene.bounds,
    w = Math.max(0.1, b.right - b.left),
    h = Math.max(0.1, b.top - b.bottom);
  const dim = Math.max(w, h),
    margin = dim * 0.11;
  const defs = svg('defs', {}),
    marker = svg('marker', {
      id: arrowId,
      viewBox: '0 0 8 8',
      refX: 7,
      refY: 4,
      markerWidth: 6,
      markerHeight: 6,
      orient: 'auto',
    });
  marker.append(svg('path', { d: 'M0,1 L7,4 L0,7', fill: 'none', stroke: '#685d50', 'stroke-width': 1.1 }));
  defs.append(marker);
  const grid = svg('g', {
    transform: 'scale(1,-1)',
    fill: 'none',
    'stroke-linejoin': 'round',
    'stroke-linecap': 'round',
  });
  for (const p of scene.paths) {
    grid.append(
      svg('path', {
        d: p.d,
        stroke: p.ink,
        'stroke-width': p.width ?? 1,
        'stroke-dasharray': p.dash || undefined,
        'vector-effect': 'non-scaling-stroke',
        'marker-end': p.kind === 'axis' ? 'url(#' + arrowId + ')' : undefined,
        'data-family': p.kind,
      }),
    );
  }
  const labels = svg('g', {
    fill: '#453c31',
    'font-family': 'Georgia,serif',
    'font-style': 'italic',
    'font-size': dim * 0.042,
    'text-anchor': 'middle',
    'dominant-baseline': 'central',
  });
  for (const a of scene.axes) {
    const text = svg('text', { x: a.x, y: -a.y });
    text.textContent = a.label;
    labels.append(text);
  }
  board.replaceChildren(defs, grid, labels);
  return { x: b.left + w / 2, y: -b.top + h / 2, w: w + 2 * margin, h: h + 2 * margin };
}

// The same controls edit a live native figure or an uncommitted insertion draft.
export function mountSurfaceWorkspace(
  host,
  { model: initial, onChange, onClose, onSource, embedding = false },
) {
  let model = { ...initial },
    lastGood = { ...initial },
    saved = { ...initial },
    frame = 0,
    drag = null,
    pinch = null,
    twist = null,
    spaceDown = false,
    fitBox;
  const viewport = { zoom: 1, dx: 0, dy: 0 };
  const touches = new Map();
  const arrowId = 'surface-axis-' + ++sequence;
  const main = el('section', { class: 'surface-workspace', 'aria-label': 'Surface plot editor' });
  const select = el(
    'select',
    { 'aria-label': 'Surface family' },
    ...surfacePresets.map((s) => el('option', { value: s.id }, s.label)),
  );
  const header = el('div', { class: 'surface-bar' }, select);
  if (!embedding)
    header.append(
      button('Source', onSource),
      button('Done', () => {
        if (validate()) onClose();
      }),
    );
  const board = svg('svg', {
    class: 'surface-board',
    role: 'application',
    tabindex: 0,
    'aria-label': 'Surface plot canvas',
    'aria-description':
      'Drag or use arrow keys to orbit. Scroll or Space-drag to pan. Pinch to zoom. Press F to fit.',
  });
  const eq = el('output', { class: 'surface-equation', 'aria-label': 'Surface equation' });
  const error = el('p', { class: 'surface-error', role: 'alert', hidden: true });
  const view = el('div', { class: 'surface-view' }, board, eq);
  const parameters = el('div', { class: 'surface-parameters' });
  const settings = el('div', { class: 'surface-settings' });
  const form = el('div', { class: 'surface-form' }, error, parameters, settings);
  main.append(header, el('div', { class: 'surface-body' }, view, form));
  host.replaceChildren(main);
  function problem(err) {
    error.hidden = !err;
    error.textContent = err?.message || '';
  }
  function applyViewport() {
    if (!fitBox) return;
    const w = fitBox.w / viewport.zoom,
      h = fitBox.h / viewport.zoom;
    board.setAttribute(
      'viewBox',
      [fitBox.x + viewport.dx * fitBox.w - w / 2, fitBox.y + viewport.dy * fitBox.h - h / 2, w, h].join(' '),
    );
  }
  function pan(dx, dy) {
    const matrix = board.getScreenCTM();
    if (!fitBox || !matrix) return;
    const vector = new DOMPoint(dx, dy, 0, 0).matrixTransform(matrix.inverse());
    viewport.dx -= vector.x / fitBox.w;
    viewport.dy -= vector.y / fitBox.h;
    applyViewport();
  }
  function zoom(factor, center) {
    const matrix = board.getScreenCTM();
    if (!fitBox || !matrix) return;
    const next = clamp(viewport.zoom * factor, 0.125, 32),
      ratio = 1 - viewport.zoom / next,
      anchor = new DOMPoint(center.x, center.y).matrixTransform(matrix.inverse());
    viewport.dx += ((anchor.x - fitBox.x) / fitBox.w - viewport.dx) * ratio;
    viewport.dy += ((anchor.y - fitBox.y) / fitBox.h - viewport.dy) * ratio;
    viewport.zoom = next;
    applyViewport();
  }
  function viewAction(command) {
    if (['fit', 'fit-selection', 'actual-size'].includes(command)) {
      Object.assign(viewport, { zoom: 1, dx: 0, dy: 0 });
      applyViewport();
    } else if (command === 'zoom-in' || command === 'zoom-out') {
      const rect = board.getBoundingClientRect();
      zoom(command === 'zoom-in' ? 1.25 : 0.8, { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
    } else return false;
    return true;
  }
  function paint(interactive = false) {
    try {
      fitBox = renderSurface(board, model, arrowId, interactive);
      applyViewport();
      lastGood = { ...model };
      eq.textContent = model.id === 'custom-graph' ? 'z = ' + model.expression : byId.get(model.id).equation;
      problem(null);
      return true;
    } catch (err) {
      problem(err);
      return false;
    }
  }
  function schedule() {
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        paint(drag?.kind === 'orbit' || twist !== null);
      });
  }
  function commit() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    if (!paint()) return false;
    if (onChange && JSON.stringify(saved) !== JSON.stringify(model)) {
      try {
        const result = onChange({ ...model });
        saved = { ...(result || model) };
      } catch (err) {
        problem(err);
        return false;
      }
    }
    return true;
  }
  function number(key, label, min, max) {
    const input = el('input', {
      type: 'number',
      value: model[key],
      min,
      max,
      step: 'any',
      inputmode: 'decimal',
      'aria-label': label,
    });
    function read() {
      const n = input.valueAsNumber;
      if (input.value === '' || !Number.isFinite(n) || n < min || n > max) {
        input.setCustomValidity('Enter a value from ' + min + ' to ' + max + '.');
        return false;
      }
      input.setCustomValidity('');
      model = { ...model, [key]: n };
      return true;
    }
    input.oninput = () => {
      if (read()) schedule();
    };
    input.onchange = () => {
      if (read()) commit();
      else input.reportValidity();
    };
    return field(label, input);
  }
  const ranges = new Map();
  function range(key, label, min, max, suffix = '') {
    const input = el('input', { type: 'range', min, max, step: 1, value: model[key], 'aria-label': label });
    const out = el('output', {}, model[key] + suffix);
    const node = el('label', { class: 'surface-range' }, el('span', {}, label), out, input);
    ranges.set(key, () => {
      input.value = model[key];
      out.textContent = model[key] + suffix;
    });
    input.oninput = () => {
      model = { ...model, [key]: input.valueAsNumber };
      out.textContent = model[key] + suffix;
      schedule();
    };
    input.onchange = commit;
    return node;
  }
  function controls() {
    select.value = model.id;
    const family = byId.get(model.id);
    const fields = [];
    if (model.id === 'custom-graph') {
      const expression = el('input', {
        type: 'text',
        value: model.expression,
        spellcheck: false,
        'aria-label': 'Height z = f(x,y)',
      });
      expression.oninput = () => {
        model = { ...model, expression: expression.value };
        schedule();
      };
      expression.onchange = commit;
      fields.push(field('Height z = f(x,y)', expression));
    }
    for (const v of family.controls || []) fields.push(number(v.key, v.label, v.min, v.max));
    parameters.replaceChildren(...fields);
    const axes = el('input', { type: 'checkbox', checked: model.axes, 'aria-label': 'Show coordinate axes' });
    axes.onchange = () => {
      model = { ...model, axes: axes.checked };
      commit();
    };
    ranges.clear();
    settings.replaceChildren(
      range('azimuth', 'Azimuth', -180, 180, '°'),
      range('elevation', 'Elevation', -89, 89, '°'),
      range('grid', 'Grid density', 3, 16),
      el('label', { class: 'surface-axes' }, axes, 'Coordinate axes'),
      el(
        'div',
        { class: 'surface-view-actions' },
        button('Fit view', () => viewAction('fit'), {
          title: 'Center the current surface and fit it to the canvas',
        }),
        button('Reset view', resetView, { title: 'Restore the default orientation and fit the surface' }),
      ),
    );
  }
  function syncView() {
    for (const sync of ranges.values()) sync();
  }
  function resetView() {
    const defaults = surfaceDefaults(model.id);
    model = { ...model, azimuth: defaults.azimuth, elevation: defaults.elevation };
    syncView();
    viewAction('fit');
    commit();
  }
  select.onchange = () => {
    model = surfaceDefaults(select.value);
    viewAction('fit');
    controls();
    commit();
  };
  const detachGestures = attachViewportGestures(board, {
    pan,
    zoom,
    rotate(degrees) {
      twist = (twist ?? model.azimuth) + degrees;
      model = { ...model, azimuth: angle(twist) };
      syncView();
      schedule();
    },
    active: () => !drag,
  });
  function finishTwist() {
    if (twist === null) return;
    twist = null;
    commit();
  }
  // The adapter applies the final rotation before these listeners run.
  board.addEventListener('gestureend', finishTwist);
  document.addEventListener('gestureend', finishTwist);
  window.addEventListener('blur', finishTwist);
  function touchPair() {
    const [a, b] = touches.values();
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(b.x - a.x, b.y - a.y) };
  }
  function cancelOrbit() {
    if (drag?.kind !== 'orbit') return;
    model = { ...model, azimuth: drag.az, elevation: drag.el };
    syncView();
    schedule();
  }
  board.onpointerdown = (e) => {
    if (![0, 1].includes(e.button) || (e.button === 0 && e.ctrlKey && isMacPlatform())) return;
    if (e.pointerType === 'touch') {
      if (touches.size >= 2 || (drag && !touches.size)) return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    } else if (drag || touches.size) return;
    board.setPointerCapture(e.pointerId);
    board.focus({ preventScroll: true });
    e.preventDefault();
    if (touches.size === 2) {
      cancelOrbit();
      drag = null;
      pinch = touchPair();
      return;
    }
    drag = {
      kind: e.button === 1 || spaceDown ? 'pan' : 'orbit',
      x: e.clientX,
      y: e.clientY,
      az: model.azimuth,
      el: model.elevation,
      id: e.pointerId,
    };
  };
  board.onpointermove = (e) => {
    if (touches.has(e.pointerId)) {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch) {
        const next = touchPair();
        pan(next.x - pinch.x, next.y - pinch.y);
        if (next.distance > 0 && pinch.distance > 0) zoom(next.distance / pinch.distance, next);
        pinch = next;
        return;
      }
    }
    if (!drag || drag.id !== e.pointerId) return;
    if (drag.kind === 'pan') {
      pan(e.clientX - drag.x, e.clientY - drag.y);
      drag.x = e.clientX;
      drag.y = e.clientY;
      return;
    }
    model = {
      ...model,
      azimuth: angle(drag.az + (e.clientX - drag.x) * 0.55),
      elevation: clamp(Math.round(drag.el + (e.clientY - drag.y) * 0.45), -89, 89),
    };
    syncView();
    schedule();
  };
  function finishPointer(e, cancelled) {
    if (touches.delete(e.pointerId)) pinch = null;
    if (drag?.id !== e.pointerId) return;
    const orbit = drag.kind === 'orbit';
    if (cancelled) cancelOrbit();
    drag = null;
    if (orbit && !cancelled) commit();
  }
  board.onpointerup = (e) => finishPointer(e, false);
  board.onlostpointercapture = board.onpointercancel = (e) => finishPointer(e, true);
  board.onauxclick = (e) => {
    if (e.button === 1) e.preventDefault();
  };
  if (embedding)
    board.oncontextmenu = (e) => {
      e.preventDefault();
      const rect = board.getBoundingClientRect();
      const at =
        e.clientX || e.clientY
          ? { x: e.clientX, y: e.clientY }
          : { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
      openViewportMenu(board, at, [
        ['Fit view', () => viewAction('fit')],
        ['Actual size', () => viewAction('actual-size')],
        ['Zoom in', () => zoom(1.25, at)],
        ['Zoom out', () => zoom(0.8, at)],
      ]);
    };
  function holdSpace(e) {
    if (e.key !== ' ' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    if (
      document.activeElement !== board &&
      (!board.matches(':hover') || e.target.closest?.('input, textarea, select, button, [contenteditable]'))
    )
      return;
    if (document.querySelector('dialog[open]') && !board.closest('dialog[open]')) return;
    spaceDown = true;
    e.preventDefault();
  }
  function releaseSpace(e) {
    if (e.type === 'blur' || e.key === ' ') spaceDown = false;
  }
  window.addEventListener('keydown', holdSpace);
  window.addEventListener('keyup', releaseSpace);
  window.addEventListener('blur', releaseSpace);
  board.onkeydown = (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if ((mod && !embedding) || e.altKey || e.isComposing) return;
    const command = {
      f: mod ? null : 'fit',
      '+': 'zoom-in',
      '=': 'zoom-in',
      '-': 'zoom-out',
      0: 'actual-size',
    }[e.key.toLowerCase()];
    if (command) {
      viewAction(command);
      e.preventDefault();
      return;
    }
    if (mod) return;
    const step = e.shiftKey ? 15 : 5;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home'].includes(e.key)) return;
    e.preventDefault();
    if (e.key === 'Home') return resetView();
    model = {
      ...model,
      azimuth: angle(model.azimuth + (e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0)),
      elevation: clamp(
        model.elevation + (e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0),
        -89,
        89,
      ),
    };
    syncView();
    commit();
  };
  function validate() {
    for (const input of parameters.querySelectorAll('input')) if (!input.reportValidity()) return false;
    return commit();
  }
  controls();
  paint();
  return {
    viewAction,
    update(next) {
      if (next.id !== model.id) viewAction('fit');
      drag = pinch = twist = null;
      touches.clear();
      model = { ...next };
      saved = { ...next };
      controls();
      paint();
    },
    value() {
      if (!validate()) throw new Error(error.textContent || 'Check the surface parameters.');
      return { ...lastGood };
    },
    destroy() {
      if (frame) cancelAnimationFrame(frame);
      detachGestures();
      board.removeEventListener('gestureend', finishTwist);
      document.removeEventListener('gestureend', finishTwist);
      window.removeEventListener('blur', finishTwist);
      window.removeEventListener('keydown', holdSpace);
      window.removeEventListener('keyup', releaseSpace);
      window.removeEventListener('blur', releaseSpace);
      main.remove();
    },
  };
}
export function openSurfaceDialog({ id = 'ellipsoid', onInsert }) {
  const host = el('div'),
    body = el('div', { class: 'surface-insert' }, host);
  let ui,
    busy = false;
  const box = modal('Insert surface plot', body, {
    wide: true,
    action: 'Insert surface',
    accept: async () => {
      const value = ui.value();
      busy = true;
      const dismiss = box.querySelectorAll('.dialog-head button,.dialog-foot button:not(.primary)');
      dismiss.forEach((b) => (b.disabled = true));
      host.inert = true;
      try {
        await onInsert(value);
      } finally {
        busy = false;
        host.inert = false;
        dismiss.forEach((b) => (b.disabled = false));
      }
    },
  });
  box.addEventListener('cancel', (e) => {
    if (busy) e.preventDefault();
  });
  box.classList.add('surface-dialog');
  ui = mountSurfaceWorkspace(host, { model: surfaceDefaults(id), embedding: true });
  box.addEventListener('close', () => ui.destroy(), { once: true });
  return box;
}
