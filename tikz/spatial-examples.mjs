import { sceneDefaults, objectDefaults } from './scene3d-model.mjs';
import { sceneTeX } from './scene3d-tex.mjs';

const tau = 2 * Math.PI;
const teal = '#216b72',
  copper = '#a44730',
  gold = '#a47a36',
  ink = '#344b53',
  mist = '#75999b';
const decimal = (n) => String(Number(n.toFixed(9)));
const vector = (angle, radius, height) => [radius * Math.cos(angle), radius * Math.sin(angle), height];
const scene = (azimuth, elevation, objects, occlusion = 'dashed') => ({
  ...sceneDefaults(),
  azimuth,
  elevation,
  axes: false,
  occlusion,
  objects,
});
const obj = (kind, id, name, props, preset) => ({ ...objectDefaults(kind, preset), id, name, ...props });
const curve = (id, name, x, y, z, tmin, tmax, style) =>
  obj('curve', id, name, { x, y, z, tmin, tmax, samples: 144, ...style });
function surface(id, name, preset, dimensions, style) {
  const o = obj('surface', id, name, style, preset);
  Object.assign(o.surface, dimensions);
  return o;
}
const chart = (id, name, domain, size, items, style = {}) =>
  obj('inset', id, name, {
    dock: 'right',
    w: size,
    h: size,
    xmin: -domain,
    xmax: domain,
    ymin: -domain,
    ymax: domain,
    axes2d: false,
    grid2d: false,
    frame: true,
    xlabel: '',
    ylabel: '',
    items,
    ...style,
  });
const chartCurve = (name, x, y, tmin, tmax, color, width = 1.25) => ({
  kind: 'curve',
  name,
  x,
  y,
  tmin,
  tmax,
  samples: 144,
  color,
  width,
});
const chartPath = (name, points, color, width, extras = {}) => ({
  kind: 'path',
  name,
  points,
  color,
  width,
  ...extras,
});
const chartPoint = (name, at, text, color, radius = 2.5) => ({
  kind: 'point',
  name,
  at,
  text,
  color,
  radius,
});

export function hopfFibers() {
  // (c e^{it}, s e^{i(t+phase)}) is a Hopf fiber in the unit S³.
  // Project from Im(z₂)=1 to R³. At fixed c,s its image lies on a
  // common torus of major radius 1/c and minor radius s/c.
  const latitude = 0.7,
    c = Math.cos(latitude),
    s = Math.sin(latitude);
  const objects = [
    surface(
      'T',
      'Clifford torus',
      'torus',
      { a: 1 / c, b: s / c, c: s / c, grid: 4 },
      {
        width: 0.5,
        color: mist,
        opacity: 0.32,
      },
    ),
  ];
  const palette = [
    '#973e2d',
    '#b55f39',
    '#ae7c39',
    '#ae9151',
    '#6b855b',
    '#387d73',
    '#17636d',
    '#235769',
    '#405d7c',
    '#625d7d',
    '#845568',
    '#95495a',
  ];
  for (let i = 0; i < palette.length; i++) {
    const phase = (i * tau) / palette.length;
    const u = 't+' + decimal(phase);
    const denom = '(1-' + decimal(s) + '*sin(' + u + '))';
    objects.push(
      curve(
        'fiber' + i,
        'Hopf fiber ' + (i + 1),
        decimal(c) + '*cos(t)/' + denom,
        decimal(c) + '*sin(t)/' + denom,
        decimal(s) + '*cos(' + u + ')/' + denom,
        0,
        tau,
        { color: palette[i], width: i % 3 === 0 ? 2.6 : 1.85, samples: 220 },
      ),
    );
  }
  return scene(-45, 63, objects);
}

export function hyperboloidRulings() {
  // (cos v, sin v, 0) + t (±sin v, ∓cos v, 1) has x²+y²−z²=1.
  const z = 1.48,
    count = 18,
    objects = [];
  for (let k = 0; k < count; k++) {
    const theta = (tau * k) / count,
      c = Math.cos(theta),
      s = Math.sin(theta);
    for (const sign of [1, -1]) {
      const evaluate = (t) => [c + sign * t * s, s - sign * t * c, t];
      const right = sign === 1;
      objects.push(
        obj('segment', (right ? 'a' : 'b') + k, (right ? 'First' : 'Second') + ' ruling ' + (k + 1), {
          a: evaluate(-z),
          b: evaluate(z),
          color: right ? teal : copper,
          width: right ? 1.3 : 1.1,
        }),
      );
    }
  }
  for (const [i, h] of [-z, z].entries()) {
    objects.push(
      obj('circle', 'rim' + i, h < 0 ? 'Lower boundary' : 'Upper boundary', {
        center: [0, 0, h],
        normal: [0, 0, 1],
        radius: Math.hypot(1, h),
        color: ink,
        width: 1.7,
      }),
    );
  }
  // This faint mesh also supplies the depth surface for the two ruling families.
  objects.unshift(
    obj('parametric', 'H', 'One-sheet hyperboloid', {
      x: 'sqrt(1+v^2)*cos(u)',
      y: 'sqrt(1+v^2)*sin(u)',
      z: 'v',
      umin: 0,
      umax: tau,
      vmin: -z,
      vmax: z,
      grid: 3,
      samples: 56,
      color: mist,
      opacity: 0.25,
      width: 0.42,
    }),
  );
  return scene(-69, 17, objects);
}

