import { sceneDefaults, sceneGeometry } from './scene3d-model.mjs';

const artWidth = 110,
  artHeight = 72;
const round = (v) => String(+v.toFixed(1));
const toolPath = {
  midpoint: 'M14 53 L95 16 M13 50l3 6m77-43 3 6',
  foot: 'M11 53 L98 53 M45 13 V53 M45 44h9v9',
  intersection: 'M8 41 L76 25 L99 39 L31 55 Z M26 6 L76 64',
  section: 'M15 37 C15 4 95 4 95 37 C95 71 15 71 15 37 M15 37 C29 20 81 20 95 37 C81 53 29 53 15 37 Z',
};
// Douglas–Peucker in thumbnail pixels. Native scene paths retain every sample.
function simplify(points) {
  if (points.length < 3) return points;
  const keep = new Set([0, points.length - 1]),
    stack = [[0, points.length - 1]];
  while (stack.length) {
    const [start, end] = stack.pop(),
      [ax, ay] = points[start],
      [bx, by] = points[end],
      dx = bx - ax,
      dy = by - ay,
      len = dx * dx + dy * dy;
    let far = 0.22 ** 2,
      index = -1;
    for (let i = start + 1; i < end; i++) {
      const [x, y] = points[i],
        f = len ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
      const d = (x - ax - f * dx) ** 2 + (y - ay - f * dy) ** 2;
      if (d > far) {
        far = d;
        index = i;
      }
    }
    if (index !== -1) {
      keep.add(index);
      stack.push([start, index], [index, end]);
    }
  }
  return points.filter((_, i) => keep.has(i));
}
export function thumbnailArt(item, objects) {
  if (item.construction) {
    const [x, y] = item.id === 'foot' ? [45, 53] : item.id === 'intersection' ? [56, 39] : [55, 35];
    return (
      '<path d="' +
      toolPath[item.id] +
      '" fill="none" stroke="#336568" stroke-width="1.7"/><circle cx="' +
      x +
      '" cy="' +
      y +
      '" r="2.7" fill="#a14831"/>'
    );
  }
  if (item.id === 'inset')
    return '<g fill="none" stroke-linejoin="round"><rect x="13" y="10" width="84" height="51" rx="2" fill="#faf8ee" stroke="#aa9779"/><path d="M21 50h66 M25 54V17" stroke="#7c7467"/><path d="M25 40Q35 14 47 35T69 35T87 28" stroke="#246870" stroke-width="2"/></g>';
  // Geometries supply validated numeric coordinates and six-digit ink colors.
  const geometry = sceneGeometry(
    { ...sceneDefaults(), axes: false, objects: objects ?? item.create() },
    { interactive: true },
  );
  const { bounds: b } = geometry;
  const w = Math.max(0.5, b.right - b.left),
    h = Math.max(0.5, b.top - b.bottom),
    s = Math.min((artWidth - 12) / w, (artHeight - 13) / h);
  const project = ([x, y]) => [
    (x - (b.left + b.right) / 2) * s + artWidth / 2,
    artHeight / 2 - (y - (b.bottom + b.top) / 2) * s,
  ];
  const output = [];
  let style = null,
    segments = [];
  function flush() {
    if (segments.length) output.push('<path ' + style + ' d="' + segments.join('') + '"/>');
    segments = [];
  }
  for (const p of geometry.paint) {
    if (p.kind === 'point' || p.kind === 'label') {
      flush();
      const [x, y] = project([p.x, p.y]).map(round);
      if (p.kind === 'point')
        output.push('<circle cx="' + x + '" cy="' + y + '" r="2.4" fill="' + p.ink + '"/>');
      else
        output.push(
          '<text x="' +
            x +
            '" y="' +
            y +
            '" dy=".3em" text-anchor="middle" font-size="25" font-style="italic" fill="' +
            p.ink +
            '">α</text>',
        );
      continue;
    }
    if (!p.points.length || (!p.width && !p.fill)) continue;
    const stroke = p.width ? p.ink : 'none',
      fill = p.fill ?? 'none';
    const next =
      'stroke="' +
      stroke +
      '" fill="' +
      fill +
      '"' +
      (p.fill ? ' fill-opacity="' + round(p.fillOpacity ?? 0.15) + '"' : '') +
      (p.dash ? ' stroke-dasharray="2 2"' : '') +
      ' stroke-width="' +
      round(Math.min(2.7, Math.max(0.65, p.width * 0.95))) +
      '"' +
      (p.opacity < 1 ? ' opacity="' + round(p.opacity) + '"' : '');
    if (style !== next || p.fill) flush();
    style = next;
    const line = simplify(p.points.map(project));
    segments.push(
      line.map(([x, y], i) => (i ? 'L' : 'M') + round(x) + ' ' + round(y)).join('') + (p.closed ? 'Z' : ''),
    );
    if (p.arrow && line.length >= 2) {
      const [a, b] = line.slice(-2),
        dx = b[0] - a[0],
        dy = b[1] - a[1],
        norm = Math.hypot(dx, dy);
      if (norm > 0.05) {
        const length = Math.min(4.3, 0.45 * norm),
          ux = dx / norm,
          uy = dy / norm;
        const tip = (offset) =>
          round(b[0] - length * ux + offset * length * 0.45 * uy) +
          ' ' +
          round(b[1] - length * uy - offset * length * 0.45 * ux);
        segments.push('M' + tip(1) + 'L' + b.map(round).join(' ') + 'L' + tip(-1));
      }
    }
  }
  flush();
  return output.join('');
}
