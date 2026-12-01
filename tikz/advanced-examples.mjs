// Worked figures use explicit coordinates or editable native PGFPlots and tikz-cd.
import { e8Projection } from './coxeter-plane.mjs';
import { newAxis, writePlot } from './plot-model.mjs';

const tau = 2 * Math.PI;
const ink = 'black!83',
  teal = 'teal!83!black',
  copper = 'orange!70!black',
  wine = 'purple!72!black',
  blue = 'blue!52!black',
  light = 'black!27';
const n = (value) => String(Number(value.toFixed(5)));
const at = ([x, y]) => '(' + n(x) + ',' + n(y) + ')';
const samples = (a, b, count, fn) =>
  Array.from({ length: count + 1 }, (_, i) => fn(a + ((b - a) * i) / count));
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const line = (points, color = ink, weight = 0.65, extra = '') =>
  '\\draw[draw=' +
  color +
  ', line width=' +
  weight +
  'pt' +
  (extra ? ', ' + extra : '') +
  '] ' +
  points.map(at).join(' -- ') +
  ';';
const area = (points, fill) => '\\fill[fill=' + fill + '] ' + points.map(at).join(' -- ') + ' -- cycle;';
const circle = (p, r, color = ink, weight = 0.65, fill) =>
  '\\draw[draw=' +
  color +
  ', line width=' +
  weight +
  'pt' +
  (fill ? ', fill=' + fill : '') +
  '] ' +
  at(p) +
  ' circle (' +
  n(r) +
  ');';
const label = (p, value, color = ink) => '\\node[text=' + color + '] at ' + at(p) + ' {$' + value + '$};';
const dot = (p, r = 0.047, color = ink) => '\\fill[fill=' + color + '] ' + at(p) + ' circle (' + n(r) + ');';
const picture = (comment, commands) =>
  '% ' +
  comment +
  '\n\\begin{tikzpicture}\n' +
  commands.map((c) => '  ' + c).join('\n') +
  '\n\\end{tikzpicture}\n';

function packing() {
  // Oriented bends and bend-centers of the enclosing unit circle and its three inner neighbors.
  const seed = [
    [-1, 0, 0],
    [2, -1, 0],
    [2, 1, 0],
    [3, 0, 2],
  ];
  const circles = new Map();
  function visit(q, last, depth) {
    for (const [b, bx, by] of q) circles.set([b, bx, by].join(','), { b, bx, by });
    for (let k = 0; k < 4; k++) {
      if (k === last || depth === 6) continue;
      const next = q[k].map((v, i) => 2 * q.reduce((s, c, j) => s + (j === k ? 0 : c[i]), 0) - v);
      if (next[0] > 84) continue;
      const children = q.slice();
      children[k] = next;
      visit(children, k, depth + 1);
    }
  }
  visit(seed, -1, 0);
  const scale = 3.3,
    out = [];
  for (const { b, bx, by } of [...circles.values()].sort((a, b) => a.b - b.b)) {
    const p = [(scale * bx) / b, (scale * by) / b];
    const color = b < 0 ? ink : b <= 3 ? teal : b <= 11 ? copper : b <= 27 ? blue : 'teal!68!black';
    out.push(circle(p, scale / Math.abs(b), color, b < 0 ? 1.25 : b <= 3 ? 0.9 : b <= 27 ? 0.55 : 0.37));
    if (b > 0 && b <= 11) out.push(label(p, b, color));
  }
  return picture(
    'Integral Apollonian gasket. Labels are bends in the normalization with outer radius 1.',
    out,
  );
}

