import { subjectShapePresets } from './subject-shapes.mjs';
import { surfaceShapePresets } from './surface-model.mjs';

// Geometry is shared by the gallery, drawing canvas and TikZ serialization.
// Coordinates are y-up in a [-1,1] square; the natural aspect fits that
// square to the intended proportions. Each outline is a standard SVG path.
const fmt = (value) => String(Number(value.toFixed(6)));
const records = [],
  byId = new Map(),
  byTikz = new Map();
let group;
function define(id, label, aspect, outline, keywords = '') {
  const preset = Object.freeze({ id, label, group, aspect, keywords });
  const commands = readPath(outline);
  const tex = commands
    .map(([op, ...n]) => {
      const xy = (i) => '(' + fmt(n[i]) + ',' + fmt(n[i + 1]) + ')';
      if (op === 'M') return xy(0);
      if (op === 'L') return '-- ' + xy(0);
      if (op === 'C') return '.. controls ' + xy(0) + ' and ' + xy(2) + ' .. ' + xy(4);
      return '-- cycle';
    })
    .join(' ');
  const key = texKey(tex);
  if (byId.has(id) || (byTikz.has(key) && !['rect', 'circle', 'ellipse'].includes(id)))
    throw new Error('Duplicate shape preset: ' + id);
  byId.set(id, { preset, commands, tex });
  // Direct tools write primitive TikZ commands. Identically framed outlines
  // can describe a different gallery item, such as a square.
  if (!['rect', 'circle', 'ellipse'].includes(id)) byTikz.set(key, id);
  records.push(preset);
}
function readPath(outline) {
  const tokens = outline.match(/[MLCZ]|[-+]?(?:\d*\.)?\d+/g);
  let op;
  const commands = [];
  for (let i = 0; i < tokens.length; ) {
    if (/^[MLCZ]$/.test(tokens[i])) op = tokens[i++];
    const size = { M: 2, L: 2, C: 6, Z: 0 }[op];
    if (size === undefined || i + size > tokens.length) throw new Error('Invalid shape outline');
    const args = tokens.slice(i, i + size).map(Number);
    if (!args.every(Number.isFinite)) throw new Error('Invalid shape coordinates');
    commands.push([op, ...args]);
    i += size;
    if (op === 'M') op = 'L';
    else if (op === 'Z') op = undefined;
  }
  return commands;
}
function polygon(vertices) {
  return 'M ' + vertices.map(([x, y]) => fmt(x) + ' ' + fmt(y)).join(' ') + ' Z';
}
function radial(count, radius, rotation = Math.PI / 2) {
  const points = Array.from({ length: count }, (_, i) => {
    const theta = rotation + (2 * Math.PI * i) / count,
      r = radius(i);
    return [r * Math.cos(theta), r * Math.sin(theta)];
  });
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  const left = Math.min(...xs),
    bottom = Math.min(...ys);
  const w = Math.max(...xs) - left,
    h = Math.max(...ys) - bottom;
  return {
    aspect: w / h,
    outline: polygon(points.map(([x, y]) => [(2 * (x - left)) / w - 1, (2 * (y - bottom)) / h - 1])),
  };
}
function regular(id, label, sides) {
  // Odd polygons point up. Even polygons rest on a horizontal edge.
  const shape = radial(sides, () => 1, Math.PI / 2 + (sides % 2 ? 0 : Math.PI / sides));
  define(id, label, shape.aspect, shape.outline, 'regular polygon');
}
function star(id, label, points, inner) {
  const shape = radial(2 * points, (i) => (i % 2 ? inner : 1));
  define(id, label, shape.aspect, shape.outline, 'star burst');
}
function ellipsePath(cx = 0, cy = 0, rx = 1, ry = 1, reverse = false) {
  // Four cubic quadrants, with opposite winding for the hole of an annulus.
  const k = 0.55228475,
    sy = reverse ? -ry : ry;
  const p = (x, y) => fmt(cx + x * rx) + ' ' + fmt(cy + y * sy);
  return (
    'M ' +
    p(1, 0) +
    ' C ' +
    p(1, k) +
    ' ' +
    p(k, 1) +
    ' ' +
    p(0, 1) +
    ' ' +
    p(-k, 1) +
    ' ' +
    p(-1, k) +
    ' ' +
    p(-1, 0) +
    ' ' +
    p(-1, -k) +
    ' ' +
    p(-k, -1) +
    ' ' +
    p(0, -1) +
    ' ' +
    p(k, -1) +
    ' ' +
    p(1, -k) +
    ' ' +
    p(1, 0) +
    ' Z'
  );
}
const rectangle = 'M -1 -1 1 -1 1 1 -1 1 Z';

