import { patch } from './plot-tex.mjs';
import {
  listDiagrams,
  matrixParts,
  nodeInfo,
  nodeCode,
  commands,
  options,
  keyValue,
  updateOptions,
} from './diagram-tex.mjs';
import { parseArrow, arrowCode, reverseNative } from './diagram-arrows.mjs';
export { listDiagrams };
const position = (r, c) => r + ',' + c;
const hints = new Map();
function remember(raw, ids) {
  hints.delete(raw);
  while (hints.size >= 32) hints.delete(hints.keys().next().value);
  if (raw.length < 1_000_000) hints.set(raw, ids);
}
function offset(direction, row, col) {
  for (const d of direction) {
    if (d === 'r') col++;
    else if (d === 'l') col--;
    else if (d === 'u') row--;
    else if (d === 'd') row++;
  }
  return position(row, col);
}
function inspect(source, index) {
  const region = listDiagrams(source)[index];
  if (!region) throw new Error('Choose a complete tikzcd environment to edit.');
  const raw = source.slice(region.start, region.end),
    ids = hints.get(raw);
  const settings = region.opt ? source.slice(region.opt.start + 1, region.opt.end - 1) : '';
  const opts = options(settings),
    delimiter = keyValue(opts, 'ampersand replacement') || '&';
  const rows = matrixParts(source, region, delimiter),
    cells = new Map(),
    nodeNames = new Map(),
    arrowNames = new Map();
  const nodes = [],
    arrows = [],
    entryArrows = [],
    positions = new Map();
  function addNode(c) {
    if (!c.node) {
      c.node = {
        id: ids?.nodes.get(c.slot) ?? 'n' + c.row + 'c' + c.col,
        row: c.row,
        col: c.col,
        label: c.info.label,
        color: c.info.color,
      };
      nodes.push(c.node);
    }
    return c.node.id;
  }
  rows.forEach((r, row) =>
    r.cells.forEach((raw, col) => {
      const slot = position(row, col),
        list = commands(raw),
        info = nodeInfo(raw, list);
      const cell = { raw, row, col, slot, info, list: [] };
      cells.set(slot, cell);
      if (info.present) addNode(cell);
      if (info.name) nodeNames.set(info.name, cell);
      list.forEach((command, i) => {
        const detail = parseArrow(command);
        const id = ids?.arrows.get(slot)?.[i] ?? 'a' + row + 'c' + col + 'e' + i;
        const entry = { id, cell, command, info: detail };
        cell.list.push(entry);
        entryArrows.push(entry);
        detail.named.forEach((n) => {
          arrowNames.set(n, id);
          positions.set(n, detail.anchorPositions[n]);
        });
      });
    }),
  );
  function resolve(c, s) {
    if (s == null || /^[udlr]*$/.test(s)) {
      const target = cells.get(offset(s || '', c.row, c.col));
      return target ? addNode(target) : null;
    }
    const m = /^(\d+)-(\d+)$/.exec(s),
      target = m ? cells.get(position(Number(m[1]) - 1, Number(m[2]) - 1)) : nodeNames.get(s);
    return target ? addNode(target) : (arrowNames.get(s) ?? null);
  }
  const edgeById = new Map(entryArrows.map((e) => [e.id, e]));
  let preserved = 0;
  for (const entry of entryArrows) {
    const info = entry.info,
      from = resolve(entry.cell, info.refs.from),
      to = resolve(entry.cell, info.refs.to);
    if (from && to) {
      const native = { id: entry.id, from, to, ...info.data };
      const arrow = info.reversed ? reverseNative(native) : native;
      for (const side of ['from', 'to']) {
        const ref = info.refs[info.reversed ? (side === 'from' ? 'to' : 'from') : side];
        if (positions.has(ref) && positions.get(ref) !== 0.5) {
          const named = edgeById.get(arrowNames.get(ref));
          arrow[side + 'Position'] = named?.info.reversed ? 1 - positions.get(ref) : positions.get(ref);
        }
      }
      entry.model = arrow;
      arrows.push(arrow);
    } else preserved++;
  }
  // Arrows aimed at an opaque TikZ endpoint may themselves be named. Their
  // dependent higher cells also stay together in source.
  let visible = new Set([...nodes, ...arrows].map((x) => x.id)),
    changed = true;
  while (changed) {
    changed = false;
    for (let i = arrows.length - 1; i >= 0; i--) {
      const a = arrows[i];
      if (visible.has(a.from) && visible.has(a.to)) continue;
      arrows.splice(i, 1);
      visible.delete(a.id);
      changed = true;
      preserved++;
    }
  }
  for (const a of entryArrows) if (!visible.has(a.id)) a.model = null;
  return {
    region,
    settings,
    opts,
    delimiter,
    rows,
    cells,
    entryArrows,
    arrowNames,
    model: {
      nodes,
      arrows,
      rowSep: keyValue(opts, 'row sep') || keyValue(opts, 'sep') || '',
      colSep: keyValue(opts, 'column sep') || keyValue(opts, 'sep') || '',
      preserved,
    },
  };
}
export function readDiagram(source, index = 0) {
  return inspect(source, index).model;
}

