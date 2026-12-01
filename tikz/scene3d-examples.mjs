import { sceneDefaults, objectDefaults } from './scene3d-model.mjs';
import { sceneTeX } from './scene3d-tex.mjs';

// Stable identifiers make the same example yield identical editable source.
const object = (kind, id, name, values = {}, preset) => ({
  ...objectDefaults(kind, preset),
  id,
  name,
  ...values,
});
const surface = (preset, id, name, dimensions, style = {}) => {
  const o = object('surface', id, name, style, preset);
  Object.assign(o.surface, dimensions);
  return o;
};
export function obliqueSection() {
  const e = surface(
    'ellipsoid',
    'E',
    'Ellipsoid',
    { a: 2.4, b: 1.65, c: 1.85, grid: 6 },
    { color: '#376873' },
  );
  const p = object('plane', 'H', 'Cutting plane', {
    points: [
      [-2.7, -2.1, -0.95],
      [2.7, -2.1, 1.21],
      [2.7, 2.1, 1.21],
      [-2.7, 2.1, -0.95],
    ],
    grid: 3,
    color: '#967856',
    fill: '#d3bc92',
    fillOpacity: 0.16,
    width: 0.6,
  });
  const section = object('section', 'C', 'Plane section', {
    refs: { ellipsoid: 'E', plane: 'H' },
    width: 2.5,
    color: '#a83f37',
  });
  return { ...sceneDefaults(), axes: false, azimuth: 136, elevation: 19, objects: [p, e, section] };
}
export function torusKnot() {
  const mesh = surface(
    'torus',
    'T',
    'Ambient torus',
    { a: 1.9, b: 0.65, c: 0.65, grid: 5 },
    { color: '#65979b', opacity: 0.66, width: 0.8 },
  );
  const knot = object('curve', 'K', '(2,3) torus knot', {
    x: '(1.9+0.65*cos(3*t))*cos(2*t)',
    y: '(1.9+0.65*cos(3*t))*sin(2*t)',
    z: '0.65*sin(3*t)',
    tmin: 0,
    tmax: 2 * Math.PI,
    samples: 240,
    width: 2.65,
    color: '#923d31',
  });
  return {
    ...sceneDefaults(),
    azimuth: -66,
    elevation: 43,
    occlusion: 'dashed',
    axes: false,
    objects: [mesh, knot],
  };
}
export function frenetFrame() {
  // r(t)=(cos t,sin t,0.38t). T,N,B form a right-handed orthonormal frame.
  const t = 0.85,
    c = Math.cos(t),
    s = Math.sin(t),
    h = 0.38,
    n = Math.hypot(1, h),
    a = [c, s, h * t];
  const objects = [
    object('curve', 'h', 'Circular helix', {
      x: 'cos(t)',
      y: 'sin(t)',
      z: '0.38*t',
      tmin: -4.5,
      tmax: 5.5,
      samples: 160,
      width: 1.8,
    }),
  ];
  const vectors = [
    ['T', [-s / n, c / n, h / n], '#9d432c'],
    ['N', [-c, -s, 0], '#64783d'],
    ['B', [(h * s) / n, (-h * c) / n, 1 / n], '#504d88'],
  ];
  for (const [label, d, color] of vectors) {
    const b = a.map((q, i) => q + 1.3 * d[i]);
    objects.push(
      object('vector', 'v' + label, label, { a, b, color, width: 2 }),
      object('label', 'l' + label, label + ' label', {
        at: a.map((q, i) => q + 1.52 * d[i]),
        text: '\\mathbf{' + label + '}',
        color,
      }),
    );
  }
  objects.push(object('point', 'P', 'Frame origin', { at: a, text: '', color: '#493c31' }));
  return { ...sceneDefaults(), azimuth: 32, elevation: 24, objects };
}
export function helicalField() {
  const field = object('field', 'F', 'Vector field', {
    fx: '-y',
    fy: 'x',
    fz: '0.25',
    min: [-1.5, -1.5, -1],
    max: [1.5, 1.5, 1],
    grid: 3,
    factor: 0.42,
    color: '#467b7b',
    width: 0.85,
  });
  const trajectory = object('curve', 'gamma', 'Integral curve', {
    x: 'cos(t)',
    y: 'sin(t)',
    z: '0.25*t',
    tmin: -5,
    tmax: 5,
    samples: 150,
    color: '#a44932',
    width: 2.2,
  });
  return { ...sceneDefaults(), axes: false, azimuth: 36, elevation: 24, objects: [field, trajectory] };
}
export const sceneExamples = [
  [
    'Helical vector field',
    helicalField,
    'Vector calculus',
    'flow integral curve ordinary differential equation trajectory vector field',
  ],
  [
    'Oblique ellipsoid section',
    obliqueSection,
    'Analytic geometry',
    'affine quadric cutting plane intersection ellipse construction',
  ],
  ['Trefoil on a torus', torusKnot, 'Topology', 'knot parametric curve on torus winding'],
  [
    'Frenet frame of a helix',
    frenetFrame,
    'Differential geometry',
    'tangent normal binormal orthonormal moving frame curve',
  ],
].map(([title, build, subject, keywords]) => [
  title,
  () => sceneTeX(build()),
  '3D scenes',
  subject,
  keywords,
]);
