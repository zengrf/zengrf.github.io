import { button, el, modal } from './dom.mjs';
import {
  sceneDefaults,
  objectDefaults,
  validateScene,
  editPlaneVertex,
  sceneGeometry,
  project3D,
  unproject3D,
  worldPoint,
  localPoint,
} from './scene3d-model.mjs';
import { sceneCamera, objectTransform, cross3 } from './scene3d-coordinates.mjs';
import { surfacePresets } from './surface-model.mjs';
import { removeSceneObject, constructionTools } from './scene3d-constructions.mjs';
import { obliqueSection, torusKnot, frenetFrame } from './scene3d-examples.mjs';
import { objectInspector } from './scene3d-inspector.mjs';
import { chooseSceneObject } from './scene3d-library.mjs';
import { attachViewportGestures, isMacPlatform } from './viewport-gestures.mjs';
import { openViewportMenu } from './viewport-menu.mjs';
import { expandMathShorthands } from './math-shorthand.mjs';
import { renderLabel, onLabelsReady } from './math-labels.mjs';

const ns = 'http://www.w3.org/2000/svg';
const clone = structuredClone;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const angle = (n) => ((((Math.round(n) + 540) % 360) + 360) % 360) - 180;
const round = (n) => +n.toFixed(5);
const add = (a, b) => a.map((v, i) => v + b[i]);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const axes = ['x', 'y', 'z'];
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const constructed = new Set(constructionTools.map((o) => o.kind));
const drawing = { point: 1, label: 1, segment: 2, vector: 2, circle: 2, plane: 3, polygon: 0, polyline: 0 };
const views = { Isometric: [-45, 35.264], Top: [-90, 90], Front: [-90, 0], Right: [0, 0] };
let serial = 0;
function svg(tag, attrs = {}, ...children) {
  const n = document.createElementNS(ns, tag);
  for (const [key, v] of Object.entries(attrs)) if (v != null) n.setAttribute(key, v);
  n.append(...children);
  return n;
}
function choice(label, items, fn) {
  const n = el(
    'select',
    { 'aria-label': label },
    ...items.map(([k, name]) => el('option', { value: k }, name)),
  );
  n.onchange = () => fn(n.value);
  return n;
}
// A dimension handle moves along one projected local direction, independently
// of the chosen work plane. A tilted circle and a rotated ellipsoid stay exact.
function dimensions(o) {
  if (o.kind === 'circle') {
    const n = o.normal.map((v) => v / Math.hypot(...o.normal)),
      a = cross3(n, Math.abs(n[2]) < 0.8 ? [0, 0, 1] : [1, 0, 0]);
    const u = a.map((v) => v / Math.hypot(...a));
    return [u, cross3(n, u)].map((direction, i) => ({
      key: 'radius-' + i,
      label: 'Circle radius',
      direction,
      base: o.center,
      value: o.radius,
      min: 0.000001,
      max: 10000,
    }));
  }
  if (o.kind === 'surface') {
    const spec = surfacePresets.find((p) => p.id === o.surface.id);
    return spec.controls.flatMap((c) => {
      const axis = ['X scale a', 'Y scale b', 'Z scale c'].indexOf(c.label);
      return axis < 0
        ? []
        : [
            {
              key: 'dimension-' + c.key,
              label: c.label,
              direction: [0, 1, 2].map((i) => Number(i === axis)),
              base: [0, 0, 0],
              value: o.surface[c.key],
              min: c.min,
              max: c.max,
            },
          ];
    });
  }
  return [];
}
function handlePoints(o) {
  if (!o || constructed.has(o.kind)) return [];
  if (o.at) return [['at', o.at]];
  if (o.a && o.b && Array.isArray(o.a))
    return [
      ['a', o.a],
      ['b', o.b],
    ];
  if (o.points) return o.points.map((v, i) => [String(i), v]);
  if (o.center) return [['center', o.center]];
  return [['origin', [0, 0, 0]]];
}
export function mountSceneWorkspace(
  host,
  { model: initial = sceneDefaults(), onChange, onClose, onSource, embedding = false } = {},
) {
  let model = validateScene(initial),
    saved = clone(model),
    geom,
    frame = 0,
    dead = false,
    invalid = false;
  let selected = new Set(model.objects.length ? [model.objects[0].id] : []),
    mode = 'select',
    placing = null,
    vertices = [],
    hover = null;
  let constructionPlane = 'xy',
    height = 0,
    spacing = 0.5,
    snap = true,
    grid = false,
    space = false,
    drag = null,
    pinch = null,
    twist = null,
    picker = null;
  let view = null,
    tab = 'properties',
    activeVertex = 0;
  const touches = new Map(),
    undo = [],
    redo = [],
    uid = 's3-arrow-' + ++serial;
  const root = el('section', { class: 's3', 'aria-label': '3D scene editor' });
  const bar = el('header', { class: 's3-bar' });
  const board = svg('svg', {
    class: 's3-board',
    role: 'application',
    tabindex: 0,
    'aria-label': '3D scene canvas',
    'aria-description':
      'Click an object to select it. Drag a handle on the active work plane. Drag empty space to orbit, slide two fingers to pan, and pinch to zoom.',
  });
  const defs = svg('defs'),
    guide = svg('g', { 'aria-hidden': 'true', 'pointer-events': 'none' }),
    art = svg('g'),
    overlay = svg('g');
  const markerIds = new Map();
  function arrowFor(ink) {
    if (markerIds.has(ink)) return markerIds.get(ink);
    const id = uid + '-' + markerIds.size;
    const marker = svg(
      'marker',
      {
        id,
        viewBox: '0 0 10 8',
        refX: 9,
        refY: 4,
        orient: 'auto',
        markerWidth: 6,
        markerHeight: 5,
        markerUnits: 'strokeWidth',
      },
      svg('path', { d: 'M0 0L9 4L0 8L2.2 4Z', fill: ink }),
    );
    defs.append(marker);
    markerIds.set(ink, 'url(#' + id + ')');
    return markerIds.get(ink);
  }
  board.append(defs, guide, art, overlay);
  const error = el('div', { class: 's3-errorbox', hidden: true, role: 'alert' }),
    errorLabel = el('span');
  const stage = el('div', { class: 's3-stage' }, board);
  const side = el('aside', { class: 's3-side', 'aria-label': '3D object inspector' });
  const tabs = el('nav', { class: 's3-tabs', 'aria-label': 'Scene panels' }),
    panel = el('div', { class: 's3-panel' });
  side.append(tabs, error, panel);
  const foot = el('footer', { class: 's3-foot' }),
    message = el('span', { class: 's3-message', role: 'status' }),
    readout = el('output', { class: 's3-readout', 'aria-label': 'Work plane coordinates' });
  const tabsByKey = new Map();
  function objects() {
    return model.objects.filter((o) => selected.has(o.id));
  }
  function first() {
    return objects()[0];
  }
  function report(s) {
    message.textContent = s;
  }
  function problem(e) {
    invalid = !!e;
    error.hidden = !e;
    errorLabel.textContent = e?.message || '';
  }
  function clearDraft() {
    model = clone(saved);
    problem(null);
    refresh();
    fitIfEmpty();
  }
  error.append(errorLabel, button('Revert edit', clearDraft));
  function validFields() {
    const bad = panel.querySelector('input:invalid, input[aria-invalid=true]');
    if (bad) {
      bad.reportValidity();
      bad.focus();
      return false;
    }
    return true;
  }
  function commit(rebuild = true) {
    try {
      if (!validFields()) return false;
      const next = validateScene(model);
      if (JSON.stringify(saved) !== JSON.stringify(next)) {
        if (!onChange) sceneGeometry(next);
        const accepted = onChange?.(clone(next)) || next;
        if (embedding) {
          undo.push(saved);
          if (undo.length > 60) undo.shift();
          redo.length = 0;
        }
        saved = clone(accepted);
        model = clone(accepted);
      }
      problem(null);
      if (rebuild) refresh();
      else schedule();
      return true;
    } catch (e) {
      problem(e);
      return false;
    }
  }
  function ready() {
    return validFields() && (!invalid || commit(false));
  }
  function updateObject(edit, finish, structure = false) {
    const o = first();
    if (!o) return;
    edit(o);
    if (finish) commit(structure);
    else schedule();
  }
  function refresh() {
    selected = new Set([...selected].filter((id) => model.objects.some((o) => o.id === id)));
    controls();
    inspector();
    schedule();
  }
  function select(ids, properties = true) {
    if (!ready()) return false;
    selected = new Set(ids);
    activeVertex = 0;
    if (properties && ids.length) tab = 'properties';
    refresh();
    return true;
  }
  function update(next) {
    drag = pinch = twist = null;
    touches.clear();
    placing = null;
    vertices = [];
    hover = null;
    model = validateScene(next);
    saved = clone(model);
    problem(null);
    refresh();
  }
  function setModel(next) {
    model = next;
    if (!commit()) {
      model = clone(saved);
      refresh();
      return false;
    }
    return true;
  }
  function localHistory(back) {
    const from = back ? undo : redo,
      to = back ? redo : undo;
    if (!from.length) return;
    to.push(saved);
    update(from.pop());
  }
  function duplicate() {
    if (!ready() || !selected.size) return;
    const originals = objects(),
      copies = originals.map((o) => ({
        ...clone(o),
        id: objectDefaults('point').id,
        name: o.name + ' copy',
      }));
    const map = new Map(originals.map((o, i) => [o.id, copies[i].id]));
    for (const o of copies) {
      if (o.refs) {
        for (const key of Object.keys(o.refs)) o.refs[key] = map.get(o.refs[key]) || o.refs[key];
      } else o.origin = add(o.origin, [spacing, spacing, 0]);
    }
    selected = new Set(copies.map((o) => o.id));
    setModel({ ...model, objects: [...model.objects, ...copies] });
  }
  function remove() {
    if (!ready() || !selected.size) return;
    try {
      let rest = model.objects;
      for (const id of selected) rest = removeSceneObject(rest, id);
      selected.clear();
      tab = 'objects';
      setModel({ ...model, objects: rest });
    } catch (e) {
      problem(e);
    }
  }
  function reorder(direction) {
    if (!ready()) return;
    const arr = model.objects.slice();
    for (let k = 0; k < arr.length; k++) {
      const i = direction < 0 ? k : arr.length - 1 - k,
        j = i + direction;
      if (arr[j] && selected.has(arr[i].id) && !selected.has(arr[j].id)) [arr[j], arr[i]] = [arr[i], arr[j]];
    }
    setModel({ ...model, objects: arr });
  }
  function focus() {
    board.focus({ preventScroll: true });
  }
  function choose() {
    if (!ready()) return;
    picker = chooseSceneObject((item) => {
      if (dead) return;
      const items = item.create(model.objects, first()?.id);
      const newNames = new Set(model.objects.map((o) => o.name));
      for (const o of items) {
        let n = 2;
        const base = o.name;
        while (newNames.has(o.name)) o.name = base + ' ' + n++;
        newNames.add(o.name);
      }
      const next = validateScene({ ...model, objects: [...model.objects, ...items] });
      model = next;
      selected = new Set(items.map((o) => o.id));
      tab = 'properties';
      if (!commit()) throw new Error(errorLabel.textContent);
      mode = 'select';
      placing = null;
      vertices = [];
      hover = null;
      refresh();
      viewAction('fit');
      report('');
    }, addButton);
    picker.addEventListener(
      'close',
      () => {
        picker = null;
        if (!dead) focus();
      },
      { once: true },
    );
  }
  function startDraw(kind) {
    if (!ready()) return;
    placing = kind;
    vertices = [];
    hover = null;
    grid = true;
    mode = 'draw';
    controls();
    schedule();
    focus();
    drawHint();
  }
  function drawHint() {
    if (!placing) return;
    const n = drawing[placing],
      left = n - vertices.length;
    report(
      n
        ? 'Place ' + cap(placing) + ' · ' + (vertices.length + 1) + ' of ' + n
        : placing === 'polygon' && vertices.length >= 3
          ? 'Click the first vertex to close · Enter to finish'
          : 'Place vertices · Enter to finish',
    );
  }
  function stopDraw() {
    placing = null;
    vertices = [];
    hover = null;
    mode = 'select';
    report('');
    controls();
    schedule();
  }
  function makeDrawing() {
    if (!placing) return;
    if (vertices.length < (drawing[placing] || (placing === 'polygon' ? 3 : 2))) return;
    const kind = placing,
      o = objectDefaults(kind);
    const [a, b] = vertices;
    if (kind === 'point' || kind === 'label') o.at = a;
    if (kind === 'vector' || kind === 'segment') {
      o.a = a;
      o.b = b;
    }
    if (['plane', 'polygon', 'polyline'].includes(kind)) o.points = vertices.slice();
    if (kind === 'circle') {
      o.center = a;
      o.radius = Math.hypot(...sub(a, b));
      o.normal = axes.map((k) => (constructionPlane.includes(k) ? 0 : 1));
    }
    const old = clone(saved);
    model.objects.push(o);
    selected = new Set([o.id]);
    tab = 'properties';
    if (commit()) {
      stopDraw();
      refresh();
    } else {
      model = old;
      vertices.pop();
      schedule();
    }
  }
  const addButton = button('Add object…', choose, { class: 's3-add' });
  const modeButtons = new Map();
  function setMode(next) {
    if (!ready()) return;
    stopDraw();
    mode = next;
    controls();
    focus();
  }
  function tool(label, next, icon) {
    const b = button('', () => setMode(next), { title: label, 'aria-label': label });
    b.append(
      svg('svg', { class: 'icon', 'aria-hidden': 'true' }, svg('use', { href: '#i-' + icon })),
      el('span', {}, label),
    );
    modeButtons.set(next, b);
    return b;
  }
  const drawList = choice(
    'Draw on work plane',
    [['', 'Draw…'], ...Object.keys(drawing).map((k) => [k, cap(k)])],
    (kind) => {
      if (kind) startDraw(kind);
      drawList.value = '';
    },
  );
  const viewList = choice(
    'Camera view',
    [['', 'View…'], ...Object.keys(views).map((v) => [v, v])],
    (name) => {
      if (!views[name] || !ready()) return;
      [model.azimuth, model.elevation] = views[name];
      if (model.camera)
        model.camera = {
          azimuth: model.azimuth,
          elevation: model.elevation,
          basis: sceneCamera({ ...model, camera: null }).basis,
        };
      if (name !== 'Isometric') constructionPlane = { Top: 'xy', Front: 'xz', Right: 'yz' }[name];
      commit();
      viewAction('fit');
      viewList.value = '';
      focus();
    },
  );
  const topTools = el(
    'div',
    { class: 's3-tools' },
    tool('Select', 'select', 'select'),
    tool('Orbit', 'orbit', 'preview'),
    tool('Pan', 'pan', 'pan'),
  );
  bar.append(addButton, drawList, topTools, el('span', { class: 's3-spacer' }), viewList);
  if (!embedding) {
    bar.append(
      button('Source', () => onSource?.()),
      button('Done', () => {
        if (commit(false)) onClose?.();
      }),
    );
  }
  const planeSelect = choice(
    'Work plane',
    ['xy', 'xz', 'yz'].map((k) => [k, k.toUpperCase()]),
    (v) => {
      constructionPlane = v;
      grid = true;
      controls();
      schedule();
    },
  );
  const snaps = button('Snap', () => {
      snap = !snap;
      controls();
    }),
    grids = button('Grid', () => {
      grid = !grid;
      controls();
      schedule();
    });
  const finishButton = button('Finish', makeDrawing);
  const cancelButton = button('Cancel', stopDraw);
  foot.append(planeSelect, grids, snaps, message, finishButton, cancelButton, readout);
  for (const [key, label] of [
    ['objects', 'Objects'],
    ['properties', 'Properties'],
    ['scene', 'Scene'],
  ]) {
    const b = button(label, () => {
      if (!ready()) return;
      tab = key;
      inspector();
    });
    tabsByKey.set(key, b);
    tabs.append(b);
  }
  root.append(bar, el('div', { class: 's3-body' }, stage, side), foot);
  host.replaceChildren(root);
  function controls() {
    planeSelect.value = constructionPlane;
    for (const [k, b] of modeButtons) b.setAttribute('aria-pressed', String(k === mode));
    board.dataset.mode = mode;
    grids.setAttribute('aria-pressed', String(grid));
    snaps.setAttribute('aria-pressed', String(snap));
    cancelButton.hidden = !placing;
    finishButton.hidden = !placing || drawing[placing] !== 0;
    finishButton.disabled = vertices.length < (placing === 'polygon' ? 3 : 2);
  }
  function number(title, value, fn, opt = {}) {
    const n = el('input', { type: 'number', 'aria-label': title, value, step: 'any', ...opt });
    n.onchange = () => {
      if (Number.isFinite(n.valueAsNumber) && n.reportValidity()) fn(n.valueAsNumber);
    };
    return el('label', { class: 'field' }, el('span', {}, title), n);
  }
  function startPanel() {
    const options = el(
      'div',
      { class: 's3-starters' },
      button('Add object…', choose, { class: 's3-add' }),
      el('h3', {}, 'Worked scenes'),
    );
    for (const [label, builder, file] of [
      ['Oblique ellipsoid section', obliqueSection, 'oblique-ellipsoid-section'],
      ['Trefoil on a torus', torusKnot, 'trefoil-on-a-torus'],
      ['Frenet frame of a helix', frenetFrame, 'frenet-frame-of-a-helix'],
    ]) {
      const b = button('', () => {
        if (model.objects.length) return;
        const next = builder();
        selected = new Set([next.objects[0].id]);
        tab = 'properties';
        if (setModel(next)) viewAction('fit');
      });
      b.append(
        el('img', {
          src: new URL('./example-previews/' + file + '.svg', import.meta.url),
          alt: '',
          width: 61,
          height: 42,
        }),
        el('span', {}, label),
      );
      options.append(b);
    }
    return options;
  }
  function inspector() {
    for (const [k, b] of tabsByKey) b.setAttribute('aria-pressed', String(k === tab));
    panel.replaceChildren();
    if (!model.objects.length && tab !== 'scene') {
      panel.append(startPanel());
      return;
    }
    if (tab === 'objects') {
      for (const o of [...model.objects].reverse()) {
        const name = button(
          o.name,
          (e) => {
            const ids = e.shiftKey || e.metaKey ? new Set(selected) : new Set();
            if (ids.has(o.id)) ids.delete(o.id);
            else ids.add(o.id);
            select([...ids], false);
          },
          { class: 's3-layer-name', 'aria-pressed': selected.has(o.id), title: o.name },
        );
        name.style.setProperty('--swatch', o.color);
        const visible = button(
          o.visible ? '◉' : '○',
          () => {
            o.visible = !o.visible;
            commit();
          },
          {
            'aria-label': (o.visible ? 'Hide ' : 'Show ') + o.name,
            title: (o.visible ? 'Hide ' : 'Show ') + o.name,
          },
        );
        panel.append(el('div', { class: 's3-layer' }, name, visible));
      }
      if (selected.size)
        panel.append(
          el(
            'div',
            { class: 's3-row' },
            button('Forward', () => reorder(1)),
            button('Backward', () => reorder(-1)),
            button('Duplicate', duplicate),
            button('Delete', remove),
          ),
        );
    } else if (tab === 'properties') {
      if (!selected.size) {
        panel.append(
          el('p', { class: 's3-note' }, 'Select an object to edit.'),
          button('Add object…', choose),
        );
        return;
      }
      if (selected.size > 1) {
        panel.append(
          el('h3', {}, selected.size + ' objects'),
          el('div', { class: 's3-row' }, button('Duplicate', duplicate), button('Delete', remove)),
        );
        return;
      }
      const o = first(),
        name = el('input', { type: 'text', value: o.name, 'aria-label': 'Object name', class: 's3-name' });
      name.onchange = () => updateObject((item) => (item.name = name.value), true, true);
      panel.append(
        name,
        objectInspector(o, model.objects, updateObject, {
          activeVertex,
          onVertex: (i) => {
            activeVertex = i;
            drawOverlay();
          },
        }),
        el('div', { class: 's3-row' }, button('Duplicate', duplicate), button('Delete', remove)),
      );
    } else {
      const axesToggle = el('input', {
        type: 'checkbox',
        checked: model.axes,
        'aria-label': 'Coordinate axes',
      });
      axesToggle.onchange = () => {
        model.axes = axesToggle.checked;
        commit();
      };
      const config = el(
        'div',
        { class: 's3-pairs' },
        number(
          'Azimuth',
          model.azimuth,
          (v) => {
            model.azimuth = v;
            commit();
          },
          { min: -180, max: 180 },
        ),
        number(
          'Elevation',
          model.elevation,
          (v) => {
            model.elevation = v;
            commit();
          },
          { min: -90, max: 90 },
        ),
      );
      const depth = el('input', {
        type: 'checkbox',
        checked: model.occlusion === 'dashed',
        'aria-label': 'Dash edges behind other objects',
      });
      depth.onchange = () => {
        model.occlusion = depth.checked ? 'dashed' : 'wireframe';
        commit();
      };
      panel.append(
        el('h3', {}, 'Camera'),
        config,
        el('label', { class: 's3-check' }, axesToggle, 'Coordinate axes'),
        ...(model.camera
          ? []
          : [el('label', { class: 's3-check' }, depth, 'Dash edges behind other objects')]),
        el('h3', {}, 'Work plane'),
        el(
          'div',
          { class: 's3-pairs' },
          number('Plane offset', height, (v) => {
            height = v;
            grid = true;
            controls();
            schedule();
          }),
          number(
            'Snap spacing',
            spacing,
            (v) => {
              spacing = v;
              schedule();
            },
            { min: 0.001, max: 1000 },
          ),
        ),
        button('Fit scene', () => viewAction('fit')),
        button('Download PGFPlots .tex', async () => {
          try {
            if (ready()) (await import('./scene3d-pgf.mjs')).downloadPGFScene(model);
          } catch (e) {
            problem(e);
          }
        }),
      );
    }
  }
  const viewCoords = (x, y) => {
    const m = board.getScreenCTM();
    if (!m) return [0, 0];
    const p = new DOMPoint(x, y).matrixTransform(m.inverse());
    return [p.x, -p.y];
  };
  const unit = () => 1 / Math.max(0.001, board.getScreenCTM()?.a || 1);
  function fitted(bounds) {
    const left = bounds?.left ?? -2,
      right = bounds?.right ?? 2,
      top = bounds?.top ?? 2,
      bottom = bounds?.bottom ?? -2;
    const span = Math.max(1, right - left, top - bottom);
    return {
      x: (left + right) / 2,
      y: -(top + bottom) / 2,
      w: Math.max(1, right - left) + 0.28 * span,
      h: Math.max(1, top - bottom) + 0.28 * span,
    };
  }
  function applyView() {
    if (view)
      board.setAttribute('viewBox', [view.x - view.w / 2, view.y - view.h / 2, view.w, view.h].join(' '));
  }
  function fitIfEmpty() {
    if (!view && geom) {
      view = fitted(geom.bounds);
      applyView();
    }
  }
  function zoom(factor, center) {
    if (!view) return;
    const [cx, y] = viewCoords(center.x, center.y),
      cy = -y,
      base = fitted(geom?.bounds);
    factor = view.w / clamp(view.w / factor, base.w / 64, base.w * 32);
    view = {
      x: cx + (view.x - cx) / factor,
      y: cy + (view.y - cy) / factor,
      w: view.w / factor,
      h: view.h / factor,
    };
    applyView();
    drawGrid();
    drawOverlay();
  }
  function pan(dx, dy) {
    if (view) {
      const u = unit();
      view.x -= dx * u;
      view.y -= dy * u;
      applyView();
      drawGrid();
    }
  }
  function viewAction(cmd) {
    if (frame) {
      cancelAnimationFrame(frame);
      frame = 0;
      paint();
    }
    if (!geom) return false;
    if (['fit', 'actual-size', 'fit-selection'].includes(cmd)) {
      let bounds = geom.bounds;
      if (cmd === 'fit-selection' && selected.size) {
        const b = { left: Infinity, right: -Infinity, top: -Infinity, bottom: Infinity };
        function include(x, y) {
          b.left = Math.min(b.left, x);
          b.right = Math.max(b.right, x);
          b.top = Math.max(b.top, y);
          b.bottom = Math.min(b.bottom, y);
        }
        for (const p of geom.paths)
          if (selected.has(p.objectId)) for (const [x, y] of p.points) include(x, y);
        for (const p of geom.marks) if (selected.has(p.objectId)) include(p.x, p.y);
        if (Number.isFinite(b.left)) bounds = b;
      }
      view = fitted(bounds);
      if (cmd === 'actual-size') {
        const r = board.getBoundingClientRect(),
          span = Math.max(1, bounds.right - bounds.left, bounds.top - bounds.bottom);
        const px = 2.54 / (96 * (model.camera ? 1 : Math.min(1, 8 / span)));
        view.w = Math.max(1, r.width) * px;
        view.h = Math.max(1, r.height) * px;
      }
      applyView();
      drawGrid();
      drawOverlay();
      return true;
    }
    if (['zoom-in', 'zoom-out'].includes(cmd)) {
      const r = board.getBoundingClientRect();
      zoom(cmd === 'zoom-in' ? 1.25 : 0.8, { x: r.x + r.width / 2, y: r.y + r.height / 2 });
      return true;
    }
    return false;
  }
  const pathData = (points) =>
    points.map(([x, y], i) => (i ? 'L' : 'M') + round(x) + ' ' + round(-y)).join('');
  function drawGrid() {
    guide.replaceChildren();
    if (!grid) return;
    const missing = axes.findIndex((k) => !constructionPlane.includes(k));
    const included = [0, 1, 2].filter((k) => k !== missing);
    const r = board.getBoundingClientRect();
    const corners = [
      [r.left, r.top],
      [r.right, r.top],
      [r.left, r.bottom],
      [r.right, r.bottom],
    ].map(([x, y]) => unproject3D(model, viewCoords(x, y), constructionPlane, height));
    if (corners.some((p) => !p)) return;
    const lower = [0, 1, 2].map((k) => Math.min(...corners.map((p) => p[k])));
    const upper = [0, 1, 2].map((k) => Math.max(...corners.map((p) => p[k])));
    const project = sceneCamera(model).project,
      lines = [];
    for (const axis of included) {
      const across = included.find((k) => k !== axis);
      const stride = spacing * Math.max(1, Math.ceil((upper[axis] - lower[axis]) / (48 * spacing)));
      const start = Math.floor(lower[axis] / stride),
        end = Math.ceil(upper[axis] / stride);
      for (let i = start; i <= end; i++) {
        const a = [0, 0, 0],
          b = [0, 0, 0];
        a[missing] = b[missing] = height;
        a[axis] = b[axis] = i * stride;
        a[across] = lower[across];
        b[across] = upper[across];
        lines.push(pathData([project(a), project(b)]));
      }
    }
    guide.append(
      svg('path', {
        d: lines.join(''),
        fill: 'none',
        stroke: '#d9d3c7',
        'stroke-opacity': 0.72,
        'stroke-width': 0.6,
        'vector-effect': 'non-scaling-stroke',
      }),
    );
  }
  function drawOverlay() {
    overlay.replaceChildren();
    if (!geom || !view) return;
    const u = unit();
    if (mode === 'select' && (selected.size > 1 || constructed.has(first()?.kind))) {
      const b = { left: Infinity, right: -Infinity, bottom: Infinity, top: -Infinity };
      const include = (x, y) => {
        b.left = Math.min(b.left, x);
        b.right = Math.max(b.right, x);
        b.bottom = Math.min(b.bottom, y);
        b.top = Math.max(b.top, y);
      };
      for (const path of geom.paths)
        if (selected.has(path.objectId)) for (const [x, y] of path.points) include(x, y);
      for (const mark of geom.marks) if (selected.has(mark.objectId)) include(mark.x, mark.y);
      if (Number.isFinite(b.left)) {
        const x = b.left - 7 * u,
          y = -b.top - 7 * u,
          w = b.right - b.left + 14 * u,
          h = b.top - b.bottom + 14 * u,
          t = 6 * u;
        const d = [
          `M${x + t} ${y}h${-t}v${t}`,
          `M${x + w - t} ${y}h${t}v${t}`,
          `M${x + t} ${y + h}h${-t}v${-t}`,
          `M${x + w - t} ${y + h}h${t}v${-t}`,
        ].join('');
        overlay.append(
          svg('path', {
            d,
            fill: 'none',
            stroke: '#a34e35',
            'stroke-width': 1.5,
            'vector-effect': 'non-scaling-stroke',
            'pointer-events': 'none',
          }),
        );
      }
    }
    if (mode === 'select' && selected.size === 1 && first()?.visible) {
      const o = first();
      const handles =
        o.points?.length > 32
          ? [
              [
                String(Math.min(activeVertex, o.points.length - 1)),
                o.points[Math.min(activeVertex, o.points.length - 1)],
              ],
            ]
          : handlePoints(o);
      for (const h of dimensions(o)) {
        const base = project3D(model, worldPoint(o, h.base));
        const end = project3D(
          model,
          worldPoint(
            o,
            add(
              h.base,
              h.direction.map((v) => v * h.value),
            ),
          ),
        );
        if (Math.hypot(end[0] - base[0], end[1] - base[1]) < 10 * u) continue;
        const group = svg('g', { 'data-handle': h.key, 'data-object': o.id, class: 's3-handle' });
        const title = svg('title');
        title.textContent = h.label;
        group.append(
          title,
          svg('circle', { cx: end[0], cy: -end[1], r: 8 * u, fill: 'transparent' }),
          svg('rect', {
            x: end[0] - 3 * u,
            y: -end[1] - 3 * u,
            width: 6 * u,
            height: 6 * u,
            fill: '#fff9e9',
            stroke: '#a34e35',
            'stroke-width': 1.4,
            'vector-effect': 'non-scaling-stroke',
          }),
        );
        overlay.append(group);
      }
      for (const [key, local] of handles) {
        const [x, y] = project3D(model, worldPoint(o, local));
        const g = svg('g', { 'data-handle': key, 'data-object': o.id, class: 's3-handle' });
        g.append(
          svg('circle', { cx: x, cy: -y, r: 9 * u, fill: 'transparent' }),
          svg('circle', {
            cx: x,
            cy: -y,
            r: 3.8 * u,
            fill: '#fff9e9',
            stroke: '#a34e35',
            'stroke-width': 1.7,
            'vector-effect': 'non-scaling-stroke',
          }),
        );
        overlay.append(g);
      }
    }
    if (placing) {
      const line = [...vertices, ...(hover ? [hover] : [])].map((v) => project3D(model, v));
      if (line.length > 1)
        overlay.append(
          svg('path', {
            d: pathData(line),
            fill: 'none',
            stroke: '#9e462c',
            'stroke-width': 1.5,
            'stroke-dasharray': '4 3',
            'vector-effect': 'non-scaling-stroke',
          }),
        );
      for (const [x, y] of line) overlay.append(svg('circle', { cx: x, cy: -y, r: u * 3, fill: '#9e462c' }));
    }
  }
  function renderPaths() {
    const output = document.createDocumentFragment(),
      span = Math.max(1, geom.bounds.right - geom.bounds.left, geom.bounds.top - geom.bounds.bottom);
    // The TeX exporter uses centimetres in the projected coordinate system.
    const printScale = model.camera ? 1 : Math.min(1, 8 / span),
      px = 2.54 / (96 * printScale);
    let previous,
      combined = [];
    function flush() {
      if (!previous) return;
      const p = previous,
        d = combined.join(''),
        g = svg('g', { 'data-object': p.objectId });
      if (p.objectId && p.width > 0)
        g.append(
          svg('path', {
            d,
            stroke: 'transparent',
            'stroke-width': 9,
            'vector-effect': 'non-scaling-stroke',
            fill: 'none',
          }),
        );
      const dash = p.dash
        ? String(p.dash)
            .split(/[ ,]+/)
            .map((n) => Number(n) * px)
            .join(' ')
        : null;
      const attrs = {
        d,
        stroke: p.width > 0 ? p.ink : 'none',
        'stroke-width': p.width * px,
        'stroke-dasharray': dash,
        opacity: p.opacity ?? 1,
        'fill-opacity': p.fillOpacity ?? 1,
        fill: p.fill || 'none',
        'stroke-linejoin': 'round',
        'stroke-linecap': 'round',
      };
      if (p.arrow && p.width > 0) attrs['marker-end'] = arrowFor(p.ink);
      g.append(svg('path', attrs));
      output.append(g);
      previous = null;
      combined = [];
    }
    function appendMark(p) {
      const g = svg('g', { 'data-object': p.objectId, fill: p.ink, opacity: p.opacity ?? 1 });
      const radius = (p.radius || 0) * px;
      if (p.kind === 'point')
        g.append(
          svg('circle', { cx: p.x, cy: -p.y, r: Math.max(7 * unit(), radius), fill: 'transparent' }),
          svg('circle', { cx: p.x, cy: -p.y, r: radius }),
        );
      if (p.text) {
        const raw = p.text.replace(/^\$([^$]*)\$$/s, '$1'),
          offset = p.kind === 'point' ? 3.3 * px : 0;
        const t = svg('g', {
          transform:
            'translate(' +
            (p.x + offset) +
            ' ' +
            (-p.y - offset - (p.kind === 'point' ? 5 * px : 0)) +
            ') scale(' +
            px +
            ')',
        });
        if (
          !renderLabel(t, '$' + expandMathShorthands(raw) + '$', {
            anchor: p.kind === 'point' ? 'start' : 'middle',
          })
        ) {
          const txt = svg('text', {
            'font-size': 14,
            'font-family': 'Georgia,serif',
            'font-style': 'italic',
            'dominant-baseline': 'middle',
            'text-anchor': p.kind === 'point' ? 'start' : 'middle',
          });
          txt.textContent = raw;
          t.append(txt);
        }
        const image = t.querySelector('image');
        if (image)
          image.setAttribute(
            'href',
            image.getAttribute('href').replaceAll('currentColor', encodeURIComponent(p.ink)),
          );
        g.append(t);
      }
      output.append(g);
    }
    for (const p of geom.paint) {
      if (!p.points) {
        flush();
        appendMark(p);
        continue;
      }
      if (!p.fill && !p.width) continue;
      if (
        !previous ||
        p.objectId !== previous.objectId ||
        p.ink !== previous.ink ||
        p.width !== previous.width ||
        p.dash !== previous.dash ||
        p.fill !== previous.fill ||
        p.arrow ||
        previous.arrow ||
        p.fill ||
        p.fillOpacity !== previous.fillOpacity ||
        p.opacity !== previous.opacity
      ) {
        flush();
        previous = p;
      }
      combined.push(pathData(p.points) + (p.closed ? 'Z' : ''));
    }
    flush();
    art.replaceChildren(output);
  }
  function paint() {
    if (dead) return false;
    try {
      snapTargets = null;
      geom = sceneGeometry(model, { interactive: !!drag || twist !== null });
      fitIfEmpty();
      drawGrid();
      renderPaths();
      drawOverlay();
      problem(null);
      return true;
    } catch (e) {
      problem(e);
      return false;
    }
  }
  function schedule() {
    if (!dead && !frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        paint();
      });
  }
  let snapTargets = null;
  function snapPoint(p, offset, exclude) {
    if (!snap) return p.map(round);
    if (!snapTargets) {
      const project = sceneCamera(model).project;
      snapTargets = [];
      for (const o of model.objects) {
        if (!o.visible || o.at) continue;
        const transform = objectTransform(o);
        for (const [, v] of handlePoints(o)) {
          const world = transform.forward(v);
          snapTargets.push({ id: o.id, world, screen: project(world) });
        }
      }
      for (const m of geom.marks)
        if (m.objectId) snapTargets.push({ id: m.objectId, world: m.xyz, screen: [m.x, m.y] });
    }
    const fixed = axes.findIndex((k) => !constructionPlane.includes(k)),
      cursor = project3D(model, p);
    let best = null,
      dist = 9 * unit();
    for (const { id, world, screen } of snapTargets) {
      if (exclude?.has(id) || Math.abs(world[fixed] - offset) > 0.00001) continue;
      const d = Math.hypot(screen[0] - cursor[0], screen[1] - cursor[1]);
      if (d < dist) {
        dist = d;
        best = world;
      }
    }
    return best || p.map((v, i) => (i === fixed ? offset : round(Math.round(v / spacing) * spacing)));
  }
  function pointAt(x, y) {
    const p = unproject3D(model, viewCoords(x, y), constructionPlane, height);
    return p && snapPoint(p, height);
  }
  function placementAt(e) {
    const p = pointAt(e.clientX, e.clientY);
    if (!p) report('This work plane is edge-on. Change the plane or orbit the view.');
    return p;
  }
  function touchPair() {
    const [a, b] = touches.values();
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
  }
  function rollbackDrag() {
    if (drag?.before) {
      model = clone(drag.before);
      schedule();
    }
  }
  function orient(az, elv) {
    model.azimuth = angle(az);
    model.elevation = clamp(Math.round(elv), -90, 90);
  }
  board.onpointerdown = (e) => {
    if (![0, 1].includes(e.button) || (e.button === 0 && e.ctrlKey && isMacPlatform()) || !ready()) return;
    if (e.pointerType === 'touch') {
      if (touches.size >= 2 || (drag && !touches.size)) return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    } else if (drag || touches.size) return;
    board.setPointerCapture(e.pointerId);
    focus();
    e.preventDefault();
    if (touches.size === 2) {
      rollbackDrag();
      drag = null;
      pinch = touchPair();
      return;
    }
    const id = e.target.closest('[data-object]')?.dataset.object,
      key = e.target.closest('[data-handle]')?.dataset.handle;
    const kind =
      space || e.button === 1 || mode === 'pan'
        ? 'pan'
        : placing
          ? 'place'
          : mode === 'orbit' || !id
            ? 'orbit'
            : key !== undefined
              ? 'handle'
              : 'object';
    drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      startX: e.clientX,
      startY: e.clientY,
      kind,
      target: id,
      key,
      moved: false,
      extend: e.shiftKey || e.metaKey,
      az: model.azimuth,
      el: model.elevation,
    };
    if (kind === 'handle' || kind === 'object') {
      const o = model.objects.find((o) => o.id === id);
      if (!o) return;
      drag.dimension = dimensions(o).find((h) => h.key === key);
      if (drag.dimension) return;
      const pair = handlePoints(o).find(([k]) => k === key) || handlePoints(o)[0];
      if (pair) {
        const base = worldPoint(o, pair[1]),
          axis = axes.findIndex((k) => !constructionPlane.includes(k));
        drag.anchor = base;
        drag.offset = base[axis];
        drag.start = unproject3D(model, viewCoords(e.clientX, e.clientY), constructionPlane, drag.offset);
      }
    }
  };
  board.onpointermove = (e) => {
    if (touches.has(e.pointerId)) {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && touches.size === 2) {
        const n = touchPair();
        pan(n.x - pinch.x, n.y - pinch.y);
        if (n.d > 0.1 && pinch.d > 0.1) zoom(n.d / pinch.d, n);
        pinch = n;
        return;
      }
    }
    if (!drag) {
      if (placing) {
        hover = pointAt(e.clientX, e.clientY);
        readout.textContent = hover ? hover.map((v) => Number(v.toFixed(2))).join(', ') : '';
        drawOverlay();
      }
      return;
    }
    if (e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.startX,
      dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    if (!drag.moved) {
      drag.moved = true;
      drag.before = clone(model);
      if (drag.kind === 'object' && !selected.has(drag.target)) {
        selected = new Set([drag.target]);
        tab = 'properties';
        inspector();
      }
    }
    if (drag.kind === 'pan') {
      pan(e.clientX - drag.x, e.clientY - drag.y);
      drag.x = e.clientX;
      drag.y = e.clientY;
      return;
    }
    if (drag.kind === 'orbit') {
      orient(drag.az + dx * 0.52, drag.el + dy * 0.44);
      schedule();
      return;
    }
    if (drag.dimension) {
      const o = model.objects.find((o) => o.id === drag.target),
        d = drag.dimension;
      const base = project3D(model, worldPoint(o, d.base)),
        end = project3D(model, worldPoint(o, add(d.base, d.direction)));
      const vx = end[0] - base[0],
        vy = end[1] - base[1],
        cursor = viewCoords(e.clientX, e.clientY),
        start = viewCoords(drag.startX, drag.startY);
      const length = vx * vx + vy * vy;
      if (length > 1e-12) {
        const t = d.value + ((cursor[0] - start[0]) * vx + (cursor[1] - start[1]) * vy) / length;
        const value = round(clamp(snap ? Math.round(t / spacing) * spacing : t, d.min, d.max));
        if (o.kind === 'circle') o.radius = value;
        else o.surface[d.key.slice('dimension-'.length)] = value;
        readout.textContent = d.label + ' ' + value;
        schedule();
      }
      return;
    }
    if (!['handle', 'object'].includes(drag.kind)) return;
    if (!drag.start) {
      if (!constructed.has(model.objects.find((o) => o.id === drag.target)?.kind))
        report('This work plane is edge-on. Change the plane or orbit the view.');
      return;
    }
    const pointer = unproject3D(model, viewCoords(e.clientX, e.clientY), constructionPlane, drag.offset);
    if (!pointer) return;
    const p = snapPoint(add(drag.anchor, sub(pointer, drag.start)), drag.offset, selected);
    const o = model.objects.find((o) => o.id === drag.target);
    if (constructed.has(o.kind)) return;
    const original = drag.before.objects.find((v) => v.id === o.id);
    if (drag.kind === 'handle' && drag.key !== 'origin') {
      const q = localPoint(original, p).map(round);
      if (o.kind === 'plane') o.points = editPlaneVertex(original.points, Number(drag.key), q);
      else if (o.points) o.points[Number(drag.key)] = q;
      else o[drag.key] = q;
    } else {
      const delta = sub(p, drag.anchor);
      for (const obj of objects())
        if (!constructed.has(obj.kind)) {
          const base = drag.before.objects.find((v) => v.id === obj.id);
          obj.origin = add(base.origin, delta).map(round);
        }
    }
    readout.textContent = p.map((n) => Number(n.toFixed(2))).join(', ');
    schedule();
  };
  function endPointer(e, cancelled = false) {
    if (touches.delete(e.pointerId)) pinch = null;
    if (!drag || drag.id !== e.pointerId) return;
    const g = drag;
    if (cancelled) rollbackDrag();
    drag = null;
    if (cancelled) {
      schedule();
      return;
    }
    if (!g.moved) {
      if (g.kind === 'place') {
        const p = placementAt(e);
        if (p) {
          if (placing === 'polygon' && vertices.length >= 3) {
            const [x, y] = viewCoords(e.clientX, e.clientY),
              first = project3D(model, vertices[0]);
            if (Math.hypot(x - first[0], y - first[1]) <= 10 * unit()) {
              makeDrawing();
              return;
            }
          }
          if (vertices.length && Math.hypot(...sub(vertices.at(-1), p)) < 1e-7) return;
          vertices.push(p);
          if (vertices.length === drawing[placing]) makeDrawing();
          else {
            drawHint();
            controls();
            drawOverlay();
          }
        }
      } else if (g.kind === 'object' || g.kind === 'handle') {
        const ids = g.extend ? new Set(selected) : new Set();
        if (ids.has(g.target)) ids.delete(g.target);
        else ids.add(g.target);
        select([...ids]);
      } else if (g.kind === 'orbit' && mode === 'select') select([]);
    } else if (['object', 'handle', 'orbit'].includes(g.kind)) {
      if (!commit()) {
        model = clone(saved);
        refresh();
      }
    }
    schedule();
  }
  board.ondblclick = (e) => {
    if (placing === 'polyline' || placing === 'polygon') {
      e.preventDefault();
      makeDrawing();
    }
  };
  board.onpointerup = (e) => endPointer(e);
  board.onpointercancel = board.onlostpointercapture = (e) => endPointer(e, true);
  board.onauxclick = (e) => {
    if (e.button === 1) e.preventDefault();
  };
  function finishTwist() {
    if (twist !== null) {
      twist = null;
      commit();
    }
  }
  const detach = attachViewportGestures(board, {
    pan,
    zoom,
    active: () => !drag,
    rotate(degrees) {
      twist = (twist ?? model.azimuth) + degrees;
      orient(twist, model.elevation);
      schedule();
    },
  });
  document.addEventListener('gestureend', finishTwist);
  window.addEventListener('blur', finishTwist);
  function contextActions(e) {
    const id = e?.target?.closest('[data-object]')?.dataset.object;
    if (id && !selected.has(id)) select([id]);
    return selected.size
      ? [
          ['Duplicate', duplicate],
          ['Delete', remove],
        ]
      : [['Add object…', choose]];
  }
  board.oncontextmenu = (e) => {
    if (!embedding) return;
    e.preventDefault();
    openViewportMenu(board, { x: e.clientX, y: e.clientY }, [
      ...contextActions(e),
      ['Fit scene', () => viewAction('fit')],
    ]);
  };
  function keydown(e) {
    if (e.isComposing || e.target.closest('input,textarea,select,[contenteditable]')) return;
    if (e.target !== board && !stage.contains(e.target)) return;
    const mod = e.metaKey || e.ctrlKey,
      key = e.key.toLowerCase();
    if (key === ' ') {
      space = true;
      board.classList.add('s3-grab');
    } else if (embedding && mod && key === 'z') localHistory(!e.shiftKey);
    else if (mod && key === 'd') duplicate();
    else if (mod && key === 'a')
      select(
        model.objects.map((o) => o.id),
        false,
      );
    else if (mod && (!embedding || !['+', '=', '-', '0'].includes(key))) return;
    else if (['+', '=', '-', '0', 'f'].includes(key))
      viewAction(
        {
          '=': 'zoom-in',
          '+': 'zoom-in',
          '-': 'zoom-out',
          0: 'actual-size',
          f: e.shiftKey ? 'fit-selection' : 'fit',
        }[key],
      );
    else if (key === 'delete' || key === 'backspace') remove();
    else if (key === 'escape') {
      if (drag) {
        rollbackDrag();
        drag = null;
      }
      stopDraw();
    } else if (key === 'enter' && placing) makeDrawing();
    else if (key === 'v') setMode('select');
    else if (key === 'h') setMode('pan');
    else if (key === 'o') setMode('orbit');
    else if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(key)) {
      const d = e.shiftKey ? 15 : 5;
      orient(
        model.azimuth + ({ arrowleft: -d, arrowright: d }[key] || 0),
        model.elevation + ({ arrowdown: -d, arrowup: d }[key] || 0),
      );
      commit();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }
  board.onkeydown = keydown;
  function liftSpace(e) {
    if (e.type === 'blur' || e.key === ' ') {
      space = false;
      board.classList.remove('s3-grab');
    }
  }
  function holdSpace(e) {
    if (
      e.key === ' ' &&
      board.matches(':hover') &&
      !e.target.closest?.('input,textarea,button,select,[contenteditable]') &&
      (!document.querySelector('dialog[open]') || board.closest('dialog[open]'))
    ) {
      space = true;
      board.classList.add('s3-grab');
      e.preventDefault();
    }
  }
  window.addEventListener('keydown', holdSpace);
  window.addEventListener('keyup', liftSpace);
  window.addEventListener('blur', liftSpace);
  const resize = new ResizeObserver(() => {
    if (!dead) drawOverlay();
  });
  resize.observe(board);
  const unsub = onLabelsReady(schedule);
  refresh();
  paint();
  return {
    update,
    viewAction,
    contextActions,
    value() {
      if (!commit(false)) throw new Error(errorLabel.textContent || 'Check the highlighted field.');
      return clone(saved);
    },
    destroy() {
      dead = true;
      if (frame) cancelAnimationFrame(frame);
      picker?.close();
      unsub();
      resize.disconnect();
      detach();
      document.removeEventListener('gestureend', finishTwist);
      window.removeEventListener('blur', finishTwist);
      window.removeEventListener('keydown', holdSpace);
      window.removeEventListener('keyup', liftSpace);
      window.removeEventListener('blur', liftSpace);
      root.remove();
    },
  };
}
export function openSceneDialog({ model = sceneDefaults(), onInsert } = {}) {
  const host = el('div', { class: 's3-insert' });
  let ui,
    busy = false;
  const box = modal('Insert 3D scene', host, {
    wide: true,
    action: 'Insert scene',
    accept: async () => {
      const value = ui.value();
      busy = true;
      host.inert = true;
      const buttons = box.querySelectorAll('.dialog-head button,.dialog-foot button:not(.primary)');
      buttons.forEach((b) => (b.disabled = true));
      try {
        await onInsert(value);
      } finally {
        busy = false;
        host.inert = false;
        buttons.forEach((b) => (b.disabled = false));
      }
    },
  });
  box.classList.add('s3-dialog');
  ui = mountSceneWorkspace(host, { model, embedding: true });
  box.addEventListener('cancel', (e) => {
    if (busy) e.preventDefault();
  });
  box.addEventListener('close', () => ui.destroy(), { once: true });
  return box;
}
