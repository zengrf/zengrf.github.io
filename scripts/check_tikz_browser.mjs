// Run with Node 18+ and Chrome/Chromium. CHROME_BIN can point to a browser executable.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createReadStream, existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, readdir, rm, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const pathNames =
  process.platform === 'win32' ? ['chrome.exe'] : ['chromium', 'google-chrome', 'chromium-browser'];
const browser =
  process.env.CHROME_BIN ||
  [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    path.join(process.env.PROGRAMFILES || '', 'Google/Chrome/Application/chrome.exe'),
    ...(process.env.PATH || '')
      .split(path.delimiter)
      .flatMap((dir) => pathNames.map((name) => path.join(dir, name))),
  ].find(existsSync);
if (!browser) throw new Error('Set CHROME_BIN to an installed Chrome or Chromium executable.');

const mime = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.gz': 'application/gzip',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ttf': 'font/ttf',
};
let interrupted = 0;
const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname === '/tikz/plot-fragment.mjs' && interrupted < 2) {
      interrupted++;
      response.writeHead(503).end();
      return;
    }
    const relative = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const filename = path.resolve(root, relative, url.pathname.endsWith('/') ? 'index.html' : '');
    if (!filename.startsWith(root) || !['GET', 'HEAD'].includes(request.method)) throw new Error();
    const info = await stat(filename);
    if (!info.isFile()) throw new Error();
    response.writeHead(200, {
      'Content-Type': mime[path.extname(filename)] || 'application/octet-stream',
      'Content-Length': info.size,
    });
    if (request.method === 'HEAD') return response.end();
    const stream = createReadStream(filename);
    response.on('close', () => stream.destroy());
    stream.on('error', () => response.destroy()).pipe(response);
  } catch {
    response.writeHead(404).end();
  }
});

// Chrome's DevTools pipe carries null-delimited JSON over inherited file
// descriptors 3 and 4, so this test never opens a debugging port.
function connect(child) {
  let sequence = 0,
    buffer = Buffer.alloc(0),
    closed;
  const pending = new Map();
  const close = (error) => {
    closed = error;
    for (const { reject } of pending.values()) reject(error);
    pending.clear();
  };
  child.on('error', close);
  child.stdio[3].on('error', close);
  child.stdio[4].on('error', close);
  child.on('exit', (code) => close(new Error('Chrome exited with status ' + code)));
  child.stdio[4].on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    let end;
    while ((end = buffer.indexOf(0)) !== -1) {
      const message = JSON.parse(buffer.subarray(0, end).toString());
      buffer = buffer.subarray(end + 1);
      const call = pending.get(message.id);
      if (!call) continue;
      pending.delete(message.id);
      if (message.error) call.reject(new Error(message.error.message));
      else call.resolve(message.result);
    }
  });
  return (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      if (closed) return reject(closed);
      const id = ++sequence;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error('Chrome did not answer ' + method));
      }, 60000);
      pending.set(id, {
        resolve: (result) => {
          clearTimeout(timer);
          resolve(result);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      child.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
    });
}

async function waitFor(description, check) {
  const end = Date.now() + 60000;
  do {
    const result = await check();
    if (result) return result;
    await sleep(100);
  } while (Date.now() < end);
  throw new Error('Timed out waiting for ' + description);
}

const temporary = await mkdtemp(path.join(tmpdir(), 'tikz-browser-check-'));
const downloads = path.join(temporary, 'downloads');
let chrome,
  chromeExit,
  stderr = '',
  evaluate;
