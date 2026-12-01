import assert from 'node:assert/strict';
import { attachViewportGestures, isMacPlatform } from '../tikz/viewport-gestures.mjs';

function fixture(platform = 'MacIntel') {
  const board = new EventTarget();
  board.clientWidth = 800;
  board.clientHeight = 400;
  board.getBoundingClientRect = () => ({ left: 50, top: 40, width: 800, height: 400 });
  board.ownerDocument = new EventTarget();
  board.ownerDocument.defaultView = { navigator: { platform } };
  let clock = 100;
  const commands = [];
  let enabled = true;
  const handlers = Object.fromEntries(
    ['pan', 'zoom', 'rotate'].map((name) => [
      name,
      (...args) => commands.push([name, ...args.slice(0, -1)]),
    ]),
  );
  const cleanup = attachViewportGestures(board, { ...handlers, active: () => enabled });
  function send(type, fields = {}, source = board) {
    const event = new Event(type, { cancelable: true });
    const base = { clientX: 250, clientY: 200, deltaMode: 0, deltaX: 0, deltaY: 0, timeStamp: clock++ };
    for (const [key, value] of Object.entries({ ...base, ...fields }))
      Object.defineProperty(event, key, { value });
    source.dispatchEvent(event);
    return event.defaultPrevented;
  }
  return {
    board,
    commands,
    send,
    cleanup,
    setEnabled(on) {
      enabled = on;
    },
  };
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, a + ' != ' + b);
const center = { x: 250, y: 200 };
assert.equal(isMacPlatform({ userAgentData: { platform: 'macOS' } }), true);
assert.equal(isMacPlatform({ platform: 'Win32' }), false);
const a = fixture();
assert.equal(a.send('wheel', { deltaX: 22, deltaY: -5 }), true);
assert.deepEqual(a.commands.pop(), ['pan', -22, 5, center]);
// A coarse-looking tick in the middle of a trackpad stream is still momentum.
a.send('wheel', { deltaY: 100, wheelDeltaY: -120 });
assert.equal(a.commands.pop()[0], 'pan');
a.send('wheel', { deltaY: -4, shiftKey: true });
assert.deepEqual(a.commands.pop(), ['pan', 4, 0, center]);
a.send('wheel', { deltaX: -4, shiftKey: true });
assert.deepEqual(a.commands.pop().slice(0, 2), ['pan', 4]);
a.send('wheel', { deltaY: -100, wheelDeltaY: 120, timeStamp: 500 });
assert.deepEqual(a.commands.pop(), ['pan', -0, 100, center]);
a.send('wheel', { deltaY: -1, deltaMode: 1, metaKey: true });
near(a.commands.pop()[1], Math.exp(16 * 0.0025));
a.send('wheel', { deltaY: -Math.log(1.2) * 100, ctrlKey: true });
near(a.commands.pop()[1], 1.2);
for (const platform of ['MacIntel', 'Win32', 'Linux', '']) {
  for (const [mode, value, distance] of [[0, 100, 100], [1, 3, 48], [2, 1, 400]]) {
    const fresh = fixture(platform);
    fresh.send('wheel', { deltaY: value, deltaMode: mode, wheelDeltaY: -120 });
    assert.deepEqual(fresh.commands, [['pan', -0, -distance, center]]);
    fresh.cleanup();
  }
}
const b = fixture();
b.send('gesturestart', { scale: 1, rotation: 0 });
assert.equal(b.send('wheel', { deltaY: -3, ctrlKey: true }), true);
assert.equal(b.commands.length, 0);
b.send('gesturechange', { clientX: 260, clientY: 204, scale: 1.2, rotation: 15 });
assert.deepEqual(b.commands.splice(0), [
  ['pan', 10, 4, { x: 260, y: 204 }],
  ['zoom', 1.2, { x: 260, y: 204 }],
  ['rotate', 15, { x: 260, y: 204 }],
]);
b.send('gestureend', { clientX: 260, clientY: 204, scale: 1.5, rotation: 18 });
assert.deepEqual(b.commands.splice(0), [
  ['zoom', 1.25, { x: 260, y: 204 }],
  ['rotate', 3, { x: 260, y: 204 }],
]);
b.send('wheel', { ctrlKey: true, deltaY: -3 });
assert.equal(b.commands.length, 0);
b.send('wheel', { ctrlKey: true, deltaY: -3, timeStamp: 330 });
assert.equal(b.commands.length, 1);
const c = fixture();
c.send('wheel', { ctrlKey: true, deltaY: -Math.log(1.2) * 100 });
c.send('gesturestart', { scale: 1 });
c.send('gesturechange', { scale: 1.5 });
near(
  c.commands.reduce((scale, [, factor]) => scale * factor, 1),
  1.5,
);
const d = fixture();
d.send('pointerdown', { pointerType: 'touch', pointerId: 1 });
d.send('gesturestart', { scale: 1 });
d.send('pointerdown', { pointerType: 'touch', pointerId: 2 });
d.send('gesturechange', { scale: 2, rotation: 15 });
d.send('pointerup', { pointerType: 'touch', pointerId: 2 }, d.board.ownerDocument);
d.send('gestureend', { scale: 2 });
d.send('pointerup', { pointerType: 'touch', pointerId: 1 }, d.board.ownerDocument);
assert.equal(d.commands.length, 0);
const other = fixture('Win32');
other.send('wheel', { deltaY: -32 });
assert.equal(other.commands.pop()[0], 'pan');
other.send('wheel', { deltaY: 1, deltaMode: 2, shiftKey: true });
assert.deepEqual(other.commands.pop(), ['pan', -400, 0, center]);
other.send('wheel', { deltaY: -2, deltaMode: 1 });
assert.deepEqual(other.commands.pop(), ['pan', -0, 32, center]);
other.board.closest = () => ({});
assert.equal(other.send('wheel', { ctrlKey: true, deltaY: 10 }), false);
other.board.closest = () => null;
other.setEnabled(false);
assert.equal(other.send('gesturestart', {}), false);
assert.equal(other.send('wheel', { deltaY: 10 }), false);
other.setEnabled(true);
other.cleanup();
other.cleanup();
assert.equal(other.send('wheel', { deltaY: 10 }), false);
assert.equal(other.commands.length, 0);
console.log(
  'PASS: Mac scrolling and momentum, physical wheels, anchored pinch, Safari rotation and family arbitration, direct touch, inactive controls, and cleanup.',
);
