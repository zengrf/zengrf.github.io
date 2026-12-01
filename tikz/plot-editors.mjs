import { plotDialog, itemPreview } from './plot-preview.mjs';
import { expandLabelShorthands } from './math-shorthand.mjs';
import { attachShorthandInput } from './shorthand-ui.mjs';
import { effectiveConfig } from './plot-model.mjs';
import { split } from './plot-tex.mjs';
import { el, field, button } from './dom.mjs';
import { compileExpression } from './plot-math.mjs';
import { constructCurve } from './plot-constructions.mjs';

export const uid = () => 'p' + crypto.randomUUID().replaceAll('-', '').slice(0, 12);
const txt = (value = '', attrs = {}) =>
  el('input', { type: 'text', value, spellcheck: false, autocomplete: 'off', ...attrs });
const pick = (pairs, value) =>
  el(
    'select',
    {},
    ...pairs.map(([v, label]) => el('option', { value: v, selected: String(v) === String(value) }, label)),
  );
const fields = (...nodes) => el('div', { class: 'fields' }, ...nodes);
const form = (...nodes) => el('div', { class: 'workspace-form pw-form' }, ...nodes);
const details = (name, ...nodes) => el('details', {}, el('summary', {}, name), ...nodes);
export const params = (axis) => Object.fromEntries(axis.parameters.map((p) => [p.name, Number(p.value)]));
export const pretty = (v) => (Number.isFinite(v) ? String(Number(v.toPrecision(7))) : '—');
export function number(value, vars = {}) {
  const result = compileExpression(String(value)).evaluate(vars);
  if (!Number.isFinite(result))
    throw new Error('Enter a finite number or an expression with known parameters.');
  return result;
}
const colors = [
  'teal',
  'blue',
  'brown',
  'red',
  'violet',
  'orange',
  'black',
  'gray',
  'green',
  'magenta',
  'cyan',
];
const colorPick = (value) =>
  pick(
    [...new Set([value || 'teal', ...colors])].map((c) => [c, c]),
    value || 'teal',
  );
export const titleOf = (c) =>
  c.label ||
  c.name ||
  (c.kind === 'parametric' ? '(' + c.xExpression + ', ' + c.yExpression + ')' : c.expression || c.kind);
