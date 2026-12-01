import { expandLabelShorthands } from './math-shorthand.mjs';
import { attachShorthandInput } from './shorthand-ui.mjs';
import { attachViewportGestures, isMacPlatform } from './viewport-gestures.mjs';
import { onLabelsReady } from './math-labels.mjs';
import { el, button, modal, field } from './dom.mjs';
import { newAxis, effectiveConfig, resolvePlotAnchor, regionGeometry } from './plot-model.mjs';
import { frameAt, curvePoint, curveFeatures, curveIntersections } from './plot-math.mjs';
import { refineCrossing } from './plot-crossing.mjs';
import { buildPlotSamples, findPlotFeatures } from './plot-render-data.mjs';
import { constructCurve } from './plot-constructions.mjs';
import {
  editCurve,
  editAxis,
  editAnchor,
  editConstruction,
  editRegion,
  geometryTypes,
  number,
  params,
  pretty,
  titleOf,
  uid,
} from './plot-editors.mjs';
import { editData, fitDialog, familyDialog, parameterManager } from './plot-data.mjs';
import { plotDialog, itemPreview } from './plot-preview.mjs';
import { svg, viewFor, zoomView, panView, paintPlot, hitsAt, ink } from './plot-display.mjs';

const independent = new Set(['function', 'sideways', 'parametric', 'implicit', 'polar', 'data']);
const traceKinds = [
  ['tangent', 'Tangent'],
  ['normal', 'Normal'],
  ['projection-x', 'Project to x-axis'],
  ['projection-y', 'Project to y-axis'],
  ['slope', 'Slope triangle'],
];
function menu(title, items) {
  const content = el('div', { class: 'pw-menu' });
  const box = modal(title, content);
  for (const [label, fn] of items)
    if (fn)
      content.append(
        button(label, () => {
          box.close();
          fn();
        }),
      );
}
function inPolygon(point, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x)
      inside = !inside;
  }
  return inside;
}
function nameOf(m) {
  return m.text || m.name || m.kind.replaceAll('-', ' ');
}
const titleCase = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');
const toolNames = {
  select: 'Select',
  point: 'Place point',
  pan: 'Pan view',
  shade: 'Pick region',
  distance: 'Measure distance',
  angle: 'Measure angle',
};
const help = {
  select: '',
  point: 'Click a location or a highlighted curve.',
  pan: 'Drag or scroll to pan. Pinch to zoom.',
  shade: 'Click inside a closed branch.',
  distance: 'Choose two points.',
  angle: 'Choose three points. The second is the vertex.',
};
const validBounds = (b) =>
  b && Number.isFinite(b.xmin + b.xmax + b.ymin + b.ymax) && b.xmax > b.xmin && b.ymax > b.ymin;

