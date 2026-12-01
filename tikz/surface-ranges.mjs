import { editablePictures } from './source.mjs';
import { readSurface, surfaceMarker } from './surface-model.mjs';

// Keep the original offsets. Editing one surface in a paper must preserve its
// siblings, macros, comments and document layout.
let previous,
  matches = [];
export function surfaceRanges(source) {
  if (!source.includes(surfaceMarker)) return [];
  if (source === previous) return matches;
  const result = [];
  for (const [pictureIndex, picture] of editablePictures(source).entries()) {
    if (picture.inline || !picture.complete) continue;
    const end = source.indexOf('}', picture.end) + 1;
    const code = source.slice(picture.start, end);
    if (!code.includes(surfaceMarker)) continue;
    const model = readSurface(code);
    if (model) result.push({ pictureIndex, start: picture.start, end, model });
  }
  previous = source;
  matches = result;
  return result;
}

// The ordinal identifies the picture in one version of the document only.
// Follow exact native source across edits, including past intervening ordinary pictures.
export function relocateSurface(before, after, index, getRanges = surfaceRanges) {
  const original = getRanges(before);
  const active = original.find((range) => range.pictureIndex === index);
  if (!active) return;
  if (before === after) return index;
  const code = before.slice(active.start, active.end);
  const samePicture = (source, range) =>
    range.end - range.start === code.length && source.startsWith(code, range.start);
  const candidates = getRanges(after).filter((range) => samePicture(after, range));
  if (!candidates.length) return;
  const copies = original.filter((range) => samePicture(before, range)).length;
  if (copies !== candidates.length) return;
  if (copies === 1) return candidates[0].pictureIndex;
  const sameSlot = candidates.find((range) => range.pictureIndex === index);
  if (
    sameSlot &&
    (before.slice(0, active.end) === after.slice(0, sameSlot.end) ||
      before.slice(active.start) === after.slice(sameSlot.start))
  )
    return index;
}
