import { objectDefaults, sceneDefaults } from './scene3d-model.mjs';
import { sceneTeX } from './scene3d-tex.mjs';

// Kummer's tetrahedrally symmetric family, μ² = 2, after an orthogonal change of axes.
// https://www.math.uci.edu/~vmm/Surface/kummer/kummer.html
const faces = [
  [1, 1, 1],
  [1, -1, -1],
  [-1, 1, -1],
  [-1, -1, 1],
];
const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
const cross = (a, b) => a.map((_, i) => a[(i + 1) % 3] * b[(i + 2) % 3] - a[(i + 2) % 3] * b[(i + 1) % 3]);
const unit = (a) => a.map((v) => v / Math.hypot(...a));
const spatial = (kind, id, name, attrs) => ({ ...objectDefaults(kind), id, name, ...attrs });
const copper = '#ab4e35',
  brass = '#997632',
  graphite = '#43586d';
const theoryInk = '#829a9c';
const windowExtent = 1.5;

function hyperbolicSection(trope, sign, axis, branch) {
  // With X the exceptional axis and U=Y+Z, V=Y−Z, a noncircular
  // trope is 1+2X+√2 U=0. Its double conic is 3(X−1/6)²−V²/2=5/6.
  const X = '(1/6' + (branch < 0 ? '-' : '+') + 'sqrt(5/18)*cosh(t))';
  const U = '(-(1+2*' + X + ')/sqrt(2))',
    V = '(sqrt(5/3)*sinh(t))';
  const canonical = [X, '((' + U + '+' + V + ')/2)', '((' + U + '-' + V + ')/2)'];
  const [x, y, z] = sign.map((s, k) => (s < 0 ? '-' : '') + canonical[(k - axis + 3) % 3]);

  // Each branch meets the cropping cube at ±t_max. Along a branch the
  // maximum of |X|, |Y|, |Z| crosses the boundary exactly once for t>0.
  let lo = 0,
    hi = 3;
  for (let i = 0; i < 42; i++) {
    const t = (lo + hi) / 2,
      x = 1 / 6 + branch * Math.sqrt(5 / 18) * Math.cosh(t);
    const u = -(1 + 2 * x) / Math.SQRT2,
      v = Math.sqrt(5 / 3) * Math.sinh(t);
    if (Math.max(Math.abs(x), (Math.abs(u) + v) / 2) > windowExtent) hi = t;
    else lo = t;
  }
  const tag = branch < 0 ? '−' : '+';
  return spatial(
    'curve',
    'conic' + trope + (branch < 0 ? 'a' : 'b'),
    'Double conic on T' + trope + ' · ' + tag + ' branch',
    {
      x,
      y,
      z,
      tmin: -lo,
      tmax: lo,
      samples: 80,
      visible: axis === 0,
      color: '#42797e',
      width: 0.95,
    },
  );
}

