// The coordinates in each construction use its natural Euclidean scale. Only
// the final step fits its bounds to the gallery, retaining that natural aspect.
const tau = 2 * Math.PI;
const polar = (r, t) => [r * Math.cos(t), r * Math.sin(t)];
const at = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
const path = (...points) => points.map((p, i) => [i ? 'L' : 'M', ...p]);
const closed = (...points) => [...path(...points), ['Z']];
function parametric(value, derivative, lo, hi, n) {
  const d = (hi - lo) / n;
  const commands = [['M', ...value(lo)]];
  for (let i = 0; i < n; i++) {
    const t = lo + i * d,
      u = t + d,
      a = value(t),
      b = value(u),
      v = derivative(t),
      w = derivative(u);
    commands.push([
      'C',
      a[0] + (d * v[0]) / 3,
      a[1] + (d * v[1]) / 3,
      b[0] - (d * w[0]) / 3,
      b[1] - (d * w[1]) / 3,
      ...b,
    ]);
  }
  return commands;
}
// Circular and elliptic arcs use a cubic per quadrant, including short arcs
// at their actual endpoints, so contour slits and crossing gaps stay open.
function arc(x, y, rx, ry, lo = 0, hi = tau) {
  const n = Math.ceil(Math.abs(hi - lo) / (Math.PI / 2)),
    d = (hi - lo) / n;
  const t = (4 * Math.tan(d / 4)) / 3,
    point = (a) => [x + rx * Math.cos(a), y + ry * Math.sin(a)];
  const commands = [['M', ...point(lo)]];
  for (let i = 0; i < n; i++) {
    const a = lo + i * d,
      b = a + d,
      p = point(a),
      q = point(b);
    commands.push([
      'C',
      p[0] - t * rx * Math.sin(a),
      p[1] + t * ry * Math.cos(a),
      q[0] + t * rx * Math.sin(b),
      q[1] - t * ry * Math.cos(b),
      ...q,
    ]);
  }
  return commands;
}
const circle = (x, y, r) => [...arc(x, y, r, r), ['Z']];
const functionCurve = (f, df, lo, hi, n) =>
  parametric(
    (t) => [t, f(t)],
    (t) => [1, df(t)],
    lo,
    hi,
    n,
  );
const rotate = (p, t) => [p[0] * Math.cos(t) - p[1] * Math.sin(t), p[0] * Math.sin(t) + p[1] * Math.cos(t)];
const plus = (a, b) => [a[0] + b[0], a[1] + b[1]];
const mix = (a, b, t) => [(1 - t) * a[0] + t * b[0], (1 - t) * a[1] + t * b[1]];
function chevron(p, dir, size) {
  const norm = Math.hypot(...dir),
    dx = (size * dir[0]) / norm,
    dy = (size * dir[1]) / norm;
  return path([p[0] - dx - dy * 0.48, p[1] - dy + dx * 0.48], p, [
    p[0] - dx + dy * 0.48,
    p[1] - dy - dx * 0.48,
  ]);
}
function arrow(a, b, size = 0.12) {
  return [...path(a, b), ...chevron(b, [b[0] - a[0], b[1] - a[1]], size)];
}
function graph(vertices, edges, radius = 0.073) {
  const lines = edges.flatMap(([i, j]) => {
    const a = vertices[i],
      b = vertices[j],
      s = radius / Math.hypot(b[0] - a[0], b[1] - a[1]);
    return path(mix(a, b, s), mix(a, b, 1 - s));
  });
  return [...lines, ...vertices.flatMap(([x, y]) => circle(x, y, radius))];
}
const ring = (n, r, rotation = Math.PI / 2) => at(n, (i) => polar(r, rotation + (i * tau) / n));
const cycle = (n, offset = 0, step = 1) => at(n, (i) => [offset + i, offset + ((i + step) % n)]);
const triangle = [
  [-1, 0],
  [1, 0],
  [-0.32, 1.45],
];
function foot(p, a, b) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy);
  return mix(a, b, t);
}
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function fitted(commands) {
  // Track the extrema of the actual cubic, since its controls can lie
  // outside its image. The outer box is also the editor's resize box.
  let x = 0,
    y = 0,
    xmin = Infinity,
    ymin = Infinity,
    xmax = -Infinity,
    ymax = -Infinity;
  function include(a, b) {
    xmin = Math.min(xmin, a);
    xmax = Math.max(xmax, a);
    ymin = Math.min(ymin, b);
    ymax = Math.max(ymax, b);
  }
  for (const [op, a, b, c, d, e, f] of commands) {
    if (op === 'C') {
      const cubic = (t, p, q, r, s) =>
        (1 - t) ** 3 * p + 3 * (1 - t) ** 2 * t * q + 3 * (1 - t) * t * t * r + t ** 3 * s;
      for (const [p, q, r, s] of [
        [x, a, c, e],
        [y, b, d, f],
      ]) {
        const A = -p + 3 * q - 3 * r + s,
          B = 2 * (p - 2 * q + r),
          C = q - p,
          discriminant = B * B - 4 * A * C;
        const roots =
          Math.abs(A) < 1e-12
            ? [Math.abs(B) > 1e-12 ? -C / B : NaN]
            : discriminant >= 0
              ? [(-B + Math.sqrt(discriminant)) / (2 * A), (-B - Math.sqrt(discriminant)) / (2 * A)]
              : [];
        for (const t of roots) if (t > 0 && t < 1) include(cubic(t, x, a, c, e), cubic(t, y, b, d, f));
      }
      x = e;
      y = f;
    } else if (op === 'Z') continue;
    else {
      x = a;
      y = b;
    }
    include(x, y);
  }
  const width = xmax - xmin,
    height = ymax - ymin;
  const fmt = (n) => String(Number(n.toFixed(5)));
  const outline = commands
    .map(
      ([op, ...nums]) =>
        op +
        ' ' +
        nums
          .map((n, i) => fmt(i % 2 ? (2 * (n - ymin)) / height - 1 : (2 * (n - xmin)) / width - 1))
          .join(' '),
    )
    .join(' ');
  return { aspect: width / height, outline };
}

