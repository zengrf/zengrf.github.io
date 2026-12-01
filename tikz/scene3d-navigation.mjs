import { button, el } from './dom.mjs';
import { sceneCamera, cross3, dot3 } from './scene3d-coordinates.mjs';

const ns = 'http://www.w3.org/2000/svg';
const presets = [
  ['Right', 0, 0, 'yz', 0, 1],
  ['Left', 180, 0, 'yz', 0, -1],
  ['Back', 90, 0, 'xz', 1, 1],
  ['Front', -90, 0, 'xz', 1, -1],
  ['Top', -90, 90, 'xy', 2, 1],
  ['Bottom', -90, -90, 'xy', 2, -1],
];
export const views = Object.fromEntries([
  ['Isometric', [-45, 35.264]],
  ...presets.map(([name, az, elev, plane]) => [name, [az, elev, plane]]),
]);
function svg(tag, attrs = {}) {
  const node = document.createElementNS(ns, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}
export function toolGlyph(symbol) {
  const icon = svg('svg', { class: 'icon', 'aria-hidden': 'true', focusable: 'false' });
  const paths = {
    panel: 'M3 4h18v16H3zM15 4v16',
    orbit: 'M3.5 16c3 3 16-2 17-8 .5-3-3-4-6-3 M7 17a7 7 0 1 1 10 1m-11-6-3 4 4 2',
  };
  if (paths[symbol]) {
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.append(
      svg('path', {
        d: paths[symbol],
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': 1.5,
        'stroke-linejoin': 'round',
        'stroke-linecap': 'round',
      }),
    );
  } else icon.append(svg('use', { href: '#i-' + symbol }));
  return icon;
}
export function viewportNavigation(setView, action) {
  const nav = el('div', { class: 's3-nav', 'aria-label': 'Viewport navigation', role: 'group' });
  const cube = svg('svg', {
    class: 's3-cube',
    viewBox: '-40 -40 80 80',
    role: 'group',
    'aria-label': 'Camera orientation',
  });
  const faces = presets.map(([name, , , plane, axis, sign]) => {
    const g = svg('g', {
      role: 'button',
      'aria-label': name + ' view',
      tabindex: '0',
      class: 's3-cube-face',
      'data-plane': plane,
    });
    const path = svg('polygon'),
      text = svg('text', { 'aria-hidden': 'true' }),
      tip = svg('title');
    text.textContent = name;
    tip.textContent = name + ' view · draw on ' + plane.toUpperCase();
    g.append(tip, path, text);
    g.addEventListener('click', () => setView(name));
    g.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        setView(name);
      }
    });
    cube.append(g);
    return { g, path, text, axis, sign };
  });
  const zoom = el('div', { class: 's3-zoom', role: 'group', 'aria-label': 'Zoom controls' });
  for (const [name, cmd, icon] of [
    ['Zoom out', 'zoom-out', 'zoom-out'],
    ['Fit scene', 'fit', 'fit'],
    ['Zoom in', 'zoom-in', 'zoom-in'],
  ]) {
    const b = button('', () => action(cmd), { title: name, 'aria-label': name });
    b.append(toolGlyph(icon));
    zoom.append(b);
  }
  nav.append(cube, zoom);
  let last;
  function update(scene) {
    const { toward, screen } = sceneCamera(scene),
      right = screen[0].map((x) => x / Math.hypot(...screen[0])),
      up = cross3(toward, right);
    const key = right.join() + up.join();
    if (key === last) return;
    last = key;
    const project = (p) => [22 * dot3(right, p), -22 * dot3(up, p)];
    for (const { g, path, text, axis, sign } of faces) {
      const facing = toward[axis] * sign;
      g.style.display = facing > 0.002 ? '' : 'none';
      if (facing <= 0.002) continue;
      const corners = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map((ab) => {
        const v = [];
        let at = 0;
        for (let i = 0; i < 3; i++) v[i] = i === axis ? sign : ab[at++];
        return project(v).join(',');
      });
      path.setAttribute('points', corners.join(' '));
      const [x, y] = project([0, 1, 2].map((i) => (i === axis ? sign : 0)));
      text.setAttribute('x', x);
      text.setAttribute('y', y);
      text.style.visibility = facing > 0.25 ? 'visible' : 'hidden';
      g.setAttribute('aria-pressed', String(facing > 0.9999));
    }
  }
  return { node: nav, update };
}
