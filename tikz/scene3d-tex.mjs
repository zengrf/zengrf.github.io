import { scenePrintScale } from './scene3d-coordinates.mjs';
import { sceneDefaults, objectDefaults, validateScene, sceneGeometry } from './scene3d-model.mjs';
import { expandMathShorthands } from './math-shorthand.mjs';
import { readSceneMetadata, writeSceneMetadata } from './scene3d-metadata.mjs';
import { tdplotCamera } from './scene3d-tdplot.mjs';
import { group, split, cm } from './plot-tex.mjs';

export const sceneMarker = '% !tikz-studio-scene3d ';
const pointPerPixel = 72.27 / 96;
const number = (n) => String(Number(n.toFixed(6)));
const triple = (p) => '(' + p.map(number).join(',') + ')';
const nativeColor = (hex) => {
  const [r, g, b] = hex
    .slice(1)
    .match(/../g)
    .map((v) => parseInt(v, 16));
  return '{rgb,255:red,' + r + ';green,' + g + ';blue,' + b + '}';
};
const math = (text) => '$' + expandMathShorthands(text.replace(/^\$([^$]*)\$$/s, '$1')) + '$';

function pathStyle(p) {
  const opts = [];
  if (p.width > 0) {
    opts.push('draw=' + nativeColor(p.ink), 'line width=' + number(p.width * pointPerPixel) + 'pt');
    if (p.opacity != null && p.opacity < 1) opts.push('draw opacity=' + number(p.opacity));
    if (p.dash) {
      const lengths = String(p.dash)
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      if (lengths.length && lengths.every((n) => Number.isFinite(n) && n > 0)) {
        const pattern = lengths.length % 2 ? [...lengths, ...lengths] : lengths;
        opts.push(
          'dash pattern=' +
            pattern.map((n, i) => (i % 2 ? 'off ' : 'on ') + number(n * pointPerPixel) + 'pt').join(' '),
        );
      } else opts.push('dashed');
    }
  }
  if (p.fill) {
    opts.push('fill=' + nativeColor(p.fill));
    const opacity = (p.fillOpacity ?? 1) * (p.opacity ?? 1);
    if (opacity < 1) opts.push('fill opacity=' + number(opacity));
  }
  if (p.arrow) opts.push('->');
  return opts.join(',');
}

export function sceneTeX(input) {
  const model = validateScene(input);
  const { paths, marks, paint = [...paths, ...marks], basis, bounds } = sceneGeometry(model);
  const scale = scenePrintScale(model, bounds);
  const pageCoord = ([x, y]) => '(' + number(scale * x) + 'cm,' + number(scale * y) + 'cm)';
  const options = basis.map(
    ([x, y], i) => 'xyz'[i] + '={(' + number(scale * x) + 'cm,' + number(scale * y) + 'cm)}',
  );
  if (!model.camera) options.push('line join=round', 'line cap=round');
  const frame = '\\begin{tikzpicture}[' + options.join(', ') + ']\n';
  const styles = new Map(),
    lines = [];
  for (const item of paint) {
    if (item.kind === 'point' || item.kind === 'label') {
      const color = nativeColor(item.ink),
        pos = item.page ? pageCoord([item.x, item.y]) : triple(item.xyz);
      const opacity = item.opacity != null && item.opacity < 1 ? ',opacity=' + number(item.opacity) : '';
      if (item.kind === 'point') {
        lines.push(
          '\\fill[fill=' +
            color +
            opacity +
            '] ' +
            pos +
            ' circle[radius=' +
            number(item.radius * pointPerPixel) +
            'pt];',
        );
      }
      if (item.text) {
        const offset = item.kind === 'point' ? ',anchor=south west' : '';
        lines.push('\\node[text=' + color + opacity + offset + '] at ' + pos + ' {' + math(item.text) + '};');
      }
      continue;
    }
    if (item.xyz.length < 2 || (!item.width && !item.fill)) continue;
    const style = pathStyle(item);
    if (!styles.has(style)) styles.set(style, 'sceneLine' + styles.size);
    lines.push(
      '\\path[' +
        styles.get(style) +
        '] ' +
        (item.page ? item.points : item.xyz)
          .map(
            (p, i) => (i ? (i % 24 === 0 ? '\n  -- ' : ' -- ') : '') + (item.page ? pageCoord(p) : triple(p)),
          )
          .join('') +
        (item.closed ? ' -- cycle' : '') +
        ';',
    );
  }
  const definitions = Array.from(styles, ([style, name]) => '\\tikzset{' + name + '/.style={' + style + '}}');
  const body = [...definitions, ...lines, '\\end{tikzpicture}'].join('\n');
  return writeSceneMetadata(sceneMarker, model, frame, body);
}

export const readScene = (input) => readSceneMetadata(input, sceneMarker);

