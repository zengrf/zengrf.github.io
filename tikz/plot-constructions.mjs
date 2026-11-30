import { compileExpression } from './plot-math.mjs';

const counts = { circle: 3, arc: 3, bezier: 4, conic: 5 };
const num = (v) => Number(v.toPrecision(12)).toString();
const gcd = (a, b) => (b === 0n ? (a < 0n ? -a : a) : gcd(b, a % b));
function fraction(token) {
  const m = /^([+-]?)(\d*)(?:\.(\d+))?(?:\s*\/\s*([+-]?\d+))?$/.exec(String(token).trim());
  if (!m || !(m[2] || m[3]) || String(token).length > 40) return null;
  let d = 10n ** BigInt((m[3] || '').length) * BigInt(m[4] || 1);
  if (!d) return null;
  let n = BigInt((m[1] || '') + (m[2] || '0') + (m[3] || ''));
  const g = gcd(n, d) * (d < 0n ? -1n : 1n);
  return [n / g, d / g];
}
function determinant(matrix, exact) {
  const one = exact ? 1n : 1;
  if (matrix.length === 1) return matrix[0][0];
  return matrix[0].reduce(
    (s, a, j) =>
      s +
      (j % 2 ? -one : one) *
        a *
        determinant(
          matrix.slice(1).map((row) => row.filter((_, k) => k !== j)),
          exact,
        ),
    exact ? 0n : 0,
  );
}
function coefficients(points, originals, circle) {
  const rational = originals.map((p) => [fraction(p.x), fraction(p.y)]);
  const exact = rational.every(([x, y]) => x && y);
  const rows = points.map(({ x, y }, i) => {
    let w = 1;
    if (exact) {
      const [[a, b], [c, d]] = rational[i];
      x = a * d;
      y = c * b;
      w = b * d;
    }
    return circle ? [x * x + y * y, x * w, y * w, w * w] : [x * x, x * y, y * y, x * w, y * w, w * w];
  });
  let c = rows[0].map((_, i) => {
    const v = determinant(
      rows.map((row) => row.filter((_, j) => i !== j)),
      exact,
    );
    return i % 2 ? -v : v;
  });
  if (exact) {
    const g = c.reduce(gcd);
    if (!g) throw new Error('These points do not determine a unique curve.');
    c = c.map((v) => v / g);
    if (c.find((v) => v !== 0n) < 0n) c = c.map((v) => -v);
  }
  return { c, exact };
}
function scalar(n, d, exact) {
  if (exact) {
    const g = gcd(n, d) * (d < 0n ? -1n : 1n);
    n /= g;
    d /= g;
    if (n === 0n) return '0';
    if (n.toString().length < 7 && d.toString().length < 7)
      return d === 1n ? String(n) : '(' + n + '/' + d + ')';
  }
  return num(Number(n) / Number(d));
}
export function constructCurve(type, inputs) {
  if (!Object.hasOwn(counts, type) || !Array.isArray(inputs) || inputs.length !== counts[type])
    throw new Error('Enter ' + (counts[type] || 'the required') + ' control points.');
  const coord = (v) => (typeof v === 'number' ? v : compileExpression(String(v)).evaluate({}));
  const points = inputs.map((p) => ({ x: coord(p.x), y: coord(p.y) }));
  if (points.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y)))
    throw new Error('Coordinates must be finite real values.');
  const construction = { type, points: inputs.map((p) => ({ x: p.x, y: p.y })) };
  const base = { construction, angleUnit: 'rad' };
  if (type === 'bezier') {
    function component(key) {
      const [p, q, r, s] = inputs.map((p) => '(' + p[key] + ')');
      return '(1-t)^3*' + p + '+3*(1-t)^2*t*' + q + '+3*(1-t)*t^2*' + r + '+t^3*' + s;
    }
    return {
      ...base,
      kind: 'parametric',
      domain: [0, 1],
      xExpression: component('x'),
      yExpression: component('y'),
    };
  }
  if (points.some((p, i) => points.slice(i + 1).some((q) => p.x === q.x && p.y === q.y)))
    throw new Error('Choose distinct control points.');
  if (type === 'conic') {
    const { c, exact } = coefficients(points, inputs, false);
    const size = Math.max(...c.map((v) => Math.abs(Number(v))));
    const [a, b, d, e, f, g] = c.map((v) => Number(v) / size);
    const singular = exact
      ? 4n * c[0] * c[2] * c[5] +
          c[1] * c[3] * c[4] -
          c[0] * c[4] ** 2n -
          c[2] * c[3] ** 2n -
          c[1] ** 2n * c[5] ===
        0n
      : Math.abs(4 * a * d * g + b * e * f - a * f * f - d * e * e - b * b * g) < 1e-13;
    if (!size || singular)
      throw new Error('These points specify a degenerate conic. Move a point off the common line.');
    const terms = ['*x^2', '*x*y', '*y^2', '*x', '*y', ''];
    const expression = c
      .map((v, i) =>
        Number(v) === 0
          ? ''
          : '(' + (exact && size < 1e5 ? String(v) : num(Number(v) / size)) + ')' + terms[i],
      )
      .filter(Boolean)
      .join('+');
    return { ...base, kind: 'implicit', expression };
  }
  const {
    c: [a, b, c, d],
    exact,
  } = coefficients(points, inputs, true);
  const dx = points[1].x - points[0].x,
    dy = points[1].y - points[0].y;
  const ex = points[2].x - points[0].x,
    ey = points[2].y - points[0].y;
  if (!a || Math.abs(dx * ey - dy * ex) <= 1e-13 * Math.hypot(dx, dy) * Math.hypot(ex, ey))
    throw new Error('Collinear points do not determine a circle.');
  const two = exact ? 2n : 2,
    four = exact ? 4n : 4;
  const cx = scalar(-b, two * a, exact),
    cy = scalar(-c, two * a, exact);
  const radius = 'sqrt(' + scalar(b * b + c * c - four * a * d, four * a * a, exact) + ')';
  let angle = 't',
    domain = [0, 2 * Math.PI];
  if (type === 'arc') {
    const tau = 2 * Math.PI,
      ox = -Number(b) / (2 * Number(a)),
      oy = -Number(c) / (2 * Number(a));
    const [start, through, end] = points.map((p) => Math.atan2(p.y - oy, p.x - ox));
    const positive = (angle) => (angle + tau) % tau;
    const extent = positive(end - start),
      sweep = positive(through - start) <= extent ? extent : extent - tau;
    angle = '(' + num(start) + '+(' + num(sweep) + ')*t)';
    domain = [0, 1];
  }
  return {
    ...base,
    kind: 'parametric',
    domain,
    xExpression: cx + '+' + radius + '*cos(' + angle + ')',
    yExpression: cy + '+' + radius + '*sin(' + angle + ')',
  };
}
