import assert from 'node:assert/strict';
import {
  compileExpression,
  curveExpressions,
  curvePoint,
  sampleCurve,
  nearestOnBranches,
  tangentAt,
  frameAt,
  resolveAnchor,
  curveFeatures,
  curveIntersections,
  fitData,
} from '../tikz/plot-math.mjs';

const close = (v, w, tol = 1e-7) => assert.ok(Math.abs(v - w) < tol, v + ' differs from ' + w);
const window = { xmin: -2, xmax: 2, ymin: -2, ymax: 2 };
for (const [source, vars, result] of [
  ['-2^2', {}, -4],
  ['2^3^2', {}, 512],
  ['2x(x+1)', { x: 2 }, 12],
  ['3xy', { x: 2, y: 3 }, 18],
  ['\\frac{1}{2}+\\sqrt{9}', {}, 3.5],
  ['|x-3|', { x: -2 }, 5],
  ['cos(π)+2³', {}, 7],
  ['log(exp(2))', {}, 2],
  ['2^-3', {}, 0.125],
  ['a*sin(t)', { a: 2, t: Math.PI / 6 }, 1],
])
  close(compileExpression(source).evaluate(vars), result);
assert.equal(compileExpression('sin(t)').pgf({ variables: { t: '\\t' } }), 'sin(deg(\\t))');
close(compileExpression('asin(0.5)').evaluate({}, 'deg'), 30);
for (const bad of [
  'a.b',
  'document.body',
  'sqrt(1,2)',
  '1;alert(1)',
  '2+',
  '((2)',
  '2) + 1',
  '1e999',
  'constructor(2)',
])
  assert.throws(() => compileExpression(bad));
assert.equal(compileExpression('scope').evaluate({}) !== compileExpression('scope').evaluate({}), true);
const side = { kind: 'sideways', expression: 'x=y²' },
  polar = { kind: 'polar', expression: 'r=1+cos(θ)', angleUnit: 'deg' };
