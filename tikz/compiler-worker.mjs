import { bitmapFiles } from './compiler-raster.mjs';
import { quiverFiles } from './compiler-quiver.mjs';
import { MetaPost } from './tex-engine/index.js';

const decoder = new TextDecoder();
const engineUrl = new URL('./tex-engine/', import.meta.url);
const bundles = [
  'core',
  'cm-tfm',
  'cm-type1',
  'tex-plain',
  'latex-core',
  'latex-extra',
  'lm-fonts',
  'ps-fonts',
];
let enginePromise;

async function loadEngine() {
  try {
    return await initialize();
  } catch (error) {
    if (!/fetch|network|load the local TeX packages/i.test(error.message)) throw error;
    await new Promise((resolve) => setTimeout(resolve, 400));
    return initialize();
  }
}

async function initialize() {
  const response = await fetch(new URL('texmf.pack.gz', engineUrl));
  if (!response.ok) throw new Error('Could not load the local TeX packages.');
  const data = new Uint8Array(await response.arrayBuffer());
  // Some static hosts automatically decode .gz responses.
  const decoded =
    data[0] === 0x1f && data[1] === 0x8b
      ? new Uint8Array(
          await new Response(
            new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip')),
          ).arrayBuffer(),
        )
      : data;
  const headerLength = new DataView(decoded.buffer).getUint32(0, true);
  const index = JSON.parse(decoder.decode(decoded.subarray(4, 4 + headerLength)));
  const dataOffset = 4 + headerLength;
  const read = (url) => {
    const key = new URL(url).pathname.split('/bundles/')[1];
    if (!Object.hasOwn(index, key)) throw new Error(`TeX package file unavailable: ${key}`);
    const [offset, length] = index[key];
    return decoded.subarray(dataOffset + offset, dataOffset + offset + length);
  };
  return MetaPost.create({
    worker: false,
    bundles,
    bundleBaseUrl: new URL('bundles/', engineUrl).href,
    bundleIO: {
      fetch: async (url) => read(url),
      fetchSync: read,
      fetchJson: async (url) => JSON.parse(decoder.decode(read(url))),
    },
    // This distribution uses pdfTeX. Prevent the upstream optional LuaTeX import.
    modules: {
      luatex: () => {
        throw new Error('LuaLaTeX requires a desktop TeX installation.');
      },
    },
    snapshot: 'none',
    ghostscript: false,
    logLevel: 'silent',
  });
}

// pdfTeX reports a line relative to its current input. Its transcript records
// opened files with parentheses, including a nested input still open at '!'.
function diagnosticFile(log, assets) {
  const before = (log || '').split(/^! /m, 1)[0];
  const stack = [];
  for (const m of before.matchAll(/\((?:"([^"]+)"|([^\s()]+))?|\)/g)) {
    if (m[0] === ')') stack.pop();
    else stack.push((m[1] || m[2] || '').replace(/^(?:\.\/|\/work\/)/, ''));
  }
  return stack.reverse().find((name) => Object.hasOwn(assets, name)) || '';
}
self.onmessage = async ({ data }) => {
  try {
    enginePromise ??= loadEngine();
    const engine = await enginePromise;
    let result;
    // Each TeX invocation has a fresh working directory, but MetaPost keeps
    // uploaded files on its host instance until removeFiles() is called.
    try {
      const files = await quiverFiles(data.document, data.assets);
      const bitmaps = data.output === 'svg' && bitmapFiles(files);
      const document = bitmaps ? '\\PassOptionsToPackage{dvisvgm}{graphics}' + data.document : data.document;
      let jobName = 'doc';
      while (Object.keys(data.assets).some((name) => name.startsWith(jobName + '.'))) jobName += '_';
      result = await engine.latex(document, {
        jobName,
        engine: 'latex',
        output: data.output,
        files: bitmaps || files,
      });
    } finally {
      await engine.removeFiles();
    }
    const issue = result.diagnostics.find((d) => d.severity === 'error' || d.severity === 'fatal');
    if (
      issue ||
      result.status === 'error' ||
      result.status === 'fatal' ||
      !(result.pdf || result.pages?.[0])
    ) {
      self.postMessage({
        id: data.id,
        error: issue?.message || result.texLog?.match(/^! (.+)/m)?.[1] || 'TeX produced no figure.',
        line: issue?.line,
        file: diagnosticFile(result.texLog, data.assets),
        log: result.texLog,
      });
      return;
    }
    self.postMessage(
      {
        id: data.id,
        pages: result.pages,
        pdf: result.pdf,
        log: result.texLog,
        diagnostics: result.diagnostics,
      },
      result.pdf ? [result.pdf.buffer] : [],
    );
  } catch (error) {
    enginePromise = undefined;
    self.postMessage({ id: data.id, error: error.message });
  }
};
