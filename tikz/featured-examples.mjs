import { el } from './dom.mjs';

// Display order is shared by the start screen and the Featured collection.
export const featuredTitles = [
  'Hopf fibers',
  'Stereographic circles',
  'Logarithm helicoid',
  'Two rulings of a hyperboloid',
  'Saddle and level curves',
  'E8 Coxeter plane',
  'Integral Apollonian packing',
  'Möbius strip',
  'Ideal triangle tessellation',
  'Second barycentric subdivision',
  'Cayley conformal grid',
];
export const startCollections = {
  Featured: featuredTitles.slice(0, 3),
  '3D': ['Hopf fibers', 'Two rulings of a hyperboloid', 'Trefoil on a torus'],
  '3D + 2D': ['Stereographic circles', 'Logarithm helicoid', 'Saddle and level curves'],
  '2D': ['E8 Coxeter plane', 'Integral Apollonian packing', 'Cayley conformal grid'],
};

export const exampleKey = (title) =>
  title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll('×', 'x')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
export const examplePreviewName = (title) => exampleKey(title) + '.svg';

export function exampleArtwork(title) {
  return [
    el('img', {
      alt: '',
      src: new URL('./example-previews/' + examplePreviewName(title), import.meta.url).href,
      decoding: 'async',
    }),
    el('span', {}, title),
  ];
}
