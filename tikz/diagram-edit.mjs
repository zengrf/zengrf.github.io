import { cornerTeX } from './diagram-corners.mjs';
import { arrowDefaults, reverseNative } from './diagram-arrows.mjs';
export const freshId = () => crypto.randomUUID();
export const members = (model) => [...model.nodes, ...model.arrows];
export const atCell = (model, { row, col }) => model.nodes.find((n) => n.row === row && n.col === col);
export const member = (model, id) =>
  model.nodes.find((n) => n.id === id) ?? model.arrows.find((a) => a.id === id);
export function objectAt(model, cell) {
  const existing = atCell(model, cell);
  if (existing) return existing;
  const used = new Set(model.nodes.map((n) => n.label));
  let i = 0,
    label;
  do {
    const base = String.fromCharCode(65 + (i % 26));
    label = i < 26 ? base : base + '_{' + Math.floor(i / 26) + '}';
    i++;
  } while (used.has(label));
  const n = { ...cell, id: freshId(), label };
  model.nodes.push(n);
  return n;
}
export function withDependents(model, ids) {
  const removed = new Set(ids);
  for (let old = -1; old !== removed.size; ) {
    old = removed.size;
    for (const a of model.arrows) if (removed.has(a.from) || removed.has(a.to)) removed.add(a.id);
  }
  return removed;
}
export function normalizePosition(model) {
  const minRow = model.nodes.reduce((v, n) => Math.min(v, n.row), 0),
    minCol = model.nodes.reduce((v, n) => Math.min(v, n.col), 0);
  if (minRow || minCol)
    for (const n of model.nodes) {
      n.row -= minRow;
      n.col -= minCol;
    }
  return { row: -minRow, col: -minCol };
}
export function moveObjects(model, ids, dr, dc) {
  if (!dr && !dc) return false;
  const moving = model.nodes.filter((n) => ids.has(n.id));
  if (!moving.length) return false;
  const occupied = new Set(model.nodes.filter((n) => !ids.has(n.id)).map((n) => n.row + ',' + n.col));
  if (moving.some((n) => occupied.has(n.row + dr + ',' + (n.col + dc))))
    throw new Error('That cell already contains an object.');
  for (const n of moving) {
    n.row += dr;
    n.col += dc;
  }
  return true;
}
export function diagramSubset(model, ids, dependencies = true) {
  const keep = new Set(ids),
    nodes = new Set(model.nodes.map((n) => n.id));
  if (dependencies) {
    // An arrow copied on its own carries its source and target, including higher cells.
    for (let old = -1; old !== keep.size; ) {
      old = keep.size;
      for (const a of model.arrows)
        if (keep.has(a.id)) {
          keep.add(a.from);
          keep.add(a.to);
        }
    }
  }
  // Include the induced arrows when copying a group of objects.
  if ([...ids].some((id) => nodes.has(id))) {
    for (let old = -1; old !== keep.size; ) {
      old = keep.size;
      for (const a of model.arrows) if (keep.has(a.from) && keep.has(a.to)) keep.add(a.id);
    }
  }
  return {
    nodes: model.nodes.filter((n) => keep.has(n.id)),
    arrows: model.arrows.filter((a) => keep.has(a.id)),
  };
}
export function duplicate(model, part, origin) {
  if (!part.nodes.length && !part.arrows.length) return [];
  const remap = new Map(members(part).map((item) => [item.id, freshId()]));
  const firstRow = part.nodes.reduce((n, v) => Math.min(n, v.row), Infinity),
    firstCol = part.nodes.reduce((n, v) => Math.min(n, v.col), Infinity);
  let dr = origin ? origin.row - firstRow : 0,
    dc = origin ? origin.col - firstCol : 1;
  if (part.nodes.length) {
    const used = new Set(model.nodes.map((n) => n.row + ',' + n.col));
    while (part.nodes.some((n) => used.has(n.row + dr + ',' + (n.col + dc)))) dc++;
  }
  const nodes = part.nodes.map((n) => ({
    ...structuredClone(n),
    id: remap.get(n.id),
    row: n.row + dr,
    col: n.col + dc,
  }));
  model.nodes.push(...nodes);
  for (const a of part.arrows) {
    const from = remap.get(a.from) ?? a.from,
      to = remap.get(a.to) ?? a.to;
    if ((!remap.has(a.from) && !member(model, from)) || (!remap.has(a.to) && !member(model, to)))
      throw new Error('Copy both endpoint objects with this arrow.');
    // Unknown source-only options belong to the original record. Native label
    // names assigned by the serializer must be unique in the copied diagram.
    const twin = { ...structuredClone(a), id: remap.get(a.id), from, to };
    if (from === a.from && to === a.to) twin.shift = nextShift(model, from, to);
    model.arrows.push(twin);
  }
  return [...remap.values()];
}
export function nextShift(model, from, to) {
  const values = new Set(
    model.arrows.filter((a) => a.from === from && a.to === to).map((a) => Number(a.shift) || 0),
  );
  for (const shift of [0, 2, -2, 4, -4, 6, -6]) if (!values.has(shift)) return shift;
  return Math.max(...values) + 2;
}