function intersection(a, b, c, d) {
  const u = [b[0] - a[0], b[1] - a[1]],
    v = [d[0] - c[0], d[1] - c[1]];
  const det = (p, q) => p[0] * q[1] - p[1] * q[0];
  const t = det([c[0] - a[0], c[1] - a[1]], v) / det(u, v);
  return [a[0] + t * u[0], a[1] + t * u[1]];
}
function pappus() {
  const top = [
      [-3.3, 1.7],
      [-0.8, 1.7],
      [3.4, 1.7],
    ],
    base = [
      [-2.7, -1.63],
      [0.95, -1.265],
      [3.3, -1.03],
    ];
  const colors = [teal, copper, blue],
    out = [];
  for (const row of [top, base])
    out.push(line([lerp(row[0], row[2], -0.08), lerp(row[0], row[2], 1.08)], ink, 0.9));
  const centers = [
    [0, 1],
    [0, 2],
    [1, 2],
  ].map(([a, b], i) => {
    out.push(line([top[a], base[b]], colors[i], 0.7), line([top[b], base[a]], colors[i], 0.7));
    return intersection(top[a], base[b], top[b], base[a]);
  });
  out.push(line([lerp(centers[0], centers[2], -0.34), lerp(centers[0], centers[2], 1.34)], wine, 1.12));
  for (let i = 0; i < 3; i++) {
    out.push(
      dot(top[i]),
      dot(base[i]),
      label([top[i][0], top[i][1] + 0.29], 'ABC'[i]),
      label([base[i][0], base[i][1] - 0.28], 'ABC'[i] + "'"),
    );
    out.push(
      circle(centers[i], 0.069, wine, 0.9, 'white'),
      label([centers[i][0] + 0.11, centers[i][1] + 0.23], 'PQR'[i], wine),
    );
  }
  return picture("Pappus's theorem: P=AB' intersect A'B, Q=AC' intersect A'C, R=BC' intersect B'C.", out);
}

function booleanLattice() {
  const order = [[0], [1, 2, 4, 8], [3, 5, 6, 9, 10, 12], [7, 11, 13, 14], [15]],
    pos = new Map(),
    colors = [teal, copper, blue, wine],
    out = [];
  order.forEach((row, rank) =>
    row.forEach((mask, i) => pos.set(mask, [(i - (row.length - 1) / 2) * 1.42, rank * 1.18])),
  );
  for (const [mask, p] of pos)
    for (let k = 0; k < 4; k++)
      if (!(mask & (1 << k))) {
        const q = pos.get(mask | (1 << k));
        out.push(line([lerp(p, q, 0.17), lerp(p, q, 0.83)], colors[k], 0.55));
      }
  for (const [mask, p] of pos) {
    const elements = [1, 2, 3, 4].filter((k) => mask & (1 << (k - 1))).join(',');
    out.push(label(p, elements ? '\\{' + elements + '\\}' : '\\varnothing'));
  }
  return picture('Boolean lattice B4. A cover adds one element; its color identifies that element.', out);
}

function nineLemma() {
  return String.raw`% Rows and columns are exact for U contained in V contained in W.
\begin{tikzcd}[column sep=1.8em,row sep=1.6em]
  & 0 \arrow[d] & 0 \arrow[d] & 0 \arrow[d] & \\
  0 \arrow[r] & U \arrow[r,hook] \arrow[d,equal] & V \arrow[r,two heads] \arrow[d,hook] & V/U \arrow[r] \arrow[d,hook] & 0 \\
  0 \arrow[r] & U \arrow[r,hook] \arrow[d] & W \arrow[r,two heads] \arrow[d,two heads] & W/U \arrow[r] \arrow[d,two heads] & 0 \\
  0 \arrow[r] & 0 \arrow[r] \arrow[d] & W/V \arrow[r,"\sim"] \arrow[d] & W/V \arrow[r] \arrow[d] & 0 \\
  & 0 & 0 & 0 &
\end{tikzcd}`;
}

