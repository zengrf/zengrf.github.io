import { objectDefaults, sceneDefaults } from './scene3d-model.mjs';
import { sceneTeX } from './scene3d-tex.mjs';

const teal = '#1e6971';
const copper = '#a74733';
const graphite = '#3b4c50';
const tau = 2 * Math.PI;
function object(kind, id, name, properties) {
  return { ...objectDefaults(kind), id, name, ...properties };
}
function chart(id, name, properties, items) {
  return object('inset', id, name, {
    dock: 'right',
    axes2d: false,
    grid2d: false,
    frame: false,
    xlabel: '',
    ylabel: '',
    ...properties,
    items,
  });
}
function line(name, points, color, width, style = {}) {
  return { kind: 'path', name, points, width, color, ...style };
}
function dot(name, at, color, radius) {
  return { kind: 'point', name, at, text: '', color, radius };
}
function label(name, at, text, color = graphite) {
  return { kind: 'label', name, at, text, color };
}

export function ellipticQuarticPencil() {
  // In the affine chart W = 1 of P³, A = diag(1,1,1,-2) and B = diag(-3,1,3,2).
  // Eliminating X² gives 2Y² + 3Z² = 2. There are no real points at infinity.
  const radius = Math.sqrt(2);
  const sphere = object('surface', 'A', 'A · X² + Y² + Z² − 2W²', {
    color: '#648e95',
    width: 0.73,
    opacity: 0.73,
    fill: '#84ada4',
    fillOpacity: 0.13,
  });
  Object.assign(sphere.surface, { a: radius, b: radius, c: radius, grid: 4 });
  const objects = [sphere];
  for (const sign of [-1, 1]) {
    const id = sign < 0 ? 'minus' : 'plus';
    const prefix = sign < 0 ? '-' : '';
    objects.push(
      object('parametric', 'B-' + id, 'B · −3X² + Y² + 3Z² + 2W² · ' + (sign < 0 ? 'X < 0' : 'X > 0'), {
        x: prefix + 'sqrt(2/3)*cosh(v)',
        y: 'sqrt(2)*sinh(v)*cos(u)',
        z: 'sqrt(2/3)*sinh(v)*sin(u)',
        umin: 0,
        umax: tau,
        vmin: 0,
        vmax: 1.05,
        samples: 56,
        grid: 6,
        color: '#99847f',
        opacity: 0.64,
        width: 0.73,
      }),
    );
  }
  for (const sign of [-1, 1]) {
    const prefix = sign < 0 ? '-' : '';
    objects.push(
      object('curve', sign < 0 ? 'C-minus' : 'C-plus', 'Quartic · ' + (sign < 0 ? 'X < 0' : 'X > 0'), {
        x: prefix + 'sqrt(2-cos(t)^2-(2/3)*sin(t)^2)',
        y: 'cos(t)',
        z: 'sqrt(2/3)*sin(t)',
        tmin: 0,
        tmax: tau,
        samples: 180,
        width: 2.55,
        color: copper,
      }),
    );
  }
  objects.push(
    object('point', 'origin', 'Rational origin [1 : 1 : 0 : 1]', {
      at: [1, 1, 0],
      text: 'O',
      radius: 2.6,
      color: graphite,
    }),
  );

  // det(B-λA) = -2(λ²-1)(λ²-9). The real discriminant double cover has two
  // ovals. λ=±(2+cos t) regularizes both square-root endpoints at each branch.
  const items = [
    line(
      'Pencil parameter λ',
      [
        [-3.65, 0],
        [3.72, 0],
      ],
      '#aa9a82',
      0.8,
      { arrow: true },
    ),
  ];
  for (const sign of [-1, 1]) {
    items.push({
      kind: 'curve',
      name: sign < 0 ? 'Double cover · −3 ≤ λ ≤ −1' : 'Double cover · 1 ≤ λ ≤ 3',
      x: (sign < 0 ? '-' : '') + '(2+cos(t))',
      y: 'sin(t)*sqrt(2*(3+cos(t))*(5+cos(t)))',
      tmin: 0,
      tmax: tau,
      samples: 160,
      width: 1.85,
      color: teal,
    });
  }
  for (const root of [-3, -1, 1, 3]) {
    const offset = [-3, 1].includes(root) ? -0.43 : 0.43;
    items.push(
      dot('Rank-three quadric at λ = ' + root, [root, 0], copper, 2.35),
      label('Branch value ' + root, [root + offset, -1.3], String(root), graphite),
    );
  }
  items.push(label('Discriminant double cover', [0, 6.78], '\\eta^2=\\det(B-\\lambda A)'));
  objects.push(
    chart(
      'discriminant',
      'Discriminant double cover · η² = −2(λ²−1)(λ²−9)',
      { w: 3.48, h: 1.98, xmin: -3.85, xmax: 3.85, ymin: -6.25, ymax: 7.52 },
      items,
    ),
  );
  return { ...sceneDefaults(), axes: false, azimuth: -55, elevation: 18, objects, printWidth: 12.3 };
}

