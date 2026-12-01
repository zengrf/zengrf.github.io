import { button, el, modal } from './dom.mjs';
import { geometryExample, nodalCubicExample, plotExample, squareExample } from './specialists.mjs';
import { diagramExamples } from './diagram-examples.mjs';
import { exampleArtwork, exampleKey, featuredTitles } from './featured-examples.mjs';
export { exampleKey, examplePreviewName } from './featured-examples.mjs';
import { clebschExample } from './clebsch-example.mjs';
import { kummerExample } from './kummer-example.mjs';
import { dualityExamples } from './duality-examples.mjs';
import { clusterMcKayExamples } from './cluster-mckay-examples.mjs';
import { spatialExamples } from './spatial-examples.mjs';
import { sceneExamples } from './scene3d-examples.mjs';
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
  ...[clebschExample, kummerExample, ...dualityExamples].map((sample) => [
    ...sample,
    ['Advanced', 'Algebraic geometry'],
  ]),
  ...clusterMcKayExamples,
  ...spatialExamples,
  ...sceneExamples,
  ...surfaces.map(([title, id]) => [
    title,
    () => surfaceTeX(surfaceDefaults(id)),
    'Surface plots',
    'Geometry and topology',
    'surface quadric mesh wireframe 3D ' + id,
  ]),
];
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
    ...[
      'All examples',
      'Featured',
      'Algebraic geometry',
      'Advanced',
      '3D scenes',
      '3D + 2D',
      'Surface plots',
      'Starter',
    ].map((v) => el('option', { value: v }, v)),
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
  const byTitle = new Map(samples.map((sample) => [sample[0], sample]));
  const featured = featuredTitles.map((title) => byTitle.get(title)).filter(Boolean);
  const others = samples.filter((sample) => !featuredTitles.includes(sample[0]));
  const firstHeading = el('h3', {}, 'Featured');
  const otherHeading = el('h3', {}, 'More examples');
  const cards = [...featured, ...others].map((sample) => {
    const [title, , group, subject, keywords, tags = []] = sample;
    const isFeatured = featuredTitles.includes(title);
    if (sample === featured[0]) gallery.append(firstHeading);
    if (sample === others[0]) gallery.append(otherHeading);
    const card = button('', () => open(sample), {
      title: subject,
      class: isFeatured ? 'featured-example' : '',
    });
    card.append(...exampleArtwork(title, true));
    gallery.append(card);
    return {
      card,
      isFeatured,
      collections: new Set([group, subject, ...tags]),
      key: exampleKey([title, group, subject, keywords || '', ...tags].join(' ')),
    };
  });
  function update() {
    const terms = exampleKey(search.value).split('-').filter(Boolean);
    let count = 0;
    const grouped = !terms.length && filter.value === 'All examples' && featured.length && others.length;
    firstHeading.hidden = otherHeading.hidden = !grouped;
    for (const { card, collections, isFeatured, key } of cards) {
      card.hidden =
        (filter.value === 'Featured'
          ? !isFeatured
          : filter.value !== 'All examples' && !collections.has(filter.value)) ||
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