group = 'Basic shapes';
define('rect', 'Rectangle', 1.55, rectangle);
define('square', 'Square', 1, rectangle);
define(
  'rounded-rectangle',
  'Rounded rectangle',
  1.6,
  'M -.77 -1 .77 -1 C .90 -1 1 -.84 1 -.64 L 1 .64 C 1 .84 .90 1 .77 1 L -.77 1 C -.90 1 -1 .84 -1 .64 L -1 -.64 C -1 -.84 -.90 -1 -.77 -1 Z',
);
define('circle', 'Circle', 1, ellipsePath());
define('ellipse', 'Ellipse', 1.65, ellipsePath(), 'oval');
define(
  'semicircle',
  'Semicircle',
  2,
  'M -1 -1 C -1 .10457 -.552285 1 0 1 .552285 1 1 .10457 1 -1 Z',
  'half circle',
);
define('sector', 'Circular sector', 1, 'M -1 -1 1 -1 C 1 .10457 .10457 1 -1 1 Z', 'quarter circle quadrant');
define('ring', 'Ring', 1, ellipsePath() + ' ' + ellipsePath(0, 0, 0.59, 0.59, true), 'annulus donut');
define(
  'lens',
  'Lens',
  1.8,
  'M -1 0 C -.45 1.333333 .45 1.333333 1 0 .45 -1.333333 -.45 -1.333333 -1 0 Z',
  'vesica overlap',
);
define(
  'crescent',
  'Crescent',
  0.8,
  'M 1 0.8547 C -0.17 1.3083 -1 0.609 -1 0.0042 C -1 -0.6384 -0.12 -1.3094 1 -0.8463 C -0.37 -0.7046 -0.37 0.713 1 0.8547 Z',
  'moon',
);

group = 'Polygons';
regular('triangle', 'Equilateral triangle', 3);
define('right-triangle', 'Right triangle', 1, 'M -1 -1 1 -1 -1 1 Z');
define('diamond', 'Diamond', 1, 'M 0 1 1 0 0 -1 -1 0 Z', 'rhombus decision flowchart');
define('kite', 'Kite', 0.8, 'M 0 1 1 .30 0 -1 -1 .30 Z');
define('parallelogram', 'Parallelogram', 1.65, 'M -.55 1 1 1 .55 -1 -1 -1 Z', 'input output data flowchart');
define('trapezoid', 'Trapezoid', 1.45, 'M -.60 1 .60 1 1 -1 -1 -1 Z', 'trapezium');
regular('pentagon', 'Pentagon', 5);
regular('hexagon', 'Hexagon', 6);
regular('heptagon', 'Heptagon', 7);
regular('octagon', 'Octagon', 8);
regular('decagon', 'Decagon', 10);
regular('dodecagon', 'Dodecagon', 12);

group = 'Block arrows';
const rightArrow = [
  [-1, -0.32],
  [0.2, -0.32],
  [0.2, -1],
  [1, 0],
  [0.2, 1],
  [0.2, 0.32],
  [-1, 0.32],
];
const arrow = (id, label, transform, aspect) =>
  define(id, label, aspect, polygon(rightArrow.map(([x, y]) => transform(x, y))), 'direction block arrow');
arrow('right-arrow', 'Right arrow', (x, y) => [x, y], 1.8);
arrow('left-arrow', 'Left arrow', (x, y) => [-x, y], 1.8);
arrow('up-arrow', 'Up arrow', (x, y) => [-y, x], 1 / 1.8);
arrow('down-arrow', 'Down arrow', (x, y) => [y, -x], 1 / 1.8);
const bothArrow = [
  [-1, 0],
  [-0.45, -1],
  [-0.45, -0.32],
  [0.45, -0.32],
  [0.45, -1],
  [1, 0],
  [0.45, 1],
  [0.45, 0.32],
  [-0.45, 0.32],
  [-0.45, 1],
];
define('left-right-arrow', 'Left–right arrow', 2.1, polygon(bothArrow), 'double horizontal bidirectional');
define(
  'up-down-arrow',
  'Up–down arrow',
  1 / 2.1,
  polygon(bothArrow.map(([x, y]) => [-y, x])),
  'double vertical bidirectional',
);
define('chevron', 'Chevron', 1.35, 'M -1 1 .20 1 1 0 .20 -1 -1 -1 -.20 0 Z');
define('notched-arrow', 'Notched arrow', 1.8, 'M -1 .52 .18 .52 .18 1 1 0 .18 -1 .18 -.52 -1 -.52 -.70 0 Z');
define(
  'elbow-arrow',
  'Elbow arrow',
  1.4,
  'M -1 -1 -.58 -1 -.58 .23 .22 .23 .22 -.16 1 .42 .22 1 .22 .65 -1 .65 Z',
  'bent turn',
);
define(
  'four-way-arrow',
  'Four-way arrow',
  1,
  'M 0 1 .35 .61 .16 .61 .16 .16 .61 .16 .61 .35 1 0 .61 -.35 .61 -.16 .16 -.16 .16 -.61 .35 -.61 0 -1 -.35 -.61 -.16 -.61 -.16 -.16 -.61 -.16 -.61 -.35 -1 0 -.61 .35 -.61 .16 -.16 .16 -.16 .61 -.35 .61 Z',
  'quad directions',
);

