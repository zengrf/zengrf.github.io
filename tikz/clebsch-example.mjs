import { objectDefaults, sceneDefaults } from './scene3d-model.mjs';
import { sceneTeX } from './scene3d-tex.mjs';

// The pentahedral model is Σuᵢ = Σuᵢ³ = 0. In the chart (u₃−u₄)/2 = 1,
// the first three coordinates are z+x, z−x/2±√3 y/2 and the last two
// are ±1−3z/2. The chart has real affine representatives for all 27 lines.
const equation = 'x^3-3*x*y^2+6*z*(x^2+y^2)-5*z^3-12*z';
const indices = [0, 1, 2, 3, 4];
const radius = 2.2;
const subscript = (n) => String(n).replace(/\d/g, (d) => '₀₁₂₃₄₅₆₇₈₉'[d]);
const difference = (i, j) => indices.map((k) => Number(k === i) - Number(k === j));
const affineDenominator = (u) => (u[3] - u[4]) / 2;
function coordinates(u) {
  return [(2 * u[0] - u[1] - u[2]) / 3, (u[1] - u[2]) / Math.sqrt(3), (u[0] + u[1] + u[2]) / 3];
}

// Intersect a two-dimensional homogeneous span with the affine chart and
// the displayed ball. Each result is one editable native straight segment.
function lineSegment(p, q, id, name, color, width) {
  const a = affineDenominator(p),
    b = affineDenominator(q);
  const point = coordinates(p.map((v, i) => (a * v + b * q[i]) / (a * a + b * b)));
  const direction = coordinates(p.map((v, i) => b * v - a * q[i]));
  const squared = direction.reduce((n, v) => n + v * v, 0);
  const mid = -point.reduce((n, v, i) => n + v * direction[i], 0) / squared;
  const foot = point.map((v, i) => v + mid * direction[i]);
  const half = Math.sqrt((radius ** 2 - foot.reduce((n, v) => n + v * v, 0)) / squared);
  const at = (t) => foot.map((v, i) => v + t * direction[i]);
  return { ...objectDefaults('segment'), id, name, a: at(-half), b: at(half), color, width };
}

// A cyclic ordering of the five coordinates gives a real projective line
// spanned by the first sine and cosine harmonics. The sums of their first
// and third harmonics vanish, so the entire line lies on the diagonal cubic.
// Rotations and reversals of the ordering span the same line. Even orderings
// give a six. Traversing each pentagon by its diagonals gives the paired six.
function evenPentagons() {
  const pentagons = [];
  for (const i of [1, 2, 3, 4])
    for (const j of [1, 2, 3, 4]) {
      if (i === j) continue;
      for (const k of [1, 2, 3, 4].filter((v) => v !== i && v !== j)) {
        const l = 10 - i - j - k,
          order = [0, i, j, k, l];
        if (i > l) continue;
        const inversions = order.reduce(
          (n, a, index) => n + order.slice(index + 1).filter((b) => b < a).length,
          0,
        );
        if (inversions % 2 === 0) pentagons.push(order);
      }
    }
  return pentagons;
}
function exceptionalLines(pentagons) {
  return pentagons.flatMap((order, i) =>
    [
      ['a', 1, '#a4422e'],
      ['b', 2, '#226e72'],
    ].map(([letter, frequency, color]) => {
      const angle = indices.map((v) => (2 * Math.PI * frequency * order.indexOf(v)) / 5);
      return lineSegment(
        angle.map(Math.cos),
        angle.map(Math.sin),
        letter + (i + 1),
        letter + subscript(i + 1) + ' · Schläfli double-six',
        color,
        1.75,
      );
    }),
  );
}
// In cylindrical coordinates let u = z/ρ. The cubic gives
// cos(3θ) = 12u/ρ² − 6u + 5u³. For z ≥ 0, its three sectors share the
// range 12u/(1+6u−5u³) ≤ ρ² ≤ R²/(1+u²). At this R the spherical
// boundary has cos(3θ) > −1, so each sector is one continuous chart.
// Central inversion gives the lower half. All six stop on the same sphere.
function boundedSurface() {
  const r2 = Number((radius ** 2).toFixed(8));
  const boundary = (u) => (5 + 12 / r2) * u ** 3 - (6 - 12 / r2) * u;
  let lo = 0.5,
    hi = 1;
  for (let i = 0; i < 52; i++) {
    const mid = (lo + hi) / 2;
    if (boundary(mid) > 1) hi = mid;
    else lo = mid;
  }
  const rho2 = '(12*u*(1-v^2)/(1+6*u-5*u^3)+' + r2 + '*v^2/(1+u^2))';
  const angular = 'sign(v)*acos(max(-1,min(1,12*u/max(1e-12,' + rho2 + ')-6*u+5*u^3)))/3';
  const patches = [];
  for (const sign of [1, -1])
    for (let i = 0; i < 3; i++) {
      const side = sign > 0 ? 'upper' : 'lower';
      const phase = (2 * i * Math.PI) / 3 + (sign > 0 ? 0 : Math.PI);
      const theta = Number(phase.toFixed(12)) + '+' + angular;
      patches.push({
        ...objectDefaults('parametric'),
        id: side + i,
        name: 'Clebsch cubic · ' + side + ' sector ' + (i + 1),
        x: 'sqrt(' + rho2 + ')*cos(' + theta + ')',
        y: 'sqrt(' + rho2 + ')*sin(' + theta + ')',
        z: sign + '*u*sqrt(' + rho2 + ')',
        umin: 0,
        umax: lo,
        vmin: -1,
        vmax: 1,
        samples: 52,
        grid: 3,
        color: '#537176',
        width: 0.58,
        opacity: 0.74,
        fill: '#ccd9d1',
        fillOpacity: 0.42,
      });
    }
  return patches;
}

