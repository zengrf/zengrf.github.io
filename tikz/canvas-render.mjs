import {
  add,
  sub,
  mul,
  perp,
  unit,
  center,
  start,
  end,
  bounds,
  isEdge,
  onEdge,
  labelPosition,
} from './geometry.mjs';

const NS = 'http://www.w3.org/2000/svg';
export const CSS_PER_CM = 96 / 2.54;
export const INK = '#302b26',
  ACCENT = '#963f28',
  SNAP = '#26726a';
export function el(tag, attrs = {}, parent) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) node.setAttribute(k, String(v));
  if (parent) parent.append(node);
  return node;
}
function line(g, a, b, attrs = {}) {
  return el('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, ...attrs }, g);
}
export function handles(o) {
  const h = (kind, x, y) => ({ kind, x, y });
  if (isEdge(o)) {
    const result = [h('start', o.x, o.y), h('end', o.x2, o.y2)];
    if (o.type === 'curve') result.push(h('c1', o.c1x, o.c1y), h('c2', o.c2x, o.c2y));
    if (o.text) result.push({ ...labelPosition(o), kind: 'label' });
    return result;
  }
  if (o.type === 'circle') return [h('radius', o.x + o.r, o.y)];
  if (o.type === 'ellipse') return [h('rx', o.x + o.rx, o.y), h('ry', o.x, o.y + o.ry)];
  if (o.type === 'rect')
    return [
      h('corner-a', o.x, o.y),
      h('corner-b', o.x2, o.y2),
      h('corner-c', o.x, o.y2),
      h('corner-d', o.x2, o.y),
    ];
  if (o.type === 'path') return o.points?.map((p, i) => ({ ...p, kind: 'vertex-' + i })) || [];
  return [];
}
export function renderObject(g, o, renderLabel, onLabelMetrics) {
  g.replaceChildren();
  const stroke = o.stroke === 'black' ? INK : o.stroke || INK,
    width = ((o.width ?? 0.65) * 2.54) / 72.27;
  const attrs = {
    stroke,
    'stroke-width': width,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    fill: o.fill || 'none',
    'stroke-dasharray': o.dashed ? '.15 .105' : null,
    opacity: o.opacity ?? 1,
  };
  if (o.type === 'point') el('circle', { cx: o.x, cy: o.y, r: 0.045, fill: stroke }, g);
  if (o.type === 'circle') el('circle', { cx: o.x, cy: o.y, r: Math.max(0, o.r), ...attrs }, g);
  if (o.type === 'ellipse')
    el('ellipse', { cx: o.x, cy: o.y, rx: Math.max(0, o.rx), ry: Math.max(0, o.ry), ...attrs }, g);
  if (o.type === 'rect') {
    const b = bounds(o);
    el('rect', { x: b.left, y: b.bottom, width: b.width, height: b.height, ...attrs }, g);
  }
  if (isEdge(o)) {
    const d =
      o.type === 'curve'
        ? `M ${o.x} ${o.y} C ${o.c1x} ${o.c1y}, ${o.c2x} ${o.c2y}, ${o.x2} ${o.y2}`
        : `M ${o.x} ${o.y} L ${o.x2} ${o.y2}`;
    el('path', { d, ...attrs }, g);
    if (o.type === 'arrow' || o.arrowEnd) {
      const tip = end(o),
        v = unit(sub(tip, onEdge(o, 0.999))),
        base = sub(tip, mul(v, 0.175)),
        n = mul(perp(v), 0.065);
      el(
        'polygon',
        {
          points: [tip, add(base, n), sub(base, n)].map((p) => p.x + ',' + p.y).join(' '),
          fill: stroke,
          opacity: o.opacity ?? 1,
        },
        g,
      );
    }
  }
  if (o.type === 'path')
    el(
      o.closed ? 'polygon' : 'polyline',
      { points: (o.points || []).map((p) => p.x + ',' + p.y).join(' '), ...attrs },
      g,
    );
  if (o.text) {
    const p = labelPosition(o);
    const textGroup = el(
      'g',
      {
        transform: `translate(${p.x},${p.y}) scale(${1 / CSS_PER_CM},${-1 / CSS_PER_CM})`,
        color: stroke,
      },
      g,
    );
    if (!renderLabel?.(textGroup, o.text, o, CSS_PER_CM)) {
      const text = el(
        'text',
        {
          x: 0,
          y: 0,
          'text-anchor': 'middle',
          'dominant-baseline': 'central',
          'font-family': 'Cambria Math, STIX Two Text, Georgia, serif',
          'font-size': 14,
          fill: stroke,
        },
        textGroup,
      );
      textGroup.dataset.baseline = '4';
      text.textContent = o.text.replace(/^\$|\$$/g, '');
    }
    if (onLabelMetrics) {
      const box = textGroup.getBBox();
      onLabelMetrics(o.id, {
        baseline: Number(textGroup.dataset.baseline || 0) / CSS_PER_CM,
        width: box.width / CSS_PER_CM,
        height: box.height / CSS_PER_CM,
      });
    }
  }
}
export function createRenderer(svg, callbacks) {
  const defs = el('defs', {}, svg),
    pat = el(
      'pattern',
      { id: 'drafting-grid', patternUnits: 'userSpaceOnUse', width: 10, height: 10 },
      defs,
    );
  const dot = el('circle', { cx: 0, cy: 0, r: 0.85, fill: '#746b60', opacity: 0.34 }, pat);
  const background = el('rect', { width: '100%', height: '100%', fill: '#f3f0e9' }, svg);
  const page = el('rect', { fill: '#fffdf8', stroke: '#d7cec0', 'stroke-width': 1 }, svg);
  const dots = el('rect', { width: '100%', height: '100%', fill: 'url(#drafting-grid)' }, svg);
  const world = el('g', {}, svg),
    drawing = el('g', {}, world),
    overlay = el('g', { 'pointer-events': 'none' }, world),
    badges = el('g', { 'pointer-events': 'none', 'aria-hidden': 'true' }, svg);
  const cache = new Map();
  return function paint(state) {
    const {
      objects,
      selected,
      view,
      snap,
      guides,
      marquee,
      grid,
      width,
      height,
      paperWidth,
      draft,
      editing,
      revision,
      layoutPreview,
      markKey,
      coarse,
    } = state;
    const k = view.scale,
      ox = width / 2 - view.cx * k,
      oy = height / 2 + view.cy * k;
    const screen = (p) => ({ x: ox + p.x * k, y: oy - p.y * k });
    const paperHeight = paperWidth * 0.72;
    const origin = screen({ x: -paperWidth / 2, y: paperHeight / 2 });
    page.setAttribute('x', origin.x);
    page.setAttribute('y', origin.y);
    page.setAttribute('width', paperWidth * k);
    page.setAttribute('height', paperHeight * k);
    dots.style.display = grid ? '' : 'none';
    const step = k * (k < 24 ? 1 : k > 110 ? 0.25 : 0.5);
    pat.setAttribute('width', step);
    pat.setAttribute('height', step);
    pat.setAttribute('x', ox % step);
    pat.setAttribute('y', oy % step);
    dot.setAttribute('r', grid ? 0.8 : 0);
    world.setAttribute('transform', `translate(${ox},${oy}) scale(${k},${-k})`);
    const present = new Set();
    let last = null;
    for (const o of objects) {
      if (o.unresolved) continue;
      present.add(o.id);
      let entry = cache.get(o.id);
      if (!entry) {
        entry = { g: el('g', { 'data-object-id': o.id }), hash: '' };
        cache.set(o.id, entry);
      }
      if (last ? last.nextSibling !== entry.g : drawing.firstChild !== entry.g)
        drawing.insertBefore(entry.g, last ? last.nextSibling : drawing.firstChild);
      last = entry.g;
      const hash = (o.text ? revision : '') + JSON.stringify(o);
      if (hash !== entry.hash) {
        renderObject(entry.g, o, callbacks.renderLabel, callbacks.onLabelMetrics);
        entry.hash = hash;
      }
    }
    for (const [id, entry] of cache) {
      if (!present.has(id)) {
        entry.g.remove();
        cache.delete(id);
      }
    }
    overlay.replaceChildren();
    badges.replaceChildren();
    if (layoutPreview) {
      for (const o of layoutPreview.objects) {
        if (o.unresolved || !layoutPreview.ids.has(o.id)) continue;
        const ghost = el('g', { opacity: 0.55 }, overlay);
        renderObject(ghost, { ...o, stroke: SNAP }, callbacks.renderLabel);
        const before = objects.find((p) => p.id === o.id);
        if (before) {
          const a = center(before),
            b = center(o);
          line(overlay, a, b, {
            stroke: SNAP,
            'stroke-width': 1 / k,
            'stroke-dasharray': `${3 / k} ${2 / k}`,
          });
        }
      }
    }
    if (draft) renderObject(el('g', { opacity: 0.72 }, overlay), draft, callbacks.renderLabel);
    for (const o of objects) {
      if (!selected.has(o.id) || o.unresolved) continue;
      const b = bounds(o),
        pad = 4 / k;
      if ((markKey && o.id === [...selected].at(-1)) || layoutPreview?.key === o.id) {
        el(
          'rect',
          {
            x: b.left - 2 * pad,
            y: b.bottom - 2 * pad,
            width: b.width + 4 * pad,
            height: b.height + 4 * pad,
            stroke: SNAP,
            'stroke-width': 1.5 / k,
            fill: 'none',
          },
          overlay,
        );
        const at = screen({ x: b.left - 2 * pad, y: b.top + 2 * pad });
        el(
          'text',
          { x: at.x, y: at.y - 4, fill: SNAP, 'font-family': 'system-ui', 'font-size': 11 },
          badges,
        ).textContent = 'Key';
      }
      el(
        'rect',
        {
          x: b.left - pad,
          y: b.bottom - pad,
          width: b.width + 2 * pad,
          height: b.height + 2 * pad,
          stroke: ACCENT,
          opacity: 0.65,
          'stroke-width': 1 / k,
          'stroke-dasharray': `${3 / k} ${3 / k}`,
          fill: 'none',
        },
        overlay,
      );
      if (selected.size !== 1 || o.locked) continue;
      if (o.type === 'curve') {
        line(overlay, start(o), { x: o.c1x, y: o.c1y }, { stroke: ACCENT, 'stroke-width': 1 / k });
        line(overlay, end(o), { x: o.c2x, y: o.c2y }, { stroke: ACCENT, 'stroke-width': 1 / k });
      }
      for (const h of handles(o))
        el(
          'circle',
          {
            cx: h.x,
            cy: h.y,
            r: (coarse ? 6 : editing ? 4.5 : 3.5) / k,
            fill: '#fffdf8',
            stroke: ACCENT,
            'stroke-width': 1.4 / k,
          },
          overlay,
        );
    }
    const dash = {
      fill: 'none',
      stroke: SNAP,
      'stroke-width': 1 / k,
      'stroke-dasharray': `${4 / k} ${3 / k}`,
    };
    for (const g of guides || []) {
      if (g.segments) {
        for (const [a, b] of g.segments) {
          const p = (t) => (g.axis === 'x' ? { x: t, y: g.pos } : { x: g.pos, y: t });
          line(overlay, p(a), p(b), { ...dash, 'stroke-dasharray': null });
          for (const t of [a, b]) {
            const q = p(t),
              n = g.axis === 'x' ? { x: 0, y: 4 / k } : { x: 4 / k, y: 0 };
            line(overlay, sub(q, n), add(q, n), dash);
          }
          const q = screen(p((a + b) / 2)),
            txt = el(
              'text',
              {
                x: q.x + 3,
                y: q.y - 5,
                fill: SNAP,
                'font-size': 10,
                'text-anchor': 'middle',
                'font-family': 'system-ui',
              },
              badges,
            );
          txt.textContent = Number((b - a).toFixed(2)) + ' cm';
        }
      } else {
        const p = (t) => (g.axis === 'x' ? { x: g.value, y: t } : { x: t, y: g.value });
        line(overlay, p(g.from - 0.3), p(g.to + 0.3), dash);
      }
    }
    if (snap) {
      const p = screen(snap),
        r = 5;
      el(
        'path',
        {
          d: `M${p.x},${p.y - r}l${r},${r} -${r},${r} -${r},-${r}Z`,
          stroke: SNAP,
          'stroke-width': 1.5,
          fill: '#f4fbf8',
        },
        badges,
      );
      const left = Math.max(2, Math.min(width - 8 - snap.kind.length * 7 - 9, p.x + 10)),
        top = Math.max(2, Math.min(height - 20, p.y - 23));
      el(
        'rect',
        { x: left, y: top, width: snap.kind.length * 6.6 + 12, height: 18, rx: 3, fill: '#195c54' },
        badges,
      );
      el(
        'text',
        { x: left + 6, y: top + 12.5, fill: 'white', 'font-size': 11, 'font-family': 'system-ui' },
        badges,
      ).textContent = snap.kind;
    }
    if (marquee) {
      const a = screen(marquee.a),
        b = screen(marquee.b);
      el(
        'rect',
        {
          x: Math.min(a.x, b.x),
          y: Math.min(a.y, b.y),
          width: Math.abs(a.x - b.x),
          height: Math.abs(a.y - b.y),
          stroke: ACCENT,
          fill: ACCENT,
          'fill-opacity': 0.07,
        },
        badges,
      );
    }
  };
}
