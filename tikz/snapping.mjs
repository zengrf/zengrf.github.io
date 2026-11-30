import { defaultGrid, nearestGridVertex } from './grid.mjs';
import {
  add,
  sub,
  mul,
  distance,
  unit,
  projected,
  bounds,
  anchors,
  intersections,
  pointTangents,
  isEdge,
  closestEdge,
} from './geometry.mjs';

const nearBounds = (b, p, r) =>
  p.x >= b.left - r && p.x <= b.right + r && p.y >= b.bottom - r && p.y <= b.top + r;
const labelFor = {
  mid: 'Midpoint',
  center: 'Center',
  start: 'Endpoint',
  end: 'Endpoint',
  east: 'East',
  west: 'West',
  north: 'North',
  south: 'South',
};
export function pointCandidates(objects, p, tolerance, from, grid) {
  const found = [],
    local = objects.filter((o) => !o.unresolved && nearBounds(bounds(o), p, tolerance));
  function offer(pos, kind, priority, extra = {}) {
    const d = distance(p, pos);
    if (d <= tolerance) found.push({ ...pos, kind, priority, d, ...extra });
  }
  for (const o of local) {
    for (const a of anchors(o)) offer(a, labelFor[a.kind] || 'Vertex', 2, { ref: a.ref });
    for (const [i, q] of (o.contacts || []).entries())
      offer(q, 'Contact', 0, { ref: { id: o.id, anchor: 'contact-' + i } });
    if (o.type === 'circle' || o.type === 'ellipse') {
      if (from && o.type === 'circle') {
        for (const [branch, t] of pointTangents(from, o).entries())
          offer(t, 'Tangent', 0, {
            ref: { id: o.id, anchor: 'tangent', branch },
            tangentBranch: branch,
          });
      }
      const rx = o.rx ?? o.r,
        ry = o.ry ?? o.r;
      const angle = Math.atan2((p.y - o.y) / ry, (p.x - o.x) / rx);
      offer({ x: o.x + rx * Math.cos(angle), y: o.y + ry * Math.sin(angle) }, 'On curve', 5, {
        ref: { id: o.id, anchor: 'boundary', angle },
      });
    }
    if (isEdge(o)) {
      const q = closestEdge(o, p);
      if (from && o.type !== 'curve') {
        const foot = projected(from, o, { x: o.x2, y: o.y2 });
        if (foot.t > 0 && foot.t < 1)
          offer(foot, 'Perpendicular', 1, { ref: { id: o.id, anchor: 'edge', t: foot.t } });
      }
      offer(q, 'On path', 5, { ref: { id: o.id, anchor: 'edge', t: q.t } });
    }
  }
  for (let i = 0; i < local.length; i++)
    for (let j = i + 1; j < local.length; j++) {
      const cuts = intersections(local[i], local[j]);
      const a = local[i],
        b = local[j];
      const circle = a.type === 'circle' ? a : b.type === 'circle' ? b : null,
        edge = circle === a ? b : a;
      const pair = a.type === 'circle' && b.type === 'circle';
      const tangent =
        circle &&
        isEdge(edge) &&
        edge.type !== 'curve' &&
        Math.abs(distance(circle, projected(circle, edge, { x: edge.x2, y: edge.y2 })) - circle.r) <
          1e-7;
      for (const [branch, q] of cuts.entries())
        offer(q, (pair || tangent) && cuts.length === 1 ? 'Contact' : 'Intersection', 1, {
          intersection: { type: 'intersection', a: local[i].id, b: local[j].id, branch },
        });
    }
  if (grid && grid.enabled !== false) {
    offer(nearestGridVertex(p, grid === true ? defaultGrid : grid), 'Grid', 7);
  }
  return found.sort((a, b) => a.priority - b.priority || a.d - b.d);
}
export function snapTranslation(
  moved,
  peers,
  tolerance,
  { geometry = true, guides: layout = true, labelMetrics = new Map() } = {},
) {
  const guides = [],
    b = bounds(moved);
  // Geometry-to-geometry contact is more specific than alignment.
  if (geometry && moved.type === 'circle') {
    let best;
    for (const o of peers.filter((o) => o.type === 'circle' && !o.unresolved)) {
      const v = sub(moved, o),
        d = Math.hypot(v.x, v.y);
      if (d < 1e-9) continue;
      for (const internal of [false, true]) {
        const goal = internal ? Math.abs(moved.r - o.r) : moved.r + o.r;
        if (goal < 1e-8) continue;
        const error = Math.abs(d - goal);
        if (error > tolerance || (best && error >= best.error)) continue;
        const n = unit(v),
          dxy = mul(n, goal - d);
        const contact = add(o, mul(n, internal && moved.r > o.r ? -o.r : o.r));
        best = {
          delta: dxy,
          error,
          snap: {
            ...contact,
            kind: 'Tangent',
            circle: o.id,
            internal,
            angle: Math.atan2(n.y, n.x),
          },
          guides: [],
        };
      }
    }
    for (const edge of peers.filter((o) => ['line', 'arrow'].includes(o.type) && !o.unresolved)) {
      const foot = projected(moved, edge, { x: edge.x2, y: edge.y2 });
      if (foot.t <= 0 || foot.t >= 1) continue;
      const d = distance(moved, foot),
        error = Math.abs(d - moved.r);
      if (d < 1e-9 || error > tolerance || (best && best.error <= error)) continue;
      best = {
        delta: mul(unit(sub(moved, foot)), moved.r - d),
        error,
        snap: { ...foot, kind: 'Tangent' },
        guides: [],
      };
    }
    if (best) return best;
  }
  const delta = { x: 0, y: 0 };
  let tag;
  if (!layout) return { delta, guides, snap: null };
  for (const axis of ['x', 'y']) {
    const low = axis === 'x' ? 'left' : 'bottom',
      high = axis === 'x' ? 'right' : 'top',
      dim = axis === 'x' ? 'width' : 'height',
      cross = axis === 'x' ? 'y' : 'x';
    let value = tolerance,
      correction,
      guide;
    let before, after;
    for (const o of peers) {
      if (o.unresolved) continue;
      const pb = bounds(o);
      // Limit layout guides to the vicinity of the moving selection.
      if (Math.abs(pb[cross] - b[cross]) > Math.max(5, (b[dim] + pb[dim]) * 1.5)) continue;
      if (axis === 'y' && moved.type === 'label' && o.type === 'label') {
        const ownBaseline = b.y - (labelMetrics.get(moved.id)?.baseline || 0);
        const targetBaseline = pb.y - (labelMetrics.get(o.id)?.baseline || 0);
        const diff = targetBaseline - ownBaseline;
        if (Math.abs(diff) < value) {
          value = Math.abs(diff);
          correction = diff;
          guide = {
            axis,
            value: targetBaseline,
            from: Math.min(b.x, pb.x),
            to: Math.max(b.x, pb.x),
            kind: 'Baseline',
          };
        }
      }
      for (const [source, target, kind] of [
        [axis, axis, 'Centers'],
        [low, low, 'Edges'],
        [high, high, 'Edges'],
        [low, high, 'Edges'],
        [high, low, 'Edges'],
      ]) {
        const diff = pb[target] - b[source];
        if (Math.abs(diff) >= value) continue;
        value = Math.abs(diff);
        correction = diff;
        guide = {
          axis,
          value: pb[target],
          from: Math.min(b[cross], pb[cross]),
          to: Math.max(b[cross], pb[cross]),
          kind,
        };
      }
      if (pb[high] <= b[low] + tolerance && (!before || pb[high] > before[high])) before = pb;
      if (pb[low] >= b[high] - tolerance && (!after || pb[low] < after[low])) after = pb;
    }
    if (before && after) {
      const diff = (before[high] + after[low]) / 2 - b[axis];
      if (Math.abs(diff) < tolerance && Math.abs(diff) <= value) {
        correction = diff;
        const pos = b[cross];
        guide = {
          axis,
          kind: 'Equal gaps',
          segments: [
            [before[high], b[low] + diff],
            [b[high] + diff, after[low]],
          ],
          pos,
        };
      }
    }
    if (guide) {
      delta[axis] = correction;
      guides.push(guide);
      tag = guide.kind === 'Equal gaps' || !tag ? guide.kind : tag;
    }
  }
  return { delta, guides, snap: tag ? { ...add({ x: b.x, y: b.y }, delta), kind: tag } : null };
}
