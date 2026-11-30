import { maskTex } from './tex-import.mjs';

const files = [
  'quiver.sty',
  'tikzlibrarynfold.code.tex',
  'pgflibrarynfold.code.tex',
  'pgflibraryoffsetpath.code.tex',
  'pgflibrarybezieroffset.code.tex',
];
let bundled;
export function usesQuiver(source) {
  return /\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\]\s*)?\{[^{}]*\bquiver\b[^{}]*\}/.test(
    maskTex(source),
  );
}
export async function quiverFiles(source, assets = {}) {
  if (
    !usesQuiver(source) &&
    !Object.keys(assets).some(
      (name) => /\.(?:tex|sty|ltx)$/i.test(name) && usesQuiver(new TextDecoder().decode(assets[name])),
    )
  )
    return assets;
  bundled ??= Promise.all(
    files.map(async (name) => {
      const response = await fetch(new URL('./tex-engine/quiver/' + name, import.meta.url));
      if (!response.ok) throw new Error('Could not load the local Quiver TeX package.');
      return [name, new Uint8Array(await response.arrayBuffer())];
    }),
  )
    .then(Object.fromEntries)
    .catch((error) => {
      bundled = undefined;
      throw error;
    });
  return { ...(await bundled), ...assets };
}