function cayley() {
  const out = [],
    image = ([x, y]) => [2.65 + 1.74 * x, 1.74 * y];
  // w=(z-i)/(z+i); the input diagram uses the same unit scale on both axes.
  const domain = ([x, y]) => [-2.55 + 0.59 * x, -1.15 + 0.59 * y];
  const map = ([x, y]) => {
    const d = x * x + (y + 1) ** 2;
    return [(x * x + y * y - 1) / d, (-2 * x) / d];
  };
  const vlines = [-3, -2, -1, -0.5, 0, 0.5, 1, 2, 3],
    hlines = [0, 0.25, 0.5, 1, 1.5, 2, 3, 4];
  out.push(circle(image([0, 0]), 1.74, ink, 0.92));
  for (const x of vlines) {
    const ls = samples(0, 4, 44, (y) => [x, y]),
      weight = x === 0 ? 0.84 : 0.53;
    out.push(
      line([domain(ls[0]), domain(ls.at(-1))], teal, weight),
      line(
        ls.map((p) => image(map(p))),
        teal,
        weight,
      ),
    );
  }
  for (const y of hlines) {
    const ls = samples(-3, 3, 70, (x) => [x, y]),
      color = y === 0 ? ink : copper,
      weight = y === 0 ? 0.9 : 0.55;
    out.push(
      line([domain(ls[0]), domain(ls.at(-1))], color, weight),
      line(
        ls.map((p) => image(map(p))),
        color,
        weight,
      ),
    );
  }
  out.push(
    dot(domain([0, 1])),
    label(lerp(domain([0, 1]), domain([1, 2]), 0.28), 'i'),
    dot(image([0, 0])),
    label(image([0.11, 0.11]), '0'),
    dot(image([1, 0])),
    label(image([1.12, 0]), '1'),
    line(
      [
        [-0.43, 0],
        [0.43, 0],
      ],
      ink,
      0.9,
      '->',
    ),
    label([-2.55, -2.08], 'z\\in\\mathbb{H}'),
    label([2.65, -2.08], 'w=(z-i)/(z+i)'),
  );
  return picture('Cayley transform of the Cartesian grid, -3 <= Re(z) <= 3 and 0 <= Im(z) <= 4.', out);
}

function styledPlot(axis, options) {
  // Typography and line weights are ordinary PGFPlots keys. The native source
  // beside the visual editor retains these settings when the equation changes.
  return writePlot('', { axes: [axis] }).replace(
    '\\begin{axis}[',
    '\\begin{axis}[' +
      options +
      ',every axis plot/.append style={line width=.76pt},major grid style={draw=black!18},',
  );
}

function gibbs() {
  const pi = Math.PI,
    curves = [];
  for (const [k, color] of [
    [1, 'brown'],
    [5, 'blue'],
    [15, 'teal'],
  ]) {
    const terms = Array.from({ length: (k + 1) / 2 }, (_, j) => {
      const m = 2 * j + 1;
      return 'sin(' + m + '*x)/' + m;
    });
    curves.push({
      id: 'harmonic-' + k,
      kind: 'function',
      expression: '4/pi*(' + terms.join('+') + ')',
      domain: [-pi, pi],
      angleUnit: 'rad',
      samples: 211,
      label: '$S_{' + k + '}$',
      color,
    });
  }
  // PGFPlots assigns the three legend entries to the first three series.
  for (const [id, y, domain] of [
    ['negative', -1, [-pi, 0]],
    ['positive', 1, [0, pi]],
  ])
    curves.push({
      id,
      kind: 'function',
      expression: String(y),
      domain,
      color: 'black',
      dashed: true,
      samples: 2,
    });
  const axis = newAxis({
    id: 'gibbs',
    name: 'Fourier partial sums',
    curves,
    config: {
      xmin: -3.3,
      xmax: 3.3,
      ymin: -1.56,
      ymax: 1.56,
      width: 9,
      height: 5.2,
      xlabel: '$x$',
      ylabel: '$S_N$',
      xtick: '-3.14159,-1.5708,0,1.5708,3.14159',
      xticklabels: '$-\\pi$,$-\\pi/2$,$0$,$\\pi/2$,$\\pi$',
      grid: 'major',
    },
  });
  return styledPlot(axis, 'legend columns=3,legend style={at={(0.5,1.03)},anchor=south,draw=none}');
}