function checkGraph(model) {
  if (!Array.isArray(model.nodes) || !Array.isArray(model.arrows)) throw new Error('Invalid diagram.');
  const ids = new Set(),
    sites = new Set();
  for (const item of [...model.nodes, ...model.arrows]) {
    if (typeof item.id !== 'string' || !item.id || ids.has(item.id))
      throw new Error('Each diagram object needs a distinct ID.');
    ids.add(item.id);
  }
  for (const n of model.nodes) {
    if (!Number.isSafeInteger(n.row) || !Number.isSafeInteger(n.col))
      throw new Error('Place objects on a grid intersection.');
    if (sites.has(position(n.row, n.col))) throw new Error('A diagram object already occupies that cell.');
    sites.add(position(n.row, n.col));
  }
  const arrowMap = new Map(model.arrows.map((a) => [a.id, a]));
  const seen = new Set(),
    active = new Set(),
    sorted = [];
  function visit(a) {
    if (seen.has(a.id)) return;
    if (active.has(a.id)) throw new Error('A higher arrow cannot depend on itself.');
    active.add(a.id);
    for (const ref of [a.from, a.to]) {
      if (!ids.has(ref)) throw new Error('Remove dependent arrows before removing their endpoint.');
      if (arrowMap.has(ref)) visit(arrowMap.get(ref));
    }
    active.delete(a.id);
    seen.add(a.id);
    sorted.push(a);
  }
  model.arrows.forEach(visit);
  return sorted;
}
function editSettings(raw, opts, before, next) {
  const edits = new Map();
  for (const [prop, name] of [
    ['rowSep', 'row sep'],
    ['colSep', 'column sep'],
  ]) {
    if ((next[prop] || '') === (before[prop] || '')) continue;
    const shared = keyValue(opts, 'sep'),
      v = next[prop] || (shared ? 'normal' : '');
    const entry = opts.findLastIndex((p) => p.key === name);
    edits.set(entry === -1 ? name : entry, v ? name + '=' + v : null);
  }
  return edits.size ? updateOptions(raw, edits) : raw;
}

