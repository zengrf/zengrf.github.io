// Wheel deltas describe scrolling the viewport. Consumers translate its content
// in client pixels, so positive deltas move that content left and up.
export function isMacPlatform(platform = globalThis.navigator) {
  return /Mac|iOS|iPhone|iPad|iPod/i.test(
    platform?.userAgentData?.platform || platform?.platform || platform?.userAgent || '',
  );
}

const controls =
  'input,textarea,select,button,[contenteditable]:not([contenteditable="false"]),[role="textbox"]';

export function attachViewportGestures(element, { pan, zoom, rotate, active = () => true }) {
  const browser = element.ownerDocument?.defaultView || globalThis;
  const mac = isMacPlatform(browser.navigator);
  const touches = new Set();
  let gesture = null;
  let lastGestureEnd = -Infinity;
  let lastPan = -Infinity;
  let pinchWheelAt = -Infinity;
  let pinchWheelFactor = 1;
  let lastPointer = null;

  const time = (e) => (Number.isFinite(e.timeStamp) ? e.timeStamp : performance.now());
  const available = (e) => !e.defaultPrevented && active() && !e.target?.closest?.(controls);
  function center(e) {
    const rect = element.getBoundingClientRect();
    if (Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
      if (e.clientX || e.clientY || (rect.left <= 0 && rect.top <= 0))
        return { x: e.clientX, y: e.clientY };
    }
    return lastPointer || { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }
  function pointer(e) {
    if (e.pointerType !== 'touch') lastPointer = { x: e.clientX, y: e.clientY };
    else if (e.type === 'pointerdown') {
      touches.add(e.pointerId);
      if (gesture && touches.size >= 2) gesture.direct = true;
    }
  }
  function lift(e) {
    touches.delete(e.pointerId);
  }
  function wheel(e) {
    if (!available(e)) return;
    const instant = time(e);
    if (gesture || touches.size >= 2 || (e.ctrlKey && instant - lastGestureEnd < 100)) {
      e.preventDefault();
      return;
    }
    // Read deltaMode first. Firefox selects its compatibility units when this is read.
    const mode = e.deltaMode;
    const x = e.deltaX * (mode === 1 ? 16 : mode === 2 ? element.clientWidth : 1);
    const y = e.deltaY * (mode === 1 ? 16 : mode === 2 ? element.clientHeight : 1);
    if (!Number.isFinite(x) || !Number.isFinite(y) || (!x && !y)) return;
    const at = center(e);
    // Browsers don't expose a wheel's hardware source. Pixel streams (including
    // momentum) on a Mac pan unless there is a matching physical wheel notch.
    const notch =
      !x &&
      e.wheelDeltaY &&
      e.wheelDeltaY % 120 === 0 &&
      Math.abs(y) === 100 * Math.abs(e.wheelDeltaY / 120) &&
      instant - lastPan > 180;
    const wheelZoom = e.ctrlKey || e.metaKey || (!e.shiftKey && !x && (!mac || mode !== 0 || notch));
    if (wheelZoom) {
      if (!zoom || !y) return;
      const nativePinch = e.ctrlKey && !e.metaKey && mode === 0 && !notch;
      const exponent = -y * (nativePinch ? 0.01 : 0.0025);
      const factor = Math.exp(Math.min(1, Math.max(-1, exponent)));
      if (nativePinch) {
        pinchWheelFactor = (instant - pinchWheelAt < 100 ? pinchWheelFactor : 1) * factor;
        pinchWheelAt = instant;
      }
      zoom(factor, at, e);
    } else {
      if (!pan) return;
      lastPan = instant;
      if (e.shiftKey && !x) pan(-y, 0, at, e);
      else pan(-x, -y, at, e);
    }
    e.preventDefault();
  }
  function begin(e) {
    if (!available(e)) return;
    const scale = Number.isFinite(e.scale) && e.scale > 0 ? e.scale : 1;
    // Some WebKit versions deliver the first Ctrl+wheel before gesturestart.
    // Credit that zoom before applying Safari's cumulative scale measurements.
    const credited = time(e) - pinchWheelAt < 100 ? pinchWheelFactor : 1;
    gesture = {
      scale: scale * credited,
      angle: e.rotation || 0,
      center: center(e),
      direct: touches.size >= 2,
    };
    pinchWheelAt = -Infinity;
    pinchWheelFactor = 1;
    e.preventDefault();
  }
  function change(e) {
    if (!gesture || !active()) return;
    e.preventDefault();
    if (touches.size >= 2) gesture.direct = true;
    if (gesture.direct) return; // The direct-touch workspace already handles these pointers.
    const at = center(e);
    const dx = at.x - gesture.center.x,
      dy = at.y - gesture.center.y;
    if (dx || dy) pan?.(dx, dy, at, e);
    gesture.center = at;
    if (Number.isFinite(e.scale) && e.scale > 0) {
      if (e.scale !== gesture.scale) zoom?.(e.scale / gesture.scale, at, e);
      gesture.scale = e.scale;
    }
    if (Number.isFinite(e.rotation)) {
      const degrees = ((((e.rotation - gesture.angle + 540) % 360) + 360) % 360) - 180;
      if (degrees) rotate?.(degrees, at, e);
      gesture.angle = e.rotation;
    }
  }
  function end(e) {
    if (!gesture) return;
    change(e);
    gesture = null;
    lastGestureEnd = time(e);
  }
  function reset() {
    gesture = null;
    touches.clear();
    pinchWheelAt = -Infinity;
    lastGestureEnd = -Infinity;
  }
  const listeners = [
    [element, 'wheel', wheel, { passive: false }],
    [element, 'gesturestart', begin, { passive: false }],
    [element, 'gesturechange', change, { passive: false }],
    [element, 'gestureend', end, { passive: false }],
    [element, 'pointerdown', pointer, true],
    [element, 'pointermove', pointer, true],
    [element, 'lostpointercapture', lift, true],
    [element.ownerDocument || element, 'pointerup', lift, true],
    [element.ownerDocument || element, 'pointercancel', lift, true],
  ];
  if (element.ownerDocument) listeners.push([element.ownerDocument, 'gestureend', end, { passive: false }]);
  if (browser.addEventListener) listeners.push([browser, 'blur', reset, false]);
  for (const [target, type, handler, options] of listeners) target.addEventListener(type, handler, options);
  return () => {
    for (const [target, type, handler, options] of listeners)
      target.removeEventListener(type, handler, options);
    touches.clear();
    gesture = null;
  };
}
