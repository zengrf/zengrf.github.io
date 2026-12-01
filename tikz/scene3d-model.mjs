import { number, text, hex, vector } from './scene3d-values.mjs';
import { insetDefaults, normalizeInset, appendInsets } from './scene3d-inset.mjs';
import { vectorField, implicitMesh, validateSpatialExpression } from './scene3d-fields.mjs';
import { compileExpression } from './plot-math.mjs';
import { surfaceDefinition, surfaceDefaults, surfacePresets, branchRegions } from './surface-definitions.mjs';
import { surfaceDefinitionScene } from './surface-model.mjs';
import { sceneOccluders } from './scene3d-occlusion.mjs';
import { cross3, dot3, objectTransform, sceneCamera } from './scene3d-coordinates.mjs';
import {
  constructionDefaults,
  resolveConstructions,
  validateConstruction,
} from './scene3d-constructions.mjs';
export { project3D, unproject3D, worldPoint, localPoint } from './scene3d-coordinates.mjs';

const tau = 2 * Math.PI,
  teal = '#236a70',
  metal = '#765640',
  red = '#a14b39';
const names = {
  inset: '2D inset',
  implicit: 'Implicit surface',
  field: 'Vector field',
  surface: 'Surface',
  point: 'Point',
  label: 'Label',
  segment: 'Segment',
  vector: 'Vector',
  plane: 'Plane',
  polygon: 'Polygon',
  polyline: 'Polyline',
  box: 'Box',
  circle: 'Circle',
  curve: 'Space curve',
  parametric: 'Parametric surface',
};
const zero = () => [0, 0, 0];
const lengths = (v) => Math.hypot(...v);
const minus = (a, b) => a.map((x, i) => x - b[i]);

export function editPlaneVertex(points, index, position) {
  // The diagonals of a parallelogram share a midpoint. Keep the two
  // neighboring corners fixed so dragging a third corner can tilt the plane.
  const edited = points.map((p) => p.slice());
  edited[index] = position.slice();
  if (points.length === 4) {
    const [a, b, c, d] = points;
    const diagonalError = a.map((n, i) => n - b[i] + (c[i] - d[i]));
    const span = Math.max(lengths(minus(b, a)), lengths(minus(d, a)), 1e-9);
    if (lengths(diagonalError) <= span * 1e-8) {
      const left = points[(index + 3) % 4],
        right = points[(index + 1) % 4];
      edited[(index + 2) % 4] = left.map((v, i) => v + (right[i] - position[i]));
    }
  }
  return edited;
}

