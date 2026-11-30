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
const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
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
    if (exceptionDetails)
      throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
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
    await click('file');
    await click(action);
    const name = await waitFor(extension + ' download', async () =>
      (await readdir(downloads)).find((name) => name.endsWith(extension)),
    );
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
  await click('examples');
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
    return [form.querySelector('select').value, spacing.valueAsNumber, weight.valueAsNumber, form.querySelector('input[type=range]').valueAsNumber];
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
    "!document.querySelector('#empty-state').hidden && document.querySelector('#source').value!==" +
      expected,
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
    const source = '\\begin{tikzpicture}\\begin{axis}\\addplot table[x=x,y=y,col sep=comma] {isolated.csv};\\end{axis}\\end{tikzpicture}';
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
