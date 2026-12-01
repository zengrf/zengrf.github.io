import { objectDefaults, sceneDefaults } from './scene3d-model.mjs';
import { sceneTeX } from './scene3d-tex.mjs';

const teal = '#246d70',
  rust = '#a74730',
  indigo = '#585680',
  gold = '#ac7936';
const object = (kind, id, name, props) => ({ ...objectDefaults(kind), id, name, ...props });
const panel = (id, name, dimensions, items) =>
  object('inset', id, name, {
    dock: 'right',
    frame: false,
    axes2d: false,
    grid2d: false,
    xlabel: '',
    ylabel: '',
    ...dimensions,
    items,
  });
const stroke = (name, points, color, width, style = {}) => ({
  kind: 'path',
  name,
  points,
  color,
  width,
  ...style,
});
const label = (name, at, text, color) => ({ kind: 'label', name, at, text, color });
const dot = (name, at, color, radius) => ({ kind: 'point', name, at, text: '', color, radius });

// A regular hexagon in triangular-lattice coordinates. Each triangle's
// normalized area contributes to its three entries in the GKZ vector.
const latticeHexagon = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
];
function triangulate(a, b) {
  if (b - a === 1) return [{ diagonals: [], coordinates: [0, 0, 0, 0, 0, 0] }];
  const out = [];
  for (let k = a + 1; k < b; k++) {
    for (const l of triangulate(a, k))
      for (const r of triangulate(k, b)) {
        const coordinates = l.coordinates.map((x, i) => x + r.coordinates[i]);
        const [x, y] = latticeHexagon[a - 1],
          [u, v] = latticeHexagon[k - 1],
          [w, z] = latticeHexagon[b - 1];
        const area = (u - x) * (z - y) - (v - y) * (w - x);
        for (const i of [a, k, b]) coordinates[i - 1] += area;
        const diagonals = [...l.diagonals, ...r.diagonals];
        if (k - a > 1) diagonals.push(String(a) + k);
        if (b - k > 1) diagonals.push(String(k) + b);
        out.push({ diagonals: diagonals.sort(), coordinates });
      }
  }
  return out;
}
export function hexagonSeeds() {
  return triangulate(1, 6).map((seed) => {
    // The constant and first Fourier modes are fixed for all triangulations.
    // The three remaining real modes span the secondary polytope isometrically.
    const point = [0, 0, 0];
    seed.coordinates.forEach((area, i) => {
      const angle = (2 * Math.PI * i) / 3;
      point[0] += (area * Math.cos(angle)) / Math.sqrt(3);
      point[1] += (area * Math.sin(angle)) / Math.sqrt(3);
      point[2] += (area * (i % 2 ? -1 : 1)) / Math.sqrt(6);
    });
    return { ...seed, key: seed.diagonals.join('-'), point };
  });
}
const neighbors = (a, b) => a.diagonals.filter((d) => b.diagonals.includes(d)).length === 2;
const fan = '13-14-15',
  afterFlip = '14-15-24';
