import { worldPoint } from './scene3d-coordinates.mjs';

const points = ['point', 'midpoint', 'foot', 'intersection'];
const planes = ['plane'];
const input = (key, label, kinds) => ({ key, label, kinds });
export const constructionTools = [
  {
    kind: 'midpoint',
    label: 'Midpoint',
    inputs: [input('a', 'First point', points), input('b', 'Second point', points)],
  },
  {
    kind: 'foot',
    label: 'Perpendicular foot',
    inputs: [input('point', 'Point', points), input('plane', 'Plane', planes)],
  },
  {
    kind: 'intersection',
    label: 'Line–plane intersection',
    inputs: [input('line', 'Line through', ['segment', 'vector']), input('plane', 'Plane', planes)],
  },
  {
    kind: 'section',
    label: 'Ellipsoid section',
    inputs: [input('ellipsoid', 'Ellipsoid', ['surface']), input('plane', 'Cutting plane', planes)],
  },
];
const tools = new Map(constructionTools.map((t) => [t.kind, t]));
export function constructionDefaults(kind) {
  const tool = tools.get(kind);
  return tool ? { refs: Object.fromEntries(tool.inputs.map(({ key }) => [key, ''])), text: '' } : null;
}
export function constructionCandidates(input, objects) {
  return objects.filter(
    (o) => input.kinds.includes(o.kind) && (input.key !== 'ellipsoid' || o.surface?.id === 'ellipsoid'),
  );
}
export function makeConstruction(kind, objects, selectedId) {
  const tool = tools.get(kind);
  if (!tool) throw new Error('Unknown construction.');
  const refs = {};
  for (const field of tool.inputs) {
    const list = constructionCandidates(field, objects).filter((o) => !Object.values(refs).includes(o.id));
    const match = list.find((o) => o.id === selectedId) || list[0];
    if (!match) throw new Error('Add ' + field.label.toLowerCase() + ' geometry first.');
    refs[field.key] = match.id;
  }
  return {
    id:
      globalThis.crypto?.randomUUID?.() ??
      'c-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2),
    kind,
    name: tool.label,
    visible: true,
    origin: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    width: 1.4,
    color: '#a14831',
    opacity: 1,
    fillOpacity: 0.15,
    refs,
    text: '',
  };
}
export function validateConstruction(o) {
  const t = tools.get(o.kind);
  if (!t) throw new Error('Unknown construction type.');
  const refs = {};
  for (const f of t.inputs) {
    const id = o.refs?.[f.key];
    if (typeof id !== 'string' || !id || id.length > 128)
      throw new Error('Choose ' + f.label.toLowerCase() + '.');
    refs[f.key] = id;
  }
  return { ...o, refs, text: String(o.text ?? ''), origin: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
}
const add = (a, b) => a.map((v, i) => v + b[i]);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const times = (a, n) => a.map((v) => v * n);
const dot = (a, b) => a.reduce((acc, v, i) => acc + v * b[i], 0);
const cross = ([a, b, c], [x, y, z]) => [b * z - c * y, c * x - a * z, a * y - b * x];
const norm = (a) => Math.hypot(...a);
const unit = (a) => times(a, 1 / norm(a));

function construct(o, sources) {
  const pointAt = (item) => worldPoint(item, item.at);
  const reject = (message) => ({ ...o, kind: 'point', at: [0, 0, 0], visible: false, unavailable: message });
  const point = (at) => ({ ...o, kind: 'point', at, radius: 3 });
  if (Object.values(sources).some((s) => s.unavailable)) return reject('An input construction is undefined.');
  if (o.kind === 'midpoint') return point(times(add(pointAt(sources.a), pointAt(sources.b)), 0.5));
  const p = sources.plane,
    [base, b, c] = p.points.map((x) => worldPoint(p, x));
  const normal = cross(sub(b, base), sub(c, base));
  if (norm(normal) <= 1e-12) return reject('The plane needs three noncollinear points.');
  const n = unit(normal);
  if (o.kind === 'foot') {
    const x = pointAt(sources.point);
    return point(sub(x, times(n, dot(sub(x, base), n))));
  }
  if (o.kind === 'intersection') {
    const line = sources.line,
      a = worldPoint(line, line.a),
      d = sub(worldPoint(line, line.b), a);
    const denominator = dot(n, d);
    if (Math.abs(denominator) <= 1e-12 * Math.max(1, norm(d)))
      return reject('The line has no unique intersection with the plane.');
    return point(add(a, times(d, dot(n, sub(base, a)) / denominator)));
  }
  // Pull the plane back into unit-sphere coordinates. Its intersection there
  // is a circle; mapping it forward gives the section of an affine ellipsoid.
  const e = sources.ellipsoid,
    origin = worldPoint(e, [0, 0, 0]),
    radii = [e.surface.a, e.surface.b, e.surface.c];
  const columns = radii.map((r, i) =>
    sub(
      worldPoint(
        e,
        [0, 1, 2].map((j) => (i === j ? r : 0)),
      ),
      origin,
    ),
  );
  const N = columns.map((col) => dot(n, col)),
    m = norm(N);
  if (m <= 1e-12) return reject('The ellipsoid is degenerate.');
  const axis = unit(N),
    h = dot(n, sub(base, origin)) / m;
  if (Math.abs(h) > 1 + 1e-10) return reject('The plane misses the ellipsoid.');
  const center = times(axis, Math.max(-1, Math.min(1, h)));
  const toWorld = (v) => columns.reduce((sum, col, i) => add(sum, times(col, v[i])), origin);
  const radius = Math.sqrt(Math.max(0, 1 - h * h));
  if (radius <= 1e-6) return point(toWorld(center));
  const u = unit(cross(axis, Math.abs(axis[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0])),
    v = cross(axis, u);
  const loop = Array.from({ length: 128 }, (_, i) => {
    const angle = (2 * Math.PI * i) / 128;
    return toWorld(add(center, times(add(times(u, Math.cos(angle)), times(v, Math.sin(angle))), radius)));
  });
  return { ...o, kind: 'polyline', points: [...loop, loop[0]] };
}

export function resolveConstructions(objects) {
  const byId = new Map(objects.map((o) => [o.id, o])),
    resolved = new Map(),
    active = new Set();
  function resolve(o) {
    if (!tools.has(o.kind)) return o;
    if (resolved.has(o.id)) return resolved.get(o.id);
    if (active.has(o.id)) throw new Error('Construction references form a cycle.');
    active.add(o.id);
    const sources = {};
    for (const field of tools.get(o.kind).inputs) {
      const source = byId.get(o.refs?.[field.key]);
      if (!source || !constructionCandidates(field, [source]).length)
        throw new Error('Choose a valid ' + field.label.toLowerCase() + ' for ' + o.name + '.');
      sources[field.key] = resolve(source);
    }
    const result = construct(o, sources);
    active.delete(o.id);
    resolved.set(o.id, result);
    return result;
  }
  return objects.map(resolve);
}
export function constructionStatus(o, objects) {
  if (!tools.has(o.kind)) return '';
  try {
    return resolveConstructions(objects).find((s) => s.id === o.id)?.unavailable || '';
  } catch (e) {
    return e.message;
  }
}
export function removeSceneObject(objects, id) {
  const resolved = resolveConstructions(objects);
  const removed = new Set([id]);
  // Freeze direct dependents at their last defined position. An undefined
  // construction has no geometry to freeze, so remove its undefined descendants.
  const result = objects.slice();
  let changed;
  do {
    changed = false;
    for (let i = 0; i < result.length; i++) {
      const o = result[i];
      if (!removed.has(o.id) && tools.has(o.kind) && Object.values(o.refs).some((key) => removed.has(key))) {
        if (resolved[i].unavailable) removed.add(o.id);
        else {
          const { refs, unavailable, ...staticObject } = resolved[i];
          result[i] = staticObject;
        }
        changed = true;
      }
    }
  } while (changed);
  return result
    .filter((o) => !removed.has(o.id))
    .map((o) => {
      if (o.kind !== 'inset' || !o.items.some((i) => i.kind === 'projection' && removed.has(i.sourceId)))
        return o;
      return { ...o, items: o.items.filter((i) => i.kind !== 'projection' || !removed.has(i.sourceId)) };
    });
}
