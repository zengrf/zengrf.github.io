import { button, el, modal } from './dom.mjs';
import { geometryExample, nodalCubicExample, plotExample, squareExample } from './specialists.mjs';
import { diagramExamples } from './diagram-examples.mjs';
import { advancedExamples } from './advanced-examples.mjs';
import { surfaceDefaults, surfaceTeX } from './surface-model.mjs';

const basics = [
  ['Tangent circles', geometryExample, 'Euclidean geometry'],
  ['Commutative square', squareExample, 'Category theory'],
  ...diagramExamples.map(([title, source]) => [title, source, 'Category theory']),
  ['Parabola', plotExample, 'Plane curves'],
  ['Nodal cubic', nodalCubicExample, 'Algebraic geometry'],
  [
    'Elliptic curve family',
    async () => (await import('./plot-examples.mjs')).familyExample(),
    'Algebraic geometry',
  ],
  ['Cusp and tangent', async () => (await import('./plot-examples.mjs')).cuspExample(), 'Plane curves'],
];
const surfaces = [
  ['Hyperboloid of one sheet', 'one-sheet-hyperboloid'],
  ['Hyperbolic paraboloid', 'hyperbolic-paraboloid'],
  ['Möbius strip', 'mobius'],
];
export const studioExamples = [
  ...basics.map(([title, source, subject]) => [title, source, 'Starter', subject]),
  ...advancedExamples.map(([title, source, subject, keywords]) => [
    title,
    source,
    'Advanced',
    subject,
    keywords,
  ]),
  ...surfaces.map(([title, id]) => [
    title,
    () => surfaceTeX(surfaceDefaults(id)),
    'Surface plots',
    'Geometry and topology',
    'surface quadric mesh wireframe 3D ' + id,
  ]),
];
export const exampleKey = (title) =>
  title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll('×', 'x')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
export const examplePreviewName = (title) => exampleKey(title) + '.svg';
export async function exampleDocumentSource(sample) {
  return typeof sample[1] === 'function' ? await sample[1]() : sample[1];
}
export function openExamples(samples, onOpen, { collection = 'All examples', insert = false } = {}) {
  const gallery = el('div', { class: 'example-grid' });
  const alert = el('p', { role: 'alert', hidden: true });
  const search = el('input', {
    type: 'search',
    placeholder: 'Search examples',
    'aria-label': 'Search examples',
    autocomplete: 'off',
  });
  const filter = el(
    'select',
    { 'aria-label': 'Example collection' },
    ...['All examples', 'Advanced', 'Surface plots', 'Starter'].map((v) => el('option', { value: v }, v)),
  );
  filter.value = collection;
  const empty = el('p', { hidden: true, role: 'status' }, 'No matching examples.');
  const body = el(
    'div',
    { class: 'example-body' },
    el('div', { class: 'example-filters' }, search, filter),
    gallery,
    empty,
    alert,
  );
  const dialog = modal(insert ? 'Insert example' : 'Examples', body, { wide: true });
  dialog.classList.add('examples-gallery');
  let opening = false,
    switching = false;
  const close = dialog.querySelector('.dialog-head button');
  dialog.addEventListener('cancel', (event) => {
    if (switching) event.preventDefault();
  });
  async function open(sample) {
    if (opening) return;
    opening = true;
    gallery.setAttribute('aria-busy', 'true');
    alert.hidden = true;
    try {
      const source = await exampleDocumentSource(sample);
      if (!dialog.open) return;
      switching = true;
      close.disabled = true;
      if ((await onOpen(sample[0], source)) !== false && dialog.open) dialog.close('opened');
    } catch (error) {
      alert.textContent = error.message || String(error);
      alert.hidden = false;
    } finally {
      opening = false;
      switching = false;
      close.disabled = false;
      gallery.removeAttribute('aria-busy');
    }
  }
  const cards = samples.map((sample) => {
    const [title, , group, subject, keywords] = sample;
    const card = button('', () => open(sample), { title: subject });
    card.append(
      el('img', {
        alt: '',
        src: new URL('./example-previews/' + examplePreviewName(title), import.meta.url).href,
        decoding: 'async',
      }),
      el('span', {}, title),
    );
    gallery.append(card);
    return { card, group, key: exampleKey([title, group, subject, keywords || ''].join(' ')) };
  });
  function update() {
    const terms = exampleKey(search.value).split('-').filter(Boolean);
    let count = 0;
    for (const { card, group, key } of cards) {
      card.hidden =
        (filter.value !== 'All examples' && group !== filter.value) ||
        !terms.every((term) => key.includes(term));
      if (!card.hidden) count++;
    }
    empty.hidden = count !== 0;
    body.scrollTop = 0;
  }
  search.oninput = filter.onchange = update;
  search.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      cards.find(({ card }) => !card.hidden)?.card.click();
    }
  };
  update();
  return dialog;
}