group = 'Flowchart';
define(
  'terminator',
  'Terminator',
  2.5,
  'M -.60 1 .60 1 C .821 1 1 .552 1 0 1 -.552 .821 -1 .60 -1 L -.60 -1 C -.821 -1 -1 -.552 -1 0 -1 .552 -.821 1 -.60 1 Z',
  'start end capsule pill',
);
define(
  'database',
  'Database',
  1.05,
  'M -1 .70 C -1 1.10 1 1.10 1 .70 L 1 -.70 C 1 -1.10 -1 -1.10 -1 -.70 Z M 1 .70 C 1 .30 -1 .30 -1 .70',
  'cylinder storage',
);
define('document', 'Document', 1.45, 'M -1 1 1 1 1 -.77 C .29 -.10 -.20 -1.50 -1 -.77 Z', 'paper wavy');
define(
  'predefined-process',
  'Predefined process',
  1.6,
  rectangle + ' M -.76 -1 -.76 1 M .76 -1 .76 1',
  'subroutine function',
);
define('manual-input', 'Manual input', 1.5, 'M -1 .47 1 1 1 -1 -1 -1 Z', 'input sloped');
define(
  'manual-operation',
  'Manual operation',
  1.55,
  'M -1 1 1 1 .64 -1 -.64 -1 Z',
  'manual process trapezoid',
);
define('preparation', 'Preparation', 1.85, 'M -.59 1 .59 1 1 0 .59 -1 -.59 -1 -1 0 Z', 'initialize setup');
define('off-page', 'Off-page connector', 1.1, 'M -1 1 1 1 1 -.35 0 -1 -1 -.35 Z', 'continuation');
define('delay', 'Delay', 1.65, 'M -1 1 .28 1 C .68 1 1 .5523 1 0 1 -.5523 .68 -1 .28 -1 L -1 -1 Z', 'wait');
define(
  'display',
  'Display',
  1.65,
  'M -1 0 -.62 1 .53 1 C 1.17 .73 1.17 -.73 .53 -1 L -.62 -1 Z',
  'screen output',
);
define('punched-card', 'Punched card', 1.55, 'M -1 .53 -.68 1 1 1 1 -1 -1 -1 Z', 'card');
define(
  'internal-storage',
  'Internal storage',
  1.35,
  rectangle + ' M -.64 -1 -.64 1 M -1 .56 1 .56',
  'memory',
);

group = 'Solid figures';
define(
  'cube',
  'Cube',
  1.05,
  'M 0 1 1 .55 1 -.55 0 -1 -1 -.55 -1 .55 Z M -1 .55 0 .10 M 0 .10 1 .55 M 0 .10 0 -1',
  'cuboid box isometric 3D',
);
define(
  'cone',
  'Cone',
  1.04,
  'M 0 1 1 -.64 C 1 -1.12 -1 -1.12 -1 -.64 Z M -1 -.64 C -1 -.16 1 -.16 1 -.64',
  'solid conic base 3D',
);
define(
  'sphere',
  'Sphere',
  1,
  ellipsePath() + ' M -1 0 C -1 -.48 1 -.48 1 0 M 0 1 C -.63 .82 -.63 -.82 0 -1',
  'ball globe hemisphere meridian 3D',
);
define(
  'triangular-prism',
  'Triangular prism',
  1.45,
  'M -1 -.55 -.62 .55 .22 1 1 -.55 .16 -1 Z M -.62 .55 .16 -1',
  'wedge prism polyhedron 3D',
);
define(
  'tetrahedron',
  'Tetrahedron',
  1.06,
  'M -1 -1 1 -.72 .10 1 Z M -.22 -.15 -1 -1 M -.22 -.15 1 -.72 M -.22 -.15 .10 1',
  'triangular pyramid simplex polyhedron 3D',
);
define(
  'square-pyramid',
  'Square pyramid',
  1.25,
  'M 0 1 1 -.40 .33 -1 -1 -.56 Z M 0 1 .33 -1',
  'pyramid polyhedron 3D',
);