export function exchangePanel(first, second) {
  const seeds = hexagonSeeds();
  const a = seeds.find((s) => s.key === first),
    b = seeds.find((s) => s.key === second);
  if (!a || !b || !neighbors(a, b)) throw new Error('Choose two adjacent hexagon seeds.');
  const diagonals = a.diagonals,
    other = b.diagonals;
  const old = diagonals.find((d) => !other.includes(d)),
    next = other.find((d) => !diagonals.includes(d));
  const shared = diagonals.filter((d) => other.includes(d));
  const quad = [...old, ...next].sort(),
    [i, j, k, l] = quad;
  const minor = (a, b) => 'p_{' + a + b + '}';
  const product = (a, b, c, d) => minor(a, b) + minor(c, d);
  const relation = product(i, k, j, l) + '=' + product(i, j, k, l) + '+' + product(i, l, j, k);
  const vertices = Array.from({ length: 6 }, (_, i) => {
    const t = ((90 - i * 60) * Math.PI) / 180;
    return [Math.cos(t), Math.sin(t) + 0.18];
  });
  const chord = (name, pair, color, width, style) =>
    stroke(
      name,
      [...pair].map((k) => vertices[Number(k) - 1]),
      color,
      width,
      style,
    );
  const items = [
    stroke('Hexagon', vertices, '#3f555e', 1.05, { closed: true }),
    stroke(
      'Exchange quadrilateral',
      quad.map((n) => vertices[Number(n) - 1]),
      gold,
      0,
      { closed: true, fill: gold, fillOpacity: 0.09 },
    ),
    ...shared.map((d) => chord('Shared diagonal · ' + d, d, '#84969a', 0.8)),
    chord('Old diagonal · ' + old, old, teal, 1.8),
    chord('New diagonal · ' + next, next, rust, 1.8, { dashed: true }),
  ];
  vertices.forEach(([x, y], i) => {
    items.push(dot('Vertex ' + (i + 1), [x, y], '#3f555e', 1.65));
    items.push(label('Index ' + (i + 1), [x * 1.15, (y - 0.18) * 1.14 + 0.18], String(i + 1), '#3f555e'));
  });
  items.push(label('Plücker exchange relation', [0, -1.37], relation, '#413a36'));
  return panel(
    'exchange-' + [first, second].sort().join('_'),
    'Hexagon · ' + old + ' ↔ ' + next,
    { w: 5.2, h: 5.1, xmin: -1.52, xmax: 1.52, ymin: -1.61, ymax: 1.39 },
    items,
  );
}
export function grassmannianAssociahedron() {
  const seeds = hexagonSeeds(),
    objects = [];
  const diagonals = [...new Set(seeds.flatMap((s) => s.diagonals))];
  for (const d of diagonals) {
    const incident = seeds.filter((s) => s.diagonals.includes(d));
    // The link of a hexagon diagonal is a square or pentagon. Follow its boundary.
    const cycle = [incident[0]];
    while (cycle.length < incident.length)
      cycle.push(incident.find((s) => !cycle.includes(s) && neighbors(s, cycle.at(-1))));
    objects.push(
      object('polygon', 'facet' + d, 'Facet · ' + d, {
        points: cycle.map((s) => s.point),
        width: 0,
        fill: incident.length === 4 ? '#8d809c' : '#6e9c97',
        fillOpacity: 0.11,
      }),
    );
  }
  for (const [i, a] of seeds.entries())
    for (const b of seeds.slice(i + 1)) {
      if (!neighbors(a, b)) continue;
      const old = a.diagonals.find((d) => !b.diagonals.includes(d)),
        next = b.diagonals.find((d) => !a.diagonals.includes(d));
      const active = [a.key, b.key].includes(fan) && [a.key, b.key].includes(afterFlip);
      objects.push(
        object('segment', 'flip-' + a.key + '_' + b.key, 'Flip ' + old + ' ↔ ' + next + ' · ' + a.key, {
          a: a.point,
          b: b.point,
          color: active ? rust : '#406267',
          width: active ? 2.4 : 1,
        }),
      );
    }
  for (const seed of seeds) {
    const active = seed.key === fan || seed.key === afterFlip;
    objects.push(
      object('point', 'seed-' + seed.key, 'Seed ' + seed.diagonals.join(', '), {
        at: seed.point,
        text: '',
        radius: active ? 3.4 : 1.85,
        color: active ? (seed.key === fan ? teal : rust) : '#36555b',
      }),
    );
  }
  objects.push(exchangePanel(fan, afterFlip));
  return {
    ...sceneDefaults(),
    axes: false,
    azimuth: -1,
    elevation: -15,
    printWidth: 14,
    occlusion: 'dashed',
    objects,
  };
}

