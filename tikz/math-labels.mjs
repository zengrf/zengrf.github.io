const ns = 'http://www.w3.org/2000/svg';
let ready;
const listeners = new Set();
const cache = new Map();
let pendingRedraw = 0;
export function onLabelsReady(callback) {
  listeners.add(callback);
  return () => listeners.delete(callback);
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
// Preserve text-mode spacing in plot and drawing labels with inline mathematics.
// The TeX compiler always receives the author's original delimiters.
function labelMath(raw) {
  if (!raw || !/[$\\]/.test(raw)) return null;
  const parts = [];
  let end = '',
    start = 0;
  const delimiters = { $: '$', $$: '$$', '\\(': '\\)', '\\[': '\\]' };
  const literal = (text) => (text ? '\\text{' + text + '}' : '');
  for (const mark of raw.matchAll(/\\[$\\()[\]]|\$\$?/g)) {
    const symbol = mark[0];
    if (!end && Object.hasOwn(delimiters, symbol)) {
      parts.push(literal(raw.slice(start, mark.index)));
      end = delimiters[symbol];
    } else if (symbol === end) {
      parts.push(raw.slice(start, mark.index));
      end = '';
    } else continue;
    start = mark.index + symbol.length;
  }
  return !end && parts.length ? parts.join('') + literal(raw.slice(start)) : null;
}
export function renderLabel(group, raw, { anchor } = {}) {
  const g = labelGlyph(raw)?.value;
  if (!g) return false;
  group.dataset.baseline = String(g.baseline);
  const image = document.createElementNS(ns, 'image');
  image.setAttribute('href', g.url);
  const x = anchor === 'start' ? 0 : anchor === 'end' ? -g.w : -g.w / 2;
  for (const [key, n] of Object.entries({ x, y: -g.h / 2, width: g.w, height: g.h }))
    image.setAttribute(key, n);
  image.setAttribute('aria-label', raw);
  group.append(image);
  return true;
}

export function labelGlyph(raw) {
  const text = labelMath(raw);
  return text ? mathGlyph(text) : null;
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
          for (const callback of listeners) callback();
        });
      return value;
    });
  return entry;
}
