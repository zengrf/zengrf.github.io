import { attachViewportGestures, isMacPlatform } from './viewport-gestures.mjs';

// The paper is centered at native scale with a screen-pixel margin. All
// navigation moves this view only. The compiled SVG remains the export source.
export function attachProofViewport(board, { active, onScale }) {
  let scale = null,
    x = 0,
    y = 0;
  const pointers = new Map();
  function paper() {
    const image = board.querySelector('img');
    if (!active() || !image?.naturalWidth || !image.naturalHeight) return;
    const padding = 2 * (parseFloat(getComputedStyle(image).paddingLeft) + 1);
    const fit = Math.max(
      0.05,
      Math.min(
        (board.clientWidth * 0.85 - padding) / image.naturalWidth,
        (board.clientHeight * 0.85 - padding) / image.naturalHeight,
      ),
    );
    return { image, padding, fit };
  }
  function draw(page = paper()) {
    if (!page) return;
    const { image, padding, fit } = page;
    const factor = scale ?? fit;
    image.style.width = image.naturalWidth * factor + padding + 'px';
    image.style.height = image.naturalHeight * factor + padding + 'px';
    image.style.transform = 'translate(-50%, -50%) translate(' + x + 'px, ' + y + 'px)';
    onScale(factor);
  }
  function center() {
    x = y = 0;
    pointers.clear();
    board.classList.remove('panning');
    draw();
  }
  function reset() {
    scale = null;
    center();
  }
  function pan(dx, dy) {
    if (!active()) return;
    x += dx;
    y += dy;
    draw();
  }
  function zoom(factor, center) {
    const page = paper();
    if (!page) return;
    const old = scale ?? page.fit;
    scale = Math.max(0.05, Math.min(32, old * factor));
    const box = board.getBoundingClientRect();
    const anchorX = center ? center.x - box.left - box.width / 2 : 0;
    const anchorY = center ? center.y - box.top - box.height / 2 : 0;
    x = anchorX + ((x - anchorX) * scale) / old;
    y = anchorY + ((y - anchorY) * scale) / old;
    draw(page);
  }
  function viewAction(command) {
    if (command === 'fit' || command === 'fit-selection') reset();
    else if (command === 'actual-size') {
      scale = 1;
      x = y = 0;
      draw();
    } else if (command === 'zoom-in' || command === 'zoom-out') zoom(command === 'zoom-in' ? 1.25 : 0.8);
  }
  const centroid = ([a, b]) => ({
    x: b ? (a.x + b.x) / 2 : a.x,
    y: b ? (a.y + b.y) / 2 : a.y,
    distance: b ? Math.hypot(a.x - b.x, a.y - b.y) : 0,
  });
  board.addEventListener('pointerdown', (e) => {
    if (
      !paper() ||
      (e.button !== 0 && e.button !== 1) ||
      (isMacPlatform() && e.ctrlKey) ||
      pointers.size >= 2
    )
      return;
    board.focus({ preventScroll: true });
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    board.setPointerCapture(e.pointerId);
    board.classList.add('panning');
    if (e.button === 1) e.preventDefault();
  });
  board.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    const before = centroid([...pointers.values()]);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const now = centroid([...pointers.values()]);
    if (before.distance > 0 && now.distance > 0) zoom(now.distance / before.distance, before);
    pan(now.x - before.x, now.y - before.y);
  });
  function release(e) {
    pointers.delete(e.pointerId);
    if (!pointers.size) board.classList.remove('panning');
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
    board.addEventListener(name, release);
  attachViewportGestures(board, { active: () => !!paper() && !pointers.size, pan, zoom });
  new ResizeObserver(() => draw()).observe(board);
  return { center, reset, draw, viewAction };
}
