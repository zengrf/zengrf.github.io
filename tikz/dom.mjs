export function el(tag, attributes = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (value === undefined || value === null) continue;
    if (key === 'class') element.className = value;
    else if (key.startsWith('on') && typeof value === 'function')
      element.addEventListener(key.slice(2), value);
    else if (key === 'readonly') element.readOnly = Boolean(value);
    else if (['checked', 'disabled', 'selected', 'hidden', 'value', 'type'].includes(key))
      element[key] = value;
    else element.setAttribute(key, String(value));
  }
  element.append(...children.filter((x) => x != null));
  return element;
}
export const button = (label, handler, attributes = {}) =>
  el('button', { type: 'button', onclick: handler, ...attributes }, label);
export const field = (label, control) => el('label', { class: 'field' }, el('span', {}, label), control);
export function modal(title, content, { accept, action = 'Apply', wide = false } = {}) {
  const box = el('dialog', { class: 'studio-dialog custom-dialog' + (wide ? ' wide' : ''), 'aria-label': title });
  const close = () => box.close();
  box.append(
    el(
      'header',
      { class: 'dialog-head' },
      el('h2', {}, title),
      button('Close', close, { 'aria-label': 'Close dialog' }),
    ),
    content,
  );
  if (accept) {
    box.append(
      el(
        'footer',
        { class: 'dialog-foot' },
        button('Cancel', close),
        button(
          action,
          async (e) => {
            const b = e.currentTarget;
            b.disabled = true;
            try {
              if ((await accept()) !== false) close();
            } catch (err) {
              let warning = box.querySelector('[data-error]');
              if (!warning) {
                warning = el('p', { 'data-error': '', role: 'alert' });
                box.append(warning);
              }
              warning.textContent = err.message;
            } finally {
              b.disabled = false;
            }
          },
          { class: 'primary' },
        ),
      ),
    );
  }
  box.addEventListener('close', () => box.remove(), { once: true });
  document.body.append(box);
  box.showModal();
  return box;
}
export function numberField(label, value, onChange, options = {}) {
  const input = el('input', {
    type: 'number',
    step: 'any',
    value: Number.isFinite(value) ? String(+value.toFixed(5)) : '',
    ...options,
  });
  input.addEventListener('change', () => {
    if (input.value !== '' && input.reportValidity() && Number.isFinite(input.valueAsNumber))
      onChange(input.valueAsNumber);
  });
  return field(label, input);
}
export function choice(label, options, value, onChange) {
  const select = el(
    'select',
    {},
    ...options.map(([v, n]) => el('option', { value: v, selected: v === value }, n)),
  );
  select.onchange = () => onChange(select.value);
  return field(label, select);
}
