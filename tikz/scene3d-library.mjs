// Every tile creates an ordinary editable object. Curve equations use radians.
import { objectDefaults, sceneDefaults, sceneGeometry } from './scene3d-model.mjs';
import { surfacePresets } from './surface-model.mjs';
import { shapeThumbnail } from './shape-picker.mjs';
import { constructionTools, makeConstruction } from './scene3d-constructions.mjs';
import { button, el, modal } from './dom.mjs';

const tau = 2 * Math.PI;
const kinds = [
  ['point', 'Point'],
  ['label', 'Math label'],
  ['segment', 'Segment'],
  ['vector', 'Vector'],
  ['polyline', 'Polyline'],
  ['polygon', 'Polygon'],
  ['circle', 'Circle'],
  ['plane', 'Plane'],
  ['box', 'Box'],
];
const curves = [
  ['curve', 'Space curve', {}],
  ['helix', 'Helix', { x: 'cos(t)', y: 'sin(t)', z: 't/4', tmin: -tau, tmax: tau }],
  [
    'trefoil',
    'Trefoil knot',
    {
      x: '(2+cos(3*t))*cos(2*t)',
      y: '(2+cos(3*t))*sin(2*t)',
      z: 'sin(3*t)',
      tmin: 0,
      tmax: tau,
      samples: 180,
    },
  ],
  [
    'lissajous',
    'Lissajous curve',
    { x: 'sin(3*t)', y: 'sin(4*t+0.6)', z: 'sin(5*t)', tmin: 0, tmax: tau, samples: 200 },
  ],
  [
    'viviani',
    'Viviani curve',
    { x: '1+cos(t)', y: 'sin(t)', z: '2*sin(t/2)', tmin: 0, tmax: 2 * tau, samples: 150 },
  ],
];
const solids = [
  [
    'tetrahedron',
    'Tetrahedron',
    [
      [1, 1, 1],
      [1, -1, -1],
      [-1, 1, -1],
      [-1, -1, 1],
    ],
    [
      [0, 1],
      [0, 2],
      [0, 3],
      [1, 2],
      [1, 3],
      [2, 3],
    ],
  ],
  [
    'octahedron',
    'Octahedron',
    [
      [1.5, 0, 0],
      [-1.5, 0, 0],
      [0, 1.5, 0],
      [0, -1.5, 0],
      [0, 0, 1.5],
      [0, 0, -1.5],
    ],
    [
      [0, 2],
      [0, 3],
      [0, 4],
      [0, 5],
      [1, 2],
      [1, 3],
      [1, 4],
      [1, 5],
      [2, 4],
      [2, 5],
      [3, 4],
      [3, 5],
    ],
  ],
];
export const library = [
  ...kinds.map(([kind, label]) => ({
    id: kind,
    label,
    group: 'Geometry',
    create: () => [objectDefaults(kind)],
  })),
  ...solids.map(([id, label, vertices, edges]) => ({
    id,
    label,
    group: 'Geometry',
    create: () =>
      edges.map(([i, j]) => ({
        ...objectDefaults('segment'),
        name: label + ' ' + (i + 1) + '–' + (j + 1),
        a: vertices[i].slice(),
        b: vertices[j].slice(),
      })),
  })),
  ...curves.map(([id, label, settings]) => ({
    id,
    label,
    group: 'Curves',
    create: () => [{ ...objectDefaults('curve'), name: label, ...settings }],
  })),
  {
    id: 'sphere',
    label: 'Sphere',
    group: 'Surfaces',
    create: () => {
      const sphere = objectDefaults('surface', 'ellipsoid');
      sphere.name = 'Sphere';
      Object.assign(sphere.surface, { a: 1.5, b: 1.5, c: 1.5 });
      return [sphere];
    },
  },
  ...surfacePresets.map(({ id, label }) => ({
    id: 'surface-' + id,
    label,
    group: 'Surfaces',
    surface: id,
    create: () => [objectDefaults('surface', id)],
  })),
  {
    id: 'implicit',
    label: 'Implicit surface',
    group: 'Surfaces',
    create: () => [objectDefaults('implicit')],
  },
  { id: 'field', label: 'Vector field', group: 'Fields', create: () => [objectDefaults('field')] },
  {
    id: 'radial',
    label: 'Radial field',
    group: 'Fields',
    create: () => [
      {
        ...objectDefaults('field'),
        name: 'Radial field',
        fx: 'x',
        fy: 'y',
        fz: 'z',
        min: [-1, -1, -1],
        max: [1, 1, 1],
        grid: 3,
        factor: 0.45,
        unit: true,
      },
    ],
  },
  {
    id: 'parametric',
    label: 'Parametric surface',
    group: 'Surfaces',
    create: () => [objectDefaults('parametric')],
  },
  ...constructionTools.map((tool) => ({
    id: tool.kind,
    label: tool.label,
    group: 'Constructions',
    construction: tool,
    create: (objects, selected) => [makeConstruction(tool.kind, objects, selected)],
  })),
];
const cache = new Map();
function thumbnail(item) {
  if (cache.has(item.id)) return cache.get(item.id).cloneNode(true);
  let node;
  if (item.surface && item.surface !== 'custom-graph') node = shapeThumbnail('wire-' + item.surface);
  else {
    const ns = 'http://www.w3.org/2000/svg';
    node = document.createElementNS(ns, 'svg');
    node.setAttribute('aria-hidden', 'true');
    function part(tag, attrs) {
      const child = document.createElementNS(ns, tag);
      for (const [key, value] of Object.entries(attrs)) child.setAttribute(key, value);
      node.append(child);
    }
    if (item.construction) {
      node.setAttribute('viewBox', '0 0 70 42');
      const paths = {
        midpoint: 'M8 32 L62 10',
        foot: 'M9 33 L61 33 M32 7 V33 M32 27 h6 v6',
        intersection: 'M7 26 L53 14 L65 25 L21 36 Z M14 3 L54 39',
        section: 'M9 25 C9 4 61 4 61 25 M9 25 C9 41 61 41 61 25 M9 25 C18 14 54 14 61 25 C52 32 16 32 9 25Z',
      };
      part('path', {
        d: paths[item.id] || 'M10 30 L60 10',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': 1.5,
      });
      part('circle', { cx: 35, cy: item.id === 'foot' ? 33 : 21, r: 2.8, fill: '#ab5035' });
    } else {
      const g = sceneGeometry(
        { ...sceneDefaults(), axes: false, objects: item.create() },
        { interactive: true },
      );
      const b = g.bounds,
        w = Math.max(0.5, b.right - b.left),
        h = Math.max(0.5, b.top - b.bottom),
        m = 0.14 * Math.max(w, h);
      node.setAttribute(
        'viewBox',
        [0.5 * (b.left + b.right - w) - m, -0.5 * (b.top + b.bottom + h) - m, w + 2 * m, h + 2 * m].join(' '),
      );
      for (const path of g.paths) {
        part('path', {
          d:
            path.points.map(([x, y], i) => (i ? 'L' : 'M') + x + ' ' + -y).join(' ') +
            (path.closed ? ' Z' : ''),
          stroke: path.ink,
          fill: path.fill || 'none',
          'fill-opacity': 0.15,
          'stroke-width': 1.1,
          'vector-effect': 'non-scaling-stroke',
        });
        if (path.arrow) {
          const [x, y] = path.points.at(-1);
          part('circle', { cx: x, cy: -y, r: m * 0.25, fill: path.ink });
        }
      }
      for (const mark of g.marks) {
        if (mark.kind === 'point')
          part('circle', { cx: mark.x, cy: -mark.y, r: 0.08 * Math.max(w, h), fill: mark.ink });
        else {
          part('text', {
            x: mark.x,
            y: -mark.y,
            'text-anchor': 'middle',
            'dominant-baseline': 'central',
            'font-size': 0.5 * Math.max(w, h),
            fill: mark.ink,
          });
          node.lastChild.textContent = 'α';
        }
      }
    }
  }
  cache.set(item.id, node);
  return node.cloneNode(true);
}
export function chooseSceneObject(add, trigger) {
  const body = el('div', { class: 's3-library' }),
    query = el('input', { type: 'search', placeholder: 'Search objects', 'aria-label': 'Search 3D objects' });
  const categories = el('div', { class: 's3-categories', 'aria-label': 'Object categories' });
  const tiles = el('div', { class: 's3-tiles' }),
    error = el('p', { hidden: true, role: 'alert' });
  const box = modal('Add a 3D object', body, { wide: true });
  box.classList.add('s3-library-dialog');
  let group = 'Geometry',
    chosen = false;
  const buttons = new Map();
  for (const name of ['Geometry', 'Surfaces', 'Curves', 'Fields', 'Constructions']) {
    const b = button(name, () => {
      group = name;
      query.value = '';
      redraw();
    });
    buttons.set(name, b);
    categories.append(b);
  }
  function redraw() {
    const term = query.value.trim().toLowerCase();
    for (const [key, b] of buttons) b.setAttribute('aria-pressed', String(!term && group === key));
    const show = library.filter((item) =>
      term
        ? (item.label + ' ' + item.group + ' ' + item.id).toLowerCase().includes(term)
        : item.group === group,
    );
    error.hidden = true;
    tiles.replaceChildren(
      ...show.map((item) => {
        const b = button(
          '',
          () => {
            try {
              add(item);
              chosen = true;
              box.close();
            } catch (e) {
              error.textContent = e.message;
              error.hidden = false;
            }
          },
          { 'aria-label': item.label },
        );
        b.append(thumbnail(item), el('span', {}, item.label));
        return b;
      }),
    );
    if (!show.length) tiles.append(el('p', {}, 'No matching objects.'));
  }
  const importData = button('Import XYZ data…', async () => {
    try {
      const { openXYZData } = await import('./scene3d-data.mjs');
      if (!box.open) return;
      openXYZData({
        onAdd: (objects) => {
          add({ id: 'data', label: 'XYZ data', create: () => objects });
          chosen = true;
          box.close();
        },
      });
    } catch (e) {
      error.textContent = e.message;
      error.hidden = false;
    }
  });
  query.oninput = redraw;
  body.append(query, categories, tiles, el('div', { class: 's3-library-foot' }, importData), error);
  redraw();
  query.focus();
  box.addEventListener(
    'close',
    () => {
      if (!chosen) trigger?.focus();
    },
    { once: true },
  );
  return box;
}
