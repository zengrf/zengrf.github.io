import { insetInspector } from './scene3d-inset-ui.mjs';
import { editPlaneVertex } from './scene3d-model.mjs';
import { el, button, field } from './dom.mjs';
import { surfaceDefaults, surfacePresets } from './surface-model.mjs';
import { constructionTools, constructionCandidates, constructionStatus } from './scene3d-constructions.mjs';

export function objectInspector(object, objects, edit, { activeVertex = 0, onVertex = () => {} } = {}) {
  if (object.kind === 'inset') return insetInspector(object, edit, objects);
  const panel = el('div', { class: 's3-fields' });
  function input(title, value, apply, type = 'number', options = {}) {
    const node = el('input', {
      type,
      value,
      'aria-label': title,
      ...(type === 'number' ? { step: 'any' } : {}),
      ...options,
    });
    function read(commit) {
      if (type === 'number' && (!Number.isFinite(node.valueAsNumber) || !node.validity.valid)) {
        node.setAttribute('aria-invalid', 'true');
        return;
      }
      node.removeAttribute('aria-invalid');
      edit(
        (o) => apply(o, type === 'number' ? node.valueAsNumber : node.value),
        commit,
        commit && object.kind === 'plane',
      );
    }
    node.oninput = () => read(false);
    node.onchange = () => read(true);
    return node;
  }
  function scalar(parent, title, key, options = {}) {
    parent.append(
      field(
        title,
        input(title, object[key], (o, v) => (o[key] = v), 'number', options),
      ),
    );
  }
  function text(parent, title, key) {
    parent.append(
      field(
        title,
        input(title, object[key] ?? '', (o, v) => (o[key] = v), 'text', { spellcheck: 'false' }),
      ),
    );
  }
  function vector(parent, title, v, set) {
    const inputs = el('div', { class: 's3-vector' });
    for (const [i, axis] of ['x', 'y', 'z'].entries()) {
      const n = input(title + ' ' + axis, v[i], (o, value) => set(o, i, value));
      inputs.append(el('label', {}, el('span', {}, axis), n));
    }
    parent.append(el('fieldset', { class: 's3-coords' }, el('legend', {}, title), inputs));
  }
  function vec(title, key) {
    vector(panel, title, object[key], (o, i, v) => (o[key][i] = v));
  }
  const tool = constructionTools.find((t) => t.kind === object.kind);
  if (tool) {
    for (const ref of tool.inputs) {
      const select = el(
        'select',
        { 'aria-label': ref.label },
        ...constructionCandidates(ref, objects)
          .filter((o) => o.id !== object.id)
          .map((o) => el('option', { value: o.id }, o.name)),
      );
      select.value = object.refs[ref.key];
      select.onchange = () => edit((o) => (o.refs[ref.key] = select.value), true, true);
      panel.append(field(ref.label, select));
    }
    const msg = constructionStatus(object, objects);
    if (msg) panel.append(el('p', { class: 's3-error' }, msg));
  }
  switch (object.kind) {
    case 'point':
    case 'label':
      vec('Position', 'at');
      text(panel, 'TeX label', 'text');
      if (object.kind === 'point') scalar(panel, 'Dot radius (px)', 'radius', { min: 0.1, max: 80 });
      break;
    case 'segment':
    case 'vector':
    case 'box':
      vec(object.kind === 'box' ? 'First corner' : 'Start', 'a');
      vec(object.kind === 'box' ? 'Opposite corner' : 'End', 'b');
      break;
    case 'circle':
      vec('Center', 'center');
      vec('Normal', 'normal');
      scalar(panel, 'Radius', 'radius', { min: 0.0001 });
      break;
    case 'polyline':
    case 'polygon':
    case 'plane': {
      function setVertex(o, i, j, n) {
        if (o.kind === 'plane') {
          const next = o.points[i].slice();
          next[j] = n;
          o.points = editPlaneVertex(o.points, i, next);
        } else o.points[i][j] = n;
      }
      if (object.points.length <= 8)
        object.points.forEach((p, i) =>
          vector(panel, 'Vertex ' + (i + 1), p, (o, j, n) => setVertex(o, i, j, n)),
        );
      else {
        const index = el('input', {
          type: 'number',
          min: 1,
          max: object.points.length,
          step: 1,
          value: Math.min(activeVertex + 1, object.points.length),
          'aria-label': 'Vertex number',
        });
        const vertex = el('div'),
          points = object.points.map((v) => v.slice());
        function show() {
          if (!index.reportValidity()) return;
          const i = index.valueAsNumber - 1;
          if (!points[i]) return;
          onVertex(i);
          vertex.replaceChildren();
          vector(vertex, 'Vertex ' + (i + 1), points[i], (o, j, n) => {
            setVertex(o, i, j, n);
            points[i][j] = n;
          });
        }
        index.oninput = show;
        panel.append(field('Vertex (1–' + points.length + ')', index), vertex);
        show();
      }
      if (object.kind === 'plane') scalar(panel, 'Grid density', 'grid', { min: 0, max: 24, step: 1 });
      if (object.kind !== 'plane') {
        panel.append(
          el(
            'div',
            { class: 's3-row' },
            button('Add vertex', () =>
              edit(
                (o) => {
                  const last = o.points.at(-1);
                  o.points.push([last[0] + 1, last[1], last[2]]);
                },
                true,
                true,
              ),
            ),
            button('Remove last', () => edit((o) => o.points.pop(), true, true), {
              disabled: object.points.length <= (object.kind === 'polygon' ? 3 : 2),
            }),
          ),
        );
      }
      break;
    }
    case 'surface': {
      const cfg = object.surface,
        spec = surfacePresets.find((s) => s.id === cfg.id);
      const family = el(
        'select',
        { 'aria-label': 'Surface family' },
        ...surfacePresets.map((p) => el('option', { value: p.id }, p.label)),
      );
      family.value = cfg.id;
      family.onchange = () =>
        edit(
          (o) => {
            const f = surfacePresets.find((s) => s.id === family.value);
            o.surface = surfaceDefaults(f.id);
            if (o.name === spec.label) o.name = f.label;
          },
          true,
          true,
        );
      panel.append(field('Surface family', family), el('output', { class: 's3-equation' }, spec.equation));
      if (cfg.id === 'custom-graph')
        panel.append(
          field(
            'Height z = f(x,y)',
            input('Height z = f(x,y)', cfg.expression, (o, v) => (o.surface.expression = v), 'text', {
              spellcheck: 'false',
            }),
          ),
        );
      const params = el('div', { class: 's3-pairs' });
      for (const c of spec.controls)
        params.append(
          field(
            c.label,
            input(c.label, cfg[c.key], (o, v) => (o.surface[c.key] = v), 'number', {
              min: c.min,
              max: c.max,
            }),
          ),
        );
      params.append(
        field(
          'Grid density',
          input('Grid density', cfg.grid, (o, v) => (o.surface.grid = v), 'number', {
            min: 3,
            max: 16,
            step: 1,
          }),
        ),
      );
      panel.append(params);
      break;
    }
    case 'implicit':
    case 'field': {
      if (object.kind === 'implicit') {
        text(panel, 'F(x,y,z)', 'expression');
        scalar(panel, 'Level F =', 'level');
      } else {
        for (const key of ['fx', 'fy', 'fz']) text(panel, 'F' + key[1] + '(x,y,z)', key);
      }
      vec('Domain minimum', 'min');
      vec('Domain maximum', 'max');
      const settings = el('div', { class: 's3-pairs' });
      if (object.kind === 'implicit') {
        scalar(settings, 'Volume samples', 'samples', { min: 6, max: 28, step: 1 });
        scalar(settings, 'Grid density', 'grid', { min: 2, max: 16, step: 1 });
      } else {
        scalar(settings, 'Field density', 'grid', { min: 2, max: 9, step: 1 });
        scalar(settings, 'Arrow length', 'factor', { min: 0.000001, max: 200 });
        const unit = el('input', {
          type: 'checkbox',
          checked: object.unit,
          'aria-label': 'Normalize vectors',
        });
        unit.onchange = () => edit((o) => (o.unit = unit.checked), true);
        settings.append(field('Normalize vectors', unit));
      }
      panel.append(settings);
      break;
    }
    case 'parametric':
    case 'curve': {
      const param = object.kind === 'curve' ? 't' : 'u,v';
      for (const k of ['x', 'y', 'z']) text(panel, k + '(' + param + ')', k);
      const params = el('div', { class: 's3-pairs' });
      const keys = object.kind === 'curve' ? ['tmin', 'tmax'] : ['umin', 'umax', 'vmin', 'vmax'];
      for (const key of keys) scalar(params, key[0] + ' ' + key.slice(1), key);
      scalar(params, 'Samples', 'samples', { min: 4, max: object.kind === 'curve' ? 2048 : 192, step: 1 });
      if (object.kind === 'parametric') scalar(params, 'Grid density', 'grid', { min: 2, max: 24, step: 1 });
      panel.append(params);
      break;
    }
  }
  const style = el('details', {}, el('summary', {}, 'Appearance'));
  const styles = el('div', { class: 's3-pairs' });
  styles.append(
    field(
      'Stroke',
      input('Stroke color', object.color, (o, v) => (o.color = v), 'color'),
    ),
  );
  scalar(styles, 'Line width', 'width', { min: 0, max: 40 });
  scalar(styles, 'Opacity', 'opacity', { min: 0, max: 1 });
  const dash = el('input', { type: 'checkbox', checked: object.dashed, 'aria-label': 'Dashed lines' });
  dash.onchange = () => edit((o) => (o.dashed = dash.checked), true);
  styles.append(field('Dashed', dash));
  if (
    ['plane', 'polygon', 'box', 'circle', 'implicit', 'parametric', 'surface', 'section'].includes(
      object.kind,
    )
  ) {
    const filled = el('input', { type: 'checkbox', checked: !!object.fill, 'aria-label': 'Fill faces' });
    filled.onchange = () => edit((o) => (o.fill = filled.checked ? o.color : null), true, true);
    styles.append(field('Fill faces', filled));
    if (object.fill) {
      styles.append(
        field(
          'Fill color',
          input('Fill color', object.fill, (o, v) => (o.fill = v), 'color'),
        ),
      );
      scalar(styles, 'Fill opacity', 'fillOpacity', { min: 0, max: 1 });
    }
  }
  style.append(styles);
  panel.append(style);
  if (!tool) {
    const transforms = el('details', {}, el('summary', {}, 'Transform'));
    for (const [key, label] of [
      ['origin', 'Translation'],
      ['rotation', 'Rotation (°)'],
      ['scale', 'Scale'],
    ])
      vector(transforms, label, object[key], (o, i, v) => (o[key][i] = v));
    panel.append(transforms);
  }
  return panel;
}

