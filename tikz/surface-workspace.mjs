import { button, el, field, modal } from './dom.mjs';
import { surfacePresets, surfaceDefaults, surfaceScene } from './surface-model.mjs';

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
  board.setAttribute('viewBox', [b.left - margin, -b.top - margin, w + 2 * margin, h + 2 * margin].join(' '));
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
    drag = null;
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
    'aria-description': 'Drag or use the arrow keys to rotate.',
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
  function paint(interactive = false) {
    try {
      renderSurface(board, model, arrowId, interactive);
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
        paint(Boolean(drag));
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
      button('Reset view', () => {
        const defaults = surfaceDefaults(model.id);
        model = { ...model, azimuth: defaults.azimuth, elevation: defaults.elevation };
        syncView();
        commit();
      }),
    );
  }
  function syncView() {
    for (const sync of ranges.values()) sync();
  }
  select.onchange = () => {
    model = surfaceDefaults(select.value);
    controls();
    commit();
  };
  board.onpointerdown = (e) => {
    if (e.button !== 0 || drag) return;
    drag = { x: e.clientX, y: e.clientY, az: model.azimuth, el: model.elevation, id: e.pointerId };
    board.setPointerCapture(e.pointerId);
    board.focus({ preventScroll: true });
    e.preventDefault();
  };
  board.onpointermove = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    model = {
      ...model,
      azimuth: angle(drag.az + (e.clientX - drag.x) * 0.55),
      elevation: clamp(Math.round(drag.el + (e.clientY - drag.y) * 0.45), -89, 89),
    };
    syncView();
    schedule();
  };
  board.onpointerup = (e) => {
    if (drag?.id === e.pointerId) {
      drag = null;
      commit();
    }
  };
  board.onlostpointercapture = board.onpointercancel = (e) => {
    if (drag?.id === e.pointerId) {
      model = { ...model, azimuth: drag.az, elevation: drag.el };
      drag = null;
      syncView();
      schedule();
    }
  };
  board.onkeydown = (e) => {
    const step = e.shiftKey ? 15 : 5;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home'].includes(e.key)) return;
    e.preventDefault();
    if (e.key === 'Home') {
      const defaults = surfaceDefaults(model.id);
      model = { ...model, azimuth: defaults.azimuth, elevation: defaults.elevation };
    } else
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
    update(next) {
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
