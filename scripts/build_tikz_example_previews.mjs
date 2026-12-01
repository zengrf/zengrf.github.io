// Regenerate after changing a built-in example. Requires latex and dvisvgm on PATH.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { studioExamples, examplePreviewName } from '../tikz/examples-gallery.mjs';
import { prepareTeX } from '../tikz/tex-import.mjs';

const wanted = new Set(process.argv.slice(2));
const examples = wanted.size
  ? studioExamples.filter(([title]) => wanted.has(examplePreviewName(title).slice(0, -4)))
  : studioExamples;
if (wanted.size && examples.length !== wanted.size) throw new Error('Use the example filename without .svg.');
const output = fileURLToPath(new URL('../tikz/example-previews/', import.meta.url));
const temp = mkdtempSync(join(tmpdir(), 'tikz-examples-'));
mkdirSync(output, { recursive: true });
try {
  for (const [title, loader] of examples) {
    const source = typeof loader === 'function' ? await loader() : loader;
    // The system latex defaults to a PostScript driver. Emit SVG drawing
    // specials directly so curves, transformations and arrowheads survive.
    const drivers = String.raw`\PassOptionsToPackage{dvisvgm}{graphics}\PassOptionsToPackage{dvisvgm}{color}\def\pgfsysdriver{pgfsys-dvisvgm.def}`;
    writeFileSync(join(temp, 'figure.tex'), drivers + '\n' + prepareTeX(source).document);
    execFileSync('latex', ['-interaction=batchmode', '-halt-on-error', 'figure.tex'], { cwd: temp });
    execFileSync(
      'dvisvgm',
      [
        '--no-fonts',
        '--exact',
        '--bbox=min',
        '--precision=3',
        '--verbosity=0',
        '--output=figure.svg',
        'figure.dvi',
      ],
      { cwd: temp },
    );
    const svg = readFileSync(join(temp, 'figure.svg'), 'utf8').replace(/<!--[\s\S]*?-->\s*/g, '');
    if (!/<path\b/.test(svg.split('</defs>').at(-1))) throw new Error('Missing drawing paths in ' + title);
    writeFileSync(join(output, examplePreviewName(title)), svg);
    console.log(title);
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
