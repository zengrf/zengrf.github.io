import { button, el, field, modal } from './dom.mjs';
import { createGridLayer, defaultGrid, gridLimits, gridShapes, visibleGrid } from './grid.mjs';

export function editGrid(initial, scale, preview, commit, restore) {
  const shape = el(
    'select',
    {},
    ...Object.entries(gridShapes).map(([value, label]) => el('option', { value }, label)),
  );
  const enabled = el('input', { type: 'checkbox' });
  function numeric(key) {
    const [min, max] = gridLimits[key];
    return el('input', { type: 'number', inputmode: 'decimal', min, max, step: 'any', required: '' });
  }
  const spacing = numeric('spacingMm'),
    weight = numeric('weightPx');
  const opacity = el('input', {
    type: 'range',
    min: gridLimits.opacity[0],
    max: gridLimits.opacity[1],
    step: 1,
    'aria-label': 'Opacity',
  });
  const level = el('output', { 'aria-hidden': 'true' });
  const sizeLabel = field('Cell side (mm)', spacing),
    weightLabel = field('Line weight (px)', weight);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('aria-hidden', 'true');
  const paint = createGridLayer(svg, 'grid-sample-pattern');
  const notice = el('small', { role: 'status', class: 'grid-note' });
  const body = el(
    'div',
    { class: 'workspace-form grid-form' },
    svg,
    field('Pattern', shape),
    el('div', { class: 'fields' }, sizeLabel, weightLabel),
    el('div', { class: 'grid-opacity' }, field('Opacity', opacity), level),
    field('Show grid', enabled),
    notice,
    button('Restore defaults', () => {
      populate(defaultGrid);
      refresh();
    }),
  );
  const values = () => ({
    enabled: enabled.checked,
    shape: shape.value,
    spacingMm: spacing.valueAsNumber,
    weightPx: weight.valueAsNumber,
    opacity: opacity.valueAsNumber,
  });
  function populate(grid) {
    shape.value = grid.shape;
    enabled.checked = grid.enabled;
    spacing.value = grid.spacingMm;
    weight.value = grid.weightPx;
    opacity.value = grid.opacity;
  }
  function refresh() {
    sizeLabel.firstChild.textContent = shape.value === 'dots' ? 'Dot spacing (mm)' : 'Cell side (mm)';
    weightLabel.firstChild.textContent = shape.value === 'dots' ? 'Dot radius (px)' : 'Line weight (px)';
    level.textContent = opacity.value + '%';
    opacity.setAttribute('aria-valuetext', level.textContent);
    if (!spacing.validity.valid || !weight.validity.valid) return;
    const next = values();
    preview(next);
    paint(next, scale, svg.clientWidth / 2, svg.clientHeight / 2, svg.clientWidth, svg.clientHeight);
    notice.textContent =
      next.enabled && !visibleGrid(next, scale)
        ? 'Zoom in to see this spacing.'
        : 'Drafting guides stay with this project.';
  }
  populate(initial);
  const dialog = modal('Grid settings', body, {
    accept: () => {
      if (!spacing.reportValidity() || !weight.reportValidity()) return false;
      commit(values());
    },
  });
  body.addEventListener('input', refresh);
  body.addEventListener('change', refresh);
  const observer = new ResizeObserver(refresh);
  observer.observe(svg);
  dialog.addEventListener(
    'close',
    () => {
      observer.disconnect();
      restore();
    },
    { once: true },
  );
  refresh();
}
