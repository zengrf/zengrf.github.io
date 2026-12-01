import { objectDefaults } from './scene3d-model.mjs';
import { surfacePresets, surfaceDefaults } from './surface-model.mjs';
import { constructionTools, makeConstruction } from './scene3d-constructions.mjs';

const tau = 2 * Math.PI;
const pi = Math.PI;
const teal = '#236a70',
  copper = '#a14831',
  gold = '#92723f';
const obj = (kind, name, values = {}) => ({ ...objectDefaults(kind), name, ...values });
const parameter = (key, label, value, min, max, step = 'any') => ({ key, label, value, min, max, step });

function preset(id, label, group, keywords, generate, params = []) {
  const defaults = Object.fromEntries(params.map((p) => [p.key, p.value]));
  return {
    id,
    label,
    group,
    keywords,
    params,
    defaults,
    create: (objects = [], selected, settings = {}) =>
      generate({ ...defaults, ...settings }, objects, selected),
  };
}
function simple(kind, label, group, keywords) {
  return preset(kind, label, group, keywords, () => [objectDefaults(kind)]);
}
const geometry = [
  ['point', 'Point', 'vertex coordinate dot'],
  ['label', 'Math label', 'text formula latex annotation'],
  ['segment', 'Segment', 'straight line edge'],
  ['vector', 'Vector', 'arrow direction'],
  ['polyline', 'Polyline', 'path vertices chain'],
  ['polygon', 'Polygon', 'face vertices'],
  ['circle', 'Circle', 'disk normal'],
  ['plane', 'Plane', 'flat patch grid'],
  ['box', 'Box', 'cube cuboid rectangular prism'],
  ['inset', '2D inset', '2d inset chart plot overlay projection graph plane'],
].map(([id, label, tags]) => simple(id, label, 'Geometry', tags));
const originalSurfaces = surfacePresets.map(({ id, label, keywords, controls }) => {
  const dimensions = surfaceDefaults(id);
  const p = preset(
    'surface-' + id,
    label,
    'Surfaces',
    keywords ?? '',
    (settings) => {
      const o = objectDefaults('surface', id);
      Object.assign(o.surface, settings);
      return [o];
    },
    controls.map((c) => ({ ...c, value: dimensions[c.key] })),
  );
  return { ...p, surface: id };
});
const sphere = preset(
  'sphere',
  'Sphere',
  'Surfaces',
  'round ball ellipsoid quadric globe',
  ({ radius }) => {
    const o = objectDefaults('surface', 'ellipsoid');
    o.name = 'Sphere';
    Object.assign(o.surface, { a: radius, b: radius, c: radius });
    return [o];
  },
  [parameter('radius', 'Radius', 1.5, 0.1, 8)],
);
const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
const minus = (a, b) => a.map((x, i) => x - b[i]);
const cross = ([a, b, c], [d, e, f]) => [b * f - c * e, c * d - a * f, a * e - b * d];
const unit = (a) => a.map((v) => v / Math.hypot(...a));
function facesOf(vertices) {
  // A supporting plane identifies an entire convex face, including coplanar corners.
  const faces = new Map();
  for (let i = 0; i < vertices.length; i++)
    for (let j = 0; j < i; j++)
      for (let k = 0; k < j; k++) {
        let n = cross(minus(vertices[j], vertices[i]), minus(vertices[k], vertices[i]));
        if (Math.hypot(...n) < 1e-8) continue;
        n = unit(n);
        const levels = vertices.map((v) => dot(n, minus(v, vertices[i])));
        if (Math.min(...levels) < -1e-7 && Math.max(...levels) > 1e-7) continue;
        if (Math.max(...levels) > 1e-7) n = n.map((x) => -x);
        const face = vertices.map((_, t) => t).filter((t) => Math.abs(levels[t]) < 1e-7),
          key = face.join(',');
        if (faces.has(key)) continue;
        const center = [0, 1, 2].map((a) => face.reduce((s, t) => s + vertices[t][a], 0) / face.length);
        const u = unit(minus(vertices[face[0]], center)),
          v = cross(n, u);
        const angle = (t) =>
          Math.atan2(dot(v, minus(vertices[t], center)), dot(u, minus(vertices[t], center)));
        faces.set(
          key,
          face.sort((a, b) => angle(a) - angle(b)),
        );
      }
  return [...faces.values()];
}
function signOrbit(x, y, z, allPermutations = false) {
  const vertices = new Map();
  let bases = [
    [x, y, z],
    [y, z, x],
    [z, x, y],
  ];
  if (allPermutations) bases.push([y, x, z], [x, z, y], [z, y, x]);
  for (const v of bases)
    for (const sx of [-1, 1])
      for (const sy of [-1, 1])
        for (const sz of [-1, 1]) {
          const p = [sx * v[0], sy * v[1], sz * v[2]];
          vertices.set(p.join(','), p);
        }
  return [...vertices.values()];
}
const phi = (1 + Math.sqrt(5)) / 2;
const radius = parameter('radius', 'Radius', 1.5, 0.1, 8);
const height = parameter('height', 'Height', 2.4, 0.1, 12);
const sides = parameter('sides', 'Sides', 5, 3, 12, 1);
function polyhedron(label, vertices, faces, outline) {
  if (!outline)
    return faces.map((face, i) =>
      obj('polygon', label + ' · face ' + (i + 1), {
        points: face.map((k) => vertices[k].slice()),
        fill: teal,
        fillOpacity: 0.1,
        width: 1,
      }),
    );
  const edges = new Map();
  for (const face of faces)
    for (let i = 0; i < face.length; i++) {
      const a = face[i],
        b = face[(i + 1) % face.length],
        pair = [Math.min(a, b), Math.max(a, b)];
      edges.set(pair.join(','), pair);
    }
  return [...edges.values()].map(([a, b]) =>
    obj('segment', label + ' ' + (a + 1) + '–' + (b + 1), { a: vertices[a].slice(), b: vertices[b].slice() }),
  );
}
const outline = { key: 'outline', label: 'Edges only', value: false, type: 'checkbox' };
function regular(id, label, keywords, vertices) {
  let faces;
  const norm = Math.max(...vertices.map((v) => Math.hypot(...v)));
  return preset(
    id,
    label,
    'Solids',
    keywords,
    (settings) => {
      faces ??= facesOf(vertices);
      return polyhedron(
        label,
        vertices.map((v) => v.map((x) => (x * settings.radius) / norm)),
        faces,
        settings.outline,
      );
    },
    [radius, outline],
  );
}
const solids = [
  regular('tetrahedron', 'Tetrahedron', 'platonic solid simplex triangular pyramid', [
    [1, 1, 1],
    [1, -1, -1],
    [-1, 1, -1],
    [-1, -1, 1],
  ]),
  regular('octahedron', 'Octahedron', 'platonic dual cube cross polytope', signOrbit(1, 0, 0)),
  regular('dodecahedron', 'Dodecahedron', 'platonic pentagons golden ratio', [
    ...signOrbit(1, 1, 1),
    ...signOrbit(0, 1 / phi, phi),
  ]),
  regular('icosahedron', 'Icosahedron', 'platonic triangular facets golden ratio', signOrbit(0, 1, phi)),
  regular('cuboctahedron', 'Cuboctahedron', 'archimedean solid rectified cube', signOrbit(0, 1, 1)),
  regular('rhombic-dodecahedron', 'Rhombic dodecahedron', 'fcc voronoi cell rhombus crystal catalan', [
    ...signOrbit(1, 1, 1),
    ...signOrbit(0, 0, 2),
  ]),
  regular(
    'truncated-octahedron',
    'Truncated octahedron',
    'bcc voronoi cell crystal archimedean hexagonal',
    signOrbit(0, 1, 2, true),
  ),
];
const ring = (n, r, z, turn = 0) =>
  Array.from({ length: n }, (_, i) => [
    r * Math.cos((tau * i) / n + turn),
    r * Math.sin((tau * i) / n + turn),
    z,
  ]);