export function stereographicCircles() {
  // Stereographic projection from N is u+i v=(X+i Y)/(1−Z).
  // X=h maps to (u−1/h)²+v²=1/h²−1. The orthogonal pencil of
  // great circles Y cos(a)=Z sin(a) maps to circles through ±1.
  const r = 1.62,
    objects = [],
    items = [],
    domain = 1.82;
  objects.push(
    surface(
      'sphere',
      'Riemann sphere',
      'ellipsoid',
      { a: r, b: r, c: r, grid: 3 },
      {
        width: 0.52,
        color: mist,
        opacity: 0.46,
      },
    ),
  );
  for (const [i, h] of [-0.86, -0.55, 0, 0.55, 0.86].entries()) {
    const name = 'Latitude ' + (i + 1);
    objects.push(
      obj('circle', 'lat' + i, name, {
        center: [r * h, 0, 0],
        normal: [1, 0, 0],
        radius: r * Math.sqrt(1 - h * h),
        width: 1.65,
        color: copper,
      }),
    );
    if (!h)
      items.push(
        chartPath(
          name,
          [
            [0, -domain],
            [0, domain],
          ],
          copper,
          1.1,
        ),
      );
    else {
      const rad = decimal(Math.sqrt(1 / (h * h) - 1));
      items.push(chartCurve(name, decimal(1 / h) + '+' + rad + '*cos(t)', rad + '*sin(t)', 0, tau, copper));
    }
  }
  for (let i = 0; i < 5; i++) {
    const a = (Math.PI * i) / 5,
      name = 'Meridian ' + (i + 1);
    objects.push(
      obj('circle', 'mer' + i, name, {
        center: [0, 0, 0],
        normal: [0, Math.cos(a), i ? -Math.sin(a) : 0],
        radius: r,
        color: teal,
        width: 1.55,
      }),
    );
    if (!i)
      items.push(
        chartPath(
          name,
          [
            [-domain, 0],
            [domain, 0],
          ],
          teal,
          1.1,
        ),
      );
    else {
      const rad = decimal(1 / Math.sin(a));
      items.push(
        chartCurve(name, rad + '*cos(t)', decimal(1 / Math.tan(a)) + '+' + rad + '*sin(t)', 0, tau, teal),
      );
    }
  }
  objects.push(obj('point', 'N', 'Projection pole', { at: [0, 0, r], text: 'N', radius: 2.6, color: ink }));
  for (const x of [-1, 1]) {
    objects.push(
      obj('point', 'f' + (x + 1), 'Common point ' + x, {
        at: [x * r, 0, 0],
        text: '',
        radius: 2.7,
        color: ink,
      }),
    );
    items.push(chartPoint('Common point ' + x, [x, 0], '', ink));
  }
  objects.push(chart('plane', 'Stereographic image', domain, 3.05, items));
  return scene(-66, 23, objects);
}

export function logarithmHelicoid() {
  // (r cos θ,r sin θ,θ/π) uses height in units of π. One turn of
  // the base loop lifts to an open path whose endpoints differ by 2πi.
  const r = 1.48;
  const objects = [
    obj('parametric', 'sheet', 'Logarithm surface · height Im(log z)/π', {
      x: 'u*cos(v)',
      y: 'u*sin(v)',
      z: 'v/pi',
      umin: 0.15,
      umax: 1.72,
      vmin: -1.45 * Math.PI,
      vmax: 1.45 * Math.PI,
      grid: 8,
      samples: 64,
      color: mist,
      width: 0.83,
      fill: '#a4c6bf',
      fillOpacity: 0.11,
    }),
  ];
  const phase = 0.26;
  const angle = 't+' + decimal(phase);
  objects.push(
    curve(
      'lift',
      'Lift of the base loop',
      decimal(r) + '*cos(' + angle + ')',
      decimal(r) + '*sin(' + angle + ')',
      '(' + angle + ')/pi',
      -Math.PI,
      Math.PI,
      { color: copper, width: 2.5, samples: 170 },
    ),
  );
  const startAngle = -Math.PI + phase,
    endAngle = Math.PI + phase;
  const bottom = vector(startAngle, r, startAngle / Math.PI),
    top = vector(endAngle, r, endAngle / Math.PI);
  objects.push(
    obj('segment', 'jump', 'Monodromy displacement', {
      a: bottom,
      b: top,
      color: gold,
      width: 1.2,
      dashed: true,
    }),
    obj('point', 'start', 'Starting value', { at: bottom, text: '', color: copper, radius: 2.8 }),
    obj('point', 'finish', 'Continued value', { at: top, text: '', color: copper, radius: 2.8 }),
    obj('label', 'period', 'Period of the logarithm', {
      at: [bottom[0] - 0.2, bottom[1] - 0.57, (bottom[2] + top[2]) / 2],
      text: '2\\pi i',
      color: gold,
    }),
  );
  const items = [
    chartPath(
      'Negative real branch cut',
      [
        [-1.8, 0],
        [-0.055, 0],
      ],
      gold,
      1.7,
      { dashed: true },
    ),
    chartCurve('Base loop', decimal(r) + '*cos(t)', decimal(r) + '*sin(t)', 0, tau, copper, 2.05),
    chartCurve('Excluded origin', '0.055*cos(t)', '0.055*sin(t)', 0, tau, ink, 1.1),
    { kind: 'label', name: 'Origin label', at: [0.19, 0.18], text: '0', color: ink },
    chartPoint('Base point', bottom.slice(0, 2), '', copper),
  ];
  // A short subarc carries the orientation through the actual loop.
  items.push(
    chartPath(
      'Counterclockwise orientation',
      Array.from({ length: 9 }, (_, i) => vector(0.48 + i * 0.022, r, 0).slice(0, 2)),
      copper,
      2.05,
      { arrow: true },
    ),
  );
  objects.push(chart('domain', 'Punctured complex plane', 1.82, 2.75, items));
  return scene(-22, 30, objects);
}

