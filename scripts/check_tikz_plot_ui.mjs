import assert from 'node:assert/strict';
import { viewFor, zoomView, panView, hitsAt } from '../tikz/plot-display.mjs';
import { readDelimited } from '../tikz/plot-table.mjs';
import { refineCrossing } from '../tikz/plot-crossing.mjs';

const close = (a, b) => assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)));
const cfg = { xmin: 0.1, xmax: 100, ymin: -2, ymax: 6, width: 8.5, height: 5, xmode: 'log' };
const view = viewFor(cfg, 880, 560);
for (const p of [
  { x: 0.1, y: -2 },
  { x: 10, y: 0.25 },
  { x: 100, y: 6 },
]) {
  const restored = view.unproject(view.project(p));
  close(restored.x, p.x);
  close(restored.y, p.y);
}
const center = { x: 2.5, y: 3 },
  anchor = view.project(center);
const zoomed = viewFor(cfg, 880, 560, zoomView(view, center, 2));
close(zoomed.project(center).x, anchor.x);
close(zoomed.project(center).y, anchor.y);
const moved = viewFor(cfg, 880, 560, panView(view, 12, -25));
close(moved.project(center).x, anchor.x + 12);
close(moved.project(center).y, anchor.y - 25);

const cubic = {
  id: 'C',
  kind: 'parametric',
  domain: [-1.5, 1.5],
  xExpression: 't^2-1',
  yExpression: 't*(t^2-1)',
};
const ab = refineCrossing(cubic, -1.01, 1.002),
  ba = refineCrossing(cubic, 1.002, -1.01);
for (const [p, t] of [
  [ab, -1],
  [ba, 1],
]) {
  close(p.x, 0);
  close(p.y, 0);
  close(p.t, t);
  close(p.otherT, -t);
}
assert.equal(refineCrossing(cubic, 0.25, 0.25), null);
const mkSegment = (i, y, t) => ({
  c: cubic,
  i,
  branch: 0,
  a: { x: 0, y, t },
  b: { x: 2, y, t: t + 0.1 },
  pa: { x: 148, y: 130 + y },
  pb: { x: 152, y: 130 + y },
});
const candidates = hitsAt({ x: 150, y: 130 }, view, {
  features: [],
  markShapes: new Map(),
  pickSegments: [mkSegment(3, 0, -1), mkSegment(4, 0.1, -0.99), mkSegment(180, 0, 1)],
});
assert.equal(candidates.length, 2);
assert.ok(candidates.some((p) => p.t < 0) && candidates.some((p) => p.t > 0));

assert.deepEqual(readDelimited('"x position",y\n1,2\n3,4'), {
  names: ['x position', 'y'],
  rows: [
    ['1', '2'],
    ['3', '4'],
  ],
});
assert.deepEqual(readDelimited('0\t4\n1\t5').names, ['Column 1', 'Column 2']);
assert.throws(() => readDelimited('x,y\n1,2,3'), /columns/);
console.log(
  'PASS plot screen/data coordinates, anchored zoom, distinct nodal branches, hit selection and delimited tables',
);