function phasePortrait() {
  // H = p²/2 + 1 - cos q. Use a sine-squared sampling coordinate at turning points.
  const out = [],
    X = (q) => q * 1.23,
    Y = (p) => p * 0.87;
  for (let i = -9; i <= 9; i++)
    for (let j = -5; j <= 5; j++) {
      const q = (i * Math.PI) / 9,
        p = j * 0.46,
        vx = 1.23 * p,
        vy = -0.87 * Math.sin(q),
        m = Math.hypot(vx, vy);
      if (m < 0.12) continue;
      const a = [X(q) - (0.083 * vx) / m, Y(p) - (0.083 * vy) / m],
        b = [X(q) + (0.083 * vx) / m, Y(p) + (0.083 * vy) / m];
      out.push(line([a, b], 'black!30', 0.29, '->'));
    }
  for (const h of [0.16, 0.5, 1, 1.55, 2, 2.42, 3]) {
    const bound = h >= 2 ? Math.PI : Math.acos(1 - h);
    for (const sign of [-1, 1]) {
      const coords = samples(-Math.PI / 2, Math.PI / 2, 72, (t) => {
        const q = bound * Math.sin(t),
          p = sign * Math.sqrt(Math.max(0, 2 * (h - 1 + Math.cos(q))));
        return [X(q), Y(p)];
      });
      out.push(line(coords, h === 2 ? wine : h < 2 ? teal : copper, h === 2 ? 1.18 : 0.65));
    }
  }
  out.push(
    line(
      [
        [X(-Math.PI) - 0.1, 0],
        [X(Math.PI) + 0.3, 0],
      ],
      ink,
      0.47,
      '->',
    ),
    line(
      [
        [0, Y(-2.52)],
        [0, Y(2.6)],
      ],
      ink,
      0.47,
      '->',
    ),
  );
  for (const q of [-Math.PI, 0, Math.PI])
    out.push(circle([X(q), 0], 0.062, q === 0 ? teal : wine, 0.8, q === 0 ? teal : 'white'));
  out.push(
    label([X(-Math.PI), -0.25], '-\\pi'),
    label([X(Math.PI), -0.25], '\\pi'),
    label([X(Math.PI) + 0.37, -0.17], 'q'),
    label([0.17, Y(2.6)], 'p'),
  );
  return picture('Pendulum Hamiltonian H=p^2/2+1-cos(q). The highlighted separatrix has H=2.', out);
}

function simplex() {
  const height = 3 * Math.sqrt(3),
    left = [-3, 0],
    right = [3, 0],
    top = [0, height],
    project = ([x, y, z]) => [x * left[0] + y * right[0], z * height],
    out = [];
  for (let i = 1; i < 10; i++) {
    const t = i / 10;
    for (let k = 0; k < 3; k++) {
      const a = [0, 0, 0],
        b = [0, 0, 0];
      a[k] = b[k] = t;
      a[(k + 1) % 3] = 1 - t;
      b[(k + 2) % 3] = 1 - t;
      out.push(line([project(a), project(b)], i === 5 ? 'black!38' : 'black!21', i === 5 ? 0.48 : 0.27));
    }
  }
  function endpoint(c, lo, hi, rising) {
    for (let k = 0; k < 52; k++) {
      const m = (lo + hi) / 2;
      if ((m * (1 - m) ** 2) / 4 < c === rising) lo = m;
      else hi = m;
    }
    return (lo + hi) / 2;
  }
  const levels = [
    [0.003, 'teal!65!white'],
    [0.009, 'teal!83!white'],
    [0.017, teal],
    [0.025, copper],
    [0.032, wine],
    [0.0355, blue],
  ];
  for (const [c, color] of levels) {
    const lo = endpoint(c, 0, 1 / 3, true),
      hi = endpoint(c, 1 / 3, 1, false);
    const branch = (sign) =>
      samples(0, Math.PI, 70, (t) => {
        const x = lo + ((hi - lo) * (1 - Math.cos(t))) / 2,
          d = Math.sqrt(Math.max(0, (1 - x) ** 2 - (4 * c) / x));
        return project([x, (1 - x + sign * d) / 2, (1 - x - sign * d) / 2]);
      });
    out.push(line([...branch(1), ...branch(-1).reverse()], color, 0.9));
  }
  out.push(
    line([left, right, top, left], ink, 1),
    dot(project([1 / 3, 1 / 3, 1 / 3]), 0.058, wine),
    label([left[0] - 0.07, -0.28], '(1,0,0)'),
    label([right[0] + 0.07, -0.28], '(0,1,0)'),
    label([0, height + 0.29], '(0,0,1)'),
  );
  out.push(label([2.54, 4.32], '120xyz'));
  levels.forEach(([c, color], i) => {
    const y = 3.92 - 0.36 * i;
    out.push(
      line(
        [
          [2.13, y],
          [2.47, y],
        ],
        color,
        1,
      ),
      label([2.82, y], n(120 * c)),
    );
  });
  return picture(
    'Dirichlet(2,2,2) density 120xyz, in barycentric coordinates. Curves are exact product levels.',
    out,
  );
}

