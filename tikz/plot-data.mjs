import { plotDialog, itemPreview } from './plot-preview.mjs';
import { expandLabelShorthands } from './math-shorthand.mjs';
import { attachShorthandInput } from './shorthand-ui.mjs';
import { el, field, button, modal } from './dom.mjs';
import { fitData } from './plot-math.mjs';
import { uid, titleOf, pretty, number, params } from './plot-editors.mjs';

const choose = (options, current) =>
  el(
    'select',
    {},
    ...options.map(([value, label]) =>
      el('option', { value, selected: String(value) === String(current) }, label),
    ),
  );
const text = (value = '', attrs = {}) => el('input', { type: 'text', value, ...attrs });
const form = (...content) => el('div', { class: 'workspace-form pw-form' }, ...content);
const row = (...content) => el('div', { class: 'fields' }, ...content);

import { readDelimited } from './plot-table.mjs';
export { readDelimited };
export function editData(axis, old, save) {
  const names = old?.points?.some((p) => p.errorX || p.errorY) ? ['x', 'y', 'errorX', 'errorY'] : ['x', 'y'];
  const original = old?.points
    ? [names.join(','), ...old.points.map((p) => names.map((n) => p[n] ?? 0).join(','))].join('\n')
    : '';
  const input = el('textarea', {
    rows: 5,
    placeholder: 'x,y,error\n0,1,0.1\n1,2,0.2',
    spellcheck: false,
    'aria-label': 'Data table',
    value: original,
  });
  const file = el('input', {
    type: 'file',
    accept: '.csv,.tsv,.txt,text/csv',
    'aria-label': 'Open data table',
  });
  const label = attachShorthandInput(text(old?.label || ''), 'label');
  const mapping = el('div', {}),
    feedback = el('small', { role: 'status' });
  let table,
    columns = [],
    lastNames = '';
  function update() {
    try {
      table = readDelimited(input.value);
      feedback.textContent = table.rows.length + ' data rows';
      const signature = JSON.stringify(table.names);
      if (signature === lastNames) return;
      lastNames = signature;
      const entries = table.names.map((n, i) => [i, n || 'Column ' + (i + 1)]),
        optional = [['', 'None'], ...entries];
      columns = [
        choose(entries, 0),
        choose(entries, 1),
        choose(optional, table.names.indexOf('errorX') >= 0 ? table.names.indexOf('errorX') : ''),
        choose(optional, table.names.indexOf('errorY') >= 0 ? table.names.indexOf('errorY') : ''),
      ];
      mapping.replaceChildren(
        row(field('x column', columns[0]), field('y column', columns[1])),
        row(field('x error', columns[2]), field('y error', columns[3])),
      );
    } catch (e) {
      table = null;
      feedback.textContent = input.value.trim() ? e.message : '';
    }
  }
  input.oninput = update;
  update();
  file.onchange = async () => {
    try {
      const f = file.files[0];
      if (!f) return;
      if (f.size > 2_000_000) throw new Error('Choose a file smaller than 2 MB.');
      input.value = await f.text();
      input.dispatchEvent(new Event('input', { bubbles: true }));
    } catch (e) {
      feedback.textContent = e.message;
    }
  };
  const display = choose(
    [
      ['points', 'Measured points'],
      ['line', 'Connected points'],
    ],
    old?.style === 'line' ? 'line' : 'points',
  );
  plotDialog(
    old ? 'Edit measurements' : 'Import measurements',
    form(
      field('Table', input),
      file,
      mapping,
      feedback,
      field('Legend entry', label),
      field('Display', display),
    ),
    {
      axis,
      save,
      preview: itemPreview(axis, 'curves'),
      read: () => {
        if (!table) throw new Error(feedback.textContent || 'Paste a table or choose a CSV file.');
        const points = table.rows.map((r, i) => {
          const p = {};
          for (const [k, sel] of ['x', 'y', 'errorX', 'errorY'].map((k, j) => [k, columns[j].value])) {
            if (sel === '') continue;
            const cell = r[Number(sel)];
            if (!cell || !Number.isFinite(Number(cell)) || (k.startsWith('error') && Number(cell) < 0))
              throw new Error('Check ' + k + ' in data row ' + (i + 1) + '.');
            p[k] = Number(cell);
          }
          return p;
        });
        return {
          ...old,
          id: old?.id || uid(),
          kind: 'data',
          points,
          color: old?.color || 'blue',
          label: expandLabelShorthands(label.value.trim()),
          style: display.value,
        };
      },
    },
  );
}
export function fitDialog(axis, curve, save) {
  const options = [
    ['linear', 'Linear regression'],
    ['quadratic', 'Quadratic regression'],
    ['cubic', 'Cubic regression'],
    ['exponential', 'Exponential regression'],
    ['line', 'Linear interpolation'],
    ['step', 'Step interpolation'],
    ['spline', 'Cubic spline interpolation'],
    ['smooth', 'Moving average'],
  ];
  const type = choose(options, 'linear'),
    result = el('output', { class: 'pw-result' }),
    label = attachShorthandInput(text('Fit'), 'label');
  let candidate, error;
  function preview() {
    try {
      error = null;
      const k = type.value,
        points = curve.points;
      if (!points?.length) throw new Error('Select a measured data series.');
      if (['line', 'step', 'spline', 'smooth'].includes(k)) {
        if (points.length < 2) throw new Error('At least two points are required.');
        const interpolation = k === 'line' ? 'linear' : k;
        candidate = {
          kind: 'data',
          interpolation,
          style: 'line',
          points: points.map(({ x, y }) => ({ x, y })),
          color: 'teal',
        };
        result.textContent = points.length + ' measurements';
        label.value = options.find(([v]) => v === k)[1];
      } else {
        const fit = fitData(points, k),
          xs = points.map((p) => p.x);
        candidate = {
          kind: 'function',
          expression: fit.expression,
          domain: [Math.min(...xs), Math.max(...xs)],
          color: 'teal',
        };
        result.textContent = fit.expression + '  ·  RMSE ' + pretty(fit.rmse);
        label.value = options.find(([v]) => v === k)[1];
      }
    } catch (e) {
      candidate = null;
      error = e.message;
      result.textContent = error;
    }
  }
  type.onchange = preview;
  preview();
  plotDialog('Fit or interpolate', form(field('Method', type), result, field('Legend entry', label)), {
    axis,
    save,
    preview: itemPreview(axis, 'curves'),
    read: () => {
      if (!candidate) throw new Error(error || 'Fit unavailable.');
      return { ...candidate, id: uid(), label: expandLabelShorthands(label.value.trim()) };
    },
  });
}
export function parameterManager(axisRef, save, preview) {
  const initial = axisRef().parameters;
  // Work in the dialog until Apply. Dragging shows the edited family immediately.
  let list = initial.map((p) => ({ ...p }));
  const rows = el('div', {}),
    notice = el('small', { role: 'status' });
  const current = () => Object.fromEntries(list.map((p) => [p.name, Number(p.value)]));
  const body = form(rows);
  let accepted = false;
  function valid() {
    const names = new Set();
    for (const p of list) {
      if (
        !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(p.name) ||
        ['x', 'y', 't', 'e', 'pi', 'theta'].includes(p.name) ||
        names.has(p.name)
      )
        throw new Error('Choose distinct parameter names, such as a and b.');
      names.add(p.name);
      if (
        !(
          Number.isFinite(p.min) &&
          Number.isFinite(p.max) &&
          p.max > p.min &&
          p.step > 0 &&
          Number.isFinite(p.value) &&
          p.value >= p.min &&
          p.value <= p.max
        )
      )
        throw new Error('Check the range, step, and value for ' + p.name + '.');
    }
    return current();
  }
  function refreshPreview() {
    try {
      valid();
      preview(list);
      notice.textContent = '';
    } catch (e) {
      notice.textContent = e.message;
    }
  }
  function draw() {
    rows.replaceChildren();
    for (const [i, p] of list.entries()) {
      const panel = el('fieldset', { class: 'pw-param' }),
        name = text(p.name),
        value = el('input', { type: 'number', step: 'any', value: p.value }),
        s = el('input', {
          type: 'range',
          min: p.min,
          max: p.max,
          step: p.step,
          value: p.value,
          'aria-label': 'Adjust ' + p.name,
        });
      name.onchange = () => {
        p.name = name.value.trim();
        refreshPreview();
      };
      value.oninput = () => {
        p.value = value.valueAsNumber;
        s.value = p.value;
        refreshPreview();
      };
      s.oninput = () => {
        p.value = s.valueAsNumber;
        value.value = p.value;
        refreshPreview();
      };
      const range = [];
      for (const [key, n] of [
        ['min', 'Minimum'],
        ['max', 'Maximum'],
        ['step', 'Step'],
      ]) {
        const inp = el('input', { type: 'number', step: 'any', value: p[key] });
        inp.onchange = () => {
          p[key] = inp.valueAsNumber;
          s[key] = p[key];
          refreshPreview();
        };
        range.push(field(n, inp));
      }
      panel.append(
        row(field('Name', name), field('Value', value)),
        s,
        el(
          'details',
          {},
          el('summary', {}, 'Range'),
          ...range,
          button('Remove parameter', () => {
            list.splice(i, 1);
            draw();
            refreshPreview();
          }),
        ),
      );
      rows.append(panel);
    }
  }
  body.append(
    button('Add parameter', () => {
      const name =
        'abcdefghijklmnopqrstuvwxyz'
          .split('')
          .find((n) => !['e', 'x', 'y', 't'].includes(n) && !list.some((p) => p.name === n)) ||
        'p' + list.length;
      list.push({ name, value: 1, min: -5, max: 5, step: 0.1 });
      draw();
    }),
    notice,
  );
  draw();
  const box = modal('Parameters', body, {
    accept: () => {
      valid();
      const axis = axisRef(),
        removed = initial.filter((p) => !list.some((q) => q.name === p.name));
      const expressions = axis.curves
        .flatMap((c) => [c.expression, c.xExpression, c.yExpression, ...(c.domain || [])])
        .concat(
          axis.marks.flatMap((m) =>
            [m.anchor, ...(m.anchors || [])].filter(Boolean).flatMap((a) => [a.x, a.y, a.t, a.value]),
          ),
        );
      for (const p of removed)
        if (expressions.some((s) => typeof s === 'string' && new RegExp('\\b' + p.name + '\\b').test(s)))
          throw new Error('Remove ' + p.name + ' from dependent expressions before renaming or deleting it.');
      save(list);
      accepted = true;
    },
  });
  box.addEventListener('close', () => {
    if (!accepted) preview(null);
  });
}
export function familyDialog(axis, curve, save) {
  if (!axis.parameters.length) throw new Error('Add a named parameter first.');
  if (!['function', 'sideways', 'polar', 'parametric', 'implicit'].includes(curve.kind))
    throw new Error('Choose an equation with a parameter.');
  const parameter = choose(
    axis.parameters.map((p) => [p.name, p.name]),
    axis.parameters[0].name,
  );
  const values = text(String(axis.parameters[0].value), { placeholder: '−1, 0, 1' });
  parameter.onchange = () => (values.value = axis.parameters.find((p) => p.name === parameter.value).value);
  plotDialog(
    'Freeze family members',
    form(field('Parameter', parameter), field('Values, separated by commas', values)),
    {
      axis,
      save,
      preview: itemPreview(axis, 'curves'),
      read: () => {
        const v = values.value.split(',').map((s) => number(s, params(axis)));
        if (!v.length || v.length > 32) throw new Error('Choose between 1 and 32 values.');
        const name = parameter.value,
          expr = new RegExp('\\b' + name + '\\b', 'g'),
          keys = ['expression', 'xExpression', 'yExpression'].filter((k) => curve[k]);
        if (!keys.some((k) => new RegExp('\\b' + name + '\\b').test(curve[k])))
          throw new Error('The selected curve does not use ' + name + '.');
        const palette = ['blue', 'brown', 'violet', 'teal', 'red', 'green'];
        return v.map((value, i) => {
          const c = {
            ...structuredClone(curve),
            id: uid(),
            label: name + ' = ' + value,
            color: palette[i % palette.length],
          };
          for (const key of keys) c[key] = c[key].replace(expr, '(' + value + ')');
          delete c.construction;
          return c;
        });
      },
    },
  );
}