export function mountPlotWorkspace(
  host,
  { model: initial, axisIndex = 0, onAxisChange, onChange, onClose, onStatus, onSource },
) {
  let model = initial,
    axisId = (model.axes[axisIndex] || model.axes[0])?.id,
    selected = null,
    mode = 'select',
    stage = [],
    construction = null,
    camera = null;
  let view,
    scene,
    hits = [],
    hitIndex = 0,
    lastPixel = null,
    gesture = null,
    samples,
    cacheAxis,
    cacheParameters,
    previewParameters = null;
  let destroyed = false,
    frame = 0,
    featureTimer = 0,
    paintEpoch = 0,
    extra = [],
    feedback = '',
    magnet = true,
    sheet = false,
    sheetScale = 1,
    sheetCamera = { x: 0, y: 0, zoom: 1 },
    sheetSelection = null,
    spacePan = false,
    spacePanel = null,
    pinch = null,
    tempMark = null;
  const touches = new Map();
  let worker = null,
    workerStart = 0,
    pending = false,
    workerUnavailable = false;
  const calculated = new Set(),
    clipId = uid();
  const root = el('section', { class: 'pw', 'aria-label': 'Plot drawing workspace' });
  const head = el('div', { class: 'pw-bar' }),
    foot = el('div', { class: 'pw-foot' });
  const viewport = el('div', { class: 'pw-viewport' });
  const board = svg('svg', { role: 'application', tabindex: 0, 'aria-label': 'Plot canvas' });
  viewport.append(board);
  const artwork = svg('g', {}, board),
    overlay = svg('g', { 'pointer-events': 'none' }, board);
  const panels = el('select', { 'aria-label': 'Active plot panel', title: 'Active plot panel' });
  const objects = el('select', {
    'aria-label': 'Plot object',
    title: 'Select a curve, point, region, or axis',
  });
  const local = (msg) => {
    feedback = msg;
    status.textContent = msg || help[mode] || '';
    if (msg) onStatus?.(msg);
  };
  const guarded =
    (fn) =>
    (...args) => {
      try {
        return fn(...args);
      } catch (e) {
        local(e.message);
        return undefined;
      }
    };
  const mk = (text, fn, attrs = {}) => button(text, guarded(fn), attrs);
  const status = el('span', { class: 'pw-status', role: 'status', 'aria-live': 'polite' }),
    position = el('output', { class: 'pw-coordinate', 'aria-label': 'Axis coordinates' }),
    fields = el('div', { class: 'pw-fields' });
  const native = () => model.axes.find((a) => a.id === axisId) || model.axes[0];
  const active = () => {
    const a = native(),
      c = effectiveConfig(model, a);
    return { ...a, parameters: previewParameters ?? a.parameters, config: c };
  };
  const current = () => {
    const a = native();
    return (
      a.curves.find((c) => c.id === selected) ||
      a.marks.find((m) => m.id === selected) ||
      a.regions.find((r) => r.id === selected)
    );
  };
  const icon = (title, id, func) => {
    const b = mk('', func, { 'aria-label': title, title });
    const s = svg('svg', { class: 'icon', 'aria-hidden': true }, b);
    svg('use', { href: '#i-' + id }, s);
    return b;
  };
  const selectButton = icon('Select plot objects', 'select', () => setMode('select'));
  const pointButton = icon('Place point', 'point', () => setMode('point'));
  const panButton = icon('Pan plot view', 'pan', () => setMode('pan'));
  const snapButton = icon('Snap in plot coordinates', 'snap', () => {
    magnet = !magnet;
    updateMode();
  });
  const editButton = mk('Edit', () => editSelected(), { 'aria-label': 'Edit selected plot object' });
  const moreButton = mk('Construct', () => constructMenu(), { 'aria-haspopup': 'dialog' });
  const nextTarget = mk('Next target', () => cycle(1), { class: 'pw-cycle' });
  const sourceButton = mk('Source', () => onSource?.(), { class: 'pw-source' });
  const axisButton = mk('Axes', () => axisSettings());
  const zoomIn = icon('Zoom in plot', 'zoom-in', () => zoom(1.3));
  const zoomOut = icon('Zoom out plot', 'zoom-out', () => zoom(1 / 1.3));
  const fit = icon('Fit plot', 'fit', () => viewAction('fit'));
  head.append(
    panels,
    mk('Add', () => addMenu(), { class: 'primary', 'aria-haspopup': 'dialog' }),
    el('div', { class: 'pw-segment' }, selectButton, pointButton, panButton),
    axisButton,
    el('div', { class: 'pw-spacer' }),
    sourceButton,
    mk('Done', () => onClose?.(), { class: 'pw-done' }),
  );
  fields.append(objects, editButton, moreButton);
  foot.append(fields, el('div', { class: 'pw-view-controls' }, snapButton, zoomOut, zoomIn, fit));
  const strip = el('div', { class: 'pw-readout' }, status, nextTarget, position);
  const liveParams = el('details', { class: 'pw-live-params' }, el('summary', {}, 'Parameters')),
    sliders = el('div', {});
  liveParams.append(sliders);
  root.append(head, viewport, liveParams, strip, foot);
  host.replaceChildren(root);
  function updateMode() {
    for (const [m, b] of [
      ['select', selectButton],
      ['point', pointButton],
      ['pan', panButton],
    ])
      b.setAttribute('aria-pressed', String(mode === m));
    snapButton.setAttribute('aria-pressed', String(magnet));
    board.dataset.mode = mode;
    nextTarget.hidden = hits.length < 2;
  }
  function setMode(m, quiet = false, focus = true) {
    const wasSheet = sheet;
    if (gesture && board.hasPointerCapture(gesture.id)) board.releasePointerCapture(gesture.id);
    mode = m;
    stage = [];
    construction = null;
    hits = [];
    hitIndex = 0;
    gesture = null;
    tempMark = null;
    sheet = false;
    overlay.replaceChildren();
    if (wasSheet) {
      controls();
      queueDraw();
    }
    updateMode();
    if (!quiet) local(help[m] || '');
    if (focus) board.focus({ preventScroll: true });
  }
  function remember(id) {
    selected = id;
    objects.value = id || '';
    const obj = current();
    editButton.textContent = obj ? 'Edit' : 'Axis settings';
    moreButton.textContent = obj ? 'Actions' : 'Construct';
  }
  function controls() {
    const a = native();
    if (!a) return;
    panels.replaceChildren(
      ...model.axes.map((p, i) => el('option', { value: p.id }, p.name || 'Panel ' + (i + 1))),
    );
    if (model.axes.length > 1) panels.append(el('option', { value: '__sheet' }, 'All panels'));
    panels.value = sheet ? '__sheet' : a.id;
    head.querySelector('.primary').hidden = sheet;
    selectButton.parentElement.hidden = sheet;
    axisButton.hidden = sheet;
    foot.hidden = sheet;
    position.hidden = sheet;
    const choices = [
      ['', 'Axis'],
      ...a.curves.map((c, i) => [c.id, titleOf(c) || 'Curve ' + (i + 1)]),
      ...a.marks.map((m, i) => [m.id, titleCase(nameOf(m)) + ' · ' + (i + 1)]),
      ...a.regions.map((r, i) => [r.id, 'Region ' + (i + 1)]),
    ];
    objects.replaceChildren(...choices.map(([id, text]) => el('option', { value: id }, text)));
    if (!choices.some(([id]) => id === selected)) selected = null;
    remember(selected);
    updateMode();
    liveParams.hidden = sheet || !a.parameters.length;
    sliders.replaceChildren(
      ...a.parameters.map((p, i) => {
        const s = el('input', {
          type: 'range',
          min: p.min,
          max: p.max,
          step: p.step,
          value: p.value,
          'aria-label': 'Adjust ' + p.name,
        });
        const value = el('output', {}, pretty(p.value));
        s.oninput = () => {
          const list = native().parameters.map((v) => ({ ...v }));
          list[i].value = s.valueAsNumber;
          value.textContent = pretty(s.valueAsNumber);
          previewParameters = list;
          invalidate();
          queueDraw();
        };
        s.onchange = guarded(() =>
          change((axis) => {
            axis.parameters[i].value = s.valueAsNumber;
          }),
        );
        return el('label', {}, el('span', {}, p.name), s, value);
      }),
    );
  }
  function resetWorker() {
    clearTimeout(workerStart);
    worker?.terminate();
    worker = null;
    pending = false;
  }
  function invalidate() {
    paintEpoch++;
    resetWorker();
    samples = null;
    scene = null;
    cacheAxis = null;
    extra = [];
    calculated.clear();
    hits = [];
    hitIndex = 0;
    clearTimeout(featureTimer);
    featureTimer = 0;
  }
  function change(fn, id = selected) {
    const next = structuredClone(model),
      a = next.axes.find((v) => v.id === axisId) || next.axes[0];
    fn(a, next);
    const committed = onChange?.(next);
    if (committed === false) throw new Error('The edit could not be saved to source.');
    model = committed?.axes ? committed : next;
    selected = id;
    previewParameters = null;
    invalidate();
    controls();
    queueDraw();
    local('');
  }
  function saveItem(group, value) {
    const list = Array.isArray(value) ? value : [value];
    change((a) => {
      for (const item of list) {
        const pos = a[group].findIndex((r) => r.id === item.id);
        if (pos < 0) a[group].push(item);
        else a[group][pos] = item;
      }
    }, list.at(-1)?.id);
  }
  function saveRegion(r) {
    const rings = regionGeometry(active(), r);
    if (r.kind === 'enclosed' && !rings?.length)
      throw new Error('This branch does not enclose a visible region.');
    change((a) => {
      const at = a.regions.findIndex((x) => x.id === r.id);
      if (at < 0) a.regions.push(r);
      else a.regions[at] = r;
      if (r.kind === 'inequality') {
        const c = a.curves.find((c) => c.id === r.curveId);
        if (c) c.dashed = ['<', '>'].includes(r.inequality);
      }
    }, r.id);
  }
  function axisSettings() {
    const a = active();
    editAxis(model, a, (config, name) => {
      camera = null;
      change((p) => {
        p.config = config;
        p.name = name;
      }, null);
    });
  }
  function choosePanel(id) {
    if (id === '__sheet') {
      setMode('select', true);
      invalidate();
      sheet = true;
      sheetCamera = { x: 0, y: 0, zoom: 1 };
      sheetSelection = null;
      controls();
      queueDraw();
      return;
    }
    if (!model.axes.some((a) => a.id === id)) return;
    axisId = id;
    onAxisChange?.(model.axes.findIndex((a) => a.id === id));
    sheet = false;
    previewParameters = null;
    camera = null;
    selected = null;
    setMode('select', true);
    invalidate();
    controls();
    queueDraw();
  }
  panels.onchange = () => choosePanel(panels.value);
  objects.onchange = () => {
    remember(objects.value || null);
    local('');
    queueDraw();
  };
  function setCamera(next) {
    const config = active().config;
    if (
      next &&
      (!validBounds(next) ||
        (config.xmode === 'log' && next.xmin <= 0) ||
        (config.ymode === 'log' && next.ymin <= 0))
    )
      return;
    camera = next;
    view = viewFor(config, viewport.clientWidth, viewport.clientHeight, camera);
    hits = [];
    lastPixel = null;
    queueDraw();
  }
  function applySheetCamera() {
    const { x, y, zoom } = sheetCamera;
    artwork.setAttribute('transform', 'translate(' + x + ' ' + y + ') scale(' + zoom + ')');
  }
  function pan(dx, dy) {
    if (sheet) {
      sheetCamera.x += dx;
      sheetCamera.y += dy;
      applySheetCamera();
    } else if (view) setCamera(panView(view, dx, dy));
  }
  function zoom(factor, pixel) {
    if (sheet) {
      const next = Math.max(0.05, Math.min(32, sheetCamera.zoom * factor));
      const ratio = next / sheetCamera.zoom;
      const anchor = pixel || { x: viewport.clientWidth / 2, y: viewport.clientHeight / 2 };
      sheetCamera = {
        x: anchor.x + (sheetCamera.x - anchor.x) * ratio,
        y: anchor.y + (sheetCamera.y - anchor.y) * ratio,
        zoom: next,
      };
      applySheetCamera();
    } else if (view) {
      const anchor = pixel || { x: (view.l + view.r) / 2, y: (view.t + view.b) / 2 };
      setCamera(zoomView(view, view.unproject(anchor), factor));
    }
  }
  function fitPlotSelection(base) {
    const curve = samples?.samples.get(selected),
      mark = samples?.marks.get(selected);
    const paths = [
      ...(curve?.branches || []),
      curve?.isolated || [],
      ...(samples?.regions.get(selected) || []),
      ...(mark?.paths || []),
      [mark?.point, mark?.label],
    ];
    let left = Infinity,
      right = -Infinity,
      bottom = Infinity,
      top = -Infinity;
    for (const path of paths)
      for (const point of path) {
        if (!point) continue;
        const x = base.worldX(point.x),
          y = base.worldY(point.y);
        if (!Number.isFinite(x + y)) continue;
        left = Math.min(left, x);
        right = Math.max(right, x);
        bottom = Math.min(bottom, y);
        top = Math.max(top, y);
      }
    if (left === Infinity) return null;
    const sx = base.right - base.left,
      sy = base.top - base.bottom;
    const factor = Math.max((right - left) / sx, (top - bottom) / sy, 0.1) * 1.12;
    const x = (right + left) / 2,
      y = (top + bottom) / 2;
    return {
      xmin: base.fromX(x - (sx * factor) / 2),
      xmax: base.fromX(x + (sx * factor) / 2),
      ymin: base.fromY(y - (sy * factor) / 2),
      ymax: base.fromY(y + (sy * factor) / 2),
    };
  }
  function viewAction(command) {
    if (destroyed || gesture || pinch) return false;
    if (command === 'zoom-in' || command === 'zoom-out') {
      zoom(command === 'zoom-in' ? 1.3 : 1 / 1.3);
      return true;
    }
    if (!['actual-size', 'fit', 'fit-selection'].includes(command)) return false;
    const w = viewport.clientWidth,
      h = viewport.clientHeight;
    if (sheet) {
      if (command === 'actual-size') zoom(96 / (2.54 * sheetScale * sheetCamera.zoom));
      else {
        sheetCamera = { x: 0, y: 0, zoom: 1 };
        const id = document.activeElement?.closest?.('[data-panel]')?.dataset.panel || sheetSelection;
        const bound =
          command === 'fit-selection' &&
          id &&
          artwork.querySelector('[data-panel="' + CSS.escape(id) + '"]')?.getBBox();
        if (bound && bound.width && bound.height) {
          const k = Math.max(0.05, Math.min(32, (w - 48) / bound.width, (h - 48) / bound.height));
          sheetCamera = {
            x: w / 2 - (bound.x + bound.width / 2) * k,
            y: h / 2 - (bound.y + bound.height / 2) * k,
            zoom: k,
          };
        }
        applySheetCamera();
      }
    } else {
      const config = active().config,
        base = viewFor(config, w, h);
      if (command === 'actual-size') {
        const now = view || base;
        const nativeWidthPx = (now.pw * (base.right - base.left)) / (now.right - now.left);
        zoom((config.width * 96) / (2.54 * nativeWidthPx));
      } else setCamera(command === 'fit-selection' && selected ? fitPlotSelection(base) : null);
    }
    return true;
  }
  function drawSheet(w, h) {
    const focusedPanel = document.activeElement?.closest?.('[data-panel]')?.dataset.panel;
    artwork.replaceChildren();
    applySheetCamera();
    overlay.replaceChildren();
    const panels = model.axes.map((axis, i) => ({ axis, i, c: effectiveConfig(model, axis) }));
    const xs = panels.map((p) => Number(p.c.xCm) || 0),
      ys = panels.map((p) => Number(p.c.yCm) || 0);
    const loX = Math.min(...xs),
      hiX = Math.max(...panels.map((p, i) => xs[i] + p.c.width)),
      loY = Math.min(...ys),
      hiY = Math.max(...panels.map((p, i) => ys[i] + p.c.height));
    const k = Math.max(
      0.01,
      Math.min((w - 50) / Math.max(0.01, hiX - loX), (h - 50) / Math.max(0.01, hiY - loY)),
    );
    sheetScale = k;
    for (const [i, p] of panels.entries()) {
      const width = p.c.width * k,
        height = p.c.height * k,
        x = 25 + (xs[i] - loX) * k,
        y = h - 25 - (ys[i] - loY) * k - height;
      const name = p.axis.name || 'Panel ' + (i + 1);
      const group = svg(
        'g',
        { 'data-panel': p.axis.id, tabindex: 0, role: 'button', 'aria-label': name },
        artwork,
      );
      svg('rect', { x, y, width, height, fill: '#fffdf8', stroke: '#987b56' }, group);
      const label = svg('text', { x: x + 5, y: y + 15 }, group);
      label.textContent = name;
      const body = svg(
        'svg',
        { x, y: y + 18, width, height: Math.max(1, height - 18), 'pointer-events': 'none' },
        group,
      );
      if (p.axis.id === focusedPanel) group.focus({ preventScroll: true });
      const pseudo = { ...p.axis, config: p.c },
        v = viewFor(p.c, width, Math.max(1, height - 18));
      paintPlot(body, pseudo, p.c, buildPlotSamples(pseudo, p.c), v, null, clipId + 'p' + i);
    }
    scene = null;
    status.textContent = 'Drag panels to arrange them or click to edit. Arrow keys move a focused panel.';
  }
  function movePanel(id, dx, dy) {
    change((_, m) => {
      const panel = m.axes.find((p) => p.id === id);
      if (!panel) return;
      for (const [key, delta] of [
        ['xCm', dx],
        ['yCm', dy],
      ]) {
        panel.config[key] = Number(((Number(panel.config[key]) || 0) + delta).toFixed(4));
      }
    });
  }
  function scheduleSampling(a) {
    if (pending) return;
    pending = true;
    hits = [];
    hitIndex = 0;
    overlay.replaceChildren();
    status.textContent = 'Tracing curves…';
    const epoch = ++paintEpoch;
    workerStart = setTimeout(
      () => {
        if (destroyed || epoch !== paintEpoch) return;
        function fail(message) {
          if (destroyed || epoch !== paintEpoch) return;
          resetWorker();
          workerUnavailable = true;
          local(message);
          queueDraw();
        }
        try {
          worker = new Worker(new URL('./plot-render-worker.mjs', import.meta.url), { type: 'module' });
          worker.onerror = () => fail('Using the local drawing thread.');
          worker.onmessage = ({ data }) => {
            if (destroyed || epoch !== paintEpoch) return;
            if (data.type === 'sample') {
              pending = false;
              samples = data.result;
              cacheAxis = native();
              cacheParameters = previewParameters;
              queueDraw();
            }
            if (data.type === 'features') {
              extra.push(...data.result);
              if (lastPixel && scene && !gesture) updateHits(lastPixel);
            }
            if (data.type === 'error') {
              if (data.operation === 'sample') fail(data.message);
              else local(data.message);
            }
          };
          worker.postMessage({ type: 'sample', axis: a });
        } catch (e) {
          fail(e.message);
        }
      },
      previewParameters ? 42 : 0,
    );
  }
  function draw() {
    frame = 0;
    if (destroyed || !native()) return;
    const w = viewport.clientWidth,
      h = viewport.clientHeight;
    if (w < 5 || h < 5) return;
    board.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    if (sheet) {
      drawSheet(w, h);
      return;
    }
    artwork.removeAttribute('transform');
    const a = active(),
      cfg = a.config;
    view = viewFor(cfg, w, h, camera);
    if (!samples || cacheAxis !== native() || cacheParameters !== previewParameters) {
      const heavy =
        a.curves.some((c) => c.kind === 'implicit' || c.points?.length > 1200) ||
        a.regions.some((r) => r.kind === 'inequality') ||
        a.curves.length > 8;
      if (heavy && !workerUnavailable && typeof Worker === 'function') {
        if (!artwork.childElementCount)
          paintPlot(
            artwork,
            { ...a, curves: [], marks: [], regions: [] },
            cfg,
            { samples: new Map(), marks: new Map(), regions: new Map() },
            view,
            null,
            clipId,
          );
        scheduleSampling(a);
        return;
      }
      samples = buildPlotSamples(a, cfg);
      cacheAxis = native();
      cacheParameters = previewParameters;
      paintEpoch++;
    }
    scene = paintPlot(artwork, a, cfg, samples, view, selected, clipId);
    if (!feedback && !help[mode]) {
      const n = a.opaque?.length || 0;
      status.textContent =
        samples.warnings[0] ||
        scene.warnings[0] ||
        (n
          ? n + ' source-only item' + (n === 1 ? '' : 's') + ' · open Source or Done for the TeX rendering.'
          : '');
    }
    paintOverlay();
  }
  function queueDraw() {
    if (!frame && !destroyed) frame = requestAnimationFrame(draw);
  }
  function statusHit() {
    const hit = hits[hitIndex];
    nextTarget.hidden = hits.length < 2;
    if (hit) {
      const c = native().curves.find((c) => c.id === hit.curveId);
      let text =
        hit.kind +
        (c && Number.isFinite(hit.t) && ['parametric', 'polar'].includes(c.kind)
          ? '  t = ' + pretty(hit.t)
          : '');
      if (hits.length > 1) text += '  ·  ' + (hitIndex + 1) + '/' + hits.length;
      position.textContent = text + '  (' + pretty(hit.x) + ', ' + pretty(hit.y) + ')';
    } else if (lastPixel && view) {
      const p = view.unproject(lastPixel);
      position.textContent = '(' + pretty(p.x) + ', ' + pretty(p.y) + ')';
    } else position.textContent = '';
  }
  function paintOverlay() {
    overlay.replaceChildren();
    if (sheet || !view) return;
    const selectedCurve = current();
    if (mode === 'select' && selectedCurve?.construction) {
      const pts = gesture?.proposedPoints || selectedCurve.construction.points;
      const controlPoints = pts
        .map((p, i) => {
          try {
            const w = { x: number(p.x, params(active())), y: number(p.y, params(active())) };
            return { ...view.project(w), i };
          } catch {
            return null;
          }
        })
        .filter((p) => p && Number.isFinite(p.x + p.y));
      if (selectedCurve.construction.type === 'bezier')
        svg(
          'polyline',
          { points: controlPoints.map((p) => p.x + ',' + p.y).join(' '), class: 'pw-control-arm' },
          overlay,
        );
      for (const p of controlPoints)
        svg(
          'rect',
          {
            x: p.x - 4,
            y: p.y - 4,
            width: 8,
            height: 8,
            rx: 1,
            class: 'pw-handle',
            'pointer-events': 'all',
            'data-pw-handle': p.i,
          },
          overlay,
        );
    }
    for (const a of stage) {
      const point = anchorPoint(a);
      if (!point) continue;
      const p = view.project(point);
      if (Number.isFinite(p.x + p.y)) svg('circle', { cx: p.x, cy: p.y, r: 4, class: 'pw-seed' }, overlay);
    }
    const hit = hits[hitIndex];
    if (hit) {
      const p = view.project(hit);
      if (Number.isFinite(p.x + p.y)) {
        svg('circle', { cx: p.x, cy: p.y, r: 6, class: 'pw-target' }, overlay);
        const c = native().curves.find((c) => c.id === hit.curveId);
        if (c && (hits.length > 1 || traceKinds.some(([k]) => k === mode))) {
          try {
            const f = frameAt(c, hit, {
              sampled: samples?.samples?.get(c.id),
              parameters: params(active()),
              angleUnit: c.angleUnit || 'rad',
            });
            if (f?.direction) {
              const q = view.project({ x: hit.x + f.direction.x * 1e-5, y: hit.y + f.direction.y * 1e-5 });
              const dx = q.x - p.x,
                dy = q.y - p.y,
                n = Math.hypot(dx, dy);
              if (n > 0)
                svg(
                  'line',
                  {
                    x1: p.x - (18 * dx) / n,
                    y1: p.y - (18 * dy) / n,
                    x2: p.x + (18 * dx) / n,
                    y2: p.y + (18 * dy) / n,
                    class: 'pw-tangent-hint',
                  },
                  overlay,
                );
            }
          } catch {}
        }
      }
    }
    if (tempMark) {
      const p = view.project(tempMark);
      if (Number.isFinite(p.x + p.y)) svg('circle', { cx: p.x, cy: p.y, r: 5, class: 'pw-seed' }, overlay);
    }
    statusHit();
  }
  function mapPoint(e) {
    const box = board.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  }
  function findHits(p) {
    if (!scene || (!magnet && mode !== 'select' && !traceKinds.some(([k]) => k === mode))) return [];
    const radius = matchMedia('(pointer: coarse)').matches ? 16 : 10,
      near = hitsAt(p, view, scene, extra, radius);
    const local = near.filter((h) => h.kind === 'On curve').slice(0, 12),
      crossings = [];
    for (let i = 0; i < local.length; i++)
      for (let j = i + 1; j < local.length; j++) {
        const a = local[i],
          b = local[j];
        if (a.curveId !== b.curveId || Math.abs(a.i - b.i) < 8) continue;
        const c = native().curves.find((c) => c.id === a.curveId);
        if (!c) continue;
        const q = refineCrossing(c, a.t, b.t, {
          parameters: params(active()),
          angleUnit: c.angleUnit || 'rad',
        });
        if (!q) continue;
        const screen = view.project(q),
          d = Math.hypot(screen.x - p.x, screen.y - p.y);
        if (d > radius) continue;
        for (const [base, t, otherT] of [
          [a, q.t, q.otherT],
          [b, q.otherT, q.t],
        ])
          if (!crossings.some((h) => h.curveId === base.curveId && Math.abs(h.t - t) < 1e-6))
            crossings.push({
              ...q,
              t,
              otherT,
              d,
              priority: -0.5,
              curveId: base.curveId,
              branch: base.branch,
              kind: 'Crossing',
              feature: 'self',
            });
      }
    return [...near, ...crossings].sort((a, b) => a.priority - b.priority || a.d - b.d);
  }
  function updateHits(p) {
    if (!p || !scene) return;
    const near = lastPixel && Math.hypot(p.x - lastPixel.x, p.y - lastPixel.y) < 3;
    hits = findHits(p);
    if (!near || hitIndex >= hits.length) hitIndex = 0;
    lastPixel = p;
    paintOverlay();
    scheduleFeatures();
  }
  function scheduleFeatures() {
    if (featureTimer || !magnet) return;
    const ids = [...new Set(hits.map((h) => h.curveId).filter(Boolean))].slice(0, 3);
    const jobs = ids.map((id) => [id]);
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) jobs.push([ids[i], ids[j]].sort());
    const pending = jobs.filter((j) => !calculated.has(j.join('/')));
    if (!pending.length) return;
    const epoch = paintEpoch;
    featureTimer = setTimeout(() => {
      featureTimer = 0;
      if (destroyed || epoch !== paintEpoch || !scene) return;
      for (const job of pending) calculated.add(job.join('/'));
      if (worker) {
        worker.postMessage({ type: 'features', jobs: pending });
        return;
      }
      try {
        extra.push(...findPlotFeatures(active(), pending, samples.samples));
      } catch (e) {
        local(e.message);
      }
      if (lastPixel && !gesture) {
        const previous = hits[hitIndex];
        hits = findHits(lastPixel);
        if (hitIndex > 0 && previous) {
          const i = hits.findIndex(
            (h) =>
              h.curveId === previous.curveId &&
              h.branch === previous.branch &&
              h.kind === previous.kind &&
              Math.abs(h.t - previous.t) < 1e-5,
          );
          hitIndex = Math.max(0, i);
        } else hitIndex = 0;
        paintOverlay();
      }
    }, 100);
  }
  const anchorPoint = (a) => {
    try {
      return resolvePlotAnchor(active(), a);
    } catch {
      return null;
    }
  };
  function toAnchor(p, hit, allowMark = true) {
    if (hit?.id && allowMark) {
      const found = native().marks.find((m) => m.id === hit.id);
      if (found?.anchor) return { mode: 'mark', markId: found.id, x: hit.x, y: hit.y };
    }
    const c = native().curves.find((c) => c.id === hit?.curveId);
    if (c) {
      const anchor = { curveId: c.id, branch: hit.branch || 0, x: hit.x, y: hit.y, t: hit.t };
      if (hit.feature)
        return { ...anchor, mode: 'feature', feature: hit.feature, otherId: hit.otherId, otherT: hit.otherT };
      if (c.kind === 'implicit' || !Number.isFinite(hit.t)) return { ...anchor, mode: 'branch' };
      return { ...anchor, mode: 't', value: hit.t };
    }
    const point = view.unproject(p);
    return { mode: 'xy', x: Number(point.x.toPrecision(10)), y: Number(point.y.toPrecision(10)) };
  }
  function cycle(step) {
    if (hits.length > 1) {
      hitIndex = (hitIndex + step + hits.length) % hits.length;
      paintOverlay();
    }
  }
  function makeTrace(kind, a) {
    const pt = anchorPoint(a);
    if (!pt) throw new Error('Choose a resolvable point on a curve.');
    if (['tangent', 'normal', 'slope'].includes(kind)) {
      const base = a.mode === 'mark' ? native().marks.find((m) => m.id === a.markId)?.anchor : a;
      if (!base?.curveId) throw new Error('Choose a branch of a curve.');
      const curve = native().curves.find((c) => c.id === base.curveId);
      const f =
        curve &&
        frameAt(curve, pt, {
          sampled: samples?.samples?.get(curve.id),
          parameters: params(active()),
          angleUnit: curve.angleUnit || 'rad',
        });
      if (!f?.direction && !pt.tangent)
        throw new Error('No unique tangent at this point. Choose a regular branch.');
    }
    saveItem('marks', { id: uid(), kind, anchor: a, color: 'brown' });
  }
  function collect(p, hit) {
    const a = toAnchor(p, hit);
    if (mode === 'point') return saveItem('marks', { id: uid(), kind: 'point', anchor: a });
    if (mode === 'shade') {
      const q = view.unproject(p),
        axis = active();
      for (const c of axis.curves) {
        const data = samples.samples.get(c.id);
        if (!data) continue;
        for (const [branch, line] of data.branches.entries()) {
          if (line.length < 3) continue;
          const pb = view.project(line[0]),
            pe = view.project(line.at(-1));
          if (Math.hypot(pb.x - pe.x, pb.y - pe.y) < 3 && inPolygon(q, line)) {
            editRegion(axis, null, { kind: 'enclosed', curveId: c.id, branch, seed: q }, saveRegion);
            return;
          }
        }
      }
      const options = { parameters: params(axis) },
        boundaries = [{ y: 0, curve: null }];
      for (const c of axis.curves.filter((c) => c.kind === 'function')) {
        if (c.domain && (q.x < c.domain[0] || q.x > c.domain[1])) continue;
        const pt = curvePoint(c, q.x, options);
        if (pt && Number.isFinite(pt.y)) boundaries.push({ y: pt.y, curve: c });
      }
      boundaries.sort((a, b) => a.y - b.y);
      const index = boundaries.findIndex((v) => v.y > q.y);
      if (index > 0) {
        const bottom = boundaries[index - 1].curve,
          top = boundaries[index].curve,
          primary = bottom || top;
        if (primary) {
          const other = bottom && top ? top : null,
            points = other
              ? curveIntersections(primary, other, axis.config, options)
              : curveFeatures(primary, axis.config, options).roots;
          const xs = points
            .map((p) => p.x)
            .filter(Number.isFinite)
            .sort((a, b) => a - b);
          const left = xs.filter((x) => x < q.x).at(-1),
            right = xs.find((x) => x > q.x);
          if (left != null && right != null) {
            saveRegion({
              id: uid(),
              kind: other ? 'between' : 'under',
              curveId: primary.id,
              otherId: other?.id,
              xmin: left,
              xmax: right,
              boundsFrom: { kind: other ? 'intersections' : 'roots', seedX: q.x },
              color: 'teal',
              opacity: 0.2,
            });
            setMode('select');
            return;
          }
        }
      }
      return local('Choose a bounded region, or enter an interval in Add → Shaded region.');
    }
    if (traceKinds.some(([k]) => k === mode)) {
      makeTrace(mode, a);
      setMode('select');
      return;
    }
    if (mode === 'distance' || mode === 'angle') {
      stage.push(a);
      const total = mode === 'angle' ? 3 : 2;
      if (stage.length === total) {
        const pts = stage.map(anchorPoint);
        if (pts.some((p) => !p)) throw new Error('Choose resolvable points.');
        if (pts.some((p, i) => pts.some((q, j) => i !== j && Math.hypot(q.x - p.x, q.y - p.y) < 1e-12))) {
          stage.pop();
          throw new Error('Choose distinct measurement points.');
        }
        saveItem('marks', { id: uid(), kind: mode, anchors: [...stage], color: 'brown' });
        setMode('select');
      } else {
        local('Choose point ' + (stage.length + 1) + ' of ' + total + '.');
        paintOverlay();
      }
      return;
    }
    if (mode === 'construction' && construction) {
      stage.push(a);
      const [label, n] = geometryTypes[construction.type];
      if (stage.length === n) {
        const points = stage.map((a) => {
          const p = anchorPoint(a);
          if (!p) throw new Error('A construction point is unavailable.');
          return { x: p.x, y: p.y };
        });
        try {
          saveItem('curves', {
            ...construction.old,
            ...constructCurve(construction.type, points),
            id: construction.old?.id || uid(),
            color: construction.old?.color || 'teal',
          });
          setMode('select');
        } catch (e) {
          stage.pop();
          throw e;
        }
      } else {
        local(label + ' · choose point ' + (stage.length + 1) + ' of ' + n + '.');
        paintOverlay();
      }
      return;
    }
  }
  const objectAt = (target, hit) => {
    const data = target?.closest?.(
      '[data-pw-label],[data-pw-mark],[data-pw-curve],[data-pw-region]',
    )?.dataset;
    return (
      data?.pwLabel || data?.pwMark || hit?.id || hit?.curveId || data?.pwCurve || data?.pwRegion || null
    );
  };
  const selectAt = (p, hit, target) => {
    remember(objectAt(target, hit));
    queueDraw();
  };
  function contextActions(e) {
    if (sheet) {
      const panel = e
        ? e.target.closest?.('[data-panel]')
        : document.activeElement?.closest?.('[data-panel]') ||
          (sheetSelection && artwork.querySelector('[data-panel="' + CSS.escape(sheetSelection) + '"]'));
      if (!panel) return [];
      panel.focus({ preventScroll: true });
      sheetSelection = panel.dataset.panel;
      return [['Edit panel', () => choosePanel(panel.dataset.panel)]];
    }
    if (!view || !scene) return [];
    const id =
      !e || e.target.closest?.('[data-pw-handle]') ? selected : objectAt(e.target, findHits(mapPoint(e))[0]);
    if (!id) return [];
    remember(id);
    queueDraw();
    board.focus({ preventScroll: true });
    const item = current();
    if (!item) return [];
    const kind = native().curves.some((c) => c.id === id)
      ? 'curve'
      : native().regions.some((r) => r.id === id)
        ? 'region'
        : 'mark';
    return [
      ['Edit ' + kind, guarded(editSelected)],
      ['Construction actions', guarded(constructMenu)],
      ['Delete ' + kind, guarded(remove)],
    ];
  }
  function updatePinch() {
    const [a, b] = touches.values();
    if (!a || !b) return;
    const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const span = Math.max(3, Math.hypot(a.x - b.x, a.y - b.y));
    if (pinch) {
      pan(center.x - pinch.center.x, center.y - pinch.center.y);
      zoom(span / pinch.span, center);
    } else {
      if (gesture?.type === 'panel' && gesture.moved) {
        artwork
          .querySelector('[data-panel="' + CSS.escape(gesture.panelId) + '"]')
          ?.removeAttribute('transform');
      }
      gesture = null;
      board.removeAttribute('data-panning');
      tempMark = null;
      lastPixel = null;
      hits = [];
      if (!sheet) queueDraw();
    }
    pinch = { center, span };
  }
  board.onpointerdown = guarded((e) => {
    if (e.button !== 0 && e.button !== 1) return;
    if (e.button === 0 && e.ctrlKey && e.pointerType !== 'touch' && isMacPlatform()) return;
    const p = mapPoint(e);
    if (e.pointerType === 'touch') {
      touches.set(e.pointerId, p);
      board.setPointerCapture(e.pointerId);
      if (touches.size >= 2 || pinch) {
        updatePinch();
        e.preventDefault();
        return;
      }
    }
    if (gesture) return;
    if (spacePan || e.button === 1 || (!sheet && mode === 'pan')) {
      spacePanel = null;
      board.focus({ preventScroll: true });
      board.setPointerCapture(e.pointerId);
      gesture = { id: e.pointerId, type: 'pan', last: p };
      board.setAttribute('data-panning', '');
      e.preventDefault();
      return;
    }
    if (sheet) {
      const panel = e.target.closest('[data-panel]');
      if (panel && !gesture) {
        panel.focus({ preventScroll: true });
        sheetSelection = panel.dataset.panel;
        gesture = {
          type: 'panel',
          id: e.pointerId,
          panelId: panel.dataset.panel,
          start: mapPoint(e),
          scale: sheetScale * sheetCamera.zoom,
        };
        board.setPointerCapture(e.pointerId);
        e.preventDefault();
      }
      return;
    }
    if (!scene || !view) return;
    const handle = e.target.closest?.('[data-pw-handle]')?.getAttribute('data-pw-handle');
    const label = e.target.closest?.('[data-pw-label]')?.getAttribute('data-pw-label');
    board.focus({ preventScroll: true });
    updateHits(p);
    const hit = hits[hitIndex],
      mark = hit?.id && native().marks.find((m) => m.id === hit.id && ['point', 'label'].includes(m.kind));
    gesture = {
      id: e.pointerId,
      start: p,
      target: e.target,
      hit,
      type:
        mode === 'select' && handle != null
          ? 'handle'
          : mode === 'select' && label
            ? 'label'
            : mode === 'select' && mark
              ? 'move'
              : 'click',
      handle: handle == null ? null : Number(handle),
      label,
      mark,
      moved: false,
    };
    board.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  board.onpointermove = guarded((e) => {
    const p = mapPoint(e);
    if (touches.has(e.pointerId)) {
      touches.set(e.pointerId, p);
      if (pinch) {
        updatePinch();
        return;
      }
    }
    if (gesture?.type === 'pan' && gesture.id === e.pointerId) {
      pan(p.x - gesture.last.x, p.y - gesture.last.y);
      gesture.last = p;
      return;
    }
    if (sheet && gesture?.type === 'panel' && e.pointerId === gesture.id) {
      const dx = p.x - gesture.start.x,
        dy = p.y - gesture.start.y;
      if (Math.hypot(dx, dy) > 3) gesture.moved = true;
      if (gesture.moved)
        artwork
          .querySelector('[data-panel="' + CSS.escape(gesture.panelId) + '"]')
          ?.setAttribute(
            'transform',
            'translate(' + dx / sheetCamera.zoom + ' ' + dy / sheetCamera.zoom + ')',
          );
      return;
    }
    if (sheet || !view || !scene) return;
    if (!gesture) {
      updateHits(p);
      return;
    }
    if (gesture.id !== e.pointerId) return;
    const dx = p.x - gesture.start.x,
      dy = p.y - gesture.start.y;
    if (Math.hypot(dx, dy) > 3) gesture.moved = true;
    if (gesture.type === 'move' && gesture.moved) {
      hits = magnet ? findHits(p).filter((h) => h.id !== gesture.mark.id) : [];
      hitIndex = 0;
      lastPixel = p;
      tempMark = hits[0] || view.unproject(p);
      paintOverlay();
    } else if (gesture.type === 'handle' && gesture.moved && current()?.construction) {
      hits = magnet ? findHits(p).filter((h) => h.curveId !== selected) : [];
      hitIndex = 0;
      lastPixel = p;
      const target = hits[0] || view.unproject(p);
      const points = current().construction.points.map((q) => ({ ...q }));
      points[gesture.handle] = { x: Number(target.x.toPrecision(10)), y: Number(target.y.toPrecision(10)) };
      gesture.proposedPoints = points;
      paintOverlay();
    } else if (gesture.type === 'label' && gesture.moved) {
      const g = artwork.querySelector('[data-pw-label="' + CSS.escape(gesture.label) + '"]');
      if (g) {
        gesture.baseTransform ??= g.getAttribute('transform');
        g.setAttribute('transform', 'translate(' + dx + ' ' + dy + ') ' + gesture.baseTransform);
      }
    }
  });
  board.onpointerup = guarded((e) => {
    touches.delete(e.pointerId);
    if (pinch) {
      if (!touches.size) pinch = null;
      return;
    }
    if (!gesture || e.pointerId !== gesture.id) return;
    const g = gesture;
    gesture = null;
    const p = mapPoint(e);
    if (board.hasPointerCapture(e.pointerId)) board.releasePointerCapture(e.pointerId);
    if (g.type === 'panel') {
      const dx = p.x - g.start.x,
        dy = p.y - g.start.y;
      if (g.moved || Math.hypot(dx, dy) > 3) movePanel(g.panelId, dx / g.scale, -dy / g.scale);
      else choosePanel(g.panelId);
      return;
    }
    if (g.type === 'pan') {
      board.removeAttribute('data-panning');
      tempMark = null;
      return;
    }
    if (g.type === 'handle' && g.moved && g.proposedPoints) {
      const c = current();
      if (c?.construction)
        try {
          saveItem('curves', { ...c, ...constructCurve(c.construction.type, g.proposedPoints), id: c.id });
        } finally {
          queueDraw();
        }
      return;
    }
    if (g.type === 'label') {
      const m = native().marks.find((v) => v.id === g.label);
      if (!m) return;
      if (g.moved) {
        const ptPerPx = (active().config.width * 72.27) / 2.54 / view.pw;
        saveItem('marks', {
          ...m,
          dxPt: (m.dxPt ?? 4) + (p.x - g.start.x) * ptPerPx,
          dyPt: (m.dyPt ?? 4) - (p.y - g.start.y) * ptPerPx,
        });
      } else {
        remember(m.id);
        queueDraw();
      }
      return;
    }
    if (g.type === 'move' && g.moved) {
      const anchor = toAnchor(p, hits[0], false);
      tempMark = null;
      saveItem('marks', { ...g.mark, anchor });
      return;
    }
    if (g.moved) return;
    if (e.pointerType === 'touch' && mode !== 'select' && hits.length > 1) {
      const choices = hits.slice(0, 12).map((h, i) => [
        h.kind +
          ' · ' +
          (native().curves.find((c) => c.id === h.curveId)?.label || 'branch ' + ((h.branch ?? 0) + 1)) +
          (Number.isFinite(h.t) ? ' · t = ' + pretty(h.t) : ''),
        guarded(() => {
          hitIndex = i;
          collect(p, h);
          paintOverlay();
        }),
      ]);
      menu('Choose snap target', choices);
      return;
    }
    if (mode === 'select') selectAt(p, g.hit, g.target);
    else collect(p, g.hit);
    paintOverlay();
  });
  function abortPointer(e) {
    touches.delete(e.pointerId);
    if (pinch && !touches.size) pinch = null;
    if (gesture?.id === e.pointerId) {
      board.removeAttribute('data-panning');
      gesture = null;
      tempMark = null;
      queueDraw();
    }
  }
  board.onpointercancel = abortPointer;
  board.onlostpointercapture = abortPointer;
  board.onpointerleave = () => {
    if (!gesture) {
      lastPixel = null;
      hits = [];
      hitIndex = 0;
      paintOverlay();
    }
  };
  board.ondblclick = guarded(() => {
    if (mode === 'select' && selected) editSelected();
  });
  const detachGestures = attachViewportGestures(board, {
    active: () => !destroyed && (sheet || !!view) && !gesture && !pinch,
    pan,
    zoom: (factor, center) => zoom(factor, mapPoint({ clientX: center.x, clientY: center.y })),
  });
  const stopSpace = () => {
    spacePan = false;
    spacePanel = null;
    board.removeAttribute('data-space-pan');
  };
  board.onkeyup = (e) => {
    if (e.key !== ' ') return;
    const panel = spacePanel;
    stopSpace();
    if (sheet && panel) choosePanel(panel);
  };
  board.addEventListener('focusout', (e) => {
    if (!board.contains(e.relatedTarget)) stopSpace();
  });
  window.addEventListener('blur', stopSpace);
  board.onkeydown = guarded((e) => {
    if (e.ctrlKey || e.metaKey || e.isComposing) return;
    if (e.key === ' ') {
      e.preventDefault();
      if (!spacePan && sheet) spacePanel = e.target.closest?.('[data-panel]')?.dataset.panel || null;
      spacePan = true;
      board.setAttribute('data-space-pan', '');
      return;
    }
    if (sheet) {
      if (e.key === 'Escape') {
        e.preventDefault();
        choosePanel(axisId);
        return;
      }
      const id = e.target.closest('[data-panel]')?.dataset.panel;
      if (!id) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        choosePanel(id);
      } else if (['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        const step = e.shiftKey ? 1 : 0.1;
        movePanel(
          id,
          (Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')) * step,
          (Number(e.key === 'ArrowUp') - Number(e.key === 'ArrowDown')) * step,
        );
      }
      return;
    }
    if ((e.key === ']' || e.key === '[' || (e.key === 'Tab' && hits.length > 1)) && hits.length > 1) {
      e.preventDefault();
      e.stopPropagation();
      cycle(e.shiftKey || e.key === '[' ? -1 : 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setMode('select');
      remember(null);
      queueDraw();
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      remove();
    } else if (e.key === 'Enter' && lastPixel && mode !== 'pan') {
      e.preventDefault();
      if (mode === 'select') selectAt(lastPixel, hits[hitIndex]);
      else collect(lastPixel, hits[hitIndex]);
    }
  });
  function startGeometry(type, old) {
    setMode('construction');
    construction = { type, old };
    local(geometryTypes[type][0] + ' · choose point 1 of ' + geometryTypes[type][1] + '.');
  }
  function editSelected() {
    const a = active(),
      item = current();
    if (!item) return axisSettings();
    if (a.curves.some((c) => c.id === selected)) {
      if (item.construction)
        return editConstruction(a, item, item.construction.type, null, startGeometry, (c) =>
          saveItem('curves', c),
        );
      if (item.kind === 'data') return editData(a, item, (c) => saveItem('curves', c));
      if (!independent.has(item.kind)) return onSource?.();
      return editCurve(a, item, (c) => saveItem('curves', c));
    }
    if (a.regions.some((r) => r.id === selected)) return editRegion(a, item, null, saveRegion);
    if (['point', 'label'].includes(item.kind)) return editAnchor(a, item, (m) => saveItem('marks', m));
    const text = attachShorthandInput(el('input', { value: item.text || '' }), 'label'),
      dx = el('input', { value: item.dxPt ?? 4 }),
      dy = el('input', { value: item.dyPt ?? 4 });
    plotDialog(
      'Construction label',
      el(
        'div',
        { class: 'workspace-form pw-form' },
        field('LaTeX label', text),
        field('Right (pt)', dx),
        field('Up (pt)', dy),
      ),
      {
        axis: a,
        preview: itemPreview(a, 'marks'),
        save: (mark) => saveItem('marks', mark),
        read: () => ({
          ...item,
          text: expandLabelShorthands(text.value),
          dxPt: number(dx.value),
          dyPt: number(dy.value),
        }),
      },
    );
  }
  function remove() {
    const item = current();
    if (!item) return;
    const a = active(),
      group = ['marks', 'regions', 'curves'].find((k) => a[k].some((o) => o.id === item.id));
    // A deleted curve must not leave a tangent silently attached to a different one.
    const deleting = new Set([item.id]);
    let before;
    do {
      before = deleting.size;
      for (const m of a.marks) {
        for (const anc of [m.anchor, ...(m.anchors || [])])
          if (anc && [anc.curveId, anc.markId, anc.otherId].some((id) => deleting.has(id)))
            deleting.add(m.id);
      }
    } while (before !== deleting.size);
    for (const r of a.regions) if (deleting.has(r.curveId) || deleting.has(r.otherId)) deleting.add(r.id);
    const apply = () =>
      change((ax) => {
        for (const k of ['marks', 'regions', 'curves']) ax[k] = ax[k].filter((o) => !deleting.has(o.id));
      }, null);
    if (deleting.size > 1)
      modal(
        'Delete construction',
        el(
          'p',
          {},
          'Delete the selected ' +
            (group === 'curves' ? 'curve' : 'object') +
            ' and ' +
            (deleting.size - 1) +
            ' dependent objects?',
        ),
        { accept: apply, action: 'Delete' },
      );
    else apply();
  }
  function trace(kind) {
    const item = current();
    if (item?.anchor && ['point', 'label'].includes(item.kind)) {
      makeTrace(kind, {
        mode: 'mark',
        markId: item.id,
        x: anchorPoint(item.anchor)?.x,
        y: anchorPoint(item.anchor)?.y,
      });
      return;
    }
    setMode(kind);
    local(
      'Choose the point on ' +
        (item && independent.has(item.kind) ? titleOf(item) : 'a curve') +
        ' for the ' +
        kind.replaceAll('-', ' ') +
        '.',
    );
  }
  function constructMenu() {
    const item = current(),
      a = active();
    const actions = [
      ...traceKinds.map(([k, l]) => [l, guarded(() => trace(k))]),
      ['Distance between two points', () => setMode('distance')],
      ['Angle through three points', () => setMode('angle')],
    ];
    if (item?.kind === 'data')
      actions.unshift(['Fit or interpolate', () => fitDialog(a, item, (c) => saveItem('curves', c))]);
    if (item && independent.has(item.kind) && a.parameters.length)
      actions.unshift(['Freeze family members', () => familyDialog(a, item, (c) => saveItem('curves', c))]);
    if (selected) actions.push(['Delete selected object', remove]);
    if (!selected && model.axes.length > 1)
      actions.push([
        'Delete this panel',
        () => {
          modal(
            'Delete panel',
            el(
              'p',
              {},
              'Delete this panel and its contents? Shared panels will keep their current coordinate ranges.',
            ),
            {
              action: 'Delete',
              accept: () => {
                const gone = axisId;
                change((ax, m) => {
                  for (const pane of m.axes) {
                    const prior = effectiveConfig(model, pane);
                    for (const [key, dim] of [
                      ['shareX', 'x'],
                      ['shareY', 'y'],
                    ])
                      if (pane.config[key] === gone) {
                        for (const suffix of ['min', 'max', 'mode', 'tick', 'ticklabels'])
                          pane.config[dim + suffix] = prior[dim + suffix];
                        delete pane.config[key];
                      }
                  }
                  m.axes = m.axes.filter((p) => p.id !== gone);
                }, null);
                choosePanel(model.axes[0].id);
              },
            },
          );
        },
      ]);

    menu('Plot constructions', actions);
  }
  function panelsDialog() {
    const a = active();
    const placement = el('fieldset', { class: 'pw-panel-placement' }, el('legend', {}, 'Placement'));
    const layouts = {
      'Adjacent panel': [
        [5, 13, 23, 18],
        [34, 13, 23, 18],
      ],
      'Stacked panel': [
        [17, 3, 26, 16],
        [17, 25, 26, 16],
      ],
      Inset: [
        [6, 4, 48, 35],
        [31, 7, 20, 14],
      ],
    };
    for (const [name, rects] of Object.entries(layouts)) {
      const option = el('input', {
        type: 'radio',
        name: 'plot-panel-placement',
        value: name,
        checked: name === 'Adjacent panel',
      });
      const icon = svg('svg', { viewBox: '0 0 62 44', 'aria-hidden': 'true' });
      for (const [i, [x, y, width, height]] of rects.entries()) {
        svg('rect', { x, y, width, height, class: i ? 'pw-new-panel' : 'pw-old-panel' }, icon);
      }
      placement.append(el('label', {}, option, icon, el('span', {}, name)));
    }
    const share = el('input', { type: 'checkbox', checked: true }),
      copy = el('input', { type: 'checkbox', checked: false });
    modal(
      'Add plot panel',
      el(
        'div',
        { class: 'workspace-form pw-form' },
        placement,
        field('Share horizontal limits', share),
        field('Copy curves', copy),
      ),
      {
        accept: () => {
          const kind = placement.querySelector('input:checked').value;
          const entry = newAxis(),
            c = { ...a.config };
          delete c.shareX;
          delete c.shareY;
          const x = c.xCm || 0,
            y = c.yCm || 0;
          if (kind === 'Inset') {
            c.width *= 0.46;
            c.height *= 0.46;
            c.xCm = x + a.config.width - c.width - 0.2;
            c.yCm = y + a.config.height - c.height - 0.2;
          } else if (kind === 'Stacked panel') {
            c.xCm = x;
            c.yCm = y - c.height - 1.5;
          } else {
            c.xCm = x + c.width + 1.5;
            c.yCm = y;
          }
          entry.placeWith = a.id;
          entry.config = { ...entry.config, ...c, shareX: share.checked ? a.id : '' };
          entry.name = kind === 'Inset' ? 'Inset' : 'Panel ' + (model.axes.length + 1);
          if (copy.checked) {
            entry.curves = a.curves
              .filter((c) => independent.has(c.kind))
              .map((c) => ({ ...structuredClone(c), id: uid() }));
            entry.parameters = structuredClone(a.parameters);
          }
          change((_, m) => m.axes.push(entry), null);
          choosePanel(entry.id);
        },
      },
    );
  }
  function addMenu() {
    const a = active();
    menu('Add to plot', [
      ['Curve equation', () => editCurve(a, null, (c) => saveItem('curves', c))],
      ['Place point', () => setMode('point')],
      ['Exact point or label', () => editAnchor(a, null, (m) => saveItem('marks', m))],
      [
        'Construct by points',
        () =>
          menu('Construct by points', [
            ...Object.entries(geometryTypes).map(([type, [label]]) => [label, () => startGeometry(type)]),
            [
              'Enter exact coordinates',
              () => editConstruction(a, null, 'circle', null, startGeometry, (c) => saveItem('curves', c)),
            ],
          ]),
      ],
      ['Measurements from a table', () => editData(a, null, (c) => saveItem('curves', c))],
      ['Shaded region', guarded(() => editRegion(a, null, null, saveRegion))],
      ['Pick enclosed region', () => setMode('shade')],
      [
        'Parameters and sliders',
        () =>
          parameterManager(
            active,
            (list) =>
              change((ax) => {
                ax.parameters = list;
              }),
            (list) => {
              previewParameters = list ? structuredClone(list) : null;
              invalidate();
              queueDraw();
            },
          ),
      ],
      ['Panel or inset', panelsDialog],
    ]);
  }
  const stopLabels = onLabelsReady(queueDraw);
  const observer = new ResizeObserver(queueDraw);
  observer.observe(viewport);
  controls();
  queueDraw();
  return {
    viewAction,
    contextActions,
    getAxisIndex: () => model.axes.findIndex((a) => a.id === axisId),
    update(next) {
      if (destroyed) return;
      const previousIndex = model.axes.findIndex((a) => a.id === axisId);
      const wasSheet = sheet;
      setMode('select', true, false);
      sheet = wasSheet && next.axes.length > 1;
      model = next;
      if (!native()) return;
      if (axisId !== native().id) {
        axisId = (model.axes[Math.max(0, Math.min(previousIndex, model.axes.length - 1))] || native()).id;
        selected = null;
        camera = null;
      }
      onAxisChange?.(model.axes.findIndex((a) => a.id === axisId));
      previewParameters = null;
      invalidate();
      controls();
      queueDraw();
    },
    destroy() {
      destroyed = true;
      detachGestures();
      window.removeEventListener('blur', stopSpace);
      touches.clear();
      resetWorker();
      cancelAnimationFrame(frame);
      clearTimeout(featureTimer);
      stopLabels();
      observer.disconnect();
      root.remove();
    },
  };
}
