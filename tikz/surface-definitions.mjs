import { compileExpression, expressionParts } from './plot-math.mjs';

const tau = 2 * Math.PI;
const records = new Map();
const size = (key, label, value) => ({ key, label, value, min: 0.1, max: 8, step: 0.05 });
const extent = (value = 1, label = 'Parameter extent') => ({
  key: 'extent',
  label,
  value,
  min: 0.2,
  max: 2.5,
  step: 0.05,
});
const domain = (key, label, value) => ({ key, label, value, min: -100, max: 100, step: 0.1 });
const scales = (a, b, c) => [size('a', 'X scale a', a), size('b', 'Y scale b', b), size('c', 'Z scale c', c)];
const linear = (t) => 2 * t - 1;
const spin = (theta, r, z, p) => [p.a * r * Math.cos(theta), p.b * r * Math.sin(theta), p.c * z];
function define(id, label, equation, keywords, controls, point, options = {}) {
  records.set(id, { id, label, equation, keywords, controls, point, ...options });
}
define(
  'ellipsoid',
  'Ellipsoid',
  '(x/a)² + (y/b)² + (z/c)² = 1',
  'sphere spherical ellipsoidal bounded closed quadric globe polar latitude longitude',
  scales(2.2, 1.65, 1.5),
  (p, u, v) => spin(tau * u, Math.sin(Math.PI * v), -Math.cos(Math.PI * v), p),
  { wrapU: true },
);
define(
  'one-sheet-hyperboloid',
  'One-sheet hyperboloid',
  '(x/a)² + (y/b)² − (z/c)² = 1',
  'hyperbolic one sheet doubly ruled quadric waist',
  [...scales(1.15, 1.15, 1.6), extent(1.2, 'Vertical extent |z| / c')],
  (p, u, v) => {
    const z = p.extent * linear(v);
    return spin(tau * u, Math.hypot(1, z), z, p);
  },
  { wrapU: true },
);
define(
  'two-sheet-hyperboloid',
  'Two-sheet hyperboloid',
  '(z/c)² − (x/a)² − (y/b)² = 1',
  'hyperbolic two sheet disconnected quadric',
  [...scales(1.2, 1.2, 1), extent(1.35, 'Radial extent')],
  (p, u, v, part) => {
    const r = p.extent * v;
    return spin(tau * u, r, (part === 0 ? 1 : -1) * Math.hypot(1, r), p);
  },
  { wrapU: true, patches: 2 },
);
define(
  'elliptic-paraboloid',
  'Elliptic paraboloid',
  'z/c = (x/a)² + (y/b)²',
  'parabolic bowl quadric convex level sets',
  [...scales(1.65, 1.45, 1.75), extent(1.15, 'Radial extent')],
  (p, u, v) => {
    const r = p.extent * v;
    return spin(tau * u, r, r * r, p);
  },
  { wrapU: true },
);
define(
  'hyperbolic-paraboloid',
  'Hyperbolic paraboloid',
  'z/c = (x/a)² − (y/b)²',
  'saddle quadric doubly ruled hyperbolic parabolic critical point',
  [...scales(1.8, 1.8, 1.15), extent(1, 'Domain half-width')],
  (p, u, v) => {
    const x = p.extent * linear(u),
      y = p.extent * linear(v);
    return [p.a * x, p.b * y, p.c * (x * x - y * y)];
  },
);
define(
  'elliptic-cone',
  'Elliptic cone',
  '(x/a)² + (y/b)² = (z/c)²',
  'double quadratic light cone singular vertex polar quadric',
  [...scales(1.35, 1.35, 1.5), extent(1.1, 'Radial extent')],
  (p, u, v, part) => {
    const r = p.extent * v;
    return spin(tau * u, r, part === 0 ? r : -r, p);
  },
  { wrapU: true, patches: 2 },
);
define(
  'elliptic-cylinder',
  'Elliptic cylinder',
  '(x/a)² + (y/b)² = 1',
  'circular cylinder tube quadric extrusion',
  scales(1.4, 1.2, 1.65),
  (p, u, v) => spin(tau * u, 1, linear(v), p),
  { wrapU: true },
);
define(
  'hyperbolic-cylinder',
  'Hyperbolic cylinder',
  '(x/a)² − (y/b)² = 1',
  'quadric extrusion hyperbola disconnected cylinder',
  [...scales(1, 1.2, 1.25), extent(1.45, 'Horizontal extent |y| / b')],
  (p, u, v, part) => {
    const y = p.extent * linear(u);
    return [p.a * (part === 0 ? 1 : -1) * Math.hypot(1, y), p.b * y, p.c * linear(v)];
  },
  { patches: 2 },
);
define(
  'parabolic-cylinder',
  'Parabolic cylinder',
  'z/c = (x/a)²',
  'quadric trough extrusion parabola cylinder',
  [...scales(1.5, 1.35, 1.5), extent(1.1, 'Horizontal extent |x| / a')],
  (p, u, v) => {
    const x = p.extent * linear(u);
    return [p.a * x, p.b * linear(v), p.c * x * x];
  },
);
define(
  'torus',
  'Torus',
  '((√(x² + y²) − a)/b)² + (z/c)² = 1',
  'ring doughnut topology revolution toroidal surface',
  [size('a', 'Major radius a', 1.7), size('b', 'Tube radius b', 0.63), size('c', 'Tube height c', 0.63)],
  (p, u, v) => {
    const r = p.a + p.b * Math.cos(tau * v);
    return [r * Math.cos(tau * u), r * Math.sin(tau * u), p.c * Math.sin(tau * v)];
  },
  { wrapU: true, wrapV: true },
);
define(
  'catenoid',
  'Catenoid',
  'x² + y² = a² cosh²(z/a)',
  'minimal surface revolution catenary soap film',
  [size('a', 'Neck radius a', 1), extent(1.1, 'Vertical extent |z| / a')],
  (p, u, v) => {
    const t = p.extent * linear(v),
      r = p.a * Math.cosh(t);
    return [r * Math.cos(tau * u), r * Math.sin(tau * u), p.a * t];
  },
  { wrapU: true },
);
define(
  'helicoid',
  'Helicoid',
  '(r cos t, r sin t, b t / 2π)',
  'minimal ruled surface spiral ramp screw differential geometry',
  [size('a', 'Radial extent |r|', 1.65), size('b', 'Rise per turn b', 1.6), extent(1.25, 'Turns')],
  (p, u, v) => {
    const r = p.a * linear(u),
      t = tau * p.extent * (v - 0.5);
    return [r * Math.cos(t), r * Math.sin(t), (p.b * t) / tau];
  },
);
define(
  'mobius',
  'Möbius band',
  '((a + s cos(t/2)) cos t, (a + s cos(t/2)) sin t, s sin(t/2))',
  'mobius moebius topology strip nonorientable one-sided band',
  [size('a', 'Center radius a', 1.75), size('b', 'Half-width |s|', 0.62)],
  (p, u, v) => {
    const t = tau * u,
      s = p.b * linear(v),
      r = p.a + s * Math.cos(t / 2);
    return [r * Math.cos(t), r * Math.sin(t), s * Math.sin(t / 2)];
  },
  { wrapU: true },
);
define(
  'enneper',
  'Enneper surface',
  'a (u − u³/3 + uv², v − v³/3 + vu², u² − v²)',
  'minimal saddle Enneper differential geometry immersion',
  [size('a', 'Scale a', 1.15), extent(1.05, 'Parameter half-width')],
  (p, u, v) => {
    const x = p.extent * linear(u),
      y = p.extent * linear(v);
    return [p.a * (x - x ** 3 / 3 + x * y * y), p.a * (y - y ** 3 / 3 + y * x * x), p.a * (x * x - y * y)];
  },
);
define(
  'custom-graph',
  'Function graph',
  'z = f(x,y)',
  'custom explicit function graph heightfield scalar field calculus x y',
  [
    domain('xmin', 'Minimum x', -2),
    domain('xmax', 'Maximum x', 2),
    domain('ymin', 'Minimum y', -2),
    domain('ymax', 'Maximum y', 2),
    domain('zmin', 'Minimum visible z', -2.5),
    domain('zmax', 'Maximum visible z', 2.5),
  ],
  null,
);

