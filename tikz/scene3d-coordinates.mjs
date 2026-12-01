// All public coordinates are Cartesian triples. Euler angles are in degrees:
// scale about the object's local origin, rotate around X, then Y, then Z,
// and finally translate into the scene.
const rad = Math.PI / 180;
export const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross3 = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (v) => {
  const length = Math.hypot(...v);
  return v.map((x) => x / length);
};
const basisVectors = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];
const zeros = [0, 0, 0],
  ones = [1, 1, 1];

export function objectTransform(object) {
  const scale = object.scale ?? ones,
    origin = object.origin ?? zeros;
  const [a, b, c] = (object.rotation ?? zeros).map((deg) => deg * rad);
  const sa = Math.sin(a),
    ca = Math.cos(a),
    sb = Math.sin(b),
    cb = Math.cos(b),
    sc = Math.sin(c),
    cc = Math.cos(c);
  const rows = [
    [cc * cb, cc * sb * sa - sc * ca, cc * sb * ca + sc * sa],
    [sc * cb, sc * sb * sa + cc * ca, sc * sb * ca - cc * sa],
    [-sb, cb * sa, cb * ca],
  ];
  const forward = (v) => {
    const scaled = v.map((x, i) => x * scale[i]);
    return rows.map((r, i) => dot3(r, scaled) + origin[i]);
  };
  const inverseDirection = (v) =>
    scale.map((s, i) => (v[0] * rows[0][i] + v[1] * rows[1][i] + v[2] * rows[2][i]) / s);
  return { forward, inverseDirection, inverse: (v) => inverseDirection(v.map((x, i) => x - origin[i])) };
}
export const worldPoint = (object, point) => objectTransform(object).forward(point);
export const localPoint = (object, point) => objectTransform(object).inverse(point);

function orthogonalRows(azimuth, elevation) {
  const a = azimuth * rad,
    e = elevation * rad,
    ca = Math.cos(a),
    sa = Math.sin(a),
    ce = Math.cos(e),
    se = Math.sin(e);
  return [
    [-sa, ca, 0],
    [-ca * se, -sa * se, ce],
    [ca * ce, sa * ce, se],
  ];
}
export function sceneCamera(scene) {
  const rows = orthogonalRows(scene.azimuth ?? 38, scene.elevation ?? 23);
  let screen = rows.slice(0, 2);
  if (scene.camera?.basis) {
    // Change the direction of an imported camera while retaining its original
    // scale, shear and in-plane rotation. At the stored angles B is exact.
    const ref = orthogonalRows(scene.camera.azimuth ?? 38, scene.camera.elevation ?? 23);
    screen = [0, 1].map((k) => {
      const imported = scene.camera.basis.map((axis) => axis[k]);
      const weights = ref.map((row) => dot3(row, imported));
      return [0, 1, 2].map((j) => rows.reduce((sum, row, i) => sum + weights[i] * row[j], 0));
    });
  }
  const toward = unit(cross3(...screen));
  const project = (point) => [dot3(screen[0], point), dot3(screen[1], point), dot3(toward, point)];
  return { screen, toward, project, basis: basisVectors.map((v) => project(v).slice(0, 2)) };
}
export const project3D = (scene, point) => sceneCamera(scene).project(point);
export function unproject3D(scene, point, plane = 'xy', offset = 0) {
  const coords = { xy: [0, 1, 2], xz: [0, 2, 1], yz: [1, 2, 0] }[plane];
  if (!coords || !Number.isFinite(offset) || !point.every(Number.isFinite)) return null;
  const [i, j, k] = coords,
    [a, b] = sceneCamera(scene).screen;
  const det = a[i] * b[j] - a[j] * b[i];
  if (Math.abs(det) <= 1e-9 * Math.hypot(...a) * Math.hypot(...b)) return null;
  const x = point[0] - a[k] * offset,
    y = point[1] - b[k] * offset;
  const out = [0, 0, 0];
  out[i] = (x * b[j] - a[j] * y) / det;
  out[j] = (a[i] * y - x * b[i]) / det;
  out[k] = offset;
  return out;
}

// World projection units to printed centimetres. Explicit widths act on
// geometry; TeX line weights and type sizes keep their physical dimensions.
export function scenePrintScale(scene, bounds) {
  const width = Math.max(0.001, bounds.right - bounds.left);
  if (scene.printWidth != null) return scene.printWidth / width;
  return scene.camera ? 1 : Math.min(1, 8 / Math.max(1, width, bounds.top - bounds.bottom));
}
