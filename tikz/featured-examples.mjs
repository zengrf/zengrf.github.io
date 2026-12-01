import { el } from './dom.mjs';

// Display order is shared by the start screen and the Featured collection.
const clebsch = 'The 27 lines on the Clebsch cubic';
const kummer = 'Kummer quartic and its tropes';
const tropical = 'Tropical quartic and its Newton subdivision';
const elliptic = 'Elliptic quartic and its discriminant';
const mckay = 'Hurwitz units and the McKay correspondence';
const clusters = 'Grassmannian cluster mutations';

export const featuredTitles = [
  clebsch,
  tropical,
  mckay,
  kummer,
  elliptic,
  clusters,
  'E8 Coxeter plane',
  'Hopf fibers',
  'Integral Apollonian packing',
];
export const startCollections = {
  Featured: featuredTitles.slice(0, 3),
  'Algebraic geometry': [clebsch, kummer, elliptic],
  '3D': [clebsch, 'Hopf fibers', 'Two rulings of a hyperboloid'],
  '3D + 2D': [tropical, mckay, clusters],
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

export function exampleArtwork(title, lazy = false) {
  return [
    el('img', {
      alt: '',
      src: new URL('./example-previews/' + examplePreviewName(title), import.meta.url).href,
      decoding: 'async',
      loading: lazy ? 'lazy' : 'eager',
    }),
    el('span', {}, title),
  ];
}
