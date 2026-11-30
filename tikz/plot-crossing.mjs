import { curvePoint } from './plot-math.mjs';

// The distinct parameter seeds identify the two branches. Bound both Newton
// corrections to their seed neighborhoods so an ambiguous pair cannot collapse
// onto the trivial solution t = u. Return null at unresolved tangencies.
export function refineCrossing(curve, t, otherT, options = {}) {
  if (!['parametric', 'polar'].includes(curve.kind) || !Number.isFinite(t + otherT)) return null;
  const seedA = t,
    seedB = otherT,
    gap = Math.abs(t - otherT);
  if (gap < 1e-6 * Math.max(1, Math.abs(t), Math.abs(otherT))) return null;
  const at = (v) => curvePoint(curve, v, options);
  const derivative = (v) => {
    const h = 1e-6 * Math.max(1, Math.abs(v));
    const a = at(v - h),
      b = at(v + h);
    return a && b ? { x: (b.x - a.x) / (2 * h), y: (b.y - a.y) / (2 * h) } : null;
  };
  for (let i = 0; i < 9; i++) {
    const p = at(t),
      q = at(otherT);
    if (!p || !q) return null;
    const rx = p.x - q.x,
      ry = p.y - q.y,
      a = derivative(t),
      b = derivative(otherT);
    if (!a || !b) return null;
    const det = b.x * a.y - a.x * b.y;
    if (!Number.isFinite(det) || Math.abs(det) <= 1e-9 * Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y))
      return null;
    if (Math.hypot(rx, ry) <= 1e-10 * Math.max(1, Math.abs(p.x), Math.abs(p.y)))
      return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, t, otherT };
    t += (rx * b.y - ry * b.x) / det;
    otherT += (rx * a.y - ry * a.x) / det;
    if (Math.abs(t - seedA) > gap * 0.3 || Math.abs(otherT - seedB) > gap * 0.3) return null;
    if (
      curve.domain &&
      (Math.min(t, otherT) < curve.domain[0] - 1e-12 || Math.max(t, otherT) > curve.domain[1] + 1e-12)
    )
      return null;
  }
  return null;
}