const scalar = '[-+]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)';
const coordinate = new RegExp(
  '^\\(\\s*(' + scalar + ')\\s*,\\s*(' + scalar + ')\\s*,\\s*(' + scalar + ')\\s*\\)',
);
const nativeBasis = [
  [1, 0],
  [0, 1],
  [-0.385, -0.385],
];
function parseProjection(options, prefix) {
  let basis = nativeBasis.map((v) => v.slice()),
    camera,
    scale = 1;
  const length = '(' + scalar + '(?:cm|mm|pt|bp|in))';
  const vector = new RegExp(
    '^([xyz])\\s*=\\s*(\\{?)\\s*\\(\\s*' + length + '\\s*,\\s*' + length + '\\s*\\)\\s*(\\}?)$',
  );
  for (const entry of split(options)
    .map((x) => x.trim())
    .filter(Boolean)) {
    if (entry === 'tdplot_main_coords') {
      camera = tdplotCamera(prefix);
      if (!camera) return null;
      basis = camera.basis.map((v) => v.slice());
      continue;
    }
    const factor = new RegExp('^scale\\s*=\\s*(' + scalar + ')$').exec(entry);
    if (factor) {
      scale *= Number(factor[1]);
      if (!Number.isFinite(scale) || scale <= 0 || scale > 1000) return null;
      continue;
    }
    const m = vector.exec(entry);
    if (!m || m[2].length !== m[5].length) return null;
    basis['xyz'.indexOf(m[1])] = [cm(m[3]), cm(m[4])];
  }
  return { basis: basis.map((v) => v.map((x) => x * scale)), scale, camera };
}
const colors = {
  black: '#000000',
  white: '#ffffff',
  red: '#ff0000',
  green: '#00ff00',
  blue: '#0000ff',
  cyan: '#00ffff',
  magenta: '#ff00ff',
  yellow: '#ffff00',
  gray: '#808080',
  lightgray: '#bfbfbf',
  darkgray: '#404040',
  orange: '#ff8000',
  teal: '#008080',
  purple: '#bf0040',
};
const penWidths = {
  'ultra thin': 0.1,
  'very thin': 0.2,
  thin: 0.4,
  semithick: 0.6,
  thick: 0.8,
  'very thick': 1.2,
  'ultra thick': 1.6,
};
function colorValue(value) {
  if (Object.hasOwn(colors, value)) return colors[value];
  const mix = /^([a-z]+)!([\d.]+)(?:!([a-z]+))?$/.exec(value);
  if (!mix || !Object.hasOwn(colors, mix[1]) || !Object.hasOwn(colors, mix[3] || 'white')) return null;
  const f = Number(mix[2]) / 100;
  if (!Number.isFinite(f) || f < 0 || f > 1) return null;
  const channels = (hex) =>
    hex
      .slice(1)
      .match(/../g)
      .map((c) => parseInt(c, 16));
  const a = channels(colors[mix[1]]),
    b = channels(colors[mix[3] || 'white']);
  return (
    '#' +
    a
      .map((n, i) =>
        Math.round(n * f + b[i] * (1 - f))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
function styleOf(command, src) {
  let color = colors.black,
    fillColor,
    base = color;
  let opacity = 1,
    fillAlpha = 1,
    dashed = false,
    arrow = false,
    width = 0.4 / pointPerPixel;
  let stroke = command === 'draw' || command === 'filldraw';
  let filled = command === 'fill' || command === 'filldraw';
  for (const item of split(src)
    .map((s) => s.trim())
    .filter(Boolean)) {
    const fields = item.split(/\s*=\s*/);
    if (fields.length > 2) return null;
    const [k, v] = fields;
    const ink = colorValue(v ?? k);
    if ((v == null || k === 'color') && ink) {
      base = color = ink;
      fillColor = ink;
    } else if ((k === 'draw' || k === 'fill') && command !== 'node') {
      if (v != null && v !== 'none' && !ink) return null;
      if (k === 'draw') {
        stroke = v !== 'none';
        color = ink || base;
      }
      if (k === 'fill') {
        filled = v !== 'none';
        fillColor = ink || base;
      }
    } else if (k === 'text' && command === 'node' && ink) {
      color = ink;
    } else if (['opacity', 'draw opacity', 'fill opacity'].includes(k)) {
      if (!v || !new RegExp('^' + scalar + '$').test(v) || Number(v) < 0 || Number(v) > 1) return null;
      if (command === 'node' && k !== 'opacity') return null;
      if (k !== 'fill opacity') opacity = Number(v);
      if (k !== 'draw opacity') fillAlpha = Number(v);
    } else if (item === 'dashed' && command !== 'node') dashed = true;
    else if (['->', '<-'].includes(item) && command !== 'node') arrow = item;
    else if (Object.hasOwn(penWidths, item)) width = penWidths[item] / pointPerPixel;
    else if (k === 'line width' && Number.isFinite(cm(v))) width = (cm(v) * 96) / 2.54;
    else return null;
  }
  if ((stroke && width <= 0) || (command !== 'node' && !stroke && !filled)) return null;
  if (filled && stroke && fillAlpha > opacity) return null;
  const fillOpacity = !filled || fillAlpha === 0 ? 0 : stroke ? fillAlpha / opacity : fillAlpha;
  return {
    color,
    fill: filled ? fillColor || base : null,
    width: stroke ? width : 0,
    dashed,
    arrow,
    opacity: stroke || command === 'node' ? opacity : 1,
    fillOpacity,
  };
}
function importBody(body, scene, scale) {
  let pos = 0;
  const ws = () => {
    while (/\s/.test(body[pos] || 'x')) pos++;
  };
  function token(re) {
    ws();
    const m = re.exec(body.slice(pos));
    if (m) pos += m[0].length;
    return m;
  }
  function bracket(open, close) {
    ws();
    const result = group(body, pos, open, close);
    if (!result) return null;
    pos = result.end;
    return result.inner;
  }
  function xyz() {
    const m = token(coordinate);
    return m ? m.slice(1).map(Number) : null;
  }
  while (pos < body.length) {
    ws();
    if (pos === body.length) break;
    const cmd = token(/^\\(draw|filldraw|fill|path|node)\b/)?.[1];
    if (!cmd) return false;
    const style = styleOf(cmd, bracket('[', ']') ?? '');
    if (!style) return false;
    const { arrow, ...appearance } = style;
    let object;
    if (cmd === 'node') {
      if (!token(/^at\b/)) return false;
      const at = xyz(),
        label = bracket('{', '}');
      if (!at || !label || label.includes('%')) return false;
      object = objectDefaults('label');
      const mathLabel = /^\$([^$]+)\$$/s.exec(label);
      if (!mathLabel && label.includes('$')) return false;
      Object.assign(object, {
        at,
        text: mathLabel ? mathLabel[1] : '\\mbox{' + label + '}',
        color: style.color,
        opacity: style.opacity,
      });
    } else {
      const at = xyz();
      if (!at) return false;
      if (token(/^circle\b/)) {
        const opts = bracket('[', ']'),
          bodyLength = opts == null ? bracket('(', ')') : null;
        const radius = cm(opts?.match(/^\s*radius\s*=\s*(\S+)\s*$/)?.[1] || bodyLength?.trim());
        // An outlined circle is a disk in the current 2D canvas plane. This
        // conversion is specifically for the filled screen-space point marker.
        if (!Number.isFinite(radius) || !style.fill || style.width || arrow) return false;
        object = Object.assign(objectDefaults('point'), {
          at,
          text: '',
          color: style.fill,
          opacity: style.fillOpacity,
          radius: (radius * scale * 96) / 2.54,
        });
      } else {
        const points = [at];
        let closed = false;
        while (token(/^--/)) {
          if (token(/^cycle\b/)) {
            closed = true;
            break;
          }
          const p = xyz();
          if (!p) return false;
          points.push(p);
        }
        if (points.length < 2 || (closed && points.length < 3) || (arrow && (closed || points.length !== 2)))
          return false;
        if (style.fill && !closed) {
          if (style.width) return false;
          closed = true;
        }
        const kind = closed ? 'polygon' : points.length === 2 ? (arrow ? 'vector' : 'segment') : 'polyline';
        if (arrow === '<-') points.reverse();
        object = Object.assign(
          objectDefaults(kind),
          appearance,
          points.length === 2 ? { a: points[0], b: points[1] } : { points },
        );
      }
    }
    if (!token(/^;/)) return false;
    // Deterministic IDs keep selections and construction references stable
    // when the parent source is reparsed. IDs never enter the native TeX namespace.
    object.id = 'imported-' + (scene.objects.length + 1);
    object.name += ' ' + (scene.objects.length + 1);
    scene.objects.push(object);
    if (scene.objects.length > 256) return false;
  }
  return scene.objects.length > 0;
}

// Admit only commands whose entire drawing semantics are represented by a
// scene object. Macros, comments, relative coordinates, inline TeX additions,
// special planes and unrecognized style options stay in the source editor.
export function importScene(input, prefix = '') {
  if (typeof input !== 'string' || input.includes('%') || !input.includes('tikzpicture')) return null;
  const picture = /^\s*\\begin\s*\{tikzpicture\}([\s\S]*)\\end\s*\{tikzpicture\}\s*$/.exec(input);
  if (!picture) return null;
  const body = picture[1].trimStart();
  const opts = group(body, 0, '[', ']');
  if (body.startsWith('[') && !opts) return null;
  const projection = parseProjection(opts?.inner || '', prefix);
  if (!projection) return null;
  try {
    const scene = sceneDefaults();
    scene.axes = false;
    if (projection.camera) {
      scene.azimuth = projection.camera.azimuth;
      scene.elevation = projection.camera.elevation;
    }
    scene.camera = { basis: projection.basis, azimuth: scene.azimuth, elevation: scene.elevation };
    if (!importBody(body.slice(opts?.end || 0), scene, projection.scale)) return null;
    return validateScene(scene);
  } catch {
    return null;
  }
}

export { pathStyle, nativeColor, math as sceneMathLabel, triple as sceneTriple };
