import { expandMathShorthands } from './math-shorthand.mjs';
import { attachShorthandInput } from './shorthand-ui.mjs';
import { drawDiagram } from './diagram-display.mjs';
import { el, button, field, modal } from './dom.mjs';
const ns = 'http://www.w3.org/2000/svg';
export function svg(tag, attrs = {}, parent) {
  const node = document.createElementNS(ns, tag);
  for (const [key, value] of Object.entries(attrs)) if (value != null) node.setAttribute(key, String(value));
  parent?.append(node);
  return node;
}
export function toolButton(label, icon, handler, text = '') {
  const b = button('', handler, { title: label, 'aria-label': label });
  const s = svg('svg', { class: 'icon', 'aria-hidden': true }, b);
  svg('use', { href: '#i-' + icon }, s);
  if (text) b.append(el('span', {}, text));
  return b;
}
export const choices = (entries, value) =>
  el('select', {}, ...entries.map(([v, title]) => el('option', { value: v, selected: v === value }, title)));
const presetColors = ['black', 'teal', 'blue', 'red', 'orange', 'purple', 'green!50!black', 'gray'];
function colorField(value, onChange, title = 'Ink color', inherit = false) {
  const listId = 'diagram-palette-' + crypto.randomUUID();
  const input = el('input', {
    value: value || (inherit ? '' : 'black'),
    placeholder: inherit ? 'Inherit' : '',
    list: listId,
    spellcheck: false,
    'aria-label': title,
  });
  const list = el('datalist', { id: listId }, ...presetColors.map((color) => el('option', { value: color })));
  input.oninput = () => onChange(input.value.trim() || (inherit ? '' : 'black'));
  return field(title, el('span', { class: 'dw-color-field' }, input, list));
}
const styles = [
  ['solid', 'Solid'],
  ['dashed', 'Dashed'],
  ['dotted', 'Dotted'],
  ['double', 'Double'],
  ['equal', 'Equality'],
  ['phantom', 'Invisible'],
];
function styleButton(value, name, set) {
  const b = button('', () => set(value), { 'aria-label': name, title: name, class: 'dw-sample' });
  const s = svg('svg', { viewBox: '0 0 48 18', width: 44, height: 18, 'aria-hidden': true }, b);
  if (value === 'phantom') {
    svg('path', { d: 'M6 9h36', stroke: 'currentColor', 'stroke-dasharray': '1 4', opacity: 0.3 }, s);
  } else {
    for (const y of value === 'double' || value === 'equal' ? [7, 11] : [9])
      svg(
        'path',
        {
          d: 'M5 ' + y + 'H40',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-dasharray': value === 'dashed' ? '5 3' : value === 'dotted' ? '1.4 3' : null,
        },
        s,
      );
    if (value !== 'equal')
      svg('path', { d: 'm34 4 7 5-7 5', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.7' }, s);
  }
  b.append(el('span', {}, name));
  return b;
}
export function properties(item, kind, { preview, apply, reset, labelIndex = 0, model, mathPreamble }) {
  const draft = structuredClone(item),
    form = el('div', { class: 'dw-form workspace-form' });
  const view = svg('svg', { class: 'dw-sample-view', 'aria-label': 'Appearance preview', role: 'img' }, form);
  const label = labelIndex > 0 ? draft.extraLabels[labelIndex - 1] : draft;
  const endpoint = (id, fallback) =>
    model.nodes.find((n) => n.id === id)?.label || model.arrows.find((a) => a.id === id)?.label || fallback;
  let previewFrame = 0;
  function draw() {
    previewFrame = 0;
    if (!view.isConnected) return;
    const loop = draft.from === draft.to;
    const part =
      kind === 'arrow'
        ? {
            nodes: [
              { id: 'from', row: 0, col: 0, label: endpoint(draft.from, 'A') },
              ...(loop ? [] : [{ id: 'to', row: 0, col: 1, label: endpoint(draft.to, 'B') }]),
            ],
            arrows: [{ ...draft, id: 'sample', from: 'from', to: loop ? 'from' : 'to' }],
          }
        : { nodes: [{ ...draft, row: 0, col: 0 }], arrows: [] };
    const { bounds: b } = drawDiagram(view, part, {
      showGrid: false,
      mathPreamble,
      onMetricsChange: schedule,
    });
    const w = Math.max(b.width + 18, 64),
      h = Math.max(b.height + 10, 31);
    view.setAttribute('viewBox', [b.x + b.width / 2 - w / 2, b.y + b.height / 2 - h / 2, w, h].join(' '));
  }
  function schedule() {
    if (!previewFrame) previewFrame = requestAnimationFrame(draw);
  }
  const change = (key, value, target = draft) => {
    target[key] = value;
    preview(draft);
    schedule();
  };
  const input = el('input', {
    value: label.label || '',
    spellcheck: false,
    'aria-label': 'LaTeX label',
    autocomplete: 'off',
  });
  attachShorthandInput(input);
  input.oninput = () => change('label', expandMathShorthands(input.value), label);
  form.append(field('LaTeX label', input));
  if (kind === 'arrow') {
    const samples = el('div', { class: 'dw-patterns', role: 'group', 'aria-label': 'Arrow body' });
    const setBody = (value) => {
      change('style', value);
      for (const [k, b] of buttons) b.setAttribute('aria-pressed', String(k === value));
    };
    const buttons = styles.map(([k, l]) => [k, styleButton(k, l, setBody)]);
    for (const [k, b] of buttons) {
      b.setAttribute('aria-pressed', String(k === (item.style || 'solid')));
      samples.append(b);
    }
    form.append(samples);
    const addSelect = (label, k, items, fallback, target = draft) => {
      const s = choices(items, target[k] || fallback);
      s.onchange = () => change(k, s.value, target);
      return field(label, s);
    };
    form.append(
      el(
        'div',
        { class: 'dw-pair' },
        addSelect(
          'Tail',
          'tail',
          [
            ['none', 'Plain'],
            ['hook', 'Hook'],
            ['hook swap', 'Reversed hook'],
            ['tail', 'Tail'],
            ['maps to', 'Maps from bar'],
          ],
          'none',
        ),
        addSelect(
          'Head',
          'head',
          [
            ['normal', 'Arrowhead'],
            ['none', 'None'],
            ['two heads', 'Two heads'],
            ['harpoon', 'Harpoon'],
            ['harpoon swap', 'Reverse harpoon'],
          ],
          'normal',
        ),
      ),
    );
    const ranges = (title, key, fallback, min, max, step, suffix, target = draft) => {
      const range = el('input', {
        type: 'range',
        min,
        max,
        step,
        value: target[key] ?? fallback,
        'aria-label': title,
      });
      const val = el('output', {}, String(range.value) + suffix);
      range.oninput = () => {
        val.textContent = range.value + suffix;
        if (key === 'bend') delete draft.curveHeightPt;
        change(key, Number(range.value), target);
      };
      return field(title, el('span', { class: 'dw-range' }, range, val));
    };
    form.append(
      ranges(
        item.from === item.to ? 'Loop angle' : 'Bend',
        item.from === item.to ? 'loopAngle' : 'bend',
        item.from === item.to ? 90 : 0,
        item.from === item.to ? -180 : -80,
        item.from === item.to ? 180 : 80,
        1,
        '°',
      ),
    );
    form.append(ranges('Parallel offset', 'shift', 0, -8, 8, 0.25, ''));
    form.append(
      addSelect(
        'Label side',
        'side',
        [
          ['left', 'Left'],
          ['right', 'Right'],
          ['center', 'On the arrow'],
        ],
        'left',
        label,
      ),
    );
    form.append(ranges('Label position', 'position', 0.5, 0, 1, 0.025, '', label));
    form.append(
      el(
        'details',
        { class: 'dw-more-properties' },
        el('summary', {}, 'Ink and endpoints'),
        colorField(draft.color, (value) => change('color', value)),
        colorField(
          label[labelIndex ? 'color' : 'labelColor'],
          (value) => change(labelIndex ? 'color' : 'labelColor', value, label),
          'Label ink',
          true,
        ),
        ranges('Shorten start', 'shortenStartPt', 0, 0, 18, 0.25, 'pt'),
        ranges('Shorten end', 'shortenEndPt', 0, 0, 18, 0.25, 'pt'),
      ),
    );
  }
  if (kind !== 'arrow') form.append(colorField(item.color, (value) => change('color', value)));
  let applied = false;
  const dialog = modal(kind === 'arrow' ? 'Arrow properties' : 'Object properties', form, {
    accept: () => {
      label.label = expandMathShorthands(input.value);
      apply(draft);
      applied = true;
    },
  });
  schedule();
  dialog.addEventListener(
    'close',
    () => {
      cancelAnimationFrame(previewFrame);
      if (!applied) reset();
    },
    { once: true },
  );
  return dialog;
}
export function layoutDialog(model, apply) {
  const gap = (label, key) => {
    const presets = el(
      'datalist',
      { id: 'dw-' + key },
      ...['tiny', 'small', 'normal', 'large', 'huge', '1cm', '2em'].map((value) => el('option', { value })),
    );
    const input = el('input', {
      value: model[key] || '',
      placeholder: 'normal',
      list: 'dw-' + key,
      spellcheck: false,
    });
    return [field(label, el('span', { class: 'dw-color-field' }, input, presets)), input];
  };
  const [rows, rowInput] = gap('Between rows', 'rowSep'),
    [cols, colInput] = gap('Between columns', 'colSep');
  return modal('Diagram spacing', el('div', { class: 'dw-form workspace-form' }, rows, cols), {
    accept: () => {
      for (const input of [rowInput, colInput])
        if (
          input.value.trim() &&
          !/^(?:tiny|small|scriptsize|normal|large|huge|\+?(?:\d+(?:\.\d*)?|\.\d+)\s*(?:cm|mm|pt|bp|in|ex|em|pc|dd|cc|sp)(?:\s*,\s*between origins)?)$/i.test(
            input.value.trim(),
          )
        )
          throw new Error('Use a size such as large or a length such as 2em.');
      apply(rowInput.value.trim(), colInput.value.trim());
    },
  });
}
export function keyboardGuide() {
  const keys = [
    ['V · O · A · H', 'Select, object, arrow, pan'],
    ['Arrows', 'Navigate cells'],
    ['Enter', 'Place or edit an object, or choose an arrow endpoint'],
    ['Tab · Shift Tab', 'Select next or previous item'],
    ['Shift + arrows', 'Move selected objects'],
    ['R', 'Reverse selected arrows'],
    ['Ctrl/⌘ D', 'Duplicate selection'],
    ['Delete', 'Delete selection'],
    ['Space + drag', 'Pan'],
    ['+ · − · F', 'Zoom or fit'],
    ['Escape', 'Cancel the current action'],
  ];
  return modal(
    'Diagram shortcuts',
    el('dl', { class: 'dw-keys' }, ...keys.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)])),
  );
}
