import { attachViewportGestures, isMacPlatform } from './viewport-gestures.mjs';
import { presetById } from './shape-presets.mjs';
import { resizeImage } from './picture-image.mjs';
import {
  add,
  sub,
  mul,
  dot,
  cross,
  distance,
  unit,
  perp,
  clamp,
  start,
  end,
  clone,
  isEdge,
  onEdge,
  labelPosition,
  closestEdge,
  projected,
  bounds,
  combinedBounds,
  center,
  translate,
  intersections,
  commonTangents,
  resolveRelations,
  presetHit,
} from './geometry.mjs';
import { pointCandidates, snapTranslation } from './snapping.mjs';
import { normalizeGrid, visibleGrid, nearestGridVertex } from './grid.mjs';
import { createRenderer, handles, CSS_PER_CM } from './canvas-render.mjs';

const DRAW_TOOLS = new Set([
  'point',
  'circle',
  'rect',
  'ellipse',
  'line',
  'arrow',
  'curve',
  'label',
  'path',
]);
const uid = (prefix) =>
  prefix +
  '-' +
  (globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + '-' + Math.random().toString(36).slice(2));
const coords = (p) => ({ x: p.x, y: p.y });
const distinct = (a) => [...new Set(a)];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function copyObjects(input, existing, reservedNames = [], offset = null) {
  if (!Array.isArray(input) || !input.length) return [];
  const validPoint = (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y);
  const remap = new Map();
  for (const o of input) {
    const supported = o && (o.type === 'preset' ? presetById(o.preset) : DRAW_TOOLS.has(o.type));
    if (!validPoint(o) || !supported || typeof o.id !== 'string' || remap.has(o.id)) return [];
    if (o.text != null && typeof o.text !== 'string') return [];
    if ((isEdge(o) || o.type === 'rect' || o.type === 'preset') && !validPoint(end(o))) return [];
    if (o.type === 'curve' && ![o.c1x, o.c1y, o.c2x, o.c2y].every(Number.isFinite)) return [];
    if (o.type === 'circle' && !(Number.isFinite(o.r) && o.r >= 0)) return [];
    if (o.type === 'ellipse' && ![o.rx, o.ry].every((r) => Number.isFinite(r) && r >= 0))
      return [];
    if (o.type === 'path' && !(Array.isArray(o.points) && o.points.length > 1 && o.points.every(validPoint)))
      return [];
    remap.set(o.id, uid('obj'));
  }
  const names = new Set([...existing.map((o) => o.name), ...reservedNames]);
  const groups = new Map();
  const first = input[0];
  // Repeat pastes form a diagonal stack so each new copy can be picked immediately.
  const occupied = new Set();
  for (const o of offset ? [] : existing) {
    if (o.type !== first.type) continue;
    const step = Math.round((o.x - first.x) / 0.3);
    if (
      step > 0 &&
      Math.abs(o.x - first.x - step * 0.3) < 0.0001 &&
      Math.abs(o.y - first.y + step * 0.3) < 0.0001
    )
      occupied.add(step);
  }
  let step = 1;
  while (occupied.has(step)) step++;
  return input.map((original) => {
    const o = clone(original);
    o.id = remap.get(original.id);
    if (o.type === 'point' && o.sourceRaw && !o.pointMarker) o.pointMarker = false;
    for (const field of ['source', 'sourceRaw', 'sourceStart', 'sourceEnd', 'contacts', 'unresolved'])
      delete o[field];
    if (typeof o.name === 'string' && /^[\w:-]+$/.test(o.name)) {
      const name = o.name;
      if (names.has(name)) {
        o.name = name + '-copy';
        let index = 2;
        while (names.has(o.name)) o.name = name + '-copy' + index++;
      }
      names.add(o.name);
    } else delete o.name;
    if (o.group) {
      if (!groups.has(o.group)) groups.set(o.group, uid('group'));
      o.group = groups.get(o.group);
    }
    for (const field of ['startRef', 'endRef', 'anchorRef']) {
      const ref = o[field];
      if (!ref) continue;
      if (remap.has(ref.id) && typeof ref.anchor === 'string') ref.id = remap.get(ref.id);
      else delete o[field];
    }
    const c = o.constraint;
    if (c) {
      if (remap.has(c.a) && (!c.b || remap.has(c.b))) {
        c.a = remap.get(c.a);
        if (c.b) c.b = remap.get(c.b);
      } else delete o.constraint;
    }
    return translate(o, offset || { x: step * 0.3, y: -step * 0.3 });
  });
}

const toolPreset = (tool) => (tool.startsWith('shape:') ? presetById(tool.slice(6)) : null);

function presetInBox(preset, a, b, id) {
  const x = Math.min(a.x, b.x),
    y = Math.min(a.y, b.y);
  const x2 = Math.max(a.x, b.x),
    y2 = Math.max(a.y, b.y);
  const base = { id, stroke: '#302b26', fill: 'none', width: 0.65 };
  if (preset.id === 'rect') return { ...base, type: 'rect', x, y, x2, y2 };
  if (preset.id === 'circle' || preset.id === 'ellipse') {
    const rx = (x2 - x) / 2,
      ry = (y2 - y) / 2;
    return {
      ...base,
      type: preset.id,
      x: x + rx,
      y: y + ry,
      ...(preset.id === 'circle' ? { r: rx } : { rx, ry }),
    };
  }
  return { ...base, type: 'preset', preset: preset.id, x, y, x2, y2 };
}

export function presetAt(id, center = { x: 0, y: 0 }, maxSize = 2.4, objectId = uid('obj')) {
  const preset = presetById(id);
  if (!preset) return;
  const w = (maxSize * Math.min(1, preset.aspect)) / 2,
    h = (maxSize * Math.min(1, 1 / preset.aspect)) / 2;
  return presetInBox(
    preset,
    { x: center.x - w, y: center.y - h },
    { x: center.x + w, y: center.y + h },
    objectId,
  );
}

