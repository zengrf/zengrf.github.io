import { button, el, field } from './dom.mjs';

const palettes = [
  ['Mineral', ['#316f77', '#ab503c', '#756296', '#b78139', '#455f82', '#617642']],
  ['Ocean', ['#264f73', '#37828c', '#7a5783', '#578fb1', '#407965', '#a78049']],
  ['Autumn', ['#a24537', '#a9793b', '#686f53', '#65526c', '#70625a', '#467a79']],
  ['Graphite', ['#343537', '#666b6c', '#555552', '#95958c', '#7e7d80', '#4d535b']],
];
export function recolorScene(objects, colors) {
  // Reuse the color mapping across 3D traces and their matching 2D diagram.
  const swatches = new Map();
  function ink(old) {
    if (!old) return old;
    const key = old.toLowerCase();
    if (!swatches.has(key)) swatches.set(key, colors[swatches.size % colors.length]);
    return swatches.get(key);
  }
  return objects.map((o) => {
    const next = { ...o, color: ink(o.color) };
    if (o.fill) next.fill = ink(o.fill);
    if (o.kind === 'inset')
      next.items = o.items.map((item) => {
        const q = { ...item };
        if (q.color) q.color = ink(q.color);
        if (q.fill) q.fill = ink(q.fill);
        return q;
      });
    return next;
  });
}
export function sceneAppearance(model, apply) {
  const root = el('div', { class: 's3-fields' });
  const current = model.axisStyle ?? { color: '#765640', width: 0.75, arrows: true, labels: ['x', 'y', 'z'] };
  const axis = el('details', {}, el('summary', {}, 'Axis appearance'));
  function patchAxis(patch) {
    apply({ axisStyle: { ...current, ...patch } });
  }
  const color = el('input', { type: 'color', value: current.color, 'aria-label': 'Axis color' });
  color.onchange = () => patchAxis({ color: color.value });
  const weight = el('input', {
    type: 'number',
    min: 0.05,
    max: 8,
    step: 'any',
    value: current.width,
    'aria-label': 'Axis line width',
  });
  weight.onchange = () => {
    if (weight.value && weight.reportValidity()) patchAxis({ width: weight.valueAsNumber });
  };
  const tips = el('input', { type: 'checkbox', checked: current.arrows, 'aria-label': 'Axis arrowheads' });
  tips.onchange = () => patchAxis({ arrows: tips.checked });
  const labels = el('div', { class: 'inset-axis-labels' });
  for (const [i, k] of ['x', 'y', 'z'].entries()) {
    const input = el('input', {
      value: current.labels[i],
      maxLength: 100,
      'aria-label': k + ' axis TeX label',
      spellcheck: false,
    });
    input.onchange = () => {
      const values = current.labels.slice();
      values[i] = input.value;
      patchAxis({ labels: values });
    };
    labels.append(field(k, input));
  }
  axis.append(
    el('div', { class: 's3-pairs' }, field('Color', color), field('Line width', weight)),
    labels,
    el('label', { class: 's3-check' }, tips, 'Arrowheads'),
  );
  const print = el('details', {}, el('summary', {}, 'Print size and palette'));
  const width = el('input', {
    type: 'number',
    min: 1,
    max: 40,
    step: 'any',
    placeholder: 'Auto',
    value: model.printWidth ?? '',
    'aria-label': 'Printed geometry width (cm)',
  });
  width.onchange = () => {
    if (width.reportValidity()) apply({ printWidth: width.value === '' ? undefined : width.valueAsNumber });
  };
  const colors = el('div', { class: 'scene-palette-list' });
  for (const [name, swatches] of palettes) {
    const b = button('', () => apply({ objects: recolorScene(model.objects, swatches) }), {
      title: 'Apply ' + name + ' to all objects',
      'aria-label': 'Apply ' + name + ' palette',
      disabled: !model.objects.length,
    });
    const strip = el('span', { class: 'scene-palette-strip', 'aria-hidden': true });
    for (const c of swatches.slice(0, 4)) strip.append(el('i', { style: 'background:' + c }));
    b.append(strip, name);
    colors.append(b);
  }
  print.append(
    field('Geometry width (cm)', width),
    el('fieldset', { class: 's3-coords' }, el('legend', {}, 'Palette for all objects'), colors),
  );
  root.append(axis, print);
  return root;
}