function hyperbolic() {
  const r = 3.2,
    base = [0, 1, 2].map((j) => [
      Math.cos((tau * j) / 3 + Math.PI / 2),
      Math.sin((tau * j) / 3 + Math.PI / 2),
    ]),
    out = [];
  // In the Poincare disk each edge lies on a circle orthogonal to the boundary.
  function geodesic(a, b) {
    const det = a[0] * b[1] - a[1] * b[0];
    if (Math.abs(det) < 1e-9) return null;
    const center = [(b[1] - a[1]) / det, (a[0] - b[0]) / det];
    return { center, radius: Math.hypot(a[0] - center[0], a[1] - center[1]) };
  }
  function reflect(a, b, c) {
    const g = geodesic(a, b);
    if (!g) {
      const proj = c[0] * a[0] + c[1] * a[1];
      return [2 * proj * a[0] - c[0], 2 * proj * a[1] - c[1]];
    }
    const [x, y] = g.center,
      dx = c[0] - x,
      dy = c[1] - y,
      t = g.radius ** 2 / (dx * dx + dy * dy);
    return [x + t * dx, y + t * dy];
  }
  function arc(a, b) {
    const g = geodesic(a, b);
    if (!g) return [a, b];
    const [x, y] = g.center,
      start = Math.atan2(a[1] - y, a[0] - x),
      end = Math.atan2(b[1] - y, b[0] - x);
    let sweep = end - start;
    if (sweep > Math.PI) sweep -= tau;
    if (sweep < -Math.PI) sweep += tau;
    return samples(0, 1, Math.max(5, Math.ceil(Math.abs(sweep) * 18 * Math.sqrt(g.radius))), (u) => [
      x + g.radius * Math.cos(start + sweep * u),
      y + g.radius * Math.sin(start + sweep * u),
    ]);
  }
  const scale = (path) => path.map(([x, y]) => [r * x, r * y]);
  const central = [
    ...arc(base[0], base[1]),
    ...arc(base[1], base[2]).slice(1),
    ...arc(base[2], base[0]).slice(1),
  ];
  out.push(area(scale(central), 'teal!12!white'));
  function extend(a, b, c, level) {
    if (level > 4) return;
    const d = reflect(a, b, c),
      color = level === 1 ? copper : level === 2 ? blue : teal;
    for (const [p, q] of [
      [a, d],
      [d, b],
    ])
      out.push(line(scale(arc(p, q)), color, level === 1 ? 0.8 : level === 2 ? 0.55 : 0.35));
    extend(a, d, b, level + 1);
    extend(d, b, a, level + 1);
  }
  for (let i = 0; i < 3; i++) extend(base[i], base[(i + 1) % 3], base[(i + 2) % 3], 1);
  for (let i = 0; i < 3; i++) out.push(line(scale(arc(base[i], base[(i + 1) % 3])), teal, 1));
  out.push(circle([0, 0], r, ink, 1.04));
  return picture('Four reflection generations of a regular ideal triangle in the Poincare disk.', out);
}