export function clebschCubic() {
  const pentagons = evenPentagons(),
    objects = boundedSurface();
  // A diagonal uses two opposite pairs of coordinates and one zero.
  for (const single of indices) {
    const [a, ...partners] = indices.filter((k) => k !== single);
    for (const b of partners) {
      const [c, d] = partners.filter((k) => k !== b);
      // On a pentagon line, u_single = 0 gives two opposite sine pairs.
      // Their positions in the cycle reflect through the singleton.
      const pair = pentagons.flatMap((cycle, i) =>
        (cycle.indexOf(a) + cycle.indexOf(b) - 2 * cycle.indexOf(single)) % 5 === 0 ? [i + 1] : [],
      );
      const suffix = pair.join('');
      objects.push(
        lineSegment(
          difference(a, b),
          difference(c, d),
          'c' + suffix,
          'c' + subscript(suffix) + ' · pentahedral diagonal',
          '#7d6549',
          1,
        ),
      );
    }
  }
  objects.push(...exceptionalLines(pentagons));
  for (const i of indices)
    for (const j of indices.slice(i + 1)) {
      const u = difference(i, j),
        h = affineDenominator(u);
      if (!h) continue; // The other three Eckardt points are on the plane at infinity.
      objects.push({
        ...objectDefaults('point'),
        id: 'e' + i + j,
        name: 'Eckardt point · ' + i + j,
        at: coordinates(u).map((v) => (v === 0 ? 0 : v / h)),
        text: '',
        radius: 1.65,
        color: '#493b32',
      });
    }
  // A separate hidden object exposes the polynomial and the unbounded chart.
  objects.push({
    ...objectDefaults('implicit'),
    id: 'affine',
    name: 'Full affine cubic · implicit equation',
    visible: false,
    expression: equation,
    level: 0,
    min: [-2.45, -2.45, -2],
    max: [2.45, 2.45, 2],
    samples: 20,
    grid: 7,
    color: '#627c7c',
    opacity: 0.77,
    width: 0.65,
  });
  return { ...sceneDefaults(), axes: false, occlusion: 'dashed', azimuth: 37, elevation: 48, objects };
}

export const clebschExample = [
  'The 27 lines on the Clebsch cubic',
  () => sceneTeX(clebschCubic()),
  '3D scenes',
  'Algebraic geometry',
  'Clebsch diagonal cubic surface Schläfli double-six pentahedron 27 real lines del Pezzo blow-up Eckardt points tritangent planes',
];
