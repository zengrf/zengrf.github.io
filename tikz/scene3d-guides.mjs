import { gridTile, gridShapes, nearestGridVertex } from './grid.mjs';
import { sceneCamera } from './scene3d-coordinates.mjs';

const key = 'tikz-studio.3d-drafting';
export const guideDefaults = {
  plane: 'xy',
  grid: false,
  snap: true,
  snapGrid: true,
  snapObjects: true,
  spacing: 0.5,
  shape: 'square',
  color: '#8e8271',
  opacity: 42,
  weight: 0.7,
  tolerance: 9,
  width: 265,
  mobileHeight: 37,
  collapsed: false,
};
export function scenePreferences() {
  const value = { ...guideDefaults };
  try {
    const data = JSON.parse(localStorage.getItem(key));
    if (!data) return value;
    for (const name of ['snap', 'grid', 'snapGrid', 'snapObjects', 'collapsed'])
      if (typeof data[name] === 'boolean') value[name] = data[name];
    const ranges = {
      spacing: [0.001, 1000],
      weight: [0.25, 3],
      opacity: [5, 100],
      tolerance: [2, 30],
      width: [195, 480],
      mobileHeight: [25, 65],
    };
    for (const [name, [lo, hi]] of Object.entries(ranges))
      if (Number.isFinite(data[name])) value[name] = Math.min(hi, Math.max(lo, data[name]));
    if (['xy', 'xz', 'yz'].includes(data.plane)) value.plane = data.plane;
    if (Object.hasOwn(gridShapes, data.shape)) value.shape = data.shape;
    if (/^#[a-f0-9]{6}$/i.test(data.color)) value.color = data.color;
  } catch {}
  return value;
}
export function saveScenePreferences(prefs) {
  try {
    localStorage.setItem(key, JSON.stringify(prefs));
  } catch {}
}
function planeAxes(plane) {
  return { xy: [0, 1, 2], xz: [0, 2, 1], yz: [1, 2, 0] }[plane];
}
export function nearestPlaneVertex(point, plane, offset, prefs) {
  const [a, b, c] = planeAxes(plane);
  const snap = nearestGridVertex(
    { x: point[a], y: point[b] },
    { shape: prefs.shape, spacingMm: prefs.spacing * 10 },
  );
  const out = point.slice();
  out[a] = snap.x;
  out[b] = snap.y;
  out[c] = offset;
  return out;
}
// Keep the same tile and snapping geometry as the 2D drawing canvas. A single
// reusable SVG pattern tracks the plane's projection while panning and orbiting.
export function planeGridLayer(defs, guide, id) {
  const make = (tag, attrs) => {
    const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };
  const pattern = make('pattern', { id, patternUnits: 'userSpaceOnUse' });
  const path = make('path', { fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  pattern.append(path);
  defs.append(pattern);
  const fill = make('rect', { fill: 'url(#' + id + ')' });
  guide.append(fill);
  let last;
  return function draw(prefs, model, plane, height, visible, board) {
    guide.style.display = 'none';
    if (!visible || !board.isConnected) return;
    const screen = board.getScreenCTM();
    if (!screen || !screen.a) return;
    const [a, b, c] = planeAxes(plane),
      { basis } = sceneCamera(model);
    const s = prefs.spacing,
      u = basis[a],
      v = basis[b],
      w = basis[c];
    const det = Math.abs(u[0] * v[1] - u[1] * v[0]);
    const pitch = (screen.a * s * det) / Math.max(Math.hypot(...u), Math.hypot(...v), 1e-10);
    if (pitch < 4) return;
    const tile = gridTile(prefs.shape);
    const key = [prefs.shape, prefs.color, prefs.weight, prefs.opacity, s, screen.a, pitch].join('/');
    if (key !== last) {
      last = key;
      const d = [];
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          const x = i * tile.width,
            y = j * tile.height;
          if (prefs.shape === 'dots') d.push('M' + x + ' ' + y + 'h0');
          else
            for (const [ax, ay, bx, by] of tile.edges)
              d.push('M' + (ax + x) + ' ' + (ay + y) + 'L' + (bx + x) + ' ' + (by + y));
        }
      pattern.setAttribute('width', tile.width);
      pattern.setAttribute('height', tile.height);
      path.setAttribute('d', d.join(''));
      path.setAttribute('stroke', prefs.color);
      // Equal area scale compensates camera tilt as well as ordinary zoom.
      path.setAttribute(
        'stroke-width',
        Math.min(0.4, (prefs.weight * (prefs.shape === 'dots' ? 2 : 1)) / (screen.a * s * Math.sqrt(det))),
      );
      guide.setAttribute('opacity', prefs.opacity / 100);
    }
    pattern.setAttribute(
      'patternTransform',
      'matrix(' + [s * u[0], -s * u[1], s * v[0], -s * v[1], height * w[0], -height * w[1]].join(' ') + ')',
    );
    const r = board.getBoundingClientRect(),
      inverse = screen.inverse();
    const top = new DOMPoint(r.left, r.top).matrixTransform(inverse),
      bottom = new DOMPoint(r.right, r.bottom).matrixTransform(inverse);
    fill.setAttribute('x', top.x);
    fill.setAttribute('y', top.y);
    fill.setAttribute('width', bottom.x - top.x);
    fill.setAttribute('height', bottom.y - top.y);
    guide.style.display = '';
  };
}
