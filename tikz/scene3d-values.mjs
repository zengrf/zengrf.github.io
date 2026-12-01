export function number(v, key, limit = 10000, min = -limit, integer = false) {
  if (
    (typeof v !== 'number' && (typeof v !== 'string' || !v.trim())) ||
    !Number.isFinite(+v) ||
    +v < min ||
    +v > limit ||
    (integer && !Number.isInteger(+v))
  )
    throw new Error('Invalid ' + key + ' (expected ' + min + ' to ' + limit + ').');
  return +v;
}
export function text(value, label, limit) {
  if (typeof value !== 'string' || value.length > limit) throw new Error('Invalid ' + label + '.');
  return value;
}
export function vector(value, key, limit = 10000) {
  if (!Array.isArray(value) || value.length !== 3) throw new Error(key + ' requires three coordinates.');
  return value.map((x) => number(x, key, limit));
}
export function hex(value) {
  if (typeof value !== 'string' || !/^#[a-f\d]{6}$/i.test(value))
    throw new Error('Choose a six-digit RGB color.');
  return value.toLowerCase();
}
