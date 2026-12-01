import { el, button, modal } from './dom.mjs';
import { drawDiagram } from './diagram-display.mjs';
import { attachViewportGestures, isMacPlatform } from './viewport-gestures.mjs';
import {
  diagramSubset,
  duplicate,
  withDependents,
  atCell,
  objectAt,
  moveObjects,
  normalizePosition,
  nextShift,
  freshId,
  members,
  member,
  squareCorners,
  completeSquare,
  stampCorner,
  reverseArrow,
} from './diagram-edit.mjs';
import { expandMathShorthands } from './math-shorthand.mjs';
import { attachShorthandInput, openShorthandReference } from './shorthand-ui.mjs';
import { svg, toolButton, properties, keyboardGuide, layoutDialog } from './diagram-controls.mjs';
import { readDiagram, writeDiagram } from './diagram-model.mjs';
import { cornerSymbol } from './diagram-corners.mjs';

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const editable = (t) => t?.closest?.('input,select,textarea,[contenteditable=true]');
const clipboardType = 'application/x-tikz-studio-diagram+json';
const help = {
  select: 'Double-click a cell to place an object. Drag a connector to draw an arrow.',
  object: 'Choose a cell and enter its LaTeX label.',
  arrow: 'Choose a source, then a target. An arrow can be an endpoint.',
  pan: 'Drag or scroll to pan. Pinch to zoom.',
};
export function mountDiagramWorkspace(host, options) {
  let model = options.model,
    mathPreamble = options.mathPreamble || '';
  let mode = model.nodes.length ? 'select' : 'object',
    selection = new Set(),
    cursor = { row: 0, col: 0 },
    origin = null,
    labelIndex = 0;
  let scene,
    camera = null,
    shiftedOrigin = null,
    zoom = 1,
    box = { w: 1, h: 1 },
    gesture = null,
    live = null,
    editing = null,
    dialog = null;
  let frame = 0,
    dead = false,
    grid = true,
    hover = null,
    space = false,
    pinch = null,
    lastTap = null;
  const touches = new Map();
  const root = el('section', { class: 'dw', 'aria-label': 'Visual diagram workspace' });
  const bar = el('header', { class: 'dw-bar' }),
    stage = el('div', { class: 'dw-stage' }),
    foot = el('footer', { class: 'dw-foot' });
  const board = svg(
    'svg',
    { class: 'dw-board', role: 'application', tabindex: 0, 'aria-label': 'Commutative diagram canvas' },
    stage,
  );
  const overlay = svg('g', { 'data-dw-overlay': '', 'pointer-events': 'none' }, board);
  const active = (id) => member(model, id),
    only = () => (selection.size === 1 ? active([...selection][0]) : null);
  const status = el('span', { class: 'dw-hint', role: 'status', 'aria-live': 'polite' });
  const notice = (msg = '') => {
    status.textContent = msg || help[mode];
    if (msg) options.onStatus?.(msg);
  };
  const guard =
    (fn) =>
    (...args) => {
      try {
        return fn(...args);
      } catch (error) {
        notice(error.message);
        return false;
      }
    };
  const modes = el('div', { class: 'dw-modes', role: 'group', 'aria-label': 'Diagram tools' });
  const toolButtons = new Map();
  for (const [key, title, icon, hotkey] of [
    ['select', 'Select', 'select', 'V'],
    ['object', 'Object', 'point', 'O'],
    ['arrow', 'Arrow', 'arrow', 'A'],
    ['pan', 'Pan', 'pan', 'H'],
  ]) {
    const b = toolButton(title + ' tool (' + hotkey + ')', icon, () => setMode(key), title);
    b.dataset.mode = key;
    toolButtons.set(key, b);
    modes.append(b);
  }
  const diagrams = el('select', { 'aria-label': 'Active commutative diagram' });
  function setDiagrams(list, index) {
    const names = (list || []).map((d, i) => (typeof d === 'string' ? d : d.name || 'Diagram ' + (i + 1)));
    diagrams.replaceChildren(...names.map((n, i) => el('option', { value: i }, n)));
    diagrams.value = String(index || 0);
    diagrams.hidden = names.length <= 1;
  }
  setDiagrams(options.diagrams, options.diagramIndex);
  diagrams.onchange = () => {
    finishEditor(true);
    options.onSelectDiagram?.(Number(diagrams.value));
  };
  const source = toolButton('Open diagram source', 'source', () => {
    finishEditor(true);
    options.onSource?.();
  });
  const more = button('', () => menu(), { title: 'Diagram actions', 'aria-label': 'Diagram actions' });
  const dots = svg('svg', { class: 'icon', viewBox: '0 0 24 24', 'aria-hidden': true }, more);
  for (const x of [4, 12, 20])
    svg('circle', { cx: x, cy: 12, r: 1.8, fill: 'currentColor', stroke: 'none' }, dots);
  const done = button(
    'Done',
    () => {
      if (finishEditor(true) !== false) options.onClose?.();
    },
    { class: 'dw-done' },
  );
  bar.append(diagrams, modes, el('div', { class: 'dw-gap' }), source, more, done);
  const selector = el('select', { 'aria-label': 'Diagram selection', title: 'Select an object or arrow' });
  selector.onchange = () => {
    select(selector.value ? [selector.value] : [], true);
    board.focus();
  };
  const rename = toolButton(
    'Edit LaTeX label',
    'label',
    () => {
      if (only()) startEditor(only().id);
    },
    'Label',
  );
  const style = toolButton('Diagram item properties', 'inspector', () => openProperties(), 'Properties');
  const context = button('Actions', () => menu(true), { 'aria-label': 'Selection actions' });
  const group = el('div', { class: 'dw-context' }, selector, rename, style, context);
  const scales = el(
    'div',
    { class: 'dw-view' },
    toolButton('Zoom out diagram', 'zoom-out', () => setZoom(zoom / 1.25)),
    toolButton('Zoom in diagram', 'zoom-in', () => setZoom(zoom * 1.25)),
    toolButton('Fit diagram', 'fit', fit),
  );
  foot.append(group, scales);
  root.append(bar, stage, status, foot);
  host.replaceChildren(root);
  function selectedState() {
    const item = only(),
      list = members(model);
    selector.replaceChildren(
      el('option', { value: '' }, selection.size > 1 ? selection.size + ' selected' : 'Diagram'),
      ...list.map((o, i) =>
        el(
          'option',
          { value: o.id },
          cornerSymbol(o.label) !== o.label
            ? 'Corner mark'
            : (o.from != null ? 'Arrow ' : 'Object ') + (o.label || (o.from != null ? arrowName(o) : i + 1)),
        ),
      ),
    );
    selector.value = item?.id || '';
    rename.hidden = style.hidden = !item;
    context.hidden = !selection.size;
  }
  function arrowName(a) {
    const label = (id) => {
      const o = active(id);
      return o?.label || (o?.from ? 'arrow' : '•');
    };
    return label(a.from) + ' → ' + label(a.to);
  }
  function select(ids, focusCell = false) {
    const previous = only()?.id;
    selection = new Set([...ids].filter((id) => active(id)));
    const o = only();
    if (previous !== o?.id || labelIndex > (o?.extraLabels || []).length) labelIndex = 0;
    if (focusCell && o?.row != null) cursor = { row: o.row, col: o.col };
    selectedState();
    queue();
  }
  function setMode(k) {
    if (finishEditor(true) === false) return;
    cancelGesture();
    mode = k;
    origin = k === 'arrow' && only() ? { id: only().id } : null;
    for (const [m, b] of toolButtons) b.setAttribute('aria-pressed', String(m === mode));
    board.dataset.mode = mode;
    notice(origin ? 'Choose the target object, arrow or empty cell.' : '');
    queue();
    board.focus({ preventScroll: true });
  }
  function commit(next, ids = selection) {
    const shift = normalizePosition(next);
    const result = options.onChange?.(next);
    if (result === false) throw new Error('The diagram could not be changed.');
    model = result?.nodes ? result : next;
    if (shift.row || shift.col) {
      cursor = { row: cursor.row + shift.row, col: cursor.col + shift.col };
      shiftedOrigin = shift;
    }
    live = null;
    select(ids);
    notice();
    return model;
  }
  function change(fn, ids = selection) {
    const copy = structuredClone(model);
    if (fn(copy) === false) return false;
    commit(copy, ids);
    return true;
  }
  function openProperties() {
    const o = only();
    if (!o) return;
    dialog = properties(o, o.from != null ? 'arrow' : 'object', {
      labelIndex,
      model,
      mathPreamble,
      preview: (item) => {
        live = structuredClone(model);
        Object.assign(member(live, o.id), item);
        queue();
      },
      apply: (item) => {
        change((d) => Object.assign(member(d, o.id), item));
      },
      reset: () => {
        live = null;
        queue();
      },
    });
    watchDialog();
  }
  function watchDialog() {
    const box = dialog;
    box?.addEventListener(
      'close',
      () => {
        if (dialog === box) dialog = null;
        if (!editing && !dialog?.open && !dead) board.focus({ preventScroll: true });
      },
      { once: true },
    );
  }
  function menu(contextual = false) {
    const list = el('div', { class: 'dw-menu' });
    dialog = modal(contextual ? 'Selection actions' : 'Diagram', list);
    watchDialog();
    const box = dialog;
    const add = (label, fn) =>
      list.append(
        button(
          label,
          guard(() => {
            box.close();
            return fn();
          }),
        ),
      );
    if (contextual && selection.size) {
      const square = squareCorners(model, selection);
      if (square?.selected === 3)
        add('Complete square', () => {
          const draft = structuredClone(model),
            v = completeSquare(draft, selection);
          startEditor(v.id, undefined, null, 0, draft);
        });
      if (square?.selected === 4) {
        for (const k of ['pullback', 'pushout'])
          add(k === 'pullback' ? 'Mark pullback' : 'Mark pushout', () => {
            const d = structuredClone(model),
              id = stampCorner(d, selection, k);
            commit(d, [id]);
          });
      }
      if (only()) add('Edit label', () => startEditor(only().id));
      if (only()) add('Properties', openProperties);
      if (only()?.from != null) {
        add('Add arrow label', () => {
          const o = only();
          startEditor(o.id, undefined, null, o.label ? (o.extraLabels || []).length + 1 : 0);
        });
        if (labelIndex > 0)
          add('Remove this label', () =>
            change((d) => {
              member(d, only().id).extraLabels.splice(labelIndex - 1, 1);
              labelIndex = 0;
            }),
          );
      }
      if (only()) add('Connect from selection', () => setMode('arrow'));
      if (only()) add('Add loop', () => makeConnection({ id: only().id }, { id: only().id }));
      if ([...selection].some((id) => active(id)?.from != null)) add('Reverse arrows', reverse);
      add('Duplicate selection', duplicateSelected);
      add('Delete selection', removeSelected);
      return;
    }
    if (model.arrows.length)
      add('Take opposite diagram', () =>
        change((d) => {
          const ids = new Set(d.nodes.map((n) => n.id));
          for (const a of d.arrows) if (ids.has(a.from) && ids.has(a.to)) reverseArrow(a);
        }),
      );
    add('Diagram spacing', () => {
      dialog = layoutDialog(model, (r, c) =>
        change((d) => {
          d.rowSep = r;
          d.colSep = c;
        }),
      );
      watchDialog();
    });
    add(grid ? 'Hide placement grid' : 'Show placement grid', () => {
      grid = !grid;
      queue();
    });
    if (options.onAddDiagram) add('Add diagram to document', options.onAddDiagram);
    if (options.onShare) add('Copy diagram link', options.onShare);
    add('Math shorthands', () => {
      dialog = openShorthandReference();
      watchDialog();
    });
    add('Keyboard shortcuts', () => {
      dialog = keyboardGuide();
      watchDialog();
    });
  }
  function reverse() {
    change((d) => {
      for (const a of d.arrows) if (selection.has(a.id)) reverseArrow(a);
    });
  }
  function removeSelected() {
    if (!selection.size) return;
    const ids = withDependents(model, selection);
    change((d) => {
      d.nodes = d.nodes.filter((n) => !ids.has(n.id));
      d.arrows = d.arrows.filter((a) => !ids.has(a.id));
    }, []);
    notice('Deleted ' + ids.size + (ids.size === 1 ? ' item.' : ' items.'));
    board.focus();
  }
  function duplicateSelected() {
    if (!selection.size) return;
    const d = structuredClone(model),
      newIds = duplicate(d, diagramSubset(model, selection, false));
    commit(d, newIds);
  }
  function fit() {
    camera = null;
    zoom = 1;
    queue();
  }
  function viewAction(command) {
    if (!camera || editing || dialog?.open || gesture || pinch) return false;
    if (command === 'fit-selection' && selection.size) {
      const bounds = [...board.querySelectorAll('[data-diagram-id]')]
        .filter((g) => selection.has(g.dataset.diagramId))
        .map((g) => g.getBBox());
      if (bounds.length) {
        const x = Math.min(...bounds.map((b) => b.x)),
          y = Math.min(...bounds.map((b) => b.y));
        fitTo(
          {
            x,
            y,
            width: Math.max(...bounds.map((b) => b.x + b.width)) - x,
            height: Math.max(...bounds.map((b) => b.y + b.height)) - y,
          },
          3,
        );
        queue();
        return true;
      }
    }
    if (command === 'fit' || command === 'fit-selection') fit();
    else if (command === 'actual-size') setZoom(1);
    else if (command === 'zoom-in') setZoom(zoom * 1.25);
    else if (command === 'zoom-out') setZoom(zoom / 1.25);
    else return false;
    return true;
  }
  function contextActions(e) {
    const hit = e?.target.closest?.('[data-diagram-id], [data-dw-item]');
    const id = hit?.dataset.diagramId || hit?.dataset.dwItem;
    if ((e && !active(id)) || finishEditor(true, false) === false) return [];
    if (id && !selection.has(id)) select([id], true);
    if (!selection.size) return [];
    if (hit) labelIndex = Number(hit.dataset.diagramLabel) || 0;
    board.focus({ preventScroll: true });
    const actions = [];
    if (only()) actions.push(['Edit label', () => startEditor(only().id)], ['Properties', openProperties]);
    if ([...selection].some((i) => active(i)?.from != null)) actions.push(['Reverse arrows', reverse]);
    actions.push(['Duplicate selection', duplicateSelected], ['Delete selection', removeSelected]);
    return actions.map(([label, fn]) => [label, guard(fn)]);
  }
  function viewBox() {
    const rect = stage.getBoundingClientRect();
    box = { w: Math.max(1, rect.width), h: Math.max(1, rect.height) };
    if (!camera) camera = { x: 0, y: 0 };
    const w = box.w / zoom,
      h = box.h / zoom;
    board.setAttribute('viewBox', [camera.x - w / 2, camera.y - h / 2, w, h].join(' '));
  }
  function fitTo(bounds, limit = box.w > 660 ? 1.75 : 1.5) {
    const b = bounds || { x: -45, y: -40, width: 90, height: 80 };
    camera = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    zoom = clamp(
      Math.min(limit, (box.w - 58) / Math.max(1, b.width), (box.h - 58) / Math.max(1, b.height)),
      0.08,
      limit,
    );
    viewBox();
  }
  function world(p) {
    const rect = board.getBoundingClientRect();
    return {
      x: camera.x + (p.x - rect.left - rect.width / 2) / zoom,
      y: camera.y + (p.y - rect.top - rect.height / 2) / zoom,
    };
  }
  function screen(p) {
    return { x: box.w / 2 + (p.x - camera.x) * zoom, y: box.h / 2 + (p.y - camera.y) * zoom };
  }
  function setZoom(value, p) {
    if (!camera) return;
    const anchor = p && world(p);
    zoom = clamp(value, 0.08, 4);
    if (anchor) {
      const shifted = world(p);
      camera.x += anchor.x - shifted.x;
      camera.y += anchor.y - shifted.y;
    }
    queue();
  }
  function queue() {
    if (frame || dead) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      render();
    });
  }
  function render() {
    if (dead) return;
    const auto = !camera;
    viewBox();
    const drawing = live || model;
    const paint = () =>
      drawDiagram(board, drawing, {
        selected: selection,
        focusCell: mode === 'pan' ? null : cursor,
        showGrid: grid,
        connectingFrom: origin?.id,
        mathPreamble,
        onMetricsChange: queue,
      });
    scene = paint();
    if (shiftedOrigin) {
      const delta = scene.gridPoint(shiftedOrigin.row, shiftedOrigin.col);
      camera.x += delta.x;
      camera.y += delta.y;
      shiftedOrigin = null;
      viewBox();
      scene = paint();
    }
    if (auto) {
      fitTo(scene.bounds);
      scene = paint();
    }
    overlay.replaceChildren();
    board.append(overlay);
    drawOverlay();
    placeEditor();
  }
  function endOf(ref) {
    return ref?.id ? scene.pointOf(ref.id) : ref && scene.gridPoint(ref.row, ref.col);
  }
  function handle(p, type, id, shape = 'circle', title = '') {
    if (!p || !Number.isFinite(p.x + p.y)) return;
    const g = svg(
      'g',
      {
        'data-dw-handle': type,
        'data-dw-item': id,
        'pointer-events': 'all',
        class: 'dw-handle dw-' + type,
        transform: 'translate(' + p.x + ' ' + p.y + ') scale(' + 1 / zoom + ')',
      },
      overlay,
    );
    svg('title', {}, g).textContent = title;
    svg('circle', { r: 12, fill: 'transparent', stroke: 'none' }, g);
    if (shape === 'plus') {
      svg('circle', { r: 7, class: 'dw-port' }, g);
      svg('path', { d: 'M-3 0H3 M0 -3V3', class: 'dw-port-cross' }, g);
    } else if (shape === 'diamond') svg('path', { d: 'M0 -5.5 5.5 0 0 5.5 -5.5 0 Z', class: 'dw-grip' }, g);
    else svg('circle', { r: 4.8, class: 'dw-grip' }, g);
  }
  function drawOverlay() {
    if (!scene) return;
    const item = only(),
      busy = gesture?.moved || !!editing;
    if (item && !busy && mode === 'select') {
      const p = scene.pointOf(item.id);
      if (item.row != null && p) {
        const n = scene.nodeBox(item.id);
        handle(
          { x: (n ? n.x + n.width : p.x + 12) + 13 / zoom, y: p.y },
          'connect',
          item.id,
          'plus',
          'Drag to connect',
        );
      } else if (p) {
        const a = scene.edgeAt(item.id, 0.02),
          b = scene.edgeAt(item.id, 0.98),
          m = scene.edgeAt(item.id, 0.5);
        handle(a, 'from', item.id, 'circle', 'Reconnect source');
        handle(b, 'to', item.id, 'circle', 'Reconnect target');
        if (m) {
          handle(m, 'bend', item.id, 'diamond', 'Drag to bend');
          const len = Math.hypot(m.dx, m.dy) || 1;
          handle(
            { x: m.x + ((m.dy / len) * 19) / zoom, y: m.y - ((m.dx / len) * 19) / zoom },
            'connect',
            item.id,
            'plus',
            'Connect a higher cell',
          );
        }
      }
    }
    const start = gesture?.kind === 'connect' ? gesture.origin : origin;
    if (start) {
      const from = endOf(start),
        candidate = gesture?.target || hover;
      if (from) {
        svg('circle', { cx: from.x, cy: from.y, r: 9 / zoom, class: 'dw-origin' }, overlay);
        const dest = candidate && endOf(candidate);
        if (dest && distance(from, dest) > 2) {
          svg(
            'path',
            { d: 'M' + from.x + ' ' + from.y + ' L' + dest.x + ' ' + dest.y, class: 'dw-ghost-path' },
            overlay,
          );
          svg('circle', { cx: dest.x, cy: dest.y, r: 6 / zoom, class: 'dw-target' }, overlay);
        }
      }
    }
    if (gesture?.kind === 'reconnect') {
      const a = active(gesture.id),
        p = scene.pointOf(a[gesture.end === 'from' ? 'to' : 'from']),
        q = endOf(gesture.target);
      if (p && q)
        svg('path', { d: 'M' + p.x + ' ' + p.y + ' L' + q.x + ' ' + q.y, class: 'dw-ghost-path' }, overlay);
    }
    if (gesture?.kind === 'marquee' && gesture.moved) {
      const a = gesture.start,
        b = gesture.current;
      svg(
        'rect',
        {
          x: Math.min(a.x, b.x),
          y: Math.min(a.y, b.y),
          width: Math.abs(a.x - b.x),
          height: Math.abs(a.y - b.y),
          class: 'dw-marquee',
        },
        overlay,
      );
    }
  }

  function targetRef(e) {
    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-diagram-id]');
    if (hit && board.contains(hit) && active(hit.dataset.diagramId)) return { id: hit.dataset.diagramId };
    return scene.cellAt(...xy(world(pos(e))));
  }
  const xy = (p) => [p.x, p.y],
    pos = (e) => ({ x: e.clientX, y: e.clientY });
  function startEditor(id, seed, cell, index = labelIndex, base) {
    if (editing && finishEditor(true) === false) return;
    if (!scene) return;
    const draft = base || structuredClone(model);
    const object = cell ? objectAt(draft, cell) : member(draft, id);
    if (!object) return;
    if (object.from == null) index = 0;
    const extras = object.extraLabels || (index > 0 ? (object.extraLabels = []) : []);
    const item =
      index > 0
        ? (extras[index - 1] ??
          (extras[index - 1] = {
            label: '',
            side: object.side === 'right' ? 'left' : 'right',
            position: 0.55,
          }))
        : object;
    const current = item.label || '';
    const input = el('input', {
      value: seed ?? current,
      spellcheck: false,
      'aria-label': object.from != null ? 'Arrow LaTeX label' : 'Object LaTeX label',
      autocomplete: 'off',
    });
    attachShorthandInput(input);
    const form = el(
      'form',
      { class: 'dw-label-editor' },
      input,
      button('✓', () => finishEditor(true), { title: 'Apply label', 'aria-label': 'Apply label' }),
    );
    stage.append(form);
    editing = {
      id: object.id,
      index,
      input,
      form,
      draft,
      original: current,
      isNew: !!base || !active(object.id),
    };
    item.label = expandMathShorthands(input.value);
    live = draft;
    input.oninput = () => {
      item.label = expandMathShorthands(input.value);
      live = { ...draft };
      queue();
    };
    input.onkeydown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finishEditor(false);
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        const dir = e.shiftKey ? -1 : 1;
        if (finishEditor(true) !== false) cycle(dir);
      }
    };
    form.onsubmit = (e) => {
      e.preventDefault();
      finishEditor(true);
    };
    form.onfocusout = (e) => {
      if (!form.contains(e.relatedTarget) && editing?.form === form) finishEditor(true, false);
    };
    input.focus({ preventScroll: true });
    if (seed === undefined) input.select();
    render();
    placeEditor();
  }
  function placeEditor() {
    if (!editing || !scene) return;
    const { form, id, index } = editing,
      p = scene.labels.find((l) => l.arrow.id === id && l.index === index)?.center || scene.pointOf(id);
    if (!p) return;
    const local = screen(p),
      w = form.offsetWidth || 200,
      h = form.offsetHeight || 35;
    form.style.left = clamp(local.x - w / 2, 4, Math.max(4, box.w - w - 4)) + 'px';
    let y = local.y + 17;
    if (y + h > box.h - 4) y = local.y - h - 12;
    form.style.top = clamp(y, 3, Math.max(3, box.h - h - 3)) + 'px';
  }
  function finishEditor(save = true, focus = true) {
    if (!editing) return true;
    const old = editing;
    editing = null;
    live = null;
    const object = member(old.draft, old.id);
    const item = old.index > 0 ? object.extraLabels[old.index - 1] : object;
    if (save) item.label = expandMathShorthands(old.input.value);
    if (save && (old.isNew || item.label !== old.original)) {
      try {
        if (old.index > 0 && !item.label) object.extraLabels.splice(old.index - 1, 1);
        commit(old.draft, [object.id]);
        labelIndex = item.label ? old.index : 0;
      } catch (error) {
        editing = old;
        live = old.draft;
        notice(error.message);
        old.input.focus();
        return false;
      }
    } else if (save) select([old.id], true);
    old.form.remove();
    if (focus) board.focus({ preventScroll: true });
    queue();
    return true;
  }
  function makeConnection(a, b) {
    const draft = structuredClone(model);
    const endpoint = (ref) => ref.id || objectAt(draft, ref).id;
    const from = endpoint(a),
      to = endpoint(b);
    const id = freshId(),
      loop = from === to;
    const existing = draft.arrows.filter((e) => e.from === from && e.to === to),
      reverse = draft.arrows.filter((e) => e.from === to && e.to === from);
    const higher = [from, to].some((ep) => draft.arrows.some((e) => e.id === ep));
    const arrow = { id, from, to, label: '', side: 'left', style: higher ? 'double' : 'solid' };
    if (loop) arrow.loopAngle = 90 - existing.length * 55;
    else if (existing.length) arrow.shift = nextShift(draft, from, to);
    else if (reverse.length && reverse.every((e) => !(e.bend || e.shift))) arrow.bend = 25;
    draft.arrows.push(arrow);
    origin = null;
    hover = null;
    commit(draft, [id]);
    notice(higher ? 'Higher cell added.' : 'Arrow added.');
  }
  function finishConnection(a, b) {
    if (!a || !b) return;
    makeConnection(a, b);
  }
  function reconnect(id, end, target) {
    if (!target) return;
    const d = structuredClone(model),
      a = member(d, id),
      ep = target.id || objectAt(d, target).id;
    if (withDependents(d, [id]).has(ep)) throw new Error('An arrow cannot depend on itself.');
    if (a[end] === ep) return;
    a[end] = ep;
    commit(d, [id]);
  }
  function cancelGesture() {
    gesture = null;
    pinch = null;
    live = null;
    origin = null;
    hover = null;
    board.removeAttribute('data-dragging');
    queue();
  }
  function pointOn(e) {
    return world(pos(e));
  }
  function zoomPinch() {
    const [p, q] = [...touches.values()];
    if (!q) return;
    const center = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    const span = Math.max(3, distance(p, q));
    if (!pinch) {
      gesture = null;
      live = null;
      hover = null;
      board.removeAttribute('data-dragging');
      pinch = { zoom, span, anchor: world(center) };
    }
    zoom = clamp((pinch.zoom * span) / pinch.span, 0.08, 4);
    const here = world(center);
    camera.x += pinch.anchor.x - here.x;
    camera.y += pinch.anchor.y - here.y;
    queue();
  }
  board.onpointerdown = guard((e) => {
    if (e.button !== 0 && e.button !== 1) return;
    if (e.button === 0 && e.ctrlKey && e.pointerType !== 'touch' && isMacPlatform()) return;
    if (!scene) return;
    if (finishEditor(true, false) === false) return;
    board.focus({ preventScroll: true });
    try {
      board.setPointerCapture(e.pointerId);
    } catch {}
    if (e.pointerType === 'touch') {
      touches.set(e.pointerId, pos(e));
      if (touches.size >= 2) {
        zoomPinch();
        return;
      }
    }
    if (gesture) return;
    const pt = pointOn(e),
      cell = scene.cellAt(pt.x, pt.y);
    const handle = e.target.closest?.('[data-dw-handle]');
    const hit = e.target.closest?.('[data-diagram-id]'),
      id = hit?.dataset.diagramId;
    const base = { pointer: e.pointerId, start: pt, screen: pos(e), current: pt, cell, id, moved: false };
    cursor = { ...cell };
    if (e.button === 1 || mode === 'pan' || space) {
      gesture = { ...base, kind: 'pan', camera: { ...camera } };
      e.preventDefault();
      return;
    }
    if (handle) {
      const type = handle.dataset.dwHandle,
        target = handle.dataset.dwItem;
      if (type === 'connect') gesture = { ...base, kind: 'connect', origin: { id: target }, port: true };
      else if (type === 'bend') gesture = { ...base, kind: 'bend', id: target };
      else gesture = { ...base, kind: 'reconnect', id: target, end: type };
    } else if (mode === 'arrow' || origin || (e.altKey && id)) {
      gesture = { ...base, kind: 'connect', origin: origin || (id ? { id } : cell), chained: !!origin };
    } else if (mode === 'object') gesture = { ...base, kind: 'place' };
    else if (id) {
      const wasSelected = selection.has(id);
      if (e.shiftKey || e.metaKey) {
        const next = new Set(selection);
        wasSelected ? next.delete(id) : next.add(id);
        select(next);
      } else if (!wasSelected) select([id], true);
      const obj = active(id),
        label = e.target.closest?.('[data-diagram-label]');
      labelIndex = Number(label?.dataset.diagramLabel) || 0;
      gesture = {
        ...base,
        kind: obj?.row != null ? 'move' : label ? 'label' : 'edge',
        labelIndex,
        wasSelected,
        shift: e.shiftKey || e.metaKey,
        originalScene: scene,
      };
    } else {
      gesture = { ...base, kind: 'marquee', extend: e.shiftKey || e.metaKey, initial: new Set(selection) };
    }
    e.preventDefault();
    queue();
  });
  function bendAt(g, p) {
    const a = active(g.id);
    if (a.from === a.to) {
      const n = scene.pointOf(a.from);
      return { loopAngle: Math.round((Math.atan2(n.y - p.y, p.x - n.x) * 180) / Math.PI) };
    }
    const p1 = scene.pointOf(a.from),
      p2 = scene.pointOf(a.to);
    const dx = p2.x - p1.x,
      dy = p2.y - p1.y,
      len = Math.hypot(dx, dy);
    if (!len) return {};
    const offset = ((p.x - g.start.x) * dy - (p.y - g.start.y) * dx) / len;
    const initialSlope =
      a.curveHeightPt == null ? Math.tan(((a.bend || 0) * Math.PI) / 180) : (-6.63 * a.curveHeightPt) / len;
    const value = initialSlope + (4 * offset) / len;
    return { bend: clamp(Math.round((Math.atan(value) * 180) / Math.PI), -85, 85) };
  }
  function labelAt(g, p) {
    // The projection is along the displayed path, including loops and curved higher cells.
    let best,
      dist = Infinity,
      t = 0;
    for (let i = 0; i <= 80; i++) {
      const k = i / 80,
        pt = scene.edgeAt(g.id, k);
      if (!pt) continue;
      const d = distance(p, pt);
      if (d < dist) {
        dist = d;
        best = pt;
        t = k;
      }
    }
    if (!best) return {};
    const normal = (p.x - best.x) * best.dy - (p.y - best.y) * best.dx;
    return { position: t, side: dist * zoom < 6 ? 'center' : normal >= 0 ? 'left' : 'right' };
  }
  board.onpointermove = guard((e) => {
    if (touches.has(e.pointerId)) {
      touches.set(e.pointerId, pos(e));
      if (touches.size >= 2) {
        zoomPinch();
        return;
      }
      if (pinch) return;
    }
    if (!scene || !camera) return;
    const pt = pointOn(e),
      cell = scene.cellAt(pt.x, pt.y),
      g = gesture;
    if (!g) {
      if (origin) {
        hover = targetRef(e);
        queue();
      }
      return;
    }
    if (g.pointer !== e.pointerId) return;
    if (!g.moved && distance(pos(e), g.screen) < (e.pointerType === 'touch' ? 7 : 4)) return;
    g.moved = true;
    g.current = pt;
    board.dataset.dragging = g.kind;
    switch (g.kind) {
      case 'pan':
        camera = {
          x: g.camera.x - (e.clientX - g.screen.x) / zoom,
          y: g.camera.y - (e.clientY - g.screen.y) / zoom,
        };
        break;
      case 'connect':
      case 'reconnect':
        g.target = targetRef(e);
        break;
      case 'move': {
        const target = g.originalScene.cellAt(pt.x, pt.y);
        g.dr = target.row - g.cell.row;
        g.dc = target.col - g.cell.col;
        live = structuredClone(model);
        try {
          moveObjects(live, selection, g.dr, g.dc);
          g.blocked = false;
        } catch {
          live = null;
          g.blocked = true;
        }
        break;
      }
      case 'bend':
      case 'label':
        live = structuredClone(model);
        {
          const item = member(live, g.id);
          const target = g.kind === 'label' && g.labelIndex ? item.extraLabels[g.labelIndex - 1] : item;
          if (g.kind === 'bend' && item.curveHeightPt != null) delete item.curveHeightPt;
          Object.assign(target, g.kind === 'bend' ? bendAt(g, pt) : labelAt(g, pt));
        }
        break;
    }
    queue();
  });
  function tapCell(g, e) {
    const now = performance.now(),
      isDouble =
        lastTap && now - lastTap.time < 440 && distance(g.screen, lastTap.screen) < 12 && lastTap.id === g.id;
    lastTap = { time: now, screen: g.screen, id: g.id };
    if (mode === 'object' || isDouble) {
      lastTap = null;
      if (g.id) startEditor(g.id);
      else {
        const n = atCell(model, g.cell);
        n ? startEditor(n.id) : startEditor(null, undefined, g.cell);
      }
    } else if (!g.id) {
      select([]);
      notice();
    } else if (!g.shift) select([g.id], true);
  }
  board.onpointerup = guard((e) => {
    const wasPinch = !!pinch;
    touches.delete(e.pointerId);
    if (wasPinch) {
      if (!touches.size) pinch = null;
      gesture = null;
      queue();
      return;
    }
    const g = gesture;
    if (!g || g.pointer !== e.pointerId) return;
    let target = null;
    if (g.kind === 'connect' || g.kind === 'reconnect') target = targetRef(e);
    gesture = null;
    board.removeAttribute('data-dragging');
    const draft = live;
    live = null;
    // Never leave stale preview ink after a rejected edit.
    queue();
    if (g.kind === 'connect') {
      if (g.moved || g.chained) finishConnection(g.origin, target);
      else {
        origin = g.origin;
        hover = null;
        notice('Choose a target. Select the source again to make a loop.');
      }
    } else if (g.kind === 'reconnect') {
      if (g.moved) reconnect(g.id, g.end, target);
    } else if (g.kind === 'move' && g.moved) {
      if (g.blocked) notice('That cell already contains an object.');
      else if (draft && (g.dr || g.dc)) {
        cursor = { row: g.cell.row + g.dr, col: g.cell.col + g.dc };
        commit(draft);
      }
    } else if ((g.kind === 'bend' || g.kind === 'label') && g.moved && draft) commit(draft, [g.id]);
    else if (g.kind === 'marquee' && g.moved) {
      const rect = {
        x0: Math.min(g.start.x, g.current.x),
        x1: Math.max(g.start.x, g.current.x),
        y0: Math.min(g.start.y, g.current.y),
        y1: Math.max(g.start.y, g.current.y),
      };
      const ids = g.extend ? new Set(g.initial) : new Set();
      for (const o of members(model)) {
        const p = scene.pointOf(o.id);
        if (p && p.x >= rect.x0 && p.x <= rect.x1 && p.y >= rect.y0 && p.y <= rect.y1) ids.add(o.id);
      }
      select(ids);
    } else if (!g.moved && !['pan', 'bend', 'reconnect'].includes(g.kind)) tapCell(g, e);
  });
  function abortPointer(e) {
    if (touches.has(e.pointerId)) touches.delete(e.pointerId);
    if (gesture?.pointer === e.pointerId || pinch) {
      cancelGesture();
      touches.clear();
    }
  }
  board.onpointercancel = abortPointer;
  board.onlostpointercapture = (e) => {
    if (gesture?.pointer === e.pointerId) abortPointer(e);
  };
  const detachGestures = attachViewportGestures(board, {
    active: () => !dead && !!camera && !editing && !dialog?.open && !gesture && !pinch,
    pan(dx, dy) {
      camera.x -= dx / zoom;
      camera.y -= dy / zoom;
      queue();
    },
    zoom: (factor, center) => setZoom(zoom * factor, center),
  });

  function ensureVisible(p) {
    if (!p || !camera) return;
    const limitX = Math.max(1, box.w / 2 - 45) / zoom,
      limitY = Math.max(1, box.h / 2 - 40) / zoom;
    camera.x = p.x - clamp(p.x - camera.x, -limitX, limitX);
    camera.y = p.y - clamp(p.y - camera.y, -limitY, limitY);
    queue();
  }
  function cycle(direction) {
    const list = members(model);
    if (!list.length) return;
    let i = list.findIndex((o) => o.id === only()?.id);
    if (i < 0) i = direction > 0 ? -1 : 0;
    const item = list[(i + direction + list.length) % list.length];
    select([item.id], true);
    ensureVisible(scene.pointOf(item.id));
  }
  function enter() {
    const item = only();
    if (mode === 'arrow' || origin) {
      const cell = atCell(model, cursor);
      const ref = item ? { id: item.id } : cell ? { id: cell.id } : cursor;
      if (origin) finishConnection(origin, ref);
      else {
        origin = ref;
        notice('Navigate to the target and press Enter.');
        queue();
      }
    } else if (item) startEditor(item.id);
    else {
      const n = atCell(model, cursor);
      n ? startEditor(n.id) : startEditor(null, undefined, cursor);
    }
  }
  const arrows = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
  root.onkeydown = guard((e) => {
    if (e.isComposing || editable(e.target) || dialog?.open) return;
    const mod = e.metaKey || e.ctrlKey,
      k = e.key;
    if (mod) {
      if (k.toLowerCase() === 'a') {
        e.preventDefault();
        select(members(model).map((o) => o.id));
      } else if (k.toLowerCase() === 'd') {
        e.preventDefault();
        duplicateSelected();
      }
      return;
    }
    if (e.target !== board && !board.contains(e.target)) return;
    if (k === 'Tab' && (!selection.size || document.activeElement === board)) {
      // Tab leaves the drawing after its final item, so keyboard focus is never trapped.
      const list = members(model),
        i = list.findIndex((o) => o.id === only()?.id),
        dir = e.shiftKey ? -1 : 1;
      if (!list.length || (i >= 0 && (i + dir < 0 || i + dir >= list.length))) return;
      e.preventDefault();
      cycle(dir);
      return;
    }
    if (arrows[k]) {
      e.preventDefault();
      const [dr, dc] = arrows[k];
      if (e.shiftKey && selection.size) {
        change((d) => moveObjects(d, selection, dr, dc));
        const n = only();
        if (n?.row != null) cursor = { row: n.row, col: n.col };
      } else {
        cursor = { row: cursor.row + dr, col: cursor.col + dc };
        const n = atCell(model, cursor);
        select(n ? [n.id] : []);
        if (origin) hover = n ? { id: n.id } : cursor;
      }
      ensureVisible(scene.gridPoint(cursor.row, cursor.col));
      return;
    }
    if (k === 'Escape') {
      e.preventDefault();
      editing ? finishEditor(false) : setMode('select');
      return;
    }
    if (k === 'Enter') {
      e.preventDefault();
      enter();
      return;
    }
    if (k === 'Delete' || k === 'Backspace') {
      e.preventDefault();
      removeSelected();
      return;
    }
    if (k === ' ') {
      e.preventDefault();
      space = true;
      board.classList.add('dw-grabbing');
      return;
    }
    const fn = {
      v: () => setMode('select'),
      o: () => setMode('object'),
      a: () => setMode('arrow'),
      h: () => setMode('pan'),
      l: () => (only() ? startEditor(only().id) : enter()),
      r: reverse,
      f: fit,
      '+': () => setZoom(zoom * 1.25),
      '=': () => setZoom(zoom * 1.25),
      '-': () => setZoom(zoom / 1.25),
      '?': () => {
        dialog = keyboardGuide();
        watchDialog();
      },
    }[k.toLowerCase()];
    if (fn) {
      e.preventDefault();
      fn();
      return;
    }
    if (k.length === 1 && !e.altKey) {
      e.preventDefault();
      const o = only();
      o ? startEditor(o.id, k) : startEditor(null, k, cursor);
    }
  });
  const stopSpace = () => {
    space = false;
    board.classList.remove('dw-grabbing');
  };
  root.onkeyup = (e) => {
    if (e.key === ' ') stopSpace();
  };
  window.addEventListener('blur', stopSpace);
  root.addEventListener('focusout', (e) => {
    if (!root.contains(e.relatedTarget)) stopSpace();
  });
  function copy(e, cut = false) {
    if (editable(e.target) || !selection.size || !e.clipboardData) return;
    const subset = diagramSubset(model, selection),
      seed = '\\begin{tikzcd}\n\\end{tikzcd}';
    const copy = { nodes: subset.nodes.map((n) => ({ ...n })), arrows: subset.arrows.map((a) => ({ ...a })) };
    if (copy.nodes.length) {
      const minR = Math.min(...copy.nodes.map((n) => n.row)),
        minC = Math.min(...copy.nodes.map((n) => n.col));
      for (const n of copy.nodes) {
        n.row -= minR;
        n.col -= minC;
      }
    }
    const base = readDiagram(seed);
    const text = writeDiagram(seed, base, { ...base, ...copy });
    e.clipboardData.setData('text/plain', text);
    e.clipboardData.setData(clipboardType, JSON.stringify(copy));
    e.preventDefault();
    if (cut) removeSelected();
    else notice('Selection copied as TikZ.');
  }
  root.oncopy = guard((e) => copy(e));
  root.oncut = guard((e) => copy(e, true));
  root.onpaste = guard((e) => {
    if (editable(e.target) || !e.clipboardData) return;
    const raw = e.clipboardData.getData(clipboardType);
    if (!raw || raw.length > 4_000_000) return;
    e.preventDefault();
    const part = JSON.parse(raw);
    if (
      !Array.isArray(part.nodes) ||
      !Array.isArray(part.arrows) ||
      part.nodes.length + part.arrows.length > 5000 ||
      part.nodes.some(
        (n) => !Number.isInteger(n.row) || !Number.isInteger(n.col) || typeof n.id !== 'string',
      ) ||
      part.arrows.some(
        (a) => typeof a.id !== 'string' || typeof a.from !== 'string' || typeof a.to !== 'string',
      )
    )
      throw new Error('Invalid diagram selection.');
    const d = structuredClone(model),
      ids = duplicate(d, part, cursor);
    commit(d, ids);
  });
  const resize = new ResizeObserver(queue);
  resize.observe(stage);
  selectedState();
  setMode(mode);
  render();
  return {
    viewAction,
    contextActions,
    update(next, settings = {}) {
      if (dead) return;
      finishEditor(false, false);
      cancelGesture();
      if (dialog?.open) dialog.close();
      model = next;
      if ('mathPreamble' in settings) mathPreamble = settings.mathPreamble || '';
      if ('diagrams' in settings) setDiagrams(settings.diagrams, settings.diagramIndex);
      select(selection);
      queue();
    },
    destroy() {
      dead = true;
      detachGestures();
      window.removeEventListener('blur', stopSpace);
      editing = null;
      if (dialog?.open) dialog.close();
      resize.disconnect();
      cancelAnimationFrame(frame);
      touches.clear();
      host.replaceChildren();
    },
  };
}