export function sceneDefaults() {
  return { version: 1, azimuth: 38, elevation: 23, axes: true, occlusion: 'wireframe', objects: [] };
}
function shapeDefaults(kind, presetId) {
  switch (kind) {
    case 'inset':
      return insetDefaults();
    case 'point':
      return { at: zero(), radius: 3, text: 'P' };
    case 'label':
      return { at: zero(), text: 'A' };
    case 'segment':
    case 'vector':
      return { a: zero(), b: [1.6, 0.9, 1.2] };
    case 'plane':
      return {
        points: [
          [-2, -2, 0],
          [2, -2, 0],
          [2, 2, 0],
          [-2, 2, 0],
        ],
        grid: 4,
      };
    case 'polygon':
      return {
        points: [
          [0, 0, 1.5],
          [1.5, 0, 0],
          [0, 1.5, 0],
        ],
      };
    case 'polyline':
      return {
        points: [
          [0, 0, 0],
          [1, 0, 1],
          [1, 1, 2],
        ],
      };
    case 'box':
      return { a: [-1, -1, -1], b: [1, 1, 1] };
    case 'circle':
      return { center: zero(), normal: [0, 0, 1], radius: 1.5 };
    case 'curve':
      return { x: 'cos(t)', y: 'sin(t)', z: 't/5', tmin: -tau, tmax: tau, samples: 120 };
    case 'implicit':
      return {
        expression: 'x^2+y^2+z^2',
        level: 1,
        min: [-1.4, -1.4, -1.4],
        max: [1.4, 1.4, 1.4],
        samples: 14,
        grid: 7,
      };
    case 'field':
      return {
        fx: '-y',
        fy: 'x',
        fz: '0',
        min: [-2, -2, 0],
        max: [2, 2, 0],
        grid: 5,
        factor: 0.55,
        unit: false,
      };
    case 'parametric':
      return {
        x: '(1.5+0.5*cos(v))*cos(u)',
        y: '(1.5+0.5*cos(v))*sin(u)',
        z: '0.5*sin(v)',
        umin: 0,
        umax: tau,
        vmin: 0,
        vmax: tau,
        grid: 8,
        samples: 64,
      };
    case 'surface':
      return { surface: surfaceDefaults(presetId) };
    default: {
      const construction = constructionDefaults(kind);
      if (construction) return construction;
      throw new Error('Unknown 3D object kind.');
    }
  }
}
let sequence = 0;
export function objectDefaults(kind, presetId) {
  const shape = shapeDefaults(kind, presetId);
  const name =
    kind === 'surface' ? surfacePresets.find((p) => p.id === shape.surface.id).label : (names[kind] ?? kind);
  return {
    id: 's' + (++sequence).toString(36) + '-' + Math.random().toString(36).slice(2, 10),
    kind,
    name,
    visible: true,
    color: kind === 'vector' ? red : teal,
    width: 1,
    origin: zero(),
    scale: [1, 1, 1],
    rotation: zero(),
    dashed: false,
    opacity: 1,
    fill: kind === 'plane' || kind === 'polygon' ? teal : null,
    fillOpacity: 0.15,
    ...shape,
  };
}
function normalizeObject(input) {
  if (!input || typeof input !== 'object') throw new Error('Invalid scene object.');
  const { kind } = input;
  const defaults = shapeDefaults(kind, input.surface?.id);
  const id = text(input.id, 'object identifier', 120);
  if (!id.trim()) throw new Error('Each object needs an identifier.');
  const core = {
    kind,
    id,
    name: text(input.name ?? names[kind] ?? kind, 'object name', 160),
    visible: input.visible !== false,
    color: hex(input.color ?? teal),
    width: number(input.width ?? 1, 'stroke width', 40, 0),
    origin: vector(input.origin ?? zero(), 'position'),
    scale: vector(input.scale ?? [1, 1, 1], 'scale'),
    rotation: vector(input.rotation ?? zero(), 'rotation', 36000),
    opacity: number(input.opacity ?? 1, 'opacity', 1, 0),
    fillOpacity: number(input.fillOpacity ?? 0.15, 'fill opacity', 1, 0),
    fill: input.fill == null ? null : hex(input.fill),
    dashed: input.dashed === true,
  };
  if (core.scale.some((x) => Math.abs(x) < 0.000001)) throw new Error('Each scale must be nonzero.');
  if (!Object.hasOwn(names, kind)) return validateConstruction({ ...input, ...core });
  const o = { ...defaults, ...input };
  if (kind === 'inset') return { ...core, ...normalizeInset(o) };
  if (kind === 'surface') return { ...core, surface: surfaceDefinition(o.surface).p };
  if (kind === 'point' || kind === 'label') {
    const out = { ...core, at: vector(o.at, 'point'), text: text(o.text, 'label', 4096) };
    if (kind === 'point') out.radius = number(o.radius, 'point radius', 80, 0.1);
    return out;
  }
  if (['vector', 'segment', 'box'].includes(kind))
    return { ...core, a: vector(o.a, 'first corner'), b: vector(o.b, 'second corner') };
  if (['plane', 'polygon', 'polyline'].includes(kind)) {
    if (!Array.isArray(o.points) || o.points.length < (kind === 'polyline' ? 2 : 3) || o.points.length > 2048)
      throw new Error('Enter a valid list of vertices.');
    const points = o.points.map((v) => vector(v, 'vertex'));
    if (kind === 'plane') {
      const normal = cross3(minus(points[1], points[0]), minus(points[2], points[0]));
      if (lengths(normal) < 1e-10) throw new Error('Plane vertices must span a plane.');
      if (points.some((v) => Math.abs(dot3(normal, minus(v, points[0]))) > 1e-6 * lengths(normal)))
        throw new Error('Plane vertices must be coplanar.');
      return { ...core, points, grid: number(o.grid, 'plane grid', 24, 0, true) };
    }
    return { ...core, points };
  }
  if (kind === 'circle') {
    const normal = vector(o.normal, 'circle normal');
    if (lengths(normal) < 1e-10) throw new Error('Circle normal must be nonzero.');
    return {
      ...core,
      center: vector(o.center, 'circle center'),
      normal,
      radius: number(o.radius, 'circle radius', 10000, 0.000001),
    };
  }
  if (kind === 'field' || kind === 'implicit') {
    core.min = vector(o.min, 'domain minimum');
    core.max = vector(o.max, 'domain maximum');
    if (core.max.some((v, i) => (kind === 'field' ? v < core.min[i] : v <= core.min[i])))
      throw new Error('Invalid spatial domain.');
    for (const k of kind === 'implicit' ? ['expression'] : ['fx', 'fy', 'fz']) {
      core[k] = text(o[k], k + ' formula', 480).trim();
      validateSpatialExpression(core[k]);
    }
    if (kind === 'implicit')
      return {
        ...core,
        level: number(o.level, 'level', 1e9),
        samples: number(o.samples, 'volume samples', 28, 6, true),
        grid: number(o.grid, 'section density', 16, 2, true),
      };
    return {
      ...core,
      grid: number(o.grid, 'field density', 9, 2, true),
      factor: number(o.factor, 'arrow scale', 200, 0.000001),
      unit: o.unit === true,
    };
  }
  const vars = kind === 'curve' ? ['t'] : ['u', 'v'];
  for (const k of ['x', 'y', 'z']) {
    core[k] = text(o[k], k + ' expression', 480).trim();
    if (compileExpression(core[k]).variables.some((v) => !vars.includes(v)))
      throw new Error('Use variables ' + vars.join(', ') + ' for ' + kind + '.');
  }
  for (const v of vars) {
    for (const suffix of ['min', 'max']) core[v + suffix] = number(o[v + suffix], v + ' domain', 10000);
    if (core[v + 'min'] >= core[v + 'max']) throw new Error('Each range must increase.');
  }
  core.samples = number(o.samples, 'samples', kind === 'curve' ? 2048 : 192, 4, true);
  if (kind === 'parametric') core.grid = number(o.grid, 'mesh density', 24, 2, true);
  return core;
}
function normalized(input) {
  if (input?.version !== 1 || !Array.isArray(input.objects) || input.objects.length > 256)
    throw new Error('Invalid 3D scene (up to 256 objects).');
  if (input.occlusion != null && !['wireframe', 'dashed'].includes(input.occlusion))
    throw new Error('Choose a valid hidden-edge style.');
  const scene = {
    version: 1,
    azimuth: number(input.azimuth ?? 38, 'azimuth', 36000),
    elevation: number(input.elevation ?? 23, 'elevation', 90),
    axes: input.axes !== false,
    occlusion: input.occlusion ?? 'wireframe',
    objects: input.objects.map(normalizeObject),
  };
  if (input.axisStyle) {
    const a = input.axisStyle;
    scene.axisStyle = {
      color: hex(a.color ?? metal),
      width: number(a.width ?? 0.75, 'axis width', 8, 0.05),
      arrows: a.arrows !== false,
      labels: ['x', 'y', 'z'].map((v, i) => text(a.labels?.[i] ?? v, 'axis label', 100)),
    };
  }
  if (input.printWidth != null) scene.printWidth = number(input.printWidth, 'print width (cm)', 40, 1);
  if (new Set(scene.objects.map((o) => o.id)).size !== scene.objects.length)
    throw new Error('Scene object identifiers must be unique.');
  const curves = new Set(scene.objects.filter((o) => o.kind === 'curve').map((o) => o.id));
  for (const o of scene.objects)
    if (o.kind === 'inset' && o.items.some((i) => i.kind === 'projection' && !curves.has(i.sourceId)))
      throw new Error('An inset projection needs its original space curve.');
  if (input.camera) {
    const c = input.camera;
    if (
      !Array.isArray(c.basis) ||
      c.basis.length !== 3 ||
      c.basis.some((row) => !Array.isArray(row) || row.length !== 2)
    )
      throw new Error('The camera needs three projected axes.');
    const basis = c.basis.map((row) => row.map((x) => number(x, 'camera basis', 10000)));
    const a = basis.map((v) => v[0]),
      b = basis.map((v) => v[1]);
    if (lengths(cross3(a, b)) < 1e-10) throw new Error('The camera basis must span the screen.');
    scene.camera = {
      basis,
      azimuth: number(c.azimuth ?? 38, 'camera reference angle', 36000),
      elevation: number(c.elevation ?? 23, 'camera reference elevation', 90),
    };
  }
  return scene;
}
export function validateScene(input) {
  const scene = normalized(input);
  resolveConstructions(scene.objects);
  return scene;
}

