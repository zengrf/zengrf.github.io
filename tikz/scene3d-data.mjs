import { el, field, modal } from './dom.mjs';
import { objectDefaults, project3D } from './scene3d-model.mjs';

const numeric = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
export function parseXYZ(text) {
  const points = [];
  for (const [i, line] of text.split(/\r\n?|\n/).entries()) {
    const row = line.trim();
    if (!row || row.startsWith('#') || row.startsWith('%')) continue;
    const values = row.includes(',') ? row.split(',').map((s) => s.trim()) : row.split(/\s+/);
    if (!points.length && values.map((s) => s.toLowerCase()).join(' ') === 'x y z') continue;
    if (
      values.length !== 3 ||
      !values.every((v) => numeric.test(v) && Number.isFinite(+v) && Math.abs(+v) <= 10000)
    )
      throw new Error('Row ' + (i + 1) + ' needs three finite coordinates between −10000 and 10000.');
    points.push(values.map(Number));
    if (points.length > 2048) throw new Error('A polyline accepts up to 2048 rows.');
  }
  if (!points.length) throw new Error('Enter x, y, z coordinates.');
  return points;
}
const svgNS = 'http://www.w3.org/2000/svg';
function svg(tag, attrs) {
  const node = document.createElementNS(svgNS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}
export function openXYZData({ onAdd }) {
  const data = el('textarea', {
    'aria-label': 'XYZ coordinates',
    rows: 6,
    placeholder: 'x,y,z\n0,0,0\n1,1,2',
    spellcheck: false,
  });
  const file = el('input', {
    type: 'file',
    accept: '.csv,.tsv,.xyz,.txt',
    'aria-label': 'Open coordinate file',
  });
  const type = el(
    'select',
    { 'aria-label': 'Plot data as' },
    el('option', { value: 'path' }, 'Connected polyline'),
    el('option', { value: 'points' }, 'Separate points'),
  );
  const board = svg('svg', {
    'aria-label': 'Projected data preview',
    role: 'img',
    style: 'width:100%;height:110px;background:var(--sheet)',
  });
  const status = el('output', { 'aria-live': 'polite' });
  let points = [],
    name = 'XYZ data',
    revision = 0;
  function update() {
    board.replaceChildren();
    try {
      points = parseXYZ(data.value);
      if (type.value === 'points' && points.length > 256)
        throw new Error('Use a polyline for more than 256 points.');
      if (type.value === 'path' && points.length < 2) throw new Error('A polyline needs at least two rows.');
      const projected = points.map((p) => {
        const [x, y] = project3D({ azimuth: 38, elevation: 23 }, p);
        return [x, -y];
      });
      const xs = projected.map((p) => p[0]),
        ys = projected.map((p) => p[1]),
        w = Math.max(...xs) - Math.min(...xs),
        h = Math.max(...ys) - Math.min(...ys);
      const pad = Math.max(w, h, 0.01) * 0.1;
      board.setAttribute(
        'viewBox',
        [Math.min(...xs) - pad, Math.min(...ys) - pad, w + 2 * pad, h + 2 * pad].join(' '),
      );
      if (type.value === 'path')
        board.append(
          svg('polyline', {
            points: projected.map((p) => p.join(',')).join(' '),
            stroke: '#24646b',
            fill: 'none',
            'stroke-width': 1.5,
            'vector-effect': 'non-scaling-stroke',
          }),
        );
      else
        for (const [cx, cy] of projected)
          board.append(svg('circle', { cx, cy, r: pad * 0.14, fill: '#24646b' }));
      status.textContent = points.length + ' coordinates';
      return true;
    } catch (error) {
      points = [];
      status.textContent = data.value.trim() ? error.message : '';
      return false;
    }
  }
  data.oninput = () => {
    revision++;
    update();
  };
  type.onchange = update;
  file.onchange = async () => {
    const item = file.files[0],
      ticket = ++revision;
    if (!item) return;
    try {
      if (item.size > 512 * 1024) throw new Error('Choose a coordinate file smaller than 512 KB.');
      const text = await item.text();
      if (ticket !== revision || !box.open) return;
      name = item.name;
      data.value = text;
      update();
    } catch (error) {
      if (ticket === revision) status.textContent = error.message;
    }
  };
  const box = modal(
    'Import XYZ coordinates',
    el(
      'div',
      { class: 'workspace-form' },
      field('Open file', file),
      field('Coordinates', data),
      field('Plot as', type),
      board,
      status,
    ),
    {
      action: 'Add to scene',
      accept: () => {
        if (!update()) throw new Error(status.textContent || 'Enter coordinates first.');
        const objects =
          type.value === 'points'
            ? points.map((at, i) => ({
                ...objectDefaults('point'),
                name: name + ' ' + (i + 1),
                at,
                text: '',
              }))
            : [{ ...objectDefaults('polyline'), name, points }];
        return onAdd(objects);
      },
    },
  );
  return box;
}