// Preserve the outward drag direction when locking the box to its natural proportions.
function aspectCorner(a, p, aspect) {
  const d = sub(p, a),
    width = Math.max(Math.abs(d.x), Math.abs(d.y) * aspect);
  return { x: a.x + (Math.sign(d.x) || 1) * width, y: a.y + ((Math.sign(d.y) || 1) * width) / aspect };
}
function makeObject(tool, a, b, id = uid('obj')) {
  const base = { id, type: tool, ...coords(a), stroke: '#302b26', fill: 'none', width: 0.65 };
  if (tool === 'circle') base.r = distance(a, b);
  if (tool === 'ellipse') {
    base.rx = Math.abs(b.x - a.x);
    base.ry = Math.abs(b.y - a.y);
  }
  if (tool === 'rect' || isEdge(base)) {
    base.x2 = b.x;
    base.y2 = b.y;
  }
  if (tool === 'curve') {
    const v = sub(b, a),
      n = mul(perp(v), 0.23),
      c1 = add(add(a, mul(v, 1 / 3)), n),
      c2 = add(add(a, mul(v, 2 / 3)), n);
    Object.assign(base, { c1x: c1.x, c1y: c1.y, c2x: c2.x, c2y: c2.y });
  }
  if (tool === 'label') base.text = '$x$';
  return base;
}
function touches(o, p, tol) {
  if (o.unresolved) return false;
  const b = bounds(o);
  if (o.image)
    return p.x >= b.left - tol && p.x <= b.right + tol && p.y >= b.bottom - tol && p.y <= b.top + tol;
  let labelBounds = null;
  if (o.text) {
    const q = labelPosition(o),
      w = Math.max(
        0.18,
        o.text.replace(/\\[a-zA-Z]+/g, 'm').replace(/[$^_{}]/g, '').length * 0.085,
      );
    labelBounds = Math.abs(p.x - q.x) <= w + tol && Math.abs(p.y - q.y) <= 0.16 + tol;
  }
  if (labelBounds) return true;
  if (p.x < b.left - tol || p.x > b.right + tol || p.y < b.bottom - tol || p.y > b.top + tol)
    return false;
  if (isEdge(o)) return distance(p, closestEdge(o, p)) <= tol;
  if (o.type === 'preset') return presetHit(o, p, tol);
  if (o.type === 'path') {
    const pts = o.points || [];
    if (pts.some((q, i) => i > 0 && distance(p, projected(p, pts[i - 1], q)) <= tol)) return true;
    if (o.closed && pts.length > 2) {
      if (distance(p, projected(p, pts[pts.length - 1], pts[0])) <= tol) return true;
      if (o.fill && o.fill !== 'none') {
        let inside = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const a = pts[i],
            b = pts[j];
          if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x)
            inside = !inside;
        }
        return inside;
      }
    }
    return false;
  }
  if (o.type === 'circle' || o.type === 'ellipse') {
    const rx = o.rx ?? o.r,
      ry = o.ry ?? o.r;
    if (!rx || !ry) return distance(p, o) < tol;
    const d = Math.hypot((p.x - o.x) / rx, (p.y - o.y) / ry);
    return o.fill && o.fill !== 'none'
      ? d <= 1 + tol / Math.min(rx, ry)
      : Math.abs(d - 1) * Math.min(rx, ry) <= tol || distance(p, o) < tol;
  }
  if (o.type === 'rect' && (!o.fill || o.fill === 'none'))
    return (
      Math.min(
        Math.abs(p.x - b.left),
        Math.abs(p.x - b.right),
        Math.abs(p.y - b.bottom),
        Math.abs(p.y - b.top),
        distance(p, center(o)),
      ) <= tol
    );
  return true;
}

