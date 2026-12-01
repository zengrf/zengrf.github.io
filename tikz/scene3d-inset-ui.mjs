import { curveProjection } from './scene3d-model.mjs';
import { el, field, button, modal } from './dom.mjs';
import { fitInsetData, insetGeometry, insetItem, normalizeInset } from './scene3d-inset.mjs';
import { expandMathShorthands } from './math-shorthand.mjs';
import { onLabelsReady, renderLabel } from './math-labels.mjs';

const ns = 'http://www.w3.org/2000/svg';
const round = (n) => +n.toFixed(6);
function svg(tag, attrs, ...children) {
  const n = document.createElementNS(ns, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v);
  n.append(...children);
  return n;
}
function select(label, options, value, apply) {
  const s = el('select', { 'aria-label': label }, ...options.map(([v, t]) => el('option', { value: v }, t)));
  s.value = String(value);
  s.onchange = () => apply(s.value);
  return s;
}
function input(label, value, fn, type = 'text', settings = {}) {
  const n = el('input', {
    type,
    value,
    'aria-label': label,
    ...(type === 'number' ? { step: 'any', required: true } : {}),
    ...settings,
  });
  n.onchange = () => {
    if (n.reportValidity()) fn(type === 'number' ? n.valueAsNumber : n.value);
  };
  return field(label, n);
}
function check(label, on, fn) {
  const n = el('input', { type: 'checkbox', checked: on });
  n.onchange = () => fn(n.checked);
  return el('label', { class: 's3-check' }, n, label);
}
// All edits in this dialog form one undo step in the parent TeX document.
export function openInsetEditor(
  source,
  onApply,
  objects = [],
  { title = 'Edit 2D inset', action = 'Apply to scene' } = {},
) {
  const curves = new Map(objects.filter((o) => o.kind === 'curve').map((o) => [o.id, o]));
  let draft = { ...structuredClone(source), ...normalizeInset(source) },
    selected = draft.items.length ? 0 : -1,
    vertex = 0,
    tool = '',
    pending = [],
    drag = null;
  let plotFrame,
    drawError = '',
    snapshot;
  const undo = [],
    redo = [];
  const board = svg('svg', {
    class: 'inset-sketch',
    viewBox: '0 0 540 360',
    role: 'application',
    tabindex: 0,
    'aria-label': 'Edit planar figure',
  });
  const props = el('div', { class: 'inset-element-props' }),
    tools = el('div', { class: 'inset-tools' }),
    rows = el('div', { class: 'inset-list' }),
    notice = el('output', { class: 'inset-status', role: 'status' });
  const container = el(
    'div',
    { class: 'inset-editor' },
    tools,
    el(
      'div',
      { class: 'inset-editor-body' },
      el('div', { class: 'inset-page' }, board, notice),
      el('aside', { class: 'inset-sidebar' }, rows, props),
    ),
  );
  const box = modal(title, container, {
    wide: true,
    action,
    accept: () => {
      if (!completeDraft()) return false;
      return onApply({ ...draft, ...normalizeInset(draft) });
    },
  });
  box.classList.add('inset-dialog');
  const removeMathListener = onLabelsReady(() => {
    if (box.open) paint();
  });
  box.addEventListener('close', removeMathListener, { once: true });
  const undoButton = button('Undo', () => history(true)),
    redoButton = button('Redo', () => history(false));
  function record(before) {
    undo.push(before);
    if (undo.length > 35) undo.shift();
    redo.length = 0;
    historyState();
  }
  function historyState() {
    undoButton.disabled = !undo.length;
    redoButton.disabled = !redo.length;
  }
  function mutate(fn, rebuild = true) {
    const before = structuredClone(draft);
    fn();
    record(before);
    if (rebuild) refresh();
    else paint();
  }
  function history(back) {
    const from = back ? undo : redo,
      to = back ? redo : undo;
    if (!from.length) return;
    to.push(draft);
    draft = from.pop();
    selected = Math.min(selected, draft.items.length - 1);
    cancelTool();
    historyState();
    refresh();
  }
  function completeDraft() {
    if (tool) {
      if (['polyline', 'polygon'].includes(tool) && pending.length >= (tool === 'polygon' ? 3 : 2)) finish();
      else {
        notice.textContent = 'Finish or cancel the current drawing first.';
        return false;
      }
    }
    const bad = props.querySelector('input:invalid');
    if (bad) {
      bad.focus();
      bad.reportValidity();
      return false;
    }
    return true;
  }
  function fresh(kind) {
    if (draft.items.length >= 128) {
      notice.textContent = 'An inset can hold 128 elements.';
      return;
    }
    if (!kind) return;
    if (kind === 'projection') {
      const source = curves.values().next().value;
      if (!source) {
        notice.textContent = 'Add a 3D space curve to the scene first.';
        return;
      }
      mutate(() => {
        draft.items.push({ ...insetItem(kind), sourceId: source.id, name: source.name + ' projection' });
        selected = draft.items.length - 1;
        vertex = 0;
      });
      return;
    }
    if (kind === 'curve') {
      mutate(() => {
        draft.items.push({ ...insetItem('curve'), tmin: draft.xmin, tmax: draft.xmax });
        selected = draft.items.length - 1;
        vertex = 0;
      });
      return;
    }
    tool = kind;
    pending = [];
    paint();
    board.focus();
  }
  const add = select(
    'Add inset element',
    [
      ['', 'Add element…'],
      ['point', 'Point'],
      ['label', 'TeX label'],
      ['polyline', 'Polyline'],
      ['polygon', 'Polygon'],
      ['vector', 'Arrow'],
      ['curve', 'Parametric curve'],
      ['projection', 'Project a 3D curve'],
    ],
    '',
    (value) => {
      cancelTool();
      fresh(value);
      add.value = '';
    },
  );
  const finishButton = button('Finish', finish),
    cancelButton = button('Cancel drawing', () => {
      cancelTool();
      paint();
    });
  function cancelTool() {
    tool = '';
    pending = [];
    drag = null;
  }
  function finish() {
    const min = tool === 'polygon' ? 3 : 2;
    if (pending.length < min) return;
    const object = {
      ...insetItem('path'),
      name: { polyline: 'Polyline', polygon: 'Polygon', vector: 'Arrow' }[tool],
      points: pending,
      closed: tool === 'polygon',
      arrow: tool === 'vector',
      ...(tool === 'polygon' ? { fill: draft.color, fillOpacity: 0.15 } : {}),
    };
    cancelTool();
    mutate(() => {
      draft.items.push(object);
      selected = draft.items.length - 1;
      vertex = 0;
    });
  }
  tools.append(add, finishButton, cancelButton, el('span', { class: 's3-spacer' }), undoButton, redoButton);
  function property(object, key, label, type = 'text', options = {}) {
    return input(
      label,
      object[key] ?? '',
      (value) =>
        mutate(() => {
          object[key] = value;
        }, false),
      type,
      options,
    );
  }
  function coordinate(item, key, i) {
    const coords = key === 'points' ? item.points[vertex] : item.at;
    return input(
      i ? 'y' : 'x',
      coords[i],
      (value) =>
        mutate(() => {
          coords[i] = value;
        }, false),
      'number',
    );
  }
  function refresh() {
    const expanded = new Set(
      Array.from(props.querySelectorAll('details[open] > summary'), (s) => s.textContent),
    );
    rows.replaceChildren();
    const chooser = select(
      'Inset element',
      draft.items.map((o, i) => [i, o.name || o.kind]),
      selected,
      (val) => {
        selected = +val;
        vertex = 0;
        cancelTool();
        refresh();
      },
    );
    rows.append(field('Element', chooser));
    chooser.disabled = !draft.items.length;
    props.replaceChildren();
    const item = draft.items[selected];
    if (item) {
      props.append(
        input(
          'Element name',
          item.name,
          (value) =>
            mutate(() => {
              item.name = value;
            }),
          'text',
          { maxLength: 160 },
        ),
      );
      const style = el('details', {}, el('summary', {}, 'Line and color'));
      style.append(
        input(
          'Ink',
          item.color || draft.color,
          (v) =>
            mutate(() => {
              item.color = v;
            }, false),
          'color',
        ),
        property(item, 'opacity', 'Opacity', 'number', { min: 0, max: 1 }),
      );
      if (['curve', 'path', 'projection'].includes(item.kind)) {
        style.append(
          property(item, 'width', 'Width', 'number', { min: 0, max: 40 }),
          check('Dashed', item.dashed, (v) =>
            mutate(() => {
              item.dashed = v;
            }, false),
          ),
        );
      }
      if (item.kind === 'projection') {
        props.append(
          field(
            'Spatial curve',
            select(
              'Projection source',
              Array.from(curves, ([id, obj]) => [id, obj.name]),
              item.sourceId,
              (id) =>
                mutate(() => {
                  item.sourceId = id;
                }),
            ),
          ),
          field(
            'Plane',
            select(
              'Projection plane',
              [
                ['xy', 'XY'],
                ['xz', 'XZ'],
                ['yz', 'YZ'],
              ],
              item.plane,
              (v) =>
                mutate(() => {
                  item.plane = v;
                }),
            ),
          ),
        );
      } else if (item.kind === 'curve') {
        props.append(
          property(item, 'x', 'x(t)'),
          property(item, 'y', 'y(t)'),
          el(
            'div',
            { class: 's3-pairs' },
            property(item, 'tmin', 't min', 'number'),
            property(item, 'tmax', 't max', 'number'),
          ),
          property(item, 'samples', 'Samples', 'number', { min: 16, max: 1024, step: 1 }),
        );
      } else if (item.kind === 'path') {
        vertex = Math.max(0, Math.min(vertex, item.points.length - 1));
        props.append(
          input(
            'Vertex',
            vertex + 1,
            (n) => {
              vertex = n - 1;
              refresh();
            },
            'number',
            { min: 1, max: item.points.length, step: 1 },
          ),
          el('div', { class: 's3-pairs' }, coordinate(item, 'points', 0), coordinate(item, 'points', 1)),
          el(
            'div',
            { class: 's3-row' },
            button(
              'Insert vertex',
              () =>
                mutate(() => {
                  const a = item.points[vertex],
                    b = item.points[(vertex + 1) % item.points.length];
                  item.points.splice(
                    ++vertex,
                    0,
                    a.map((q, i) => (q + b[i]) / 2),
                  );
                }),
              { disabled: item.points.length >= 2048 },
            ),
            button(
              'Delete vertex',
              () =>
                mutate(() => {
                  item.points.splice(vertex, 1);
                  vertex = Math.max(0, vertex - 1);
                }),
              { disabled: item.points.length <= (item.closed ? 3 : 2) },
            ),
          ),
          check('Closed path', item.closed, (v) => {
            if (v && item.points.length < 3) {
              notice.textContent = 'A closed path needs three vertices.';
              refresh();
              return;
            }
            mutate(() => {
              item.closed = v;
            });
          }),
          check('Arrowhead', item.arrow, (v) =>
            mutate(() => {
              item.arrow = v;
            }, false),
          ),
        );
        if (item.closed)
          style.append(
            check('Fill', !!item.fill, (v) =>
              mutate(() => {
                item.fill = v ? item.color || draft.color : null;
              }),
            ),
          );
        if (item.fill && item.closed)
          style.append(
            property(item, 'fill', 'Fill color', 'color'),
            property(item, 'fillOpacity', 'Fill opacity', 'number', { min: 0, max: 1 }),
          );
      } else {
        props.append(
          el('div', { class: 's3-pairs' }, coordinate(item, 'at', 0), coordinate(item, 'at', 1)),
          property(item, 'text', 'TeX label'),
        );
        if (item.kind === 'point')
          props.append(property(item, 'radius', 'Dot radius', 'number', { min: 0.1, max: 40 }));
      }
      props.append(
        style,
        button('Delete element', () =>
          mutate(() => {
            draft.items.splice(selected, 1);
            selected = Math.min(selected, draft.items.length - 1);
            vertex = 0;
          }),
        ),
      );
    }
    const limits = el('details', {}, el('summary', {}, 'Axes and range'));
    const extent = el('div', { class: 's3-pairs' });
    for (const [key, label] of [
      ['xmin', 'x min'],
      ['xmax', 'x max'],
      ['ymin', 'y min'],
      ['ymax', 'y max'],
    ])
      extent.append(property(draft, key, label, 'number'));
    const fit = button('Fit to data', () => {
      try {
        const bounds = fitInsetData(normalizeInset(draft), (item) => curveProjection(curves, item));
        mutate(() => Object.assign(draft, bounds));
      } catch (error) {
        notice.textContent = error.message;
      }
    });
    limits.append(
      extent,
      fit,
      el(
        'div',
        { class: 's3-row' },
        check('Axes', draft.axes2d, (v) =>
          mutate(() => {
            draft.axes2d = v;
          }, false),
        ),
        check('Grid', draft.grid2d, (v) =>
          mutate(() => {
            draft.grid2d = v;
          }, false),
        ),
        check('Frame', draft.frame, (v) =>
          mutate(() => {
            draft.frame = v;
          }, false),
        ),
      ),
      el(
        'div',
        { class: 's3-pairs' },
        property(draft, 'xlabel', 'x label'),
        property(draft, 'ylabel', 'y label'),
      ),
    );
    props.append(limits);
    for (const details of props.querySelectorAll('details'))
      details.open = expanded.has(details.querySelector('summary').textContent);
    paint();
  }
  function paint() {
    let strokes;
    try {
      const o = normalizeInset(draft);
      strokes = insetGeometry({ ...draft, ...o }, false, (item) => curveProjection(curves, item));
      drawError = '';
    } catch (e) {
      drawError = e.message;
      notice.textContent = drawError;
      return;
    }
    const w = Math.min(488, (309 * draft.w) / draft.h),
      h = (w * draft.h) / draft.w;
    const left = (540 - w) / 2,
      top = (360 - h) / 2;
    const toScreen = ([x, y]) => [
      left + (w * (x - draft.xmin)) / (draft.xmax - draft.xmin),
      top + (h * (draft.ymax - y)) / (draft.ymax - draft.ymin),
    ];
    plotFrame = { left, top, w, h };
    const sheet = svg('rect', {
      x: left,
      y: top,
      width: w,
      height: h,
      fill: '#fffdf8',
      stroke: '#d9d1c4',
      'stroke-dasharray': draft.frame ? null : '3 4',
      'stroke-width': 0.6,
    });
    const ink = document.createDocumentFragment();
    ink.append(sheet);
    const pathData = (points) =>
      points.map((p, i) => (i ? 'L' : 'M') + toScreen(p).map(round).join(' ')).join('');
    for (const s of strokes) {
      const g = svg('g', { 'data-item': s.item, opacity: s.opacity ?? 1, fill: s.ink });
      if (s.points) {
        const d = pathData(s.points) + (s.closed ? 'Z' : '');
        if (s.item != null)
          g.append(
            svg('path', {
              d,
              fill: s.fill ? 'transparent' : 'none',
              stroke: 'transparent',
              'stroke-width': 10,
            }),
          );
        g.append(
          svg('path', {
            d,
            stroke: s.width ? s.ink : 'none',
            'stroke-width': s.width,
            fill: s.fill || 'none',
            'fill-opacity': s.fillOpacity,
            'stroke-dasharray': s.dash,
            'stroke-linejoin': 'round',
            'stroke-linecap': 'round',
          }),
        );
        if (s.arrow && s.points.length >= 2) {
          const tip = toScreen(s.points.at(-1)),
            tail = toScreen(s.points.at(-2)),
            a = (Math.atan2(tip[1] - tail[1], tip[0] - tail[0]) * 180) / Math.PI;
          g.append(
            svg('path', {
              d: 'M0 0l-7 -2.8 1.6 2.8 -1.6 2.8Z',
              transform: 'translate(' + tip.join(' ') + ') rotate(' + a + ')',
            }),
          );
        }
      } else {
        const [x, y] = toScreen(s.at);
        if (s.kind === 'point')
          g.append(
            svg('circle', { cx: x, cy: y, r: s.radius, fill: s.ink }),
            svg('circle', { cx: x, cy: y, r: 7, fill: 'transparent' }),
          );
        if (s.text) {
          const point = s.kind === 'point',
            label = svg('g', {
              transform: 'translate(' + (x + (point ? 5 : 0)) + ' ' + (y - (point ? 8 : 0)) + ')',
            });
          const value = s.text.replace(/^\$([^$]*)\$$/s, '$1');
          if (
            !renderLabel(label, '$' + expandMathShorthands(value) + '$', {
              anchor: point ? 'start' : 'middle',
            })
          )
            label.append(
              svg(
                'text',
                { 'dominant-baseline': 'middle', 'text-anchor': point ? 'start' : 'middle', 'font-size': 14 },
                s.text,
              ),
            );
          const im = label.querySelector('image');
          if (im)
            im.setAttribute(
              'href',
              im.getAttribute('href').replaceAll('currentColor', encodeURIComponent(s.ink)),
            );
          g.append(label);
        }
      }
      ink.append(g);
    }
    const item = draft.items[selected];
    const handles = item?.points || (item?.at ? [item.at] : []);
    for (let i = 0; i < handles.length; i++) {
      if (tool || (handles.length > 40 && i !== vertex)) continue;
      const [cx, cy] = toScreen(handles[i]);
      ink.append(
        svg('circle', {
          cx,
          cy,
          r: i === vertex ? 5 : 4,
          fill: '#fffdf8',
          stroke: '#a04c30',
          'stroke-width': 1.6,
          'data-vertex': i,
        }),
      );
    }
    if (pending.length) {
      ink.append(
        svg('path', {
          d: pathData(pending),
          stroke: '#a04c30',
          'stroke-width': 1.6,
          'stroke-dasharray': '4 3',
          fill: 'none',
        }),
      );
      for (const p of pending) {
        const [cx, cy] = toScreen(p);
        ink.append(svg('circle', { cx, cy, r: 3, fill: '#a04c30' }));
      }
    }
    board.replaceChildren(ink);
    notice.textContent = !tool
      ? ''
      : tool === 'point' || tool === 'label'
        ? 'Click to place the ' + (tool === 'label' ? 'label' : 'point') + '.'
        : tool === 'vector'
          ? pending.length
            ? 'Click the arrow tip.'
            : 'Click the arrow start.'
          : 'Click vertices, then Finish.';
    finishButton.hidden = !['polyline', 'polygon'].includes(tool);
    finishButton.disabled = pending.length < (tool === 'polygon' ? 3 : 2);
    cancelButton.hidden = !tool;
  }
  function location(e, clampToFrame = false) {
    const m = board.getScreenCTM();
    if (!m || !plotFrame) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()),
      f = plotFrame;
    if (!clampToFrame && (p.x < f.left || p.y < f.top || p.x > f.left + f.w || p.y > f.top + f.h))
      return null;
    const x = Math.min(1, Math.max(0, (p.x - f.left) / f.w)),
      y = Math.min(1, Math.max(0, (p.y - f.top) / f.h));
    return [
      round(draft.xmin + x * (draft.xmax - draft.xmin)),
      round(draft.ymax - y * (draft.ymax - draft.ymin)),
    ];
  }
  board.onpointerdown = (e) => {
    if (e.button !== 0 || drag || drawError) return;
    const p = location(e);
    if (!p) return;
    const handle = e.target.closest('[data-vertex]'),
      hit = e.target.closest('[data-item]');
    if (tool) {
      if (tool === 'point' || tool === 'label') {
        const item = { ...insetItem(tool), at: p };
        cancelTool();
        mutate(() => {
          draft.items.push(item);
          selected = draft.items.length - 1;
          vertex = 0;
        });
      } else {
        pending.push(p);
        if (tool === 'vector' && pending.length === 2) finish();
        else paint();
      }
    } else if (handle || hit) {
      if (handle) vertex = Number(handle.dataset.vertex);
      else {
        selected = Number(hit.dataset.item);
        vertex = 0;
      }
      const item = draft.items[selected];
      refresh();
      if (handle || item?.at) {
        drag = { id: e.pointerId, key: item.at ? 'at' : 'points', index: vertex };
        snapshot = structuredClone(draft);
        board.setPointerCapture(e.pointerId);
      }
    }
    board.focus();
    e.preventDefault();
  };
  board.onpointermove = (e) => {
    if (drag?.id !== e.pointerId) return;
    const p = location(e, true);
    if (!p) return;
    const item = draft.items[selected];
    if (drag.key === 'at') item.at = p;
    else item.points[drag.index] = p;
    paint();
  };
  function end(e, cancel) {
    if (drag?.id !== e.pointerId) return;
    if (cancel) draft = snapshot;
    else if (JSON.stringify(draft) !== JSON.stringify(snapshot)) record(snapshot);
    drag = null;
    snapshot = null;
    refresh();
  }
  board.onpointerup = (e) => end(e, false);
  board.onpointercancel = (e) => end(e, true);
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && (tool || drag)) {
      e.preventDefault();
      if (drag) draft = snapshot;
      cancelTool();
      refresh();
      return;
    }
    if (e.target !== board) return;
    if (e.key === 'Enter' && (tool === 'point' || tool === 'label')) {
      e.preventDefault();
      const item = { ...insetItem(tool), at: [(draft.xmin + draft.xmax) / 2, (draft.ymin + draft.ymax) / 2] };
      cancelTool();
      mutate(() => {
        draft.items.push(item);
        selected = draft.items.length - 1;
        vertex = 0;
      });
      return;
    }
    if (!tool && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
      const item = draft.items[selected],
        p = item?.at ?? item?.points?.[vertex];
      if (p) {
        e.preventDefault();
        const i = ['ArrowLeft', 'ArrowRight'].includes(e.key) ? 0 : 1;
        const span = i ? draft.ymax - draft.ymin : draft.xmax - draft.xmin;
        mutate(() => {
          p[i] = round(
            p[i] + span * (e.shiftKey ? 0.1 : 0.01) * (['ArrowLeft', 'ArrowDown'].includes(e.key) ? -1 : 1),
          );
        });
      }
      return;
    }
    if (e.key === 'Enter' && ['polyline', 'polygon'].includes(tool)) {
      e.preventDefault();
      finish();
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      e.stopPropagation();
      history(!e.shiftKey);
    }
  });
  historyState();
  refresh();
  return box;
}
export function insetInspector(o, edit, objects = []) {
  const root = el('div', { class: 's3-fields' });
  const update = (key, value) =>
    edit(
      (item) => {
        item[key] = value;
      },
      true,
      true,
    );
  root.append(
    button(
      'Edit 2D plot…',
      () =>
        openInsetEditor(
          o,
          (updated) =>
            edit(
              (item) => {
                if (item.id !== o.id) throw new Error('Select the inset again.');
                Object.assign(item, updated);
              },
              true,
              true,
            ),
          objects,
        ),
      { class: 's3-add', 'data-edit-inset': '' },
    ),
    field(
      'Placement',
      select(
        'Inset placement',
        [
          ['right', 'Right of scene'],
          ['left', 'Left of scene'],
          ['above', 'Above scene'],
          ['below', 'Below scene'],
          ['free', 'Free position'],
        ],
        o.dock,
        (v) =>
          edit(
            (item) => {
              item.dock = v;
            },
            true,
            true,
          ),
      ),
    ),
    el(
      'div',
      { class: 's3-pairs' },
      ...['w', 'h'].map((key, i) =>
        input(i ? 'Height' : 'Width', o[key], (v) => update(key, v), 'number', { min: 0.1, max: 100 }),
      ),
    ),
    el(
      'div',
      { class: 's3-pairs' },
      ...[0, 1].map((i) =>
        input(
          i ? 'Vertical offset' : 'Horizontal offset',
          o.origin[i],
          (v) =>
            edit(
              (item) => {
                item.origin[i] = v;
              },
              true,
              true,
            ),
          'number',
        ),
      ),
    ),
  );
  return root;
}
