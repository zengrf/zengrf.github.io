import assert from 'node:assert/strict';
import {
  bounds,
  center,
  labelPosition,
  anchors,
  presetHit,
  distance,
  dot,
  sub,
  intersections,
  commonTangents,
  pointTangents,
  resolveRelations,
} from '../tikz/geometry.mjs';
import { copyObjects, presetAt } from '../tikz/canvas.mjs';
import { snapTranslation, pointCandidates } from '../tikz/snapping.mjs';
import { normalizeGrid, nearestGridVertex, visibleGrid } from '../tikz/grid.mjs';
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
const circle = (id, x, y, r) => ({ id, type: 'circle', x, y, r });
let count = 0;
for (const [d, n] of [
  [5, 4],
  [3, 3],
  [2, 2],
  [1, 1],
  [0.5, 0],
]) {
  const a = circle('A', 0, 0, 2),
    b = circle('B', d, 0, 1);
  const ts = commonTangents(a, b);
  assert.equal(ts.length, n);
  for (const t of ts) {
    near(distance(a, t.from), 2);
    near(distance(b, t.to), 1);
    near(dot(sub(t.to, t.from), t.normal), 0);
  }
  for (const p of intersections(a, b)) {
    near(distance(p, a), a.r);
    near(distance(p, b), b.r);
  }
  count++;
}
for (const x of [2, 4, 10]) {
  const a = circle('A', 0, 0, 2),
    source = { x, y: 1 };
  for (const p of pointTangents(source, a)) {
    near(distance(a, p), 2);
    near(dot(sub(source, p), sub(p, a)), 0);
  }
  count++;
}
const a = circle('A', 0, 0, 2),
  b = circle('B', 3, 0.1, 1);
