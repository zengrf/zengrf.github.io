import { el, button, field, numberField, choice } from './dom.mjs';
import { presetById, surfaceIdForShape } from './shape-presets.mjs';
import { bounds, translate } from './geometry.mjs';
import { resizeImage } from './picture-image.mjs';

export function drawInspector(root, doc, ids, api) {
  const selected = doc.objects.filter((obj) => ids.includes(obj.id)),
    one = selected.length === 1 ? selected[0] : null;
  const parts = [];
  const objectsOpen = root.querySelector('[data-object-list]')?.open ?? false;
  const section = (name, ...content) =>
    el('section', { class: 'ins-section' }, el('h3', {}, name), ...content);
  const actions = (pairs, options) =>
    el(
      'div',
      { class: 'field-actions' },
      ...pairs.map(([label, cmd]) => {
        const b = button(label, () => {
          api.clearPreview();
          api.act(cmd, options?.());
        });
        if (/^(align-|distribute-|space-|center-page)/.test(cmd)) {
          for (const event of ['focus', 'pointerenter'])
            b.addEventListener(event, () => api.preview(cmd, options?.()));
          for (const event of ['blur', 'pointerleave']) b.addEventListener(event, api.clearPreview);
        }
        return b;
      }),
    );
  function update(mutator, reason = 'Edit properties') {
    const objects = structuredClone(doc.objects);
    for (const o of objects) if (ids.includes(o.id)) mutator(o);
    api.change(objects, reason);
  }
  if (one?.constraint || one?.startRef || one?.endRef || one?.anchorRef) {
    const ref = (key) => doc.objects.find((o) => o.id === key);
    const links = [
      one.constraint?.a,
      one.constraint?.b,
      one.startRef?.id,
      one.endRef?.id,
      one.anchorRef?.id,
    ].filter(Boolean);
    parts.push(
      section(
        'Relationship',
        el(
          'p',
          {},
          one.unresolved
            ? 'Undefined for these inputs'
            : one.constraint?.type?.replaceAll('-', ' ') || 'Attached anchor',
        ),
        el(
          'div',
          { class: 'field-actions' },
          ...Array.from(new Set(links)).map((id) =>
            button(ref(id)?.name || ref(id)?.type || 'Parent', () => api.select([id])),
          ),
        ),
      ),
    );
  }
  if (one) {
    const preset = one.type === 'preset' && presetById(one.preset);
    const box = preset ? bounds(one) : one;
    const position = el('div', { class: 'fields' });
    for (const k of ['x', 'y'])
      position.append(
        numberField((preset ? 'Center ' : '') + k + ' (cm)', box[k], (value) =>
          update((o) => translate(o, { x: k === 'x' ? value - box.x : 0, y: k === 'y' ? value - box.y : 0 })),
        ),
      );
    parts.push(
      section(
        one.image?.file || one.name || preset?.label || one.type[0].toUpperCase() + one.type.slice(1),
        position,
      ),
    );
    const surfaceId = preset && surfaceIdForShape(preset.id);
    if (surfaceId)
      parts.push(button('Insert a plot of this surface…', () => api.act('insert-surface', { surfaceId })));
    const sizes = el('div', { class: 'fields' });
    if (preset) {
      for (const [label, axis, size] of [
        ['Width (cm)', 'x', 'width'],
        ['Height (cm)', 'y', 'height'],
      ]) {
        sizes.append(
          numberField(
            label,
            box[size],
            (value) =>
              update((o) => {
                o[axis] = box[axis] - value / 2;
                o[axis + '2'] = box[axis] + value / 2;
                if (preset.id === 'square') {
                  const other = axis === 'x' ? 'y' : 'x';
                  o[other] = box[other] - value / 2;
                  o[other + '2'] = box[other] + value / 2;
                }
              }),
            { min: 0.001 },
          ),
        );
      }
    } else
      for (const [key, label] of [
        ['r', 'Radius'],
        ['rx', 'Radius x'],
        ['ry', 'Radius y'],
        ['x2', 'End x'],
        ['y2', 'End y'],
        ['c1x', 'Control 1 x'],
        ['c1y', 'Control 1 y'],
        ['c2x', 'Control 2 x'],
        ['c2y', 'Control 2 y'],
      ]) {
        if (Number.isFinite(one[key]))
          sizes.append(
            numberField(
              label,
              one[key],
              (v) => update((o) => (o[key] = v)),
              key.startsWith('r') ? { min: 0.001 } : {},
            ),
          );
      }
    if (sizes.childNodes.length) parts.push(sizes);
    if (one.image) {
      parts.push(
        numberField('Image width (cm)', one.image.width, (v) => update((o) => resizeImage(o, v)), {
          min: 0.01,
        }),
      );
    } else parts.push(button(one.text ? 'Edit label' : 'Add label', () => api.edit(one.id)));
    if (['line', 'arrow', 'curve'].includes(one.type)) {
      if (one.text)
        parts.push(
          numberField('Label position', one.labelPos ?? 0.5, (v) => update((o) => (o.labelPos = v)), {
            min: 0,
            max: 1,
          }),
          button('Flip label side', () => update((o) => (o.labelSide = -(o.labelSide || 1)))),
        );
      parts.push(actions([['Reverse direction', 'reverse']]));
    }
  }
  const styled = selected.filter((o) => !o.image);
  if (styled.length) {
    const appearance = (fn) =>
      update((o) => {
        if (!o.image) fn(o);
      });
    const colorValue = (value) => (/^#[0-9a-f]{6}$/i.test(value || '') ? value : '#000000');
    const stroke = el('input', { type: 'color', value: colorValue(styled[0].stroke) }),
      fill = el('input', { type: 'color', value: colorValue(styled[0].fill) });
    stroke.onchange = () => appearance((o) => (o.stroke = stroke.value));
    fill.onchange = () => appearance((o) => (o.fill = fill.value));
    function colorField(name, input, key) {
      const control = field(name, input);
      const values = new Set(styled.map((o) => o[key] || (key === 'fill' ? 'none' : '#000000')));
      if (values.size > 1 || values.has('none')) {
        const description = values.size > 1 ? 'Mixed' : 'None';
        input.setAttribute('aria-description', description);
        const chip = el('span', { class: 'ins-color-state' });
        input.replaceWith(chip);
        chip.append(input, el('span', { 'aria-hidden': 'true' }, description));
      }
      return control;
    }
    const dash = el('input', { type: 'checkbox', checked: !!styled[0].dashed });
    dash.onchange = () => appearance((o) => (o.dashed = dash.checked));
    parts.push(
      section(
        'Appearance',
        el(
          'div',
          { class: 'fields' },
          colorField('Stroke', stroke, 'stroke'),
          colorField('Fill', fill, 'fill'),
        ),
        numberField('Line weight (pt)', styled[0].width ?? 0.4, (v) => appearance((o) => (o.width = v)), {
          min: 0.01,
          max: 60,
        }),
        el(
          'div',
          { class: 'field-actions' },
          field('Dashed', dash),
          button('Clear fill', () => appearance((o) => (o.fill = 'none'))),
        ),
      ),
    );
  }
  if (selected.length) {
    const align = el(
      'select',
      { 'aria-label': 'Align relative to' },
      ...['selection', 'key', 'page'].map((v, i) =>
        el('option', { value: v }, ['Selection', 'Last selected object', 'Page'][i]),
      ),
    );
    align.value = root.dataset.alignReference || 'selection';
    align.onchange = () => {
      root.dataset.alignReference = align.value;
      api.markKey(align.value === 'key');
    };
    parts.push(
      section(
        'Layout',
        field('Relative to', align),
        actions(
          [
            ['Left', 'align-left'],
            ['Centers ↔', 'align-center-x'],
            ['Right', 'align-right'],
            ['Top', 'align-top'],
            ['Centers ↕', 'align-center-y'],
            ['Bottom', 'align-bottom'],
          ],
          () => ({ reference: align.value }),
        ),
        actions([['Center on page', 'center-page']]),
        ...(selected.length > 2
          ? [
              actions([
                ['Equal gaps ↔', 'space-x'],
                ['Equal gaps ↕', 'space-y'],
                ['Equal centers ↔', 'distribute-x'],
                ['Equal centers ↕', 'distribute-y'],
              ]),
            ]
          : []),
      ),
    );
    if (selected.length === 2) {
      const ops = [
        ['Intersections', 'intersections'],
        ['Keep x aligned', 'keep-aligned-x'],
        ['Keep y aligned', 'keep-aligned-y'],
      ];
      if (selected.every((o) => o.type === 'circle'))
        ops.unshift(['Common tangents', 'common-tangents'], ['Keep tangent', 'keep-tangent']);
      parts.push(section('Construction', actions(ops)));
    }
    parts.push(
      section(
        'Selection',
        actions([
          ['Duplicate', 'duplicate'],
          ['Detach', 'detach'],
          ['Delete', 'delete'],
        ]),
      ),
    );
  }
  if (!selected.length) {
    parts.push(
      section(
        'Insert',
        actions([
          ['Commutative diagram', 'insert-diagram'],
          ['Shape…', 'shapes'],
          ['Existing figure…', 'insert-figure'],
          ['Example…', 'insert-example'],
          ['Plot', 'insert-plot'],
          ['Surface plot…', 'insert-surface'],
        ]),
      ),
    );
  }
  if (doc.objects.length) {
    const list = el(
      'details',
      { class: 'object-list', 'data-object-list': '' },
      el('summary', {}, 'Objects (' + doc.objects.length + ')'),
    );
    list.open = objectsOpen;
    for (const [i, o] of doc.objects.entries())
      list.append(
        button(
          (o.image?.file || o.name || o.text || presetById(o.preset)?.label || o.type) + ' · ' + (i + 1),
          () => api.select([o.id]),
          {
            'aria-pressed': String(ids.includes(o.id)),
          },
        ),
      );
    parts.push(list);
  }
  root.replaceChildren(...parts);
}