group = 'Stars and symbols';
star('four-point-star', 'Four-point star', 4, 0.29);
star('five-point-star', 'Five-point star', 5, 0.42);
star('six-point-star', 'Six-point star', 6, 0.53);
star('eight-point-star', 'Eight-point star', 8, 0.46);
star('sunburst', 'Sunburst', 14, 0.77);
const cog = radial(48, (i) => (i % 4 === 1 || i % 4 === 2 ? 1 : 0.8));
define('gear', 'Gear', 1, cog.outline + ' ' + ellipsePath(0, 0, 0.34, 0.34, true), 'cog wheel');
define(
  'cross',
  'Cross',
  1,
  'M -.29 1 .29 1 .29 .29 1 .29 1 -.29 .29 -.29 .29 -1 -.29 -1 -.29 -.29 -1 -.29 -1 .29 -.29 .29 Z',
  'plus addition',
);
define(
  'heart',
  'Heart',
  1.05,
  'M 0 0.4644 C -0.43 1.3587 -1 0.9853 -1 0.4152 C -1 -0.0762 -0.62 -0.4496 0 -1 C 0.62 -0.4496 1 -0.0762 1 0.4152 C 1 0.9853 0.43 1.3587 0 0.4644 Z',
);
define(
  'lightning',
  'Lightning bolt',
  0.78,
  'M 0.0681 1 L 1 1 L 0.2251 0.18 L 0.7801 0.18 L -0.6126 -1 L -0.1937 -0.2 L -1 -0.2 Z',
  'flash',
);
define(
  'shield',
  'Shield',
  0.85,
  'M -1 .75 C -.52 .74 -.22 .90 0 1 .22 .90 .52 .74 1 .75 L .89 -.08 C .79 -.50 .38 -.80 0 -1 -.38 -.80 -.79 -.50 -.89 -.08 Z',
);
define(
  'speech-bubble',
  'Speech bubble',
  1.52,
  'M -.78 1 .78 1 C .90 1 1 .86 1 .69 L 1 -.37 C 1 -.54 .90 -.68 .78 -.68 L -.17 -.68 -.66 -1 -.58 -.68 -.78 -.68 C -.90 -.68 -1 -.54 -1 -.37 L -1 .69 C -1 .86 -.90 1 -.78 1 Z',
  'callout annotation',
);
define(
  'cloud',
  'Cloud',
  1.65,
  'M -0.6198 -0.7415 C -1.0796 -0.7415 -1.1187 -0.0276 -0.7568 0.1634 C -0.8644 0.6862 -0.4633 0.9476 -0.1796 0.6963 C 0.016 1.1487 0.4758 1.0683 0.5639 0.636 C 0.8769 0.7968 1.0921 0.3946 0.8867 0.093 C 1.1508 -0.2187 0.916 -0.7113 0.5639 -0.651 C 0.4073 -1.0331 0.0747 -1.1035 -0.1894 -0.8521 C -0.3361 -1.023 -0.5611 -0.9527 -0.6198 -0.7415 Z',
);

group = 'Math and logic';
define(
  'and-gate',
  'AND gate',
  1.3,
  'M -1 1 0 1 C .552285 1 1 .552285 1 0 1 -.552285 .552285 -1 0 -1 L -1 -1 Z',
  'logic conjunction',
);
define(
  'or-gate',
  'OR gate',
  1.4,
  'M -1 1 C -.20 1 .55 .83 1 0 .55 -.83 -.20 -1 -1 -1 -.54 -.45 -.54 .45 -1 1 Z',
  'logic disjunction',
);
define(
  'not-gate',
  'NOT gate',
  1.35,
  'M -1 1 .65 0 -1 -1 Z ' + ellipsePath(0.827, 0, 0.173, 0.234),
  'logic inverter',
);
define(
  'venn',
  'Venn diagram',
  1.64,
  ellipsePath(-0.39, 0, 0.61, 1) + ' ' + ellipsePath(0.39, 0, 0.61, 1),
  'two sets intersection',
);
define(
  'infinity',
  'Infinity',
  2.25,
  'M 0 0 C -.27 .75 -.43 1 -.62 1 -.84 1 -1 .55 -1 0 -1 -.55 -.84 -1 -.62 -1 -.43 -1 -.27 -.75 0 0 .27 .75 .43 1 .62 1 .84 1 1 .55 1 0 1 -.55 .84 -1 .62 -1 .43 -1 .27 -.75 0 0 Z',
  'lemniscate',
);
const brace =
  'M 1 1 C .16 1 .07 .93 .07 .64 L .07 .22 C .07 .06 -.23 .02 -1 0 -.23 -.02 .07 -.06 .07 -.22 L .07 -.64 C .07 -.93 .16 -1 1 -1';
