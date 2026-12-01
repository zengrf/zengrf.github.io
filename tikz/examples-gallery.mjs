import { button, el, modal } from './dom.mjs';
import { geometryExample, nodalCubicExample, plotExample, squareExample } from './specialists.mjs';
import { diagramExamples } from './diagram-examples.mjs';

export const studioExamples = [
  ['Tangent circles', geometryExample],
  ['Commutative square', squareExample],
  ...diagramExamples,
  ['Parabola', plotExample],
  ['Nodal cubic', nodalCubicExample],
  ['Elliptic curve family', async () => (await import('./plot-examples.mjs')).familyExample()],
  ['Cusp and tangent', async () => (await import('./plot-examples.mjs')).cuspExample()],
];
export const examplePreviewName = (title) => title.toLowerCase().replaceAll(' ', '-') + '.svg';

export function openExamples(samples, onOpen) {
  const gallery = el('div', { class: 'example-grid' });
  const alert = el('p', { role: 'alert', hidden: true });
  const dialog = modal('Examples', el('div', { class: 'example-body' }, gallery, alert), { wide: true });
  dialog.classList.add('examples-gallery');
  let opening = false;
  let switchingDocument = false;
  const close = dialog.querySelector('.dialog-head button');
  dialog.addEventListener('cancel', (event) => {
    if (switchingDocument) event.preventDefault();
  });
  for (const [title, source] of samples) {
    const card = button('', async () => {
      if (opening) return;
      opening = true;
      gallery.setAttribute('aria-busy', 'true');
      alert.hidden = true;
      try {
        const text = typeof source === 'function' ? await source() : source;
        if (!dialog.open) return;
        switchingDocument = true;
        close.disabled = true;
        if ((await onOpen(title, text)) === false) return;
        if (dialog.open) dialog.close('opened');
      } catch (error) {
        alert.textContent = error.message || String(error);
        alert.hidden = false;
      } finally {
        opening = false;
        switchingDocument = false;
        close.disabled = false;
        gallery.removeAttribute('aria-busy');
      }
    });
    const picture = el('img', {
      alt: '',
      src: new URL('./example-previews/' + examplePreviewName(title), import.meta.url).href,
      decoding: 'async',
    });
    card.append(picture, el('span', {}, title));
    gallery.append(card);
  }
  return dialog;
}