function groupLaw() {
  // For y²=x³-4x+1, the line y=x+1 meets at x=-2,0,3.
  const rootAngle = Math.acos(-1 / (2 * (4 / 3) ** 1.5)) / 3;
  const roots = [0, 1, 2]
    .map((k) => 2 * Math.sqrt(4 / 3) * Math.cos(rootAngle - (k * tau) / 3))
    .sort((a, b) => a - b);
  const curves = [];
  for (const [id, domain] of [
    ['oval', roots.slice(0, 2)],
    ['arm', [roots[2], 3.35]],
  ])
    for (const sign of [1, -1])
      curves.push({
        id: id + (sign > 0 ? 'top' : 'bottom'),
        kind: 'function',
        angleUnit: 'rad',
        expression: (sign < 0 ? '-' : '') + 'sqrt(max(0,x^3-4*x+1))',
        domain,
        samples: 131,
        color: 'teal',
      });
  curves.push(
    { id: 'secant', kind: 'function', expression: 'x+1', domain: [-2.37, 3.22], color: 'brown' },
    {
      id: 'reflection',
      kind: 'data',
      points: [
        { x: 3, y: -4 },
        { x: 3, y: 4 },
      ],
      color: 'purple',
      dashed: true,
    },
  );
  const marks = [
    [-2, -1, 'P', -13, -9],
    [0, 1, 'Q', 3, 6],
    [3, 4, 'R', 3, 3],
    [3, -4, 'P+Q', -28, -11],
  ].map(([x, y, text, dxPt, dyPt], i) => ({
    id: 'mark' + i,
    kind: 'point',
    anchor: { mode: 'xy', x: String(x), y: String(y) },
    text: '$' + text + '$',
    dxPt,
    dyPt,
    color: 'black',
  }));
  const axis = newAxis({
    id: 'elliptic-law',
    name: 'Secant addition',
    curves,
    marks,
    config: {
      xmin: -2.6,
      xmax: 3.6,
      ymin: -5.35,
      ymax: 5.35,
      width: 8.8,
      height: 6.3,
      xlabel: '$x$',
      ylabel: '$y$',
      grid: 'major',
    },
  });
  return styledPlot(axis, String.raw`title={$y^2=x^3-4x+1$}`);
}

function subdivision() {
  const original = [
      [-3, 0],
      [3, 0],
      [-0.8, 4.15],
    ],
    out = [],
    sides = [teal, copper, blue];
  const centroid = ([a, b, c]) => [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3];
  function children(tri) {
    const center = centroid(tri),
      answer = [];
    for (let i = 0; i < 3; i++) {
      const a = tri[i],
        b = tri[(i + 1) % 3],
        m = lerp(a, b, 0.5);
      answer.push([a, m, center], [m, b, center]);
    }
    return answer;
  }
  const first = children(original),
    second = first.flatMap(children);
  for (let k = 0; k < second.length; k++)
    out.push(area(second[k], sides[Math.floor(k / 12)].split('!')[0] + '!' + (k % 2 ? 9 : 23) + '!white'));
  // Shared edges are drawn once so their weights are uniform.
  function edges(triangles, color, width) {
    const seen = new Set();
    for (const t of triangles)
      for (let i = 0; i < 3; i++) {
        const a = t[i],
          b = t[(i + 1) % 3],
          id = [at(a), at(b)].sort().join('/');
        if (seen.has(id)) continue;
        seen.add(id);
        out.push(line([a, b], color, width));
      }
  }
  edges(second, 'black!54', 0.36);
  edges(first, 'black!72', 0.72);
  edges([original], ink, 1.12);
  for (const p of original) out.push(dot(p, 0.06, ink));
  for (const t of first) out.push(dot(centroid(t), 0.037, teal));
  out.push(
    dot(centroid(original), 0.065, wine),
    label([-3.18, -0.18], 'v_0'),
    label([3.18, -0.18], 'v_1'),
    label([-0.8, 4.44], 'v_2'),
  );
  return picture(
    'Second barycentric subdivision of a 2-simplex. Its six maximal flags subdivide into 36 triangles.',
    out,
  );
}