define('left-brace', 'Left brace', 0.23, brace, 'curly bracket delimiter');
define(
  'right-brace',
  'Right brace',
  0.23,
  'M -1 1 C -.16 1 -.07 .93 -.07 .64 L -.07 .22 C -.07 .06 .23 .02 1 0 .23 -.02 -.07 -.06 -.07 -.22 L -.07 -.64 C -.07 -.93 -.16 -1 -1 -1',
  'curly bracket delimiter',
);
define('left-bracket', 'Left bracket', 0.22, 'M 1 1 -1 1 -1 -1 1 -1', 'square delimiter');
define('right-bracket', 'Right bracket', 0.22, 'M -1 1 1 1 1 -1 -1 -1', 'square delimiter');

for (const item of subjectShapePresets()) {
  group = item.group;
  define(item.id, item.label, item.aspect, item.outline, item.keywords);
}
group = 'Surface wireframes';
for (const item of surfaceShapePresets())
  define(item.id, item.label, item.aspect, item.outline, item.keywords);
export const surfaceIdForShape = (id) =>
  byId.get(id)?.preset.group === 'Surface wireframes' ? id.slice(5) : undefined;
export const shapePresets = Object.freeze(records);
export const presetById = (id) => byId.get(id)?.preset;
export const presetTeXBody = (id) => byId.get(id)?.tex;
function texKey(body) {
  // Harmless edits to formatting or decimal spelling retain the source shape.
  return body.replace(/\s+/g, '').replace(/[-+]?(?:\d*\.)?\d+/g, (n) => fmt(Number(n)));
}
export const identifyPresetBody = (body) => byTikz.get(texKey(body));

function fit(commands, x, y, x2, y2) {
  const cx = (x + x2) / 2,
    cy = (y + y2) / 2,
    rx = Math.abs(x2 - x) / 2,
    ry = Math.abs(y2 - y) / 2;
  return commands.map(([op, ...values]) => [
    op,
    ...values.map((v, i) => (i % 2 ? cy + v * ry : cx + v * rx)),
  ]);
}
export function presetCommands(id, x = -1, y = -1, x2 = 1, y2 = 1) {
  const commands = byId.get(id)?.commands;
  return commands ? fit(commands, x, y, x2, y2) : [];
}
export function presetPath(id, x = -1, y = -1, x2 = 1, y2 = 1) {
  const commands = byId.get(id)?.commands;
  if (!commands) return '';
  return fit(commands, x, y, x2, y2)
    .map(([op, ...n]) => op + n.map(fmt).join(' '))
    .join(' ');
}
export function presetContours(id, x = -1, y = -1, x2 = 1, y2 = 1, steps = 10) {
  const commands = byId.get(id)?.commands;
  if (!commands) return [];
  const contours = [];
  let points, last;
  const count = Math.max(1, Math.min(128, Math.round(steps) || 10));
  for (const [op, a, b, c, d, e, f] of fit(commands, x, y, x2, y2)) {
    if (op === 'M') {
      points = [];
      contours.push(points);
      last = { x: a, y: b };
      points.push(last);
    } else if (op === 'L') {
      last = { x: a, y: b };
      points.push(last);
    } else if (op === 'C') {
      for (let i = 1; i <= count; i++) {
        const t = i / count,
          s = 1 - t;
        points.push({
          x: s ** 3 * last.x + 3 * s * s * t * a + 3 * s * t * t * c + t ** 3 * e,
          y: s ** 3 * last.y + 3 * s * s * t * b + 3 * s * t * t * d + t ** 3 * f,
        });
      }
      last = points.at(-1);
    } else if (op === 'Z') {
      last = points[0];
      if (last.x !== points.at(-1).x || last.y !== points.at(-1).y) points.push(last);
    }
  }
  return contours;
}
