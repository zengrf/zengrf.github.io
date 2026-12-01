import { editablePictures } from './source.mjs';
import { surfaceMarker, readSurface } from './surface-model.mjs';
import { sceneDefaults, objectDefaults } from './scene3d-model.mjs';
import { scenePGFMarker, readPGFScene, scenePGFPicture } from './scene3d-pgf.mjs';
import { sceneMarker, readScene, importScene, sceneTeX } from './scene3d-tex.mjs';

export function surfaceToScene(surface) {
  const object = objectDefaults('surface', surface.id);
  object.surface = { ...surface };
  object.id = 'surface-1';
  return {
    ...sceneDefaults(),
    axes: surface.axes,
    azimuth: surface.azimuth,
    elevation: surface.elevation,
    objects: [object],
  };
}
const triple =
  /\(\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?\s*,\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?\s*,/;
function plausible(source) {
  return (
    source.includes(sceneMarker) ||
    source.includes(scenePGFMarker) ||
    source.includes(surfaceMarker) ||
    triple.test(source)
  );
}
export function readScenePicture(code, prefix = '') {
  if (code.includes(scenePGFMarker)) return readPGFScene(code);
  if (code.includes(sceneMarker)) return readScene(code);
  if (code.includes(surfaceMarker)) {
    const surface = readSurface(code);
    return surface ? surfaceToScene(surface) : null;
  }
  return triple.test(code) ? importScene(code, prefix) : null;
}
let previous, ranges;
export function sceneRanges(source) {
  if (previous === source) return ranges;
  const result = [];
  if (plausible(source)) {
    for (const [pictureIndex, picture] of editablePictures(source).entries()) {
      if (picture.inline || !picture.complete) continue;
      const end = source.indexOf('}', picture.end) + 1;
      const code = source.slice(picture.start, end);
      const model = readScenePicture(
        code,
        code.includes('tdplot_main_coords') ? source.slice(0, picture.start) : '',
      );
      if (model)
        result.push({
          pictureIndex,
          start: picture.start,
          end,
          model,
          pgfPlots: code.includes(scenePGFMarker),
        });
    }
  }
  previous = source;
  ranges = result;
  return result;
}

export function replaceScenePicture(source, range, next) {
  const code = range.pgfPlots ? scenePGFPicture(next) : sceneTeX(next);
  return source.slice(0, range.start) + code.trim() + source.slice(range.end);
}
