// A series-only file may be an independent snippet or the body of its
// caller's axis. Keep the synthetic editing frame out of either source.
import { readPlot, writePlot } from './plot-model.mjs';
import { axesIn, group, maskTex, plotEnvironmentKind, skip } from './plot-tex.mjs';
import { preambleEnd, tikzPictures } from './tex-import.mjs';

export { containsPlotSeries } from './plot-tex.mjs';

function frame(source, context) {
  const text = maskTex(source);
  // An unfinished environment still belongs to its author. A series in a
  // polaraxis or groupplot has a different coordinate system from this frame.
  const kind = plotEnvironmentKind(text);
  if (kind === 'axis' || (!kind && context !== 'inside-axis' && !/^% !tikz-studio axis /m.test(source)))
    return null;
  const pictures = tikzPictures(text);
  const picture = pictures.length === 1 && pictures[0].complete ? pictures[0] : null;
  if (pictures.length && !picture) return null;
  if (!picture && /\\documentclass\b/.test(text)) return null;
  // Metadata comments precede their native plot and must stay inside the
  // virtual axis, even when its first native line is a parameter declaration.
  const tagged = source.search(/^[ \t]*% !tikz-studio /m);
  const preamble = preambleEnd(text);
  const start = picture
    ? (group(text, skip(text, picture.body), '[', ']')?.end ?? picture.body)
    : Math.min(preamble, tagged < 0 ? preamble : tagged);
  const end = picture?.end ?? source.length;
  return {
    source:
      source.slice(0, start) +
      '\\begin{axis}\n' +
      source.slice(start, end) +
      '\n\\end{axis}' +
      source.slice(end),
    picture,
  };
}

export function readEditablePlot(source, assets = {}, context) {
  source = String(source || '');
  const v = frame(source, context);
  return readPlot(v?.source ?? source, assets);
}

export function writeEditablePlot(source, model, assets = {}, context) {
  source = String(source || '');
  const v = frame(source, context);
  if (!v) return writePlot(source, model, assets, { insertion: context });
  const original = readPlot(v.source, assets).axes[0];
  const axis = model.axes.find((a) => a.id === original.id);
  const sameFrame =
    model.axes.length === 1 &&
    axis &&
    JSON.stringify(axis.config) === JSON.stringify(original.config) &&
    axis.name === original.name;
  if (!sameFrame && (context === 'inside-axis' || context === 'mixed')) {
    throw new Error(
      'Open the file containing the enclosing axis to change its settings or add a panel. Curves and annotations can be edited in this file.',
    );
  }
  const edited = writePlot(v.source, model, assets);
  if (edited === v.source) return source;
  const frames = axesIn(edited);
  if (!frames.length) return edited;
  const first = frames[0],
    last = frames.at(-1);
  if (sameFrame && !v.picture) {
    const inner = edited.slice(first.body, first.close).replace(/^\n/, '').replace(/\n$/, '');
    return edited.slice(0, first.start) + inner + edited.slice(first.end);
  }
  if (v.picture || context === 'inside-picture') return edited;
  return (
    edited.slice(0, first.start) +
    '\\begin{tikzpicture}\n' +
    edited.slice(first.start, last.end) +
    '\n\\end{tikzpicture}' +
    edited.slice(last.end)
  );
}