const kinds = [
  ['auto', 'From equation'],
  ['function', 'y = f(x)'],
  ['sideways', 'x = g(y)'],
  ['parametric', '(x(t), y(t))'],
  ['polar', 'r(θ)'],
  ['implicit', 'F(x,y) = 0'],
];
const examples = {
  function: 'x^2',
  sideways: 'y^2',
  polar: '1 + cos(t)',
  parametric: '(t^2 - 1, t*(t^2 - 1))',
  implicit: 'y^2 = x^3 - x',
  auto: 'y = x^2',
};
function splitPair(expr) {
  let s = expr.trim();
  if (s.startsWith('(') && s.endsWith(')')) s = s.slice(1, -1);
  let level = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(') level++;
    if (s[i] === ')') level--;
    if (!level && s[i] === ',') return [s.slice(0, i).trim(), s.slice(i + 1).trim()];
  }
  return null;
}
function curveDefinition(text, kind) {
  const s = text.trim().replace(/[θϑ]/g, 't');
  if (!s) throw new Error('Enter an equation.');
  const eq = s.indexOf('='),
    lhs = eq < 0 ? '' : s.slice(0, eq).trim(),
    rhs = eq < 0 ? s : s.slice(eq + 1).trim();
  const pair = splitPair(s);
  if (kind === 'auto')
    kind = pair
      ? 'parametric'
      : lhs === 'r'
        ? 'polar'
        : lhs === 'x'
          ? 'sideways'
          : !lhs || lhs === 'y'
            ? 'function'
            : 'implicit';
  if (kind === 'parametric') {
    if (!pair || pair.some((x) => !x))
      throw new Error('Enter both coordinates, for example (cos(t), sin(t)).');
    return { kind, xExpression: pair[0], yExpression: pair[1] };
  }
  if (kind === 'implicit') return { kind, expression: eq < 0 ? s : '(' + lhs + ') - (' + rhs + ')' };
  if (lhs && lhs !== { sideways: 'x', function: 'y', polar: 'r' }[kind])
    throw new Error('Check the equation type or choose From equation.');
  return { kind, expression: rhs };
}
function checkExpression(expr, allowed) {
  const parsed = compileExpression(expr);
  for (const ref of parsed.variables)
    if (!allowed.has(ref)) throw new Error('Unknown variable ' + ref + '. Add it in Parameters first.');
  return parsed;
}
export function editCurve(axis, old, save) {
  const kind = pick(kinds, old?.kind || 'auto'),
    input = txt(
      old?.kind === 'parametric'
        ? '(' + old.xExpression + ', ' + old.yExpression + ')'
        : old?.expression || '',
      { placeholder: examples.auto },
    );
  const low = txt(old?.domain?.[0] ?? ''),
    high = txt(old?.domain?.[1] ?? '');
  const angle = pick(
    [
      ['rad', 'Radians'],
      ['deg', 'Degrees'],
    ],
    old?.angleUnit || 'rad',
  );
  const label = attachShorthandInput(txt(old?.label || ''), 'label'),
    color = colorPick(old?.color);
  const domain = fields(field('Domain start', low), field('Domain end', high));
  const angleRow = field('Angle units', angle);
  function change() {
    input.placeholder = examples[kind.value];
    domain.hidden = kind.value === 'implicit';
  }
  kind.onchange = change;
  change();
  plotDialog(
    old ? 'Edit curve' : 'Add curve',
    form(
      field('Type', kind),
      field('Equation', input),
      domain,
      details('Appearance and angles', field('Legend entry', label), field('Stroke', color), angleRow),
    ),
    {
      axis,
      save,
      preview: itemPreview(axis, 'curves'),
      read: () => {
        const def = curveDefinition(input.value, kind.value);
        const v = params(axis),
          independent = {
            function: ['x'],
            sideways: ['y'],
            parametric: ['t'],
            polar: ['t'],
            implicit: ['x', 'y'],
          }[def.kind];
        for (const key of ['expression', 'xExpression', 'yExpression'])
          if (def[key]) checkExpression(def[key], new Set([...Object.keys(v), ...independent]));
        const c = {
          ...old,
          id: old?.id || uid(),
          ...def,
          angleUnit: angle.value,
          color: color.value,
          label: expandLabelShorthands(label.value.trim()),
        };
        if (!old || old.kind !== def.kind) {
          for (const key of ['expression', 'xExpression', 'yExpression']) if (!def[key]) delete c[key];
        }
        if (def.kind !== 'implicit' && (low.value.trim() || high.value.trim())) {
          const lo = number(low.value, v),
            hi = number(high.value, v);
          if (!(hi > lo)) throw new Error('Domain end must exceed its start.');
          c.domain = [lo, hi];
        } else if (def.kind === 'parametric' || def.kind === 'polar')
          c.domain = [0, angle.value === 'deg' ? 360 : 2 * Math.PI];
        else delete c.domain;
        return c;
      },
    },
  );
}
export function editAxis(model, axis, save) {
  const c = axis.config,
    v = params(axis),
    input = {};
  for (const key of [
    'xmin',
    'xmax',
    'ymin',
    'ymax',
    'width',
    'height',
    'xlabel',
    'ylabel',
    'xtick',
    'ytick',
    'xticklabels',
    'yticklabels',
    'xCm',
    'yCm',
  ])
    input[key] = txt(c[key] ?? { width: 8, height: 6, xCm: 0, yCm: 0 }[key] ?? '');
  const labels = ['xlabel', 'ylabel', 'xticklabels', 'yticklabels'];
  for (const key of labels) attachShorthandInput(input[key], 'label');
  const modes = [
    ['linear', 'Linear'],
    ['log', 'Logarithmic'],
  ];
  const xm = pick(modes, c.xmode || 'linear'),
    ym = pick(modes, c.ymode || 'linear'),
    equal = el('input', { type: 'checkbox', checked: !!c.equal });
  const axisName = txt(axis.name || '');
  const grid = pick(
    [
      ['', 'Off'],
      ['major', 'Major'],
      ['both', 'Major and minor'],
    ],
    c.grid || '',
  );
  const shared = [
    ['', 'Independent'],
    ...model.axes
      .filter((a) => a.id !== axis.id)
      .map((a) => [a.id, a.name || 'Panel ' + (model.axes.indexOf(a) + 1)]),
  ];
  const shareX = pick(shared, c.shareX || ''),
    shareY = pick(shared, c.shareY || '');
  const setup = () => {
    const ticks = [],
      labels = [],
      step = Math.PI / 2;
    const a = number(input.xmin.value, v),
      b = number(input.xmax.value, v);
    if ((b - a) / step > 100) throw new Error('Choose a smaller range for π ticks.');
    for (let i = Math.ceil(a / step); i <= Math.floor(b / step); i++) {
      ticks.push(String(Number((i * step).toPrecision(12))));
      const n = Math.abs(i);
      let part =
        n === 0 ? '0' : n % 2 === 0 ? (n === 2 ? '' : n / 2) + '\\pi' : (n === 1 ? '' : n) + '\\pi/2';
      labels.push('$' + (i < 0 ? '-' : '') + part + '$');
    }
    input.xtick.value = ticks.join(',');
    input.xticklabels.value = labels.join(',');
    input.xtick.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const warn = el('small', { role: 'status' });
  plotDialog(
    'Axis settings',
    form(
      field('Panel name', axisName),
      fields(field('x min', input.xmin), field('x max', input.xmax)),
      fields(field('y min', input.ymin), field('y max', input.ymax)),
      fields(field('Horizontal scale', xm), field('Vertical scale', ym)),
      field('Equal unit lengths', equal),
      fields(field('Print width (cm)', input.width), field('Print height (cm)', input.height)),
      details(
        'Labels, ticks and grid',
        fields(field('x label', input.xlabel), field('y label', input.ylabel)),
        fields(field('x ticks', input.xtick), field('y ticks', input.ytick)),
        fields(field('x tick labels', input.xticklabels), field('y tick labels', input.yticklabels)),
        button('Use π/2 ticks on x', () => {
          try {
            setup();
            warn.textContent = '';
          } catch (e) {
            warn.textContent = e.message;
          }
        }),
        warn,
        field('Printed grid', grid),
      ),
      details(
        'Panel placement and shared axes',
        fields(field('Page x (cm)', input.xCm), field('Page y (cm)', input.yCm)),
        field('Share x with', shareX),
        field('Share y with', shareY),
      ),
    ),
    {
      axis,
      save: (config) => save(config, axisName.value.trim()),
      preview: (config) => ({ ...axis, config: effectiveConfig(model, { ...axis, config }) }),
      read: () => {
        const next = { ...c };
        for (const k of ['xmin', 'xmax', 'ymin', 'ymax', 'width', 'height', 'xCm', 'yCm'])
          next[k] = number(input[k].value, v);
        if (!(next.xmax > next.xmin && next.ymax > next.ymin))
          throw new Error('Axis maxima must exceed minima.');
        if (!(next.width > 0 && next.height > 0 && next.width <= 200 && next.height <= 200))
          throw new Error('Choose print dimensions between 0 and 200 cm.');
        if ((xm.value === 'log' && next.xmin <= 0) || (ym.value === 'log' && next.ymin <= 0))
          throw new Error('Logarithmic axes require positive limits.');
        for (const [key, other] of [
          ['shareX', shareX.value],
          ['shareY', shareY.value],
        ]) {
          const visited = new Set([axis.id]);
          let ref = other;
          while (ref) {
            if (visited.has(ref)) throw new Error('Shared axes cannot refer back to this panel.');
            visited.add(ref);
            ref = model.axes.find((a) => a.id === ref)?.config[key];
          }
        }
        for (const k of ['xtick', 'ytick']) next[k] = input[k].value;
        for (const k of labels) {
          const raw = input[k].value;
          next[k] = k.endsWith('ticklabels')
            ? split(raw)
                .map((tick) => expandLabelShorthands(tick))
                .join(',')
            : expandLabelShorthands(raw);
        }
        Object.assign(next, {
          xmode: xm.value,
          ymode: ym.value,
          equal: equal.checked,
          grid: grid.value,
          shareX: shareX.value,
          shareY: shareY.value,
        });
        return next;
      },
    },
  );
}
export function editAnchor(axis, mark, save) {
  const a = mark?.anchor || { mode: 'xy', x: 0, y: 0 };
  const curves = axis.curves.filter((c) => c.kind !== 'source' && c.kind !== 'opaque');
  const known = ['xy', 't', 'x', 'arc', 'branch'].includes(a.mode);
  const mode = pick(
    [
      ...(known ? [] : [['keep', 'Keep current attachment']]),
      ['xy', 'Exact coordinates'],
      ...(curves.length
        ? [
            ['t', 'Curve parameter'],
            ['x', 'At x'],
            ['arc', 'Arc length'],
            ['branch', 'Nearest on branch'],
          ]
        : []),
    ],
    known ? a.mode : 'keep',
  );
  const choose = pick(
    curves.map((c) => [c.id, titleOf(c)]),
    a.curveId || curves[0]?.id,
  );
  const x = txt(a.x ?? '0'),
    y = txt(a.y ?? '0'),
    value = txt(a.mode === 't' ? (a.t ?? a.value ?? 0) : (a.value ?? 0));
  const branch = el('input', { type: 'number', min: 1, step: 1, value: 1 + (a.branch || 0) });
  const label = attachShorthandInput(txt(mark?.text || ''), 'label'),
    offsetX = txt(mark?.dxPt ?? 4),
    offsetY = txt(mark?.dyPt ?? 4);
  const coords = fields(field('x', x), field('y', y)),
    val = field('Parameter', value),
    target = field('Curve', choose),
    branchField = field('Branch', branch);
  function refresh() {
    const m = mode.value;
    coords.hidden = m !== 'xy' && m !== 'branch';
    val.hidden = ['xy', 'branch', 'keep'].includes(m);
    target.hidden = m === 'xy' || m === 'keep';
    branchField.hidden = ['xy', 't', 'keep'].includes(m);
    val.firstChild.textContent = { t: 'Parameter', x: 'x', arc: 'Arc length' }[m] || 'Value';
  }
  mode.onchange = refresh;
  refresh();
  plotDialog(
    mark ? 'Point settings' : 'Exact point',
    form(
      field('Position', mode),
      target,
      branchField,
      coords,
      val,
      field('LaTeX label', label),
      details('Label offset', fields(field('Right (pt)', offsetX), field('Up (pt)', offsetY))),
    ),
    {
      axis,
      save,
      preview: itemPreview(axis, 'marks'),
      read: () => {
        const m = mode.value,
          v = params(axis),
          anchor = m === 'keep' ? structuredClone(a) : { mode: m };
        if (m !== 'xy' && m !== 'keep') {
          if (!choose.value) throw new Error('Select a curve.');
          anchor.curveId = choose.value;
          if (!Number.isInteger(branch.valueAsNumber) || branch.valueAsNumber < 1)
            throw new Error('Choose a positive branch number.');
          anchor.branch = branch.valueAsNumber - 1;
        }
        if (m === 'xy' || m === 'branch') {
          number(x.value, v);
          number(y.value, v);
          anchor.x = x.value.trim();
          anchor.y = y.value.trim();
        } else if (m !== 'keep') {
          number(value.value, v);
          anchor.value = value.value.trim();
          if (m === 't') anchor.t = anchor.value;
        }
        return {
          ...mark,
          id: mark?.id || uid(),
          kind: mark?.kind || 'point',
          anchor,
          text: expandLabelShorthands(label.value.trim()),
          dxPt: number(offsetX.value, v),
          dyPt: number(offsetY.value, v),
        };
      },
    },
  );
}
const geometryTypes = {
  circle: ['Circle through three points', 3],
  arc: ['Arc through three points', 3],
  conic: ['Conic through five points', 5],
  bezier: ['Cubic Bézier with tangent handles', 4],
};
export { geometryTypes };
export function editConstruction(axis, old, type, startPoints, dragPick, save) {
  const points = old?.construction?.points || startPoints || [],
    v = params(axis);
  const choice = pick(
    Object.entries(geometryTypes).map(([id, [n]]) => [id, n]),
    type || 'circle',
  );
  const controls = el('div', {});
  let pairs = [];
  function refresh() {
    const n = geometryTypes[choice.value][1];
    pairs = [];
    controls.replaceChildren();
    for (let i = 0; i < n; i++) {
      const p = points[i];
      const x = txt(p?.x ?? ''),
        y = txt(p?.y ?? '');
      pairs.push([x, y]);
      const name =
        choice.value === 'bezier' ? ['Start', 'Start handle', 'End handle', 'End'][i] : 'Point ' + (i + 1);
      controls.append(fields(field(name + ' x', x), field('y', y)));
    }
  }
  choice.onchange = refresh;
  refresh();
  const box = plotDialog(
    old ? 'Edit construction' : 'Construct by points',
    form(
      field('Construction', choice),
      controls,
      button('Pick points on canvas', () => {
        box.close();
        dragPick(choice.value, old);
      }),
    ),
    {
      axis,
      save,
      preview: itemPreview(axis, 'curves'),
      read: () => {
        const pts = pairs.map(([x, y]) => {
          number(x.value, v);
          number(y.value, v);
          return { x: x.value.trim(), y: y.value.trim() };
        });
        return {
          ...old,
          ...constructCurve(choice.value, pts),
          id: old?.id || uid(),
          color: old?.color || 'teal',
        };
      },
    },
  );
}
export function editRegion(axis, old, seed, save) {
  const curves = axis.curves.filter((c) => !['source', 'opaque'].includes(c.kind));
  if (!curves.length) throw new Error('Add a curve before shading a region.');
  const kind = pick(
    [
      ['under', 'Under a function'],
      ['between', 'Between two functions'],
      ['enclosed', 'Inside a closed branch'],
      ['inequality', 'Inequality'],
    ],
    old?.kind || seed?.kind || 'under',
  );
  const entries = curves.map((c) => [c.id, titleOf(c)]);
  const first = pick(entries, old?.curveId || seed?.curveId || entries[0][0]);
  const second = pick(entries, old?.otherId || entries[1]?.[0]);
  const other = field('Second curve', second);
  const sign = pick(
      [
        ['<=', '≤ 0'],
        ['<', '< 0'],
        ['>=', '≥ 0'],
        ['>', '> 0'],
      ],
      old?.inequality || '<=',
    ),
    signRow = field('Signed function', sign);
  const a = txt(old?.xmin ?? axis.config.xmin),
    b = txt(old?.xmax ?? axis.config.xmax),
    interval = fields(field('From x', a), field('To x', b));
  const branch = el('input', {
      type: 'number',
      min: 1,
      step: 1,
      value: 1 + (old?.branch ?? seed?.branch ?? 0),
    }),
    br = field('Branch', branch);
  const color = colorPick(old?.color || 'teal'),
    opacity = el('input', {
      type: 'number',
      value: Math.round((old?.opacity ?? 0.2) * 100),
      min: 1,
      max: 100,
    });
  function refresh() {
    other.hidden = kind.value !== 'between';
    signRow.hidden = kind.value !== 'inequality';
    interval.hidden = !['between', 'under'].includes(kind.value);
    br.hidden = kind.value !== 'enclosed';
  }
  kind.onchange = refresh;
  refresh();
  plotDialog(
    'Shaded region',
    form(
      field('Region', kind),
      field('Curve', first),
      other,
      br,
      signRow,
      interval,
      fields(field('Fill', color), field('Opacity (%)', opacity)),
    ),
    {
      axis,
      save,
      preview: itemPreview(axis, 'regions'),
      read: () => {
        const c = axis.curves.find((c) => c.id === first.value),
          o = axis.curves.find((c) => c.id === second.value);
        if (['under', 'between'].includes(kind.value) && c.kind !== 'function')
          throw new Error('Choose a function y = f(x).');
        if (kind.value === 'between' && (c.id === o?.id || o?.kind !== 'function'))
          throw new Error('Choose two different functions y = f(x).');
        if (kind.value === 'inequality' && !['implicit', 'function'].includes(c.kind))
          throw new Error('Choose an implicit curve or a function.');
        if (!opacity.checkValidity() || !Number.isFinite(opacity.valueAsNumber))
          throw new Error('Opacity must be between 1 and 100%.');
        const r = {
          ...old,
          id: old?.id || uid(),
          kind: kind.value,
          curveId: c.id,
          color: color.value,
          opacity: opacity.valueAsNumber / 100,
        };
        if (kind.value === 'between') r.otherId = o.id;
        if (!interval.hidden) {
          r.xmin = number(a.value, params(axis));
          r.xmax = number(b.value, params(axis));
          if (!(r.xmax > r.xmin)) throw new Error('Choose an increasing interval.');
        }
        if (
          old?.boundsFrom &&
          (r.kind !== old.kind ||
            r.curveId !== old.curveId ||
            r.otherId !== old.otherId ||
            r.xmin !== old.xmin ||
            r.xmax !== old.xmax)
        )
          delete r.boundsFrom;
        if (kind.value === 'inequality') r.inequality = sign.value;
        if (kind.value === 'enclosed') {
          if (!branch.checkValidity() || !Number.isInteger(branch.valueAsNumber))
            throw new Error('Choose a branch number.');
          r.branch = branch.valueAsNumber - 1;
          r.seed = seed?.seed || old?.seed;
        }
        return r;
      },
    },
  );
}