export function writeDiagram(source, before, next, index = 0) {
  const parsed = inspect(source, index);
  const { region, rows, opts, settings, cells, entryArrows } = parsed;
  if (JSON.stringify(before) === JSON.stringify(next)) return source;
  const sorted = checkGraph(next);
  // Object identities survive ordinary source patches. Indexes are checked
  // against the actual text so an older inspector cannot overwrite fresh TeX.
  for (const [old, actual] of [
    [before.nodes, parsed.model.nodes],
    [before.arrows, parsed.model.arrows],
  ]) {
    if (old.length !== actual.length || old.some((o, i) => o.id !== actual[i].id))
      throw new Error('The diagram source changed. Reopen the diagram and try again.');
  }
  const oldNodes = new Map();
  for (const c of cells.values()) if (c.node) oldNodes.set(c.node.id, c);
  const rowShift = -Math.min(0, ...next.nodes.map((n) => n.row)),
    colShift = -Math.min(0, ...next.nodes.map((n) => n.col));
  const nodes = next.nodes.map((n) => ({ ...n, row: n.row + rowShift, col: n.col + colShift }));
  const nodeMap = new Map(nodes.map((n) => [n.id, n])),
    occupants = new Map(nodes.map((n) => [position(n.row, n.col), n]));
  const maxRow = Math.max(0, ...nodes.map((n) => n.row)),
    maxCol = Math.max(0, ...nodes.map((n) => n.col));
  if ((maxRow + 1) * (maxCol + 1) > 100000)
    throw new Error('Choose a smaller distance between diagram objects.');
  const moved = (id) => {
    const c = oldNodes.get(id),
      n = nodeMap.get(id);
    return !!c && (!n || c.row !== n.row || c.col !== n.col);
  };
  if (parsed.model.preserved && [...oldNodes.keys()].some(moved))
    throw new Error(
      'This diagram has a custom arrow endpoint. Edit its coordinates in Source before rearranging these objects.',
    );
  const nextArrows = new Map(sorted.map((a) => [a.id, a])),
    oldArrows = new Map(entryArrows.filter((a) => a.model).map((a) => [a.id, a]));
  const endpointNames = new Map(),
    anchors = new Map();
  const usedNames = new Set(parsed.arrowNames.keys());
  let serial = 0;
  function endpointCode(id, fraction = 0.5) {
    const n = nodeMap.get(id);
    if (n) return n.row + 1 + '-' + (n.col + 1);
    const edge = oldArrows.get(id);
    const p = edge?.info.reversed ? 1 - fraction : fraction;
    const key = id + '@' + p;
    if (endpointNames.has(key)) return endpointNames.get(key);
    const named = edge?.info.named.find((name) => Math.abs(edge.info.anchorPositions[name] - p) < 1e-10);
    if (named) return named;
    let name;
    do {
      name = 'cdedge' + ++serial;
    } while (usedNames.has(name) || source.includes(name));
    usedNames.add(name);
    endpointNames.set(key, name);
    if (!anchors.has(id)) anchors.set(id, []);
    anchors.get(id).push({ name, position: p });
    return name;
  }
  for (const a of sorted)
    for (const side of ['from', 'to'])
      if (nextArrows.has(a[side])) endpointCode(a[side], a[side + 'Position'] ?? 0.5);
  const emitted = new Map(),
    deferred = new Set();
  const order = new Map(entryArrows.map((a, i) => [a.id, i]));
  for (const a of sorted) {
    const old = oldArrows.get(a.id);
    // tikz-cd executes paths in textual order. Move a rewired higher cell to
    // the end when its new endpoint is created later in this same edit.
    if (
      !old ||
      [a.from, a.to].some((id) => nextArrows.has(id) && (deferred.has(id) || order.get(id) > order.get(a.id)))
    )
      deferred.add(a.id);
    const repoint =
      !old ||
      deferred.has(a.id) ||
      a.from !== old.model.from ||
      a.to !== old.model.to ||
      a.fromPosition !== old.model.fromPosition ||
      a.toPosition !== old.model.toPosition ||
      moved(a.from) ||
      moved(a.to);
    const value = arrowCode(a, old, {
      anchors: anchors.get(a.id) || [],
      endpointCode,
      repoint,
      loop: a.from === a.to,
    });
    emitted.set(a.id, value);
  }
  const grid = rows.map((row) => ({ cells: [...row.cells], separator: row.separator }));
  while (grid.length <= maxRow) {
    grid.at(-1).separator = ' \\\\\n';
    grid.push({ cells: [''], separator: '' });
  }
  nodes.forEach((n) => {
    while (grid[n.row].cells.length <= n.col) grid[n.row].cells.push('');
  });
  const finalRow = grid.length - 1,
    finalCol = grid[finalRow].cells.length - 1;
  const ids = { nodes: new Map(nodes.map((n) => [position(n.row, n.col), n.id])), arrows: new Map() };
  grid.forEach((r, row) =>
    r.cells.forEach((raw, col) => {
      const slot = position(row, col),
        c = cells.get(slot),
        node = occupants.get(slot);
      const changes = [],
        list = [];
      if (
        c?.node?.id !== node?.id ||
        (node && (c?.info.label !== node.label || c?.info.color !== (node.color || 'black')))
      ) {
        if (c?.info.complex || (node && oldNodes.get(node.id)?.info.complex))
          throw new Error('This cell mixes node text and custom commands. Edit the cell in Source.');
        changes.push({
          start: c?.info.lo ?? 0,
          end: c?.info.hi ?? 0,
          value: nodeCode(node, oldNodes.get(node?.id)),
        });
      }
      for (const e of c?.list ?? []) {
        if (!e.model) {
          list.push(e.id);
          continue;
        }
        const value = deferred.has(e.id) ? '' : emitted.get(e.id) || '';
        if (value !== e.command.raw) changes.push({ start: e.command.at, end: e.command.end, value });
        if (value) list.push(e.id);
      }
      let result = patch(raw, changes);
      if (row === finalRow && col === finalCol && deferred.size) {
        const add = sorted.filter((a) => deferred.has(a.id));
        // Use an actual line break before inserted commands, including when a
        // collaborator left a TeX comment in the final matrix cell.
        result += (result.endsWith('\n') ? '' : '\n') + add.map((a) => emitted.get(a.id)).join('\n') + '\n';
        list.push(...add.map((a) => a.id));
      }
      r.cells[col] = result;
      ids.arrows.set(slot, list);
    }),
  );
  const body = grid.map((r) => r.cells.join(parsed.delimiter) + r.separator).join('');
  const changedSettings = editSettings(settings, opts, before, next);
  const patches = [{ start: region.body, end: region.close, value: body }];
  if (settings !== changedSettings) {
    if (region.opt)
      patches.push({ start: region.opt.start + 1, end: region.opt.end - 1, value: changedSettings });
    else patches.push({ start: region.after, end: region.after, value: '[' + changedSettings + ']' });
  }
  const result = patch(source, patches),
    newRegion = listDiagrams(result)[index];
  if (!newRegion) throw new Error('Unbalanced TeX in the diagram label or options.');
  const newRaw = result.slice(newRegion.start, newRegion.end);
  remember(newRaw, ids);
  // A raw '&', '\\' or malformed option must not silently split input into
  // different cells or change the interpretation of an adjacent arrow.
  const check = inspect(result, index),
    checkedNodes = new Map(check.model.nodes.map((n) => [n.id, n]));
  if (
    check.model.arrows.length !== next.arrows.length ||
    check.model.nodes.length !== next.nodes.length ||
    nodes.some((n) => {
      const k = checkedNodes.get(n.id);
      return !k || k.row !== n.row || k.col !== n.col || k.label !== n.label;
    }) ||
    check.model.arrows.some((a) => {
      const k = nextArrows.get(a.id);
      return !k || k.from !== a.from || k.to !== a.to;
    })
  ) {
    hints.delete(newRaw);
    throw new Error('The label or options change the matrix structure. Group the expression in braces.');
  }
  return result;
}