export const surfacePresets = Array.from(records.values(), ({ id, label, equation, keywords, controls }) => ({
  id,
  label,
  equation,
  keywords,
  controls: controls.map(({ value, ...control }) => control),
}));
export function surfaceDefaults(id = 'ellipsoid') {
  const spec = records.get(id);
  if (!spec) throw new Error('Unknown surface preset.');
  return {
    id,
    ...Object.fromEntries(spec.controls.map((c) => [c.key, c.value])),
    ...(id === 'custom-graph' ? { expression: 'sin(x)*cos(y)' } : {}),
    azimuth: 38,
    elevation: id === 'torus' || id === 'mobius' ? 30 : 23,
    grid: 7,
    axes: true,
  };
}
function number(input, key, low, high) {
  const value = input[key];
  if (
    (typeof value !== 'number' && typeof value !== 'string') ||
    String(value).trim() === '' ||
    !Number.isFinite(+value) ||
    +value < low ||
    +value > high
  )
    throw new Error(key + ' must be between ' + low + ' and ' + high + '.');
  return +value;
}
// A narrow pole can lie between mesh samples even when its height at both
// endpoints is small. Record signs of the denominator factors at each sample.
export function branchRegions(text) {
  const { ast, evaluate: evaluateExpressionNode } = expressionParts(text);
  const guards = [];
  function factor(node) {
    if (node.type === 'number') return;
    if (node.op === '*' || node.op === '/') {
      factor(node.a);
      factor(node.b);
      return;
    }
    if (node.type === 'negative' || node.op === '^') {
      factor(node.a);
      return;
    }
    if (node.type === 'call' && ['abs', 'sqrt', 'pow'].includes(node.v)) {
      factor(node.args[0]);
      return;
    }
    guards.push((vars) => evaluateExpressionNode(node, vars, 'rad'));
  }
  function visit(node) {
    if (node.op === '/') factor(node.b);
    if (node.op === '^' && node.b.type === 'negative') factor(node.a);
    if (node.type === 'call' && node.v === 'tan')
      guards.push((vars) => Math.cos(evaluateExpressionNode(node.args[0], vars, 'rad')));
    if (node.type === 'call' && node.v === 'pow' && node.args[1].type === 'negative') factor(node.args[0]);
    if (node.a) visit(node.a);
    if (node.b) visit(node.b);
    node.args?.forEach(visit);
  }
  visit(ast);
  return guards.length ? (vars) => guards.map((g) => Math.sign(g(vars))).join(',') : null;
}
export function surfaceDefinition(input) {
  const spec = records.get(input?.id);
  if (!spec) throw new Error('Unknown surface preset.');
  const defaults = surfaceDefaults(spec.id),
    values = { ...defaults, ...input },
    p = { id: spec.id };
  for (const c of spec.controls) p[c.key] = number(values, c.key, c.min, c.max);
  p.azimuth = number(values, 'azimuth', -360, 360);
  p.elevation = number(values, 'elevation', -90, 90);
  p.grid = number(values, 'grid', 3, 16);
  if (!Number.isInteger(p.grid)) throw new Error('Grid density must be a whole number.');
  p.axes = values.axes !== false;
  if ((p.id === 'torus' || p.id === 'mobius') && p.b >= p.a)
    throw new Error('Choose a tube or band narrower than the center radius.');
  let point = (u, v, part) => spec.point(p, u, v, part);
  if (p.id === 'custom-graph') {
    if (p.xmin >= p.xmax || p.ymin >= p.ymax || p.zmin >= p.zmax)
      throw new Error('Each maximum must exceed its minimum.');
    if (typeof values.expression !== 'string' || values.expression.length > 480)
      throw new Error('Enter an expression in x and y of up to 480 characters.');
    p.expression = values.expression.trim();
    const expr = compileExpression(p.expression);
    if (expr.variables.some((v) => v !== 'x' && v !== 'y'))
      throw new Error('Use x and y as the surface variables.');
    const region = branchRegions(p.expression);
    point = (u, v) => {
      const x = p.xmin + u * (p.xmax - p.xmin),
        y = p.ymin + v * (p.ymax - p.ymin),
        z = expr.evaluate({ x, y });
      if (!Number.isFinite(z) || z < p.zmin || z > p.zmax) return null;
      const result = [x, y, z];
      if (region) result.region = region({ x, y });
      return result;
    };
  }
  return { p, point, wrapU: !!spec.wrapU, wrapV: !!spec.wrapV, patches: spec.patches || 1 };
}
export function surfacePoint(config, u, v, patch = 0) {
  const model = surfaceDefinition(config);
  if (
    !(u >= 0 && u <= 1 && v >= 0 && v <= 1 && Number.isInteger(patch) && patch >= 0 && patch < model.patches)
  )
    return null;
  return model.point(u, v, patch)?.slice() ?? null;
}