export function kummerQuartic() {
  // F = Q² − 5∏L_i. At Q=L_i=L_j=0 the other two factors are nonzero.
  // Each of the six tetrahedral edge lines meets the sphere Q=0 in two points.
  // On each vertex axis the additional singular point is n_i/2.
  const expression = '(x^2+y^2+z^2-2)^2-5*(1+x+y+z)*(1+x-y-z)*(1-x+y-z)*(1-x-y+z)';
  const nodes = faces.map((normal) => normal.map((v) => v / 2));
  for (let i = 0; i < faces.length; i++) {
    for (let j = i + 1; j < faces.length; j++) {
      const a = faces[i],
        b = faces[j];
      const direction = unit(cross(a, b));
      const midpoint = a.map((v, k) => -(v + b[k]) / 2);
      for (const sign of [-1, 1]) nodes.push(midpoint.map((v, k) => v + sign * direction[k]));
    }
  }

  const objects = [
    spatial('implicit', 'quartic', 'Kummer quartic · affine window', {
      expression,
      level: 0,
      min: Array(3).fill(-windowExtent),
      max: Array(3).fill(windowExtent),
      samples: 24,
      grid: 8,
      width: 0.45,
      color: '#809c9b',
    }),
  ];
  // The sixteen trope planes have equations n·p+1=0. Keep all available as
  // individually selectable plane patches. The first meets F in a double circle.
  const normals = [...faces];
  for (const n of faces) {
    for (let k = 0; k < 3; k++) normals.push(n.map((v, i) => v * (i === k ? 2 : Math.SQRT2)));
  }
  const center = faces[0].map((v) => -v / 3);
  const u = unit([1, -1, 0]),
    v = unit([1, 1, -2]);
  const radius = Math.sqrt(5 / 3);
  const coords = (p) => [dot(u, p), dot(v, p)];
  const onTrope = (point, normal) => Math.abs(dot(normal, point) + 1) < 1e-8;
  normals.forEach((n, i) => {
    const foot = n.map((v) => -v / dot(n, n));
    const ex = unit(cross(n, [0, 0, 1])),
      ey = unit(cross(n, ex));
    const points = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([a, b]) => foot.map((v, k) => v + 1.55 * (a * ex[k] + b * ey[k])));
    objects.push(
      spatial('plane', 'trope' + (i + 1), 'Trope T' + (i + 1) + ' · six nodes', {
        visible: false,
        points,
        grid: 0,
        color: brass,
        width: 0.5,
        fill: '#e8cd99',
        fillOpacity: 0.12,
      }),
    );
  });
  for (const [i, n] of faces.entries()) {
    if (i > 0)
      objects.push(
        spatial('circle', 'conic' + (i + 1), 'Double conic on T' + (i + 1), {
          normal: n,
          center: n.map((x) => -x / 3),
          radius,
          color: '#53958d',
          width: 0.66,
          opacity: 0.78,
        }),
      );
    for (let k = 0; k < 3; k++) {
      const trope = 5 + 3 * i + k;
      for (const branch of [-1, 1]) objects.push(hyperbolicSection(trope, n, k, branch));
    }
  }
  objects.push(
    spatial('circle', 'double-conic', 'Double conic · section by T1', {
      normal: faces[0],
      center,
      radius,
      color: copper,
      width: 1.75,
    }),
  );
  nodes.forEach((p, i) => {
    const selected = onTrope(p, faces[0]);
    objects.push(
      spatial('point', 'node' + (i + 1), 'Node ' + (i + 1) + (selected ? ' · on T1' : ''), {
        at: p,
        text: '',
        color: selected ? copper : graphite,
        radius: selected ? 2.6 : 2.1,
      }),
    );
  });

  // Flatten T1 isometrically. The other fifteen tropes intersect T1 in the
  // fifteen different bisecants of its six nodes. Color its three tetrahedron
  // edges separately from the other twelve traces.
  const six = nodes.filter((point) => onTrope(point, faces[0]));
  const items = normals.slice(1).map((n, i) => ({
    kind: 'path',
    name: 'T1 ∩ T' + (i + 2),
    points: six.filter((point) => onTrope(point, n)).map(coords),
    color: i < 3 ? brass : theoryInk,
    width: i < 3 ? 1.05 : 0.73,
  }));
  items.push({
    kind: 'curve',
    name: 'Double conic on T1',
    x: 'sqrt(5/3)*cos(t)',
    y: 'sqrt(5/3)*sin(t)',
    tmin: 0,
    tmax: 2 * Math.PI,
    samples: 128,
    color: copper,
    width: 1.65,
  });
  for (const p of six) {
    items.push({
      kind: 'point',
      name: 'Node ' + (nodes.indexOf(p) + 1),
      at: coords(p),
      text: '',
      color: copper,
      radius: 2.6,
    });
  }
  objects.push(
    spatial('inset', 'hexad', 'Trope T1 · double conic and fifteen bisecants', {
      dock: 'right',
      w: 2.38,
      h: 2.38,
      xmin: -1.4,
      xmax: 1.4,
      ymin: -1.4,
      ymax: 1.4,
      axes2d: false,
      grid2d: false,
      frame: false,
      xlabel: '',
      ylabel: '',
      items,
    }),
  );
  return { ...sceneDefaults(), axes: false, azimuth: 10, elevation: -10, objects };
}
export const kummerExample = [
  'Kummer quartic and its tropes',
  () => sceneTeX(kummerQuartic()),
  '3D + 2D',
  'Algebraic geometry',
  'K3 abelian surface quotient 16 ordinary double points sixteen nodes sixteen tropes Kummer configuration double conic theta characteristics genus two 2-torsion',
];