for (const [id, label, n] of [
  ['prism', 'Prism', 6],
  ['antiprism', 'Antiprism', 5],
  ['pyramid', 'Pyramid', 4],
  ['bipyramid', 'Bipyramid', 5],
  ['frustum', 'Pyramidal frustum', 4],
]) {
  const params = [{ ...sides, value: n }, radius, height];
  if (id === 'frustum') params.push(parameter('top', 'Top radius', 0.8, 0.1, 8));
  solids.push(
    preset(
      id,
      label,
      'Solids',
      'polyhedron base polygon ' + label,
      ({ sides: n, radius: r, height: h, top, outline }) => {
        const oneTip = id === 'pyramid',
          twoTips = id === 'bipyramid';
        const vertices = oneTip
          ? [...ring(n, r, -h / 2), [0, 0, h / 2]]
          : twoTips
            ? [...ring(n, r, 0), [0, 0, h / 2], [0, 0, -h / 2]]
            : [...ring(n, r, -h / 2), ...ring(n, top ?? r, h / 2, id === 'antiprism' ? pi / n : 0)];
        return polyhedron(label, vertices, facesOf(vertices), outline);
      },
      [...params, outline],
    ),
  );
}
function curve(id, label, keywords, x, y, z, tmin = 0, tmax = tau, samples = 200) {
  return preset(id, label, 'Curves', keywords, (s) => [obj('curve', label, { x, y, z, ...s })], [
    parameter('tmin', 'Start t', tmin, -10000, 10000),
    parameter('tmax', 'End t', tmax, -10000, 10000),
    parameter('samples', 'Samples', samples, 4, 2048, 1),
  ]);
}
const curves = [
  simple('curve', 'Space curve', 'Curves', 'custom parametric equation'),
  preset(
    'helix',
    'Helix',
    'Curves',
    'circular spiral screw spring pitch',
    ({ radius, pitch, turns }) => [
      obj('curve', 'Helix', {
        x: radius + '*cos(t)',
        y: radius + '*sin(t)',
        z: pitch + '*t/(2*pi)',
        tmin: -pi * turns,
        tmax: pi * turns,
        samples: Math.max(80, turns * 36),
      }),
    ],
    [radius, parameter('pitch', 'Pitch per turn', 1.05, 0.05, 8), parameter('turns', 'Turns', 3, 1, 12, 1)],
  ),
  curve(
    'trefoil',
    'Trefoil knot',
    'topology torus knot 3 crossings',
    '(2+cos(3*t))*cos(2*t)',
    '(2+cos(3*t))*sin(2*t)',
    'sin(3*t)',
  ),
  curve(
    'lissajous',
    'Lissajous curve',
    'harmonic oscillator frequencies',
    'sin(3*t)',
    'sin(4*t+0.6)',
    'sin(5*t)',
  ),
  curve(
    'viviani',
    'Viviani curve',
    'sphere cylinder intersection',
    '1+cos(t)',
    'sin(t)',
    '2*sin(t/2)',
    0,
    2 * tau,
  ),
  curve(
    'figure-eight',
    'Figure-eight knot',
    'topology four crossings 4_1',
    '(2+cos(2*t))*cos(3*t)',
    '(2+cos(2*t))*sin(3*t)',
    'sin(4*t)',
  ),
  curve(
    'twisted-cubic',
    'Twisted cubic',
    'algebraic geometry rational normal moment curve',
    't',
    't^2',
    't^3',
    -1.35,
    1.35,
  ),
  curve(
    'spherical-spiral',
    'Spherical spiral',
    'sphere navigation winding',
    'sin(t)*cos(8*t)',
    'sin(t)*sin(8*t)',
    'cos(t)',
    0,
    pi,
  ),
  curve(
    'rhumb',
    'Rhumb line',
    'loxodrome sphere navigation constant bearing',
    'cos(t)/cosh(t/4)',
    'sin(t)/cosh(t/4)',
    'tanh(t/4)',
    -9,
    9,
  ),
  curve(
    'conical-helix',
    'Conical helix',
    'spiral cone screw',
    '(1.7-0.09*t)*cos(t)',
    '(1.7-0.09*t)*sin(t)',
    '0.15*t',
    0,
    5 * pi,
  ),
  curve(
    'polynomial-helix',
    'Polynomial helix',
    'polynomial ph pythagorean hodograph space differential geometry',
    't-t^3/3',
    't^2',
    't+t^3/3',
    -1.65,
    1.65,
  ),
  curve(
    'corkscrew-decay',
    'Damped oscillation',
    'decaying spiral dynamics stable trajectory',
    'exp(-0.16*t)*cos(2*t)',
    'exp(-0.16*t)*sin(2*t)',
    't/7',
    0,
    12,
  ),
  preset(
    'torus-link',
    'Torus knot or link',
    'Curves',
    'winding topology cinquefoil multicomponent',
    ({ p, q }) => {
      const gcd = (a, b) => (b ? gcd(b, a % b) : a),
        count = gcd(p, q);
      return Array.from({ length: count }, (_, i) => {
        const a = p / count,
          b = q / count,
          phase = +((tau * i) / p).toFixed(10),
          meridian = b + '*t+' + phase;
        return obj('curve', 'T(' + p + ',' + q + ')' + (count > 1 ? ' · ' + (i + 1) : ''), {
          x: '(1.7+0.56*cos(' + meridian + '))*cos(' + a + '*t)',
          y: '(1.7+0.56*cos(' + meridian + '))*sin(' + a + '*t)',
          z: '0.56*sin(' + meridian + ')',
          tmin: 0,
          tmax: tau,
          samples: Math.max(160, 40 * Math.max(p, q)),
          color: [teal, copper, gold][i % 3],
        });
      });
    },
    [parameter('p', 'Longitudinal winding', 2, 1, 9, 1), parameter('q', 'Meridional winding', 5, 1, 9, 1)],
  ),
  preset('hopf', 'Hopf link', 'Curves', 'topology linked circles linking number one', () => [
    obj('circle', 'First component', { center: [0, 0, 0], normal: [0, 0, 1], radius: 1.3 }),
    obj('circle', 'Second component', {
      center: [1.3, 0, 0],
      normal: [0, 1, 0],
      radius: 1.05,
      color: copper,
    }),
  ]),
];
function parametric(id, label, keywords, x, y, z, urange, vrange) {
  return preset(id, label, 'Surfaces', keywords, (s) => [obj('parametric', label, { x, y, z, ...s })], [
    parameter('umin', 'Start u', urange[0], -10000, 10000),
    parameter('umax', 'End u', urange[1], -10000, 10000),
    parameter('vmin', 'Start v', vrange[0], -10000, 10000),
    parameter('vmax', 'End v', vrange[1], -10000, 10000),
    parameter('samples', 'Samples', 64, 4, 192, 1),
    parameter('grid', 'Grid density', 8, 2, 24, 1),
  ]);
}
function graph(id, label, keywords, z, r = 1.5) {
  return parametric(id, label, keywords + ' graph z f(x,y)', 'u', 'v', z, [-r, r], [-r, r]);
}
function implicit(id, label, keywords, expression, range, level = 0) {
  return preset(
    id,
    label,
    'Surfaces',
    keywords + ' implicit level set',
    ({ bound, level, grid, samples }) => [
      obj('implicit', label, {
        expression,
        level,
        min: Array(3).fill(-bound),
        max: Array(3).fill(bound),
        samples,
        grid,
      }),
    ],
    [
      parameter('level', 'Level', level, -10000, 10000),
      parameter('bound', 'Domain half-width', range, 0.01, 100),
      parameter('samples', 'Volume samples', 16, 6, 28, 1),
      parameter('grid', 'Section density', 7, 2, 16, 1),
    ],
  );
}
const rKlein = '(2+cos(u/2)*sin(v)-sin(u/2)*sin(2*v))';
const surfaces = [
  sphere,
  ...originalSurfaces,
  simple('parametric', 'Parametric surface', 'Surfaces', 'custom parameter u v'),
  simple('implicit', 'Implicit surface', 'Surfaces', 'custom level set f(x,y,z)'),
  parametric(
    'pseudosphere',
    'Pseudosphere',
    'tractricoid constant negative curvature tractrix revolution',
    'cos(v)/cosh(u)',
    'sin(v)/cosh(u)',
    'u-tanh(u)',
    [0, 2.5],
    [0, tau],
  ),
  parametric(
    'whitney',
    'Whitney umbrella',
    'algebraic singularity pinch point cross cap',
    'u*v',
    'u',
    'v^2',
    [-1.2, 1.2],
    [-1.5, 1.5],
  ),
  parametric(
    'klein',
    'Klein bottle immersion',
    'topology nonorientable figure eight immersion',
    rKlein + '*cos(u)',
    rKlein + '*sin(u)',
    'sin(u/2)*sin(v)+cos(u/2)*sin(2*v)',
    [0, tau],
    [0, tau],
  ),
  parametric(
    'dini',
    'Dini surface',
    'pseudospherical twisted tractrix negative curvature',
    'cos(u)*sin(v)',
    'sin(u)*sin(v)',
    'cos(v)+ln(tan(v/2))+0.17*u',
    [0, 3 * pi],
    [0.28, 1.55],
  ),
  graph('monkey-saddle', 'Monkey saddle', 'singularity threefold cubic surface', 'u^3-3*u*v^2', 1),
  graph(
    'gaussian',
    'Gaussian bell',
    'probability density statistics normal surface',
    '2.1*exp(-(u^2+1.7*v^2))',
    1.9,
  ),
  graph(
    'scherk',
    'Scherk minimal graph',
    'minimal surface saddle fundamental patch',
    'ln(cos(v)/cos(u))',
    1.2,
  ),
  graph(
    'radial-wave',
    'Radial wave',
    'damped radial ripple cosine wave',
    'cos(4*sqrt(u^2+v^2))*exp(-0.4*(u^2+v^2))',
    2,
  ),
  implicit(
    'gyroid',
    'Gyroid nodal surface',
    'triply periodic trigonometric approximation minimal',
    'sin(x)*cos(y)+sin(y)*cos(z)+sin(z)*cos(x)',
    pi,
  ),
  implicit(
    'schwarz-p',
    'Schwarz P nodal surface',
    'primitive triply periodic approximation minimal',
    'cos(x)+cos(y)+cos(z)',
    pi,
  ),
  implicit(
    'fermat',
    'Fermat quartic',
    'superellipsoid algebraic surface smooth fourth power',
    'x^4+y^4+z^4',
    1.25,
    1,
  ),
  implicit(
    'cassini',
    'Cassini surface',
    'lemniscate two focal quartic revolution',
    '((x-1)^2+y^2+z^2)*((x+1)^2+y^2+z^2)',
    1.8,
    1.35,
  ),
];
const fields = [simple('field', 'Vector field', 'Fields', 'custom arrow field curl')];
function field(id, label, keywords, fx, fy, fz, min, max, unit, factor = 0.45, grid = 3) {
  fields.push(
    preset(
      id,
      label,
      'Fields',
      keywords,
      (s) => [obj('field', label, { fx, fy, fz, min: min.slice(), max: max.slice(), ...s })],
      [
        parameter('grid', 'Samples per axis', grid, 2, 9, 1),
        parameter('factor', 'Arrow scale', factor, 0.01, 200),
        { key: 'unit', label: 'Normalize vectors', value: unit, type: 'checkbox' },
      ],
    ),
  );
}
const lo = [-1.3, -1.3, -1.3],
  hi = [1.3, 1.3, 1.3];
