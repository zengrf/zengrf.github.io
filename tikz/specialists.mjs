import { el, button, field, modal } from './dom.mjs';

export const squareExample = [
  '\\begin{tikzcd}',
  'A \\arrow[r, "f"] \\arrow[d, "g"\\prime] & B \\arrow[d, "h"] \\\\',
  'C \\arrow[r, "k"] & D',
  '\\end{tikzcd}',
  '',
]
  .join('\n')
  .replace('"g"\\prime', '"g"\u0027');
export const plotExample = [
  '\\begin{tikzpicture}',
  '\\begin{axis}[width=8cm, height=5cm, xlabel={$x$}, ylabel={$y$}, grid=major]',
  '  \\addplot[domain=-2:2, samples=81, thick, blue] {x^2};',
  '\\end{axis}',
  '\\end{tikzpicture}',
  '',
].join('\n');
// y² = x²(x + 1). The parameter values -1 and 1 meet at the origin.
export const nodalCubicExample = [
  '\\begin{tikzpicture}',
  '\\begin{axis}[width=8cm, height=7cm, axis equal image, axis lines=middle,',
  '  xmin=-1.2, xmax=1.5, ymin=-1.65, ymax=1.65, xlabel={$x$}, ylabel={$y$}]',
  '  \\addplot[brown, dashed, domain=-0.85:0.85] {x};',
  '  \\addplot[brown, dashed, domain=-0.85:0.85] {-x};',
  '  \\addplot[teal, very thick, domain=-1.5:1.5, samples=151, variable=\\t]',
  '    ({\\t^2-1},{\\t*(\\t^2-1)});',
  '  \\addplot[only marks, mark=*, mark size=1.4pt, black] coordinates {(0,0)};',
  '\\end{axis}',
  '\\end{tikzpicture}',
  '',
].join('\n');
export const geometryExample = [
  '\\begin{tikzpicture}',
  '  \\coordinate (A) at (-1.2,0);',
  '  \\coordinate (B) at (1.2,0);',
  '  \\draw[teal, thick] (A) circle (1.2);',
  '  \\draw[brown, thick] (B) circle (1.2);',
  '  \\draw[dashed] (A) -- (B);',
  '  \\fill (0,0) circle (0.045);',
  '  \\node at (0,0.35) {$T$};',
  '\\end{tikzpicture}',
  '',
].join('\n');

