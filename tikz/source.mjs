import { identifyPresetBody, presetTeXBody } from './shape-presets.mjs';
import { maskTex as masked, prepareTeX, tikzPictures, tikzScopes } from './tex-import.mjs';
import { maskTex as maskStructure } from './plot-tex.mjs';

/* Editable TikZ is a deliberately conservative subset. Every editable object
 * remembers its command and the ranges of its independent source fields. The
 * surrounding document (including user macros and unrecognized commands) is
 * never reconstructed from the canvas. Coordinates are cm; line widths are pt.
 */
const NUMBER = '[-+]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)';
const UNIT = '(?:cm|mm|pt|bp|in|px)?';
const LENGTH = new RegExp(`^(${NUMBER})(cm|mm|pt|bp|in|px)?$`);
const FACTORS = { cm: 1, mm: 0.1, pt: 2.54 / 72.27, bp: 2.54 / 72, in: 2.54, px: 2.54 / 96 };
const COMMAND = /^\\(filldraw|draw|fill|path|coordinate|node)\b/;
const PALETTE = {
  black: '#000000',
  white: '#ffffff',
  blue: '#0000ff',
  red: '#ff0000',
  green: '#00ff00',
  yellow: '#ffff00',
  cyan: '#00ffff',
  magenta: '#ff00ff',
  gray: '#808080',
  grey: '#808080',
  orange: '#ff8000',
  brown: '#bf8040',
  purple: '#bf0040',
  teal: '#008080',
  violet: '#800080',
  olive: '#808000',
  pink: '#ffbfbf',
};
const LINE_WIDTHS = {
  'ultra thin': 0.1,
  'very thin': 0.2,
  thin: 0.4,
  semithick: 0.6,
  thick: 0.8,
  'very thick': 1.2,
  'ultra thick': 1.6,
};
const ESC = '\\';
const recentIds = new Map();
function fmt(n) {
  if (!Number.isFinite(Number(n))) throw new Error('A coordinate must be finite.');
  return String(Number(Number(n).toFixed(6)));
}
function cm(token) {
  const m = LENGTH.exec(token.trim());
  return m ? Number(m[1]) * FACTORS[m[2] || 'cm'] : NaN;
}
function whitespace(text, at) {
  while (at < text.length && /\s/.test(text[at])) at++;
  return at;
}
function readGroup(text, at, left, right) {
  if (text[at] !== left) return null;
  let depth = 1,
    braces = 0;
  for (let i = at + 1; i < text.length; i++) {
    const c = text[i];
    if (c === ESC) {
      i++;
      continue;
    }
    if (left !== '{') {
      if (c === '{') braces++;
      else if (c === '}') braces--;
      if (braces > 0) continue;
    }
    if (c === left) depth++;
    else if (c === right && !--depth) return { start: at, end: i + 1, body: text.slice(at + 1, i) };
  }
  return null;
}
function endOfStatement(text, at) {
  let depth = 0;
  for (let i = at; i < text.length; i++) {
    const c = text[i];
    if (c === ESC) {
      i++;
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === ';' && !depth) return i + 1;
    if (c === '\n' && !depth && /^\s*\\(?:draw|filldraw|fill|node|coordinate|end)\b/.test(text.slice(i + 1)))
      return -1;
  }
  return -1;
}
function optItems(body) {
  const items = [];
  let start = 0,
    braces = 0;
  for (let i = 0; i <= body.length; i++) {
    if (body[i] === ESC) {
      i++;
      continue;
    }
    if (body[i] === '{') braces++;
    if (body[i] === '}') braces--;
    if (i === body.length || (body[i] === ',' && !braces)) {
      const value = body.slice(start, i).trim();
      if (value) items.push(value);
      start = i + 1;
    }
  }
  return items;
}
function toCss(v) {
  if (v === 'none') return 'none';
  if (PALETTE[v]) return PALETTE[v];
  const rgb = v.match(/^\{?rgb,255\s*:\s*red,([\d.]+);green,([\d.]+);blue,([\d.]+)\}?$/i);
  if (rgb)
    return (
      '#' +
      rgb
        .slice(1)
        .map((k) => Math.round(+k).toString(16).padStart(2, '0'))
        .join('')
    );
  const m = v.match(/^(\w+)!(\d+(?:\.\d+)?)(?:!(\w+))?$/);
  if (m && PALETTE[m[1]] && PALETTE[m[3] || 'white']) {
    const a = PALETTE[m[1]],
      b = PALETTE[m[3] || 'white'],
      w = Number(m[2]) / 100;
    return (
      '#' +
      [1, 3, 5]
        .map((i) =>
          Math.round(parseInt(a.slice(i, i + 2), 16) * w + parseInt(b.slice(i, i + 2), 16) * (1 - w))
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
    );
  }
  return null;
}
export function toTexColor(color) {
  if (!color || color === 'none') return 'none';
  if (PALETTE[color]) return color;
  const hex = color.match(/^#([a-f\d]{3}|[a-f\d]{6})$/i);
  if (!hex) return 'black';
  const full = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join('') : hex[1];
  const channels = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
  const name = Object.keys(PALETTE).find((k) => PALETTE[k].slice(1) === full.toLowerCase());
  return name || `{rgb,255:red,${channels[0]};green,${channels[1]};blue,${channels[2]}}`;
}
export function styleOf(command, options) {
  const style = {
    stroke: command === 'fill' ? 'none' : '#000000',
    fill: ['fill', 'filldraw'].includes(command) ? '#000000' : 'none',
    width: 0.4,
    dashed: false,
  };
  for (const opt of options) {
    const [key, ...tail] = opt.split('='),
      value = tail.join('=').trim(),
      k = key.trim();
    if (k in LINE_WIDTHS) style.width = LINE_WIDTHS[k];
    else if (k === 'line width') {
      const length = cm(value);
      if (Number.isFinite(length)) style.width = length / FACTORS.pt;
    } else if (k.includes('dashed') || k.includes('dotted')) style.dashed = true;
    else if (k === 'solid') style.dashed = false;
    else if (k === 'opacity' && Number.isFinite(Number(value))) style.opacity = Number(value);
    else if (k === 'draw') style.stroke = toCss(value) || '#000000';
    else if (k === 'fill') style.fill = toCss(value) || '#000000';
    else if (k === 'color' || toCss(k)) {
      const color = toCss(value || k);
      if (color) {
        style.stroke = color;
        if (command === 'fill' || command === 'filldraw') style.fill = color;
      }
    } else if (k === 'text') style.stroke = toCss(value) || style.stroke;
  }
  return style;
}
function referenceXY(target, anchor = 'center') {
  const cx = target.type === 'rect' ? (target.x + target.x2) / 2 : target.x,
    cy = target.type === 'rect' ? (target.y + target.y2) / 2 : target.y;
  const rx = target.r || target.rx || Math.abs((target.x2 ?? cx) - cx),
    ry = target.r || target.ry || Math.abs((target.y2 ?? cy) - cy);
  return {
    x: cx + (anchor === 'east' ? rx : anchor === 'west' ? -rx : 0),
    y: cy + (anchor === 'north' ? ry : anchor === 'south' ? -ry : 0),
  };
}
function coordinate(group, names) {
  if (!group) return null;
  const tangent = /^tangent cs:\s*node=([\w:-]+)\s*,\s*point=\{\((.+?)\)\}\s*,\s*solution=([12])$/.exec(
    group.body.trim(),
  );
  if (tangent && names.get(tangent[1])?.type === 'circle') {
    const circle = names.get(tangent[1]),
      p = coordinate({ body: tangent[2] }, names);
    if (!p) return null;
    const dx = p.x - circle.x,
      dy = p.y - circle.y,
      d2 = dx * dx + dy * dy,
      delta = d2 - circle.r * circle.r;
    if (delta < -1e-9 || d2 < 1e-12) return null;
    const branch = Number(tangent[3]) - 1,
      factor = (circle.r * circle.r) / d2,
      offset = ((branch ? -1 : 1) * circle.r * Math.sqrt(Math.max(0, delta))) / d2;
    return {
      x: circle.x + dx * factor - dy * offset,
      y: circle.y + dy * factor + dx * offset,
      ref: { id: circle.id, anchor: 'tangent', branch },
    };
  }
  const coords = group.body.split(',');
  if (coords.length === 2 && coords.every((t) => Number.isFinite(cm(t))))
    return { x: cm(coords[0]), y: cm(coords[1]) };
  const match = /^([\w:-]+)(?:\.(center|east|west|north|south|[-+]?\d+(?:\.\d+)?))?$/.exec(group.body.trim());
  if (match && names.has(match[1])) {
    const target = names.get(match[1]),
      anchor = match[2] || 'center';
    if (Number.isFinite(Number(anchor)) && target.type === 'circle') {
      const angle = (Number(anchor) * Math.PI) / 180;
      return {
        x: target.x + target.r * Math.cos(angle),
        y: target.y + target.r * Math.sin(angle),
        ref: { id: target.id, anchor: 'boundary', angle },
      };
    }
    return { ...referenceXY(target, anchor), ref: { id: target.id, anchor } };
  }
  return null;
}
// A preset is a literal TikZ path in a translated coordinate basis. Matching
// its actual geometry lets a standalone .tex file reopen without sidecar data.
function presetFrame(opts, source) {
  const transforms = opts.filter((k) => geometryTransform.test(k));
  if (transforms.length !== 3 || !/^shift\s*=/.test(transforms[0])) return;
  const shift = /^shift\s*=\s*\{\s*\(([^(),]+),([^(),]+)\)\s*\}$/.exec(transforms[0]);
  const extent = (axis) => {
    const value = transforms
      .find((k) => k.startsWith(axis) && /^.\s*=/.test(k))
      ?.split('=')[1]
      .trim();
    return value && /(?:cm|mm|bp|pt|in|px)$/.test(value) ? cm(value) : NaN;
  };
  const rx = extent('x'),
    ry = extent('y');
  if (!shift || !(rx > 0 && ry > 0)) return;
  const cx = cm(shift[1]),
    cy = cm(shift[2]);
  const labelOrEnd = source.search(/\bnode\b|;/);
  if (!Number.isFinite(cx) || !Number.isFinite(cy) || labelOrEnd < 0) return;
  const preset = identifyPresetBody(source.slice(0, labelOrEnd));
  if (preset)
    return {
      geometry: { type: 'preset', preset, x: cx - rx, y: cy - ry, x2: cx + rx, y2: cy + ry },
      end: labelOrEnd,
    };
}
function presetFrameOptions(o) {
  const rx = Math.abs(o.x2 - o.x) / 2,
    ry = Math.abs(o.y2 - o.y) / 2;
  if (!(rx > 0 && ry > 0)) throw new Error('Give the shape a positive width and height.');
  return [
    'shift={(' + fmt((o.x + o.x2) / 2) + 'cm,' + fmt((o.y + o.y2) / 2) + 'cm)}',
    'x=' + fmt(rx) + 'cm',
    'y=' + fmt(ry) + 'cm',
  ];
}
function parseCommand(raw, names, styles = new Map(), defaults = []) {
  const text = masked(raw);
  const command = COMMAND.exec(text)?.[1];
  if (!command) return null;
  let at = command.length + 1;
  const parts = {};
  function peek(re) {
    const start = whitespace(text, at);
    const m = re.exec(text.slice(start));
    if (!m || m.index !== 0) return null;
    at = start + m[0].length;
    return m;
  }
  function group(left, right, key) {
    const g = readGroup(text, whitespace(text, at), left, right);
    if (!g) return null;
    at = g.end;
    if (key) parts[key] = g;
    return g;
  }
  const options = group('[', ']', 'options');
  const opts = optItems(options?.body || '');
  const styleOptions = [...defaults, ...opts].flatMap((k) => (styles.has(k) ? [...styles.get(k), k] : [k]));
  const frame =
    command !== 'node' && command !== 'coordinate' && opts.some((k) => /^shift\s*=/.test(k))
      ? presetFrame(opts, text.slice(at))
      : null;
  if (styleOptions.filter((k) => geometryTransform.test(k)).length !== (frame ? 3 : 0)) return null;
  let object = { ...styleOf(command, styleOptions) };
  const firstGroup = frame ? null : group('(', ')', 'a');
  if (frame) {
    Object.assign(object, frame.geometry);
    at += frame.end;
  } else if (command === 'coordinate' || command === 'node') {
    const name = firstGroup?.body;
    if (firstGroup) parts.name = firstGroup;
    if (name && !/^[\w:-]+$/.test(name)) return null;
    if (!peek(/^at\b/)) return null;
    const pos = group('(', ')', 'a');
    const xy = coordinate(pos, names);
    if (!xy) return null;
    object = { ...object, ...xy, type: command === 'node' ? 'label' : 'point', name: name || '' };
    if (xy.ref) {
      object.anchorRef = xy.ref;
      delete object.ref;
    }
    if (command === 'node') {
      const label = group('{', '}', 'label');
      if (!label) return null;
      object.text = raw.slice(label.start + 1, label.end - 1);
      const size = opts.find((opt) => /^minimum size\s*=/.test(opt));
      if (opts.includes('circle') && size && !object.text) {
        const diameter = cm(size.slice(size.indexOf('=') + 1));
        if (!Number.isFinite(diameter) || diameter < 0) return null;
        parts.nodeBody = parts.label;
        delete parts.label;
        if (
          diameter === 0.09 &&
          opts.includes('inner sep=0pt') &&
          !opts.some((opt) => /^draw(?:=|$)/.test(opt))
        ) {
          object.type = 'point';
          object.pointMarker = true;
          object.stroke = object.fill;
        } else {
          object.type = 'circle';
          object.r = diameter / 2;
          object.circleNode = true;
        }
      } else if (opts.includes('circle') || opts.includes('rectangle') || opts.includes('ellipse'))
        return null;
    }
  } else {
    const a = coordinate(firstGroup, names);
    if (!a) return null;
    object.x = a.x;
    object.y = a.y;
    if (a.ref) object.startRef = a.ref;
    const inlineCoordinate = peek(/^coordinate\b/);
    if (inlineCoordinate) {
      const n = group('(', ')', 'name');
      if (!n || !nameSafe(n.body)) return null;
      object.name = n.body;
    }
    if (peek(/^circle\b/)) {
      object.type = 'circle';
      const radius = group('(', ')', 'radius');
      if (radius) object.r = cm(radius.body);
      else {
        const field = group('[', ']', 'radius');
        if (!field) return null;
        object.r = cm(field.body.replace(/^\s*radius\s*=\s*/, ''));
      }
      if (!Number.isFinite(object.r) || object.r < 0) return null;
      if (object.name && command === 'fill' && Math.abs(object.r - 0.045) < 1e-8) {
        object.type = 'point';
        object.pointMarker = true;
        object.stroke = object.fill;
      }
    } else if (peek(/^ellipse\b/)) {
      const radii = group('(', ')', 'radii');
      if (!radii) return null;
      const [rx, ry] = radii.body
        .trim()
        .split(/\s+and\s+/)
        .map(cm);
      if (!Number.isFinite(rx) || !Number.isFinite(ry)) return null;
      Object.assign(object, { type: 'ellipse', rx, ry });
    } else if (peek(/^rectangle\b/)) {
      const b = coordinate(group('(', ')', 'b'), names);
      if (!b) return null;
      Object.assign(object, { type: 'rect', x2: b.x, y2: b.y });
    } else {
      if (peek(/^\.\.\s*controls\b/)) {
        const p = coordinate(group('(', ')', 'c1'), names);
        if (!p || !peek(/^and\b/)) return null;
        const q = coordinate(group('(', ')', 'c2'), names);
        if (!q || !peek(/^\.\./)) return null;
        Object.assign(object, {
          type: 'curve',
          c1x: p.x,
          c1y: p.y,
          c2x: q.x,
          c2y: q.y,
          arrowEnd: opts.some((k) => k.includes('->')),
        });
      } else if (peek(/^--/)) {
        object.type = opts.some((x) => /->|-[{]?Stealth|-[{]?Latex/.test(x)) ? 'arrow' : 'line';
      } else return null;
      const parseLabel = () => {
        const opt = group('[', ']', 'labelOptions'),
          value = group('{', '}', 'label');
        if (!value) return false;
        const items = optItems(opt?.body || '');
        object.text = raw.slice(value.start + 1, value.end - 1);
        object.labelPos = Number(items.find((k) => k.startsWith('pos='))?.slice(4) ?? 0.5);
        object.labelSide = items.includes('below') ? -1 : 1;
        return true;
      };
      if (peek(/^node\b/) && !parseLabel()) return null;
      const b = coordinate(group('(', ')', 'b'), names);
      if (!b) return null;
      object.x2 = b.x;
      object.y2 = b.y;
      if (b.ref) object.endRef = b.ref;
      if (peek(/^node\b/) && !parseLabel()) return null;
      if (peek(/^--/)) {
        const pts = [
          { x: object.x, y: object.y },
          { x: b.x, y: b.y },
        ];
        let closed = false;
        do {
          if (peek(/^cycle\b/)) {
            closed = true;
            break;
          }
          const v = coordinate(group('(', ')'), names);
          if (!v) return null;
          pts.push({ x: v.x, y: v.y });
        } while (peek(/^--/));
        Object.assign(object, { type: 'path', points: pts, closed });
      }
    }
  }
  if (['point', 'circle', 'ellipse', 'rect', 'path', 'preset'].includes(object.type) && peek(/^node\b/)) {
    if (!peek(/^at\b/)) return null;
    const labelAt = coordinate(group('(', ')', 'labelAt'), names);
    if (!labelAt) return null;
    const center = shapeLabelPosition(object);
    if (frame) {
      object.labelDx = (labelAt.x * Math.abs(object.x2 - object.x)) / 2;
      object.labelDy = (labelAt.y * Math.abs(object.y2 - object.y)) / 2;
    } else {
      object.labelDx = labelAt.x - center.x;
      object.labelDy = labelAt.y - center.y;
    }
    const label = group('{', '}', 'label');
    if (!label) return null;
    object.text = raw.slice(label.start + 1, label.end - 1);
  }
  if (!/^\s*;\s*$/.test(text.slice(at))) return null;
  return { object, parts, command };
}
function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}
function endEnv(text, at, name) {
  const token = new RegExp(`\\\\(begin|end)\\{${name.replace(/[^\w-]/g, '')}\\}`, 'g');
  token.lastIndex = at;
  let depth = 1,
    m;
  while ((m = token.exec(text))) {
    if (m[1] === 'begin') depth++;
    else if (!--depth) return token.lastIndex;
  }
  return text.length;
}
const geometryTransform =
  /(?:^|,)\s*(?:\/tikz\/)?(?:x|y|scale|scale around|xscale|yscale|shift|cm|rotate|rotate around|xshift|yshift|xslant|yslant|transform canvas)\s*=/;

// Literal inline pictures share the source offsets used by environment pictures.
// Keep nested macro arguments, picture bodies, comments and verbatim text opaque.
export function editablePictures(source) {
  const environments = tikzPictures(source);
  if (!source.includes('\\tikz')) return environments;
  const text = maskStructure(source),
    pictures = [...environments];
  const tokens = /\\[a-zA-Z@]+|\\[\s\S]|[{}]/g;
  let depth = 0,
    env = 0,
    token;
  while ((token = tokens.exec(text))) {
    if (environments[env]?.start === token.index) {
      tokens.lastIndex = environments[env++].end;
      continue;
    }
    if (token[0] === '{') depth++;
    else if (token[0] === '}') depth = Math.max(0, depth - 1);
    else if (!depth && /^\\(?:def|gdef|edef|xdef)$/.test(token[0])) {
      const open = text.indexOf('{', tokens.lastIndex);
      const definition = readGroup(text, open, '{', '}');
      if (definition) tokens.lastIndex = definition.end;
    } else if (!depth && token[0] === '\\let') {
      const binding = /^\s*(?:\\[a-zA-Z@]+|\\[\s\S]|[^\s])\s*=?\s*(?:\\[a-zA-Z@]+|\\[\s\S]|[^\s])/.exec(
        text.slice(tokens.lastIndex),
      );
      if (binding) tokens.lastIndex += binding[0].length;
    } else if (
      !depth &&
      /^\\(?:string|noexpand|meaning|show|ifdefined|newcommand|renewcommand|providecommand|DeclareRobustCommand)$/.test(
        token[0],
      )
    ) {
      const next = whitespace(text, tokens.lastIndex);
      const control = /^\\(?:[A-Za-z@]+|[\s\S])/.exec(text.slice(next));
      if (control) tokens.lastIndex = next + control[0].length;
    } else if (!depth && token[0] === '\\tikz') {
      const optionsAt = whitespace(text, tokens.lastIndex);
      const options = readGroup(text, optionsAt, '[', ']');
      const at = whitespace(text, options?.end ?? optionsAt);
      const block = readGroup(text, at, '{', '}');
      let body = at,
        end,
        complete = true,
        inline;
      if (block) {
        body = at + 1;
        end = block.end - 1;
        tokens.lastIndex = block.end;
        inline = 'braced';
      } else {
        inline = COMMAND.test(text.slice(at)) ? 'single' : 'opaque';
        end = text[at] === '{' || text[at] === '[' ? -1 : endOfStatement(text, at);
        if (end < 0) {
          end = text.length;
          complete = false;
          inline = 'opaque';
        }
        tokens.lastIndex = end;
      }
      pictures.push({
        start: token.index,
        body,
        end,
        complete,
        inline,
        optionsStart: options?.start,
      });
    }
  }
  return pictures.sort((a, b) => a.start - b.start);
}

export function parseTikz(source, previousObjects = [], pictureIndex = 0, scopeIndex = null) {
  const text = masked(source),
    objects = [],
    preserved = [],
    diagnostics = [],
    names = new Map(),
    used = new Set();
  const info = (start, end, kind) => {
    if (end > start) preserved.push({ start, end, kind });
  };
  const issue = (start, message) =>
    diagnostics.push({
      severity: 'error',
      message,
      line: source.slice(0, start).split('\n').length,
      offset: start,
    });
  let braceDepth = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === ESC) {
      i++;
      continue;
    }
    if (text[i] === '{') braceDepth++;
    else if (text[i] === '}' && --braceDepth < 0) {
      issue(i, 'Unexpected closing brace.');
      break;
    }
  }
  if (braceDepth > 0) issue(text.length, 'An opening brace is missing its closing brace.');
  const pictures = editablePictures(source);
  const parent = pictures[pictureIndex] || pictures[0];
  const picture =
    scopeIndex >= 0 && scopeIndex !== null ? tikzScopes(source, parent)[scopeIndex] || parent : parent;
  let start = 0,
    end = text.length;
  const namedStyles = new Map();
  let defaults = [];
  for (const match of text.matchAll(/([\w -]+)\/\.style\s*=\s*(?=\{)/g)) {
    const g = readGroup(text, match.index + match[0].length, '{', '}');
    if (g) namedStyles.set(match[1].trim(), optItems(g.body));
  }
  if (picture) {
    start = picture.body;
    if (picture.inline === 'opaque') {
      info(picture.start, picture.end, 'source-only inline picture');
      if (!picture.complete) issue(start, 'Finish the inline TikZ group or path in Source.');
      return { objects, preserved, diagnostics };
    }
    const opts = readGroup(text, picture.inline ? picture.optionsStart : whitespace(text, start), '[', ']');
    if (opts) {
      if (!picture.inline) start = opts.end;
      defaults = optItems(opts.body).filter(
        (k) => !k.includes('/.style') && !(scopeIndex !== null && geometryTransform.test(k)),
      );
    }
    if (!picture.complete) issue(start, 'Missing \\end{tikzpicture}.');
    end = picture.end;
    if (
      scopeIndex === null &&
      defaults.some(
        (k) =>
          geometryTransform.test(k) || namedStyles.get(k)?.some((style) => geometryTransform.test(style)),
      )
    ) {
      info(picture.start, end, 'transformed picture');
      return { objects, preserved, diagnostics };
    }
    if (start > 0) info(0, start, 'preamble');
    if (end < text.length) info(end, text.length, 'trailing source');
  } else if (/\\begin\s*\{(?:tikzcd|axis|document)\}/.test(text)) {
    info(0, end, 'TeX environment');
    return { objects, preserved, diagnostics };
  }
  let at = start;
  const hints = recentIds.get(source) || [];
  while ((at = whitespace(text, at)) < end) {
    const head = text.slice(at, end);
    const env = /^\\begin\{([\w*-]+)\}/.exec(head);
    if (env) {
      const next = endEnv(text, at + env[0].length, env[1]);
      info(at, next, env[1]);
      at = next;
      continue;
    }
    // A single-command foreach body may begin on the next line, after
    // the closing brace of the data list. Treat the entire loop as opaque.
    const loop = /^\\foreach\b[\s\S]*?\bin\s*(?=\{|\\)/.exec(head);
    if (loop) {
      const values = at + loop[0].length;
      const list = readGroup(text, values, '{', '}');
      const macro = !list && /^\\[a-zA-Z@]+/.exec(text.slice(values));
      if (list || macro) {
        const body = whitespace(text, list?.end ?? values + macro[0].length);
        const block = readGroup(text, body, '{', '}');
        const next = block?.end || endOfStatement(text, body);
        info(at, next > body ? next : end, 'foreach');
        at = next > body ? next : end;
        continue;
      }
    }
    const command = COMMAND.exec(head);
    if (!command) {
      let i = at,
        depth = 0;
      // Opaque top-level material is indivisible: a draw command inside a
      // macro body or foreach loop must never become an independent object.
      for (; i < end; i++) {
        const c = text[i];
        if (c === ESC) {
          i++;
          continue;
        }
        if (c === '{') depth++;
        if (c === '}') depth--;
        if (depth === 0 && (c === ';' || c === '\n')) {
          i++;
          break;
        }
      }
      if (
        /^\\(?:foreach|if\w*)\b/.test(head) &&
        !head.slice(0, i - at).includes(';') &&
        !head
          .slice(0, i - at)
          .trimEnd()
          .endsWith('}')
      ) {
        const semi = endOfStatement(text, i);
        i = semi > i ? semi : end;
      }
      info(at, i, 'source');
      at = i;
      continue;
    }
    const next = endOfStatement(text, at);
    if (next < 0 || next > end) {
      issue(at, 'A TikZ command is missing its semicolon.');
      break;
    }
    const raw = source.slice(at, next),
      parsed = parseCommand(raw, names, namedStyles, defaults);
    if (!parsed) {
      info(at, next, 'TikZ command');
      at = next;
      continue;
    }
    const o = parsed.object;
    const hint = hints.find((h) => h.start === at && h.end === next);
    const previous =
      previousObjects.find(
        (x) => !used.has(x.id) && x.type === o.type && ((o.name && x.name === o.name) || x.sourceRaw === raw),
      ) || previousObjects.find((x) => !used.has(x.id) && x.type === o.type && x.sourceStart === at);
    let id = hint?.id || previous?.id || (o.name ? 'named-' + o.name : 'fig-' + hash(raw));
    while (used.has(id)) id += '-2';
    used.add(id);
    Object.assign(o, { id, sourceStart: at, sourceEnd: next, sourceRaw: raw });
    objects.push(o);
    if (o.name) names.set(o.name, o);
    at = next;
  }
  const opaque = preserved.find((p) => !['preamble', 'trailing source', 'axis', 'tikzcd'].includes(p.kind));
  if (opaque)
    diagnostics.push({
      severity: 'info',
      message: 'Source-only content is preserved. Open the compiled preview for the complete figure.',
      line: source.slice(0, opaque.start).split('\n').length,
      offset: opaque.start,
    });
  return { objects, preserved, diagnostics };
}
function same(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}
function xy(x, y, ref, all) {
  if (ref?.dx || ref?.dy) return `(${fmt(x)},${fmt(y)})`;
  const target = ref && all.find((o) => o.id === ref.id);
  const name = target && nodeName(target);
  if (name && ['center', 'east', 'west', 'north', 'south'].includes(ref.anchor))
    return `(${name}${ref.anchor === 'center' ? '.center' : '.' + ref.anchor})`;
  if (name && target.type === 'circle' && ref.anchor === 'boundary')
    return `(${name}.${fmt((ref.angle * 180) / Math.PI)})`;
  return `(${fmt(x)},${fmt(y)})`;
}
const nameSafe = (s) => (/^[\w:-]+$/.test(s || '') ? s : '');
function nodeName(o) {
  if (!['label', 'point', 'circle'].includes(o.type)) return '';
  if (o.name && nameSafe(o.name)) return o.name;
  if (o.sourceRaw) return ''; // Imported anonymous paths keep their original spelling.
  return o.type === 'point' ? 'P' + hash(o.id) : o.type === 'circle' ? 'C' + hash(o.id) : 'N' + hash(o.id);
}
function coordA(o, all) {
  return xy(o.x, o.y, o.anchorRef || o.startRef, all);
}
function coordB(o, all) {
  if (o.endRef?.anchor === 'tangent') {
    const circle = all.find((v) => v.id === o.endRef.id);
    const name = circle && nodeName(circle);
    if (circle?.type === 'circle' && name)
      return `(tangent cs:node=${name},point={${coordA(o, all)}},solution=${o.endRef.branch === 1 ? 2 : 1})`;
  }
  return xy(o.x2, o.y2, o.endRef, all);
}
function styleKeys(o) {
  return { stroke: o.stroke, fill: o.fill, width: o.width, dashed: o.dashed, opacity: o.opacity };
}
function createStyle(o) {
  const opts = [];
  if (o.type === 'arrow' || o.arrowEnd) opts.push('->');
  if (o.stroke && o.stroke !== '#000000' && o.stroke !== 'black')
    opts.push((o.type === 'label' ? 'text' : 'draw') + '=' + toTexColor(o.stroke));
  if (o.fill && o.fill !== 'none') opts.push('fill=' + toTexColor(o.fill));
  if (o.width != null && Math.abs(o.width - 0.4) > 1e-6) opts.push(`line width=${fmt(o.width)}pt`);
  if (o.dashed) opts.push('dashed');
  if (o.opacity != null && o.opacity !== 1) opts.push('opacity=' + fmt(o.opacity));
  return opts;
}
function styleText(opts) {
  return opts.length ? '[' + opts.join(', ') + ']' : '';
}
const labelOptions = (o) => [`pos=${fmt(o.labelPos ?? 0.5)}`, o.labelSide === -1 ? 'below' : 'above'];
function edgeLabel(o) {
  return o.text ? ' node' + styleText(labelOptions(o)) + ' {' + o.text + '}' : '';
}
function shapeLabelPosition(o) {
  let x = o.x,
    y = o.y;
  if (o.type === 'preset') {
    return {
      x: (2 * (o.labelDx || 0)) / Math.abs(o.x2 - o.x),
      y: (2 * (o.labelDy || 0)) / Math.abs(o.y2 - o.y),
    };
  }
  if (o.type === 'rect') {
    x = (o.x + o.x2) / 2;
    y = (o.y + o.y2) / 2;
  }
  if (o.type === 'path' && o.points?.length) {
    const xs = o.points.map((p) => p.x),
      ys = o.points.map((p) => p.y);
    x = (Math.min(...xs) + Math.max(...xs)) / 2;
    y = (Math.min(...ys) + Math.max(...ys)) / 2;
  }
  return { x: x + (o.labelDx || 0), y: y + (o.labelDy || 0) };
}
function shapeLabel(o) {
  if (!o.text) return '';
  const { x, y } = shapeLabelPosition(o);
  return ` node at ${xy(x, y)} {${o.text}}`;
}
function serialize(o, all) {
  const sty = styleText(createStyle(o)),
    name = nodeName(o);
  const a = coordA(o, all);
  if (o.type === 'point') {
    if ((o.sourceRaw || o.pointMarker === false) && !o.pointMarker)
      return `\\coordinate${name ? ' (' + name + ')' : ''} at ${a};`;
    return `\\fill[fill=${toTexColor(o.stroke || 'black')}] ${a} coordinate (${name || 'P' + hash(o.id)}) circle (0.045)${shapeLabel(o)};`;
  }
  if (o.type === 'circle' && name) {
    const style = createStyle(o).filter((k) => !k.startsWith('draw='));
    style.unshift(
      'circle',
      'draw=' + toTexColor(o.stroke || 'black'),
      'inner sep=0pt',
      'outer sep=0pt',
      `minimum size=${fmt(2 * o.r)}cm`,
    );
    return `\\node${styleText(style)} (${name}) at ${a} {}${shapeLabel(o)};`;
  }
  if (o.type === 'label') return `\\node${sty}${name ? ' (' + name + ')' : ''} at ${a} {${o.text || ''}};`;
  if (o.type === 'preset') {
    const outline = presetTeXBody(o.preset);
    if (!outline) throw new Error('Unknown shape preset.');
    return (
      '\\draw' +
      styleText([...presetFrameOptions(o), ...createStyle(o)]) +
      ' ' +
      outline +
      shapeLabel(o) +
      ';'
    );
  }
  let body;
  switch (o.type) {
    case 'circle':
      body = `${a} circle (${fmt(o.r)})`;
      break;
    case 'ellipse':
      body = `${a} ellipse (${fmt(o.rx)} and ${fmt(o.ry)})`;
      break;
    case 'rect':
      body = `${a} rectangle ${coordB(o, all)}`;
      break;
    case 'line':
    case 'arrow':
      body = `${a} --${edgeLabel(o)} ${coordB(o, all)}`;
      break;
    case 'curve':
      body = `${a} .. controls ${xy(o.c1x, o.c1y)} and ${xy(o.c2x, o.c2y)} ..${edgeLabel(o)} ${coordB(o, all)}`;
      break;
    case 'path':
      body = (o.points || []).map((p) => xy(p.x, p.y)).join(' -- ') + (o.closed ? ' -- cycle' : '');
      break;
    default:
      throw new Error('Unsupported visual object: ' + o.type);
  }
  return `\\draw${sty} ${body}${['line', 'arrow', 'curve'].includes(o.type) ? '' : shapeLabel(o)};`;
}
function replaceFields(text, edits) {
  for (const e of edits.sort((a, b) => b.start - a.start || b.end - a.end))
    text = text.slice(0, e.start) + e.value + text.slice(e.end);
  return text;
}
function editedCommand(raw, prev, next, all, names) {
  const parsed = parseCommand(raw, names);
  if (!parsed || prev.type !== next.type || prev.name !== next.name) return serialize(next, all);
  if (next.type === 'preset' && next.preset !== prev.preset) return serialize(next, all);
  const changedFrame =
    next.type === 'preset' && ['x', 'y', 'x2', 'y2'].some((key) => prev[key] !== next[key]);
  if (next.type === 'path' && (!same(prev.points, next.points) || prev.closed !== next.closed))
    return serialize(next, all);
  const { parts, command } = parsed,
    edits = [];
  if (
    ['point', 'circle', 'ellipse', 'rect', 'path', 'preset'].includes(next.type) &&
    next.text &&
    !parts.label
  ) {
    const at = raw.lastIndexOf(';');
    return editedCommand(
      raw.slice(0, at) + shapeLabel(next) + raw.slice(at),
      { ...prev, text: next.text },
      next,
      all,
      names,
    );
  }
  if (parts.labelAt && next.text) {
    const before = shapeLabelPosition(prev),
      after = shapeLabelPosition(next);
    if (before.x !== after.x || before.y !== after.y)
      edits.push({ ...parts.labelAt, value: xy(after.x, after.y) });
  }
  const write = (field, value) => {
    const g = parts[field];
    if (g) edits.push({ ...g, value });
  };
  if (
    next.x !== prev.x ||
    next.y !== prev.y ||
    !same(next.startRef, prev.startRef) ||
    !same(next.anchorRef, prev.anchorRef)
  )
    write('a', coordA(next, all));
  if (next.x2 !== prev.x2 || next.y2 !== prev.y2 || !same(next.endRef, prev.endRef))
    write('b', coordB(next, all));
  for (const key of ['c1', 'c2'])
    if (next[key + 'x'] !== prev[key + 'x'] || next[key + 'y'] !== prev[key + 'y'])
      write(key, xy(next[key + 'x'], next[key + 'y']));
  if (next.r !== prev.r && parts.radius)
    write('radius', raw[parts.radius.start] === '[' ? `[radius=${fmt(next.r)}cm]` : `(${fmt(next.r)})`);
  if (next.rx !== prev.rx || next.ry !== prev.ry) write('radii', `(${fmt(next.rx)} and ${fmt(next.ry)})`);
  if (next.text !== prev.text) {
    if (parts.label) write('label', '{' + (next.text || '') + '}');
    else if (next.text && parts.b)
      edits.push({ start: parts.b.start, end: parts.b.start, value: edgeLabel(next).trimStart() + ' ' });
  }
  if ((next.labelPos !== prev.labelPos || next.labelSide !== prev.labelSide) && parts.label) {
    const opts = optItems(parts.labelOptions?.body || '').filter(
      (s) => !/^pos\s*=|^(above|below|midway|near start|near end)$/.test(s),
    );
    const value = styleText([...opts, ...labelOptions(next)]);
    if (parts.labelOptions) write('labelOptions', value);
    else edits.push({ start: parts.label.start, end: parts.label.start, value: value + ' ' });
  }
  if (
    changedFrame ||
    !same(styleKeys(prev), styleKeys(next)) ||
    (parsed.object.circleNode && next.r !== prev.r)
  ) {
    let opts = optItems(parts.options?.body || '');
    if (changedFrame) opts = [...presetFrameOptions(next), ...opts.filter((k) => !geometryTransform.test(k))];
    if (parsed.object.circleNode && next.r !== prev.r) {
      opts = opts.filter((v) => !/^minimum size\s*=/.test(v));
      opts.push('minimum size=' + fmt(2 * next.r) + 'cm');
    }
    if (prev.stroke !== next.stroke) {
      const key = parsed.object.pointMarker ? 'fill' : next.type === 'label' ? 'text' : 'draw';
      opts = opts.filter((x) => x.split('=')[0].trim() !== key);
      opts.push(key + '=' + toTexColor(next.stroke));
    }
    if (prev.fill !== next.fill) {
      opts = opts.filter((x) => !/^fill\s*(?:=|$)/.test(x));
      opts.push('fill=' + toTexColor(next.fill));
    }
    if (prev.width !== next.width) {
      opts = opts.filter((x) => !(x in LINE_WIDTHS) && !/^line width\s*=/.test(x));
      opts.push(`line width=${fmt(next.width || 0.4)}pt`);
    }
    if (prev.dashed !== next.dashed) {
      opts = opts.filter((x) => !/(?:dashed|dotted)|^dash pattern\s*=/.test(x));
      if (next.dashed) opts.push('dashed');
    }
    if (prev.opacity !== next.opacity) {
      opts = opts.filter((x) => !/^opacity\s*=/.test(x));
      opts.push('opacity=' + fmt(next.opacity ?? 1));
    }
    if (parts.options) write('options', styleText(opts));
    else edits.push({ start: command.length + 1, end: command.length + 1, value: styleText(opts) });
  }
  return replaceFields(raw, edits);
}
export function updateTikz(source, previousObjects, nextObjects, pictureIndex = 0, scopeIndex = null) {
  const actual = parseTikz(source, previousObjects, pictureIndex, scopeIndex),
    nextById = new Map(nextObjects.map((o) => [o.id, o]));
  const prevById = new Map(previousObjects.map((o) => [o.id, o])),
    edits = [],
    names = new Map(),
    surviving = [];
  for (const current of actual.objects) {
    const prev = prevById.get(current.id) || current,
      after = nextById.get(current.id);
    if (current.name) names.set(current.name, current);
    const value = after ? editedCommand(current.sourceRaw, prev, after, nextObjects, names) : '';
    edits.push({ start: current.sourceStart, end: current.sourceEnd, value });
    if (after) surviving.push({ id: after.id, edit: edits.at(-1) });
  }
  const existing = new Set(actual.objects.map((o) => o.id)),
    added = nextObjects.filter((o) => !existing.has(o.id));
  if (added.length || (actual.objects.length && !nextObjects.length)) {
    const pictures = editablePictures(source);
    const parent = pictures[pictureIndex] || pictures[0];
    const scope = Number.isInteger(scopeIndex) && scopeIndex >= 0 && tikzScopes(source, parent)[scopeIndex];
    const picture = scope || parent;
    if (picture?.inline === 'opaque') throw new Error('Edit this source-only inline path in Source.');
    if (added.length && picture?.inline && actual.preserved.some((p) => p.kind === 'transformed picture')) {
      throw new Error('Edit the transformed inline picture in Source.');
    }
    // A single-path invocation consumes its semicolon. Adding a second path or
    // removing its only path requires a group so surrounding prose stays outside.
    if (picture?.inline === 'single') {
      if (!actual.objects.length) throw new Error('Edit this source-only inline path in Source.');
      const braced =
        source.slice(0, picture.body) +
        '{' +
        source.slice(picture.body, picture.end) +
        '}' +
        source.slice(picture.end);
      return updateTikz(braced, previousObjects, nextObjects, pictureIndex, scopeIndex);
    }
    if (added.length) {
      const at = picture?.end ?? source.length;
      const separator = at === 0 || source[at - 1] === '\n' ? '' : '\n';
      let addition = separator;
      for (const o of added) {
        const start = addition.length;
        addition += serialize(o, nextObjects);
        surviving.push({ id: o.id, additionOffset: start, additionLength: addition.length - start });
        addition += '\n';
      }
      edits.push({ start: at, end: at, value: addition, addition: true });
    }
  }
  // Place reordered commands into the existing command slots. Other source
  // (comments, shared styles, and whitespace) remains in its original slot.
  const slots = surviving.filter((row) => row.edit);
  const orders = nextObjects.filter((o) => slots.some((row) => row.id === o.id)).map((o) => o.id);
  if (slots.some((row, i) => row.id !== orders[i])) {
    const values = new Map(slots.map((row) => [row.id, row.edit.value]));
    for (const [i, id] of orders.entries()) {
      const child = nextObjects.find((o) => o.id === id);
      const refs = [child.startRef, child.endRef, child.anchorRef].filter(Boolean);
      if (
        refs.some(
          (ref) => orders.indexOf(ref.id) > i && nodeName(nextObjects.find((o) => o.id === ref.id) || {}),
        )
      )
        throw new Error('Keep named anchors before the commands that use them.');
    }
    for (let i = 0; i < slots.length; i++) {
      slots[i].id = orders[i];
      slots[i].edit.value = values.get(orders[i]);
    }
  }
  let delta = 0;
  const hints = [];
  for (const edit of edits.slice().sort((a, b) => a.start - b.start)) {
    const start = edit.start + delta;
    if (edit.addition) {
      for (const row of surviving.filter((s) => s.additionOffset != null)) {
        hints.push({
          id: row.id,
          start: start + row.additionOffset,
          end: start + row.additionOffset + row.additionLength,
        });
      }
    } else {
      const row = surviving.find((s) => s.edit === edit);
      if (row) hints.push({ id: row.id, start, end: start + edit.value.length });
    }
    delta += edit.value.length - (edit.end - edit.start);
  }
  const result = replaceFields(source, edits);
  if (recentIds.size >= 32) recentIds.delete(recentIds.keys().next().value);
  recentIds.set(result, hints);
  return result;
}
export function standalone(source, assets) {
  return prepareTeX(source, assets).document;
}

/** Copy editable commands, their named dependencies and the original preamble.
 * An unknown generating command may refer to any node. Ask the caller to offer
 * the whole figure in that case instead of quietly breaking the selection.
 */
export function selectionTikz(source, objects, ids, pictureIndex = 0, scopeIndex = null) {
  const parsed = parseTikz(source, objects, pictureIndex, scopeIndex),
    include = new Set(ids);
  if (!include.size) throw new Error('Select an object to copy.');
  for (const row of parsed.preserved) {
    const raw = source.slice(row.start, row.end).trim();
    if (
      row.kind === 'preamble' ||
      row.kind === 'trailing source' ||
      /^\\(?:tikzset|definecolor|colorlet|pgfplotsset|newcommand|renewcommand|providecommand|def)\b/.test(raw)
    )
      continue;
    if (raw)
      throw new Error(
        'This figure contains source-only commands. Copy the full figure to include their dependencies.',
      );
  }
  const names = new Map(parsed.objects.filter((o) => o.name).map((o) => [o.name, o.id]));
  for (const id of include) {
    const o = parsed.objects.find((o) => o.id === id);
    if (!o) throw new Error('Select editable objects to copy.');
    for (const r of [o.startRef, o.endRef, o.anchorRef]) if (r) include.add(r.id);
    const original = objects.find((v) => v.id === id);
    for (const parent of [original?.constraint?.a, original?.constraint?.b]) if (parent) include.add(parent);
    for (const match of masked(o.sourceRaw).matchAll(/\(([\w:-]+)(?:\.[^)]*)?\)/g))
      if (names.has(match[1])) include.add(names.get(match[1]));
  }
  const removals = parsed.objects
    .filter((o) => !include.has(o.id))
    .map((o) => ({ start: o.sourceStart, end: o.sourceEnd, value: '' }));
  return replaceFields(source, removals);
}