export function hurwitzUnits() {
  const units = [];
  for (let axis = 0; axis < 4; axis++)
    for (const sign of [1, -1]) {
      const v = [0, 0, 0, 0];
      v[axis] = sign;
      units.push(v);
    }
  for (let mask = 0; mask < 16; mask++) units.push([0, 1, 2, 3].map((i) => (mask & (1 << i) ? -0.5 : 0.5)));
  return units;
}
function quaternionName(q) {
  const symbols = ['1', 'i', 'j', 'k'],
    half = q.every((v) => Math.abs(v) === 0.5);
  const terms = q
    .map((v, i) => (v === 0 ? '' : (v < 0 ? '−' : '+') + symbols[i]))
    .join('')
    .replace(/^\+/, '');
  return half ? '(' + terms + ')/2' : terms;
}
const frame = (q) => (q.some((v) => Math.abs(v) === 1) ? 0 : (q.filter((v) => v < 0).length % 2) + 1);
export function schlegel24([a, b, c, d]) {
  // From (.91,.91,0,0) only a+b=1 is visible. Intersect the ray with that
  // facet and use three perpendicular axes in its affine hull.
  const t = 0.82 / (1.82 - a - b);
  return [a - b, c + d, c - d].map((v) => 2.35 * t * v);
}
function mcKayPanel() {
  const center = [0, 0],
    items = [],
    places = [];
  for (let i = 0; i < 3; i++) {
    const angle = ((90 + 120 * i) * Math.PI) / 180,
      dir = [Math.cos(angle), Math.sin(angle)];
    const at = (r) => dir.map((v) => v * r),
      a = at(0.63),
      b = at(1.26);
    const chi = ['1', String.raw`\chi`, String.raw`\chi^2`][i];
    const twist = ['V', String.raw`V\chi`, String.raw`V\chi^2`][i];
    items.push(
      stroke('Tensor V · W to ' + twist, [center, a], teal, 1.3),
      stroke('Tensor V · ' + twist + ' to ' + chi, [a, b], teal, 1.3),
    );
    places.push(
      dot(twist + ' · dimension 2', a, teal, 2.6),
      dot(chi + ' · dimension 1', b, i === 0 ? rust : gold, 2.6),
    );
    const labelPos = i === 0 ? [a[0] + 0.19, a[1]] : [a[0], a[1] - 0.17];
    places.push(
      label('Character ' + twist, labelPos, twist, teal),
      label('Character ' + chi, at(1.5), chi, '#5e4e47'),
    );
  }
  places.push(
    dot('W = Sym² V · dimension 3', center, indigo, 3.35),
    label('Three-dimensional representation', [0.19, 0.12], 'W', indigo),
  );
  places.push(label('Affine Dynkin type', [0, -1.32], String.raw`\widetilde{E}_6`, '#404651'));
  return panel(
    'mckay',
    'Tensoring with the defining representation V',
    { w: 3.95, h: 3.95, xmin: -1.62, xmax: 1.62, ymin: -1.49, ymax: 1.64 },
    [...items, ...places],
  );
}
export function hurwitzMcKay() {
  const units = hurwitzUnits(),
    xyz = units.map(schlegel24),
    objects = [];
  for (let i = 0; i < units.length; i++)
    for (let j = i + 1; j < units.length; j++) {
      const a = units[i],
        b = units[j];
      if (a.reduce((n, v, k) => n + v * b[k], 0) !== 0.5) continue;
      const outer = a[0] + a[1] === 1 && b[0] + b[1] === 1;
      const inner = Math.min(a[0] + a[1], b[0] + b[1]) < 0;
      objects.push(
        object('segment', 'edge-' + i + '-' + j, quaternionName(a) + ' ↔ ' + quaternionName(b), {
          a: xyz[i],
          b: xyz[j],
          color: outer ? '#235d67' : inner ? '#79778f' : '#658686',
          width: outer ? 1.45 : inner ? 0.72 : 0.9,
          opacity: outer ? 1 : inner ? 0.61 : 0.78,
        }),
      );
    }
  for (const [i, q] of units.entries())
    objects.push(
      object('point', 'unit-' + i, quaternionName(q), {
        at: xyz[i],
        radius: q[0] + q[1] === 1 ? 2.95 : 2.2,
        color: [rust, teal, indigo][frame(q)],
        text: '',
      }),
    );
  objects.push(mcKayPanel());
  return { ...sceneDefaults(), axes: false, azimuth: 46, elevation: 31, printWidth: 13.5, objects };
}

export const clusterMcKayExamples = [
  [
    'Grassmannian cluster mutations',
    () => sceneTeX(grassmannianAssociahedron()),
    '3D + 2D',
    'Cluster algebras',
    'Gr(2,6) Grassmannian Plücker exchange relation type A3 GKZ secondary polytope Stasheff associahedron hexagon triangulations seed mutation diagonal flip',
    ['Advanced', 'Algebraic geometry'],
  ],
  [
    'Hurwitz units and the McKay correspondence',
    () => sceneTeX(hurwitzMcKay()),
    '3D + 2D',
    'Representation theory',
    'binary tetrahedral quaternion group 24-cell Schlegel projection affine E6 ADE Kleinian quotient surface singularity tensor product character',
    ['Advanced'],
  ],
];