export function saddleContours() {
  const radius = 2;
  // This square-to-disk parameterization gives the saddle a round rim while
  // retaining a quadrilateral mesh. Its z coordinate is exactly x*y/2.
  const x = '2*u*sqrt(1-v^2/2)',
    y = '2*v*sqrt(1-u^2/2)';
  const objects = [
    obj('parametric', 'saddle', 'Saddle z = xy/2', {
      x,
      y,
      z: '(' + x + ')*(' + y + ')/2',
      umin: -1,
      umax: 1,
      vmin: -1,
      vmax: 1,
      grid: 8,
      samples: 72,
      width: 0.84,
      color: mist,
      fill: '#9abcb4',
      fillOpacity: 0.12,
    }),
  ];
  const items = [chartCurve('Boundary of the disk', '2*cos(t)', '2*sin(t)', 0, tau, ink, 1)],
    palette = ['#3d6588', '#388172', '#b9793c', '#9f4533'];
  for (const [i, level] of [-0.76, -0.32, 0.32, 0.76].entries()) {
    // t²+(2h/t)² ≤ R² gives the two intervals of the level z=h.
    const k = 2 * level,
      delta = Math.sqrt(radius ** 4 - 4 * k * k),
      far = Math.sqrt((radius * radius + delta) / 2),
      near = Math.abs(k) / far,
      color = palette[i];
    for (const sign of [-1, 1]) {
      const tmin = sign === 1 ? near : -far,
        tmax = sign === 1 ? far : -near;
      const name = 'Level ' + level + (sign === 1 ? ' · right' : ' · left'),
        sourceId = 'level' + i + (sign === 1 ? 'R' : 'L');
      objects.push(
        curve(sourceId, name, 't', decimal(k) + '/t', decimal(level), tmin, tmax, {
          color,
          width: 2.1,
          samples: 70,
        }),
      );
      items.push({ kind: 'projection', name, sourceId, plane: 'xy', color, width: 1.9 });
    }
  }
  for (const [i, a] of [
    [0, [radius, 0, 0]],
    [1, [0, radius, 0]],
  ]) {
    const b = a.map((x) => (x === 0 ? 0 : -x)),
      name = 'Zero level on ' + (i === 0 ? 'x' : 'y') + '-axis';
    objects.push(obj('segment', 'zero' + i, name, { a, b, color: ink, width: 1 }));
    items.push(chartPath(name, [a.slice(0, 2), b.slice(0, 2)], ink, 1));
  }
  objects.push(chart('contours', 'Contour map of xy/2', radius + 0.1, 3.1, items, { frame: false }));
  return scene(12, 26, objects);
}

export const spatialExamples = [
  [
    'Hopf fibers',
    hopfFibers,
    '3D scenes',
    'Topology',
    'Hopf fibration circles Clifford torus stereographic linked fibers',
  ],
  [
    'Two rulings of a hyperboloid',
    hyperboloidRulings,
    '3D scenes',
    'Projective geometry',
    'doubly ruled quadric skew lines line geometry lattice',
  ],
  [
    'Stereographic circles',
    stereographicCircles,
    '3D + 2D',
    'Complex analysis',
    'Riemann sphere bipolar orthogonal circle pencils conformal projection complex plane',
  ],
  [
    'Logarithm helicoid',
    logarithmHelicoid,
    '3D + 2D',
    'Complex analysis',
    'logarithm Riemann surface analytic continuation monodromy branch cut lift',
  ],
  [
    'Saddle and level curves',
    saddleContours,
    '3D + 2D',
    'Multivariable calculus',
    'saddle height function contour plot level sets hyperbolic paraboloid',
  ],
].map(([title, build, collection, subject, keywords]) => [
  title,
  () => sceneTeX(build()),
  collection,
  subject,
  keywords,
]);
