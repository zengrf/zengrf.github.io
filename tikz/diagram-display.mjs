import { mathGlyph } from './math-labels.mjs';
import { cornerSymbol } from './diagram-corners.mjs';
import { expandDiagramMath } from './diagram-macros.mjs';
import { cubicPath, diagramLayout } from './diagram-geometry.mjs';

const NS = 'http://www.w3.org/2000/svg';
const paper = 'var(--diagram-paper,#fffdf7)',
  accent = 'var(--diagram-accent,#a94b2d)';
const palette = {
  black: '#2d2821',
  white: '#ffffff',
  red: '#d02022',
  blue: '#174db4',
  green: '#159842',
  brown: '#895739',
  teal: '#15827d',
  violet: '#7a478f',
  purple: '#813786',
  orange: '#e78214',
  yellow: '#e7bb04',
  gray: '#797772',
  grey: '#797772',
  darkgray: '#525252',
  lightgray: '#bfbfbf',
  cyan: '#0595ac',
  magenta: '#c6318d',
  pink: '#e784a5',
  olive: '#868625',
  lime: '#8fb90f',
};
function color(raw) {
  const s = String(raw || 'black')
    .trim()
    .toLowerCase();
  if (/^#[\da-f]{6}$/.test(s)) return s;
  if (Object.hasOwn(palette, s)) return palette[s];
  const rgb =
    /^\{?rgb,\s*(\d+(?:\.\d+)?)\s*:\s*red,\s*([\d.]+)\s*;\s*green,\s*([\d.]+)\s*;\s*blue,\s*([\d.]+)\s*\}?$/i.exec(
      s,
    );
  if (rgb && Number(rgb[1]) > 0)
    return (
      '#' +
      rgb
        .slice(2)
        .map((channel) =>
          Math.round(Math.min(1, Number(channel) / Number(rgb[1])) * 255)
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
    );
  const m = /^([a-z]+)!(\d{1,3})(?:!([a-z]+))?$/.exec(s);
  if (m && Object.hasOwn(palette, m[1]) && (!m[3] || Object.hasOwn(palette, m[3]))) {
    const a = palette[m[1]],
      b = palette[m[3] || 'white'],
      t = Math.min(100, Number(m[2])) / 100;
    let hex = '#';
    for (const i of [1, 3, 5])
      hex += Math.round(parseInt(a.slice(i, i + 2), 16) * t + parseInt(b.slice(i, i + 2), 16) * (1 - t))
        .toString(16)
        .padStart(2, '0');
    return hex;
  }
  return palette.black;
}
function svg(name, attrs, parent) {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(k, String(v));
  parent?.append(e);
  return e;
}
const stateBySvg = new WeakMap();
function stateFor(board) {
  let state = stateBySvg.get(board);
  if (!state) {
    const layer = svg('g', { 'data-diagram-layer': '', class: 'dg-artwork' });
    const grid = svg('g', { 'aria-hidden': 'true', 'pointer-events': 'none' }, layer);
    const ink = svg('g', {}, layer);
    state = { layer, grid, ink, watched: new WeakSet(), glyphs: new Map(), frame: 0, revision: 0 };
    stateBySvg.set(board, state);
  }
  if (state.layer.parentNode !== board) board.prepend(state.layer);
  return state;
}
function labelText(raw) {
  let text = String(raw || '').trim();
  if (/^\$[\s\S]*\$$/.test(text)) text = text.replace(/^\$|\$$/g, '');
  if (/^\\\([\s\S]*\\\)$/.test(text)) text = text.slice(2, -2);
  return cornerSymbol(text);
}
function readable(src) {
  return src
    .replace(/\\(mathrm|mathbf|mathit|mathcal|mathbb|operatorname|text)\s*/g, '')
    .replace(
      /\\([a-zA-Z]+)\s*/g,
      (_m, s) =>
        ({
          alpha: 'α',
          beta: 'β',
          gamma: 'γ',
          delta: 'δ',
          eta: 'η',
          theta: 'θ',
          lambda: 'λ',
          mu: 'μ',
          pi: 'π',
          phi: 'φ',
          psi: 'ψ',
          omega: 'ω',
          circ: '∘',
          otimes: '⊗',
          times: '×',
          oplus: '⊕',
          infty: '∞',
          to: '→',
          sim: '∼',
          cong: '≅',
        })[s] || s,
    )
    .replace(/[{}]/g, '');
}
function measure(state, raw, kind, preamble) {
  const tex = expandDiagramMath(labelText(raw), preamble);
  const scale = kind === 'node' ? 1.58 : 1.18,
    size = 14 * scale;
  if (!tex) return { width: 0, height: 0, tex: '', size, scale };
  state.visible.add(tex);
  if (!state.glyphs.has(tex)) state.glyphs.set(tex, mathGlyph(tex));
  const entry = state.glyphs.get(tex);
  if (!entry.complete && !state.watched.has(entry)) {
    state.watched.add(entry);
    entry.ready.then((value) => {
      if (!value || !state.layer.isConnected) return;
      state.revision++;
      if (state.frame) return;
      state.frame = requestAnimationFrame(() => {
        state.frame = 0;
        if (state.layer.isConnected) state.onReady?.();
      });
    });
  }
  const g = entry.value;
  if (g)
    return {
      width: g.w * scale,
      height: g.h * scale,
      axisOffset: size * 0.25 - g.baseline * scale,
      glyph: g,
      tex,
      size,
      scale,
    };
  const fallback = readable(tex) || tex;
  return { width: Math.max(6, [...fallback].length * size * 0.56), height: size, tex, fallback, size, scale };
}
const tints = new WeakMap();
function tinted(glyph, ink) {
  let urls = tints.get(glyph);
  if (!urls) {
    urls = new Map();
    tints.set(glyph, urls);
  }
  if (!urls.has(ink))
    urls.set(
      ink,
      glyph.url.replace('%3Csvg%20', '%3Csvg%20color%3D%22' + encodeURIComponent(ink) + '%22%20'),
    );
  return urls.get(ink);
}
function paintLabel(parent, p, m, ink) {
  if (m.glyph) {
    svg(
      'image',
      {
        x: p.x - m.width / 2,
        y: p.y - m.height / 2,
        width: m.width,
        height: m.height,
        href: tinted(m.glyph, ink),
        'aria-hidden': 'true',
        'pointer-events': 'none',
      },
      parent,
    );
  } else if (m.tex) {
    const text = svg(
      'text',
      {
        x: p.x,
        y: p.y,
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
        'font-family': 'STIX Two Text, Georgia, serif',
        'font-style': 'italic',
        'font-size': m.size,
        fill: ink,
        'pointer-events': 'none',
      },
      parent,
    );
    text.textContent = m.fallback;
  }
}
function drawGrid(layer, board, layout, focus, previous) {
  let box = board.viewBox?.baseVal;
  if (!box?.width || !box?.height) box = layout.bounds;
  // Overscan the visible viewBox, including blank cells around a single object.
  const a = layout.cellAt(box.x - 130, box.y - 100),
    b = layout.cellAt(box.x + box.width + 130, box.y + box.height + 100);
  const stride = Math.max(1, Math.ceil(Math.sqrt(((b.row - a.row + 1) * (b.col - a.col + 1)) / 2200)));
  const key = [a.row, a.col, b.row, b.col, focus?.row, focus?.col].join(':');
  if (key === previous) return key;
  layer.replaceChildren();
  const dots = [];
  const occupied = new Set([...layout.nodes.values()].map(({ n }) => n.row + ',' + n.col));
  for (let row = Math.floor(a.row / stride) * stride; row <= b.row; row += stride)
    for (let col = Math.floor(a.col / stride) * stride; col <= b.col; col += stride) {
      if (occupied.has(row + ',' + col)) continue;
      const p = layout.gridPoint(row, col);
      dots.push('M' + p.x.toFixed(2) + ' ' + p.y.toFixed(2) + 'h.01');
    }
  svg(
    'path',
    {
      d: dots.join(' '),
      fill: 'none',
      stroke: '#ad9d85',
      'stroke-width': 2.6,
      'stroke-linecap': 'round',
      opacity: 0.42,
      'pointer-events': 'none',
      'aria-hidden': 'true',
    },
    layer,
  );
  if (focus) {
    const p = layout.gridPoint(focus.row, focus.col);
    svg(
      'rect',
      {
        x: p.x - 14,
        y: p.y - 14,
        width: 28,
        height: 28,
        rx: 5,
        fill: 'none',
        stroke: accent,
        'stroke-width': 1,
        'stroke-dasharray': '3 4',
        opacity: 0.64,
        'pointer-events': 'none',
        'aria-hidden': 'true',
      },
      layer,
    );
  }
  return key;
}
function endpointDecoration(g, route, which, shape, ink, level) {
  if (!shape || shape === 'none') return;
  const p = route.at(which === 'head' ? 1 : 0),
    degrees = (Math.atan2(p.dy, p.dx) * 180) / Math.PI;
  const pen = svg(
    'g',
    {
      transform: 'translate(' + p.x + ' ' + p.y + ') rotate(' + degrees + ')',
      stroke: ink,
      'stroke-width': 1.65,
      fill: 'none',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'pointer-events': 'none',
    },
    g,
  );
  const draw = (d) => svg('path', { d }, pen);
  const wing = 4.1 + 1.7 * (level - 1);
  function tip(x) {
    draw(
      'M' +
        (x - 7.5) +
        ' ' +
        -wing +
        ' Q' +
        (x - 4.6) +
        ' ' +
        -wing * 0.24 +
        ' ' +
        x +
        ' 0 Q' +
        (x - 4.6) +
        ' ' +
        wing * 0.24 +
        ' ' +
        (x - 7.5) +
        ' ' +
        wing,
    );
  }
  if (which === 'tail') {
    if (shape === 'maps to' || shape === 'bar') draw('M0 -4.5V4.5');
    else if (shape === 'hook' || shape === 'hook swap') {
      const sign = shape === 'hook' ? -1 : 1;
      draw('M3.6 ' + sign * 6 + ' C-3.1 ' + sign * 6 + ' -3.1 0 3.6 0');
    } else if (shape === 'tail') {
      tip(5.4);
    } else if (shape === 'circle') svg('circle', { cx: 0, cy: 0, r: 2.8, fill: paper }, pen);
  } else if (shape === 'harpoon' || shape === 'harpoon swap') {
    draw('M-7.5 ' + (shape === 'harpoon' ? -wing : wing) + ' Q-4.5 0 0 0');
  } else if (shape === 'multimap') {
    svg('circle', { cx: -3, cy: 0, r: 2.8, fill: paper }, pen);
  } else {
    if (shape === 'two heads') tip(-4.7);
    tip(0);
  }
}
function paintArrow(layer, a, route, chosen) {
  const ink = color(a.color),
    style = a.style || 'solid',
    phantom = style === 'phantom';
  const g = svg(
    'g',
    {
      'data-diagram-id': a.id,
      'data-diagram-kind': 'arrow',
      'aria-label': a.label ? 'Arrow ' + a.label : 'Arrow',
      class: 'dg-arrow' + (chosen ? ' is-selected' : ''),
    },
    layer,
  );
  svg(
    'path',
    {
      d: route.d,
      stroke: chosen ? '#de9767' : 'transparent',
      'stroke-opacity': 0.36,
      'stroke-width': 7,
      fill: 'none',
      'pointer-events': 'none',
      class: 'dg-highlight',
    },
    g,
  );
  const attrs = {
    d: route.d,
    fill: 'none',
    stroke: ink,
    'stroke-width': 1.6,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'pointer-events': 'none',
  };
  const level = Math.max(
    1,
    Math.min(6, Number(a.level) || (style === 'double' || style === 'equal' ? 2 : 1)),
  );
  const line = a.line || style;
  const dashes = line === 'dotted' ? '.1 4.3' : line === 'dashed' ? '5 4' : null;
  if (level > 1 && !phantom && line !== 'none') {
    // Concentric strokes leave real parallel rails along tightly curved paths.
    const inset =
      style === 'equal' || a.head === 'none' ? 0 : Math.min(0.22, ((level - 1) * 2.5) / route.length);
    const d = inset ? cubicPath(route.subcurve(0, 1 - inset)) : route.d;
    for (let i = 0; i < level; i++) {
      const width = 1.45 + (level - i - 1) * 3.2;
      svg(
        'path',
        {
          ...attrs,
          d,
          'stroke-width': width,
          'stroke-dasharray': dashes,
          'stroke-linecap': 'butt',
          stroke: i % 2 ? paper : ink,
        },
        g,
      );
    }
  } else if (!phantom && line !== 'none') {
    svg('path', { ...attrs, 'stroke-dasharray': dashes }, g);
  } else
    svg(
      'path',
      {
        ...attrs,
        class: 'dg-phantom',
        'stroke-dasharray': '2 5',
        stroke: accent,
        opacity: 0.72,
        visibility: chosen ? 'visible' : 'hidden',
      },
      g,
    );
  if (!phantom && style !== 'equal') {
    endpointDecoration(g, route, 'tail', a.tail || 'none', ink, level);
    endpointDecoration(g, route, 'head', a.head || 'normal', ink, level);
  }
  svg(
    'path',
    {
      d: route.d,
      fill: 'none',
      stroke: 'transparent',
      'stroke-width': 15,
      'pointer-events': 'stroke',
      'data-diagram-hit': 'arrow',
    },
    g,
  );
}
function paintNode(layer, id, n, box, selected) {
  const ink = color(n.n.color),
    g = svg(
      'g',
      {
        'data-diagram-id': id,
        'data-diagram-kind': 'node',
        'aria-label': 'Object ' + (n.n.label || 'without label'),
        class: 'dg-node' + (selected ? ' is-selected' : ''),
      },
      layer,
    );
  const padding = 3,
    w = Math.max(box.width + 2 * padding, 29),
    h = Math.max(box.height + 2 * padding, 29);
  svg(
    'rect',
    {
      x: n.p.x - w / 2,
      y: n.center.y - h / 2,
      width: w,
      height: h,
      rx: 5,
      fill: selected ? '#fbeddc' : 'transparent',
      stroke: selected ? accent : 'none',
      'stroke-width': 1.15,
      'data-diagram-hit': 'node',
      class: 'dg-node-frame',
    },
    g,
  );
  if (n.metrics.tex) paintLabel(g, n.center, n.metrics, ink);
  else
    svg(
      'circle',
      {
        cx: n.p.x,
        cy: n.p.y,
        r: 2.7,
        fill: paper,
        stroke: '#b5a790',
        'stroke-width': 1,
        'pointer-events': 'none',
      },
      g,
    );
}
function paintArrowLabel(layer, entry, chosen) {
  const { arrow, index, label, box, center, metrics } = entry;
  const g = svg(
    'g',
    {
      'data-diagram-id': arrow.id,
      'data-diagram-kind': 'arrow',
      'data-diagram-label': index,
      'aria-label': 'Arrow label ' + label.label,
      class: 'dg-label' + (chosen ? ' is-selected' : ''),
    },
    layer,
  );
  svg(
    'rect',
    {
      ...box,
      rx: 2,
      fill: label.side === 'center' ? paper : 'transparent',
      stroke: 'none',
      'pointer-events': 'all',
      'data-diagram-hit': 'label',
    },
    g,
  );
  paintLabel(
    g,
    center,
    metrics,
    color(label.labelColor || (index > 0 ? label.color : null) || arrow.labelColor || arrow.color),
  );
}
export function drawDiagram(board, model, options = {}) {
  const state = stateFor(board);
  state.onReady = options.onMetricsChange;
  const preamble = options.mathPreamble || model.macros;
  const rebuild =
    state.model !== model || state.preamble !== preamble || state.renderedRevision !== state.revision;
  const selected = new Set(options.selected);
  if (options.connectingFrom) selected.add(options.connectingFrom);
  if (rebuild) {
    state.visible = new Set();
    const layout = diagramLayout(model, (value, kind) => measure(state, value, kind, preamble));
    for (const tex of state.glyphs.keys()) if (!state.visible.has(tex)) state.glyphs.delete(tex);
    state.model = model;
    state.preamble = preamble;
    state.renderedRevision = state.revision;
    state.layout = layout;
    state.gridKey = null;
    const content = document.createDocumentFragment();
    for (const a of model.arrows) {
      const route = layout.routes.get(a.id);
      if (route) paintArrow(content, a, route, selected.has(a.id));
    }
    for (const entry of layout.labels) paintArrowLabel(content, entry, selected.has(entry.arrow.id));
    for (const [id, n] of layout.nodes) paintNode(content, id, n, layout.nodeBox(id), selected.has(id));
    const byId = new Map();
    for (const g of content.children) {
      const id = g.dataset.diagramId;
      if (!byId.has(id)) byId.set(id, []);
      byId.get(id).push(g);
    }
    state.byId = byId;
    state.ink.replaceChildren(content);
  } else {
    // Preserve the SVG image nodes and cached curves during pan, zoom, hover,
    // and selection. Only the objects whose selection changed need repainting.
    for (const id of new Set([...state.selected, ...selected])) {
      const active = selected.has(id);
      if (active === state.selected.has(id)) continue;
      for (const g of state.byId.get(id) || []) {
        g.classList.toggle('is-selected', active);
        if (g.classList.contains('dg-node')) {
          const bg = g.firstElementChild;
          bg.setAttribute('stroke', active ? accent : 'none');
          bg.setAttribute('fill', active ? '#fbeddc' : 'transparent');
        } else if (g.classList.contains('dg-arrow')) {
          g.firstElementChild.setAttribute('stroke', active ? '#de9767' : 'transparent');
          g.querySelector('.dg-phantom')?.setAttribute('visibility', active ? 'visible' : 'hidden');
        }
      }
    }
  }
  state.selected = selected;
  if (options.showGrid !== false) {
    state.grid.removeAttribute('display');
    state.gridKey = drawGrid(state.grid, board, state.layout, options.focusCell, state.gridKey);
  } else state.grid.setAttribute('display', 'none');
  return state.layout;
}