// Lift the fifteen monomials X^i Y^j of 4Δ₂ with the height function below.
// The factor of 1/2 makes the heights and slopes integral or half-integral.
const height = (x, y) => (x * x + x * y + y * y - 4 * x - 4 * y + 5) / 2;
const lifted = ([x, y]) => [x, y, height(x, y)];
const vertexKey = ([x, y]) => x + ',' + y;
const edgeKey = (a, b) => [vertexKey(a), vertexKey(b)].sort().join('/');
function triangleDual([p, q, r]) {
  const a = q[0] - p[0],
    b = q[1] - p[1],
    c = r[0] - p[0],
    d = r[1] - p[1];
  const h = height(...p),
    u = h - height(...q),
    v = h - height(...r);
  // At the dual vertex, h_p + p·x, h_q + q·x, and h_r + r·x agree.
  return [(d * u - b * v) / (a * d - b * c), (a * v - c * u) / (a * d - b * c)];
}
// Each bounded complementary region is dual to one of the three interior monomials.
const regions = new Map([
  ['1,1', { name: 'XY', ink: '#28787b' }],
  ['2,1', { name: 'X²Y', ink: '#b26842' }],
  ['1,2', { name: 'XY²', ink: '#78658b' }],
]);
function facetInk(triangle) {
  const members = triangle
    .map(vertexKey)
    .map((key) => regions.get(key)?.ink)
    .filter(Boolean);
  if (!members.length) return '#9babb4';
  const colors = members.map((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)));
  const average = [0, 1, 2].map((i) => Math.round(colors.reduce((v, c) => v + c[i], 0) / colors.length));
  return '#' + average.map((v) => v.toString(16).padStart(2, '0')).join('');
}
function rayEnd(p, direction, box) {
  const until = direction.map((delta, i) =>
    delta > 0 ? (box[1] - p[i]) / delta : delta < 0 ? (box[0] - p[i]) / delta : Infinity,
  );
  const distance = Math.min(...until);
  return p.map((x, i) => x + distance * direction[i]);
}
export function tropicalQuarticDuality() {
  const base = -1.35;
  const triangles = [];
  const lattice = [];
  for (let i = 0; i <= 4; i++)
    for (let j = 0; j <= 4 - i; j++) {
      lattice.push([i, j]);
      if (i + j < 4)
        triangles.push([
          [i, j],
          [i + 1, j],
          [i, j + 1],
        ]);
      if (i + j < 3)
        triangles.push([
          [i + 1, j],
          [i + 1, j + 1],
          [i, j + 1],
        ]);
    }
  const objects = [];
  const edges = new Map();
  for (const [index, triangle] of triangles.entries()) {
    const points = triangle.map(lifted);
    objects.push(
      object(
        'polygon',
        'facet' + index,
        'Lower facet ' + (index + 1) + ' · ' + triangle.map(vertexKey).join(' / '),
        {
          points,
          fill: facetInk(triangle),
          fillOpacity: 0.5,
          width: 0,
        },
      ),
    );
    for (const [j, a] of triangle.entries()) {
      const b = triangle[(j + 1) % 3],
        key = edgeKey(a, b);
      if (!edges.has(key)) edges.set(key, { a, b, faces: [] });
      edges.get(key).faces.push(index);
    }
  }
  // Six lift guides orient the two layers without covering the smaller facets.
  for (const [i, p] of lattice.entries()) {
    const corner = p.every((n) => n === 0 || n === 4);
    if (!corner && !regions.has(vertexKey(p))) continue;
    objects.push(
      object('segment', 'lift' + i, 'Lift of monomial (' + vertexKey(p) + ')', {
        a: [...p, base],
        b: lifted(p),
        dashed: true,
        width: 0.7,
        color: '#8f8a80',
        opacity: 0.82,
      }),
    );
  }
  const dualVertices = triangles.map(triangleDual);
  const items = [];
  for (const [key, region] of regions) {
    const boundary = triangles.flatMap((triangle, i) =>
      triangle.some((p) => vertexKey(p) === key) ? [dualVertices[i]] : [],
    );
    const center = boundary.reduce((v, p) => v.map((x, i) => x + p[i] / boundary.length), [0, 0]);
    const angle = (p) => Math.atan2(p[1] - center[1], p[0] - center[0]);
    boundary.sort((p, q) => angle(p) - angle(q));
    items.push(
      line('Bounded region dual to ' + region.name, boundary, region.ink, 0, {
        closed: true,
        fill: region.ink,
        fillOpacity: 0.2,
      }),
    );
  }
  const chartBox = [-2.34, 2.34];
  let edgeNumber = 0;
  for (const { a, b, faces } of edges.values()) {
    const internal = faces.length === 2;
    const cells = [regions.get(vertexKey(a)), regions.get(vertexKey(b))].filter(Boolean);
    const width = internal ? 0.9 : 1.35;
    objects.push(
      object('segment', 'base' + edgeNumber, 'Newton edge ' + vertexKey(a) + ' / ' + vertexKey(b), {
        a: [...a, base],
        b: [...b, base],
        color: '#8c9d94',
        width: internal ? 0.7 : 1.01,
      }),
    );
    objects.push(
      object('segment', 'ridge' + edgeNumber, 'Lifted edge ' + vertexKey(a) + ' / ' + vertexKey(b), {
        a: lifted(a),
        b: lifted(b),
        color: internal ? '#545958' : graphite,
        width,
      }),
    );
    const start = dualVertices[faces[0]];
    // The directed boundary of each triangle is positive. Its left normal
    // points along the unbounded tropical ray for the minimum convention.
    const end = internal ? dualVertices[faces[1]] : rayEnd(start, [a[1] - b[1], b[0] - a[0]], chartBox);
    items.push(
      line(
        (internal ? 'Bounded edge' : 'Ray') + ' dual to ' + vertexKey(a) + ' / ' + vertexKey(b),
        [start, end],
        cells.length === 1 ? cells[0].ink : cells.length ? graphite : '#978979',
        cells.length ? 2.15 : 1.19,
      ),
    );
    edgeNumber++;
  }
  for (const [i, p] of lattice.entries()) {
    objects.push(
      object('point', 'monomial' + i, 'Lifted monomial (' + vertexKey(p) + ')', {
        at: lifted(p),
        radius: regions.has(vertexKey(p)) ? 2.85 : 1.77,
        text: '',
        color: regions.get(vertexKey(p))?.ink ?? graphite,
      }),
    );
  }
  for (const [i, at] of dualVertices.entries())
    items.push(dot('Tropical vertex dual to facet ' + (i + 1), at, facetInk(triangles[i]), 2.52));
  objects.push(
    chart(
      'tropical',
      'Tropical quartic · min(hᵢⱼ + ix + jy)',
      {
        w: 4.36,
        h: 4.36,
        xmin: chartBox[0],
        xmax: chartBox[1],
        ymin: chartBox[0],
        ymax: chartBox[1],
      },
      items,
    ),
  );
  return {
    ...sceneDefaults(),
    axes: false,
    occlusion: 'dashed',
    azimuth: 40,
    elevation: 65,
    objects,
    printWidth: 12.3,
  };
}

export const dualityExamples = [
  [
    'Elliptic quartic and its discriminant',
    ellipticQuarticPencil,
    'Arithmetic geometry',
    'algebraic geometry intersection of two quadrics genus one degree four pencil singular rank three branch double cover jacobian elliptic normal quartic',
  ],
  [
    'Tropical quartic and its Newton subdivision',
    tropicalQuarticDuality,
    'Tropical geometry',
    'algebraic geometry smooth tropical plane quartic genus three honeycomb Newton polygon toric lower convex hull regular unimodular triangulation dual balanced graph',
  ],
].map(([title, build, subject, keywords]) => [title, () => sceneTeX(build()), '3D + 2D', subject, keywords]);