const s = snapTranslation(b, [a], 0.1);
assert.equal(s.snap.kind, 'Tangent');
near(distance({ x: b.x + s.delta.x, y: b.y + s.delta.y }, a), 3);
count++;
const edge = {
  id: 'line',
  type: 'arrow',
  x: 0,
  y: 0,
  x2: 0,
  y2: 0,
  startRef: { id: 'A', anchor: 'north' },
  endRef: { id: 'B', anchor: 'south' },
};
resolveRelations([edge, b, a]);
near(edge.y, 2);
near(edge.y2, -0.9);
count++;
const t = {
  id: 't',
  type: 'line',
  constraint: { type: 'common-tangent', a: 'A', b: 'B', sign: -1, side: 1 },
};
const label = {
  id: 'label',
  type: 'label',
  text: '$T$',
  x: 0,
  y: 0,
  anchorRef: { id: 't', anchor: 'contact-0' },
};
resolveRelations([label, t, b, a]);
near(distance(a, label), 2);
b.x = 2;
resolveRelations([a, b, t, label]);
assert.ok(t.unresolved && label.unresolved);
b.x = 5;
resolveRelations([a, b, t, label]);
assert.ok(!t.unresolved && !label.unresolved);
near(distance(a, label), 2);
count++;
const rect = (id, x) => ({ type: 'rect', id, x, y: 0, x2: x + 1, y2: 1 });
const spaces = snapTranslation(rect('moving', 3.05), [rect('left', 0), rect('right', 6)], 0.1);
assert.ok(spaces.guides.some((g) => g.kind === 'Equal gaps'));
near(spaces.delta.x, -0.05);
count++;
const candidates = pointCandidates(
  [a, { ...edge, x: 0, y: -3, x2: 0, y2: 3 }],
  { x: 0, y: 2 },
  0.1,
);
assert.equal(candidates[0].kind, 'Intersection');
count++;
const arc = { type: 'curve', x: 0, y: 0, x2: 1, y2: 0, c1x: 0, c1y: 2, c2x: 1, c2y: 2 };
near(bounds(arc).top, 1.5);
near(center(arc).x, 0.5);
count++;
const ellipse = { id: 'ellipse', type: 'ellipse', x: 0, y: 0, rx: 2, ry: 1 };
const roots = intersections(ellipse, { ...ellipse, rx: 1, ry: 2 });
assert.equal(roots.length, 4);
for (const p of roots) {
  near((p.x * p.x) / 4 + p.y * p.y, 1);
  near(p.x * p.x + (p.y * p.y) / 4, 1);
}
count++;
const capped = intersections(arc, { id: 'top', type: 'line', x: -1, y: 1.5, x2: 2, y2: 1.5 });
assert.equal(capped.length, 1);
near(capped[0].x, 0.5);
near(capped[0].y, 1.5);
count++;
const tangencyEdge = {
  id: 'edge',
  type: 'line',
  x: 4,
  y: 0,
  x2: 0,
  y2: 0,
  endRef: { id: 'e', anchor: 'tangent', branch: 1 },
};
const moving = circle('e', 0, 0, 1);
resolveRelations([tangencyEdge, moving]);
near(tangencyEdge.x2, 0.25);
moving.y = 0.75;
resolveRelations([tangencyEdge, moving]);
near(distance(moving, { x: tangencyEdge.x2, y: tangencyEdge.y2 }), 1);
near(
  dot(
    sub({ x: tangencyEdge.x2, y: tangencyEdge.y2 }, moving),
    sub(tangencyEdge, { x: tangencyEdge.x2, y: tangencyEdge.y2 }),
  ),
  0,
);
count++;
const namedPoint = {
  id: 'old-A', type: 'point', x: 2, y: 3, name: 'A', group: 'old-group',
  sourceStart: 40, sourceEnd: 70, sourceRaw: 'original coordinate',
};
const linkedArrow = {
  id: 'old-arrow', type: 'arrow', x: 2, y: 3, x2: 4, y2: 5, group: 'old-group',
  startRef: { id: 'old-A', anchor: 'center' },
  endRef: { id: 'unselected-node', anchor: 'center' },
};
const copies = copyObjects([namedPoint, linkedArrow], [namedPoint]);
assert.equal(copies[0].name, 'A-copy');
assert.equal(copies[0].group, copies[1].group);
assert.notEqual(copies[0].group, namedPoint.group);
assert.equal(copies[0].pointMarker, false);
assert.equal(copies[0].sourceRaw, undefined);
assert.equal(copies[0].sourceStart, undefined);
assert.equal(copies[1].startRef.id, copies[0].id);
assert.equal(copies[1].endRef, undefined);
near(copies[1].x2, 4.3);
count++;
const repeated = copyObjects([namedPoint, linkedArrow], [namedPoint, ...copies]);
assert.equal(repeated[0].name, 'A-copy2');
near(repeated[0].x, 2.6);
assert.equal(copyObjects([namedPoint, namedPoint], []).length, 0);
count++;
assert.deepEqual(labelPosition({ ...ellipse, labelDx: 1.5, labelDy: 2.25 }), { x:1.5, y:2.25 });
count++;
// Independent vertex locations, including negative cells and a honeycomb center.
const h = Math.sqrt(3) / 2;
for (const [shape, expected] of [
  ['square', [-2, 1]], ['dots', [-2, 1]],
  ['triangle', [-1.5, -h]], ['triangle', [0, 2*h]],
  ['hexagon', [-0.5, -h]], ['hexagon', [1, 0]], ['hexagon', [1.5, h]],
]) {
  for (const side of [0.125, 1, 3.25]) {
    const grid = normalizeGrid({ shape, spacingMm: side*10 });
    const goal = { x: expected[0]*side, y: expected[1]*side };
    const raw = { x: goal.x + side*0.13, y: goal.y - side*0.1 };
    const hit = pointCandidates([], raw, side/3, null, grid)[0];
    assert.equal(hit.kind, 'Grid');
    near(hit.x, goal.x); near(hit.y, goal.y);
  }
  count++;
}
const hex = normalizeGrid({ shape: 'hexagon', spacingMm: 10 });
near(distance(nearestGridVertex({ x: 0.5, y: h }, hex), { x: 0.5, y: h }), 1);
assert.equal(pointCandidates([], { x: 0.5, y: h }, 0.8, null, hex).length, 0);
assert.equal(visibleGrid(hex, 3), false);
assert.equal(visibleGrid(hex, 40), true);
assert.equal(visibleGrid({ ...hex, enabled: false }, 40), false);
assert.deepEqual(normalizeGrid({shape: '__proto__', spacingMm: NaN}), normalizeGrid());
count++;
const diamond = presetAt('diamond', { x: 1, y: 2 }, 4);
assert.deepEqual(center(diamond), {x:1,y:2});
assert.ok(presetHit(diamond, {x:1,y:2}, 0.001));
assert.equal(presetHit(diamond, {x:-0.9,y:0.1}, 0.001), false);
assert.equal(presetAt('circle').type, 'circle');
assert.equal(presetAt('ellipse').type, 'ellipse');
assert.equal(presetAt('rect').type, 'rect');
count++;

const ring = presetAt('ring', {x:0,y:0}, 2);
assert.equal(presetHit(ring, {x:0,y:0}, 0.001), false);
assert.ok(presetHit(ring, {x:0.8,y:0}, 0.001));
const across = {type:'line', x:-2,y:0,x2:2,y2:0};
const crossings = intersections(ring,across).map(p=>p.x).sort((a,b)=>a-b);
assert.equal(crossings.length,4);
[-1,-0.59,0.59,1].forEach((x,i)=>near(crossings[i],x));
count++;

const gate = presetAt('or-gate', {x:0,y:0}, 4);
const west = anchors(gate).find(a=>a.kind==='west');
assert.ok(west.x>gate.x && west.x<0);
const attached = {id:'wire',type:'arrow',x:0,y:0,x2:5,y2:2,startRef:west.ref};
gate.x+=2; gate.x2+=2;
resolveRelations([gate,attached]);
near(attached.x,west.x+2);
near(attached.y,west.y);
count++;

const [gateCopy] = copyObjects([gate], [gate]);
assert.equal(gateCopy.preset, 'or-gate');
assert.notEqual(gate.id,gateCopy.id);
near(gateCopy.x2,gate.x2+0.3);
assert.deepEqual(copyObjects([{...gate,preset:'missing-shape'}],[]), []);
assert.deepEqual(copyObjects([null],[]), []);
count++;
console.log(
  `PASS: ${count} geometry cases including tangent degeneracies, dependency recovery, anchors, and equal-spacing snaps.`,
);
