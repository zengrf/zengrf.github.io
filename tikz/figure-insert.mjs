import { surfaceMarker } from './surface-model.mjs';
import { sceneTeX } from './scene3d-tex.mjs';
import { readScenePicture } from './scene3d-pictures.mjs';
import { editablePictures, parseTikz } from './source.mjs';
import { listDiagrams } from './diagram-model.mjs';
import { axesIn, axisIs3D, group, maskTex, patch, skip } from './plot-tex.mjs';
import { documentLayout, preambleEnd, prepareTeX, tikzScopes } from './tex-import.mjs';
import { expandTeXShorthands } from './math-shorthand.mjs';
import { expandTeXAssets, isTeXInput } from './shorthand-files.mjs';
import { safePath, uid } from './documents.mjs';
import { rasterInfo } from './raster-info.mjs';

const utf8 = new TextDecoder(),
  encode = new TextEncoder();
const picture = (body) => '\\begin{tikzpicture}\n' + body + '\n\\end{tikzpicture}';
const kinds = {
  scene3d: '3D scene',
  surface: 'Surface plot',
  geometry: 'Drawing',
  plot: 'Plot',
  diagram: 'Diagram',
  compiled: 'Figure',
};
const isSource = (name) => /\.(?:tex|tikz|pgf|ltx|latex|sty|cls|def)$/i.test(name);

function parts(source) {
  const mask = maskTex(source);
  const layout = documentLayout(mask);
  if (layout.begin !== undefined) {
    if (layout.end === undefined) throw new Error('Finish the source document before inserting a figure.');
    const after = layout.begin + /^\\begin\s*\{document\}/.exec(mask.slice(layout.begin))[0].length;
    return {
      prefix: source.slice(0, after),
      preamble: source.slice(0, layout.begin),
      body: source.slice(after, layout.end),
    };
  }
  if (layout.hasClass) throw new Error('The source document is missing its document environment.');
  const after = preambleEnd(mask);
  return { prefix: source.slice(0, after), preamble: source.slice(0, after), body: source.slice(after) };
}

const arity = {
  usepackage: 1,
  RequirePackage: 1,
  usetikzlibrary: 1,
  usepgflibrary: 1,
  usepgfplotslibrary: 1,
  PassOptionsToPackage: 2,
  definecolor: 3,
  providecolor: 3,
  colorlet: 2,
  tikzset: 1,
  tikzcdset: 1,
  pgfplotsset: 1,
  tdplotsetmaincoords: 2,
  pgfkeys: 1,
  pgfmathsetmacro: 2,
  pgfmathtruncatemacro: 2,
  pgfplotstableread: 1,
  newcommand: 2,
  renewcommand: 2,
  providecommand: 2,
  DeclareRobustCommand: 2,
  DeclareMathOperator: 2,
  def: 1,
  edef: 1,
  gdef: 1,
  xdef: 1,
  graphicspath: 1,
  DeclareGraphicsExtensions: 1,
  input: 1,
  RequirePackageWithOptions: 1,
  newenvironment: 3,
  renewenvironment: 3,
  tikzstyle: 1,
};
const loaders = new Set([
  'usepackage',
  'RequirePackage',
  'RequirePackageWithOptions',
  'usetikzlibrary',
  'usepgflibrary',
  'usepgfplotslibrary',
  'PassOptionsToPackage',
]);
const primitive = /^[egx]?def$/;
const macros =
  /^(?:newcommand|renewcommand|providecommand|DeclareRobustCommand|DeclareMathOperator|pgfmath(?:truncate|set)macro|[egx]?def)$/;
const figurePackageUse = {
  'tikz-3dplot': /\\tdplot[a-zA-Z]+\b|\btdplot_(?:main|rotated)_coords\b/,
  'tikz-cd': /tikzcd|commutative diagrams|\\arrow\b/,
  pgfplots: /(?:axis|groupplot)\}|\\(?:addplot|pgfplots|usepgfplotslibrary)/,
  geometry: /\\(?:geometry|newgeometry|restoregeometry)\b/,
  fancyhdr: /\\fancy[a-z]+/,
  titlesec: /\\(?:titleformat|titlespacing)\b/,
  biblatex: /\\[A-Za-z]*(?:cite|Cite|bibliography)[A-Za-z]*\b/,
  natbib: /\\[A-Za-z]*(?:cite|Cite)[A-Za-z]*\b/,
};

