import { bitmapFiles } from './compiler-raster.mjs';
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

self.onmessage = async ({ data }) => {
  try {
    enginePromise ??= initialize();
    const engine = await enginePromise;
    let result;
    // Each TeX invocation has a fresh working directory, but MetaPost keeps
    // uploaded files on its host instance until removeFiles() is called.
    try {
      const bitmaps = data.output === 'svg' && bitmapFiles(data.assets);
      const document = bitmaps ? '\\PassOptionsToPackage{dvisvgm}{graphics}' + data.document : data.document;
      result = await engine.latex(document, {
        engine: 'latex',
        output: data.output,
        files: bitmaps || data.assets,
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
        log: result.texLog,
      });
      return;
    }
    self.postMessage(
      {
        id: data.id,
        svg: result.pages?.[0],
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