close(curvePoint(side, 0.5).x, 0.25);
close(curvePoint(polar, 90).y, 1);
close(curvePoint(polar, 90).x, 0);
const graph = (expression, domain = [-2, 2]) => ({ kind: 'function', expression, domain });
const level = (expression) => ({ kind: 'implicit', expression });
const nodal = { kind: 'parametric', xExpression: 't^2-1', yExpression: 't*(t^2-1)', domain: [-1.5, 1.5] };
const nearby = nearestOnBranches(sampleCurve(nodal, window).branches, { x: 0, y: 0 }).filter(
  (p) => p.distance < 0.001,
);
assert.equal(nearby.length, 2);
close(nearby[0].t, -1, 0.001);
close(nearby[1].t, 1, 0.001);
for (const t of [-1, 1]) {
  const point = resolveAnchor(nodal, { mode: 'nearest', x: 0, y: 0, t }, window);
  close(point.t, t);
  const exact = resolveAnchor(nodal, { mode: 'parameter', value: t }, window);
  close(exact.x, 0);
  close(exact.y, 0);
  const tangent = tangentAt(nodal, t).direction;
  close(tangent.y / tangent.x, t, 1e-6);
}
const circle = { kind: 'parametric', xExpression: 'cos(t)', yExpression: 'sin(t)', domain: [0, 2 * Math.PI] };
const quarter = resolveAnchor(circle, { mode: 'arcFraction', value: 0.25 }, window);
close(quarter.x, 0, 0.0002);
close(quarter.y, 1, 0.0002);
const pinnedX = resolveAnchor(circle, { mode: 'x', value: 0.5, t: 5.2 }, window);
close(pinnedX.x, 0.5);
assert.ok(pinnedX.y < 0);
assert.equal(resolveAnchor(nodal, { mode: 'parameter', value: 10 }, window), null);
const reciprocal = sampleCurve(graph('1/(x-0.073)'), window).branches;
assert.equal(reciprocal.length, 2);
assert.ok(reciprocal.every((b) => !(b[0].x < 0.073 && b.at(-1).x > 0.073)));
assert.ok(
  sampleCurve(graph('sqrt(x)'), window)
    .branches.flat()
    .every((p) => p.x >= 0),
);
const circular = sampleCurve(level('x^2+y^2=1'), window);
assert.equal(circular.branches.length, 1);
assert.equal(sampleCurve(level('(x^2+y^2-1)^2=0'), window).branches.length, 1);
assert.equal(sampleCurve(level('x^2*y^2=0'), window).branches.length, 2);
assert.equal(sampleCurve(level('0*x=0'), window).branches.length, 0);
for (const p of circular.branches[0]) close(p.x ** 2 + p.y ** 2, 1, 2e-6);
const isolated = sampleCurve(level('(x-.251)^2+(y+.419)^2=0'), window);
assert.equal(isolated.branches.length, 0);
assert.equal(isolated.isolated.length, 1);
close(isolated.isolated[0].x, 0.251, 1e-6);
const tiny = sampleCurve(level('(x-.03)^2+(y-.031)^2=.00001'), window);
assert.equal(tiny.branches.length, 1);
assert.ok(tiny.branches[0].length >= 24);
const inequality = curveExpressions(level('y<=x^2'));
assert.equal(inequality.operator, '<=');
close(inequality.implicit.evaluate({ x: 2, y: 1 }), -3);
for (const [equation, n, slope] of [
  ['xy=0', 2, null],
  ['y^2=x^2*(x+1)', 2, 1],
  ['y^2=x^3', 1, 0],
]) {
  const c = level(equation),
    sampled = sampleCurve(c, window);
  const near = nearestOnBranches(sampled.branches, { x: 0, y: 0 }).filter((q) => q.distance < 1e-5);
  assert.ok(near.length >= n, equation + ' singularity missed');
  for (const p of near) {
    const f = frameAt(c, p, { sampled });
    assert.ok(f, equation + ' missing tangent');
    if (slope !== null) close(Math.abs(f.direction.y / f.direction.x), slope, 0.003);
  }
}
const shifted = graph('(x-.123)^2');
const feats = curveFeatures(shifted, window);
assert.ok(feats.roots.some((p) => Math.abs(p.x - 0.123) < 1e-7));
assert.ok(feats.extrema.some((p) => p.kind === 'minimum' && Math.abs(p.x - 0.123) < 1e-7));
const contact = curveIntersections(shifted, graph('0'), window);
assert.equal(contact.length, 1);
close(contact[0].x, 0.123, 0.00001);
const crossing = curveIntersections(graph('x^2'), graph('1'), window);
assert.equal(crossing.length, 2);
const shiftedCircle = (cx, phase) => ({
  kind: 'parametric',
  xExpression: cx + '+cos(t+(' + phase + '))',
  yExpression: 'sin(t+(' + phase + '))',
  domain: [0, 2 * Math.PI],
});
const largerWindow = { ...window, xmax: 4 };
assert.equal(curveIntersections(circle, { ...circle, id: 'duplicate' }, largerWindow).length, 0);
assert.equal(curveIntersections(circle, shiftedCircle(0, 0.241), largerWindow).length, 0);
const grazing = curveIntersections(shiftedCircle(0, 0.31), shiftedCircle(2, -0.33), largerWindow);
assert.equal(grazing.length, 1);
close(grazing[0].x, 1);
close(grazing[0].y, 0, 0.00001);
const implicitContact = curveIntersections(level('x^2+y^2=1'), level('(x-2)^2+y^2=1'), largerWindow);
assert.equal(implicitContact.length, 1);
close(implicitContact[0].x, 1);
close(implicitContact[0].y, 0, 0.00001);
assert.equal(curveIntersections(level('x^2+y^2=1'), level('(x-2.016)^2+y^2=1'), largerWindow).length, 0);
assert.equal(curveIntersections(graph('x^2+0.01'), graph('0'), window).length, 0);
const marks = [
  { x: 0, y: 1 },
  { x: 1, y: 4 },
  { x: 2, y: 9 },
  { x: 3, y: 16 },
];
const fit = fitData(marks, 'quadratic');
close(fit.rmse, 0);
close(compileExpression(fit.expression).evaluate({ x: 4 }), 25);
assert.throws(() =>
  fitData(
    [
      { x: 0, y: 1 },
      { x: 0, y: 2 },
    ],
    'linear',
  ),
);
assert.throws(() =>
  fitData(
    [
      { x: 1, y: 0 },
      { x: 2, y: 4 },
    ],
    'exponential',
  ),
);
assert.equal(
  sampleCurve({ kind: 'data', points: marks, interpolation: 'step' }, window).branches[0].length,
  7,
);
assert.equal(
  sampleCurve({ kind: 'data', points: marks, interpolation: 'spline' }, window).branches[0].length,
  37,
);
console.log(
  'PASS expression parsing and PGF emission, curve families, branch anchors, poles, cusps, nodes, isolated roots, tangents, roots, extrema, intersections, fits and interpolation.',
);