function declarations(source, assets, seen = new Set()) {
  const text = maskTex(source),
    result = [];
  const tokens = /\\([A-Za-z@]+)\*?|\\[\s\S]|[{}]/g;
  const localScopes = [];
  let depth = 0,
    match;
  while ((match = tokens.exec(text))) {
    if (match[0] === '{') {
      depth++;
      continue;
    }
    if (match[0] === '}') {
      depth = Math.max(0, depth - 1);
      continue;
    }
    const cmd = match[1];
    if (!depth && (cmd === 'begin' || cmd === 'begingroup')) localScopes.push(result.length);
    if (!depth && (cmd === 'end' || cmd === 'endgroup') && localScopes.length)
      result.length = localScopes.pop();
    if (depth || !Object.hasOwn(arity, cmd)) continue;
    let at = tokens.lastIndex,
      args = [],
      symbol = '';
    if (primitive.test(cmd)) {
      const sig = /^\s*(\\[A-Za-z@]+)\s*(?:#[1-9]\s*)*/.exec(text.slice(at));
      if (!sig) continue;
      symbol = sig[1];
      at += sig[0].length;
    }
    while (args.length < arity[cmd]) {
      at = skip(text, at);
      const g = group(text, at, text[at] === '[' ? '[' : '{', text[at] === '[' ? ']' : '}');
      if (g) {
        if (text[at] === '{') args.push(source.slice(at + 1, g.end - 1));
        at = g.end;
      } else if (!args.length && macros.test(cmd) && !primitive.test(cmd)) {
        const cs = /^\\[A-Za-z@]+/.exec(text.slice(at));
        if (!cs) break;
        args.push(cs[0]);
        at += cs[0].length;
      } else break;
    }
    if (args.length !== arity[cmd]) continue;
    if (cmd === 'tikzstyle') {
      let value = skip(text, at);
      if (text[value] === '=') value = skip(text, value + 1);
      const options = group(text, value, '[', ']');
      if (!options) continue;
      at = options.end;
    }
    if (cmd === 'pgfplotstableread') {
      const target = /^\s*(\\[A-Za-z@]+)/.exec(text.slice(at));
      if (!target) continue;
      symbol = target[1];
      at += target[0].length;
    }
    tokens.lastIndex = at;
    if (cmd === 'input') {
      const file = resolveAsset(args[0], assets, ['.tex']);
      if (file && !seen.has(file)) {
        seen.add(file);
        result.push(...declarations(utf8.decode(assets[file]), assets, seen));
      }
      continue;
    }
    if (!symbol && macros.test(cmd) && /^\\[A-Za-z@]+$/.test(args[0].trim())) symbol = args[0].trim();
    result.push({ cmd, args, symbol, raw: source.slice(match.index, at), start: match.index, end: at });
  }
  return result;
}
function usedDeclarations(source, records) {
  // Include indirect macro dependencies. Source-specific style and colour keys
  // may be consumed by PGF dynamically, so preserve those inside a local group.
  const symbols = new Set();
  const names = (s) => {
    for (const m of maskTex(s).matchAll(/\\[A-Za-z@]+/g)) symbols.add(m[0]);
  };
  names(source);
  for (const row of records) if (!row.symbol) names(row.raw);
  const selected = new Set();
  let changed;
  do {
    changed = false;
    for (const row of records)
      if (row.symbol && symbols.has(row.symbol) && !selected.has(row)) {
        selected.add(row);
        names(row.raw);
        changed = true;
      }
  } while (changed);
  const used = records.filter((r) => !r.symbol || selected.has(r));
  const code =
    source +
    '\n' +
    used
      .filter(
        (r) => !loaders.has(r.cmd) && !['tikzcdset', 'pgfplotsset', 'tdplotsetmaincoords'].includes(r.cmd),
      )
      .map((r) => r.raw)
      .join('\n');
  const settings = used.filter(
    (r) =>
      (r.cmd !== 'pgfplotsset' || figurePackageUse.pgfplots.test(code)) &&
      (r.cmd !== 'tikzcdset' || figurePackageUse['tikz-cd'].test(code)) &&
      (r.cmd !== 'tdplotsetmaincoords' || figurePackageUse['tikz-3dplot'].test(code)),
  );
  const probe =
    source +
    '\n' +
    settings
      .filter((r) => !loaders.has(r.cmd))
      .map((r) => r.raw)
      .join('\n');
  return settings.flatMap((row) => {
    if (!['usepackage', 'RequirePackage', 'RequirePackageWithOptions'].includes(row.cmd)) return [row];
    const names = row.args[0].split(',').map((s) => s.trim());
    const kept = names.filter((n) => !Object.hasOwn(figurePackageUse, n) || figurePackageUse[n].test(probe));
    if (!kept.length) return [];
    return kept.length === names.length
      ? [row]
      : [
          {
            ...row,
            args: [kept.join(',')],
            raw: row.raw.slice(0, row.raw.lastIndexOf('{') + 1) + kept.join(',') + '}',
          },
        ];
  });
}
function resolveAsset(path, assets, exts) {
  const bare = path.trim().replace(/^\.\//, '');
  return [bare, ...exts.map((e) => bare + e)].find((name) => Object.hasOwn(assets, name));
}
function graphicPaths(records) {
  const setting = records.filter((row) => row.cmd === 'graphicspath').at(-1);
  return setting ? Array.from(setting.args[0].matchAll(/\{([^\\{}]*)\}/g), (match) => match[1]) : [];
}
function fileReferences(source, assets, directories = [], unresolvedGraphics = false) {
  const text = maskTex(source),
    refs = [];
  const command =
    /\\(?:input|include|subfile|includegraphics|pgfplotstableread|usepackage|RequirePackage)(?![a-zA-Z@])\*?|\b(?:table|file)(?=\s*[[{])/g;
  let m;
  while ((m = command.exec(text))) {
    const start = m.index,
      cmd = m[0].replace(/\*$/, '');
    let at = skip(text, command.lastIndex);
    const opt = group(text, at, '[', ']');
    if (opt) at = skip(text, opt.end);
    const g = group(text, at);
    const unbraced = !g && cmd === '\\input' && /^[\w./()-]+/.exec(text.slice(at));
    if (!g && !unbraced) continue;
    const name = (g ? g.inner : unbraced[0]).trim();
    if (!name || name.length > 240 || /[{}\\\n\r%#]/.test(name)) continue;
    const isPackage = /\\(?:usepackage|RequirePackage)$/.test(cmd);
    const ext = isPackage
      ? ['.sty']
      : cmd === '\\includegraphics'
        ? ['.pdf', '.png', '.jpg', '.jpeg']
        : ['\\input', '\\include', '\\subfile'].includes(cmd)
          ? ['.tex']
          : [];
    const end = g ? g.end : at + unbraced[0].length;
    const arg = source.slice(g ? at + 1 : at, g ? end - 1 : end);
    let offset = g ? at + 1 : at;
    for (const field of isPackage ? arg.split(',') : [arg]) {
      const path = field.trim();
      let file = resolveAsset(path, assets, ext),
        fromDirectory = false;
      if (!file && cmd === '\\includegraphics') {
        for (const dir of directories) {
          file = resolveAsset(dir + path, assets, ext);
          if (file) {
            fromDirectory = true;
            break;
          }
        }
      }
      if (file || (unresolvedGraphics && cmd === '\\includegraphics')) {
        const from = offset + field.indexOf(path);
        refs.push({
          file,
          fromDirectory,
          start: from,
          end: from + path.length,
          omitExtension: isPackage || cmd === '\\include',
          cmd,
          commandStart: start,
          commandEnd: end,
        });
      }
      offset += field.length + 1;
    }
    command.lastIndex = end;
  }
  return refs;
}
function explicitGraphics(text, assets, dirs) {
  if (!dirs.length) return text;
  return patch(
    text,
    fileReferences(text, assets, dirs)
      .filter((ref) => ref.fromDirectory)
      .map((ref) => ({ start: ref.start, end: ref.end, value: ref.file })),
  );
}
function dependencies(text, assets, dirs) {
  const used = Object.create(null);
  function walk(source) {
    for (const ref of fileReferences(source, assets)) {
      if (Object.hasOwn(used, ref.file)) continue;
      used[ref.file] = assets[ref.file];
      if (isSource(ref.file)) {
        const raw = utf8.decode(assets[ref.file]),
          resolved = explicitGraphics(raw, assets, dirs);
        if (resolved !== raw) used[ref.file] = encode.encode(resolved);
        walk(resolved);
      }
    }
  }
  walk(text);
  return used;
}

function ranges(body, prefix) {
  const mask = maskTex(body),
    ranges = [];
  for (const [index, p] of editablePictures(body).entries()) {
    if (!p.complete) continue;
    const end = p.inline
      ? p.end + (p.inline === 'braced' ? 1 : 0)
      : p.end + (/^\\end\s*\{tikzpicture\}/.exec(mask.slice(p.end))?.[0].length || 0);
    const code = body.slice(p.start, end);
    const usesExternalCamera = code.includes('tdplot_main_coords') && !code.includes('% !tikz-studio-');
    const scene = readScenePicture(code, usesExternalCamera ? prefix + body.slice(0, p.start) : '');
    if (scene) {
      ranges.push({
        start: p.start,
        end,
        pictureIndex: index,
        source: usesExternalCamera ? sceneTeX(scene).trimEnd() : code,
        kind: code.includes(surfaceMarker) ? 'surface' : 'scene3d',
      });
      continue;
    }
    const plots = axesIn(code);
    const scope = plots.length
      ? undefined
      : [-1, ...tikzScopes(body, p).map((_, i) => i)].find((i) => parseTikz(code, [], 0, i).objects.length);
    ranges.push({
      start: p.start,
      end,
      pictureIndex: index,
      scope,
      source: code,
      kind: plots.length
        ? plots.some((a) => !axisIs3D(code, a))
          ? 'plot'
          : 'compiled'
        : scope !== undefined
          ? 'geometry'
          : 'compiled',
    });
  }
  for (const r of listDiagrams(body))
    ranges.push({ ...r, source: body.slice(r.start, r.end), kind: 'diagram' });
  for (const r of axesIn(body))
    ranges.push({
      ...r,
      source: picture(body.slice(r.start, r.end)),
      kind: axisIs3D(body, r) ? 'compiled' : 'plot',
    });
  // Keep uncommon/native-only figures available through their typeset proof.
  const blocks = /\\begin\s*\{(circuitikz|polaraxis|groupplot)\}/g;
  for (const m of mask.matchAll(blocks)) {
    const endToken = new RegExp('\\\\end\\s*\\{' + m[1].replace('*', '\\*') + '\\}').exec(
      mask.slice(m.index + m[0].length),
    );
    if (!endToken) continue;
    const end = m.index + m[0].length + endToken.index + endToken[0].length;
    const code = body.slice(m.index, end);
    ranges.push({
      start: m.index,
      end,
      source: m[1].endsWith('axis') || m[1] === 'groupplot' ? picture(code) : code,
      kind: 'compiled',
    });
  }
  const sorted = ranges.sort((a, b) => a.start - b.start || b.end - a.end);
  const outer = [];
  for (const q of sorted) if (!outer.length || q.start >= outer.at(-1).end) outer.push(q);
  return outer;
}
function standaloneGraphic(body, ref) {
  const cmd = body.slice(ref.commandStart, ref.commandEnd);
  return picture('  \\node[inner sep=0pt] at (0,0) {' + cmd + '};');
}
function storedMetadata(doc, file, figure) {
  if (figure.kind !== 'geometry' || figure.pictureIndex === undefined) return;
  const view = (doc.editFile || '') === file ? doc : doc.fileViews?.[file || '/'];
  if (!view) return;
  const index = figure.pictureIndex,
    scope = figure.scope ?? -1;
  const stored =
    (index === (view.pictureIndex || 0) && (view.scopeIndex ?? -1) === scope ? view.objects : null) ||
    view.pictureData?.[index + ':' + scope] ||
    (scope === -1 && view.pictureData?.[index]);
  if (
    !Array.isArray(stored) ||
    !stored.some((o) => o.group || o.locked || o.constraint || o.anchorRef || o.startRef || o.endRef)
  )
    return;
  const records = new Map(stored.map((o) => [o.id, o]));
  return parseTikz(figure.source, stored, 0, scope).objects.map((o) => records.get(o.id) || o);
}
// Native node names are parsed from the inserted TeX. Studio-only relations
// follow their corresponding objects even when copies receive different IDs.
export function figureObjectMetadata(candidate, inserted) {
  const data = candidate.metadata;
  if (
    !data ||
    data.length !== inserted.length ||
    inserted.some((o, i) => data[i].type !== o.type || data[i].name !== o.name)
  )
    return inserted;
  const ids = new Map(data.map((o, i) => [o.id, inserted[i].id])),
    groups = new Map();
  return inserted.map((object, i) => {
    const item = data[i],
      o = { ...object };
    if (item.locked === true) o.locked = true;
    if (item.group) {
      if (!groups.has(item.group)) groups.set(item.group, uid());
      o.group = groups.get(item.group);
    }
    for (const key of ['startRef', 'endRef', 'anchorRef']) {
      const ref = item[key];
      if (!o[key] && ref && ids.has(ref.id)) o[key] = { ...ref, id: ids.get(ref.id) };
    }
    const c = item.constraint;
    if (c && ids.has(c.a) && (!c.b || ids.has(c.b))) {
      o.constraint = { ...c, a: ids.get(c.a) };
      if (c.b) o.constraint.b = ids.get(c.b);
    }
    return o;
  });
}
export function figureCandidates(doc) {
  const source = expandTeXShorthands(doc.source || '');
  const assets = expandTeXAssets(doc.assets || {}, source),
    candidates = [],
    visited = new Set(),
    referenced = new Set();
  const main = parts(source),
    prefixes = declarations(main.preamble, assets);
  function scan(text, file, records, prefix) {
    const found = ranges(text, prefix);
    const clean = maskTex(text);
    let depth = 0,
      cursor = 0;
    for (const ref of fileReferences(text, assets, graphicPaths(records), true)) {
      if (ref.file && isTeXInput(ref.file)) referenced.add(ref.file);
      // A filename inside a macro definition is a dependency, not another
      // figure at that position in the paper.
      while (cursor < ref.commandStart) {
        if (clean[cursor] === '{') depth++;
        if (clean[cursor] === '}') depth = Math.max(0, depth - 1);
        cursor++;
      }
      if (depth) continue;
      if (found.some((r) => r.start <= ref.commandStart && ref.commandStart < r.end)) continue;
      if (ref.cmd === '\\includegraphics')
        found.push({
          start: ref.commandStart,
          end: ref.commandEnd,
          source: standaloneGraphic(text, ref),
          kind: 'geometry',
        });
      else if (['\\input', '\\include', '\\subfile'].includes(ref.cmd))
        found.push({ start: ref.commandStart, end: ref.commandEnd, include: ref.file });
    }
    // A paper can wrap artwork in a macro or contain a figure made entirely
    // of ordinary LaTeX. Preserve that figure as a native typeset object.
    for (const m of clean.matchAll(/\\begin\s*\{(figure\*?)\}/g)) {
      const terminator = new RegExp('\\\\end\\s*\\{' + m[1].replace('*', '\\*') + '\\}').exec(
        clean.slice(m.index + m[0].length),
      );
      if (!terminator) continue;
      const end = m.index + m[0].length + terminator.index + terminator[0].length;
      const members = found.filter((item) => item.start >= m.index && item.end <= end);
      if (!members.length) {
        const fallback = { start: m.index, end, source: text.slice(m.index, end), kind: 'compiled' };
        found.push(fallback);
        members.push(fallback);
      }
      const label = /\\label\s*\{([^{}\\\r\n]{1,100})\}/.exec(clean.slice(m.index, end));
      const caption = /\\caption\s*(?:\[[^\]]*\]\s*)?\{([^{}\\$\r\n]{1,160})\}/.exec(
        clean.slice(m.index, end),
      );
      const title = (caption?.[1] || label?.[1])?.trim();
      if (title)
        members.forEach((item, i) => {
          item.title = title + (members.length > 1 ? ' (' + (i + 1) + ')' : '');
        });
    }
    if (
      !found.length &&
      /^\s*\\(?:(?:draw|filldraw|fill|shade|clip|path|node|coordinate|matrix|foreach|graph|pic|addplot)\b|begin\s*\{scope\})/.test(
        clean,
      )
    ) {
      const isPlot = /^\s*\\addplot/.test(maskTex(text));
      found.push({
        start: 0,
        end: text.length,
        source: picture(isPlot ? '\\begin{axis}\n' + text + '\n\\end{axis}' : text),
        kind: isPlot ? 'plot' : 'geometry',
      });
    }
    for (const row of found.sort((a, b) => a.start - b.start)) {
      if (row.include) {
        if (visited.has(row.include)) continue;
        visited.add(row.include);
        const child = parts(utf8.decode(assets[row.include]));
        scan(
          child.body,
          row.include,
          [
            ...records,
            ...declarations(text.slice(0, row.start), assets),
            ...declarations(child.preamble, assets),
          ],
          prefix + text.slice(0, row.start) + child.prefix,
        );
        continue;
      }
      if (/^\\begin\s*\{tikzpicture\}\s*\\end\s*\{tikzpicture\}$/.test(maskTex(row.source).trim())) continue;
      const defs = usedDeclarations(row.source, [
        ...records,
        ...declarations(text.slice(0, row.start), assets).filter((r) => !loaders.has(r.cmd)),
      ]);
      const dirs = graphicPaths(defs);
      const preamble = explicitGraphics(defs.map((d) => d.raw).join('\n'), assets, dirs);
      const source = explicitGraphics(row.source, assets, dirs);
      const files = dependencies(preamble + '\n' + source, assets, dirs);
      candidates.push({
        kind: row.kind,
        source,
        file,
        preamble,
        assets: files,
        metadata: storedMetadata(doc, file, row),
        title: (row.title || kinds[row.kind] + ' ' + (candidates.length + 1)) + (file ? ' · ' + file : ''),
      });
    }
  }
  for (const ref of fileReferences(main.preamble, assets)) referenced.add(ref.file);
  scan(main.body, '', prefixes, main.prefix);
  // TeX archives often contain standalone figure sources alongside their paper.
  for (const [file, bytes] of Object.entries(assets)) {
    if (!isTeXInput(file) || referenced.has(file) || visited.has(file)) continue;
    const text = utf8.decode(bytes);
    const layout = documentLayout(maskTex(text));
    if (
      (layout.hasClass && layout.begin === undefined) ||
      (layout.begin !== undefined && layout.end === undefined)
    )
      continue;
    const sibling = parts(text);
    visited.add(file);
    scan(sibling.body, file, [...prefixes, ...declarations(sibling.preamble, assets)], sibling.prefix);
  }
  return candidates;
}

export function rasterFigure(name, bytes) {
  const image = rasterInfo('upload.png', bytes) || rasterInfo('upload.jpg', bytes);
  if (!image) throw new Error('Choose a readable PNG or JPEG image.');
  const leaf = name
    .split(/[\\/]/)
    .at(-1)
    .replace(/\.[^.]*$/, '');
  const safe =
    (leaf
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .slice(0, 90)
      .replace(/^-+|-+$/g, '') || 'image') + (image.mime === 'image/png' ? '.png' : '.jpg');
  return {
    kind: 'geometry',
    title: name,
    file: safe,
    source: picture('  \\node[inner sep=0pt] at (0,0) {\\includegraphics[width=6cm]{' + safe + '}};'),
    preamble: '\\usepackage{graphicx}',
    assets: { [safe]: bytes },
  };
}

function sameBytes(a, b) {
  return a.length === b.length && (a === b || a.every((value, i) => value === b[i]));
}
function transplant(candidate, destination) {
  const original = candidate.assets || {},
    names = Object.keys(original);
  for (const name of names)
    if (!safePath(name) || name === 'project.json')
      throw new Error('The figure contains an unsupported attachment path.');
  const map = new Map();
  if (
    names.some((name) => Object.hasOwn(destination, name) && !sameBytes(destination[name], original[name]))
  ) {
    let i = 1;
    let prefix = 'inserted-figure/';
    while (Object.keys(destination).some((name) => name.startsWith(prefix)))
      prefix = 'inserted-figure-' + ++i + '/';
    for (const name of names) {
      if (!safePath(prefix + name))
        throw new Error('Rename the figure attachment to a shorter path before inserting it.');
      map.set(name, prefix + name);
    }
  }
  function rewrite(text) {
    return patch(
      text,
      fileReferences(text, original).flatMap((ref) => {
        const moved = map.get(ref.file);
        if (!moved) return [];
        return [
          {
            start: ref.start,
            end: ref.end,
            value: ref.omitExtension ? moved.replace(/\.(?:tex|sty)$/i, '') : moved,
          },
        ];
      }),
    );
  }
  const assets = { ...destination };
  for (const name of names) {
    const output = map.get(name) || name;
    if (Object.hasOwn(assets, output)) continue;
    let bytes = original[name];
    if (map.size && isSource(name)) {
      const before = utf8.decode(bytes),
        next = rewrite(before);
      if (next !== before) bytes = encode.encode(next);
    }
    assets[output] = bytes;
  }
  if (
    Object.keys(assets).length > 297 ||
    Object.values(assets).reduce((sum, bytes) => sum + bytes.byteLength, 0) > 40 * 1024 * 1024
  )
    throw new Error('The inserted assets would exceed the project size limit.');
  return { body: rewrite(candidate.source), preamble: rewrite(candidate.preamble || ''), assets };
}
function localDeclarations(records) {
  const lines = [];
  for (const row of records) {
    if (loaders.has(row.cmd)) continue;
    if (row.cmd === 'DeclareMathOperator') {
      const limits = /^\\DeclareMathOperator\*/.test(row.raw);
      lines.push('\\def' + row.symbol + '{\\operatorname' + (limits ? '*' : '') + '{' + row.args[1] + '}}');
    } else {
      if (row.symbol && (row.cmd === 'newcommand' || row.cmd === 'DeclareRobustCommand'))
        lines.push('\\let' + row.symbol + '\\relax');
      if (row.symbol && row.cmd === 'renewcommand') lines.push('\\providecommand{' + row.symbol + '}{}');
      if (row.cmd === 'newenvironment' && /^[\w@*-]+$/.test(row.args[0]))
        lines.push('\\expandafter\\let\\csname ' + row.args[0] + '\\endcsname\\relax');
      lines.push(row.raw.replace(/^\\gdef\b/, '\\def').replace(/^\\xdef\b/, '\\edef'));
    }
  }
  return lines;
}
function packagePlan(source, assets, records) {
  const existing = declarations(source, assets),
    names = new Map();
  const key = (cmd) =>
    /^(?:usepackage|RequirePackage|RequirePackageWithOptions)$/.test(cmd) ? 'usepackage' : cmd;
  function loaded(cmd) {
    const k = key(cmd);
    if (!names.has(k)) names.set(k, new Map());
    return names.get(k);
  }
  function options(row) {
    return (
      /\[([^\]]*)\]/
        .exec(row.raw)?.[1]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean) || []
    );
  }
  const members = (row) =>
    row.args[0]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  for (const row of existing.filter((r) => loaders.has(r.cmd)))
    for (const name of members(row)) loaded(row.cmd).set(name, options(row));
  const lines = [];
  for (const row of records.filter((r) => loaders.has(r.cmd))) {
    if (row.cmd === 'PassOptionsToPackage') {
      if (!existing.some((r) => r.raw === row.raw) && !lines.includes(row.raw)) lines.push(row.raw);
      continue;
    }
    const set = loaded(row.cmd),
      add = [];
    for (const name of members(row)) {
      if (set.has(name)) {
        const opts = options(row);
        if (key(row.cmd) === 'usepackage' && opts.some((v) => !set.get(name).includes(v)))
          throw new Error(
            'Package ' +
              name +
              ' uses different options in the two figures. Reconcile its options in Source before inserting.',
          );
      } else {
        set.set(name, options(row));
        add.push(name);
      }
    }
    if (add.length) lines.push(row.raw.slice(0, row.raw.lastIndexOf('{') + 1) + add.join(',') + '}');
  }
  // A pasted snippet can start with a library command without explicitly
  // loading its parent package. Process the package plan before its libraries.
  const priority = (line) =>
    /^\\PassOptionsToPackage/.test(line) ? 0 : /^\\(?:usepackage|RequirePackage)/.test(line) ? 1 : 2;
  return lines.sort((a, b) => priority(a) - priority(b));
}
function assembly(candidate, destinationAssets) {
  const { body, preamble, assets } = transplant(candidate, destinationAssets);
  const records = declarations(preamble, assets);
  const locals = localDeclarations(records);
  const inferred = parts(prepareTeX([...locals, body].join('\n'), assets).document).preamble;
  const required = [
    ...records.filter((r) => loaders.has(r.cmd)),
    ...declarations(inferred, assets).filter((r) => loaders.has(r.cmd)),
  ];
  return {
    body,
    assets,
    required,
    leading: locals.length ? '\\begingroup\n' + locals.join('\n') + '\n' : '',
    trailing: locals.length ? '\n\\endgroup' : '',
  };
}
export function figurePreview(candidate) {
  const { body, required, leading, trailing } = assembly(candidate, {});
  const preamble = packagePlan('', candidate.assets || {}, required);
  const documentClass = /^\s*\\begin\s*\{figure\*?\}/.test(body)
    ? '\\documentclass{article}\n\\pagestyle{empty}'
    : '\\documentclass[border=2pt]{standalone}';
  return [
    documentClass,
    ...preamble,
    '\\begin{document}',
    leading + body + trailing,
    '\\end{document}',
    '',
  ].join('\n');
}
function flatPicture(source, index) {
  const picture = editablePictures(source)[index];
  if (!picture?.complete || (picture.inline && picture.inline !== 'braced')) return null;
  const mask = maskTex(source);
  const opt = group(mask, skip(mask, picture.inline ? picture.optionsStart : picture.body), '[', ']');
  if (opt?.inner.trim()) return null;
  const start = picture.inline ? picture.body : (opt?.end ?? picture.body);
  if (
    /(?:^|[[,])\s*(?:\/tikz\/)?(?:name(?: path(?: global)?| prefix| suffix| intersections)?|alias|remember picture|overlay)\s*(?:=|,|\])/m.test(
      mask.slice(start, picture.end),
    )
  )
    return null;
  const parsed = parseTikz(source, [], index);
  if (
    parsed.diagnostics.length ||
    parsed.preserved.some((part) => part.start < picture.end && part.end > start)
  )
    return null;
  return { picture, start, objects: parsed.objects };
}
function placement(destination, candidate, index) {
  if (candidate?.kind !== 'geometry' || !Number.isInteger(index) || index < 0) return null;
  const src = flatPicture(candidate.source, 0),
    dst = flatPicture(destination.source, index);
  if (!src?.objects.length || !dst || editablePictures(candidate.source).length !== 1) return null;
  if (declarations(candidate.preamble || '', candidate.assets || {}).some((row) => !loaders.has(row.cmd)))
    return null;
  // Literal node references keep their spelling and semantic target. A scoped
  // picture remains available as a separate figure if names would collide.
  const taken = new Set(dst.objects.map((o) => o.name).filter(Boolean));
  if (src.objects.some((o) => o.name && taken.has(o.name))) return null;
  return { src, dst };
}
export function canPlaceInPicture(destination, candidate, pictureIndex = 0) {
  return Boolean(placement(destination, candidate, pictureIndex));
}
function compose(destination, candidate, index, assembled) {
  // Recheck at commit time: a previously previewed target can have changed.
  const valid = placement(destination, { ...candidate, source: assembled.body }, index);
  if (!valid)
    throw new Error(
      'This drawing needs a separate picture to preserve its coordinates, styles, or node names.',
    );
  const { src, dst } = valid,
    { assets, required } = assembled;
  const original = destination.source;
  const commands = assembled.body.slice(src.start, src.picture.end).trim();
  const left = original.slice(0, dst.picture.end);
  const lead = left.endsWith('\n') ? '' : '\n';
  const combined = left + lead + commands + '\n' + original.slice(dst.picture.end);
  const layout = documentLayout(maskTex(original));
  const preamble =
    layout.begin === undefined
      ? parts(prepareTeX(combined, assets).document).preamble
      : original.slice(0, layout.begin);
  const packages = packagePlan(preamble, assets, required);
  const header = packages.length ? packages.join('\n') + '\n' : '';
  const at = layout.begin ?? 0;
  const insertStart = left.length + lead.length + header.length;
  return {
    source: combined.slice(0, at) + header + combined.slice(at),
    assets,
    kind: 'geometry',
    start: dst.picture.start + header.length,
    insertStart,
    insertEnd: insertStart + commands.length,
  };
}
export function insertExistingFigure(destination, candidate, { intoPicture } = {}) {
  if (!candidate?.source || !Object.hasOwn(kinds, candidate.kind))
    throw new Error('Choose a figure to insert.');
  const assembled = assembly(candidate, destination.assets || {});
  if (intoPicture !== undefined) return compose(destination, candidate, intoPicture, assembled);
  const { body, assets, required, leading, trailing } = assembled;
  let original = destination.source || '';
  const blank =
    !original.trim() || /^\\begin\s*\{tikzpicture\}\s*\\end\s*\{tikzpicture\}\s*$/.test(original.trim());
  if (blank) original = '';
  let layout = documentLayout(maskTex(original));
  const fragment = !layout.hasClass && layout.begin === undefined;
  if (
    !blank &&
    fragment &&
    !/^\s*\\(?:begin\s*\{(?:tikzpicture|tikzcd|circuitikz)\}|tikz\b|begingroup\b)/.test(parts(original).body)
  ) {
    original = prepareTeX(original, destination.assets || {}).document;
    layout = documentLayout(maskTex(original));
  }
  let prefix, suffix;
  if (layout.hasClass || layout.begin !== undefined) {
    if (layout.begin === undefined || layout.end === undefined)
      throw new Error('Finish the current document before inserting a figure.');
    const header = original.slice(0, layout.begin);
    const packages = packagePlan(header, assets, required);
    const extra = packages.length ? packages.join('\n') + '\n' : '';
    prefix = header + extra + original.slice(layout.begin, layout.end) + '\n';
    suffix = '\n' + original.slice(layout.end);
  } else {
    // Existing native snippets stay pasteable. Their standalone proof already
    // supplies any standard packages and libraries inferred from either picture.
    const combined = original + '\n' + body;
    const available = parts(prepareTeX(combined, assets).document).preamble;
    const packages = packagePlan(available, assets, required);
    prefix = (packages.length ? packages.join('\n') + '\n' : '') + original + (original ? '\n' : '');
    suffix = '\n';
  }
  const start = prefix.length + leading.length;
  return { source: prefix + leading + body + trailing + suffix, assets, start, kind: candidate.kind };
}