field('radial', 'Radial field', 'source outward position vector', 'x', 'y', 'z', lo, hi, true);
field('sink', 'Linear sink', 'stable equilibrium contraction inward', '-x', '-y', '-z', lo, hi, false, 0.33);
field(
  'saddle-field',
  'Saddle field',
  'hyperbolic dynamics divergence free incompressible',
  'x',
  'y',
  '-2*z',
  lo,
  hi,
  false,
  0.32,
);
field('screw', 'Screw flow', 'rotation helix velocity axial transport', '-y', 'x', '0.45', lo, hi, false);
field('shear', 'Shear flow', 'velocity gradient shear horizontal fluid', 'y', '0', '0', lo, hi, false);
field('uniform', 'Uniform field', 'constant translation velocity', '1', '0.5', '0.3', lo, hi, false, 0.65);
field(
  'dipole',
  'Dipole field',
  'electromagnetism magnetic electric point dipole axis normalized',
  '3*x*z/(x^2+y^2+z^2)^(5/2)',
  '3*y*z/(x^2+y^2+z^2)^(5/2)',
  '(2*z^2-x^2-y^2)/(x^2+y^2+z^2)^(5/2)',
  [-2, 0, -2],
  [2, 0, 2],
  true,
  0.43,
  6,
);
field(
  'lorenz',
  'Lorenz vector field',
  'dynamical systems lorenz convection normalized',
  '10*(y-x)',
  'x*(28-z)-y',
  'x*y-8*z/3',
  [-16, -16, 5],
  [16, 16, 40],
  true,
  3.55,
  4,
);
field(
  'abc',
  'ABC flow',
  'arnold beltrami childress curl eigenfield incompressible fluid',
  'sin(z)+cos(y)',
  'sin(x)+cos(z)',
  'sin(y)+cos(x)',
  [-pi, -pi, -pi],
  [pi, pi, pi],
  true,
  0.72,
  4,
);

