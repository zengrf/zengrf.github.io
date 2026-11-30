import { maskTex } from './tex-import.mjs';

const maxLength = 250_000;
const fail = (message) => {
  throw new Error(message);
};
function decode(value) {
  if (!value || value.length > maxLength || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(value))
    fail('Invalid or oversized diagram link.');
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(
      Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0)),
    );
  } catch {
    fail('The diagram link is incomplete.');
  }
}
export function diagramLink(text, base) {
  const data = new TextEncoder().encode(text);
  if (data.length > maxLength * 0.74)
    fail('This diagram is too large for a link. Save the project ZIP instead.');
  const url = new URL(base);
  url.search = '';
  url.hash =
    'diagram=' +
    btoa(Array.from(data, (c) => String.fromCharCode(c)).join(''))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replace(/=+$/, '');
  return url.href;
}
export function looksLikeDiagramLink(text) {
  return /^(?:https?:\/\/[^\s]+|#[^\s]+)$/i.test(text.trim()) && /[#?&](?:diagram|q)=/.test(text);
}
function number(value, fallback, limit = 10000) {
  if (value == null) return fallback;
  if (!Number.isFinite(value) || Math.abs(value) > limit)
    fail('Invalid Quiver diagram coordinates or arrow options.');
  return value;
}
function nativeColor(value) {
  if (value == null) return null;
  if (!Array.isArray(value) || value.length < 3 || !value.every(Number.isFinite))
    fail('Invalid Quiver diagram colour.');
  const [h, s, l] = value;
  if (h < 0 || h > 360 || s < 0 || s > 100 || l < 0 || l > 100) fail('Invalid Quiver diagram colour.');
  const channel = (n) => {
    const k = (n + h / 30) % 12;
    return Math.round(
      255 * (l / 100 - (s / 100) * Math.min(l / 100, 1 - l / 100) * Math.max(-1, Math.min(k - 3, 9 - k, 1))),
    );
  };
  return [channel(0), channel(8), channel(4)];
}
function xcolor(rgb) {
  return '{rgb,255:red,' + rgb[0] + ';green,' + rgb[1] + ';blue,' + rgb[2] + '}';
}
function rawLabel(s) {
  if (typeof s !== 'string') fail('Invalid diagram label.');
  return s;
}
function quote(s, opts = []) {
  return '"{' + s + '}"' + (opts.length ? '{' + opts.join(', ') + '}' : '');
}
function choice(table, key) {
  if (!Object.hasOwn(table, key))
    fail(
      'This Quiver link uses an unfamiliar arrow style. Paste its LaTeX export to keep the original appearance.',
    );
  return table[key];
}
// Quiver v0 encodes vertices followed by edges in dependency order. TeX names
// allow later cells to target arrows, including arrows of still higher order.
function quiverTeX(input) {
  if (!Array.isArray(input) || input[0] !== 0)
    fail('Unsupported Quiver link version. Open its LaTeX export.');
  const [, count, ...cells] = input;
  if (!Number.isInteger(count) || count < 0 || count > cells.length || cells.length > 4000)
    fail('Invalid or oversized Quiver diagram.');
  const verts = cells.slice(0, count),
    edges = cells.slice(count);
  const entries = new Map(),
    refs = [],
    levels = [],
    centers = [],
    named = new Set(),
    phantoms = new Set();
  for (const [i, edge] of edges.entries()) {
    if (!Array.isArray(edge)) fail('Invalid Quiver arrow.');
    for (let j = 0; j < 2; j++) {
      const target = edge[j];
      if (!Number.isInteger(target) || target < 0 || target >= count + i)
        fail('Invalid Quiver arrow endpoint.');
      if (target >= count) {
        named.add(target);
        if (edge[4]?.edge_alignment?.[j ? 'target' : 'source'] === false) phantoms.add(target);
      }
    }
  }
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const vertex of verts) {
    if (
      !Array.isArray(vertex) ||
      ![vertex[0], vertex[1]].every((n) => Number.isSafeInteger(n) && Math.abs(n) <= 1_000_000)
    )
      fail('Invalid Quiver object.');
    const [x, y, label = '', color] = vertex;
    const k = x + ',' + y;
    if (entries.has(k)) fail('Two Quiver objects occupy the same cell.');
    const rgb = nativeColor(color);
    const native =
      rawLabel(label).includes('\\\\') && !label.includes('\\begin{')
        ? '\\begin{array}{c}' + label + '\\end{array}'
        : label;
    entries.set(
      k,
      rgb
        ? '\\textcolor' + xcolor(rgb) + '{' + native + '}'
        : native
          ? /[&,]|\\begin\b/.test(native)
            ? '{' + native + '}'
            : native
          : '{}',
    );
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    centers.push({ x, y });
    levels.push(0);
  }
  if (count && (maxX - minX + 1) * (maxY - minY + 1) > 30000)
    fail('The diagram grid is too large. Paste the LaTeX export.');
  for (const [x, y] of verts) refs.push(y - minY + 1 + '-' + (x - minX + 1));
  const rows = [],
    commands = [];
  for (let y = minY; y <= maxY; y++) {
    const cols = [];
    for (let x = minX; x <= maxX; x++) cols.push(entries.get(x + ',' + y) || '');
    rows.push('  ' + cols.join(' & '));
  }
  for (const [i, e] of edges.entries()) {
    const [from, to, label = '', alignment = 0, options = {}, labelColor] = e,
      id = count + i;
    rawLabel(label);
    if (
      !options ||
      typeof options !== 'object' ||
      !Number.isInteger(alignment) ||
      alignment < 0 ||
      alignment > 3
    )
      fail('Invalid Quiver arrow settings.');
    const source = centers[from],
      target = centers[to];
    const center = { x: (source.x + target.x) / 2, y: (source.y + target.y) / 2 };
    const targetRef = (index, align) => refs[index] + (index >= count && align === false ? 'p' : '');
    const geometry = [
      'from=' + targetRef(from, options.edge_alignment?.source),
      'to=' + targetRef(to, options.edge_alignment?.target),
    ];
    const level = number(
      options.level ?? options.style?.body?.level,
      Math.max(levels[from], levels[to]) + 1,
      16,
    );
    const style = options.style || {},
      group = style.name || 'arrow',
      settings = [],
      labelOpts = [],
      labels = [];
    const name = 'q' + id,
      pos = number(options.label_position, 50, 100) / 100;
    if (pos !== 0.5) labelOpts.push('pos=' + pos);
    if (alignment) labelOpts.push(['', 'description', 'swap', 'marking'][alignment]);
    const lc = nativeColor(labelColor),
      ec = nativeColor(options.colour);
    if (lc) labelOpts.push('text=' + xcolor(lc));
    if (ec) settings.push('color=' + xcolor(ec));
    if (label) labels.push(quote(label, labelOpts));
    if (named.has(id)) labels.unshift('""{name=' + name + ', anchor=center, inner sep=0}');
    const offset = number(options.offset, 0),
      curve = number(options.curve, 0);
    if (offset) geometry.push('shift ' + (offset > 0 ? 'right' : 'left') + '=' + Math.abs(offset));
    if (from === to) {
      const radius = number(options.radius, 3),
        sign = Math.sign(radius) || 1,
        angle = 180 - 90 * sign - number(options.angle, 0),
        spread = 30 + 2.5 * (Math.abs(radius) - 1);
      geometry.push(
        'loop',
        'in=' + (angle - spread * sign),
        'out=' + (angle + spread * sign),
        'distance=' + (5 + 2.5 * (Math.abs(radius) - 1)) + 'mm',
      );
    }
    if (group === 'arrow') {
      const head = style.head?.name || 'arrowhead',
        tail = style.tail?.name || 'none',
        body = style.body?.name || 'cell';
      if (level >= 2) settings.push(head === 'none' && level === 2 ? 'equals' : 'Rightarrow');
      if (level > 2) settings.push('scaling nfold=' + level);
      settings.push(
        choice(
          {
            arrowhead: '',
            none: 'no head',
            epi: 'two heads',
            harpoon: style.head?.side === 'bottom' ? "harpoon'" : 'harpoon',
            multimap: 'multimap',
          },
          head,
        ),
      );
      settings.push(
        choice(
          {
            none: '',
            mono: level === 2 ? '2tail' : 'tail',
            hook: style.tail?.side === 'bottom' ? "hook'" : 'hook',
            'maps to': 'maps to',
            arrowhead: level === 2 ? '2tail reversed' : 'tail reversed',
            coil: style.tail?.side === 'bottom' ? "coil'" : 'coil',
          },
          tail,
        ),
      );
      const mark = choice(
        {
          cell: '',
          dashed: 'dashed',
          dotted: 'dotted',
          squiggly: 'squiggly',
          none: 'no body',
          barred: '\\shortmid',
          'double barred': '\\shortmid\\shortmid',
          'bullet solid': '\\bullet',
          'bullet hollow': '\\circ',
        },
        body,
      );
      if (mark.startsWith('\\')) labels.push(quote(mark, ['marking', 'sloped']));
      else settings.push(mark);
      const length = number(options.length, 100, 100),
        start = number(options.shorten?.source, (100 - length) / 2, 100),
        end = number(options.shorten?.target, (100 - length) / 2, 100);
      if (start || end) settings.push('between={' + start / 100 + '}{' + (1 - end / 100) + '}');
    } else {
      const symbol = choice(
        { corner: '\\lrcorner', 'corner-inverse': '\\ulcorner', adjunction: '\\dashv' },
        group,
      );
      const angle = (Math.atan2(target.y - source.y, target.x - source.x) * 180) / Math.PI;
      settings.push('phantom');
      labels.push(
        quote(
          symbol,
          group === 'adjunction'
            ? ['marking', 'rotate=' + -Math.round(angle)]
            : ['pos=0.125', 'anchor=center', 'rotate=' + (45 - 45 * Math.round(angle / 45))],
        ),
      );
    }
    const emit = (opts) => '  \\arrow[' + opts.filter(Boolean).join(', ') + ']';
    if (phantoms.has(id))
      commands.push(emit(['""{name=' + name + 'p, anchor=center, inner sep=0}', ...geometry, 'phantom']));
    if (curve) geometry.push('curve={height=' + 6 * curve + 'pt}');
    commands.push(emit([...labels, ...geometry, ...settings]));
    refs.push(name);
    levels.push(level);
    centers.push(center);
  }
  return '\\begin{tikzcd}\n' + rows.join(' \\\\\n') + '\n' + commands.join('\n') + '\n\\end{tikzcd}\n';
}
export function readDiagramLink(value, base) {
  const text = value.trim();
  if (!looksLikeDiagramLink(text)) return null;
  if (text.length > maxLength + 10000) fail('The diagram link is too large. Open a TeX file or project ZIP.');
  let url;
  try {
    url = new URL(text, base);
  } catch {
    return null;
  }
  const params = new URLSearchParams((url.hash || url.search).slice(1).replaceAll('+', '%2B'));
  if (url.origin === new URL(base).origin && params.has('diagram')) {
    const tex = decode(params.get('diagram'));
    if (!/\\begin\s*\{tikzcd\}/.test(maskTex(tex))) fail('This link contains no TikZ diagram.');
    return { source: tex, title: 'Shared diagram' };
  }
  if (!['q.uiver.app', 'quiver.app', 'www.quiver.app'].includes(url.hostname) || !params.has('q'))
    return null;
  let data;
  try {
    data = JSON.parse(decode(params.get('q')));
  } catch {
    fail('The Quiver link is incomplete or invalid.');
  }
  const macros = params.get('macros') || '';
  return {
    source: (macros ? macros + '\n' : '') + quiverTeX(data),
    title: 'Imported Quiver diagram',
    externalMacros: params.has('macro_url') && !macros,
  };
}
