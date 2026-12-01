// Regenerate the catalog thumbnail sprite after changing preset geometry.
import { readFile, writeFile } from 'node:fs/promises';
import { library } from '../tikz/scene3d-presets.mjs';
import { thumbnailArt } from '../tikz/scene3d-preset-art.mjs';
const target = new URL('../tikz/scene3d-presets.svg', import.meta.url);
const symbols = library.map(
  (item) => '<symbol id="' + item.id + '" viewBox="0 0 110 72">' + thumbnailArt(item) + '</symbol>',
);
const svg = '<svg xmlns="http://www.w3.org/2000/svg">\n' + symbols.join('\n') + '\n</svg>\n';
if (process.argv.includes('--check')) {
  if ((await readFile(target, 'utf8')) !== svg) throw new Error('Regenerate the 3D preset thumbnails.');
} else await writeFile(target, svg);
console.log(library.length + ' preset thumbnails, ' + Math.ceil(svg.length / 1024) + ' KiB');