const blend = (a, b, t) =>
  '#' +
  [1, 3, 5]
    .map((i) =>
      Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
const interpolate = (a, b, t) => a.map((n, i) => n + (b[i] - n) * t);
function evaluator(o) {
  const coordinates = [o.x, o.y, o.z];
  const programs = coordinates.map(compileExpression);
  const checks = coordinates.map(branchRegions).filter(Boolean);
  return (vars) => {
    const point = programs.map((prog) => prog.evaluate(vars));
    if (point.some((v) => !Number.isFinite(v) || Math.abs(v) > 10000)) return null;
    if (checks.length) point.region = checks.map((fn) => fn(vars)).join(':');
    return point;
  };
}
function sampleSpaceCurve(o, interactive, draw) {
  const count = interactive ? Math.min(o.samples, 96) : o.samples,
    evaluate = evaluator(o);
  const sample = (f) => evaluate({ t: o.tmin + (o.tmax - o.tmin) * f });
  let run = [],
    any = false;
  function flush() {
    if (run.length >= 2) {
      draw(run);
      any = true;
    }
    run = [];
  }
  function segment(a, b, qa, qb, depth) {
    const mid = (a + b) / 2,
      qm = sample(mid);
    const split = !qa || !qb || !qm || qa.region !== qb.region || qa.region !== qm.region;
    if (split) {
      if (depth < 4 && (qa || qm || qb)) {
        segment(a, mid, qa, qm, depth + 1);
        segment(mid, b, qm, qb, depth + 1);
      } else flush();
      return;
    }
    if (!run.length) run.push(qa);
    run.push(qb);
  }
  let last = sample(0);
  for (let i = 1; i <= count; i++) {
    const next = sample(i / count);
    segment((i - 1) / count, i / count, last, next, 0);
    last = next;
  }
  flush();
  if (!any) throw new Error(o.name + ' has no finite points in this range.');
}

// Numerical curves and fields keep their local coordinates when the camera or
// object moves. Bound both retained vertices and entry count during live edits.
const equationCache = new Map();
let cachedVertices = 0;
const numericalTools = {
  curve: { run: sampleSpaceCurve, keys: ['x', 'y', 'z', 'tmin', 'tmax', 'samples'] },
  field: { run: vectorField, keys: ['fx', 'fy', 'fz', 'min', 'max', 'grid', 'factor', 'unit'] },
  implicit: { run: implicitMesh, keys: ['expression', 'level', 'min', 'max', 'samples', 'grid', 'fill'] },
};
function drawNumericalObject(o, interactive, draw) {
  const { run, keys } = numericalTools[o.kind];
  const key = JSON.stringify([o.kind, interactive, ...keys.map((field) => o[field])]);
  let entry = equationCache.get(key);
  if (entry) {
    equationCache.delete(key);
    equationCache.set(key, entry);
  } else {
    entry = { paths: [], vertices: 0 };
    run(o, interactive, (points, style) => {
      entry.paths.push({ points, style });
      entry.vertices += points.length;
    });
    if (entry.vertices <= 120000) {
      equationCache.set(key, entry);
      cachedVertices += entry.vertices;
      while (equationCache.size > 32 || cachedVertices > 120000) {
        const oldest = equationCache.keys().next().value;
        cachedVertices -= equationCache.get(oldest).vertices;
        equationCache.delete(oldest);
      }
    }
  }
  for (const { points, style } of entry.paths) draw(points, style);
}
export function curveProjection(curves, item, interactive = false) {
  const o = curves.get(item.sourceId);
  if (!o || o.kind !== 'curve') return null;
  const transform = objectTransform(o),
    i = 'xyz'.indexOf(item.plane[0]),
    j = 'xyz'.indexOf(item.plane[1]);
  const runs = [];
  drawNumericalObject(o, interactive, (points) =>
    runs.push(
      points.map((point) => {
        const xyz = transform.forward(point);
        return [xyz[i], xyz[j]];
      }),
    ),
  );
  return { ink: o.color, runs };
}
// Orbiting a chart changes its projection, while coordinates and domain gaps
// at each parameter pair remain exact. Reuse common sampling lattice points
// between frames; bounded maps also admit angle-dependent silhouette samples.
const chartSamplers = new Map();
function chartSampler(o) {
  const chartKey = JSON.stringify([o.x, o.y, o.z, o.umin, o.umax, o.vmin, o.vmax]);
  let sample = chartSamplers.get(chartKey);
  if (sample) {
    chartSamplers.delete(chartKey);
  } else {
    const evaluate = evaluator(o),
      samples = new Map();
    sample = (u, v) => {
      const uvKey = u + ',' + v;
      const cached = samples.get(uvKey);
      if (cached !== undefined) return cached;
      const point = evaluate({ u: o.umin + (o.umax - o.umin) * u, v: o.vmin + (o.vmax - o.vmin) * v });
      if (samples.size >= 6144) samples.delete(samples.keys().next().value);
      samples.set(uvKey, point);
      return point;
    };
    if (chartSamplers.size >= 16) chartSamplers.delete(chartSamplers.keys().next().value);
  }
  chartSamplers.set(chartKey, sample);
  return sample;
}
function parametricDefinition(o, camera) {
  return {
    p: { id: 'parametric', grid: o.grid, axes: false, ...camera },
    patches: 1,
    samples: o.samples,
    point: chartSampler(o),
  };
}
function circleVertices(o, interactive) {
  const n = o.normal.map((v) => v / lengths(o.normal));
  const near = Math.abs(n[2]) > 0.8 ? [1, 0, 0] : [0, 0, 1];
  const raw = cross3(n, near),
    first = raw.map((v) => v / lengths(raw)),
    second = cross3(n, first);
  const count = interactive ? 48 : 120;
  return Array.from({ length: count }, (_, i) => {
    const a = (tau * i) / count;
    return o.center.map((v, j) => v + o.radius * (first[j] * Math.cos(a) + second[j] * Math.sin(a)));
  });
}

export function sceneGeometry(input, { interactive = false, orbiting = false } = {}) {
  const s = normalized(input),
    objects = resolveConstructions(s.objects),
    camera = sceneCamera(s);
  const occluders = s.occlusion === 'dashed' && !s.camera ? sceneOccluders() : null;
  const paths = [],
    marks = [],
    faces = [],
    box = { left: Infinity, right: -Infinity, bottom: Infinity, top: -Infinity };
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  function project(point) {
    const q = camera.project(point);
    box.left = Math.min(box.left, q[0]);
    box.right = Math.max(box.right, q[0]);
    box.bottom = Math.min(box.bottom, q[1]);
    box.top = Math.max(box.top, q[1]);
    point.forEach((n, i) => {
      lo[i] = Math.min(lo[i], n);
      hi[i] = Math.max(hi[i], n);
    });
    return q;
  }
  function path(objectId, kind, xyz, style) {
    const screen = xyz.map(project);
    const result = {
      objectId,
      kind,
      xyz,
      points: screen.map((q) => q.slice(0, 2)),
      dash: null,
      arrow: false,
      closed: false,
      fill: null,
      opacity: 1,
      fillOpacity: 1,
      ...style,
    };
    if (result.fill && result.closed) {
      // Fills live behind the technical linework. Sort the faces toward the eye.
      const depth = screen.reduce((v, q) => v + q[2], 0) / screen.length;
      faces.push({ depth, path: { ...result, width: 0 } });
      if (result.width === 0) return;
      result.fill = null;
    }
    paths.push(result);
  }
  function mark(objectId, kind, xyz, text, ink, radius, opacity = 1) {
    const [x, y] = project(xyz);
    marks.push({ objectId, kind, xyz, x, y, text, ink, radius, opacity });
  }
  for (const o of objects) {
    if (!o.visible || o.kind === 'inset') continue;
    const transform = objectTransform(o);
    const depth = o.opacity > 0 ? occluders : null;
    const depthPoint = (p) => camera.project(transform.forward(p));
    const nativeDashLength = (3 * 96) / 72.27;
    const dash = o.dashed ? (s.camera ? nativeDashLength + ' ' + nativeDashLength : '4 3') : null;
    const draw = (points, opts = {}) =>
      path(o.id, o.kind, points.map(transform.forward), {
        ink: o.color,
        width: o.width,
        opacity: o.opacity,
        fillOpacity: o.fillOpacity,
        dash,
        ...opts,
      });
    if (o.kind === 'point' || o.kind === 'label') {
      mark(o.id, o.kind, transform.forward(o.at), o.text, o.color, o.radius ?? 0, o.opacity);
    } else if (o.kind === 'vector' || o.kind === 'segment') {
      draw([o.a, o.b], { arrow: o.kind === 'vector' });
    } else if (o.kind === 'polyline') draw(o.points);
    else if (o.kind === 'circle') {
      const points = circleVertices(o, interactive);
      if (o.fill) depth?.polygon(o.id, points, depthPoint);
      draw(points, { closed: true, fill: o.fill });
    } else if (o.kind === 'polygon' || o.kind === 'plane') {
      depth?.polygon(o.id, o.points, depthPoint);
      draw(o.points, { closed: true, fill: o.fill });
      if (o.kind === 'plane' && (o.points.length === 3 || o.points.length === 4)) {
        const [a, b, c, d] = o.points;
        const faint = { width: o.width * 0.6, ink: blend(o.color, '#ffffff', 0.4) };
        for (let i = 1; i < o.grid; i++) {
          const f = i / o.grid;
          draw([interpolate(a, b, f), interpolate(d || c, d ? c : b, f)], faint);
          draw([interpolate(a, d || c, f), interpolate(b, c, f)], faint);
          if (!d) draw([interpolate(a, b, f), interpolate(a, c, f)], faint);
        }
      }
    } else if (o.kind === 'box') {
      const vertices = Array.from({ length: 8 }, (_, bits) =>
        o.a.map((v, i) => (bits & (1 << i) ? o.b[i] : v)),
      );
      for (const idx of [0, 1, 2, 3, 4, 5, 6, 7])
        for (const bit of [1, 2, 4]) if (!(idx & bit)) draw([vertices[idx], vertices[idx | bit]]);
      if (o.fill || depth)
        for (const face of [
          [0, 1, 3, 2],
          [4, 5, 7, 6],
          [0, 4, 5, 1],
          [2, 6, 7, 3],
          [0, 2, 6, 4],
          [1, 3, 7, 5],
        ]) {
          const corners = face.map((i) => vertices[i]);
          depth?.polygon(o.id, corners, depthPoint, true);
          if (o.fill) draw(corners, { closed: true, fill: o.fill, width: 0 });
        }
    } else if (o.kind === 'implicit' && depth) {
      // Build its level-set triangles even when the artist wants only grid ink.
      drawNumericalObject({ ...o, fill: o.fill || '#ffffff' }, interactive, (points, style) => {
        if (style?.fill) depth.polygon(o.id, points, depthPoint, true, true);
        if (!style?.fill || o.fill) draw(points, style);
      });
    } else if (Object.hasOwn(numericalTools, o.kind)) drawNumericalObject(o, interactive, draw);
    else if (o.kind === 'surface' || o.kind === 'parametric') {
      const dir = transform.inverseDirection(camera.toward);
      const view = {
        axes: false,
        azimuth: (Math.atan2(dir[1], dir[0]) * 360) / tau,
        elevation: (Math.atan2(dir[2], Math.hypot(dir[0], dir[1])) * 360) / tau,
      };
      const def =
        o.kind === 'surface' ? surfaceDefinition({ ...o.surface, ...view }) : parametricDefinition(o, view);
      const visitWorldMesh = depth ? (mesh) => depth.grid(o.id, mesh, depthPoint) : null;
      const mesh = surfaceDefinitionScene(def, { interactive, orbiting, visitWorldMesh });
      for (const line of mesh.paths) {
        const tone = line.back ? 0.57 : line.kind === 'outline' ? -0.26 : line.kind === 'v' ? 0.18 : 0;
        const ink =
          o.color === teal ? line.ink : blend(o.color, tone >= 0 ? '#ffffff' : '#000000', Math.abs(tone));
        draw(line.xyz, {
          kind: line.back ? 'back' : line.kind,
          width: o.width * line.width,
          ink,
          dash: line.dash || dash,
        });
      }
      if (o.fill) {
        const density = orbiting ? Math.min(6, def.p.grid) : Math.min(interactive ? 12 : 24, def.p.grid * 2);
        for (let k = 0; k < def.patches; k++) {
          const rows = Array.from({ length: density + 1 }, (_, j) =>
            Array.from({ length: density + 1 }, (_, i) => def.point(i / density, j / density, k)),
          );
          for (let j = 0; j < density; j++)
            for (let i = 0; i < density; i++) {
              const quad = [rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]];
              if (quad.every((q) => q && q.region === quad[0].region))
                draw(quad, { closed: true, fill: o.fill, width: 0 });
            }
        }
      }
    }
  }
  const occupied = Number.isFinite(box.left);
  const worldSpan = occupied ? Math.max(...hi.map((v, i) => v - lo[i]), 0.5) : 3;
  const axisStart = paths.length;
  if (s.axes)
    for (let i = 0; i < 3; i++) {
      const a = zero(),
        b = zero(),
        end = zero();
      a[i] = occupied ? Math.min(-worldSpan * 0.12, lo[i] * 1.12) : -1.5;
      b[i] = occupied ? Math.max(worldSpan * 0.24, hi[i] * 1.14) : 1.5;
      end[i] = b[i] + worldSpan * 0.05;
      const style = s.axisStyle,
        ink = style?.color ?? metal,
        label = style?.labels[i] ?? 'xyz'[i];
      path(null, 'axis', [a, b], { ink, width: style?.width ?? 0.75, arrow: style?.arrows !== false });
      if (label) mark(null, 'label', end, label, ink, 0);
    }
  const orderedPaths = [
    ...faces.sort((a, b) => a.depth - b.depth).map((f) => f.path),
    ...paths.slice(axisStart),
    ...paths.slice(0, axisStart),
  ];
  const paint = occluders
    ? occluders.split(orderedPaths, camera.project, (color) => blend(color, '#ffffff', 0.47))
    : orderedPaths;
  if (!Number.isFinite(box.left)) Object.assign(box, { left: -2, right: 2, bottom: -2, top: 2 });
  for (const [a, b] of [
    ['left', 'right'],
    ['bottom', 'top'],
  ])
    if (box[b] - box[a] < 0.001) {
      box[a] -= 0.25;
      box[b] += 0.25;
    }
  const ordered = [...paint, ...marks];
  if (s.camera) {
    // Native pictures use painter's order, e.g. a later filled face can mask
    // an earlier node. Stable sorting retains each object's face/edge order.
    const zOrder = new Map(objects.map((obj, index) => [obj.id, index]));
    ordered.sort((a, b) => (zOrder.get(a.objectId) ?? -1) - (zOrder.get(b.objectId) ?? -1));
  }
  const curves = new Map(objects.filter((o) => o.kind === 'curve').map((o) => [o.id, o]));
  const insetFrames = appendInsets(
    objects.filter((o) => o.kind === 'inset' && o.visible),
    camera,
    box,
    paint,
    marks,
    ordered,
    interactive,
    occupied || s.axes,
    (item) => curveProjection(curves, item, interactive),
  );
  return { basis: camera.basis, bounds: box, paths: paint, marks, paint: ordered, insetFrames };
}
