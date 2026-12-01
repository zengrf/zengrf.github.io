import { validateScene } from './scene3d-model.mjs';
import { hash } from './plot-tex.mjs';

const maxMetadata = 40 * 1024 * 1024;
function encodeMetadata(scene) {
  // Keep every TeX input line short, and keep literal carets from becoming
  // TeX's ^^ character notation. Each metadata line remains an ordinary comment.
  return JSON.stringify(scene).replace(
    /[\^\u007f-\uffff]/g,
    (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'),
  );
}

// Keep ordinary TeX independently usable while permitting safe visual re-editing.
export function writeSceneMetadata(marker, model, frame, body) {
  const continuation = marker.trimEnd() + '+ ';
  const json = encodeMetadata(model);
  if (json.length > maxMetadata) throw new Error('This scene exceeds the project size limit.');
  const chunks = json.match(/.{1,512}/g);
  const header = marker + hash(json + '\n' + frame + body) + ' ' + chunks.shift() + '\n';
  return frame + header + chunks.map((s) => continuation + s + '\n').join('') + body + '\n';
}

export function readSceneMetadata(input, marker) {
  if (typeof input !== 'string' || !input.includes(marker)) return null;
  const continuation = marker.trimEnd() + '+ ';
  const lines = input.trim().replace(/\r\n?/g, '\n').split('\n');
  const i = lines.findIndex((line) => line.startsWith(marker));
  if (i < 0) return null;
  const first = /^([a-z0-9]+) (.{1,512})$/.exec(lines[i].slice(marker.length));
  if (!first) return null;
  let end = i + 1,
    json = first[2];
  while (lines[end]?.startsWith(continuation)) {
    json += lines[end++].slice(continuation.length);
    if (json.length > maxMetadata) return null;
  }
  const body = [...lines.slice(0, i), ...lines.slice(end)].join('\n');
  if (hash(json + '\n' + body) !== first[1]) return null;
  try {
    return validateScene(JSON.parse(json));
  } catch {
    return null;
  }
}
