// Orthogonal Coxeter-plane projection of E8, computed from its roots.
// Mathematical background: https://websites.umich.edu/~jrs/coxplane.html
const dimension = 8,
  h = 30;
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const rootKey = (v) => v.join(',');

function integral(i, j, signI, signJ) {
  const v = Array(dimension).fill(0);
  v[i] = signI;
  v[j] = signJ;
  return v;
}
function allRoots() {
  const roots = [];
  for (let i = 0; i < dimension; i++)
    for (let j = i + 1; j < dimension; j++)
      for (const si of [-1, 1]) for (const sj of [-1, 1]) roots.push(integral(i, j, si, sj));
  for (let mask = 0; mask < 256; mask++) {
    const v = Array.from({ length: dimension }, (_, i) => (mask & (1 << i) ? -0.5 : 0.5));
    if (v.filter((x) => x < 0).length % 2 === 0) roots.push(v);
  }
  return roots;
}

// Bourbaki simple roots, each of squared length two. The product applies
// s1 first, then s2, ..., s8. Half-integer arithmetic is exact here.
const simple = [
  [0.5, -0.5, -0.5, -0.5, -0.5, -0.5, -0.5, 0.5],
  integral(0, 1, 1, 1),
  ...Array.from({ length: 6 }, (_, i) => integral(i, i + 1, -1, 1)),
];
function rotate(root) {
  let v = root;
  for (const a of simple) {
    const k = dot(v, a);
    v = v.map((x, i) => x - k * a[i]);
  }
  return v;
}

export function e8Projection() {
  const roots = allRoots(),
    byRoot = new Map(roots.map((r, i) => [rootKey(r), i]));
  const successor = roots.map((r) => byRoot.get(rootKey(rotate(r))));
  const angle = (2 * Math.PI) / h;
  const cos = Array(dimension).fill(0),
    sin = Array(dimension).fill(0);
  // The fundamental real Fourier coefficient of an orbit spans precisely the
  // eigenplane with eigenvalues exp(±2πi/30). Normalize to project in Euclidean units.
  let seed = 0;
  for (let k = 0; k < h; k++) {
    for (let j = 0; j < dimension; j++) {
      cos[j] += roots[seed][j] * Math.cos(k * angle);
      sin[j] += roots[seed][j] * Math.sin(k * angle);
    }
    seed = successor[seed];
  }
  const axes = [cos, sin].map((v) => {
    const size = Math.sqrt(dot(v, v));
    return v.map((x) => x / size);
  });
  const points = roots.map((v) => axes.map((a) => dot(v, a)));
  const radial = points.map(([x, y]) => Math.hypot(x, y));
  const radii = radial
    .slice()
    .sort((a, b) => a - b)
    .filter((r, i, arr) => !i || r - arr[i - 1] > 1e-9);
  const rings = radial.map((radius) => radii.findIndex((r) => Math.abs(r - radius) < 1e-9));
  const edges = [];
  for (let i = 0; i < roots.length; i++)
    for (let j = i + 1; j < roots.length; j++) {
      // Distinct roots are nearest neighbors iff their inner product is one.
      if (dot(roots[i], roots[j]) !== 1) continue;
      const difference = roots[i].map((x, k) => x - roots[j][k]);
      if (rings[byRoot.get(rootKey(difference))] === 0) edges.push([i, j]);
    }
  return { roots, successor, axes, points, radii, rings, edges };
}