export function squareCorners(model, ids) {
  const nodes = model.nodes.filter((n) => ids.has(n.id));
  if (nodes.length !== 3 && nodes.length !== 4) return null;
  const rows = [...new Set(nodes.map((n) => n.row))].sort((a, b) => a - b),
    cols = [...new Set(nodes.map((n) => n.col))].sort((a, b) => a - b);
  if (rows.length !== 2 || cols.length !== 2) return null;
  const cells = rows.flatMap((row) => cols.map((col) => ({ row, col })));
  return { cells, nodes: cells.map((cell) => atCell(model, cell)), selected: nodes.length };
}
const squareSides = [
  [0, 1],
  [2, 3],
  [0, 2],
  [1, 3],
];
function sideDirection(model, x, y) {
  if (!x || !y) return 0;
  const a = model.arrows.find(
    (a) =>
      a.style !== 'phantom' && ((a.from === x.id && a.to === y.id) || (a.to === x.id && a.from === y.id)),
  );
  return a ? (a.from === x.id ? 1 : -1) : 0;
}
export function completeSquare(model, ids) {
  const square = squareCorners(model, ids);
  if (!square || square.selected !== 3) throw new Error('Select three corners of a rectangle.');
  const blank = square.cells.findIndex((c) => !ids.has(atCell(model, c)?.id));
  const vertex = objectAt(model, square.cells[blank]);
  const corners = square.cells.map((c) => atCell(model, c));
  // Copy the orientation of each known parallel side. Existing edges, labels
  // and diagonals stay exactly as they were.
  const directions = squareSides.map(([a, b]) => sideDirection(model, corners[a], corners[b]));
  squareSides.forEach(([x, y], i) => {
    if (directions[i]) return;
    const dir = directions[i ^ 1] || 1;
    const from = corners[dir > 0 ? x : y].id,
      to = corners[dir > 0 ? y : x].id;
    model.arrows.push({ id: freshId(), from, to, label: '' });
  });
  return vertex;
}
export function stampCorner(model, ids, type) {
  const square = squareCorners(model, ids);
  if (!square || square.nodes.some((n) => !n)) throw new Error('Select the four corners of a square.');
  const nodes = square.nodes,
    isPullback = type === 'pullback';
  const directions = squareSides.map(([x, y]) => sideDirection(model, nodes[x], nodes[y]));
  const outgoing = [0, 0, 0, 0],
    incoming = [0, 0, 0, 0];
  squareSides.forEach(([a, b], i) => {
    if (directions[i]) {
      outgoing[directions[i] > 0 ? a : b]++;
      incoming[directions[i] > 0 ? b : a]++;
    }
  });
  const degree = isPullback ? outgoing : incoming;
  let i = degree.findIndex((n) => n === 2);
  if (i < 0) i = isPullback ? 0 : 3;
  const from = nodes[i].id,
    to = nodes[3 - i].id;
  const label = cornerTeX[i];
  const existing = model.arrows.find(
    (a) => a.from === from && a.to === to && a.style === 'phantom' && a.label === label,
  );
  if (existing) return existing.id;
  const arrow = { id: freshId(), from, to, style: 'phantom', position: 0.18, side: 'center', label };
  model.arrows.push(arrow);
  return arrow.id;
}
export function reverseArrow(arrow) {
  Object.assign(arrow, reverseNative({ ...arrowDefaults, ...arrow }));
}
