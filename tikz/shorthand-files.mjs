import { expandTeXFragment, expandTeXShorthands, shorthandIncludes } from './math-shorthand.mjs';

export const isTeXInput = (name) => /\.(?:tex|tikz|pgf|ltx|latex)$/i.test(name);
const decoded = new WeakMap();
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
function fileData(bytes) {
  let data = decoded.get(bytes);
  if (!data) {
    let text;
    try {
      text = decoder.decode(bytes);
    } catch {
      // TeX projects may use a legacy encoding. Preserve such inputs as bytes.
    }
    data = { text, byMode: new Map() };
    decoded.set(bytes, data);
  }
  return data;
}
export function fileContexts(main, assets) {
  const modes = new Map();
  if (!Object.keys(assets).some(isTeXInput)) return modes;
  function visit(source, mode) {
    if (!source || !/\\(?:input|include|subfile)\b/.test(source)) return;
    for (const ref of shorthandIncludes(source, mode)) {
      const path = ref.name.replace(/^\.\//, '');
      const name = [path, path + '.tex'].find((key) => isTeXInput(key) && Object.hasOwn(assets, key));
      if (!name) continue;
      const contexts = modes.get(name) || new Set();
      if (contexts.has(ref.mode)) continue;
      contexts.add(ref.mode);
      modes.set(name, contexts);
      visit(fileData(assets[name]).text, ref.mode);
    }
  }
  visit(main, 'tex');
  return modes;
}
export function shorthandFileMode(contexts) {
  if (!contexts) return 'tex';
  const math = contexts.has('diagram') || contexts.has('math');
  if (math && [...contexts].some((c) => c !== 'diagram' && c !== 'math')) return 'shared';
  if (math) return contexts.has('diagram') ? 'diagram' : 'math';
  if (contexts.has('label')) return 'label';
  return contexts.has('picture') ? 'picture' : 'tex';
}
export function expandInFile(text, mode) {
  return mode === 'tex' ? expandTeXShorthands(text) : expandTeXFragment(text, mode);
}
export function expandTeXAssets(assets, main = '') {
  const contexts = fileContexts(main, assets);
  let result = assets;
  for (const [name, bytes] of Object.entries(assets)) {
    if (!isTeXInput(name)) continue;
    const data = fileData(bytes);
    if (data.text === undefined) continue;
    const mode = shorthandFileMode(contexts.get(name));
    let next = data.byMode.get(mode);
    if (!next) {
      const expanded = expandInFile(data.text, mode);
      next = expanded === data.text ? bytes : encoder.encode(expanded);
      data.byMode.set(mode, next);
    }
    if (next === bytes) continue;
    if (result === assets) result = { ...assets };
    result[name] = next;
  }
  return result;
}
