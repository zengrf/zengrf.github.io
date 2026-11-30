import assert from 'node:assert/strict';
import { constructCurve } from '../tikz/plot-constructions.mjs';
import { compileExpression, curvePoint } from '../tikz/plot-math.mjs';
const p = (x, y) => ({ x, y });
const near = (p, q) => assert.ok(Math.hypot(p.x - q.x, p.y - q.y) < 1e-8, JSON.stringify([p, q]));
const three = [p(1, 0), p(0, 1), p(-1, 0)];
const circle = constructCurve('circle', three);
near(curvePoint(circle, Math.PI / 2), p(0, 1));
for (const points of [three, [three[2], three[1], three[0]]]) {
  const arc = constructCurve('arc', points);
  near(curvePoint(arc, 0), points[0]);
  near(curvePoint(arc, 0.5), points[1]);
  near(curvePoint(arc, 1), points[2]);
}
const pts = [p('-1/2', 0), p('1/2', 1), p(2, 3), p(4, 1)];
const cubic = constructCurve('bezier', pts);
near(curvePoint(cubic, 0), p(-0.5, 0));
near(curvePoint(cubic, 1), pts[3]);
assert.deepEqual(cubic.construction.points, pts);
const ellipse = [p(-3, 0), p(3, 0), p(0, 2), p(0, -2), p('9/5', '8/5')];
const conic = constructCurve('conic', ellipse);
for (const point of ellipse) {
  const vals = Object.fromEntries(
    Object.entries(point).map(([k, v]) => [k, compileExpression(String(v)).evaluate({})]),
  );
  assert.ok(Math.abs(compileExpression(conic.expression).evaluate(vals)) < 1e-8);
}
assert.throws(() => constructCurve('circle', [p(0, 0), p(1, 1), p(2, 2)]));
assert.throws(() => constructCurve('conic', [p(0, 0), p(1, 0), p(3, 0), p(0, 1), p(0, 2)]));
console.log('PASS oriented arcs, rational Bézier controls, five-point conics and degeneracies');