try {
  await mkdir(downloads);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port + '/tikz/';
  chrome = spawn(
    browser,
    [
      '--headless',
      '--no-first-run',
      '--disable-background-networking',
      '--remote-debugging-pipe',
      '--user-data-dir=' + path.join(temporary, 'profile'),
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] },
  );
  chromeExit = new Promise((resolve) => chrome.once('close', resolve));
  chrome.stderr.on('data', (chunk) => {
    stderr = (stderr + chunk).slice(-1800);
  });
  const call = connect(chrome);
  await call('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  const { targetId } = await call('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
  const page = (method, params) => call(method, params, sessionId);
  evaluate = async (expression) => {
    const { result, exceptionDetails } = await page('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  };
  const checkPage = (label, expression) =>
    waitFor(label, async () => {
      try {
        return await evaluate(expression);
      } catch (error) {
        if (/context was destroyed|Cannot find context/.test(error.message)) return false;
        throw error;
      }
    });
  const click = (action) =>
    evaluate('document.querySelector(' + JSON.stringify('[data-action="' + action + '"]') + ').click()');
  const download = async (action, extension) => {
    const modified = async (name) => (await stat(path.join(downloads, name))).mtimeMs;
    const existing = new Map(
      await Promise.all((await readdir(downloads)).map(async (name) => [name, await modified(name)])),
    );
    await click('file');
    await click(action);
    const name = await waitFor(extension + ' download', async () => {
      for (const name of await readdir(downloads)) {
        if (name.endsWith(extension) && existing.get(name) !== (await modified(name))) return name;
      }
    });
    return path.join(downloads, name);
  };
  await page('Page.enable');
  await page('Page.addScriptToEvaluateOnNewDocument', {
    source:
      "window.pageErrors=[];addEventListener('error',e=>pageErrors.push(e.message));" +
      "addEventListener('unhandledrejection',e=>pageErrors.push(String(e.reason)));",
  });
  await page('Page.navigate', { url });
  await checkPage(
    'blank editor',
    "document.documentElement?.dataset.ready==='true' && !document.querySelector('#empty-state').hidden",
  );
  const starterTitles = await evaluate("Array.from(document.querySelectorAll('.start-examples a'), a => a.textContent)");
  const clebschTitle = 'The 27 lines on the Clebsch cubic';
  const tropicalTitle = 'Tropical quartic and its Newton subdivision';
  const mckayTitle = 'Hurwitz units and the McKay correspondence';
  const kummerTitle = 'Kummer quartic and its tropes';
  const ellipticTitle = 'Elliptic quartic and its discriminant';
  const clusterTitle = 'Grassmannian cluster mutations';
  assert.deepEqual(starterTitles, [clebschTitle, tropicalTitle, mckayTitle]);
  const startPan = await evaluate(`(async () => {
    await new Promise(requestAnimationFrame);
    const sheet = document.querySelector('#canvas > rect:nth-of-type(2)');
    const before = sheet.getBoundingClientRect();
    const event = new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true });
    document.querySelector('.start-examples a img').dispatchEvent(event);
    await new Promise(requestAnimationFrame);
    const after = sheet.getBoundingClientRect();
    return [event.defaultPrevented, after.width - before.width, after.y - before.y];
  })()`);
  assert.equal(startPan[0], true);
  assert.ok(Math.abs(startPan[1]) < 0.01 && Math.abs(startPan[2] + 100) < 1);
  await checkPage('recovered offline installation', '!!navigator.serviceWorker.controller');
  assert.equal(interrupted, 2);
  console.log('PASS offline installation recovered after interrupted downloads');
  await click('examples');
  await checkPage('examples gallery', "!!document.querySelector('dialog.examples-gallery[open]')");
  await evaluate(
    "Array.from(document.querySelectorAll('dialog[open] button')).find(b=>b.textContent==='Tangent circles').click()",
  );
  await checkPage(
    'example',
    "document.querySelector('#document-title').value==='Tangent circles' && document.querySelector('#source').value.includes('circle')",
  );
  console.log('PASS blank editor and built-in example');

  const original = await evaluate("document.querySelector('#source').value");
  async function gridControls() {
    const form = document.querySelector('dialog[open] .grid-form');
    const [spacing, weight] = form.querySelectorAll('input[type=number]');
    return [
      form.querySelector('select').value,
      spacing.valueAsNumber,
      weight.valueAsNumber,
      form.querySelector('input[type=range]').valueAsNumber,
    ];
  }
  const gridValues = '(' + gridControls.toString() + ')()';
  const expectedGrid = ['hexagon', 7.5, 1.25, 60];
  await click('grid-options');
  await evaluate(`(() => {
    const form = document.querySelector('.grid-form');
    const [spacing, weight] = form.querySelectorAll('input[type=number]');
    form.querySelector('select').value = 'hexagon';
    spacing.value = 7.5; weight.value = 1.25; form.querySelector('input[type=range]').value = 60;
    weight.dispatchEvent(new Event('input', {bubbles:true}));
    form.parentElement.querySelector('button.primary').click();
  })()`);
  await checkPage('applied grid', "!document.querySelector('dialog[open]')");
  assert.equal(await evaluate("document.querySelector('#source').value"), original);
  await click('source');
  const edited = '% browser smoke test\n' + original;
  await evaluate(
    "(()=>{const t=document.querySelector('#source');t.value=" +
      JSON.stringify(edited) +
      ";t.dispatchEvent(new Event('input',{bubbles:true}))})()",
  );
  const expected = JSON.stringify(edited);
  await checkPage(
    'IndexedDB draft',
    "(async()=>{const {drafts}=await import('./documents.mjs');return (await drafts()).some(d=>d.source===" +
      expected +
      ')})()',
  );
  const previousOrigin = await evaluate('performance.timeOrigin');
  assert.deepEqual(await evaluate('pageErrors'), []);
  await page('Page.reload');
  await checkPage(
    'restored source',
    'performance.timeOrigin!==' +
      previousOrigin +
      " && document.documentElement?.dataset.ready==='true' && document.querySelector('#source').value===" +
      expected,
  );
  console.log('PASS edited source and restored draft');
  await click('grid-options');
  assert.deepEqual(await evaluate(gridValues), expectedGrid);
  await evaluate("document.querySelector('dialog[open]').close()");

  const svg = await readFile(await download('export-svg', '.svg'), 'utf8');
  assert.match(svg, /<svg\b/);
  assert.match(svg, /<path\b/);
  const pdf = await readFile(await download('export-pdf', '.pdf'));
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  console.log('PASS compiled SVG and PDF downloads');

  const zip = await download('save-project', '.zip');
  assert.equal((await readFile(zip)).subarray(0, 2).toString(), 'PK');
  await click('file');
  await click('new');
  await checkPage(
    'empty new figure',
    "!document.querySelector('#empty-state').hidden && document.querySelector('#source').value!==" + expected,
  );
  const dom = await page('DOM.getDocument');
  const { nodeId } = await page('DOM.querySelector', {
    nodeId: dom.root.nodeId,
    selector: '#file-input',
  });
  await page('DOM.setFileInputFiles', { nodeId, files: [zip] });
  await checkPage(
    'restored project',
    "document.querySelector('#source').value===" +
      expected +
      " && document.querySelector('#document-title').value==='Tangent circles'",
  );
  assert.deepEqual(await evaluate('pageErrors'), []);
  console.log('PASS project ZIP round trip');
  await click('grid-options');
  assert.deepEqual(await evaluate(gridValues), expectedGrid);
  await evaluate("document.querySelector('dialog[open]').close()");
  console.log('PASS drafting grid persists in drafts and project ZIP without changing TikZ');

  async function checkCompilerIsolation() {
    const { compileTikz } = await import('./compiler.mjs');
    const source =
      '\\begin{tikzpicture}\\begin{axis}\\addplot table[x=x,y=y,col sep=comma] {isolated.csv};\\end{axis}\\end{tikzpicture}';
    const assets = { 'isolated.csv': new TextEncoder().encode('x,y\n1,2\n2,3\n') };
    const svg = (await compileTikz(source, { assets })).svg;
    async function missingFile() {
      try {
        await compileTikz(source);
        return false;
      } catch (error) {
        return error.message.includes('isolated.csv');
      }
    }
    const missingAfterSuccess = await missingFile();
    let failed = false;
    try {
      await compileTikz(source + '\\undefinedStudioCommand', { assets });
    } catch {
      failed = true;
    }
    return [svg.includes('<path'), missingAfterSuccess, failed, await missingFile()];
  }
  assert.deepEqual(await evaluate('(' + checkCompilerIsolation.toString() + ')()'), [true, true, true, true]);
  console.log('PASS project assets isolated after successful and failed compilations');

  // Paste through the canvas clipboard handler. Check both compiled pages and
  // edit the second picture without changing its neighbor's opaque source.
  const mixed = [
    '\\documentclass{article}',
    '\\usepackage{tikz}',
    '\\pagestyle{empty}',
    '\\begin{document}',
    '\\begin{tikzpicture}',
    '\\foreach \\x in {0,1}{\\fill (\\x,0) circle (.1);}',
    '\\draw[red] (0,0) circle (1);',
    '\\end{tikzpicture}',
    '\\newpage',
    '\\begin{tikzpicture}',
    '% retain this comment and the loop above',
    '\\draw (2,0) -- (3,1);',
    '\\end{tikzpicture}',
    '\\end{document}',
  ].join('\n');
  async function pasteTeX(text) {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    const canvas = document.querySelector('#canvas');
    canvas.focus();
    const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
    return !canvas.dispatchEvent(event);
  }
  const currentSource = () => evaluate("document.querySelector('#source').value");
  const buttonByText = async (selector, text) => {
    const target = `Array.from(document.querySelectorAll(${JSON.stringify(selector)})).find(b => b.textContent.trim() === ${JSON.stringify(text)})`;
    await checkPage('button ' + text, 'Boolean(' + target + ')');
    await evaluate(target + '.click()');
  };
  assert.equal(await evaluate('(' + pasteTeX.toString() + ')(' + JSON.stringify(mixed) + ')'), true);
  await checkPage(
    'pasted source and two compiled pages',
    "document.querySelector('#source').value===" +
      JSON.stringify(mixed) +
      " && document.querySelector('.compiled-board .page-picker select')?.options.length===2",
  );
  await evaluate(
    "const pages=document.querySelector('.compiled-board .page-picker select');pages.value='1';pages.dispatchEvent(new Event('change'))",
  );
  await checkPage(
    'second rendered page',
    "document.querySelector('.compiled-figure img')?.alt.includes('page 2')",
  );
  for (const [key, number] of [
    ['PageUp', 1],
    ['PageDown', 2],
  ]) {
    await evaluate(
      "document.querySelector('.compiled-figure').dispatchEvent(new KeyboardEvent('keydown',{key:" +
        JSON.stringify(key) +
        ',bubbles:true,cancelable:true}))',
    );
    await checkPage(
      'turn proof page',
      "document.querySelector('.compiled-figure img')?.alt.includes('page " + number + "')",
    );
  }
  await buttonByText('.compiled-tools button', 'Edit shapes');
  await evaluate(
    "const pick=document.querySelector('.canvas-controls select');pick.value='1:-1';pick.dispatchEvent(new Event('change'))",
  );
  await checkPage(
    'second canvas picture',
    "document.querySelector('#canvas [data-object-id] path')?.getAttribute('d').includes('3 1')",
  );
  await click('source');
  const revised = mixed.replace('(3,1)', '(4,1)');
  await evaluate(
    "const code=document.querySelector('#source');code.value=" +
      JSON.stringify(revised) +
      ";code.dispatchEvent(new Event('input',{bubbles:true}))",
  );
  await checkPage(
    'updated second canvas picture',
    "document.querySelector('#canvas [data-object-id] path')?.getAttribute('d').includes('4 1')",
  );
  assert.equal(await currentSource(), revised);
  console.log(
    'PASS pasted mixed TeX, selected a compiled page and edited a picture while preserving its neighbors',
  );

  // Edit an imported native parametric series through the same controls as
  // a new curve, then undo back to the byte-for-byte original figure.
  await click('examples');
  await buttonByText('dialog[open] button', 'Nodal cubic');
  await checkPage(
    'native nodal cubic opened on its canvas',
    "document.querySelector('#document-title').value==='Nodal cubic' && !!document.querySelector('.pw svg[role=application]')",
  );
  const nativeNodal = await currentSource();
  async function chooseParametric() {
    const { readPlot } = await import('./plot-model.mjs');
    const model = readPlot(document.querySelector('#source').value);
    const curve = model.axes[0].curves.find((c) => c.kind === 'parametric');
    const object = document.querySelector('select[aria-label="Plot object"]');
    object.value = curve.id;
    object.dispatchEvent(new Event('change'));
    document.querySelector('[aria-label="Edit selected plot object"]').click();
  }
  await evaluate('(' + chooseParametric.toString() + ')()');
  await checkPage(
    'curve editor',
    "document.querySelector('dialog[open]')?.getAttribute('aria-label')==='Edit curve' && !!document.querySelector('dialog[open] .primary')",
  );
  const changeNodal = () => {
    const label = [...document.querySelectorAll('dialog[open] label')].find(
      (el) => el.querySelector('span')?.textContent === 'Equation',
    );
    const input = label.querySelector('input,textarea');
    input.value = '(t^2-1,2*t*(t^2-1))';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.closest('dialog').querySelector('.primary').click();
  };
  await evaluate('(' + changeNodal.toString() + ')()');
  await checkPage(
    'updated native curve',
    "!document.querySelector('dialog[open]') && document.querySelector('#source').value.includes('2*t*(t^2-1)')",
  );
  const editedNodal = await currentSource();
  for (const line of nativeNodal.split('\n').filter((s) => s.includes('dashed')))
    assert.ok(editedNodal.includes(line));
  await click('undo');
  await checkPage(
    'undo native plot edit',
    "document.querySelector('#source').value===" + JSON.stringify(nativeNodal),
  );
  await click('redo');
  await checkPage(
    'redo native plot edit',
    "document.querySelector('#source').value===" + JSON.stringify(editedNodal),
  );
  await buttonByText('.pw-bar button', 'Done');
  await checkPage(
    'recompiled native edit',
    "document.querySelector('.compiled-board').dataset.stale==='false' && !!document.querySelector('.compiled-figure img')",
  );
  assert.deepEqual(await evaluate('pageErrors'), []);
  console.log('PASS native nodal curve edit, exact source undo, redo and local TeX proof');
  const quiverData = [
    0,
    2,
    [0, 0, 'A'],
    [1, 0, 'B'],
    [0, 1, 'F', 0, { curve: 3 }],
    [0, 1, 'G', 2, { curve: -3 }],
    [2, 3, '\\eta'],
  ];
  const quiverLink = 'https://q.uiver.app/#q=' + Buffer.from(JSON.stringify(quiverData)).toString('base64');
  await click('paste-tex');
  await evaluate(
    "document.querySelector('dialog[open] textarea').value=" +
      JSON.stringify(quiverLink) +
      ";document.querySelector('dialog[open] .primary').click()",
  );
  await checkPage(
    'editable pasted Quiver link',
    "document.querySelectorAll('.dw-board .dg-arrow').length===3",
  );
  const importedDiagram = await currentSource();
  assert.match(importedDiagram, /from=q2, to=q3/);
  await evaluate(
    "(()=>{const pick=document.querySelector('select[aria-label=\"Diagram selection\"]');pick.selectedIndex=1;pick.dispatchEvent(new Event('change'));document.querySelector('button[aria-label=\"Edit LaTeX label\"]').click()})()",
  );
  await checkPage('inline object label editor', "!!document.querySelector('.dw-label-editor input')");
  await evaluate(
    "(()=>{const input=document.querySelector('.dw-label-editor input');input.value='/Hom(/bX,cY) + sF + sfZ';input.dispatchEvent(new Event('input',{bubbles:true}));input.form.requestSubmit();})()",
  );
  const expectedLabel = String.raw`\operatorname{Hom}(\mathbb{X},\mathcal{Y}) + \mathscr{F} + \mathsf{Z}`;
  await checkPage(
    'canonical diagram label',
    "document.querySelector('#source').value.includes(" + JSON.stringify(expectedLabel) + ')',
  );
  const editedDiagram = await currentSource();
  assert.match(editedDiagram, /from=q2, to=q3/);
  await click('undo');
  await checkPage(
    'diagram edit undo',
    'document.querySelector("#source").value===' + JSON.stringify(importedDiagram),
  );
  await click('redo');
  await checkPage(
    'redo expanded label',
    'document.querySelector("#source").value===' + JSON.stringify(editedDiagram),
  );
  await buttonByText('.dw-bar button', 'Done');
  await checkPage(
    'native proof of Quiver curves and higher cell',
    "!document.querySelector('.dw') && document.querySelector('.compiled-board').dataset.stale==='false' && !!document.querySelector('.compiled-figure img')",
  );
  const native = await readFile(await download('export-tex', '.tex'), 'utf8');
  assert.ok(native.includes(expectedLabel) && !native.includes('/Hom'));
  assert.ok(native.includes('\\usepackage[mathscr]{euscript}'));
  await click('file');
  await click('shorthands');
  await evaluate(
    "const search=document.querySelector('input[aria-label=\"Search math shorthands\"]');search.value='/Spec';search.dispatchEvent(new Event('input',{bubbles:true}));",
  );
  await checkPage(
    'searchable operators',
    "document.querySelector('.shorthand-results')?.innerText.includes('\\\\operatorname{Spec}')",
  );
  assert.deepEqual(await evaluate('pageErrors'), []);
  console.log(
    'PASS visual Quiver import, math shorthands, undo, native TeX download, typeset proof and searchable reference',
  );
  await evaluate("document.querySelector('dialog[open]').close()");

  const pointer = (type, point) =>
    page('Input.dispatchMouseEvent', {
      type,
      ...point,
      button: 'left',
      clickCount: 1,
      buttons: type === 'mouseReleased' ? 0 : 1,
    });
  async function pointAt(selector) {
    return evaluate(
      `(() => {
      const target = document.querySelector(` +
        JSON.stringify(selector) +
        `);
      target.scrollIntoView({ block: 'nearest' });
      const rect = target.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    })()`,
    );
  }
  async function press(point) {
    await pointer('mousePressed', point);
    await pointer('mouseReleased', point);
  }
  async function inspectorInsert() {
    await click('inspector');
    // Exercise the actual Insert panel button; a similarly named tool in the rail
    // opens the existing diagram and cannot exercise insertion into a paper.
    const button = await evaluate(`(() => {
      const section = [...document.querySelectorAll('#inspector section')].find(s => s.querySelector('h3')?.textContent === 'Insert');
      const target = [...section.querySelectorAll('button')].find(b => b.textContent === 'Commutative diagram');
      target.scrollIntoView({ block: 'nearest' });
      const rect = target.getBoundingClientRect();
      const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
      if (!target.contains(document.elementFromPoint(x, y))) throw new Error('Insert button is covered');
      return {x, y};
    })()`);
    await press(button);
    await checkPage(
      'full interactive diagram canvas',
      `(() => {
      const board = document.querySelector('.dw-board');
      if (!board || board.dataset.mode !== 'object' || !board.getAttribute('viewBox')) return false;
      const r = board.getBoundingClientRect();
      return r.width > 200 && r.height > 200
        && board.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
        && ['select', 'object', 'arrow', 'pan'].every(m => document.querySelector('.dw-modes [data-mode=' + m + ']'))
        && document.querySelector('.compiled-board').hidden;
    })()`,
    );
  }
  await click('file');
  await click('new');
  await checkPage('blank drawing before insertion', "!document.querySelector('#empty-state').hidden");
  const blank = await currentSource();
  await inspectorInsert();
  const emptyInsertion = await currentSource();
  await press(await pointAt('.dw-board'));
  await checkPage('inline visual object entry', "!!document.querySelector('.dw-label-editor input')");
  await page('Input.insertText', { text: 'X_0' });
  await page('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'Enter',
    text: '\r',
    windowsVirtualKeyCode: 13,
  });
  await page('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', windowsVirtualKeyCode: 13 });
  await checkPage(
    'newly placed object',
    "!!document.querySelector('.dg-node') && document.querySelector('#source').value.includes('X_0')",
  );
  const oneObject = await currentSource();
  await buttonByText('.dw-modes button', 'Arrow');
  const start = await pointAt('.dg-node');
  const end = { x: start.x + 135, y: start.y };
  await pointer('mousePressed', start);
  await pointer('mouseMoved', end);
  await pointer('mouseReleased', end);
  await checkPage(
    'drawn arrow with a new target',
    "document.querySelectorAll('.dg-node').length===2 && !!document.querySelector('.dg-arrow')",
  );
  const connected = await currentSource();
  assert.match(connected, /\\arrow\[/);
  const diagramTeX = await readFile(await download('export-tex', '.tex'), 'utf8');
  assert.ok(diagramTeX.includes(connected.trim()) && diagramTeX.includes('\\usepackage{tikz-cd}'));
  for (const before of [oneObject, emptyInsertion, blank]) {
    await click('undo');
    assert.equal(await currentSource(), before);
  }

  const firstFigure = String.raw`\begin{tikzpicture}\draw (0,0) circle (1);\end{tikzpicture}`;
  const firstDiagram = String.raw`\begin{tikzcd}A \arrow[r,"f"] & B\end{tikzcd}`;
  const paper = [
    String.raw`\documentclass{article}\usepackage{tikz-cd}\begin{document}`,
    firstFigure,
    firstDiagram,
    String.raw`\end{document}`,
  ].join('\n');
  await evaluate('(' + pasteTeX.toString() + ')(' + JSON.stringify(paper) + ')');
  await checkPage(
    'existing diagram and figure loaded',
    "document.querySelector('#source').value===" + JSON.stringify(paper),
  );
  await page('Emulation.setDeviceMetricsOverride', {
    width: 375,
    height: 720,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await click('source');
  await inspectorInsert();
  assert.equal(
    await evaluate(
      'document.querySelector(\'.dw select[aria-label="Active commutative diagram"]\').selectedIndex',
    ),
    1,
  );
  assert.equal(await evaluate("document.querySelectorAll('.dw-board .dg-node').length"), 0);
  const inserted = await currentSource();
  assert.ok(inserted.includes(firstFigure + '\n' + firstDiagram));
  await click('undo');
  assert.equal(await currentSource(), paper);
  await click('redo');
  assert.equal(await currentSource(), inserted);
  await page('Emulation.clearDeviceMetricsOverride');
  assert.deepEqual(await evaluate('pageErrors'), []);
  console.log(
    'PASS Inspector Insert → Commutative diagram, pointer drawing and native edits, mobile canvas, existing source and undo/redo',
  );
  async function openFigurePicker() {
    await click('file');
    await click('insert-figure');
    await checkPage('figure picker', "!!document.querySelector('dialog.figure-picker[open]')");
  }
  const plotFigure = String.raw`\begin{tikzpicture}\begin{axis}\addplot {x^2};\end{axis}\end{tikzpicture}`;
  const drawing = String.raw`\begin{tikzpicture}\draw (0,0) circle (2);\end{tikzpicture}`;
  await click('file');
  await click('new');
  await checkPage('empty destination', "!document.querySelector('#empty-state').hidden");
  const emptySource = await currentSource();
  await openFigurePicker();
  await buttonByText('.fp-tabs button', 'Paste TeX');
  await evaluate(
    `const input=document.querySelector('.figure-picker textarea');input.value=` +
      JSON.stringify(drawing + '\n' + plotFigure) +
      ";input.dispatchEvent(new Event('input',{bubbles:true}))",
  );
  await checkPage('two candidates', "document.querySelectorAll('.fp-nav option').length===2");
  await evaluate('document.querySelector(\'[aria-label="Next figure"]\').click()');
  await checkPage('preview of the selected plot', "document.querySelector('.fp-stage img')?.naturalWidth>0");
  await buttonByText('.figure-picker button', 'Insert figure');
  await checkPage(
    'inserted plot on its canvas',
    "!!document.querySelector('.pw') && !document.querySelector('dialog[open]')",
  );
  const firstPlotSource = await currentSource();
  assert.ok(firstPlotSource.includes('{x^2}') && !firstPlotSource.includes('circle (2)'));
  await click('undo');
  await checkPage(
    'undo insertion restores empty canvas',
    "!document.querySelector('.pw') && !document.querySelector('#empty-state').hidden",
  );
  assert.equal(await currentSource(), emptySource);
  await click('redo');
  await checkPage('redo returns to inserted plot', "!!document.querySelector('.pw')");
  await buttonByText('.pw-bar button', 'Done');
  await click('inspector');
  await buttonByText('#inspector button', 'Plot');
  await checkPage(
    'insert plot opens the new second axis',
    'document.querySelector(\'.pw select[aria-label="Active plot panel"]\')?.selectedIndex===1',
  );
  assert.equal((await currentSource()).match(/\\begin\{axis\}/g).length, 2);
  await click('undo');
  assert.equal(await currentSource(), firstPlotSource);
  await click('redo');
  await checkPage(
    'redo opens second panel',
    'document.querySelector(\'.pw select[aria-label="Active plot panel"]\')?.selectedIndex===1',
  );

  await click('file');
  await click('examples');
  await buttonByText('dialog[open] button', 'Tangent circles');
  await checkPage(
    'geometry for placing image',
    "document.querySelector('#document-title').value==='Tangent circles' && !document.querySelector('dialog[open]')",
  );
  const geometrySource = await currentSource();
  await openFigurePicker();
  await buttonByText('.figure-picker button', 'Cancel');
  assert.equal(await currentSource(), geometrySource);

  // Exercise the public paste path, preserving the original bytes through a portable project.
  await evaluate(`(async()=>{
    const canvas=document.createElement('canvas');canvas.width=24;canvas.height=12;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#c95831';ctx.fillRect(0,0,24,12);
    const file=new File([await new Promise(resolve=>canvas.toBlob(resolve))],'reference.png',{type:'image/png'});
    window.figureImageBytes=Array.from(new Uint8Array(await file.arrayBuffer()));
    const clipboardData=new DataTransfer(); clipboardData.items.add(file);
    document.querySelector('#canvas').dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
  })()`);
  await checkPage(
    'image preview and join current drawing',
    "document.querySelector('.fp-stage img')?.naturalWidth===24 && !document.querySelector('.fp-placement').hidden",
  );
  await buttonByText('.figure-picker button', 'Insert figure');
  await checkPage(
    'image visible and focused',
    "document.querySelector('#canvas image[aria-label^=reference]') && document.activeElement.id==='canvas'",
  );
  const imageSource = await currentSource();
  assert.match(imageSource, /\\includegraphics\[width=6cm\]\{reference.png\}/);
  assert.equal(imageSource.match(/\\begin\{tikzpicture\}/g).length, 1);
  await click('inspector');
  await evaluate(
    `const width=[...document.querySelectorAll('#inspector label')].find(l=>l.textContent.includes('Image width')).querySelector('input');width.value='3';width.dispatchEvent(new Event('change',{bubbles:true}))`,
  );
  await checkPage(
    'resized native image',
    "document.querySelector('#source').value.includes('width=3cm') && Math.abs(Number(document.querySelector('#canvas image[aria-label^=reference]').getAttribute('width')) - 3*96/2.54)<.01",
  );
  const resized = await currentSource();
  const imageSvg = await readFile(await download('export-svg', '.svg'), 'utf8');
  assert.match(imageSvg, /data:image\/png;base64,/);
  const imagePdf = await readFile(await download('export-pdf', '.pdf'));
  assert.match(imagePdf.toString('latin1'), /\/Subtype\s*\/Image\b/);
  const imageZip = await download('save-project', '.zip');
  const { readProject } = await import('../tikz/documents.mjs');
  const portable = readProject(new Uint8Array(await readFile(imageZip)));
  assert.equal(portable.source, resized);
  assert.deepEqual(Array.from(portable.assets['reference.png']), await evaluate('window.figureImageBytes'));
  await click('undo');
  assert.equal(await currentSource(), imageSource);
  await click('undo');
  assert.equal(await currentSource(), geometrySource);
  await checkPage(
    'undo removes placed image',
    "!document.querySelector('#canvas image[aria-label^=reference]')",
  );
  await click('redo');
  await checkPage(
    'redo restores rendered image',
    "!!document.querySelector('#canvas image[aria-label^=reference]')",
  );
  assert.deepEqual(await evaluate('pageErrors'), []);
  console.log(
    'PASS visual picker selection, exact insertion and undo, second plot routing, image paste, resize and byte-exact project export',
  );

  const keyPress = async (key, code, vkey) => {
    for (const type of ['keyDown', 'keyUp'])
      await page('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: vkey });
  };
  const searchShape = (name) =>
    evaluate(
      "(()=>{const search=document.querySelector('#shape-picker input'); search.value=" +
        JSON.stringify(name) +
        "; search.dispatchEvent(new Event('input',{bubbles:true}));search.focus()})()",
    );
  const shapeOnCanvas = () =>
    evaluate(
      "(async()=>{const {parseTikz}=await import('./source.mjs');return parseTikz(document.querySelector('#source').value).objects.map(({type,preset,text})=>[type,preset,text])})()",
    );
  await click('file');
  await click('new');
  await checkPage('empty page for the shape gallery', "!document.querySelector('#empty-state').hidden");
  const blankShapes = await currentSource();
  await press(await pointAt('#shape-tool'));
  await checkPage(
    'full visual shape gallery',
    "document.querySelectorAll('#shape-picker[open] button[data-preset] svg path').length>=60",
  );
  await keyPress('Escape', 'Escape', 27);
  await checkPage(
    'cancel restores shape trigger',
    "!document.querySelector('#shape-picker[open]') && document.activeElement.id==='shape-tool'",
  );
  assert.equal(await currentSource(), blankShapes);
  await click('source');
  await evaluate("document.querySelector('#canvas').focus()");
  await keyPress('s', 'KeyS', 83);
  await checkPage('Shapes keyboard shortcut', "!!document.querySelector('#shape-picker[open]')");
  await searchShape('database');
  await keyPress('Enter', 'Enter', 13);
  await checkPage(
    'drawing tool ready',
    "!document.querySelector('#shape-picker[open]') && document.activeElement.id==='canvas' && document.querySelector('#shape-tool').classList.contains('is-active')",
  );
  assert.equal(await evaluate("document.querySelector('#source-panel').hidden"), false);
  await press(await pointAt('#canvas'));
  await checkPage(
    'placed visual database',
    "document.querySelectorAll('#canvas [data-object-id]').length===1 && !document.querySelector('#shape-tool').classList.contains('is-active')",
  );
  assert.equal((await shapeOnCanvas())[0][1], 'database');
  const databaseSource = await currentSource();
  await click('close-source');
  await click('undo');
  assert.equal(await currentSource(), blankShapes);
  await click('redo');
  assert.equal(await currentSource(), databaseSource);
  await page('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 780,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await click('shapes');
  await checkPage(
    'phone bottom sheet and last used shape',
    `(()=>{const sheet=document.querySelector('#shape-picker[open]'); if(!sheet)return false; const r=sheet.getBoundingClientRect();return Math.abs(innerHeight-r.bottom)<4 && r.width<=innerWidth+1 && sheet.querySelector('[data-preset=database]')?.getAttribute('aria-pressed')==='true'})()`,
  );
  await searchShape('five-point');
  await press(await pointAt('#shape-picker [data-preset=five-point-star]'));
  await checkPage(
    'armed star tool on phone',
    "!document.querySelector('#shape-picker[open]') && document.activeElement.id==='canvas'",
  );
  const centerPoint = await pointAt('#canvas');
  const starStart = { x: centerPoint.x - 70, y: centerPoint.y - 75 },
    starEnd = { x: centerPoint.x + 34, y: centerPoint.y - 4 };
  await pointer('mousePressed', starStart);
  await pointer('mouseMoved', starEnd);
  await pointer('mouseReleased', starEnd);
  await checkPage('second preset placed', "document.querySelectorAll('#canvas [data-object-id]').length===2");
  assert.deepEqual(
    (await shapeOnCanvas()).map((o) => o[1]),
    ['database', 'five-point-star'],
  );
  await page('Emulation.clearDeviceMetricsOverride');
  const portableShapeSource = await readFile(await download('export-tex', '.tex'), 'utf8');
  const { parseTikz } = await import('../tikz/source.mjs');
  assert.deepEqual(
    parseTikz(portableShapeSource).objects.map((o) => o.preset),
    ['database', 'five-point-star'],
  );
  assert.deepEqual(await evaluate('pageErrors'), []);
  console.log(
    'PASS shape pull-up gallery, keyboard selection and cancel, tap-to-place, phone drag, undo/redo, and editable standalone TeX export',
  );

  // Open an advanced diagram by subject, then place a native surface beside it.
  const setControl = (label, value, event) =>
    evaluate(`(() => {
      const selector = ${JSON.stringify('[aria-label="' + label + '"]')};
      const control = document.querySelector('dialog[open] ' + selector) || document.querySelector(selector);
      if (!control) throw new Error('Missing control ' + selector);
      control.value = ${JSON.stringify(value)};
      control.dispatchEvent(new Event(${JSON.stringify(event)}, {bubbles:true}));
    })()`);
  const visibleExamples = () =>
    evaluate(
      "Array.from(document.querySelectorAll('.example-grid button:not([hidden])'), b => b.textContent)",
    );
  await click('file');
  await buttonByText('#file-dialog button', 'Examples');
  await checkPage('example collection controls', "!!document.querySelector('dialog.examples-gallery[open] [aria-label=\"Search examples\"]')");
  await setControl('Example collection', 'Featured', 'change');
  assert.deepEqual((await visibleExamples()).slice(0, 3), starterTitles);
  assert.deepEqual(await visibleExamples(), [
    ...starterTitles, kummerTitle, ellipticTitle, clusterTitle,
    'E8 Coxeter plane', 'Hopf fibers', 'Integral Apollonian packing',
  ]);
  await setControl('Example collection', 'All examples', 'change');
  await setControl('Search examples', 'exact rows', 'input');
  await setControl('Example collection', 'Starter', 'change');
  assert.deepEqual(await visibleExamples(), []);
  assert.equal(await evaluate("document.querySelector('.example-body [role=status]').hidden"), false);
  await setControl('Example collection', 'Advanced', 'change');
  assert.deepEqual(await visibleExamples(), ['Subquotient nine lemma']);
  await checkPage(
    'advanced example thumbnail',
    "document.querySelector('.example-grid button:not([hidden]) img')?.naturalWidth>0",
  );
  await buttonByText('.example-grid button:not([hidden])', 'Subquotient nine lemma');
  await checkPage(
    'editable advanced diagram',
    "document.querySelector('#document-title').value==='Subquotient nine lemma' && document.querySelectorAll('.dw-board .dg-arrow').length===24",
  );
  const neighbor = await currentSource();
  await click('inspector');
  await buttonByText('#inspector button', '3D scene…');
  await checkPage(
    'surface insertion preview',
    "!!document.querySelector('.s3-dialog[open] .s3-board [data-object] path')",
  );
  await setControl('Surface family', 'hyperbolic-paraboloid', 'change');
  await setControl('Z scale c', '1.75', 'change');
  assert.equal(await currentSource(), neighbor);
  await buttonByText('.s3-dialog button', 'Insert scene');
  const activeSurface = '.plot-host:not([hidden]) .s3';
  await checkPage(
    'inserted surface on its own canvas',
    `!document.querySelector('.s3-dialog[open]') && !!document.querySelector('${activeSurface} .s3-board [data-object] path')`,
  );
  const { sceneRanges } = await import('../tikz/scene3d-pictures.mjs');
  const withSurface = await currentSource();
  const [initialRange] = sceneRanges(withSurface);
  assert.equal(initialRange.model.objects[0].surface.id, 'hyperbolic-paraboloid');
  assert.equal(initialRange.model.objects[0].surface.c, 1.75);
  assert.ok(withSurface.slice(0, initialRange.start).includes(neighbor.trim()));
  await setControl('Z scale c', '2.25', 'change');
  const afterSurfaceEdit = await currentSource();
  const [editedRange] = sceneRanges(afterSurfaceEdit);
  assert.equal(editedRange.model.objects[0].surface.c, 2.25);
  assert.equal(afterSurfaceEdit.slice(0, editedRange.start), withSurface.slice(0, initialRange.start));
  assert.equal(afterSurfaceEdit.slice(editedRange.end), withSurface.slice(initialRange.end));
  for (const [action, expectedSource] of [
    ['undo', withSurface],
    ['undo', neighbor],
    ['redo', withSurface],
    ['redo', afterSurfaceEdit],
  ]) {
    await click(action);
    assert.equal(await currentSource(), expectedSource);
  }
  await checkPage(
    'surface controls restored by redo',
    `document.querySelector('${activeSurface} input[aria-label="Z scale c"]')?.valueAsNumber===2.25`,
  );
  await buttonByText(activeSurface + ' button', 'Done');
  await checkPage(
    'compiled diagram and surface',
    "!document.querySelector('.s3') && document.querySelector('.compiled-board').dataset.stale==='false' && !!document.querySelector('.compiled-figure img')",
  );
  assert.deepEqual(await evaluate('pageErrors'), []);
  console.log(
    'PASS example search and collections, advanced diagram, surface draft, native placement and editing, undo/redo and local proof',
  );

  await checkPage('sized proof', "parseFloat(document.querySelector('.compiled-figure img')?.style.width)>0");
  function inspectProofNavigation() {
    const board = document.querySelector('.compiled-figure'),
      image = board.querySelector('img');
    function rect() {
      const r = image.getBoundingClientRect(),
        inset = parseFloat(getComputedStyle(image).paddingLeft) + 1;
      return { x: r.x + inset, y: r.y + inset, w: r.width - 2 * inset, h: r.height - 2 * inset };
    }
    const start = rect(),
      cx = Math.round(start.x + start.w * 0.6),
      cy = Math.round(start.y + start.h * 0.4);
    const wheel = (dx, dy, ctrlKey) =>
      board.dispatchEvent(
        new WheelEvent('wheel', {
          deltaX: dx,
          deltaY: dy,
          ctrlKey,
          clientX: cx,
          clientY: cy,
          bubbles: true,
          cancelable: true,
        }),
      );
    board.focus();
    wheel(12, 17, false);
    const moved = rect();
    wheel(0, -14, true);
    const bigger = rect();
    const px = (cx - moved.x) / moved.w,
      py = (cy - moved.y) / moved.h;
    board.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true, cancelable: true }));
    return {
      dx: moved.x - start.x,
      dy: moved.y - start.y,
      ratio: bigger.w / moved.w,
      error: Math.hypot(bigger.x + px * bigger.w - cx, bigger.y + py * bigger.h - cy),
      fitError: Math.abs(rect().w - start.w) + Math.abs(rect().x - start.x),
    };
  }
  const proofNavigation = await evaluate('(' + inspectProofNavigation.toString() + ')()');
  assert.ok(Math.abs(proofNavigation.dx + 12) < 1 && Math.abs(proofNavigation.dy + 17) < 1);
  assert.ok(proofNavigation.ratio > 1.05 && proofNavigation.error < 1 && proofNavigation.fitError < 1);
  assert.equal(await currentSource(), afterSurfaceEdit);
  await evaluate(
    "document.querySelector('.compiled-figure').dispatchEvent(new KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true,cancelable:true}))",
  );
  await checkPage('keyboard canvas menu', "document.activeElement?.getAttribute('role') === 'menuitem'");
  await keyPress('End', 'End', 35);
  assert.equal(await evaluate('document.activeElement.textContent'), 'Zoom out');
  await keyPress('Escape', 'Escape', 27);
  assert.ok(await evaluate("document.activeElement.matches('.compiled-figure')"));
  await evaluate("location.hash='gestures'");
  await checkPage(
    'Mac gesture guide',
    "document.querySelector('dialog[open]')?.getAttribute('aria-label')==='Gestures and shortcuts'",
  );
  await evaluate("document.querySelector('dialog[open]').close()");
  assert.deepEqual(await evaluate('pageErrors'), []);
  console.log(
    'PASS two-axis proof navigation, centroid-anchored pinch, fit, source preservation and keyboard-accessible secondary menu',
  );
  await evaluate("location.hash='example=frenet-frame-of-a-helix'");
  await checkPage(
    'editable helix example',
    "document.querySelector('#document-title').value==='Frenet frame of a helix' && !!document.querySelector('.s3-board [data-object]')",
  );
  await buttonByText('.s3-tabs button', 'Scene');
  await buttonByText('.s3-panel button', 'Download PGFPlots .tex');
  const pgfPath = path.join(downloads, '3d-scene-pgfplots.tex');
  await waitFor('3D PGFPlots download', () => existsSync(pgfPath));
  const pgfFile = await readFile(pgfPath, 'utf8');
  assert.match(pgfFile, /\\begin\{axis\}/);
  assert.equal(sceneRanges(pgfFile)[0].model.objects.length, 8);
  const currentDOM = await page('DOM.getDocument');
  const upload = await page('DOM.querySelector', { nodeId: currentDOM.root.nodeId, selector: '#file-input' });
  await page('DOM.setFileInputFiles', { nodeId: upload.nodeId, files: [pgfPath] });
  await checkPage(
    'PGFPlots round trip opens native scene controls',
    "document.querySelector('#source').value.includes('!tikz-studio-scene3d-pgf ') && !!document.querySelector('.s3-panel [aria-label=\"t max\"]')",
  );
  const openedPGF = await currentSource();
  await setControl('t max', '4.25', 'change');
  const updatedPGF = await currentSource(),
    [exportedRange] = sceneRanges(updatedPGF);
  assert.ok(exportedRange.pgfPlots);
  assert.equal(exportedRange.model.objects[0].tmax, 4.25);
  assert.equal(updatedPGF.slice(0, exportedRange.start), openedPGF.slice(0, sceneRanges(openedPGF)[0].start));
  await click('undo');
  assert.equal(await currentSource(), openedPGF);
  await buttonByText('.s3-bar button', 'Done');
  await checkPage(
    'browser TeX proof of exported PGFPlots scene',
    "!document.querySelector('.s3-board') && document.querySelector('.compiled-board').dataset.stale==='false' && !!document.querySelector('.compiled-figure img')",
  );
  assert.deepEqual(await evaluate('pageErrors'), []);
  console.log(
    'PASS downloadable 3D PGFPlots, visual re-import, editing in original format, undo and freshly typeset proof',
  );

  await click('new');
  await checkPage('new figure starter collections', "!document.querySelector('#empty-state').hidden");
  const hybridTitles = [
    tropicalTitle, mckayTitle, kummerTitle, ellipticTitle, clusterTitle,
    'Stereographic circles', 'Logarithm helicoid', 'Saddle and level curves',
  ];
  for (const [collection, titles] of [
    ['Algebraic geometry', [clebschTitle, kummerTitle, ellipticTitle]],
    ['3D', [clebschTitle, 'Hopf fibers', 'Two rulings of a hyperboloid']],
    ['3D + 2D', [tropicalTitle, mckayTitle, clusterTitle]],
    ['2D', ['E8 Coxeter plane', 'Integral Apollonian packing', 'Cayley conformal grid']],
    ['Featured', starterTitles],
  ]) {
    await buttonByText('.start-collections button', collection);
    assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.start-examples a'), a => a.textContent)"), titles);
    assert.equal(await evaluate("document.querySelector('.start-collections [aria-pressed=true]').textContent"), collection);
  }
  await click('file');
  await buttonByText('#file-dialog button', 'Examples');
  await checkPage('hybrid gallery filter', "!!document.querySelector('.examples-gallery[open] [aria-label=\"Example collection\"]')");
  await setControl('Example collection', '3D + 2D', 'change');
  assert.deepEqual(await visibleExamples(), hybridTitles);
  await buttonByText('.example-grid button:not([hidden])', 'Saddle and level curves');
  await checkPage('hybrid saddle scene', "document.querySelector('#document-title').value==='Saddle and level curves' && !!document.querySelector('[aria-label=\"Edit scene object\"]')");
  const originalHybrid = await currentSource();
  const readInset = source => sceneRanges(source)[0].model.objects.find(o => o.kind === 'inset');
  const originalInset = readInset(originalHybrid);
  const linkedIndex = originalInset.items.findIndex(item => item.kind === 'projection');
  assert.notEqual(linkedIndex, -1);
  async function openContourEditor() {
    await setControl('Edit scene object', originalInset.id, 'change');
    await buttonByText('.s3-panel button', 'Edit 2D plot…');
    await checkPage('inset drafting canvas', "!!document.querySelector('.inset-dialog[open] .inset-sketch rect')");
  }
  await openContourEditor();
  await setControl('Inset element', String(linkedIndex), 'change');
  assert.equal(await evaluate("document.querySelector('[aria-label=\"Projection source\"]').value"), originalInset.items[linkedIndex].sourceId);
  assert.deepEqual(await evaluate("Array.from(document.querySelector('[aria-label=\"Projection plane\"]').options, o => o.value)"), ['xy', 'xz', 'yz']);
  await setControl('Projection plane', 'xz', 'change');
  await setControl('Add inset element', 'point', 'change');
  const plotClick = await evaluate(`(() => {
    const board = document.querySelector('.inset-sketch'), frame = board.querySelector('rect').getBBox();
    const click = new DOMPoint(frame.x + .25 * frame.width, frame.y + .25 * frame.height).matrixTransform(board.getScreenCTM());
    return {x:click.x, y:click.y};
  })()`);
  await press(plotClick);
  await checkPage('placed editable inset point', "!!document.querySelector('.inset-dialog[open] [aria-label=\"TeX label\"]')");
  const placedXY = await evaluate("['x','y'].map(k => document.querySelector('.inset-dialog[open] [aria-label=\"'+k+'\"]').valueAsNumber)");
  assert.ok(Math.abs(placedXY[0] - (.75 * originalInset.xmin + .25 * originalInset.xmax)) < .04);
  assert.ok(Math.abs(placedXY[1] - (.25 * originalInset.ymin + .75 * originalInset.ymax)) < .04);
  await setControl('x', '-0.82', 'change');
  await setControl('y', '1.24', 'change');
  await setControl('TeX label', 'Q_{7}', 'change');
  assert.equal(await currentSource(), originalHybrid);
  await buttonByText('.inset-dialog[open] footer button', 'Apply to scene');
  await checkPage('applied inset draft', "!document.querySelector('.inset-dialog[open]')");
  const updatedHybrid = await currentSource(), updatedInset = readInset(updatedHybrid);
  assert.equal(updatedInset.items.length, originalInset.items.length + 1);
  assert.equal(updatedInset.items[linkedIndex].plane, 'xz');
  const addedPoint = updatedInset.items.at(-1);
  assert.equal(addedPoint.kind, 'point');
  assert.deepEqual(addedPoint.at, [-.82, 1.24]);
  assert.equal(addedPoint.text, 'Q_{7}');
  assert.match(updatedHybrid, /\\node\[[^\n]*\{\$Q_\{7\}\$\};/);
  await openContourEditor();
  await setControl('Inset element', String(updatedInset.items.length - 1), 'change');
  await setControl('TeX label', 'R_{8}', 'change');
  await buttonByText('.inset-dialog[open] footer button', 'Cancel');
  assert.equal(await currentSource(), updatedHybrid);
  await click('undo');
  assert.equal(await currentSource(), originalHybrid);
  await click('redo');
  assert.equal(await currentSource(), updatedHybrid);
  await buttonByText('.s3-bar button', 'Done');
  await checkPage('browser TeX proof of the edited hybrid figure',
    "!document.querySelector('.s3-board') && document.querySelector('.compiled-board')?.dataset.stale==='false' && document.querySelector('.compiled-figure img')?.naturalWidth>0");
  assert.deepEqual(await evaluate('pageErrors'), []);
  console.log('PASS starter collection filters, hybrid gallery, linked projection, visual inset point placement, editable TeX, atomic undo/redo and freshly typeset proof');

  await evaluate("location.hash='algebraic-geometry-examples'");
  await checkPage(
    'algebraic geometry gallery deep link',
    "document.querySelector('.examples-gallery[open] [aria-label=\"Example collection\"]')?.value==='Algebraic geometry'",
  );
  const algebraicExamples = await visibleExamples();
  for (const title of [clebschTitle, tropicalTitle, kummerTitle, ellipticTitle, clusterTitle, 'Elliptic curve family'])
    assert.ok(algebraicExamples.includes(title), title);
  assert.ok(!algebraicExamples.includes(mckayTitle));
  await setControl('Search examples', 'Plucker hexagon', 'input');
  assert.deepEqual(await visibleExamples(), [clusterTitle]);
  await buttonByText('.example-grid button:not([hidden])', clusterTitle);
  await checkPage(
    'editable Grassmannian exchange graph',
    "document.querySelector('#document-title').value==='Grassmannian cluster mutations' && !!document.querySelector('.s3-board [data-object]')",
  );
  const originalCluster = await currentSource();
  const clusterObjects = source => sceneRanges(source)[0].model.objects;
  const flipId = 'flip-26-36-46_26-35-36', exchangeId = 'exchange-26-35-36_26-36-46';
  const expectedRelation = 'p_{35}p_{46}=p_{34}p_{56}+p_{36}p_{45}';
  const initialCharts = clusterObjects(originalCluster).filter(o => o.kind === 'inset');
  assert.equal(initialCharts.length, 1);
  assert.ok(!initialCharts.some(o => o.id === exchangeId));
  async function openClusterFlip() {
    await setControl('Edit scene object', flipId, 'change');
    await buttonByText('.s3-panel button', 'Explore cluster flip…');
    await checkPage('hexagon for the selected edge', "!!document.querySelector('.inset-dialog[open] .inset-sketch [data-item]')");
    assert.equal(await evaluate("document.querySelector('.inset-dialog[open] h2').textContent"), 'Hexagon · 46 ↔ 35');
  }
  await openClusterFlip();
  const relationIndex = await evaluate(`Array.from(document.querySelector('.inset-dialog[open] [aria-label="Inset element"]').options)
    .find(o => o.textContent === 'Plücker exchange relation')?.value`);
  assert.ok(relationIndex);
  await setControl('Inset element', relationIndex, 'change');
  assert.equal(await evaluate("document.querySelector('.inset-dialog[open] [aria-label=\"TeX label\"]').value"), expectedRelation);
  await buttonByText('.inset-dialog[open] footer button', 'Cancel');
  assert.equal(await currentSource(), originalCluster);
  await openClusterFlip();
  await buttonByText('.inset-dialog[open] footer button', 'Add to scene');
  await checkPage('cluster flip added', "!document.querySelector('.inset-dialog[open]')");
  const withExchange = await currentSource();
  const charts = clusterObjects(withExchange).filter(o => o.kind === 'inset');
  assert.equal(charts.length, 2);
  const chart = charts.find(o => o.id === exchangeId);
  assert.deepEqual(charts.find(o => o.id === initialCharts[0].id), initialCharts[0]);
  assert.equal(chart.items.find(item => item.name === 'Plücker exchange relation').text, expectedRelation);
  assert.ok(withExchange.split('\n').some(line => line.startsWith('\\node[') && line.includes('{$' + expectedRelation + '$}')));
  await click('undo');
  assert.equal(await currentSource(), originalCluster);
  assert.deepEqual(await evaluate('pageErrors'), []);
  console.log('PASS algebraic geometry deep link, mathematical keyword search, selected cluster edge, actual Plücker relation, cancel and undoable native TikZ insertion');
} catch (error) {
  if (evaluate) {
    const state = await evaluate(
      "({status:document.querySelector('#status')?.textContent,errors:window.pageErrors})",
    ).catch(() => null);
    if (state) console.error('Editor state:', state);
  }
  if (stderr) console.error(stderr);
  throw error;
} finally {
  if (chrome) {
    chrome.kill();
    await chromeExit;
  }
  server.closeAllConnections();
  if (server.listening) await new Promise((resolve) => server.close(resolve));
  await rm(temporary, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
