const ns = 'http://www.w3.org/2000/svg';
let ready,
  redraw = () => {};
const cache = new Map();
let pendingRedraw = 0;
export function onLabelsReady(callback) {
  redraw = callback;
}
function loadMath() {
  if (ready) return ready;
  window.MathJax = {
    startup: { typeset: false },
    svg: { fontCache: 'none' },
    options: { enableMenu: false },
  };
  ready = new Promise((resolve, reject) => {
    const tag = document.createElement('script');
    tag.src = new URL('../assets/visualizers/math-ink/vendor/mathjax-tex-svg.js', import.meta.url);
    tag.onload = () => window.MathJax.startup.promise.then(resolve, reject);
    tag.onerror = () => reject(new Error('Equation font unavailable'));
    document.head.append(tag);
  });
  return ready;
}
function glyph(text) {
  const wrapper = window.MathJax.tex2svg(text, { display: false });
  const svg = wrapper.querySelector('svg');
  if (!svg || svg.querySelector('[data-mml-node=merror]')) return null;
  const [, y, w, h] = svg.getAttribute('viewBox').split(' ').map(Number);
  if (!w || !h || !Number.isFinite(y + w + h)) return null;
  // Display the typeset result as an image, including for untrusted pasted labels.
  svg.setAttribute('xmlns', ns);
  svg.setAttribute('width', String(w));
  svg.setAttribute('height', String(h));
  return {
    baseline: (-y - h / 2) * 0.014,
    w: w * 0.014,
    h: h * 0.014,
    url: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg)),
  };
}
export function renderLabel(group, raw, obj) {
  if (!raw || !/^\$[\s\S]*\$$/.test(String(raw))) return false;
  const text = String(raw).replace(/^\$([\s\S]*)\$$/, '$1');
  const g = mathGlyph(text).value;
  if (!g) return false;
  group.dataset.baseline = String(g.baseline);
  const image = document.createElementNS(ns, 'image');
  image.setAttribute('href', g.url);
  for (const [key, n] of Object.entries({ x: -g.w / 2, y: -g.h / 2, width: g.w, height: g.h }))
    image.setAttribute(key, n);
  image.setAttribute('aria-label', text);
  group.append(image);
  return true;
}

// Both the shape canvas and diagram layout use the same measured SVG glyph.
// The latter needs the dimensions before placing cells and clipping arrows.
export function mathGlyph(text) {
  if (cache.has(text)) return cache.get(text);
  if (cache.size >= 600) cache.delete(cache.keys().next().value);
  const entry = { value: null, ready: null, complete: false };
  cache.set(text, entry);
  entry.ready = loadMath()
    .then(() => glyph(text))
    .catch(() => null)
    .then((value) => {
      entry.value = value;
      entry.complete = true;
      if (!pendingRedraw)
        pendingRedraw = requestAnimationFrame(() => {
          pendingRedraw = 0;
          redraw();
        });
      return value;
    });
  return entry;
}
