import { sampleCurve, curveFeatures, curveIntersections } from './plot-math.mjs';
import { markGeometry, regionGeometry, parameterValues } from './plot-tools.mjs';

export function buildPlotSamples(axis, config) {
  const samples = new Map(),
    regions = new Map(),
    marks = new Map(),
    warnings = [];
  const parameters = parameterValues(axis);
  for (const c of axis.curves) {
    if (!['function', 'sideways', 'parametric', 'polar', 'implicit', 'data'].includes(c.kind)) continue;
    try {
      const result = sampleCurve(c, config, {
        parameters,
        samples: c.samples || 240,
        angleUnit: c.angleUnit || 'rad',
        tolerance: c.tolerance,
      });
      samples.set(c.id, result);
      for (const message of result.warnings || []) warnings.push(String(message));
    } catch (e) {
      warnings.push(e.message);
    }
  }
  for (const r of axis.regions)
    try {
      regions.set(r.id, regionGeometry(axis, r) || []);
    } catch (e) {
      warnings.push(e.message);
    }
  for (const m of axis.marks)
    try {
      const g = markGeometry(axis, m);
      marks.set(m.id, g);
      if (g?.unresolved) warnings.push((m.name || m.kind) + ' is undefined for these inputs.');
    } catch (e) {
      warnings.push(e.message);
    }
  return { samples, regions, marks, warnings };
}
export function findPlotFeatures(axis, jobs, sampled) {
  const result = [],
    parameters = parameterValues(axis);
  for (const [id, otherId] of jobs) {
    const curve = axis.curves.find((c) => c.id === id);
    if (!curve) continue;
    const opts = { parameters, angleUnit: curve.angleUnit || 'rad', sampled: sampled.get(id) };
    if (otherId) {
      const other = axis.curves.find((c) => c.id === otherId);
      if (!other) continue;
      for (const q of curveIntersections(curve, other, axis.config, {
        ...opts,
        sampledA: opts.sampled,
        sampledB: sampled.get(otherId),
      }))
        result.push({ ...q, curveId: id, otherId, kind: 'Intersection', feature: 'intersection' });
    } else {
      const f = curveFeatures(curve, axis.config, opts);
      for (const q of f.roots) result.push({ ...q, curveId: id, kind: 'Root', feature: 'root' });
      for (const q of f.extrema) result.push({ ...q, curveId: id, kind: 'Extremum', feature: 'extremum' });
    }
  }
  return result;
}