// Track source slices, including whitespace and comments. Editing a cell,
// arrow, or plot series patches just that region of the original document.
function maskComments(s) {
  return s.replace(/\\[%\\]|%[^\n]*/g, (m) => (m.startsWith('%') ? ' '.repeat(m.length) : m));
}
function groupAt(text, start, left, right) {
  if (text[start] !== left) return null;
  let depth = 1,
    braces = 0;
  for (let i = start + 1; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') {
      i++;
      continue;
    }
    if (left !== '{') {
      if (c === '{') braces++;
      if (c === '}') braces--;
      if (braces) continue;
    }
    if (c === left) depth++;
    if (c === right && !--depth) return { start, end: i + 1, body: text.slice(start + 1, i) };
  }
  return null;
}
function skip(s, start) {
  while (/\s/.test(s[start] || '!')) start++;
  return start;
}
function env(source, name) {
  const text = maskComments(source),
    begin = '\\begin{' + name + '}',
    end = '\\end{' + name + '}';
  const start = text.indexOf(begin),
    close = text.indexOf(end, start + begin.length);
  if (start < 0 || close < 0) return null;
  const after = start + begin.length,
    opt = groupAt(text, skip(text, after), '[', ']');
  return {
    start,
    after,
    body: opt?.end ?? after,
    close,
    end: close + end.length,
    options: opt ? source.slice(opt.start + 1, opt.end - 1) : '',
    opt,
  };
}
function axisRegion(source) {
  const found = /\\begin\{(axis|loglogaxis|semilogxaxis|semilogyaxis)\}/.exec(maskComments(source));
  if (!found) return null;
  const region = env(source, found[1]);
  return region && { ...region, name: found[1] };
}
export function hasSpecial(source) {
  return env(source, 'tikzcd') ? 'diagram' : axisRegion(source) ? 'plot' : null;
}
function splitAt(text, separator) {
  let depth = 0,
    quote = false,
    start = 0;
  const parts = [],
    mask = maskComments(text);
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] === '"') quote = !quote;
    if (quote) continue;
    if (!depth && mask.startsWith(separator, i)) {
      parts.push(text.slice(start, i));
      i += separator.length - 1;
      start = i + 1;
      continue;
    }
    if (mask[i] === '\\') {
      i++;
      continue;
    }
    if (mask[i] === '{' || mask[i] === '[') depth++;
    if (mask[i] === '}' || mask[i] === ']') depth = Math.max(0, depth - 1);
  }
  parts.push(text.slice(start));
  return parts;
}
function patch(raw, changes) {
  for (const { start, end, value } of changes.sort((a, b) => b.start - a.start || b.end - a.end))
    raw = raw.slice(0, start) + value + raw.slice(end);
  return raw;
}
function changeInner(original, value) {
  const before = original.match(/^\s*/)[0].length;
  return original.slice(0, before) + value + original.slice(Math.max(before, original.trimEnd().length));
}
function keyOf(token) {
  return token.trim().split('=')[0].trim();
}
function getOpt(options, key) {
  const entry = splitAt(options, ',')
    .filter((part) => keyOf(part) === key)
    .at(-1);
  return entry?.slice(entry.indexOf('=') + 1).trim() || '';
}
function optionsEdit(original, changes) {
  if (!changes.size) return original;
  const items = splitAt(original, ',');
  for (const [key, value] of changes) {
    const indices = items.map((s, i) => (keyOf(s) === key ? i : -1)).filter((i) => i >= 0);
    if (value === null) {
      for (const i of indices.reverse()) items.splice(i, 1);
    } else if (indices.length) {
      const i = indices.at(-1);
      items[i] = changeInner(items[i], value);
    } else items.push(' ' + value);
  }
  return items
    .filter((item) => item.trim())
    .join(',')
    .replace(/^\s+/, '');
}
function optionList(entries, current) {
  const choices = [...entries];
  if (current && !choices.some(([v]) => v === current)) choices.push([current, current]);
  return el('select', {}, ...choices.map(([v, n]) => el('option', { value: v, selected: v === current }, n)));
}
const directions = [
  ['r', 'Right'],
  ['l', 'Left'],
  ['u', 'Up'],
  ['d', 'Down'],
  ['ur', 'Up right'],
  ['ul', 'Up left'],
  ['dr', 'Down right'],
  ['dl', 'Down left'],
];
const arrowStyles = [
  ['', 'Straight'],
  ['bend left', 'Bend left'],
  ['bend right', 'Bend right'],
  ['hook', 'Hook'],
  ['two heads', 'Two heads'],
  ['dashed', 'Dashed'],
  ['Rightarrow', 'Double'],
];
function arrowModel(raw) {
  const mask = maskComments(raw),
    i = mask.indexOf('['),
    opts = raw.slice(i + 1, -1),
    tokens = splitAt(opts, ',');
  const dir = tokens.findIndex((t) => /^[udlr]+$/.test(t.trim()));
  const style = tokens.findIndex((t) => arrowStyles.some(([k]) => k && t.trim() === k));
  const label = tokens.findIndex((t) => /^\s*"/.test(t));
  const labelMatch = label < 0 ? null : /^\s*"([\s\S]*)"('?)\s*$/.exec(tokens[label]);
  const state = {
    dir: dir >= 0 ? tokens[dir].trim() : '',
    style: style >= 0 ? tokens[style].trim() : '',
    label: labelMatch?.[1] || '',
    side: labelMatch?.[2] || '',
    opaqueLabel: label >= 0 && !labelMatch,
  };
  const initial = { ...state };
  return {
    state,
    raw,
    emit() {
      const out = [...tokens];
      const set = (index, value) => {
        if (index < 0) {
          if (value) out.push(' ' + value);
        } else if (value) out[index] = changeInner(out[index], value);
        else out[index] = '';
      };
      if (state.dir !== initial.dir) set(dir, state.dir);
      if (state.style !== initial.style) set(style, state.style);
      if (state.label !== initial.label || state.side !== initial.side)
        set(label, state.label ? '"' + state.label + '"' + state.side : '');
      if (
        state.dir === initial.dir &&
        state.style === initial.style &&
        state.label === initial.label &&
        state.side === initial.side
      )
        return raw;
      return raw.slice(0, i + 1) + out.filter((t) => t.trim()).join(',') + ']';
    },
  };
}
function cellModel(raw) {
  const mask = maskComments(raw),
    arrows = [];
  let i = 0,
    depth = 0;
  while (i < mask.length) {
    const c = mask[i];
    if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') depth--;
    if (c === '\\') {
      const match = !depth && /^\\(?:arrow|ar)\b/.exec(mask.slice(i));
      if (match) {
        const group = groupAt(mask, skip(mask, i + match[0].length), '[', ']');
        if (group) {
          arrows.push({ ...arrowModel(raw.slice(i, group.end)), start: i, end: group.end });
          i = group.end;
          continue;
        }
      }
      i += 2;
      continue;
    }
    i++;
  }
  const first = arrows[0]?.start ?? raw.length;
  // Unrecognized material between arrows is left in its original position.
  const prefix = raw.slice(0, first);
  const spanMask = maskComments(prefix);
  const edge = spanMask.search(/\S/);
  const start = edge < 0 ? prefix.length : edge,
    end = edge < 0 ? prefix.length : spanMask.trimEnd().length;
  const initial = prefix.slice(start, end);
  let label = initial === '{}' ? '' : initial;
  const initialLabel = label;
  return {
    get label() {
      return label;
    },
    set label(next) {
      label = next;
    },
    arrows,
    emit() {
      const edits = [];
      if (label !== initialLabel) edits.push({ start, end, value: label || '{}' });
      const extra = [];
      for (const arrow of arrows) {
        if (arrow.start == null) {
          if (!arrow.deleted) extra.push(arrow.emit());
        } else if (arrow.deleted || arrow.emit() !== arrow.raw)
          edits.push({ start: arrow.start, end: arrow.end, value: arrow.deleted ? '' : arrow.emit() });
      }
      if (extra.length) {
        const at = mask.trimEnd().length || raw.length,
          append = ' ' + extra.join(' ');
        const labelAt = edits.find((edit) => edit.start === at && edit.end === at);
        if (labelAt) labelAt.value += append;
        else edits.push({ start: at, end: at, value: append });
      }
      return patch(raw, edits);
    },
  };
}
export function diagramEditor(source, apply) {
  const existing = env(source, 'tikzcd'),
    original = existing ? source : squareExample,
    region = env(original, 'tikzcd');
  const delimiter = /ampersand replacement\s*=\s*\\&/.test(region.options) ? '\\&' : '&';
  const rows = splitAt(original.slice(region.body, region.close), '\\\\').map((row) =>
    splitAt(row, delimiter).map(cellModel),
  );
  let active = [0, 0],
    columns = Math.max(...rows.map((r) => r.length));
  const grid = el('div', { class: 'diagram-grid' }),
    arrowList = el('div', { class: 'workspace-form' }),
    feedback = el('p', { role: 'status' });
  function activeCell() {
    return rows[active[0]][active[1]];
  }
  function targetExists(direction) {
    const r = active[0] + [...direction].reduce((n, k) => n + (k === 'd' ? 1 : k === 'u' ? -1 : 0), 0),
      c = active[1] + [...direction].reduce((n, k) => n + (k === 'r' ? 1 : k === 'l' ? -1 : 0), 0);
    return r >= 0 && r < rows.length && c >= 0 && c < columns;
  }
  function drawArrows() {
    arrowList.replaceChildren();
    const cell = activeCell();
    if (!cell) return;
    arrowList.append(
      el(
        'strong',
        {},
        'Arrows from ' + (cell.label || 'row ' + (active[0] + 1) + ', column ' + (active[1] + 1)),
      ),
    );
    for (const a of cell.arrows.filter((a) => !a.deleted)) {
      const state = a.state,
        target = optionList(state.dir ? directions : [['', 'Custom'], ...directions], state.dir),
        style = optionList(arrowStyles, state.style),
        label = el('input', { value: state.label, spellcheck: false, 'aria-label': 'Arrow label' }),
        side = optionList(
          [
            ['', 'Default'],
            ["'", 'Opposite'],
          ],
          state.side,
        );
      target.onchange = () => {
        if (!targetExists(target.value)) {
          feedback.textContent = 'Choose a cell inside the diagram.';
          target.value = state.dir;
          return;
        }
        state.dir = target.value;
        feedback.textContent = '';
      };
      style.onchange = () => (state.style = style.value);
      label.oninput = () => (state.label = label.value);
      side.onchange = () => (state.side = side.value);
      const fields = el('div', { class: 'fields' }, field('Direction', target), field('Arrow style', style));
      if (!state.opaqueLabel) fields.append(field('Label', label), field('Label side', side));
      else fields.append(el('small', {}, 'Custom label options are preserved in source.'));
      arrowList.append(
        el(
          'div',
          {},
          fields,
          button('Remove arrow', () => {
            a.deleted = true;
            drawArrows();
          }),
        ),
      );
    }
    const opts = directions.filter(([v]) => targetExists(v));
    if (opts.length) {
      const target = optionList(opts, opts[0][0]);
      arrowList.append(
        el(
          'div',
          { class: 'field-actions' },
          field('New arrow to', target),
          button('Add arrow', () => {
            cell.arrows.push(arrowModel('\\arrow[' + target.value + ']'));
            drawArrows();
          }),
        ),
      );
    }
  }
  function render() {
    grid.replaceChildren();
    grid.style.gridTemplateColumns = 'repeat(' + columns + ',minmax(4.5rem,1fr))';
    rows.forEach((row, r) => {
      for (let c = 0; c < columns; c++) {
        const cell = row[c];
        const input = el('textarea', {
          'aria-label': 'Row ' + (r + 1) + ', column ' + (c + 1),
          rows: 1,
          spellcheck: false,
          value: cell?.label ?? '',
        });
        input.onfocus = () => {
          active = [r, c];
          drawArrows();
        };
        input.oninput = () => {
          row[c] ??= cellModel('');
          row[c].label = input.value;
        };
        grid.append(input);
      }
    });
    drawArrows();
  }
  const controls = el(
    'div',
    { class: 'field-actions' },
    button('Add row', () => {
      rows.push(Array.from({ length: columns }, () => cellModel('{}')));
      render();
    }),
    button('Add column', () => {
      for (const row of rows) row[columns] = cellModel('{}');
      columns++;
      render();
    }),
  );
  render();
  return modal(
    'Commutative diagram',
    el('div', { class: 'workspace-form' }, controls, grid, arrowList, feedback),
    {
      wide: true,
      accept: () => {
        const body = rows
          .map((row) => Array.from({ length: row.length }, (_, i) => row[i]?.emit() ?? '{}').join(delimiter))
          .join('\\\\');
        return apply(original.slice(0, region.body) + body + original.slice(region.close), !existing);
      },
    },
  );
}

function findSeries(body) {
  const text = maskComments(body),
    series = [];
  const regex = /\\addplot(3?)(\+?)(?![\w@])/g;
  let match;
  while ((match = regex.exec(text))) {
    let at = skip(text, regex.lastIndex);
    const opts = groupAt(text, at, '[', ']');
    if (opts) {
      opts.body = body.slice(opts.start + 1, opts.end - 1);
      at = skip(text, opts.end);
    }
    const kind = /^coordinates\b/.test(text.slice(at))
      ? 'coordinates'
      : text[at] === '{'
        ? 'function'
        : 'source';
    let payload =
      kind === 'source' ? null : groupAt(text, kind === 'coordinates' ? skip(text, at + 11) : at, '{', '}');
    let end = payload ? skip(text, payload.end) : at;
    if (text[end] !== ';') {
      let depth = 0;
      for (end = at; end < text.length; end++) {
        if (text[end] === '\\') {
          end++;
          continue;
        }
        if (text[end] === '{') depth++;
        if (text[end] === '}') depth--;
        if (text[end] === ';' && !depth) break;
      }
      payload = null;
    }
    if (end >= text.length) break;
    const legendStart = skip(text, end + 1),
      legendCommand = /^\\addlegendentry\s*/.exec(text.slice(legendStart));
    const legend = legendCommand && groupAt(text, legendStart + legendCommand[0].length, '{', '}');
    series.push({
      start: match.index,
      after: regex.lastIndex,
      end: end + 1,
      opt: opts,
      kind: payload ? kind : 'source',
      payload,
      legend,
      legendStart,
      raw: body.slice(match.index, end + 1),
    });
    regex.lastIndex = end + 1;
  }
  return series;
}
function parseCsv(input) {
  const lines = input
    .trim()
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/);
  const coords = [];
  for (const [i, line] of lines.entries()) {
    if (!line.trim()) continue;
    const separator = /[,;\t]/.test(line) ? /[,;\t]/ : /\s+/;
    const values = line
      .trim()
      .split(separator)
      .map((s) => s.trim().replace(/^"(.*)"$/, '$1'));
    if (i === 0 && values.length === 2 && values.every((s) => s && !Number.isFinite(Number(s)))) continue;
    if (
      values.length !== 2 ||
      !values.every(
        (x) => /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(x) && Number.isFinite(Number(x)),
      )
    )
      throw new Error('Expected two numeric columns on row ' + (i + 1) + '.');
    coords.push('(' + values.join(',') + ')');
  }
  if (!coords.length) throw new Error('Enter at least one pair of coordinates.');
  if (coords.length > 10000) throw new Error('Use up to 10,000 points per series.');
  return coords.join(' ');
}
export function plotEditor(source, apply) {
  const existing = axisRegion(source),
    original = existing ? source : plotExample,
    region = existing || axisRegion(original);
  const body = original.slice(region.body, region.close),
    models = findSeries(body),
    edits = new Map(),
    axisChanges = new Map(),
    additions = [];
  const config = el('div', { class: 'fields' }),
    seriesControls = el('div'),
    list = el('select', { 'aria-label': 'Data series' }),
    feedback = el('p', { role: 'status' });
  function optionField(key, label, choices) {
    const envLog =
      (key === 'xmode' && ['loglogaxis', 'semilogxaxis'].includes(region.name)) ||
      (key === 'ymode' && ['loglogaxis', 'semilogyaxis'].includes(region.name));
    const initial = getOpt(region.options, key) || (envLog ? 'log' : '');
    const input = choices ? optionList(choices, initial) : el('input', { value: initial });
    input.oninput = input.onchange = () => {
      if (input.value === initial) axisChanges.delete(key);
      else axisChanges.set(key, input.value ? key + '=' + input.value : envLog ? key + '=normal' : null);
    };
    config.append(field(label, input));
  }
  for (const [key, label] of [
    ['xlabel', 'Horizontal label'],
    ['ylabel', 'Vertical label'],
    ['xmin', 'x min'],
    ['xmax', 'x max'],
    ['ymin', 'y min'],
    ['ymax', 'y max'],
    ['width', 'Width'],
    ['height', 'Height'],
  ])
    optionField(key, label);
  optionField('xmode', 'Horizontal scale', [
    ['', 'Linear'],
    ['log', 'Logarithmic'],
  ]);
  optionField('ymode', 'Vertical scale', [
    ['', 'Linear'],
    ['log', 'Logarithmic'],
  ]);
  optionField('grid', 'Grid', [
    ['', 'None'],
    ['major', 'Major'],
    ['both', 'Major and minor'],
  ]);
  function sourceOf(i) {
    const m = models[i];
    if (!m) return additions[i - models.length];
    return body.slice(m.start, m.legend?.end ?? m.end);
  }
  function put(i, change) {
    if (!edits.has(i)) edits.set(i, {});
    Object.assign(edits.get(i), change);
  }
  function refreshList(select = 0) {
    list.replaceChildren(
      ...[...models, ...additions].map((_, i) =>
        el('option', { value: i, selected: i === select }, 'Series ' + (i + 1)),
      ),
    );
    drawSeries();
  }
  function drawSeries() {
    seriesControls.replaceChildren();
    const i = Number(list.value);
    if (!models.length && !additions.length) return;
    const raw = sourceOf(i),
      m = findSeries(raw)[0];
    if (!m) return;
    const state = edits.get(i) || {};
    const row = el('div', { class: 'fields' });
    const initialLegend = m.legend ? raw.slice(m.legend.start + 1, m.legend.end - 1) : '';
    const legend = el('input', { value: state.legend ?? initialLegend, 'aria-label': 'Legend entry' });
    legend.oninput = () => put(i, { legend: legend.value });
    row.append(field('Legend', legend));
    if (m.payload) {
      const initial = raw.slice(m.payload.start + 1, m.payload.end - 1),
        input = el(m.kind === 'function' ? 'input' : 'textarea', {
          value: state.value ?? initial,
          spellcheck: false,
          rows: 2,
        });
      input.oninput = () => put(i, { value: input.value });
      row.append(field(m.kind === 'function' ? 'Function of x' : 'Coordinates', input));
    }
    const domain = getOpt(m.opt?.body || '', 'domain'),
      d = el('input', { value: state.domain ?? domain, placeholder: '−2:2' });
    d.oninput = () => put(i, { domain: d.value });
    if (m.kind === 'function') row.append(field('Domain', d));
    const opts = splitAt(m.opt?.body || '', ',');
    const colors = ['black', 'blue', 'red', 'green', 'teal', 'brown', 'orange', 'purple', 'gray'];
    const current = opts.map((t) => t.trim()).find((s) => colors.includes(s)) || '';
    const color = optionList([['', 'Automatic'], ...colors.map((s) => [s, s])], state.color ?? current);
    color.onchange = () => put(i, { color: color.value, initialColor: current });
    row.append(field('Stroke', color));
    seriesControls.append(row);
    if (m.kind === 'source') {
      const custom = el('details', {}, el('summary', {}, 'Custom plot source'), el('pre', {}, raw));
      seriesControls.append(custom);
    }
  }
  list.onchange = drawSeries;
  function emitSeries(raw, state) {
    if (!state) return raw;
    const m = findSeries(raw)[0],
      patches = [],
      opts = new Map();
    if (state.domain != null) opts.set('domain', state.domain ? 'domain=' + state.domain : null);
    if (state.color != null) {
      if (state.initialColor) opts.set(state.initialColor, null);
      if (state.color) opts.set(state.color, state.color);
    }
    if (opts.size) {
      const replacement = optionsEdit(m.opt?.body || '', opts);
      patches.push({
        start: m.opt?.start ?? m.after,
        end: m.opt?.end ?? m.after,
        value: replacement ? '[' + replacement + ']' : '',
      });
    }
    if (m.payload && state.value != null)
      patches.push({ start: m.payload.start + 1, end: m.payload.end - 1, value: state.value });
    if (state.legend != null) {
      if (m.legend) {
        if (!state.legend) patches.push({ start: m.legendStart, end: m.legend.end, value: '' });
        else patches.push({ start: m.legend.start + 1, end: m.legend.end - 1, value: state.legend });
      } else if (state.legend)
        patches.push({ start: m.end, end: m.end, value: '\n\\addlegendentry{' + state.legend + '}' });
    }
    return patch(raw, patches);
  }
  function addSeries(code) {
    additions.push(code);
    refreshList(models.length + additions.length - 1);
    feedback.textContent = 'Series added.';
  }
  const expression = el('input', { placeholder: 'sin(deg(x))' }),
    domain = el('input', { value: '-2:2' }),
    csv = el('textarea', { rows: 3, placeholder: 'x,y\n0,1\n1,3', 'aria-label': 'CSV coordinates' });
  const csvFile = el('input', { type: 'file', accept: '.csv,.tsv,.txt', 'aria-label': 'Open CSV file' });
  csvFile.onchange = async () => {
    try {
      const file = csvFile.files[0];
      if (!file) return;
      if (file.size > 1024 * 1024) throw new Error('Choose a CSV smaller than 1 MB.');
      const text = await file.text();
      parseCsv(text);
      csv.value = text;
      feedback.textContent = file.name + ' loaded.';
    } catch (error) {
      feedback.textContent = error.message;
    }
  };
  const content = el(
    'div',
    { class: 'workspace-form' },
    el('details', {}, el('summary', {}, 'Axes and scale'), config),
    field('Series', list),
    seriesControls,
    el(
      'details',
      {},
      el('summary', {}, 'Add function'),
      el('div', { class: 'fields' }, field('Function', expression), field('Domain', domain)),
      button('Add function', () => {
        if (expression.value.trim())
          addSeries('\\addplot[domain=' + domain.value + ', samples=81] {' + expression.value + '};');
      }),
    ),
    el(
      'details',
      {},
      el('summary', {}, 'Import data'),
      field('CSV points', csv),
      csvFile,
      button('Add data series', () => {
        try {
          addSeries('\\addplot coordinates {' + parseCsv(csv.value) + '};');
        } catch (error) {
          feedback.textContent = error.message;
        }
      }),
    ),
    feedback,
  );
  refreshList();
  return modal('Plot', content, {
    wide: true,
    accept: () => {
      const patches = [];
      if (axisChanges.size) {
        const options = optionsEdit(region.options, axisChanges);
        patches.push({
          start: region.opt?.start ?? region.after,
          end: region.opt?.end ?? region.after,
          value: options ? '[' + options + ']' : '',
        });
      }
      for (const [i, model] of models.entries()) {
        if (edits.has(i))
          patches.push({
            start: region.body + model.start,
            end: region.body + (model.legend?.end ?? model.end),
            value: emitSeries(sourceOf(i), edits.get(i)),
          });
      }
      if (additions.length)
        patches.push({
          start: region.close,
          end: region.close,
          value:
            (body.endsWith('\n') ? '' : '\n') +
            additions.map((s, i) => emitSeries(s, edits.get(i + models.length))).join('\n') +
            '\n',
        });
      return apply(patch(original, patches), !existing);
    },
  });
}