function singularValues() {
  const u = 0.57,
    v = -0.38,
    s1 = 1.57,
    s2 = 0.63,
    scale = 1.45,
    out = [];
  const rotate = ([x, y], a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
  const A = (p) => {
    const [x, y] = rotate(p, -v);
    return rotate([s1 * x, s2 * y], u);
  };
  const left = ([x, y]) => [-2.7 + scale * x, scale * y],
    right = (p) => {
      const [x, y] = A(p);
      return [2.6 + scale * x, scale * y];
    };
  for (const panel of [left, right]) {
    for (let i = -3; i <= 3; i++) {
      const t = i / 4,
        h = Math.sqrt(1 - t * t);
      out.push(
        line([panel([t, -h]), panel([t, h])], 'teal!40!white', 0.38),
        line([panel([-h, t]), panel([h, t])], 'orange!52!white', 0.38),
      );
    }
    out.push(
      line(
        samples(0, tau, 90, (a) => panel([Math.cos(a), Math.sin(a)])),
        ink,
        1,
      ),
    );
    for (const [k, color] of [
      [0, teal],
      [1, copper],
    ]) {
      const p = rotate(k === 0 ? [1, 0] : [0, 1], v),
        q = panel(p);
      out.push(line([panel([0, 0]), q], color, 1.12, '->'));
      const x = q[0] - panel([0, 0])[0],
        y = q[1] - panel([0, 0])[1],
        norm = Math.hypot(x, y);
      out.push(
        label(
          [q[0] + (0.38 * x) / norm, q[1] + (0.35 * y) / norm],
          (panel === left ? 'v_' : '\\sigma_' + (k + 1) + ' u_') + (k + 1),
          color,
        ),
      );
    }
  }
  out.push(
    line(
      [
        [-0.75, 0],
        [0.2, 0],
      ],
      ink,
      0.85,
      '->',
    ),
    label([-0.26, 0.22], 'A'),
    label([-2.7, -1.95], 'B_2'),
    label([2.6, -1.95], 'A(B_2)'),
  );
  return picture(
    'A=R(0.57) diag(1.57,0.63) R(-0.38)^T. Colored vectors show the right and scaled left singular vectors.',
    out,
  );
}

function coxeterPlane() {
  const { points, radii, rings, edges } = e8Projection(),
    scale = 4.0 / radii.at(-1);
  const xy = points.map((p) => p.map((x) => scale * x));
  const colors = [
    'teal!83!black',
    'teal!85!black',
    'blue!50!black',
    'blue!60!black',
    'purple!67!black',
    'purple!71!black',
    'orange!71!black',
    'orange!67!black',
  ];
  const out = [];
  for (const r of radii) out.push(circle([0, 0], scale * r, 'black!17', 0.22));
  for (const [i, j] of edges) {
    const ring = Math.max(rings[i], rings[j]);
    out.push(line([xy[i], xy[j]], colors[ring], 0.26));
  }
  points.forEach((_, i) => out.push(dot(xy[i], 0.024, colors[rings[i]])));
  return picture(
    'E8 Coxeter plane, 240 roots on eight orbits of order 30. The 840 displayed edges are precisely the nearest-neighbor pairs whose difference root projects to the innermost ring.',
    out,
  );
}

export const advancedExamples = [
  [
    'E8 Coxeter plane',
    coxeterPlane,
    'Lie theory',
    'Lie algebra representation theory root system Weyl group exceptional lattice Gosset polytope symmetry Coxeter projection',
  ],
  [
    'Integral Apollonian packing',
    packing,
    'Geometry',
    'circle packing Descartes bends tangencies number theory',
  ],
  ['Pappus configuration', pappus, 'Geometry', 'projective incidence collinearity theorem cross lines'],
  [
    'Ideal triangle tessellation',
    hyperbolic,
    'Geometry',
    'hyperbolic Poincare disk orthogonal geodesics reflections',
  ],
  [
    'Elliptic curve addition',
    groupLaw,
    'Algebraic geometry',
    'group law cubic chord secant reflection rational points',
  ],
  [
    'Subquotient nine lemma',
    nineLemma,
    'Homological algebra',
    '3x3 commutative diagram exact rows columns modules quotient',
  ],
  [
    'Boolean lattice B4',
    booleanLattice,
    'Combinatorics',
    'Hasse poset order subsets ranks four Boolean algebra',
  ],
  [
    'Second barycentric subdivision',
    subdivision,
    'Topology',
    'simplicial complex simplex flags triangulation homology',
  ],
  [
    'Cayley conformal grid',
    cayley,
    'Complex analysis',
    'upper half plane disk Mobius harmonic conformal mapping',
  ],
  ['Gibbs phenomenon', gibbs, 'Analysis', 'Fourier series square wave partial sums harmonic oscillation'],
  [
    'Pendulum separatrix',
    phasePortrait,
    'Dynamics',
    'Hamiltonian energy phase portrait trajectories saddle vector field',
  ],
  [
    'Dirichlet simplex contours',
    simplex,
    'Probability',
    'density barycentric triangle ternary level sets statistics',
  ],
  [
    'Singular value geometry',
    singularValues,
    'Linear algebra',
    'SVD ellipse singular vectors unit disk transformations',
  ],
];