export function selectionInspector(objects, apply) {
  const panel = el('div', { class: 's3-fields' });
  const same = (key) => objects.every((o) => o[key] === objects[0][key]);
  const samples = el('div', { class: 's3-pairs' });
  const color = el('input', {
    type: 'color',
    value: objects[0].color,
    'aria-label': 'Selection stroke color',
  });
  color.onchange = () =>
    apply((o) => {
      o.color = color.value;
    });
  samples.append(field('Stroke', color));
  for (const [key, name, options] of [
    ['width', 'Line width', { min: 0, max: 40 }],
    ['opacity', 'Opacity', { min: 0, max: 1 }],
  ]) {
    const input = el('input', {
      type: 'number',
      step: 'any',
      ...options,
      value: same(key) ? objects[0][key] : '',
      placeholder: 'Mixed',
      'aria-label': 'Selection ' + name.toLowerCase(),
    });
    input.onchange = () => {
      if (input.reportValidity() && Number.isFinite(input.valueAsNumber))
        apply((o) => {
          o[key] = input.valueAsNumber;
        });
    };
    samples.append(field(name, input));
  }
  const dash = el('input', {
    type: 'checkbox',
    checked: same('dashed') && objects[0].dashed,
    'aria-label': 'Selection dashed lines',
  });
  dash.indeterminate = !same('dashed');
  dash.onchange = () =>
    apply((o) => {
      o.dashed = dash.checked;
    });
  samples.append(field('Dashed', dash));
  panel.append(el('h3', {}, 'Selection appearance'), samples);
  const movable = objects.filter((o) => !o.refs);
  if (movable.length) {
    const offset = el('div', { class: 's3-vector' });
    const inputs = ['x', 'y', 'z'].map((axis, i) => {
      const n = el('input', {
        type: 'number',
        step: 'any',
        value: 0,
        disabled: i === 2 && movable.every((o) => o.kind === 'inset'),
        'aria-label': 'Move selection ' + axis,
      });
      offset.append(el('label', {}, el('span', {}, axis), n));
      return n;
    });
    const group = el('fieldset', { class: 's3-coords' }, el('legend', {}, 'Translate by'), offset);
    panel.append(
      group,
      button('Move selection', () => {
        if (!inputs.every((i) => i.reportValidity() && Number.isFinite(i.valueAsNumber))) return;
        const delta = inputs.map((n) => n.valueAsNumber);
        apply((o) => {
          if (!o.refs) o.origin = o.origin.map((v, i) => (o.kind === 'inset' && i === 2 ? 0 : v + delta[i]));
        });
      }),
    );
  }
  return panel;
}
