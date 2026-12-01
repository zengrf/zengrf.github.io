const rise = Math.sqrt(3) / 2;
const square = {
  width: 1,
  height: 1,
  vertices: [[0, 0]],
  edges: [
    [0, 0, 1, 0],
    [0, 0, 0, 1],
  ],
};
const tiles = {
  square,
  dots: { ...square, edges: [] },
  triangle: {
    width: 1,
    height: 2 * rise,
    vertices: [
      [0, 0],
      [0.5, rise],
    ],
    edges: [
      [0, 0, 1, 0],
      [0, 0, 0.5, rise],
      [0, 0, -0.5, rise],
      [0.5, rise, 1.5, rise],
      [0.5, rise, 0, 2 * rise],
      [0.5, rise, 1, 2 * rise],
    ],
  },
  hexagon: {
    width: 3,
    height: 2 * rise,
    vertices: [
      [0, 0],
      [1, 0],
      [1.5, rise],
      [2.5, rise],
    ],
    edges: [
      [0, 0, 1, 0],
      [1, 0, 1.5, rise],
      [1.5, rise, 2.5, rise],
      [2.5, rise, 3, 0],
      [1.5, rise, 1, 2 * rise],
      [2.5, rise, 3, 2 * rise],
    ],
  },
};
export const gridTile = (shape) => tiles[shape];
export const gridShapes = { square: 'Square', triangle: 'Triangular', hexagon: 'Hexagonal', dots: 'Dots' };
export const gridLimits = { spacingMm: [0.25, 100], weightPx: [0.25, 4], opacity: [5, 100] };
export const defaultGrid = Object.freeze({
  enabled: true,
  shape: 'square',
  spacingMm: 5,
  weightPx: 0.8,
  opacity: 35,
});

export function normalizeGrid(value) {
  const grid = { ...defaultGrid };
  if (typeof value === 'boolean') return { ...grid, enabled: value };
  if (typeof value?.enabled === 'boolean') grid.enabled = value.enabled;
  if (typeof value?.shape === 'string' && Object.hasOwn(gridShapes, value.shape)) grid.shape = value.shape;
  for (const [field, [min, max]] of Object.entries(gridLimits)) {
    if (Number.isFinite(value?.[field])) grid[field] = Math.max(min, Math.min(max, value[field]));
  }
  return grid;
}

export function visibleGrid(grid, pxPerCm) {
  // Suppress subpixel lattices and their snap targets together. Keep the
  // physical pitch fixed when the user zooms back in.
  return grid.enabled && (grid.spacingMm * pxPerCm) / 10 >= 4;
}

export function nearestGridVertex(point, grid) {
  const tile = tiles[grid.shape],
    step = grid.spacingMm / 10;
  let nearest,
    best = Infinity;
  // Each vertex in the tile repeats on a rectangular lattice. Rounding in
  // that lattice gives the nearest copy, including across negative coordinates.
  for (const [u, v] of tile.vertices) {
    const x = step * (u + tile.width * Math.round((point.x / step - u) / tile.width));
    const y = step * (v + tile.height * Math.round((point.y / step - v) / tile.height));
    const d = (point.x - x) ** 2 + (point.y - y) ** 2;
    if (d < best) {
      best = d;
      nearest = { x, y };
    }
  }
  return nearest;
}

// Draw in screen coordinates so line weights stay constant under zoom.
// Usually one tiny tile covers the board. At extreme zoom, drawing only the
// visible fragment avoids allocating a texture thousands of pixels wide.
export function createGridLayer(svg, id) {
  const make = (parent, tag, attrs) => {
    const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
    parent.append(element);
    return element;
  };
  const defs = make(svg, 'defs', {});
  const pattern = make(defs, 'pattern', { id, patternUnits: 'userSpaceOnUse' });
  const ink = { fill: 'none', stroke: '#6e675d', 'stroke-linecap': 'round' };
  const motif = make(pattern, 'path', ink);
  const layer = make(svg, 'g', { 'aria-hidden': 'true', 'pointer-events': 'none' });
  const fill = make(layer, 'rect', { width: '100%', height: '100%', fill: 'url(#' + id + ')' });
  const lines = make(layer, 'path', ink);
  let oldKey = '';
  return (grid, scale, ox, oy, width, height) => {
    const visible = visibleGrid(grid, scale);
    layer.style.display = visible ? '' : 'none';
    if (!visible) return;
    const tile = tiles[grid.shape],
      side = (grid.spacingMm * scale) / 10;
    const w = tile.width * side,
      h = tile.height * side;
    const tiled = Math.max(w, h) <= 768;
    const phaseX = ((ox % w) + w) % w,
      phaseY = ((oy % h) + h) % h;
    const key = [
      grid.shape,
      side,
      grid.weightPx,
      grid.opacity,
      tiled,
      ...(tiled ? [] : [phaseX, phaseY, width, height]),
    ].join('/');
    if (tiled) {
      pattern.setAttribute('x', phaseX);
      pattern.setAttribute('y', phaseY);
    }
    if (key === oldKey) return;
    oldKey = key;
    fill.style.display = tiled ? '' : 'none';
    lines.style.display = tiled ? 'none' : '';
    layer.setAttribute('opacity', grid.opacity / 100);
    pattern.setAttribute('width', w);
    pattern.setAttribute('height', h);
    const path = tiled ? motif : lines;
    const commands = [];
    const dx = tiled ? 0 : phaseX,
      dy = tiled ? 0 : phaseY;
    const cols = tiled ? 1 : Math.ceil(width / w),
      rows = tiled ? 1 : Math.ceil(height / h);
    // Include neighboring cells so strokes crossing tile boundaries join cleanly.
    for (let j = -1; j <= rows; j++)
      for (let i = -1; i <= cols; i++) {
        const x = dx + i * w,
          y = dy + j * h;
        if (grid.shape === 'dots') commands.push('M' + x + ' ' + y + 'h0');
        else
          for (const [ax, ay, bx, by] of tile.edges) {
            commands.push(
              'M' + (x + ax * side) + ' ' + (y - ay * side) + 'L' + (x + bx * side) + ' ' + (y - by * side),
            );
          }
      }
    path.setAttribute('stroke-width', grid.weightPx * (grid.shape === 'dots' ? 2 : 1));
    path.setAttribute('d', commands.join(''));
  };
}