const constructions = constructionTools.map((tool) => ({
  ...preset(
    tool.kind,
    tool.label,
    'Constructions',
    tool.inputs.map((i) => i.label).join(' '),
    (_, objects, selected) => [makeConstruction(tool.kind, objects, selected)],
  ),
  construction: tool,
}));
function scaffold(id, label, keywords, generate) {
  return preset(id, label, 'Constructions', keywords, generate);
}
const euclidean = [
  scaffold(
    'tetrahedral-centroid',
    'Tetrahedral centroid',
    'simplex barycenter affine average linked midpoints',
    () => {
      const vertices = [
        [1, 1, 1],
        [1, -1, -1],
        [-1, 1, -1],
        [-1, -1, 1],
      ].map((at, i) => obj('point', 'ABCD'[i], { at, text: 'ABCD'[i] }));
      const first = {
        ...makeConstruction('midpoint', vertices.slice(0, 2)),
        name: 'Midpoint AB',
        color: gold,
        text: 'M',
      };
      const second = {
        ...makeConstruction('midpoint', vertices.slice(2)),
        name: 'Midpoint CD',
        color: gold,
        text: 'N',
      };
      return [
        ...vertices,
        first,
        second,
        { ...makeConstruction('midpoint', [first, second]), name: 'Centroid', text: 'G', color: copper },
      ];
    },
  ),
  scaffold(
    'orthogonal-projection',
    'Point and plane projection',
    'perpendicular foot linked orthogonal plane point',
    () => {
      const p = obj('point', 'Point P', { at: [0.6, 0.5, 1.4], text: 'P', color: copper }),
        h = obj('plane', 'Plane H', { grid: 3 });
      return [h, p, { ...makeConstruction('foot', [p, h]), text: 'H', name: 'Projected point' }];
    },
  ),
  scaffold('incidence', 'Line piercing a plane', 'incidence intersection linked analytic geometry', () => {
    const h = obj('plane', 'Plane H', { grid: 3 }),
      l = obj('segment', 'Secant line', { a: [-1, -0.6, -1], b: [1, 0.6, 1.5], color: copper });
    return [h, l, { ...makeConstruction('intersection', [l, h]), text: 'I' }];
  }),
  scaffold(
    'parallelepiped',
    'Volume parallelepiped',
    'determinant scalar triple product linear algebra basis oblique',
    () => {
      const basis = [
        [1.8, 0, 0.25],
        [0.5, 1.32, 0.12],
        [0.25, 0.4, 1.35],
      ];
      const vertices = Array.from({ length: 8 }, (_, m) =>
        [0, 1, 2].map((k) => basis.reduce((s, v, i) => s + ((m >> i) & 1) * v[k], 0)),
      );
      return [
        ...polyhedron('Parallelotope', vertices, facesOf(vertices), false),
        ...basis.map((b, i) =>
          obj('vector', 'Basis ' + (i + 1), { a: [0, 0, 0], b, color: [teal, copper, gold][i], width: 2.2 }),
        ),
      ];
    },
  ),
];
function cell(id, label, fcc) {
  return scaffold(id, label, 'crystallography lattice solid state unit cell materials', () => {
    const corners = signOrbit(1, 1, 1);
    const extra = fcc ? signOrbit(1, 0, 0) : [[0, 0, 0]];
    return [
      obj('box', 'Unit cell', { a: [-1, -1, -1], b: [1, 1, 1], width: 0.8 }),
      ...[...corners, ...extra].map((at, i) =>
        obj('point', 'Site ' + (i + 1), {
          at,
          text: '',
          color: i < 8 ? teal : copper,
          radius: i < 8 ? 3 : 4,
        }),
      ),
    ];
  });
}
export const library = [
  ...geometry,
  ...solids,
  ...curves,
  ...surfaces,
  ...fields,
  ...constructions,
  ...euclidean,
  cell('bcc', 'Body-centered cell', false),
  cell('fcc', 'Face-centered cell', true),
];
