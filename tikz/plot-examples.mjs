import { newAxis, writePlot } from './plot-model.mjs';

export function familyExample() {
  const axis = newAxis({
    name: 'Real elliptic curve',
    config: {
      xmin: -2.25,
      xmax: 2.25,
      ymin: -2.5,
      ymax: 2.5,
      equal: true,
      width: 8.5,
      height: 8.5,
      xlabel: '$x$',
      ylabel: '$y$',
    },
    parameters: [
      { name: 'a', value: -1, min: -3, max: 2, step: 0.1 },
      { name: 'b', value: 0, min: -2, max: 2, step: 0.1 },
    ],
    curves: [
      {
        id: 'elliptic',
        kind: 'implicit',
        expression: 'y^2-x^3-a*x-b',
        label: '$y^2=x^3+ax+b$',
        color: 'teal',
      },
    ],
  });
  return writePlot('', { axes: [axis] });
}
export function cuspExample() {
  const anchor = { mode: 't', curveId: 'cusp', t: '1', value: '1' };
  const axis = newAxis({
    name: 'Cuspidal cubic',
    config: {
      xmin: -0.5,
      xmax: 2.4,
      ymin: -2.5,
      ymax: 2.8,
      equal: true,
      width: 8.5,
      height: 8,
      xlabel: '$x$',
      ylabel: '$y$',
    },
    curves: [
      {
        id: 'cusp',
        kind: 'parametric',
        xExpression: 't^2',
        yExpression: 't^3',
        domain: [-1.5, 1.5],
        angleUnit: 'rad',
        color: 'teal',
      },
    ],
    marks: [
      { id: 'tangent', kind: 'tangent', anchor, color: 'brown' },
      { id: 'p', kind: 'point', anchor, text: '$P$', dxPt: 4, dyPt: 4 },
    ],
  });
  return writePlot('', { axes: [axis] });
}
