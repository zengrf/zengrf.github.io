import { sceneGeometry, validateScene } from './scene3d-model.mjs';
import { pathStyle, nativeColor, sceneMathLabel, sceneTriple } from './scene3d-tex.mjs';
import { readSceneMetadata, writeSceneMetadata } from './scene3d-metadata.mjs';
import { prepareTeX } from './tex-import.mjs';
import { download } from './documents.mjs';

export const scenePGFMarker = '% !tikz-studio-scene3d-pgf ';
export const readPGFScene = (input) => readSceneMetadata(input, scenePGFMarker);

const number = (v) => String(Number(v.toFixed(6)));
export function scenePGFPicture(input) {
  const scene = validateScene(input);
  const { paths, marks, paint, basis, bounds } = sceneGeometry(scene);
  const span = Math.max(bounds.right - bounds.left, bounds.top - bounds.bottom, 1);
  const scale = scene.camera ? 1 : Math.min(1, 8 / span);
  const axes = ['x', 'y', 'z'];
  const limits = axes.map(() => [Infinity, -Infinity]);
  function include(point) {
    point.forEach((x, i) => {
      limits[i][0] = Math.min(limits[i][0], x);
      limits[i][1] = Math.max(limits[i][1], x);
    });
  }
  for (const path of paths) for (const vertex of path.xyz) include(vertex);
  for (const m of marks) include(m.xyz);
  const options = ['hide axis', 'clip=false', 'scale mode=none', 'unbounded coords=jump'];
  axes.forEach((a, i) => {
    let [min, max] = limits[i];
    if (!Number.isFinite(min)) {
      min = -1;
      max = 1;
    } else if (Math.abs(max - min) < 1e-6) {
      min--;
      max++;
    }
    if (number(min) === number(max)) max = min + 1;
    options.push(
      a + 'min=' + number(min),
      a + 'max=' + number(max),
      a + '={(' + basis[i].map((q) => number(q * scale) + 'cm').join(',') + ')}',
    );
  });
  const frame = '\\begin{tikzpicture}' + (scene.camera ? '' : '[line join=round,line cap=round]') + '\n';
  const lines = ['\\begin{axis}[\n  ' + options.join(',\n  ') + '\n]'];
  let batch = '',
    coordinates = [];
  function flush(closed = false) {
    if (!coordinates.length) return;
    lines.push(
      '\\addplot3[no marks,forget plot,' +
        batch +
        '] coordinates {\n' +
        coordinates.join('\n') +
        '\n}' +
        (closed ? ' -- cycle' : '') +
        ';',
    );
    coordinates = [];
  }
  function mark(m) {
    const pos = '(axis cs:' + m.xyz.map(number).join(',') + ')';
    const color = nativeColor(m.ink);
    const opacity = m.opacity < 1 ? ',opacity=' + number(m.opacity) : '';
    // PGFPlots defers plot marks to the foreground. A native screen-space
    // disk drawn at axis cs retains its exact radius and scene painter order.
    if (m.kind === 'point')
      lines.push(
        '\\fill[fill=' +
          color +
          opacity +
          '] ' +
          pos +
          ' circle[radius=' +
          number((m.radius * 72.27) / 96) +
          'pt];',
      );
    if (m.text)
      lines.push(
        '\\node[text=' +
          color +
          opacity +
          (m.kind === 'point' ? ',anchor=south west' : '') +
          '] at ' +
          pos +
          ' {' +
          sceneMathLabel(m.text) +
          '};',
      );
  }
  for (const p of paint) {
    if (p.kind === 'point' || p.kind === 'label') {
      flush();
      mark(p);
      continue;
    }
    if (p.xyz.length < 2 || (!p.width && !p.fill)) continue;
    const style = pathStyle(p) + (p.width ? '' : ',draw=none');
    // Translucent intersecting paths must composite individually. Disconnected
    // opaque strokes can share one plot, separated by PGFPlots' explicit jump.
    const isolated = p.closed || p.fill || p.arrow || p.opacity < 1;
    if (isolated || batch !== style) flush();
    if (coordinates.length) coordinates.push('(nan,nan,nan)');
    batch = style;
    for (const vertex of p.xyz) coordinates.push(sceneTriple(vertex));
    if (isolated) flush(p.closed);
  }
  flush();
  lines.push('\\end{axis}', '\\end{tikzpicture}');
  return writeSceneMetadata(scenePGFMarker, scene, frame, lines.join('\n'));
}

export const scenePGFPlots = (scene) => prepareTeX(scenePGFPicture(scene)).document;

export function downloadPGFScene(model) {
  download('3d-scene-pgfplots.tex', scenePGFPlots(model), 'application/x-tex');
}