export function createCanvas(svg, callbacks = {}) {
  let objects = [],
    selected = new Set(),
    tool = 'select',
    snapEnabled = true,
    grid = normalizeGrid(false),
    paperWidth = 14,
    view = { cx: 0, cy: 0, scale: CSS_PER_CM };
  let interaction = null,
    draft = null,
    snap = null,
    guides = [],
    marquee = null,
    editGroup = null,
    editing = false;
  let layoutPreview = null,
    markKey = false;
  const mac = isMacPlatform();
  const coarsePointer = matchMedia('(pointer: coarse)');
  const snapOptions = { geometry: true, guides: true, grid: true };
  const labelMetrics = new Map();
  let revision = 0,
    scheduled = 0,
    lastScreen = null,
    spaceDown = false,
    cycleIndex = 0,
    stable = null,
    path = null,
    pinch = null,
    pendingTap = null,
    touchSelection = null,
    queuedFit = false;
  const pointers = new Map(),
    paint = createRenderer(svg, {
      ...callbacks,
      onLabelMetrics: (id, metrics) => labelMetrics.set(id, metrics),
    });
  const status = (message) => callbacks.onStatus?.(message);
  const box = () => svg.getBoundingClientRect();
  const screen = (e) => {
    const r = box();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  function world(p) {
    return {
      x: view.cx + (p.x - svg.clientWidth / 2) / view.scale,
      y: view.cy - (p.y - svg.clientHeight / 2) / view.scale,
    };
  }
  function render() {
    scheduled = 0;
    paint({
      objects,
      selected,
      view,
      snap,
      guides,
      marquee,
      grid,
      width: svg.clientWidth,
      height: svg.clientHeight,
      paperWidth,
      draft,
      editing,
      revision,
      layoutPreview,
      markKey,
      coarse: coarsePointer.matches,
    });
  }
  function redraw() {
    if (!scheduled) scheduled = requestAnimationFrame(render);
  }
  function viewChanged() {
    callbacks.onView?.({ ...view });
    redraw();
  }
  function setSelection(ids, notify = false) {
    layoutPreview = null;
    selected = new Set(ids.filter((id) => objects.some((o) => o.id === id)));
    editing = false;
    if (notify) {
      // Opening the inspector may resize the board in the middle of a press.
      // Keep the picked world point under the pointer when that happens.
      const before = box();
      callbacks.onSelect?.([...selected]);
      const after = box();
      const dx = (after.left + after.right - before.left - before.right) / 2;
      const dy = (after.top + after.bottom - before.top - before.bottom) / 2;
      if (dx || dy) {
        view.cx += dx / view.scale;
        view.cy -= dy / view.scale;
        viewChanged();
      }
    }
    redraw();
  }
  const selectedObjects = () => objects.filter((o) => selected.has(o.id));
  const editableObjects = () => selectedObjects().filter((o) => !o.locked && !o.unresolved);
  function groupIds(o) {
    return !o.group || editGroup === o.group
      ? [o.id]
      : objects.filter((p) => p.group === o.group).map((p) => p.id);
  }
  function clearGuides() {
    layoutPreview = null;
    stable = null;
    snap = null;
    guides = [];
    cycleIndex = 0;
  }
  function setTool(next) {
    if (!['select', 'pan', ...DRAW_TOOLS].includes(next) && !toolPreset(next)) return;
    cancel(false);
    tool = next;
    svg.dataset.tool = tool;
    svg.style.cursor = tool === 'select' ? 'default' : tool === 'pan' ? 'grab' : 'crosshair';
    callbacks.onTool?.(tool);
    redraw();
  }
  function publish(next, reason, ids) {
    objects = resolveRelations(next);
    clearGuides();
    draft = null;
    marquee = null;
    if (ids) setSelection(ids);
    else selected = new Set([...selected].filter((id) => next.some((o) => o.id === id)));
    const desiredIds = [...selected];
    callbacks.onChange?.(clone(objects), reason);
    // Hosts may synchronously parse the source and redraw their previous selection.
    if (ids) setSelection(desiredIds, true);
    redraw();
  }
  function rollbackDrag() {
    if (interaction?.base) objects = interaction.base;
    if (interaction?.copies) setSelection(interaction.originalSelection, true);
  }
  function cancel(announce = true) {
    rollbackDrag();
    pendingTap = null;
    if (pinch) {
      pinch = null;
      pointers.clear();
    }
    interaction = null;
    path = null;
    draft = null;
    marquee = null;
    clearGuides();
    if (announce) status('Canceled');
    redraw();
  }
  function fit(onlySelected = false) {
    if (!svg.clientWidth || !svg.clientHeight) {
      queuedFit = true;
      return;
    }
    const items = (onlySelected ? selectedObjects() : objects).filter((o) => !o.unresolved),
      b = combinedBounds(items);
    const w = svg.clientWidth,
      h = svg.clientHeight;
    view = b
      ? {
          cx: b.x,
          cy: b.y,
          scale: clamp(
            Math.min(
              (w - 80) / Math.max(1.5, b.width + 0.7),
              (h - 72) / Math.max(1.5, b.height + 0.7),
            ),
            5,
            180,
          ),
        }
      : {
          cx: 0,
          cy: 0,
          scale: clamp(Math.min((w - 42) / paperWidth, (h - 40) / (paperWidth * 0.72)), 6, 110),
        };
    viewChanged();
  }
  function zoom(factor, p = { x: svg.clientWidth / 2, y: svg.clientHeight / 2 }) {
    const q = world(p);
    view.scale = clamp(view.scale * factor, 3, 900);
    const after = world(p);
    view.cx += q.x - after.x;
    view.cy += q.y - after.y;
    viewChanged();
  }
  function hitList(p, tol = 7 / view.scale) {
    return [...objects].reverse().filter((o) => touches(o, p, tol));
  }
  function nextStackTarget(hits) {
    const seen = new Set();
    const layers = hits.filter((o) => {
      const key = o.group && o.group !== editGroup ? 'group:' + o.group : 'object:' + o.id;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const current = layers.findIndex((o) => selected.has(o.id));
    if (!layers.length || (layers.length === 1 && current !== -1)) return null;
    return layers[(current + 1) % layers.length];
  }
  function contextSelection(e) {
    const hit = hitList(world(screen(e)))[0];
    if (!hit) setSelection([], true);
    else if (!selected.has(hit.id)) setSelection(groupIds(hit), true);
    return [...selected];
  }
  function match(p, from, exclude = [], allow = true) {
    if (!snapEnabled || !allow) {
      clearGuides();
      return p;
    }
    const tol = (interaction?.touch ? 14 : 8) / view.scale;
    const candidates = pointCandidates(
      snapOptions.geometry ? objects.filter((o) => !exclude.includes(o.id)) : [],
      p,
      tol * 1.6,
      from,
      snapOptions.grid && visibleGrid(grid, view.scale) ? grid : null,
    );
    const nearby = candidates.filter((candidate) => candidate.d <= tol);
    if (!nearby.length) cycleIndex = 0;
    let chosen = nearby[cycleIndex % Math.max(1, nearby.length)];
    if (stable && !cycleIndex) {
      const previous = candidates.find((c) => c.kind === stable.kind && distance(c, stable) < 1e-6);
      if (previous && (!chosen || previous.priority <= chosen.priority)) chosen = previous;
    }
    stable = chosen;
    snap = chosen;
    return chosen || p;
  }
  function finishDrawing() {
    if (path) {
      if (path.points.length < 2) {
        cancel();
        return false;
      }
      const result = { ...path, points: path.points.map(coords) };
      path = null;
      interaction = null;
      publish([...objects, result], 'Draw path', [result.id]);
      return true;
    }
    if (!interaction || !draft) return false;
    const o = draft,
      preset = toolPreset(tool);
    interaction = null;
    if (
      (o.type === 'circle' && o.r < 1e-6) ||
      (o.type === 'ellipse' && Math.min(o.rx, o.ry) < 1e-6) ||
      ((isEdge(o) || o.type === 'rect') && distance(o, end(o)) < 1e-6)
    ) {
      cancel();
      return false;
    }
    if (preset) setTool('select');
    publish([...objects, o], 'Draw ' + (preset?.label ?? o.type), [o.id]);
    return true;
  }
  function stamp(preset, center, objectId) {
    // Keep the default legible, even when the board is zoomed far in.
    const size = Math.min(2.4, (Math.min(svg.clientWidth, svg.clientHeight) * 0.6) / view.scale);
    return presetAt(preset.id, center, size, objectId);
  }
  function placeStamp(preset, center) {
    const shape = stamp(preset, center);
    setTool('select');
    publish([...objects, shape], 'Draw ' + preset.label, [shape.id]);
    return true;
  }
  function drawTo(raw, event = {}) {
    const g = interaction;
    if (!g) return;
    let q = match(raw, g.a, [], !event.altKey);
    const preset = toolPreset(tool);
    if (preset) {
      if (
        preset.id === 'circle' ||
        preset.id === 'square' ||
        event.shiftKey ||
        Math.min(Math.abs(q.x - g.a.x), Math.abs(q.y - g.a.y)) < 1e-5
      ) {
        q = aspectCorner(g.a, q, preset.aspect);
        snap = null;
      }
      draft = g.dragged ? presetInBox(preset, g.a, q, g.id) : stamp(preset, g.a, g.id);
      g.b = q;
      redraw();
      return;
    }
    if (event.shiftKey) {
      const d = sub(q, g.a),
        angle = (Math.round(Math.atan2(d.y, d.x) / (Math.PI / 12)) * Math.PI) / 12;
      if (tool === 'rect' || tool === 'ellipse') {
        const size = Math.max(Math.abs(d.x), Math.abs(d.y));
        q = { x: g.a.x + (Math.sign(d.x) || 1) * size, y: g.a.y + (Math.sign(d.y) || 1) * size };
      } else q = add(g.a, mul({ x: Math.cos(angle), y: Math.sin(angle) }, distance(g.a, q)));
      snap = null;
    }
    draft = makeObject(tool, g.a, q, g.id);
    if (isEdge(draft)) {
      if (g.a.ref) draft.startRef = { ...g.a.ref };
      if (q.ref) draft.endRef = { ...q.ref };
    }
    g.b = q;
    redraw();
  }
  function moveHandle(o, h, raw, e) {
    const q = match(raw, null, [o.id], !e.altKey),
      p = coords(q);
    if (h === 'start' || h === 'end') {
      const k = h === 'start' ? 'startRef' : 'endRef';
      delete o[k];
      delete o.constraint;
      if (q.ref) o[k] = { ...q.ref };
      if (h === 'start') {
        o.x = p.x;
        o.y = p.y;
      } else {
        o.x2 = p.x;
        o.y2 = p.y;
      }
    } else if (h === 'image-size') {
      const ratio = o.image.height / o.image.width;
      resizeImage(o, Math.max(0.01, (2 * (p.x - o.x + (o.y - p.y) * ratio)) / (1 + ratio * ratio)));
    } else if (h === 'radius') o.r = Math.max(0.005, distance(o, p));
    else if (h === 'rx') o.rx = Math.max(0.005, Math.abs(p.x - o.x));
    else if (h === 'ry') o.ry = Math.max(0.005, Math.abs(p.y - o.y));
    else if (h === 'c1' || h === 'c2') {
      o[h + 'x'] = p.x;
      o[h + 'y'] = p.y;
    } else if (h.startsWith('corner-')) {
      const k = h.slice(-1);
      const x = k === 'a' || k === 'c' ? 'x' : 'x2';
      const y = k === 'a' || k === 'd' ? 'y' : 'y2';
      let corner = p;
      if (o.type === 'preset') {
        const opposite = { x: o[x === 'x' ? 'x2' : 'x'], y: o[y === 'y' ? 'y2' : 'y'] };
        if (e.shiftKey || o.preset === 'square')
          corner = aspectCorner(opposite, p, Math.abs((o.x2 - o.x) / (o.y2 - o.y)));
        for (const [axis, key] of [
          ['x', x],
          ['y', y],
        ]) {
          const delta = corner[axis] - opposite[axis];
          if (Math.abs(delta) < 0.001)
            corner[axis] =
              opposite[axis] + (Math.sign(delta) || Math.sign(o[key] - opposite[axis]) || 1) * 0.001;
        }
      }
      o[x] = corner.x;
      o[y] = corner.y;
    } else if (h.startsWith('vertex-')) {
      o.points[Number(h.slice(7))] = p;
    } else if (h === 'label') {
      const foot = closestEdge(o, raw);
      o.labelPos =
        snapEnabled && !e.altKey && Math.abs(foot.t - 0.5) < 0.04 ? 0.5 : clamp(foot.t, 0.02, 0.98);
      const v = sub(onEdge(o, foot.t + 0.001), onEdge(o, foot.t - 0.001));
      o.labelSide = cross(v, sub(raw, foot)) >= 0 ? 1 : -1;
      o.labelOffset = Math.max(0.12, distance(raw, foot));
      snap = o.labelPos === 0.5 ? { ...onEdge(o, 0.5), kind: 'Midpoint' } : null;
    }
    resolveRelations(objects);
  }
  function moveSelection(g, p, e) {
    if (g.duplicate && !g.copies) {
      const originals = editableObjects();
      const copies = copyObjects(originals, g.base, callbacks.reservedNodeNames?.() || [], { x: 0, y: 0 });
      if (!copies.length) return;
      g.copies = copies;
      g.target = g.copies[originals.findIndex((o) => o.id === g.target)]?.id;
      g.originalSelection = [...selected];
      objects = [...g.base, ...g.copies];
      setSelection(g.copies.map((o) => o.id));
    }
    objects = clone(g.copies ? [...g.base, ...g.copies] : g.base);
    let delta = sub(p, g.a);
    if (e.shiftKey)
      delta = Math.abs(delta.x) >= Math.abs(delta.y) ? { x: delta.x, y: 0 } : { x: 0, y: delta.y };
    const chosen = editableObjects();
    if (!chosen.length) return;
    let primary = clone(chosen.find((o) => o.id === g.target) || chosen[0]);
    if (chosen.length > 1) {
      const b = combinedBounds(chosen);
      primary = { type: 'rect', x: b.left, y: b.bottom, x2: b.right, y2: b.top };
    }
    translate(primary, delta);
    snap = null;
    guides = [];
    if (snapEnabled && !e.altKey) {
      const align = snapTranslation(
        primary,
        objects.filter((o) => !selected.has(o.id) && !o.unresolved),
        8 / view.scale,
        { ...snapOptions, labelMetrics },
      );
      delta = add(delta, align.delta);
      snap = align.snap;
      guides = align.guides;
      if (!snap && !e.shiftKey && snapOptions.grid && visibleGrid(grid, view.scale)) {
        const vertex = nearestGridVertex(primary, grid);
        if (distance(primary, vertex) <= (g.touch ? 14 : 8) / view.scale) {
          delta = add(delta, sub(vertex, primary));
          snap = { ...vertex, kind: 'Grid' };
        }
      }
    }
    for (const o of chosen) {
      for (const key of ['startRef', 'endRef', 'anchorRef']) {
        const ref = o[key];
        if (!ref || selected.has(ref.id)) continue;
        if (o.type === 'label' && key === 'anchorRef' && !e.altKey) {
          ref.dx = (ref.dx || 0) + delta.x;
          ref.dy = (ref.dy || 0) + delta.y;
        } else delete o[key];
      }
      if (o.constraint?.type === 'tangent-circle' && !selected.has(o.constraint.a)) {
        const a = objects.find((obj) => obj.id === o.constraint.a);
        if (a) {
          const v = sub(add(o, delta), a);
          o.constraint.angle = Math.atan2(v.y, v.x);
        }
      }
      translate(o, delta);
    }
    resolveRelations(objects);
  }
  function updateInteraction(e) {
    if (!interaction) return;
    const s = screen(e),
      p = world(s),
      g = interaction;
    const threshold = g.optionPick ? 4 : toolPreset(tool) && g.touch ? 5 : 2;
    if (distance(s, g.screen || s) > threshold) g.dragged = true;
    if (g.mode === 'pan') {
      view.cx = g.camera.cx - (s.x - g.screen.x) / view.scale;
      view.cy = g.camera.cy + (s.y - g.screen.y) / view.scale;
      viewChanged();
    } else if (g.mode === 'marquee') {
      marquee = { a: g.a, b: p };
      redraw();
    } else if (g.mode === 'draw') drawTo(p, e);
    else if (g.mode === 'move' && g.dragged) {
      moveSelection(g, p, e);
      redraw();
    } else if (g.mode === 'handle' && g.dragged) {
      objects = clone(g.base);
      const o = objects.find((o) => o.id === g.target);
      if (o) moveHandle(o, g.handle, p, e);
      redraw();
    }
  }

  function measurePinch() {
    const [a, b] = [...pointers.values()];
    pinch.distance = distance(a, b) || 1;
    pinch.camera = { ...view };
    pinch.world = world(mul(add(a, b), 0.5));
  }
  function down(e) {
    if (e.button !== 0 && e.button !== 1) return;
    if (mac && e.pointerType !== 'touch' && e.ctrlKey && e.button === 0) return;
    if (e.target?.closest?.('input,textarea,select,button,[contenteditable=true]')) return;
    const s = screen(e);
    const p = world(s);
    const held = [...pointers.values()];
    if (held.length && (e.pointerType !== 'touch' || held[0].type !== 'touch')) {
      if (e.pointerType !== 'pen' || held[0].type !== 'touch') return;
      // A pen tip takes precedence over a palm already resting on the screen.
      cancel(false);
      pointers.clear();
    }
    if (!pointers.size && e.pointerType === 'touch') touchSelection = [...selected];
    lastScreen = s;
    pointers.set(e.pointerId, { ...s, type: e.pointerType });
    svg.setPointerCapture(e.pointerId);
    svg.focus({ preventScroll: true });
    if (pointers.size >= 2) {
      if (!pinch) {
        pinch = { resume: interaction?.awaitEnd ? { interaction, draft } : null };
        rollbackDrag();
        interaction = null;
        pendingTap = null;
        marquee = null;
        draft = path ? { ...path } : null;
        if (touchSelection && !same([...selected], touchSelection)) setSelection(touchSelection, true);
        clearGuides();
      }
      if (pointers.size === 2) measurePinch();
      redraw();
      return;
    }
    if (e.button === 1 || spaceDown || tool === 'pan') {
      e.preventDefault();
      interaction = {
        mode: 'pan',
        screen: s,
        camera: { ...view },
        resume: interaction?.awaitEnd ? interaction : null,
      };
      svg.style.cursor = 'grabbing';
      return;
    }
    if (tool === 'select') {
      const commandClick = mac && e.metaKey;
      const extendSelection = e.shiftKey || commandClick;
      const optionPick = mac && e.altKey && !commandClick && e.pointerType !== 'touch';
      const hits = hitList(p, (e.pointerType === 'touch' ? 13 : 7) / view.scale);
      const cycleTarget = optionPick ? nextStackTarget(hits) : null;
      const one = selected.size === 1 ? selectedObjects()[0] : null;
      const h =
        one &&
        !commandClick &&
        !one.locked &&
        !one.unresolved &&
        handles(one).find(
          (v) => distance(v, p) < (e.pointerType === 'touch' ? 15 : 7) / view.scale,
        );
      if (h) {
        interaction = {
          mode: 'handle',
          optionPick,
          cycleTarget,
          handle: h.kind,
          base: clone(objects),
          target: one.id,
          screen: s,
          a: p,
          touch: e.pointerType === 'touch',
        };
        return;
      }
      if (hits.length) {
        // A drag duplicates the currently selected layer under the cursor.
        // A click determines its next layer from the selection before this press.
        const o = (optionPick && hits.find((hit) => selected.has(hit.id))) || hits[0];
        const ids = groupIds(o);
        if (extendSelection && !optionPick) {
          setSelection(
            selected.has(o.id)
              ? [...selected].filter((id) => !ids.includes(id))
              : distinct([...selected, ...ids]),
            true,
          );
        } else if (!selected.has(o.id)) setSelection(ids, true);
        if (selected.has(o.id) && (!o.locked || optionPick))
          interaction = {
            mode: o.locked ? 'pick' : 'move',
            optionPick,
            cycleTarget,
            duplicate: optionPick,
            base: clone(objects),
            target: o.id,
            screen: s,
            a: p,
            touch: e.pointerType === 'touch',
          };
      } else {
        if (!extendSelection) setSelection([], true);
        interaction = { mode: 'marquee', a: p, screen: s, original: [...selected] };
      }
      return;
    }
    if (e.pointerType === 'touch' && (interaction?.awaitEnd || ['path', 'point', 'label'].includes(tool))) {
      // A second fingertip can turn this press into a pinch before it becomes a tap.
      pendingTap = s;
      return;
    }
    beginDrawing(e, s, p);
  }
  function beginDrawing(e, s, p) {
    if (interaction?.awaitEnd) {
      drawTo(p, e);
      finishDrawing();
      return;
    }
    const q = match(p, null, [], !e.altKey);
    if (tool === 'path') {
      if (!path) path = { ...makeObject('path', q, q), points: [coords(q)], closed: false };
      else if (path.points.length > 2 && distance(q, path.points[0]) < 8 / view.scale) {
        path.closed = true;
        finishDrawing();
        return;
      } else if (distance(path.points.at(-1), q) > 2 / view.scale) path.points.push(coords(q));
      draft = { ...path };
      redraw();
      return;
    }
    if (tool === 'point' || tool === 'label') {
      const o = makeObject(tool, q, q);
      if (q.ref) o.anchorRef = { ...q.ref };
      if (q.intersection) o.constraint = { ...q.intersection };
      publish([...objects, o], 'Add ' + tool, [o.id]);
      if (tool === 'label') callbacks.onEdit?.(o.id);
      return;
    }
    interaction = {
      mode: 'draw',
      a: q,
      b: q,
      id: uid('obj'),
      screen: s,
      touch: e.pointerType === 'touch',
    };
    drawTo(p, e);
  }
  function move(e) {
    const s = screen(e);
    if (pointers.size && !pointers.has(e.pointerId)) return;
    lastScreen = s;
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { ...s, type: e.pointerType });
    if (pendingTap) return;
    if (pinch) {
      if (pointers.size < 2) return;
      const [a, b] = [...pointers.values()],
        middle = mul(add(a, b), 0.5);
      view.scale = clamp((pinch.camera.scale * distance(a, b)) / pinch.distance, 3, 900);
      view.cx = pinch.world.x - (middle.x - svg.clientWidth / 2) / view.scale;
      view.cy = pinch.world.y + (middle.y - svg.clientHeight / 2) / view.scale;
      viewChanged();
      return;
    }
    if (interaction) {
      updateInteraction(e);
      return;
    }
    if (path) {
      const q = match(world(s), null, [], !e.altKey);
      draft = { ...path, points: [...path.points, coords(q)] };
      redraw();
    } else if (toolPreset(tool) && e.pointerType !== 'touch') {
      draft = stamp(toolPreset(tool), match(world(s), null, [], !e.altKey), 'preview');
      redraw();
    } else if (DRAW_TOOLS.has(tool)) {
      match(world(s), null, [], !e.altKey);
      redraw();
    }
  }
  function up(e) {
    if (!pointers.delete(e.pointerId)) return;
    if (pinch) {
      if (!pointers.size) {
        if (pinch.resume) ({ interaction, draft } = pinch.resume);
        pinch = null;
        redraw();
      } else if (pointers.size >= 2) measurePinch();
      return;
    }
    if (pendingTap) {
      const tap = pendingTap;
      pendingTap = null;
      if (distance(tap, screen(e)) <= 12) beginDrawing(e, tap, world(tap));
      return;
    }
    if (!interaction) return;
    const g = interaction;
    if (g.mode === 'draw') {
      const preset = toolPreset(tool);
      if (preset && !g.dragged) {
        if (distance(screen(e), g.screen) <= (g.touch ? 5 : 2)) {
          placeStamp(preset, g.a);
          return;
        }
        g.dragged = true;
      }
      if (g.dragged) {
        drawTo(world(screen(e)), e);
        finishDrawing();
      } else g.awaitEnd = true;
      return;
    }
    if (g.optionPick && !g.dragged && distance(screen(e), g.screen) > 4) updateInteraction(e);
    if (g.optionPick && !g.dragged && g.cycleTarget) {
      const ids = groupIds(g.cycleTarget);
      if (!same(ids, [...selected])) setSelection(ids, true);
    } else if (g.mode === 'move' || g.mode === 'handle') {
      if (g.dragged && !same(objects, g.base)) {
        if (g.copies) publish(objects, 'Duplicate and move', [...selected]);
        else publish(objects, g.mode === 'move' ? 'Move selection' : 'Edit shape');
      }
    } else if (g.mode === 'marquee' && marquee) {
      const a = marquee.a,
        b = marquee.b,
        l = Math.min(a.x, b.x),
        r = Math.max(a.x, b.x),
        top = Math.max(a.y, b.y),
        bottom = Math.min(a.y, b.y);
      const hits = objects.filter((o) => {
        const k = bounds(o);
        return (
          !o.unresolved &&
          (a.x <= b.x
            ? k.left >= l && k.right <= r && k.top <= top && k.bottom >= bottom
            : k.right >= l && k.left <= r && k.top >= bottom && k.bottom <= top)
        );
      });
      setSelection(distinct([...g.original, ...hits.flatMap(groupIds)]), true);
    }
    interaction = g.mode === 'pan' ? g.resume : null;
    snap = null;
    guides = [];
    marquee = null;
    svg.style.cursor =
      spaceDown || tool === 'pan' ? 'grab' : tool === 'select' ? 'default' : 'crosshair';
    redraw();
  }
  function dblclick(e) {
    if (mac && e.altKey && tool === 'select') return;
    if (tool === 'path' && path) {
      finishDrawing();
      return;
    }
    if (tool !== 'select') return;
    const p = world(screen(e)),
      o = hitList(p)[0];
    if (!o) return;
    if (o.group && editGroup !== o.group) {
      editGroup = o.group;
      setSelection([o.id], true);
      return;
    }
    if (o.type === 'preset' || o.type === 'label' || (o.text && distance(p, labelPosition(o)) < 0.45)) {
      callbacks.onEdit?.(o.id);
      return;
    }
    setSelection([o.id], true);
    editing = true;
    redraw();
  }
  function action(name, options = {}, preview = false) {
    const chosen =
      name === 'detach' || name === 'delete'
        ? selectedObjects().filter((o) => !o.locked)
        : editableObjects();
    const ids = chosen.map((o) => o.id),
      key = chosen.find((o) => o.id === [...selected].at(-1)) || chosen.at(-1);
    const history = (reason, change, sel) => {
      const next = clone(objects);
      change(next);
      if (preview) {
        layoutPreview = {
          objects: resolveRelations(next),
          ids: new Set(ids),
          key: options.reference === 'key' ? key?.id : null,
        };
        redraw();
        return true;
      }
      if (same(next, objects)) {
        layoutPreview = null;
        redraw();
        return false;
      }
      publish(next, reason, sel);
      return true;
    };
    if (name === 'place-preset') {
      const preset = toolPreset(tool);
      return !!preset && placeStamp(preset, { x: view.cx, y: view.cy });
    }
    if (name === 'cycle-snap') {
      if (!snap || !lastScreen || tool === 'select') return false;
      cycleIndex++;
      stable = null;
      const p = world(lastScreen);
      if (interaction?.mode === 'draw') drawTo(p);
      else match(p);
      redraw();
      return true;
    }
    if (name === 'exact-segment') {
      const { length, angle } = options;
      if (!Number.isFinite(length) || length <= 0 || !Number.isFinite(angle)) return false;
      if (interaction?.mode === 'draw') return setDimensions(options) && finishDrawing();
      if (interaction || path) cancel(false);
      const origin = key?.type === 'point' ? start(key) : { x: 0, y: 0 };
      const radians = (angle * Math.PI) / 180;
      const end = add(origin, { x: length * Math.cos(radians), y: length * Math.sin(radians) });
      const segment = makeObject(tool === 'arrow' ? 'arrow' : 'line', origin, end);
      if (key?.type === 'point') segment.startRef = { id: key.id, anchor: 'center' };
      publish([...objects, segment], 'Draw exact segment', [segment.id]);
      return true;
    }
    if (name === 'cancel') {
      cancel();
      if (editGroup) {
        editGroup = null;
        setSelection([], true);
      }
      return true;
    }
    if (name === 'finish') return finishDrawing();
    if (name === 'select-all') {
      setSelection(
        objects.map((o) => o.id),
        true,
      );
      return true;
    }
    if (name === 'cycle-under') {
      if (!lastScreen) return false;
      const hit = hitList(world(lastScreen));
      if (!hit.length) return false;
      const next = nextStackTarget(hit);
      if (next) setSelection(groupIds(next), true);
      return true;
    }
    if (name === 'zoom-in' || name === 'zoom-out') {
      zoom(name === 'zoom-in' ? 1.25 : 0.8);
      return true;
    }
    if (name === 'actual-size') {
      zoom(CSS_PER_CM / view.scale);
      return true;
    }
    if (name === 'fit' || name === 'fit-selection') {
      fit(name === 'fit-selection');
      return true;
    }
    if (name === 'grid') {
      grid = { ...grid, enabled: options.enabled ?? !grid.enabled };
      clearGuides();
      redraw();
      return true;
    }
    if (name === 'unlock')
      return history('Unlock', (next) =>
        next.filter((o) => selected.has(o.id)).forEach((o) => delete o.locked),
      );
    if (name === 'duplicate' || name === 'paste-objects') {
      const paste = name === 'paste-objects';
      if (interaction || path) cancel(false);
      const copies = copyObjects(paste ? options.objects : chosen, objects, options.reservedNames);
      if (!copies.length) return false;
      publish(
        [...objects, ...copies],
        paste ? 'Paste objects' : 'Duplicate',
        copies.map((o) => o.id),
      );
      return true;
    }
    if (!chosen.length) {
      if (!preview) status('Select an object');
      return false;
    }
    if (name === 'delete') {
      // Preserve surviving dependents at their last valid position when removing their parent.
      const next = clone(objects.filter((o) => !ids.includes(o.id)));
      for (const o of next) {
        for (const k of ['startRef', 'endRef', 'anchorRef'])
          if (ids.includes(o[k]?.id)) delete o[k];
        if (ids.includes(o.constraint?.a) || ids.includes(o.constraint?.b)) {
          delete o.constraint;
          delete o.contacts;
          delete o.unresolved;
        }
      }
      publish(next, 'Delete selection', []);
      return true;
    }
    if (name === 'group' || name === 'ungroup' || name === 'lock' || name === 'detach') {
      const group = uid('group');
      return history(name, (next) =>
        next
          .filter((o) => ids.includes(o.id))
          .forEach((o) => {
            if (name === 'group') o.group = group;
            else if (name === 'ungroup') delete o.group;
            else if (name === 'lock') o.locked = true;
            else
              for (const k of [
                'constraint',
                'startRef',
                'endRef',
                'anchorRef',
                'contacts',
                'unresolved',
              ])
                delete o[k];
          }),
      );
    }
    if (name === 'bring-front' || name === 'send-back') {
      const rest = objects.filter((o) => !ids.includes(o.id));
      publish(name === 'bring-front' ? [...rest, ...chosen] : [...chosen, ...rest], name);
      return true;
    }
    if (name === 'nudge')
      return history('Nudge', (next) =>
        next
          .filter((o) => ids.includes(o.id))
          .forEach((o) => translate(o, { x: options.dx || 0, y: options.dy || 0 })),
      );
    if (name === 'reverse')
      return history('Reverse direction', (next) =>
        next
          .filter((o) => ids.includes(o.id) && isEdge(o))
          .forEach((o) => {
            [o.x, o.x2] = [o.x2, o.x];
            [o.y, o.y2] = [o.y2, o.y];
            [o.startRef, o.endRef] = [o.endRef, o.startRef];
            if (o.type === 'curve') {
              [o.c1x, o.c2x] = [o.c2x, o.c1x];
              [o.c1y, o.c2y] = [o.c2y, o.c1y];
            }
            if (o.text) {
              o.labelSide = -(o.labelSide || 1);
              o.labelPos = 1 - (o.labelPos ?? 0.5);
            }
          }),
      );
    if (name === 'intersections' || name === 'common-tangents') {
      if (chosen.length !== 2) {
        status('Select two shapes');
        return false;
      }
      const [a, b] = chosen;
      let added;
      if (name === 'intersections')
        added = intersections(a, b).map((p, branch) => ({
          ...makeObject('point', p, p),
          constraint: { type: 'intersection', a: a.id, b: b.id, branch },
        }));
      else {
        if (a.type !== 'circle' || b.type !== 'circle') {
          status('Select two circles');
          return false;
        }
        const distinctLines = commonTangents(a, b);
        added = distinctLines.map((t) => ({
          ...makeObject('line', t.from, t.to),
          constraint: { type: 'common-tangent', a: a.id, b: b.id, sign: t.sign, side: t.side },
        }));
      }
      if (!added.length) {
        status(
          name === 'intersections' ? 'No distinct intersections' : 'No distinct common tangents',
        );
        return false;
      }
      publish(
        [...objects, ...added],
        name,
        added.map((o) => o.id),
      );
      return true;
    }
    if (name === 'keep-tangent') {
      if (chosen.length !== 2 || chosen.some((o) => o.type !== 'circle')) {
        status('Select two circles');
        return false;
      }
      const fixed = key,
        moving = chosen.find((o) => o.id !== fixed.id),
        d = distance(fixed, moving);
      const internal =
        Math.abs(d - Math.abs(fixed.r - moving.r)) < Math.abs(d - fixed.r - moving.r);
      if (internal && Math.abs(fixed.r - moving.r) < 1e-9) {
        status('Coincident circles have no unique contact');
        return false;
      }
      return history('Keep tangent', (next) => {
        next.find((o) => o.id === moving.id).constraint = {
          type: 'tangent-circle',
          a: fixed.id,
          internal,
          angle: Math.atan2(moving.y - fixed.y, moving.x - fixed.x),
        };
      });
    }
    if (name === 'keep-aligned-x' || name === 'keep-aligned-y') {
      if (chosen.length < 2) {
        status('Select at least two objects');
        return false;
      }
      return history('Keep aligned', (next) =>
        next
          .filter((o) => ids.includes(o.id) && o.id !== key.id)
          .forEach((o) => {
            o.constraint = { type: 'align', a: key.id, axis: name.slice(-1) };
          }),
      );
    }
    const b = combinedBounds(chosen);
    if (name === 'center-page')
      return history('Center on page', (next) =>
        next.filter((o) => ids.includes(o.id)).forEach((o) => translate(o, { x: -b.x, y: -b.y })),
      );
    if (name.startsWith('align-')) {
      const property = {
        'align-left': 'left',
        'align-right': 'right',
        'align-top': 'top',
        'align-bottom': 'bottom',
        'align-center-x': 'x',
        'align-center-y': 'y',
      }[name];
      if (!property) return false;
      const page = {
        left: -paperWidth / 2,
        right: paperWidth / 2,
        top: paperWidth * 0.36,
        bottom: -paperWidth * 0.36,
        x: 0,
        y: 0,
      };
      const ref =
        options.reference === 'page' ? page : options.reference === 'key' ? bounds(key) : b;
      const axis = ['left', 'right', 'x'].includes(property) ? 'x' : 'y';
      return history('Align selection', (next) =>
        next
          .filter((o) => ids.includes(o.id))
          .forEach((o) =>
            translate(o, { x: 0, y: 0, [axis]: ref[property] - bounds(o)[property] }),
          ),
      );
    }
    if (['distribute-x', 'distribute-y', 'space-x', 'space-y'].includes(name)) {
      if (chosen.length < 3) {
        status('Select at least three objects');
        return false;
      }
      const axis = name.at(-1),
        size = axis === 'x' ? 'width' : 'height',
        low = axis === 'x' ? 'left' : 'bottom',
        high = axis === 'x' ? 'right' : 'top';
      const sorted = [...chosen].sort((a, b) => bounds(a)[axis] - bounds(b)[axis]),
        first = bounds(sorted[0]),
        last = bounds(sorted.at(-1));
      const gap =
        (last[low] - first[high] - sorted.slice(1, -1).reduce((n, o) => n + bounds(o)[size], 0)) /
        (sorted.length - 1);
      let cursor = first[high] + gap;
      return history('Distribute selection', (next) =>
        sorted.slice(1, -1).forEach((o, index) => {
          const b = bounds(o),
            delta = name.startsWith('space')
              ? cursor - b[low]
              : first[axis] +
                ((index + 1) * (last[axis] - first[axis])) / (sorted.length - 1) -
                b[axis];
          translate(
            next.find((n) => n.id === o.id),
            { x: 0, y: 0, [axis]: delta },
          );
          cursor += b[size] + gap;
        }),
      );
    }
    return false;
  }
  function setDimensions({ length, angle }) {
    const g = interaction;
    if (
      !g ||
      g.mode !== 'draw' ||
      !Number.isFinite(length) ||
      length <= 0 ||
      !Number.isFinite(angle)
    )
      return false;
    const rad = (angle * Math.PI) / 180,
      q = add(g.a, { x: Math.cos(rad) * length, y: Math.sin(rad) * length });
    const preset = toolPreset(tool);
    if (preset) {
      const lock =
        preset.id === 'circle' ||
        preset.id === 'square' ||
        Math.min(Math.abs(q.x - g.a.x), Math.abs(q.y - g.a.y)) < 1e-5;
      draft = presetInBox(preset, g.a, lock ? aspectCorner(g.a, q, preset.aspect) : q, g.id);
    } else draft = makeObject(tool, g.a, q, g.id);
    if (g.a.ref && isEdge(draft)) draft.startRef = g.a.ref;
    g.b = q;
    clearGuides();
    redraw();
    return true;
  }
  function keydown(e) {
    if (e.isComposing || e.ctrlKey || e.metaKey) return;
    const key = e.key;
    if (
      ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key) &&
      selected.size &&
      !interaction
    ) {
      e.preventDefault();
      e.stopPropagation();
      const step = e.shiftKey ? 0.1 : 0.01;
      action('nudge', {
        dx: key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0,
        dy: key === 'ArrowDown' ? -step : key === 'ArrowUp' ? step : 0,
      });
      return;
    }
    if (key === 'Tab' && !e.shiftKey && interaction?.mode === 'draw' && callbacks.onPrecision) {
      e.preventDefault();
      e.stopPropagation();
      const g = interaction,
        d = sub(g.b || g.a, g.a);
      callbacks.onPrecision({
        length: Math.hypot(d.x, d.y),
        angle: (Math.atan2(d.y, d.x) * 180) / Math.PI,
      });
      return;
    }
    if (key === 'Escape' && toolPreset(tool)) {
      e.preventDefault();
      e.stopPropagation();
      setTool('select');
      return;
    }
    if (key === 'Enter' && toolPreset(tool) && !interaction) {
      e.preventDefault();
      e.stopPropagation();
      action('place-preset');
      return;
    }
    if (key === 'Escape' && (interaction || path || editGroup)) {
      e.preventDefault();
      e.stopPropagation();
      action('cancel');
      return;
    }
    if (key === 'Enter' && (path || interaction?.mode === 'draw')) {
      e.preventDefault();
      e.stopPropagation();
      action('finish');
      return;
    }
    if (key === ' ' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      spaceDown = true;
      svg.style.cursor = 'grab';
      return;
    }
    if ((key === ']' || (key === 'Tab' && e.shiftKey)) && action('cycle-snap')) {
      e.preventDefault();
      e.stopPropagation();
    }
  }
  function resetSpace() {
    spaceDown = false;
    svg.style.cursor = tool === 'select' ? 'default' : tool === 'pan' ? 'grab' : 'crosshair';
  }
  svg.addEventListener('pointerdown', down);
  svg.addEventListener('pointermove', move);
  svg.addEventListener('pointerup', up);
  function abortPointer(e) {
    if (!pointers.delete(e.pointerId)) return;
    cancel(false);
    resetSpace();
  }
  svg.addEventListener('pointercancel', abortPointer);
  svg.addEventListener('lostpointercapture', abortPointer);
  svg.addEventListener('pointerleave', () => {
    if (!interaction && !path) {
      if (toolPreset(tool)) draft = null;
      clearGuides();
      redraw();
    }
  });
  svg.addEventListener('dblclick', dblclick);
  svg.addEventListener('keydown', keydown);
  svg.addEventListener('keyup', (e) => {
    if (e.key === ' ') resetSpace();
  });
  svg.addEventListener('blur', resetSpace);
  attachViewportGestures(callbacks.gestureArea || svg, {
    active: callbacks.gesturesActive,
    pan(dx, dy) {
      view.cx -= dx / view.scale;
      view.cy += dy / view.scale;
      viewChanged();
    },
    zoom(factor, at) {
      const rect = box();
      zoom(factor, { x: at.x - rect.left, y: at.y - rect.top });
    },
  });
  new ResizeObserver(() => {
    if (queuedFit) {
      queuedFit = false;
      fit();
    } else redraw();
  }).observe(svg);
  svg.style.touchAction = 'none';
  svg.setAttribute('tabindex', '0');
  svg.setAttribute('aria-label', 'Drawing canvas');
  svg.dataset.tool = tool;
  redraw();
  return {
    setObjects(next) {
      layoutPreview = null;
      objects = resolveRelations(clone(next));
      selected = new Set([...selected].filter((id) => objects.some((o) => o.id === id)));
      redraw();
    },
    previewAction(name, options = {}) {
      if (
        !name.startsWith('align-') &&
        !name.startsWith('space-') &&
        !name.startsWith('distribute-') &&
        name !== 'center-page'
      )
        return false;
      return action(name, options, true);
    },
    clearPreview() {
      layoutPreview = null;
      redraw();
    },
    markKey(value) {
      markKey = Boolean(value);
      redraw();
    },
    setSnapOptions(options) {
      for (const key of Object.keys(snapOptions))
        if (key in options) snapOptions[key] = Boolean(options[key]);
      clearGuides();
      redraw();
    },
    refreshLabels() {
      revision++;
      redraw();
    },
    setSelection,
    contextSelection,
    setTool,
    setSnap(value) {
      snapEnabled = Boolean(value);
      clearGuides();
      redraw();
    },
    setGrid(value) {
      grid = typeof value === 'boolean' ? { ...grid, enabled: value } : normalizeGrid(value);
      clearGuides();
      redraw();
    },
    setPaperWidth(value) {
      if (Number.isFinite(value) && value > 0) {
        paperWidth = value;
        redraw();
      }
    },
    getSelectionBounds() {
      return combinedBounds(selectedObjects());
    },
    action,
    setDimensions,
    getView() {
      return { ...view };
    },
    setView(v) {
      if (v && [v.cx, v.cy, v.scale].every(Number.isFinite)) {
        view = { cx: v.cx, cy: v.cy, scale: clamp(v.scale, 3, 900) };
        viewChanged();
      }
    },
    fit,
  };
}