export function subjectShapePresets() {
  const items = [];
  let group = 'Euclidean geometry';
  const add = (id, label, keywords, ...paths) =>
    items.push({ id, label, group, keywords, ...fitted(paths.flat()) });
  const [A, B, C] = triangle,
    sides = [dist(B, C), dist(C, A), dist(A, B)],
    perimeter = sides.reduce((a, b) => a + b);
  const I = [0, 1].map((k) => triangle.reduce((sum, p, i) => sum + (p[k] * sides[i]) / perimeter, 0));
  const inradius = I[1];
  add(
    'incircle-contact',
    'Incircle and contacts',
    'inscribed circle tangencies incenter triangle Euclidean geometry',
    closed(...triangle),
    circle(...I, inradius),
    ...at(3, (i) => path(I, foot(I, triangle[i], triangle[(i + 1) % 3]))),
  );
  // AB is horizontal and symmetric, so its perpendicular bisector is x=0.
  const O = [0, (C[0] ** 2 + C[1] ** 2 - 1) / (2 * C[1])],
    H = [C[0], (1 - C[0] ** 2) / C[1]];
  const N = mix(O, H, 0.5),
    R = dist(O, A),
    G = [C[0] / 3, C[1] / 3];
  add(
    'nine-point-circle',
    'Nine-point circle',
    'Euler Feuerbach circumcircle triangle side midpoints altitude feet orthocenter',
    closed(...triangle),
    circle(...N, R / 2),
    ...at(3, (i) => circle(...mix(triangle[i], triangle[(i + 1) % 3], 0.5), 0.036)),
    ...at(3, (i) => circle(...foot(triangle[i], triangle[(i + 1) % 3], triangle[(i + 2) % 3]), 0.034)),
    ...triangle.map((v) => circle(...mix(v, H, 0.5), 0.034)),
  );
  add(
    'euler-line',
    'Euler line',
    'centroid circumcenter orthocenter triangle Euler line',
    closed(...triangle),
    path(mix(O, H, -0.55), mix(O, H, 1.45)),
    ...[O, G, H].map((p) => circle(...p, 0.045)),
  );
  const simplex = [
    [-1, 0],
    [1, 0],
    [0, Math.sqrt(3)],
  ];
  add(
    'simplex-grid',
    'Barycentric simplex',
    'barycentric coordinates triangular simplex 2-simplex probability ternary plot finite elements',
    closed(...simplex),
    ...at(3, (i) =>
      [0.25, 0.5, 0.75].flatMap((t) =>
        path(mix(simplex[i], simplex[(i + 1) % 3], t), mix(simplex[i], simplex[(i + 2) % 3], t)),
      ),
    ),
  );
  add(
    'orthogonal-projection',
    'Orthogonal projection',
    'linear algebra vector projection perpendicular foot right angle',
    arrow([-1, 0], [1.15, 0]),
    arrow([-0.85, 0], [0.62, 0.97]),
    path([0.62, 0], [0.62, 0.97]),
    path([0.49, 0], [0.49, 0.13], [0.62, 0.13]),
  );
  const u = [1.4, 0.13],
    v = [0.38, 0.92],
    zero = [0, 0],
    sum = plus(u, v);
  add(
    'vector-parallelogram',
    'Vector addition',
    'linear algebra vector sum parallelogram rule resultant basis',
    arrow(zero, u),
    arrow(zero, v),
    path(v, sum, u),
    arrow(zero, sum),
  );
  const shearPoint = (x, y) => [x + 0.52 * y, y];
  add(
    'sheared-lattice',
    'Sheared lattice',
    'linear algebra shear oblique basis lattice fundamental cells linear map determinant',
    ...at(4, (i) => path(shearPoint(i, 0), shearPoint(i, 3))),
    ...at(4, (i) => path(shearPoint(0, i), shearPoint(3, i))),
  );
  const hex = ring(6, 1, Math.PI / 6),
    neighbors = at(6, (i) => polar(Math.sqrt(3), (i * Math.PI) / 3));
  add(
    'voronoi-cell',
    'Voronoi cell',
    'lattice geometry hexagon Voronoi Dirichlet Wigner Seitz nearest neighbor Delaunay triangular lattice',
    closed(...hex),
    circle(0, 0, 0.08),
    ...neighbors.map((p) => circle(...p, 0.08)),
    ...hex.map((p, i) => path(p, plus(p, polar(0.52, Math.PI / 6 + (i * Math.PI) / 3)))),
  );

  group = 'Graphs and order';
  const pentagon = ring(5, 1),
    inner = ring(5, 0.45);
  add(
    'petersen-graph',
    'Petersen graph',
    'graph theory cubic nonplanar generalized Petersen vertices 10 edges 15',
    graph([...pentagon, ...inner], [...cycle(5), ...cycle(5, 5, 2), ...at(5, (i) => [i, 5 + i])], 0.062),
  );
  add(
    'complete-k5',
    'Complete graph K₅',
    'complete graph K5 Kuratowski nonplanar clique five vertices',
    graph(
      pentagon,
      pentagon.flatMap((_, i) => at(i, (j) => [j, i])),
      0.068,
    ),
  );
  const bipartite = [...at(3, (i) => [-1, i - 1]), ...at(3, (i) => [1, i - 1])];
  add(
    'bipartite-k33',
    'Bipartite graph K₃,₃',
    'complete bipartite K3,3 Kuratowski nonplanar utilities',
    graph(bipartite, at(3, (i) => at(3, (j) => [i, j + 3])).flat(), 0.075),
  );
  const subsetRows = [[0], [1, 2, 4], [3, 5, 6], [7]],
    subsets = [];
  subsetRows.forEach((row, j) =>
    row.forEach((mask, i) => (subsets[mask] = [i - (row.length - 1) / 2, j * 0.73])),
  );
  add(
    'boolean-lattice',
    'Boolean lattice B₃',
    'Hasse poset power set three elements cube Boolean algebra inclusion B3',
    graph(
      subsets,
      at(8, (i) => [1, 2, 4].filter((bit) => !(i & bit)).map((bit) => [i, i | bit])).flat(),
      0.06,
    ),
  );
  const tree = [
    [0, 1],
    [-0.64, 0.34],
    [0.64, 0.34],
    [-0.96, -0.36],
    [-0.32, -0.36],
    [0.32, -0.36],
    [0.96, -0.36],
  ];
  add(
    'binary-tree',
    'Rooted binary tree',
    'graph combinatorics tree branching parent child decision probability phylogeny',
    graph(
      tree,
      at(6, (i) => [Math.floor(i / 2), i + 1]),
      0.073,
    ),
  );
  const bruhat = [
    [0, 0],
    [-0.58, 0.68],
    [0.58, 0.68],
    [-0.58, 1.36],
    [0.58, 1.36],
    [0, 2.04],
  ];
  add(
    'bruhat-s3',
    'Bruhat order on S₃',
    'Hasse poset Coxeter group symmetric group S3 strong Bruhat order',
    graph(
      bruhat,
      [
        [0, 1],
        [0, 2],
        [1, 3],
        [1, 4],
        [2, 3],
        [2, 4],
        [3, 5],
        [4, 5],
      ],
      0.063,
    ),
  );
  // Draw the unique unit edges of the English Ferrers convention.
  const partition = [4, 3, 1],
    youngEdges = new Map();
  partition.forEach((length, row) =>
    at(length, (col) => {
      const cell = [
        [col, -row],
        [col + 1, -row],
        [col + 1, -row - 1],
        [col, -row - 1],
      ];
      cell.forEach((a, i) => {
        const b = cell[(i + 1) % 4];
        youngEdges.set([a.join(','), b.join(',')].sort().join(';'), path(a, b));
      });
    }),
  );
  add(
    'young-diagram',
    'Young diagram (4,3,1)',
    'Ferrers partition Young tableau representation theory symmetric functions',
    ...youngEdges.values(),
  );

  group = 'Lie theory';
  function rootSystem(n, longRadius, shortRadius) {
    return at(n, (i) => arrow([0, 0], polar(i % 2 ? shortRadius : longRadius, (i * tau) / n), 0.13)).flat();
  }
  add('root-a2', 'A₂ root system', 'Lie algebra A2 roots hexagon sl3 Weyl Coxeter', rootSystem(6, 1, 1));
  add(
    'root-b2',
    'B₂ root system',
    'Lie algebra B2 C2 roots short long Weyl reflections square so5',
    rootSystem(8, 1, Math.SQRT2),
  );
  add(
    'root-g2',
    'G₂ root system',
    'Lie algebra exceptional G2 twelve roots hexagons short long Weyl',
    rootSystem(12, 1, Math.sqrt(3)),
  );
  add(
    'dynkin-d4',
    'Dynkin diagram D₄',
    'Lie algebra root system D4 triality Coxeter simply laced',
    graph(
      [[0, 0], ...ring(3, 1)],
      [
        [0, 1],
        [0, 2],
        [0, 3],
      ],
      0.105,
    ),
  );
  add(
    'dynkin-e6',
    'Dynkin diagram E₆',
    'Lie algebra Dynkin exceptional E6 Coxeter simply laced',
    graph(
      [
        [-2, 0],
        [-1, 0],
        [0, 0],
        [1, 0],
        [2, 0],
        [0, 1],
      ],
      [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 4],
        [2, 5],
      ],
      0.103,
    ),
  );
  // Equilateral triangular alcoves are the chambers of the affine A2 arrangement.
  const alcove = [];
  const inHexagon = (i, j) => Math.max(Math.abs(i), Math.abs(j), Math.abs(i + j)) <= 2;
  const triangularPoint = (i, j) => [i + j / 2, (j * Math.sqrt(3)) / 2];
  for (let i = -2; i <= 2; i++)
    for (let j = -2; j <= 2; j++) {
      if (!inHexagon(i, j)) continue;
      for (const [di, dj] of [
        [1, 0],
        [0, 1],
        [-1, 1],
      ]) {
        if (inHexagon(i + di, j + dj))
          alcove.push(...path(triangularPoint(i, j), triangularPoint(i + di, j + dj)));
      }
    }
  add(
    'affine-a2',
    'Affine A₂ alcoves',
    'Weyl chambers affine reflection hyperplanes triangular tessellation affine A2',
    alcove,
  );

  group = 'Topology';
  function edgePairing(reverseTop) {
    const box = closed([-1, -1], [1, -1], [1, 1], [-1, 1]);
    return [
      ...box,
      ...chevron([0, -1], [1, 0], 0.2),
      ...chevron([0, 1], [reverseTop ? -1 : 1, 0], 0.2),
      ...[-1, 1].flatMap((x) => [-0.09, 0.09].flatMap((y) => chevron([x, y], [0, 1], 0.2))),
    ];
  }
  add(
    'torus-polygon',
    'Torus edge pairing',
    'topology torus fundamental polygon quotient square gluing oriented opposite sides',
    edgePairing(false),
  );
  add(
    'klein-polygon',
    'Klein bottle pairing',
    'topology nonorientable Klein bottle identification gluing polygon',
    edgePairing(true),
  );
  add(
    'pair-of-pants',
    'Pair of pants',
    'topological surface cobordism genus zero three boundary circles cuffs pants decomposition',
    [
      ['M', -0.48, 0.9],
      ['C', -0.46, 0.2, -1.0, 0.24, -1.0, -0.78],
      ['C', -1.0, -0.99, -0.35, -0.99, -0.35, -0.78],
      ['C', -0.35, -0.13, 0.35, -0.13, 0.35, -0.78],
      ['C', 0.35, -0.99, 1.0, -0.99, 1.0, -0.78],
      ['C', 1.0, 0.24, 0.46, 0.2, 0.48, 0.9],
      ['C', 0.48, 1.1, -0.48, 1.1, -0.48, 0.9],
      ['Z'],
    ],
    [
      ['M', -0.48, 0.9],
      ['C', -0.48, 0.7, 0.48, 0.7, 0.48, 0.9],
    ],
    ...[-0.675, 0.675].map((x) => arc(x, -0.78, 0.325, 0.15, 0, Math.PI)),
  );
  // A (2,3) torus knot in its axial projection: undercrossings occur where
  // the radial coordinates of t and t+pi agree and sin(3t) is negative.
  const knot = (t) => polar(1 + 0.34 * Math.cos(3 * t), 2 * t);
  const knotPrime = (t) => {
    const r = 1 + 0.34 * Math.cos(3 * t),
      dr = -1.02 * Math.sin(3 * t);
    return [dr * Math.cos(2 * t) - 2 * r * Math.sin(2 * t), dr * Math.sin(2 * t) + 2 * r * Math.cos(2 * t)];
  };
  add(
    'trefoil-diagram',
    'Trefoil knot',
    'topology knot theory three crossings trefoil (2,3) torus knot knot diagram',
    ...at(3, (i) =>
      parametric(
        knot,
        knotPrime,
        Math.PI / 2 + (i * tau) / 3 + 0.048,
        Math.PI / 2 + ((i + 1) * tau) / 3 - 0.048,
        11,
      ),
    ),
  );
  const linkRadius = 0.84,
    linkCenter = 0.43,
    alpha = Math.acos(linkCenter / linkRadius),
    gap = 0.118;
  add(
    'hopf-diagram',
    'Hopf link',
    'topology linking number one knot theory oriented link two crossings interlocking circles',
    arc(-linkCenter, 0, linkRadius, linkRadius, -alpha + gap, tau - alpha - gap),
    arc(linkCenter, 0, linkRadius, linkRadius, Math.PI - alpha + gap, 3 * Math.PI - alpha - gap),
  );
  // A meridian around each removed point, with a common base point.
  const cross = (x, y, r) => [
    ...path([x - r, y - r], [x + r, y + r]),
    ...path([x - r, y + r], [x + r, y - r]),
  ];
  add(
    'puncture-loops',
    'Loops about two punctures',
    'fundamental group free group punctured plane homotopy base point generators',
    ...[-0.59, 0.59].map((x) => arc(x, 0, 0.59, 0.71)),
    circle(0, 0, 0.07),
    cross(-0.59, 0, 0.074),
    cross(0.59, 0, 0.074),
    chevron([-0.59, 0.71], [-1, 0], 0.15),
    chevron([0.59, 0.71], [-1, 0], 0.15),
  );
  add(
    'vertex-link',
    'Star of a vertex',
    'simplicial complex vertex link triangle fan star neighborhood triangulated surface',
    graph([[0, 0], ...ring(6, 1)], [...cycle(6, 1), ...at(6, (i) => [0, i + 1])], 0.058),
  );

  group = 'Complex geometry';
  const slit = 0.085,
    innerR = 0.34;
  add(
    'keyhole-contour',
    'Keyhole contour',
    'complex analysis residue branch cut slit plane contour integration Hankel',
    [
      ...arc(0, 0, 1, 1, slit, tau - slit),
      ['L', ...polar(innerR, -slit)],
      ...arc(0, 0, innerR, innerR, -slit, -tau + slit).slice(1),
      ['Z'],
    ],
    chevron([-1, 0], [0, -1], 0.16),
    chevron([-innerR, 0], [0, 1], 0.14),
    cross(0, 0, 0.055),
  );
  const indent = 0.25;
  add(
    'nyquist-contour',
    'Indented half-disk',
    'Nyquist contour Cauchy principal value imaginary axis indented semicircle pole',
    [
      ...arc(0, 0, 1, 1, Math.PI / 2, -Math.PI / 2),
      ['L', 0, -indent],
      ...arc(0, 0, indent, indent, -Math.PI / 2, Math.PI / 2).slice(1),
      ['Z'],
    ],
    chevron([1, 0], [0, -1], 0.15),
    chevron([0, 0.68], [0, 1], 0.15),
    cross(0, 0, 0.055),
  );
  function geodesic(a, b) {
    // The Euclidean circle centered on the angular bisector meets the unit
    // circle orthogonally. Its radius satisfies |center|^2 - radius^2 = 1.
    const h = (b - a) / 2,
      center = polar(1 / Math.cos(h), (a + b) / 2),
      r = Math.abs(Math.tan(h));
    const angles = [a, b].map((t) => Math.atan2(Math.sin(t) - center[1], Math.cos(t) - center[0]));
    const span = Math.atan2(Math.sin(angles[1] - angles[0]), Math.cos(angles[1] - angles[0]));
    return arc(...center, r, r, angles[0], angles[0] + span);
  }
  add(
    'ideal-triangle',
    'Poincaré ideal triangle',
    'hyperbolic geometry geodesics disk model orthogonal arcs ideal boundary',
    circle(0, 0, 1),
    ...at(3, (i) => geodesic(Math.PI / 2 + (i * tau) / 3, Math.PI / 2 + ((i + 1) * tau) / 3)),
  );
  const north = [0, 1],
    z = polar(1, 0.43),
    image = [z[0] / (1 - z[1]), 0];
  add(
    'stereographic-projection',
    'Stereographic projection',
    'complex plane Riemann sphere meridional section north pole conformal sphere chart',
    circle(0, 0, 1),
    arrow([-1.2, 0], [1.85, 0]),
    path(north, image),
    ...[north, z, image].map((p) => circle(...p, 0.047)),
  );
  const roots = ring(5, 1, 0);
  add(
    'unity-roots',
    'Roots of unity',
    'complex analysis cyclotomic roots of unity unit circle fifth roots automorphism',
    circle(0, 0, 1),
    closed(...roots),
    ...roots.map((p) => circle(...p, 0.057)),
    path([0, 0], roots[0]),
    path([0, 0], roots[1]),
  );
  add(
    'residue-contour',
    'Residue contour',
    'complex analysis positively oriented integration contour poles residues winding',
    [
      ['M', 1.08, 0.03],
      ['C', 1.08, 0.64, 0.6, 0.91, 0.02, 0.78],
      ['C', -0.51, 0.7, -1.09, 0.88, -1.08, 0.22],
      ['C', -1.1, -0.46, -0.69, -0.95, -0.11, -0.72],
      ['C', 0.45, -0.54, 1.0, -0.48, 1.08, 0.03],
      ['Z'],
    ],
    cross(-0.42, 0.14, 0.083),
    cross(0.43, -0.11, 0.083),
    chevron([0.02, 0.78], [-0.58, -0.13], 0.18),
  );

  group = 'Dynamics';
  const saddle = [];
  for (const sx of [-1, 1])
    for (const sy of [-1, 1]) {
      const p = (t) => [sx * 0.49 * Math.exp(t), sy * 0.49 * Math.exp(-t)],
        v = (t) => [p(t)[0], -p(t)[1]];
      saddle.push(...parametric(p, v, -0.75, 0.75, 4), ...chevron(p(0), v(0), 0.14));
    }
  add(
    'saddle-portrait',
    'Saddle portrait',
    'dynamical systems phase plane stable unstable eigenspaces separatrices hyperbolic fixed point',
    path([-1, 0], [1, 0]),
    path([0, -1], [0, 1]),
    saddle,
    ...[-1, 1].flatMap((s) => [chevron([0.66 * s, 0], [s, 0], 0.13), chevron([0, 0.66 * s], [0, -s], 0.13)]),
  );
  const spiralP = (t, offset) => polar(Math.exp(-0.22 * t), t + offset);
  const spiralD = (t, offset) => {
    const [x, y] = spiralP(t, offset);
    return [-0.22 * x - y, x - 0.22 * y];
  };
  add(
    'focus-portrait',
    'Spiral sink',
    'dynamical systems stable focus phase portrait inward spiral complex eigenvalues',
    ...[0, Math.PI].flatMap((offset) => [
      parametric(
        (t) => spiralP(t, offset),
        (t) => spiralD(t, offset),
        0,
        2.85 * Math.PI,
        16,
      ),
      chevron(spiralP(2.0, offset), spiralD(2.0, offset), 0.135),
    ]),
  );
  add(
    'center-portrait',
    'Center portrait',
    'linear Hamiltonian phase plane harmonic oscillator closed periodic orbits center',
    ...[0.36, 0.69, 1].flatMap((r) => [arc(0, 0, r, 0.73 * r), chevron(polar(r, 0), [0, 1], 0.105)]),
  );
  const dashes = (a, b, n) => at(n, (i) => path(mix(a, b, i / n), mix(a, b, (i + 0.55) / n))).flat();
  const branch = (lo, hi) =>
    parametric(
      (t) => [t * t, t],
      (t) => [2 * t, 1],
      lo,
      hi,
      3,
    );
  add(
    'pitchfork-bifurcation',
    'Pitchfork bifurcation',
    'supercritical pitchfork dynamical systems bifurcation diagram stable unstable equilibria symmetry breaking',
    path([-1, 0], [0, 0]),
    dashes([0, 0], [1.18, 0], 7),
    branch(-1.08, 1.08),
  );
  add(
    'fold-bifurcation',
    'Saddle-node bifurcation',
    'fold bifurcation diagram stable unstable equilibria dynamical systems',
    branch(0, 1.02),
    ...at(8, (i) => branch(-(i + 0.63) / 8, -i / 8)),
  );
  const sep = (t) => Math.cos(t / 2);
  add(
    'pendulum-separatrix',
    'Pendulum separatrix',
    'Hamiltonian nonlinear pendulum phase portrait libration rotation homoclinic heteroclinic separatrix',
    ...[-1, 1].map((s) =>
      parametric(
        (t) => [0.52 * t, s * sep(t)],
        (t) => [0.52, -0.5 * s * Math.sin(t / 2)],
        -Math.PI,
        Math.PI,
        8,
      ),
    ),
    ...[-1, 1].map((s) => circle(s * 0.52 * Math.PI, 0, 0.052)),
    chevron([0, 1], [1, 0], 0.135),
    chevron([0, -1], [-1, 0], 0.135),
  );

  group = 'Analysis and probability';
  const normal = (x) => Math.exp((-x * x) / 2) / Math.sqrt(tau);
  const normPoint = (t) => [0.46 * t, 3 * normal(t)];
  add(
    'normal-density',
    'Normal density',
    'probability statistics Gaussian bell curve standard normal density standard deviation',
    path([-1.55, 0], [1.55, 0]),
    parametric(normPoint, (t) => [0.46, -3 * t * normal(t)], -3.3, 3.3, 16),
    ...[-1, 1].map((t) => path([0.46 * t, 0], normPoint(t))),
  );
  const masses = [1, 6, 15, 20, 15, 6, 1];
  add(
    'binomial-mass',
    'Binomial mass function',
    'probability discrete binomial distribution n=6 p=1/2 Pascal law PMF lollipop plot',
    path([-0.22, 0], [2.32, 0]),
    ...masses.flatMap((m, i) => {
      const x = 0.35 * i,
        y = m / 20;
      return [path([x, 0], [x, y - 0.027]), circle(x, y, 0.027)];
    }),
  );
  const covarianceLevel = (r) =>
    parametric(
      (t) => rotate([r * Math.cos(t), 0.46 * r * Math.sin(t)], 0.49),
      (t) => rotate([-r * Math.sin(t), 0.46 * r * Math.cos(t)], 0.49),
      0,
      tau,
      12,
    );
  add(
    'covariance-ellipses',
    'Covariance ellipses',
    'probability multivariate Gaussian covariance principal axes eigenvectors statistics confidence ellipses',
    covarianceLevel(1),
    covarianceLevel(0.63),
    path(rotate([-1.13, 0], 0.49), rotate([1.13, 0], 0.49)),
    path(rotate([0, -0.6], 0.49), rotate([0, 0.6], 0.49)),
  );
  const f = (x) => 0.24 + 0.18 * x + 0.35 * x * x;
  add(
    'riemann-sum',
    'Riemann sum',
    'analysis integration left endpoint rectangles Darboux lower sum quadrature',
    path([0, 0], [1.73, 0]),
    functionCurve(f, (x) => 0.18 + 0.7 * x, 0, 1.6, 4),
    ...at(5, (i) => {
      const a = (1.6 * i) / 5,
        b = (1.6 * (i + 1)) / 5;
      return path([a, 0], [a, f(a)], [b, f(a)], [b, 0]);
    }),
  );
  const sinc = (t) => (Math.abs(t) < 1e-8 ? 1 : Math.sin(t) / t);
  const sincD = (t) => (Math.abs(t) < 1e-8 ? 0 : (t * Math.cos(t) - Math.sin(t)) / t ** 2);
  add(
    'sinc-kernel',
    'Sinc kernel',
    'Fourier analysis Shannon sampling interpolation sinc transform cardinal sine low pass signal',
    path([-1.67, 0], [1.67, 0]),
    parametric(
      (t) => [0.17 * t, sinc(t)],
      (t) => [0.17, sincD(t)],
      -3 * Math.PI,
      3 * Math.PI,
      28,
    ),
  );
  add(
    'hat-functions',
    'Hat basis',
    'numerical analysis piecewise linear finite element basis nodal functions FEM partition of unity',
    path([0, 0], [3, 0]),
    ...at(3, (i) => path([i, 0], [i + 0.5, 0.83], [i + 1, 0])),
    ...[0.5, 1.5].map((x) => path([x, 0], [x + 0.5, 0.83], [x + 1, 0])),
  );
  const h0 = [-0.65, 0],
    h1 = [0.65, 0];
  add(
    'two-state-chain',
    'Two-state Markov chain',
    'probability stochastic process transition diagram directed self loops Markov chain states',
    circle(...h0, 0.18),
    circle(...h1, 0.18),
    [
      ['M', -0.5, 0.11],
      ['C', -0.18, 0.44, 0.18, 0.44, 0.5, 0.11],
    ],
    chevron([0.5, 0.11], [0.32, -0.33], 0.13),
    [
      ['M', 0.5, -0.11],
      ['C', 0.18, -0.44, -0.18, -0.44, -0.5, -0.11],
    ],
    chevron([-0.5, -0.11], [-0.32, 0.33], 0.13),
    ...[-1, 1].flatMap((s) => [
      [
        ['M', s * 0.73, 0.16],
        ['C', s * 1.32, 0.85, s * 1.32, -0.85, s * 0.73, -0.16],
      ],
      chevron([s * 0.73, -0.16], [-s * 0.59, 0.69], 0.12),
    ]),
  );
  add(
    'random-walk',
    'Random walk path',
    'probability discrete stochastic sample path simple symmetric random walk time increments',
    path([-0.08, 0], [2.9, 0]),
    path(...[0, 1, 0, 1, 2, 1, 2, 3, 2, 1, 2].map((y, i) => [i * 0.28, y * 0.34])),
  );

  group = 'Algebraic curves';
  // y² = x²(x+1). The two parameter values -1 and 1 give the node.
  add(
    'nodal-cubic-curve',
    'Nodal cubic',
    'algebraic geometry singular plane curve node real y^2=x^2(x+1) crunode',
    parametric(
      (t) => [t * t - 1, t * (t * t - 1)],
      (t) => [2 * t, 3 * t * t - 1],
      -1.38,
      1.38,
      12,
    ),
  );
  add(
    'cuspidal-cubic-curve',
    'Cuspidal cubic',
    'algebraic geometry singular semicubical parabola cusp y^2=x^3',
    parametric(
      (t) => [t * t, t * t * t],
      (t) => [2 * t, 3 * t * t],
      -1,
      1,
      8,
    ),
  );
  // The two real components of y²=x³-x are sampled independently. Both
  // parameterizations are regular at the vertical tangent of their component.
  const ovalX = (t) => (Math.cos(t) - 1) / 2;
  const ovalPoint = (t) => [ovalX(t), (Math.sin(t) * Math.sqrt(1 - ovalX(t))) / 2];
  const ovalTangent = (t) => {
    const dx = -Math.sin(t) / 2,
      r = Math.sqrt(1 - ovalX(t));
    return [dx, (Math.cos(t) * r) / 2 - (Math.sin(t) * dx) / (4 * r)];
  };
  const tailPoint = (t) => {
    const x = 1 + t * t;
    return [x, t * Math.sqrt(x * (x + 1))];
  };
  const tailTangent = (t) => {
    const x = 1 + t * t,
      r = Math.sqrt(x * (x + 1));
    return [2 * t, r + (t * t * (2 * x + 1)) / r];
  };
  add(
    'real-elliptic-curve',
    'Real elliptic curve',
    'algebraic geometry elliptic cubic real locus two connected components y^2=x^3-x',
    parametric(ovalPoint, ovalTangent, 0, tau, 18),
    parametric(tailPoint, tailTangent, -0.67, 0.67, 12),
  );
  // Edges of the corner locus of max(i*x+j*y-i²-j²-i*j), i+j<=2.
  // Each candidate equality line is clipped to the half-planes where both
  // monomials dominate, then to a finite viewing window.
  const monomials = [];
  for (let i = 0; i <= 2; i++)
    for (let j = 0; j <= 2 - i; j++) monomials.push([i, j, -i * i - j * j - i * j]);
  const tropical = [];
  for (const [index, a] of monomials.entries())
    for (const b of monomials.slice(index + 1)) {
      const nx = a[0] - b[0],
        ny = a[1] - b[1],
        c = b[2] - a[2],
        k = c / (nx * nx + ny * ny);
      const origin = [nx * k, ny * k],
        direction = [-ny, nx];
      let lo = -Infinity,
        hi = Infinity;
      function clip(nx, ny, c) {
        const val = nx * origin[0] + ny * origin[1] - c,
          slope = nx * direction[0] + ny * direction[1];
        if (Math.abs(slope) < 1e-12) {
          if (val < -1e-10) lo = Infinity;
        } else if (slope > 0) lo = Math.max(lo, -val / slope);
        else hi = Math.min(hi, -val / slope);
      }
      for (const m of monomials) clip(a[0] - m[0], a[1] - m[1], m[2] - a[2]);
      clip(1, 0, -0.15);
      clip(-1, 0, -4.2);
      clip(0, 1, -0.15);
      clip(0, -1, -4.2);
      const p = (t) => [origin[0] + t * direction[0], origin[1] + t * direction[1]];
      if (hi - lo > 1e-8) tropical.push(...path(p(lo), p(hi)));
    }
  add(
    'tropical-conic',
    'Tropical conic',
    'tropical geometry smooth plane quadratic balanced graph tropicalization corner locus Newton subdivision',
    tropical,
  );
  // Lower convex hull of the coefficient-valuation points; its slopes are
  // -1, -1/2 and 1. All three lower edges stop at their vertex markers.
  const valuations = [
    [0, 3],
    [1, 3],
    [2, 1],
    [3, 2],
    [4, 0],
    [5, 1],
  ];
  add(
    'newton-polygon',
    'Newton polygon',
    'algebraic geometry number theory polynomial coefficients valuations p-adic roots lower convex hull slopes',
    graph(
      valuations,
      [
        [0, 2],
        [2, 4],
        [4, 5],
      ],
      0.105,
    ),
  );

  group = 'Number theory';
  const fractions = [
    [0, 1],
    [1, 4],
    [1, 3],
    [1, 2],
    [2, 3],
    [3, 4],
    [1, 1],
  ];
  add(
    'ford-circles',
    'Ford circles',
    'number theory Farey fractions rationals tangent horocycles modular group upper half-plane',
    path([-0.5, 0], [1.5, 0]),
    ...fractions.map(([p, q]) => {
      const r = 1 / (2 * q * q);
      return circle(p / q, r, r);
    }),
  );
  const farey = [];
  function fareyArcs(p, q, r, s, depth) {
    const a = p / q,
      b = r / s,
      rad = (b - a) / 2;
    farey.push(...arc((a + b) / 2, 0, rad, rad, 0, Math.PI));
    if (depth > 0) {
      fareyArcs(p, q, p + r, q + s, depth - 1);
      fareyArcs(p + r, q + s, r, s, depth - 1);
    }
  }
  fareyArcs(0, 1, 1, 1, 2);
  add(
    'farey-arcs',
    'Farey tessellation',
    'number theory hyperbolic geometry upper half-plane Farey neighbors mediants modular group PSL2Z',
    path([0, 0], [1, 0]),
    farey,
  );
  const yh = Math.sqrt(3) / 2;
  add(
    'modular-domain',
    'Modular fundamental domain',
    'number theory upper half-plane modular forms PSL2Z SL2Z elliptic points i rho modular curve',
    arc(0, 0, 1, 1, Math.PI / 3, (2 * Math.PI) / 3),
    ...[-0.5, 0.5].map((x) => arrow([x, yh], [x, 2.13], 0.13)),
    ...[
      [-0.5, yh],
      [0, 1],
      [0.5, yh],
    ].map((p) => circle(...p, 0.043)),
  );
  const normFive = [];
  for (const a of [-2, -1, 1, 2])
    for (const b of [-2, -1, 1, 2]) if (a * a + b * b === 5) normFive.push(circle(a, b, 0.088));
  add(
    'gaussian-norm-five',
    'Gaussian norm shell',
    'number theory Gaussian integers Z[i] lattice points norm five sum of two squares',
    circle(0, 0, Math.sqrt(5)),
    path([-2.4, 0], [2.4, 0]),
    path([0, -2.4], [0, 2.4]),
    ...normFive,
    ...[-2, -1, 1, 2].flatMap((k) => [path([k, -0.078], [k, 0.078]), path([-0.078, k], [0.078, k])]),
  );
  return items;
}
