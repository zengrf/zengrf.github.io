import { embeddedBitmap } from './compiler-raster.mjs';
import { expandTeXAssets } from './shorthand-files.mjs';
import { prepareTeX } from './tex-import.mjs';

let worker,
  active,
  sequence = 0;
const cached = new Map();
const svgNS = 'http://www.w3.org/2000/svg';
// TeX specials may contain foreign markup. Export only static drawing elements,
// internal fragment references and their presentation attributes.
function staticSvg(source, assets) {
  const document = new DOMParser().parseFromString(source, 'image/svg+xml');
  const root = document.documentElement;
  if (root.namespaceURI !== svgNS || root.localName !== 'svg' || document.querySelector('parsererror'))
    throw new Error('Invalid TeX rendering.');
  const tags = new Set(
    'svg defs g use image path rect circle ellipse polyline polygon line text tspan title desc symbol clipPath mask pattern radialGradient linearGradient stop marker'.split(
      ' ',
    ),
  );
  const attrs = new Set(
    'xmlns xmlns:xlink overflow id x y x1 x2 y1 y2 cx cy r rx ry dx dy d width height viewBox points transform fill fill-opacity fill-rule stroke stroke-opacity stroke-width stroke-linecap stroke-linejoin stroke-dasharray stroke-dashoffset stroke-miterlimit opacity color clip-path clip-rule mask patternUnits patternContentUnits patternTransform gradientUnits gradientTransform offset stop-color stop-opacity fx fy href xlink:href preserveAspectRatio font-size font-family text-anchor marker-start marker-mid marker-end markerUnits markerWidth markerHeight refX refY orient'.split(
      ' ',
    ),
  );
  for (const element of [root, ...root.querySelectorAll('*')]) {
    if (element.namespaceURI !== svgNS || !tags.has(element.localName)) {
      element.remove();
      continue;
    }
    let bitmap;
    if (element.localName === 'image') {
      const reference =
        element.getAttribute('href') || element.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || '';
      bitmap = embeddedBitmap(reference, assets);
      if (!bitmap) {
        element.remove();
        continue;
      }
    }
    for (const attr of Array.from(element.attributes)) {
      const name = attr.name,
        value = attr.value.trim();
      const external = /url\s*\(/i.test(value) && !/^url\(\s*#[\w.:-]+\s*\)$/i.test(value);
      if (!attrs.has(name) || external || (/href$/.test(name) && !/^#[\w.:-]+$/.test(value)))
        element.removeAttributeNode(attr);
    }
    if (bitmap) element.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', bitmap);
  }
  return new XMLSerializer().serializeToString(root);
}

function stop() {
  worker?.terminate();
  worker = undefined;
}
function settle(error, result) {
  if (!active) return;
  const task = active;
  active = undefined;
  clearTimeout(task.timer);
  task.signal?.removeEventListener('abort', task.abort);
  if (error) task.reject(error);
  else {
    globalThis.tikzOffline?.compilerUsed();
    task.resolve(result);
  }
}

export function compileTikz(source, { signal, assets = {}, output = 'svg' } = {}) {
  if (signal?.aborted) return Promise.reject(new DOMException('Compilation cancelled', 'AbortError'));
  if (active) {
    stop();
    settle(new DOMException('Superseded by another compilation', 'AbortError'));
  }
  assets = expandTeXAssets(assets, source);
  const { document, lineMap } = prepareTeX(source, assets),
    cacheKey = output === 'svg' && !Object.keys(assets).length ? document : null;
  if (cacheKey && cached.has(cacheKey)) return Promise.resolve(cached.get(cacheKey));
  if (!worker) {
    worker = new Worker(new URL('./compiler-worker.mjs', import.meta.url), { type: 'module' });
    worker.onerror = (e) => {
      stop();
      settle(new Error(e.message || 'The local TeX worker failed to start.'));
    };
    worker.onmessage = ({ data }) => {
      if (!active || active.id !== data.id) return;
      if (data.error) {
        const error = new Error(data.error);
        error.file = data.file && Object.hasOwn(active.assets, data.file) ? data.file : '';
        error.line = data.line && (active.lineMap && !error.file ? active.lineMap[data.line - 1] : data.line);
        error.log = data.log;
        settle(error);
        return;
      }
      try {
        const pages = data.pages?.map((svg) => staticSvg(svg, active.assets));
        const result = { ...data, pages, svg: pages?.[0] };
        if (active.cacheKey && pages && pages.reduce((sum, page) => sum + page.length, 0) < 1_000_000) {
          if (cached.size >= 4) cached.delete(cached.keys().next().value);
          cached.set(active.cacheKey, result);
        }
        settle(null, result);
      } catch (error) {
        settle(error);
      }
    };
  }
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    const abort = () => {
      stop();
      settle(new DOMException('Compilation cancelled', 'AbortError'));
    };
    const timer = setTimeout(() => {
      stop();
      settle(new Error('Compilation exceeded the one-minute limit. The source is still available.'));
    }, 60_000);
    active = {
      id,
      resolve,
      reject,
      abort,
      timer,
      signal,
      cacheKey,
      assets,
      lineMap,
    };
    signal?.addEventListener('abort', abort, { once: true });
    try {
      worker.postMessage({ id, document, output, assets });
    } catch (error) {
      settle(error);
    }
  });
}
