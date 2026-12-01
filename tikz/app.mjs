import {
  pastedTeX,
  looksLikeTeX,
  documentLayout,
  tikzScopes,
  includeContext,
  preambleEnd,
  maskTex,
  insertedDiagram,
  portableTeX,
} from './tex-import.mjs';
import {
  expandTeXAssets,
  isTeXInput,
  fileContexts,
  shorthandFileMode,
  expandInFile,
} from './shorthand-files.mjs';
import { expandMathShorthands, expandTeXShorthands, expandTeXSelection } from './math-shorthand.mjs';
import { attachShorthandInput, openShorthandReference } from './shorthand-ui.mjs';
import { listDiagrams, readDiagram, writeDiagram } from './diagram-model.mjs';
import { relocateSurface } from './surface-ranges.mjs';
import { sceneRanges, surfaceToScene, replaceScenePicture } from './scene3d-pictures.mjs';
import { sceneTeX } from './scene3d-tex.mjs';
import { sceneDefaults } from './scene3d-model.mjs';
import { surfaceDefaults } from './surface-model.mjs';
import { emptyDiagram } from './diagram-examples.mjs';
import { diagramLink, looksLikeDiagramLink, readDiagramLink } from './diagram-links.mjs';
import { diagramMacros } from './diagram-macros.mjs';
import { attachProofViewport } from './proof-viewport.mjs';
import { openViewportMenu } from './viewport-menu.mjs';
import { isMacPlatform } from './viewport-gestures.mjs';
import { exampleArtwork, exampleKey as featuredKey, startCollections } from './featured-examples.mjs';
import { createCanvas, presetAt } from './canvas.mjs';
import { shapePresets, presetById } from './shape-presets.mjs';
import { openShapePicker, shapeThumbnail } from './shape-picker.mjs';
import { rasterInfo } from './raster-info.mjs';
import { imageInNode, imageLayer } from './picture-image.mjs';
import { containsPlotSeries, axesIn, axisIs3D } from './plot-tex.mjs';
import { normalizeGrid } from './grid.mjs';
import { editGrid } from './grid-dialog.mjs';
import { editablePictures, parseTikz, updateTikz, standalone, selectionTikz } from './source.mjs';
import { namedStyles } from './style-dialog.mjs';
import { drawInspector } from './inspector.mjs';
import { renderLabel, onLabelsReady } from './math-labels.mjs';
import {
  EMPTY,
  newDocument,
  drafts,
  saveDraft,
  projectZip,
  readProject,
  download,
  fileStem,
  safePath,
} from './documents.mjs';
import { el, button, field, modal } from './dom.mjs';

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));
const sourceField = $('#source'),
  statusLine = $('#status'),
  inspector = $('#inspector');
const drawingTools = $$('button[data-tool]');
const shapeTool = $('#shape-tool');
let lastShape;

const imageNodes = imageLayer();
let doc = newDocument(),
  selection = [],
  diagnostics = [],
  preserved = [],
  tool = 'select',
  snap = true;
let undo = [],
  redo = [],
  sourceTyping = false,
  sourceTimer = 0;
let saveTimer = 0,
  saveChain = Promise.resolve(),
  generation = 0,
  backedUp = -1,
  dirty = false,
  initialized = false,
  storageFailed = false;
let previewTimer = 0,
  previewEpoch = 0,
  previewAbort,
  previewUrl,
  lastRenderedSource;
let inspectorWanted = false,
  specialView = false;
const compiledBoard = el('div', { class: 'compiled-board', hidden: true });
const compiledFigure = el('div', {
    class: 'compiled-figure',
    tabindex: 0,
    role: 'region',
    'aria-label': 'Compiled figure viewport',
  }),
  boardControls = el('div', { class: 'compiled-tools' });
compiledBoard.append(compiledFigure, boardControls);
$('#canvas').after(compiledBoard);
const visualHost = el('div', { class: 'plot-host', hidden: true, 'aria-label': 'Plot workspace' });
compiledBoard.after(visualHost);
const drawingControls = document.querySelector('.canvas-controls');
const proofButton = button(
  'Compiled figure',
  () => {
    viewing = 'compiled';
    showSpecial();
  },
  { class: 'utility-button', hidden: true },
);
const pictureSelect = el('select', { 'aria-label': 'Edit picture', hidden: true });
drawingControls.append(pictureSelect, proofButton);
let viewing = 'auto',
  visualSession,
  visualTicket = 0,
  localVisualEdit = false,
  svgPages = [],
  activePage = 0;
function closeVisual() {
  visualTicket++;
  visualSession?.instance?.destroy();
  visualSession = undefined;
  visualHost.replaceChildren();
  visualHost.hidden = true;
  document.querySelector('.workbench').classList.remove('in-plot');
  if (['plot', 'diagram', 'surface'].includes(viewing)) viewing = 'auto';
}
const sourcePicker = el('select', { 'aria-label': 'Source file', hidden: true });
$('#source').before(sourcePicker);
const assetText = new WeakMap(),
  utf8 = new TextEncoder();
const editableFile = (name) =>
  /\.(?:tex|ltx|latex|pgf|tikz|sty|cls|cfg|def|bib|csv|tsv|dat|txt)$/i.test(name);
function activeSource() {
  const data = doc.editFile && doc.assets?.[doc.editFile];
  if (!data) return doc.source;
  if (!assetText.has(data)) assetText.set(data, new TextDecoder().decode(data));
  return assetText.get(data);
}
function activeShorthandMode() {
  if (!doc.editFile) return 'tex';
  if (!isTeXInput(doc.editFile)) return 'off';
  return shorthandFileMode(fileContexts(doc.source, doc.assets).get(doc.editFile));
}
function setActiveSource(text) {
  if (doc.editFile && Object.hasOwn(doc.assets, doc.editFile)) {
    const bytes = utf8.encode(text);
    doc.assets[doc.editFile] = bytes;
    assetText.set(bytes, text);
  } else doc.source = text;
}
function syncSourcePicker() {
  const files = Object.keys(doc.assets || {}).filter(editableFile);
  const names = JSON.stringify(files);
  if (sourcePicker.dataset.names !== names) {
    sourcePicker.replaceChildren(
      el('option', { value: '' }, 'Main document'),
      ...files.map((file) => el('option', { value: file }, file)),
    );
    sourcePicker.dataset.names = names;
  }
  sourcePicker.value = doc.editFile || '';
  sourcePicker.hidden = !files.length;
}
function selectSourceFile(file) {
  if (file === doc.editFile || (file && !Object.hasOwn(doc.assets, file))) return;
  closeVisual();
  sourceTyping = false;
  doc.fileViews ??= {};
  const before = doc.editFile || '/';
  doc.fileViews[before] = {
    objects: doc.objects,
    pictureData: doc.pictureData,
    pictureIndex: doc.pictureIndex,
    scopeIndex: doc.scopeIndex,
  };
  doc.editFile = file;
  const stored = doc.fileViews[file || '/'] || {};
  doc.pictureData = stored.pictureData || {};
  doc.pictureIndex = stored.pictureIndex || 0;
  doc.scopeIndex = stored.scopeIndex ?? null;
  doc.objects = resolveRelations(parseDocument(activeSource(), stored.objects || []));
  selection = [];
  viewing = 'compiled';
  reflect();
  refreshBackground();
  canvas.fit();
  requestSave();
  schedulePreview();
}
sourcePicker.onchange = () => selectSourceFile(sourcePicker.value);
function selectPicture(index, scope = -1) {
  doc.pictureData ??= {};
  doc.pictureData[[doc.pictureIndex || 0, doc.scopeIndex ?? -1].join(':')] = doc.objects;
  doc.pictureIndex = index;
  doc.scopeIndex = scope;
  const stored = doc.pictureData[[index, scope].join(':')] || (scope === -1 && doc.pictureData[index]) || [];
  doc.objects = resolveRelations(parseDocument(activeSource(), stored));
  selection = [];
  viewing = 'geometry';
  reflect();
  refreshBackground();
  canvas.fit();
  requestSave();
}
pictureSelect.onchange = () => selectPicture(...pictureSelect.value.split(':').map(Number));
function focusWorkspace() {
  const target = visualSession
    ? visualHost.querySelector('[role="application"]')
    : specialView
      ? compiledFigure
      : $('#canvas');
  target?.focus({ preventScroll: true });
}
function revealCanvas() {
  for (const panel of ['source', 'preview', 'inspector']) setPanels(panel, false);
  cancelPreview();
}
function plotIn(source) {
  const axes = axesIn(source);
  return axes.length ? axes.some((axis) => !axisIs3D(source, axis)) : containsPlotSeries(source);
}
async function openPlot(index, reveal = true) {
  if (reveal) revealCanvas();
  if (
    visualSession?.kind === 'plot' &&
    (index === undefined || index === visualSession.instance.getAxisIndex())
  ) {
    visualHost.querySelector('[aria-label="Plot canvas"]')?.focus({ preventScroll: true });
    return;
  }
  if (doc.editFile && !/\.(?:tex|ltx|latex|pgf|tikz)$/i.test(doc.editFile)) selectSourceFile('');
  const source = activeSource(),
    axes = axesIn(source);
  if (axes.length && index === undefined) index = axes.findIndex((axis) => !axisIs3D(source, axis));
  if (index === -1 || (axes[index] && axisIs3D(source, axes[index]))) {
    const scene = sceneRanges(source).find(
      (range) => index === -1 || (range.start <= axes[index].start && axes[index].end <= range.end),
    );
    if (scene) return openSurface(scene.pictureIndex);
    closeVisual();
    viewing = 'compiled';
    showSpecial();
    return;
  }
  const ticket = ++visualTicket,
    owner = doc;
  const [ui, fragment] = await Promise.all([import('./plot-workspace.mjs'), import('./plot-fragment.mjs')]);
  if (ticket !== visualTicket || owner !== doc) return;
  const context = includeContext(doc.source, doc.assets, doc.editFile);
  const read = () => fragment.readEditablePlot(activeSource(), doc.assets, context);
  const model = read();
  if (!model.axes.length) return insertPlot();
  closeVisual();
  mountVisual(
    'plot',
    model,
    ui.mountPlotWorkspace,
    {
      read,
      write: (_before, next) => fragment.writeEditablePlot(activeSource(), next, doc.assets, context),
      valid: (current) => current.axes.length > 0,
    },
    { axisIndex: index ?? 0 },
  );
}
async function insertSurface(id, model = surfaceToScene(surfaceDefaults(id || 'ellipsoid'))) {
  const owner = doc;
  const { openSceneDialog } = await import('./scene3d-workspace.mjs');
  if (owner !== doc || document.querySelector('dialog[open]')) return;
  const box = openSceneDialog({
    model,
    onInsert: async (model) => {
      if (owner !== doc) throw new Error('The destination drawing changed. Reopen the 3D editor.');
      await placeFigure({ kind: 'scene3d', source: sceneTeX(model), assets: {} });
    },
  });
  box.addEventListener(
    'close',
    () => {
      if (doc === owner && visualSession?.kind === 'surface') focusWorkspace();
    },
    { once: true },
  );
}
async function openSurface(index = sceneRanges(activeSource())[0]?.pictureIndex, reveal = true) {
  if (reveal) revealCanvas();
  if (visualSession?.kind === 'surface' && visualSession.index === index) {
    focusWorkspace();
    return;
  }
  closeVisual();
  const owner = doc,
    original = activeSource(),
    ticket = ++visualTicket;
  const { mountSceneWorkspace } = await import('./scene3d-workspace.mjs');
  if (owner !== doc || ticket !== visualTicket) return;
  index = relocateSurface(original, activeSource(), index, sceneRanges);
  if (index === undefined) return;
  let session;
  const locate = () => sceneRanges(activeSource()).find((r) => r.pictureIndex === (session?.index ?? index));
  const first = locate();
  if (!first) return;
  mountVisual('surface', first.model, mountSceneWorkspace, {
    read: () => locate()?.model,
    valid: (current) => !!current,
    write: (_, next) => {
      const range = locate();
      if (!range) throw new Error('The 3D scene source changed. Reopen the figure.');
      return replaceScenePicture(activeSource(), range, next);
    },
  });
  session = visualSession;
  session.index = index;
}
function diagramRanges(source) {
  return source.includes('tikzcd') ? listDiagrams(source) : [];
}
function onlyFigure(source, start, end) {
  const text = maskTex(source),
    layout = documentLayout(text);
  const body = layout.begin === undefined ? 0 : text.indexOf('}', layout.begin) + 1;
  const before = text.slice(body, start),
    after = text.slice(end, layout.end);
  return (
    /^(?:\\\[|\\\(|\$\$?)?$/.test(before.slice(preambleEnd(before)).trim()) &&
    /^(?:\\\]|\\\)|\$\$?)?$/.test(after.trim())
  );
}
function initialWorkspace(source) {
  const surfaces = sceneRanges(source);
  if (surfaces.length === 1 && onlyFigure(source, surfaces[0].start, surfaces[0].end)) return 'surface';
  const diagrams = diagramRanges(source);
  if (diagrams.length === 1 && onlyFigure(source, diagrams[0].start, diagrams[0].end)) return 'diagram';
  const pics = editablePictures(source);
  if (pics.length === 1 && pics[0].complete) {
    const pic = pics[0];
    const end = pic.inline ? pic.end + (pic.inline === 'braced' ? 1 : 0) : source.indexOf('}', pic.end) + 1;
    if (!onlyFigure(source, pic.start, end)) return;
    const axes = axesIn(source);
    if (axes.length) {
      // Keep mixed drawing commands surrounding an axis visible in the full proof.
      let rest = maskTex(source.slice(pic.body, pic.end));
      for (const axis of axes.slice().reverse())
        rest = rest.slice(0, axis.start - pic.body) + rest.slice(axis.end - pic.body);
      if (!rest.trim() && axes.some((axis) => !axisIs3D(source, axis))) return 'plot';
    }
    if (doc.objects.length && !preserved.some((r) => !['preamble', 'trailing source'].includes(r.kind)))
      return 'geometry';
  }
  const axes = axesIn(source);
  if (axes.length === 1 && !axisIs3D(source, axes[0]) && onlyFigure(source, axes[0].start, axes[0].end))
    return 'plot';
}
async function insertPlot() {
  const owner = doc,
    ticket = visualTicket;
  const { newAxis, writePlot } = await import('./plot-model.mjs');
  if (owner !== doc || ticket !== visualTicket) return;
  await placeFigure({
    kind: 'plot',
    source: writePlot('', { axes: [newAxis()] }),
    assets: {},
    preamble: '\\usepackage{pgfplots}',
  });
}
async function placeFigure(candidate, options = {}) {
  const owner = doc;
  const { insertExistingFigure, figureObjectMetadata } = await import('./figure-insert.mjs');
  if (owner !== doc) throw new Error('The destination drawing changed. Choose the figure again.');
  const next = insertExistingFigure(doc, candidate, options);
  const index = editablePictures(next.source).findIndex((p) => p.start === next.start);
  const axis = axesIn(next.source).findIndex((a) => a.start >= next.start);
  const diagram = diagramRanges(next.source).findIndex((d) => d.start === next.start);
  checkpoint();
  closeVisual();
  if (doc.editFile) selectSourceFile('');
  doc.assets = next.assets;
  changeSource(next.source, { record: false });
  revealCanvas();
  try {
    const surface = sceneRanges(activeSource()).find((r) => r.start === next.start);
    if (surface) await openSurface(surface.pictureIndex);
    else if (next.kind === 'diagram' && diagram >= 0) await openDiagram(diagram);
    else if (next.kind === 'plot' && axis >= 0) await openPlot(axis);
    else if (next.kind === 'geometry' && index >= 0) {
      const target = geometryTarget(index);
      if (!target) {
        viewing = 'compiled';
        showSpecial();
        info('Figure inserted');
        return;
      }
      selectPicture(index, target.scope);
      const inserted = Number.isInteger(next.insertStart)
        ? doc.objects.filter((o) => o.sourceStart >= next.insertStart && o.sourceEnd <= next.insertEnd)
        : doc.objects;
      if (candidate.metadata) {
        const transferred = new Map(figureObjectMetadata(candidate, inserted).map((o) => [o.id, o]));
        doc.objects = resolveRelations(doc.objects.map((o) => transferred.get(o.id) || o));
        reflect();
        requestSave();
      }
      selection = inserted.map((o) => o.id);
      changeTool('select');
      canvas.setSelection(selection);
      refreshInspector();
      $('#canvas').focus({ preventScroll: true });
    } else {
      viewing = 'compiled';
      showSpecial();
    }
    info('Figure inserted');
  } catch (error) {
    closeVisual();
    viewing = 'compiled';
    showSpecial();
    info('Figure inserted. ' + error.message);
  }
}
async function chooseFigure(initialFile) {
  const owner = doc;
  const { openFigurePicker } = await import('./figure-picker.mjs');
  if (owner !== doc) return;
  cancelPreview();
  const box = openFigurePicker({
    current: doc,
    initialFile,
    allowPlace: !visualSession && !specialView && !doc.editFile && (doc.scopeIndex ?? -1) < 0,
    onInsert: (candidate, options) => {
      if (owner !== doc) throw new Error('The destination drawing changed. Reopen Insert existing figure.');
      return placeFigure(candidate, options);
    },
  });
  box.addEventListener(
    'close',
    () => {
      if (box.returnValue === 'inserted' && owner === doc) focusWorkspace();
      if (
        owner === doc &&
        (specialView || !$('#preview-panel').hidden) &&
        (lastRenderedSource !== doc.source || compiledBoard.dataset.stale === 'true')
      )
        schedulePreview();
    },
    { once: true },
  );
}
function diagramPreamble() {
  const pieces = [doc.source];
  for (const [name, bytes] of Object.entries(doc.assets || {})) {
    if (name === doc.editFile || !/\.(?:tex|sty|ltx)$/i.test(name)) continue;
    pieces.push(new TextDecoder().decode(bytes));
  }
  if (doc.editFile) pieces.push(activeSource());
  return pieces
    .map((piece) => diagramMacros(piece))
    .filter(Boolean)
    .join('\n');
}
async function insertDiagram() {
  // The new environment belongs at document level, including when the
  // inspector was opened on an included file or inside a math environment.
  const inserted = insertedDiagram(doc.source, emptyDiagram, doc.assets);
  const index = diagramRanges(inserted.source).findIndex((range) => range.start === inserted.start);
  if (index < 0) throw new Error('Could not locate the inserted diagram in this document.');
  checkpoint();
  if (doc.editFile) selectSourceFile('');
  changeSource(inserted.source, { record: false });
  await openDiagram(index);
}
async function openDiagram(index = 0, reveal = true) {
  if (!diagramRanges(activeSource()).length) {
    if (doc.editFile && diagramRanges(doc.source).length) selectSourceFile('');
    else return insertDiagram();
  }
  if (reveal) revealCanvas();
  if (visualSession?.kind === 'diagram' && visualSession.index === index) {
    visualHost.querySelector('.dw-board')?.focus({ preventScroll: true });
    return;
  }
  closeVisual();
  const owner = doc,
    ticket = ++visualTicket;
  const { mountDiagramWorkspace } = await import('./diagram-workspace.mjs');
  if (owner !== doc || ticket !== visualTicket) return;
  const read = () => (diagramRanges(activeSource())[index] ? readDiagram(activeSource(), index) : null);
  const model = read();
  if (!model) return;
  const options = () => ({
    diagramIndex: index,
    diagrams: diagramRanges(activeSource()).map((_, i) => 'Diagram ' + (i + 1)),
    mathPreamble: diagramPreamble(),
  });
  mountVisual(
    'diagram',
    model,
    mountDiagramWorkspace,
    {
      read,
      valid: (m) => !!m,
      options,
      write: (before, after) => writeDiagram(activeSource(), before, after, index),
    },
    {
      ...options(),
      onSelectDiagram: (which) => openDiagram(which, false).catch((error) => info(error.message)),
      onAddDiagram: () => action('insert-diagram'),
      onShare: async () => {
        try {
          const span = diagramRanges(activeSource())[index];
          if (!span) throw new Error('This diagram was removed.');
          const body = expandTeXShorthands(activeSource().slice(span.start, span.end));
          const preamble = diagramMacros(diagramPreamble(), body);
          await clipboard(
            diagramLink((preamble ? preamble + '\n' : '') + body, location.href),
            'Diagram link',
          );
        } catch (error) {
          info(error.message);
        }
      },
    },
  );
  visualSession.index = index;
}
function mountVisual(kind, model, mount, access, options = {}) {
  viewing = kind;
  setPanels('inspector', false);
  visualHost.setAttribute(
    'aria-label',
    { diagram: 'Diagram workspace', plot: 'Plot workspace', surface: '3D scene workspace' }[kind],
  );
  visualHost.hidden = false;
  visualHost.dataset.workspace = kind;
  document.querySelector('.workbench').classList.add('in-plot');
  const session = { kind, model, access, source: activeSource() };
  visualSession = session;
  try {
    session.instance = mount(visualHost, {
      ...options,
      model,
      onStatus: info,
      onSource: () => setPanels('source', true),
      onChange(next) {
        if (visualSession !== session || session.source !== activeSource())
          throw new Error('The source changed. Reopen the editor to use this version.');
        const result = access.write(session.model, next);
        if (result === activeSource()) return session.model;
        localVisualEdit = true;
        try {
          session.source = result;
          changeSource(result);
          session.model = access.read();
          return session.model;
        } finally {
          localVisualEdit = false;
        }
      },
      onClose() {
        closeVisual();
        viewing = 'compiled';
        showSpecial();
      },
    });
  } catch (error) {
    closeVisual();
    refreshBackground();
    throw error;
  }
  refreshBackground();
}

let snapOptions = { geometry: true, guides: true, grid: true };
const narrow = () => matchMedia('(max-width: 760px)').matches;
const info = (message) => {
  statusLine.textContent = message || '';
};
function uiPressed(name, flag) {
  for (const b of $$('[data-action="' + name + '"]')) b.setAttribute('aria-pressed', String(flag));
}
function selectedObjects() {
  return doc.objects.filter((o) => selection.includes(o.id));
}
function reservedNodeNames() {
  // Also reserve literal names inside scopes that are edited in Source.
  return Array.from(activeSource().matchAll(/\(([A-Za-z][\w:-]*)\)/g), (match) => match[1]);
}
function snapState() {
  return {
    source: doc.source,
    viewing,
    surfaceIndex: visualSession?.kind === 'surface' ? visualSession.index : undefined,
    diagramIndex: visualSession?.kind === 'diagram' ? visualSession.index : undefined,
    axisIndex: visualSession?.kind === 'plot' ? visualSession.instance?.getAxisIndex() : undefined,
    editFile: doc.editFile || '',
    fileViews: structuredClone(doc.fileViews || {}),
    assets: { ...doc.assets },
    objects: structuredClone(doc.objects),
    pictureIndex: doc.pictureIndex || 0,
    scopeIndex: doc.scopeIndex,
    pictureData: structuredClone(doc.pictureData || {}),
    selection: [...selection],
  };
}
function checkpoint() {
  undo.push(snapState());
  if (undo.length > 100) undo.shift();
  redo = [];
  historyButtons();
}
function historyButtons() {
  $('[data-action="undo"]').disabled = !undo.length;
  $('[data-action="redo"]').disabled = !redo.length;
}
function requestSave(delay = 180) {
  if (!initialized) return;
  dirty = true;
  generation++;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => flushSave(), delay);
}
function flushSave() {
  clearTimeout(saveTimer);
  if (!dirty) return saveChain;
  dirty = false;
  const item = doc,
    snapshot = structuredClone(item),
    at = generation;
  saveChain = saveChain
    .then(async () => {
      snapshot.id = item.id;
      snapshot.revision = item.revision;
      const saved = await saveDraft(snapshot);
      item.id = saved.id;
      item.revision = saved.revision;
      if (saved.branched) item.title = saved.title;
      if (item === doc) {
        try {
          localStorage.setItem('tikz-studio.active', doc.id);
        } catch {}
        if (document.activeElement !== $('#document-title')) $('#document-title').value = doc.title;
        if (saved.branched) info('Saved as a separate draft after changes in another tab.');
        else if (at === generation) info('Saved on this device');
      }
      storageFailed = false;
    })
    .catch(() => {
      if (item === doc) {
        dirty = true;
        storageFailed = true;
        info('Local save unavailable. Download your project from File.');
      }
    });
  return saveChain;
}
function setPanels(name, open = true) {
  const panel = $('#' + name + '-panel');
  if (!panel) return;
  if (open && (narrow() || name === 'preview')) {
    for (const other of ['source', 'preview', 'inspector'])
      if (other !== name) $('#' + other + '-panel').hidden = true;
  } else if (open && name === 'source') $('#preview-panel').hidden = true;
  panel.hidden = !open;
  for (const i of ['source', 'inspector', 'preview'])
    for (const b of $$('[data-action="' + i + '"]'))
      b.setAttribute('aria-expanded', String(!$('#' + i + '-panel').hidden));
  if (name === 'inspector') inspectorWanted = open;
  if (name === 'source' && open) sourceField.focus();
  if (name === 'preview') {
    if (open) refreshPreview();
    else if (!specialView) cancelPreview();
  }
}
matchMedia('(max-width: 760px)').addEventListener('change', ({ matches }) => {
  if (!matches) return;
  const foreground = ['preview', 'source', 'inspector'].find((name) => !$('#' + name + '-panel').hidden);
  if (foreground) setPanels(foreground, true);
});
function parseDocument(source, previous) {
  if (doc.pictureIndex || (doc.scopeIndex >= 0 && doc.scopeIndex != null)) {
    const pictures = editablePictures(source);
    if (!pictures[doc.pictureIndex]) doc.pictureIndex = 0;
    if (
      doc.scopeIndex >= 0 &&
      doc.scopeIndex != null &&
      !tikzScopes(source, pictures[doc.pictureIndex])[doc.scopeIndex]
    )
      doc.scopeIndex = null;
  }
  const result = parseTikz(source, previous, doc.pictureIndex || 0, doc.scopeIndex ?? null);
  diagnostics = result.diagnostics || [];
  preserved = result.preserved || [];
  const prior = new Map(previous.map((o) => [o.id, o]));
  return result.objects.map((o) => {
    const old = prior.get(o.id);
    if (!old) return o;
    // Grouping, locks and constraints are portable editor data. Explicitly
    // editing a coordinate in source detaches a constraint on that coordinate.
    for (const key of ['group', 'locked']) if (Object.hasOwn(old, key)) o[key] = old[key];
    const sameGeometry = ['x', 'y', 'x2', 'y2', 'r', 'rx', 'ry'].every(
      (key) => (old[key] === undefined && o[key] === undefined) || Math.abs(old[key] - o[key]) < 1e-5,
    );
    if (old.sourceRaw === o.sourceRaw || sameGeometry) {
      for (const key of ['constraint', 'contacts', 'startRef', 'endRef', 'anchorRef'])
        if (old[key] && !o[key]) o[key] = structuredClone(old[key]);
    }
    return o;
  });
}
function reflect() {
  const changedImages = imageNodes.sync(doc.assets);
  for (const object of doc.objects) {
    const image = imageInNode(object, doc.assets);
    if (image) object.image = image;
    else delete object.image;
  }
  if (changedImages) canvas.refreshLabels();
  syncSourcePicker();
  if (sourceField.value !== activeSource()) sourceField.value = activeSource();
  if (document.activeElement !== $('#document-title')) $('#document-title').value = doc.title;
  $('#paper-width').value = String(doc.paper);
  $('#diagnostics').replaceChildren(
    ...diagnostics
      .slice(0, 12)
      .map((d) => button((d.line ? 'Line ' + d.line + ' · ' : '') + d.message, () => focusLine(d.line || 1))),
  );
  selection = selection.filter((id) => doc.objects.some((o) => o.id === id));
  canvas.setObjects(doc.objects);
  canvas.setSelection(selection);
  refreshInspector();
  emptyState();
  historyButtons();
}
function emptyState() {
  $('#empty-state').hidden =
    tool !== 'select' ||
    specialView ||
    visualSession ||
    doc.objects.length > 0 ||
    activeSource().replace(/\\(begin|end)\{tikzpicture\}|%[^\n]*|\s/g, '') !== '';
  const start = $('.start-examples');
  if (!$('#empty-state').hidden && !start.childElementCount) {
    const filters = $('.start-collections');
    function show(label) {
      start.replaceChildren(...startCollections[label].map((title) =>
        el('a', { href: '#example=' + featuredKey(title) }, ...exampleArtwork(title))));
      for (const control of filters.children) control.setAttribute('aria-pressed', String(control.textContent === label));
    }
    for (const label of Object.keys(startCollections)) filters.append(button(label, () => show(label)));
    show('Featured');
  }
}
function refreshInspector() {
  drawInspector(inspector, doc, selection, {
    change: sceneChange,
    act: action,
    select: (ids) => {
      if (specialView && ids.length)
        editShapes({ index: doc.pictureIndex || 0, scope: doc.scopeIndex ?? -1 });
      select(ids);
      canvas.setSelection(ids);
    },
    edit: editLabel,
    preview: (name, opts) => canvas.previewAction(name, opts),
    clearPreview: () => canvas.clearPreview(),
    markKey: (enabled) => canvas.markKey(enabled),
  });
  const special = sceneRanges(activeSource()).length
    ? 'scene3d'
    : diagramRanges(activeSource()).length
      ? 'diagram'
      : plotIn(activeSource())
        ? 'plot'
        : null;
  if (special)
    inspector.prepend(
      button({ scene3d: 'Edit 3D scene', plot: 'Edit plot', diagram: 'Edit diagram' }[special], () =>
        action(special),
      ),
    );
  if (preserved.length) {
    const items = preserved.filter((r) => !['preamble', 'trailing source'].includes(r.kind));
    if (items.length) {
      const list = el(
        'details',
        { class: 'object-list' },
        el('summary', {}, 'Source objects (' + items.length + ')'),
      );
      for (const r of items) {
        const line = activeSource().slice(0, r.start).split('\n').length;
        list.append(
          button(r.kind + ' · line ' + line, () => {
            if (r.kind === 'tikzcd') {
              const i = diagramRanges(activeSource()).findIndex((d) => d.start === r.start);
              if (i >= 0) {
                openDiagram(i).catch((error) => info(error.message));
                return;
              }
            }
            const axes = axesIn(activeSource());
            const axis = axes.findIndex((a) => a.start === r.start);
            if (axis >= 0) {
              openPlot(axis).catch((error) => info(error.message));
              return;
            }
            if (r.kind === 'scope') {
              const i = doc.pictureIndex || 0;
              const scope = tikzScopes(activeSource(), editablePictures(activeSource())[i]).findIndex(
                (p) => p.start === r.start,
              );
              if (scope >= 0 && parseTikz(activeSource(), [], i, scope).objects.length) {
                editShapes({ index: i, scope });
                return;
              }
            }
            setPanels('source', true);
            sourceField.setSelectionRange(r.start, r.end);
            sourceField.focus();
          }),
        );
      }
      inspector.append(list);
    }
  }
}
function select(ids) {
  selection = [...ids];
  refreshInspector();
  if (selection.length && !narrow() && !$('#source-panel').hidden) {
    const o = doc.objects.find((o) => o.id === selection.at(-1));
    if (o && document.activeElement !== sourceField && Number.isInteger(o.sourceStart))
      sourceField.setSelectionRange(o.sourceStart, o.sourceEnd);
  } else if (selection.length && !narrow() && $('#preview-panel').hidden) setPanels('inspector', true);
  if (!selection.length && !inspectorWanted) $('#inspector-panel').hidden = true;
}
function rememberShape(id) {
  if (lastShape === id) return;
  const preset = presetById(id);
  if (!preset) return;
  lastShape = id;
  const glyph = shapeThumbnail(id);
  glyph.classList.add('icon', 'shape-glyph');
  shapeTool.querySelector('.shape-glyph').replaceWith(glyph);
  shapeTool.title = 'Shape presets (S) · ' + preset.label;
  shapeTool.setAttribute('aria-description', 'Last used ' + preset.label);
}
function changeTool(name, notifyCanvas = true) {
  const id = name.startsWith('shape:')
    ? name.slice(6)
    : ['rect', 'circle', 'ellipse'].includes(name)
      ? name
      : null;
  if (id ? !presetById(id) : !drawingTools.some((b) => b.dataset.tool === name)) return;
  tool = name;
  for (const b of drawingTools) b.setAttribute('aria-pressed', String(b.dataset.tool === name));
  shapeTool.classList.toggle('is-active', Boolean(id));
  if (id) rememberShape(id);
  if (notifyCanvas) canvas.setTool(name);
  emptyState();
}
async function chooseShape(id) {
  if (!presetById(id)) return;
  rememberShape(id);
  if (visualSession || (specialView && !editShapes())) {
    // A diagram or axis has its own coordinate system. Give the new shape
    // a native drawing without rewriting that existing environment.
    const source = updateTikz(EMPTY, [], [presetAt(id)]);
    await placeFigure({ kind: 'geometry', source, assets: {} });
    return;
  }
  if (narrow()) revealCanvas();
  changeTool('shape:' + id);
  focusWorkspace();
}
function showShapes() {
  const owner = doc;
  const separate = Boolean(visualSession || (specialView && !geometryTarget()));
  return openShapePicker({
    trigger: shapeTool,
    active: lastShape,
    onSurfacePlot: () => action('insert-surface'),
    hint: separate ? 'Adds the shape in a separate drawing.' : undefined,
    onChoose: (id) => {
      if (owner === doc) chooseShape(id).catch((error) => info(error.message));
    },
  });
}
function sceneChange(objects, reason) {
  if (!initialized) return;
  sourceTyping = false;
  try {
    objects = resolveRelations(objects);
    const next = updateTikz(
      activeSource(),
      doc.objects.filter((o) => !o.unresolved),
      objects.filter((o) => !o.unresolved),
      doc.pictureIndex || 0,
      doc.scopeIndex ?? null,
    );
    checkpoint();
    // Canvas-only relationships and grouping travel with the project.
    const parsed = parseDocument(next, objects);
    const byId = new Map(parsed.map((o) => [o.id, o]));
    doc.objects = objects.map((o) => {
      const data = byId.get(o.id);
      return data
        ? {
            ...o,
            sourceStart: data.sourceStart,
            sourceEnd: data.sourceEnd,
            sourceRaw: data.sourceRaw,
            ...(data.name ? { name: data.name } : {}),
          }
        : o;
    });
    setActiveSource(next);
    reflect();
    requestSave();
    schedulePreview();
    if (reason) info(reason);
  } catch (e) {
    reflect();
    info(e.message);
  }
}
function changeSource(text, { record = true, typing = false, entry } = {}) {
  if (!typing) {
    const mode = activeShorthandMode();
    if (mode !== 'off') text = expandInFile(text, mode);
  }
  const previous = doc.objects;
  const surface = !localVisualEdit && visualSession?.kind === 'surface' ? visualSession : undefined;
  const nextIndex = surface && relocateSurface(activeSource(), text, surface.index, sceneRanges);
  const moved = surface && nextIndex !== surface.index;
  if (record && (!typing || !sourceTyping || moved)) checkpoint();
  if (moved) {
    if (nextIndex === undefined) {
      closeVisual();
      viewing = 'compiled';
    } else surface.index = nextIndex;
  }
  sourceTyping = typing;
  clearTimeout(sourceTimer);
  if (typing)
    sourceTimer = setTimeout(() => {
      sourceTyping = false;
    }, 700);
  setActiveSource(text);
  if (entry !== undefined) doc.source = entry;
  doc.objects = resolveRelations([
    ...parseDocument(
      text,
      previous.filter((o) => !o.unresolved),
    ),
    ...previous.filter((o) => o.unresolved && o.constraint && !text.includes(o.sourceRaw || '\u0000')),
  ]);
  reflect();
  requestSave();
  schedulePreview();
}
function history(back) {
  sourceTyping = false;
  const from = back ? undo : redo,
    to = back ? redo : undo;
  if (!from.length) return;
  to.push(snapState());
  const state = from.pop();
  const sameView =
    state.editFile === (doc.editFile || '') &&
    state.viewing === viewing &&
    state.surfaceIndex === (visualSession?.kind === 'surface' ? visualSession.index : undefined) &&
    state.diagramIndex === (visualSession?.kind === 'diagram' ? visualSession.index : undefined) &&
    state.axisIndex === (visualSession?.kind === 'plot' ? visualSession.instance?.getAxisIndex() : undefined);
  if (!sameView) closeVisual();
  else visualTicket++;
  viewing = state.viewing;
  doc.source = state.source;
  doc.editFile = state.editFile;
  doc.assets = state.assets;
  doc.fileViews = state.fileViews;
  doc.pictureIndex = state.pictureIndex || 0;
  doc.scopeIndex = state.scopeIndex;
  doc.pictureData = state.pictureData || {};
  doc.objects = state.objects;
  selection = state.selection;
  parseDocument(activeSource(), doc.objects);
  reflect();
  requestSave();
  schedulePreview();
  if (!sameView) {
    if (
      viewing === 'surface' &&
      sceneRanges(activeSource()).some((r) => r.pictureIndex === state.surfaceIndex)
    )
      openSurface(state.surfaceIndex, false).catch((error) => info(error.message));
    else if (viewing === 'diagram' && diagramRanges(activeSource())[state.diagramIndex])
      openDiagram(state.diagramIndex, false).catch((error) => info(error.message));
    else if (viewing === 'plot' && plotIn(activeSource()))
      openPlot(state.axisIndex, false).catch((error) => info(error.message));
    else if (viewing === 'geometry' || viewing === 'auto') canvas.fit();
  }
  info(back ? 'Undone' : 'Redone');
}
function focusLine(n, file) {
  if (file !== undefined && (doc.editFile || '') !== file) selectSourceFile(file);
  setPanels('source');
  const lines = activeSource().split('\n');
  const start = lines.slice(0, Math.max(0, n - 1)).reduce((v, l) => v + l.length + 1, 0);
  sourceField.setSelectionRange(start, start + (lines[n - 1]?.length || 0));
  sourceField.focus();
}
function precision(values) {
  const length = el('input', { value: values.length.toFixed(3) + ' cm', 'aria-label': 'Length' });
  const angle = el('input', { value: String(+values.angle.toFixed(2)), type: 'number', step: 'any' });
  modal('Exact segment', el('div', { class: 'fields' }, field('Length', length), field('Angle (°)', angle)), {
    accept: () => {
      const m = length.value.trim().match(/^([0-9]*\.?[0-9]+)\s*(cm|mm|in|pt)?$/i);
      if (!m || !(Number(m[1]) > 0) || !Number.isFinite(angle.valueAsNumber))
        throw new Error('Enter a positive length and a finite angle.');
      canvas.action('exact-segment', {
        length: Number(m[1]) * { cm: 1, mm: 0.1, in: 2.54, pt: 2.54 / 72.27 }[m[2]?.toLowerCase() || 'cm'],
        angle: angle.valueAsNumber,
      });
    },
  });
}
function editLabel(id) {
  const o = doc.objects.find((x) => x.id === id);
  if (!o) return;
  if (o.image) {
    select([id]);
    setPanels('inspector', true);
    return;
  }
  document.querySelector('.inline-label')?.dispatchEvent(new Event('finish-edit'));
  const frame = $('#canvas').parentElement,
    svg = $('#canvas'),
    view = canvas.getView(),
    p = labelPosition(o);
  const original = o.text || '';
  const mathMode = !original || /^\$[\s\S]*\$$/.test(original) || (o.type === 'label' && original === 'x');
  const input = el('input', {
    value: original.replace(/^\$([\s\S]*)\$$/, '$1'),
    autocomplete: 'off',
    spellcheck: false,
    'aria-label': 'LaTeX label',
    placeholder: '\\phi',
  });
  const mode = el(
    'select',
    { 'aria-label': 'Label mode' },
    el('option', { value: 'math', selected: mathMode }, 'Math'),
    el('option', { value: 'text', selected: !mathMode }, 'Text'),
  );
  const form = el(
    'form',
    { class: 'inline-label' },
    mode,
    input,
    el('button', { type: 'submit', 'aria-label': 'Apply label' }, '✓'),
  );
  attachShorthandInput(input, () => (mode.value === 'math' ? 'math' : 'off'));
  form.style.left =
    Math.max(6, Math.min(frame.clientWidth - 244, svg.clientWidth / 2 + (p.x - view.cx) * view.scale - 100)) +
    'px';
  form.style.top =
    Math.max(6, Math.min(frame.clientHeight - 50, svg.clientHeight / 2 - (p.y - view.cy) * view.scale - 20)) +
    'px';
  frame.append(form);
  let finished = false;
  function finish(apply) {
    if (finished) return;
    finished = true;
    form.remove();
    const value = mode.value === 'math' ? expandMathShorthands(input.value.trim()) : input.value.trim();
    const text = mode.value === 'math' && value && !/^\$[\s\S]*\$$/.test(value) ? '$' + value + '$' : value;
    if (apply && text !== original) {
      const next = structuredClone(doc.objects),
        target = next.find((x) => x.id === id);
      if (target) {
        target.text = text;
        sceneChange(next, 'Label updated');
      }
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    finish(true);
    svg.focus();
  };
  form.onfocusout = () =>
    queueMicrotask(() => {
      if (!form.contains(document.activeElement)) finish(true);
    });
  form.onkeydown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      finish(false);
      svg.focus();
    }
  };
  form.addEventListener('finish-edit', () => finish(true));
  input.focus();
  input.select();
}
const canvas = createCanvas($('#canvas'), {
  gestureArea: $('#canvas').parentElement,
  gesturesActive: () => !specialView && !visualSession,
  reservedNodeNames,
  onChange: sceneChange,
  onSelect: (ids) => {
    if (initialized) select(ids);
  },
  onEdit: editLabel,
  onStatus: info,
  onView: (v) => {
    if (specialView) return;
    $('#zoom-level').textContent = Math.round((v.scale / 37.79527559) * 100) + '%';
    if (initialized) {
      doc.view = v;
      requestSave(500);
    }
  },
  onTool: (t) => changeTool(t, false),
  onPrecision: precision,
  renderLabel(group, text, object, scale) {
    return object.image
      ? imageNodes.draw(group, object.image, doc.assets[object.image.file], scale)
      : renderLabel(group, text, object);
  },
});
onLabelsReady(() => canvas.refreshLabels());

let documentSwitch = 0;
async function showDocument(next, save = true, boot = false) {
  const turn = ++documentSwitch;
  if (!boot) await startup;
  if (initialized) {
    if (document.activeElement === $('#document-title')) document.activeElement.blur();
    await flushSave();
    if (turn !== documentSwitch) return;
    if (storageFailed && dirty && backedUp !== generation) {
      info('Download the current project before switching documents.');
      return;
    }
  }
  initialized = false;
  cancelPreview();
  closeVisual();
  viewing = next.proofFirst ? 'compiled' : 'auto';
  svgPages = [];
  activePage = 0;
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = undefined;
  doc = next;
  doc.source = expandTeXShorthands(doc.source);
  doc.assets = expandTeXAssets(doc.assets || {}, doc.source);
  doc.grid = normalizeGrid(doc.grid);
  canvas.setGrid(doc.grid);
  uiPressed('grid', doc.grid.enabled);
  selection = [];
  undo = [];
  redo = [];
  sourceTyping = false;
  const old = new Map((doc.objects || []).map((o) => [o.id, o]));
  if (doc.editFile && !Object.hasOwn(doc.assets, doc.editFile)) doc.editFile = '';
  const restored = parseDocument(activeSource(), doc.objects || []);
  doc.objects = resolveRelations([
    ...restored.map((o) => ({ ...old.get(o.id), ...o })),
    ...Array.from(old.values()).filter(
      (o) => o.unresolved && o.constraint && !restored.some((v) => v.id === o.id),
    ),
  ]);
  const savedView = doc.view;
  canvas.setPaperWidth?.(doc.paper);
  canvas.setTool('select');
  changeTool('select', false);
  for (const panel of ['source', 'preview', 'inspector']) setPanels(panel, false);
  specialView = false;
  proofViewport.reset();
  compiledBoard.hidden = true;
  compiledFigure.replaceChildren();
  $('#preview').replaceChildren();
  lastRenderedSource = null;
  refreshBackground();
  reflect();
  if (savedView && Number.isFinite(savedView.scale) && savedView.scale > 0) canvas.setView(savedView);
  else canvas.fit();
  doc.view = canvas.getView();
  initialized = true;
  dirty = false;
  backedUp = -1;
  storageFailed = false;
  if (save) requestSave();
  else {
    try {
      localStorage.setItem('tikz-studio.active', doc.id);
    } catch {}
    info('Saved on this device');
  }
  const destination =
    doc.preferDiagram && diagramRanges(activeSource()).length ? 'diagram' : initialWorkspace(activeSource());
  try {
    if (destination === 'surface') await openSurface();
    else if (destination === 'diagram') await openDiagram();
    else if (destination === 'plot') await openPlot();
    else if (destination === 'geometry') {
      viewing = 'geometry';
      refreshBackground();
    } else if (specialView) showSpecial();
  } catch (error) {
    viewing = 'compiled';
    showSpecial();
    info(error.message);
  }
  if (doc.externalMacros)
    info('This diagram uses external macros. Add the definitions in Source or Project files.');
}
function cancelPreview() {
  clearTimeout(previewTimer);
  previewEpoch++;
  previewAbort?.abort();
}
function schedulePreview() {
  cancelPreview();
  refreshBackground();
  if (specialView || !$('#preview-panel').hidden) {
    $('#preview').dataset.stale = 'true';
    compiledBoard.dataset.stale = 'true';
    previewTimer = setTimeout(() => refreshPreview(), 600);
  }
}
function setPreviewStatus(text, line, file) {
  let caption = $('#compile-status');
  if (!caption) {
    caption = el('div', { id: 'compile-status', role: 'status' });
    $('#preview').before(caption);
  }
  caption.replaceChildren(line ? button(text, () => focusLine(line, file)) : document.createTextNode(text));
}
async function refreshPreview() {
  cancelPreview();
  const epoch = previewEpoch,
    source = doc.source,
    assets = doc.assets,
    controller = new AbortController();
  previewAbort = controller;
  compiledBoard.dataset.stale = 'true';
  if (specialView && !compiledFigure.childElementCount) compiledFigure.textContent = 'Compiling TeX…';
  setPreviewStatus(lastRenderedSource ? 'Updating preview…' : 'Compiling TeX…');
  try {
    const { compileTikz } = await import('./compiler.mjs');
    if (epoch !== previewEpoch) return;
    const { pages } = await compileTikz(source, { assets, signal: controller.signal });
    if (epoch !== previewEpoch) return;
    svgPages = pages;
    activePage = Math.min(activePage, pages.length - 1);
    displayPage(activePage);
    compiledBoard.dataset.stale = 'false';
    lastRenderedSource = source;
    $('#preview').dataset.stale = 'false';
    setPreviewStatus('Compiled locally');
  } catch (e) {
    if (epoch === previewEpoch && e.name !== 'AbortError') {
      if (specialView) {
        boardControls.append(
          button((lastRenderedSource ? 'Previous preview · ' : '') + 'Compile error · show source', () =>
            focusLine(e.line || 1, e.file || ''),
          ),
        );
        if (!compiledFigure.childElementCount) compiledFigure.textContent = e.message;
      }
      setPreviewStatus(
        (e.file ? e.file + ' · ' : '') +
          (e.line ? 'Line ' + e.line + ' · ' : '') +
          e.message +
          (lastRenderedSource ? ' · Previous preview shown' : ''),
        e.line,
        e.file || '',
      );
    }
  }
}
function displayPage(index) {
  if (!svgPages[index]) return;
  if (index !== activePage) proofViewport.center();
  activePage = index;
  const img = el('img', { alt: 'Compiled TeX, page ' + (index + 1) });
  const url = URL.createObjectURL(new Blob([svgPages[index]], { type: 'image/svg+xml' }));
  img.src = url;
  const art = img.cloneNode();
  art.draggable = false;
  art.onload = () => proofViewport.draw();
  compiledFigure.replaceChildren(art);
  $('#preview').replaceChildren(img);
  for (const [parent, where] of [
    [compiledBoard, boardControls],
    [$('#preview-panel'), $('#preview')],
  ]) {
    parent.querySelector('.page-picker')?.remove();
    if (svgPages.length > 1) {
      const picker = el('select', { 'aria-label': 'Rendered page' });
      svgPages.forEach((_, i) =>
        picker.append(
          el('option', { value: i, selected: i === index }, 'Page ' + (i + 1) + ' of ' + svgPages.length),
        ),
      );
      picker.onchange = () => displayPage(Number(picker.value));
      where.before(el('div', { class: 'page-picker' }, picker));
    }
  }
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = url;
}
const proofViewport = attachProofViewport(compiledFigure, {
  active: () => specialView,
  onScale: (scale) => {
    $('#zoom-level').textContent = Math.round(scale * 100) + '%';
  },
});
compiledFigure.addEventListener('keydown', (e) => {
  if (
    e.isComposing ||
    e.defaultPrevented ||
    e.metaKey ||
    e.ctrlKey ||
    e.altKey ||
    e.shiftKey ||
    svgPages.length < 2
  )
    return;
  const step = { PageUp: -1, PageDown: 1 }[e.key];
  if (step) {
    e.preventDefault();
    displayPage(Math.max(0, Math.min(svgPages.length - 1, activePage + step)));
  }
});
function geometryTarget(preferred) {
  const src = activeSource(),
    pictures = editablePictures(src);
  const choices =
    preferred === undefined
      ? [...new Set([doc.pictureIndex || 0, ...pictures.map((_, i) => i)])]
      : [preferred];
  for (const index of choices) {
    const scopes = tikzScopes(src, pictures[index]);
    for (const scope of [-1, ...scopes.map((_, i) => i)]) {
      const objects =
        index === (doc.pictureIndex || 0) && scope === (doc.scopeIndex ?? -1)
          ? doc.objects
          : parseTikz(src, [], index, scope).objects;
      if (objects.length) return { index, scope };
    }
  }
}
function editShapes(target = geometryTarget()) {
  if (!target) return false;
  closeVisual();
  revealCanvas();
  selectPicture(target.index, target.scope);
  $('#canvas').focus({ preventScroll: true });
  return true;
}
async function editIncluded(file) {
  selectSourceFile(file);
  if (sceneRanges(activeSource()).length) await openSurface();
  else if (diagramRanges(activeSource()).length) await openDiagram();
  else if (plotIn(activeSource())) await openPlot();
  else if (!editShapes()) setPanels('source', true);
}
function refreshBackground() {
  const hasPlot =
    /\\(?:addplot|begin\s*\{(?:axis|semilog|loglog))/.test(activeSource()) && plotIn(activeSource());
  const blank = activeSource().replace(/\\(begin|end)\{tikzpicture\}|%[^\n]*|\s/g, '') === '';
  const pictures = editablePictures(activeSource());
  const mixed =
    pictures.length > 1 || preserved.some((r) => !['preamble', 'trailing source'].includes(r.kind));
  if (visualSession && visualSession.source !== activeSource() && !localVisualEdit) {
    try {
      const model = visualSession.access.read();
      if (model && visualSession.access.valid(model)) {
        visualSession.model = model;
        visualSession.instance.update(model, visualSession.access.options?.());
        visualSession.source = activeSource();
      } else closeVisual();
    } catch {
      closeVisual();
    }
  }
  specialView =
    !visualSession &&
    !blank &&
    (viewing === 'compiled' ||
      (!doc.objects.length && viewing !== 'geometry') ||
      (mixed && viewing === 'auto'));
  compiledBoard.hidden = !specialView;
  proofButton.hidden = Boolean(visualSession) || specialView || !(mixed || doc.proofFirst);
  if (!visualSession && !specialView && pictures.length) {
    const options = pictures.flatMap((p, i) => [
      [i + ':-1', 'Picture ' + (i + 1)],
      ...tikzScopes(activeSource(), p).map((_, j) => [
        i + ':' + j,
        'Scope ' + (i + 1) + '.' + (j + 1) + ' · local coordinates',
      ]),
    ]);
    pictureSelect.hidden = options.length < 2;
    const choices = options.map(([key]) => key).join(',');
    if (pictureSelect.dataset.choices !== choices) {
      pictureSelect.replaceChildren(...options.map(([key, label]) => el('option', { value: key }, label)));
      pictureSelect.dataset.choices = choices;
    }
    pictureSelect.value = (doc.pictureIndex || 0) + ':' + (doc.scopeIndex ?? -1);
  } else pictureSelect.hidden = true;
  const buttons = [];
  if (hasPlot) buttons.push(button('Edit plot', () => action('plot')));
  const surfaces = sceneRanges(activeSource());
  if (surfaces.length === 1)
    buttons.push(
      button('Edit 3D scene', () => openSurface(surfaces[0].pictureIndex).catch((e) => info(e.message))),
    );
  else if (surfaces.length > 1) {
    const picker = el(
      'select',
      { 'aria-label': '3D scene to edit' },
      ...surfaces.map((r, i) =>
        el(
          'option',
          { value: r.pictureIndex },
          'Scene ' + (i + 1) + ' · ' + (r.model.objects[0]?.name || 'Empty scene'),
        ),
      ),
    );
    buttons.push(
      picker,
      button('Edit 3D scene', () => openSurface(Number(picker.value)).catch((e) => info(e.message))),
    );
  }
  if (diagramRanges(activeSource()).length) buttons.push(button('Edit diagram', () => action('diagram')));
  if (specialView && geometryTarget()) buttons.push(button('Edit shapes', () => editShapes()));
  if (specialView && !doc.editFile) {
    const files = Object.keys(doc.assets).filter((name) => /\.(?:tex|ltx|latex|pgf|tikz)$/i.test(name));
    const figures = files.filter((name) => {
      const bytes = doc.assets[name];
      if (!assetText.has(bytes)) assetText.set(bytes, new TextDecoder().decode(bytes));
      return /\\(?:tikz\b|(?:begin\s*\{(?:tikzpicture|tikzcd|axis|semilog[xy]axis|loglogaxis|scope)\})|addplot|draw\b|fill\b|node\b|coordinate\b)/.test(
        assetText.get(bytes),
      );
    });
    const choose = (name) => editIncluded(name).catch((error) => info(error.message));
    if (figures.length === 1) buttons.push(button('Edit ' + figures[0], () => choose(figures[0])));
    else if (figures.length > 1) {
      const select = el(
        'select',
        { 'aria-label': 'Included figure' },
        ...figures.map((name) => el('option', { value: name }, name)),
      );
      buttons.push(
        select,
        button('Edit included figure', () => choose(select.value)),
      );
    }
  }
  buttons.push(button('Edit source', () => setPanels('source', true)));
  boardControls.replaceChildren(...buttons);
  compiledFigure.ondblclick = (event) => {
    if (event.button === 0 && !event.ctrlKey) boardControls.querySelector('button')?.click();
  };
  for (const b of drawingTools)
    b.disabled = !!visualSession || (specialView && !buttons.some((b) => b.textContent === 'Edit shapes'));
  for (const b of document.querySelectorAll(
    '[data-action="snap"],[data-action="snap-options"],[data-action="grid"],[data-action="grid-options"]',
  ))
    b.disabled = specialView || !!visualSession;
  if (!specialView && initialized && !visualSession)
    $('#zoom-level').textContent = Math.round((canvas.getView().scale / 37.79527559) * 100) + '%';
  emptyState();
}
function showSpecial() {
  refreshBackground();
  if (specialView) {
    refreshPreview();
  } else setPanels('preview', true);
}
async function openFile(file) {
  if (!file) return;
  if (/\.(png|jpe?g)$/i.test(file.name) || /^image\/(?:png|jpeg)$/.test(file.type)) return chooseFigure(file);
  if (file.size > 48 * 1024 * 1024) throw new Error('Maximum file size is 48 MB.');
  let next;
  if (/\.zip$/i.test(file.name)) next = readProject(new Uint8Array(await file.arrayBuffer()));
  else {
    const text = await file.text();
    if (text.includes('\0')) throw new Error('Open a TeX source file or a project ZIP.');
    next = imported(file.name.replace(/\.(tex|tikz|latex)$/i, ''), text);
  }
  await showDocument(next);
}
function imported(title, text) {
  if (text.includes('\0')) throw new Error('Expected TeX text.');
  const link = readDiagramLink(text, location.href);
  if (link)
    return {
      ...newDocument(link.title, link.source),
      preferDiagram: true,
      externalMacros: link.externalMacros,
    };
  return { ...newDocument(title, pastedTeX(text)), proofFirst: true };
}
function pasteDialog() {
  const input = el('textarea', {
    rows: 10,
    spellcheck: false,
    'aria-label': 'TeX to import',
    placeholder: 'Paste TeX, a Quiver link, or a shared diagram link',
  });
  modal('Paste TeX', el('div', { class: 'workspace-form' }, input), {
    action: 'Open figure',
    wide: true,
    accept: async () => {
      if (!input.value.trim()) throw new Error('Paste some TeX first.');
      await showDocument(imported('Pasted figure', input.value));
    },
  });
  input.focus();
}
async function fileMenu() {
  const box = $('#file-dialog'),
    list = $('#document-list');
  list.replaceChildren();
  box.showModal();
  await flushSave();
  let items;
  try {
    items = await drafts();
  } catch {
    return;
  }
  if (items.length)
    list.append(
      el('h3', {}, 'On this device'),
      ...items.slice(0, 30).map((item) =>
        button(item.title || 'Untitled figure', async () => {
          box.close();
          await showDocument(item, false);
        }),
      ),
    );
}
async function clipboard(text, label = 'TikZ') {
  if (label === 'TikZ') text = portableTeX(text, doc.assets);
  try {
    await navigator.clipboard.writeText(text);
    info(label + ' copied');
  } catch {
    const area = el('textarea', { value: text, rows: 8, readonly: true, 'aria-label': 'Copy TikZ source' });
    modal('Copy ' + label, area);
    area.focus();
    area.select();
  }
}
async function examples(collection, insert = false) {
  const owner = doc;
  const { openExamples, studioExamples } = await import('./examples-gallery.mjs');
  if (doc !== owner || $('dialog.examples-gallery[open]')) return;
  const box = openExamples(
    studioExamples,
    async (title, source) => {
      if (!insert) return showDocument(newDocument(title, source));
      const { figureCandidates } = await import('./figure-insert.mjs');
      if (doc !== owner) throw new Error('The destination drawing changed. Reopen Insert example.');
      const figures = figureCandidates({ title, source, assets: {} });
      if (figures.length !== 1) throw new Error('Open this example as a document to edit its figures.');
      await placeFigure(figures[0]);
    },
    { collection, insert },
  );
  box.addEventListener(
    'close',
    () => {
      if (box.returnValue === 'opened') focusWorkspace();
    },
    { once: true },
  );
}

import { commands } from './commands.mjs';
import { combinedBounds, resolveRelations, labelPosition } from './geometry.mjs';
const documentActions = new Set([
  'actions',
  'new',
  'open',
  'paste-tex',
  'shorthands',
  'examples',
  'file',
  'save-project',
  'assets',
  'export-tex',
  'export-svg',
  'export-pdf',
  'copy',
  'source',
  'preview',
  'insert-diagram',
  'insert-figure',
  'shapes',
  'insert-plot',
  'scene3d',
  'insert-surface',
  'advanced-examples',
  'algebraic-geometry-examples',
  'featured-examples',
  'insert-example',
  'plot',
  'diagram',
  'undo',
  'redo',
  'about',
  'keys',
]);
const viewCommands = new Set(['fit', 'fit-selection', 'actual-size', 'zoom-in', 'zoom-out']);
function commandAvailable(command) {
  if (viewCommands.has(command)) return !visualSession || !!visualSession.instance?.viewAction;
  if (documentActions.has(command) || command.startsWith('shape:')) return true;
  if (visualSession) return false;
  if (specialView)
    return (
      ['fit', 'actual-size', 'styles', 'inspector', 'objects'].includes(command) ||
      (command.startsWith('tool-') && drawingTools.some((b) => !b.disabled))
    );
  return true;
}
function actionsDialog() {
  const box = $('#actions-dialog'),
    search = $('#action-search'),
    results = $('#action-results');
  function update() {
    const q = search.value.toLowerCase().trim().split(/\s+/);
    const tools = drawingTools.map((b) => [
      'tool-' + b.dataset.tool,
      b.getAttribute('aria-label'),
      'drawing tool',
    ]);
    const presets = search.value.trim()
      ? shapePresets.map((p) => ['shape:' + p.id, p.label, p.group + ' ' + p.keywords + ' shape preset'])
      : [];
    const matches = [...commands, ...tools, ...presets].filter(
      (entry) =>
        commandAvailable(entry[0]) && q.every((word) => entry.join(' ').toLowerCase().includes(word)),
    );
    results.replaceChildren(
      ...matches.map(([cmd, label]) =>
        button(label, () => {
          box.close();
          action(cmd);
        }),
      ),
    );
    if (!matches.length) results.append(el('p', {}, 'No matching actions.'));
  }
  search.value = '';
  search.oninput = update;
  update();
  box.showModal();
  search.focus();
  search.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      results.querySelector('button')?.click();
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      results.querySelector('button')?.focus();
    }
  };
}
function assetDialog() {
  const list = el('div'),
    input = el('input', { type: 'file', multiple: true });
  const body = el('div', { class: 'workspace-form' }, field('Attach files', input), list);
  const urls = [];
  function clearImages() {
    while (urls.length) URL.revokeObjectURL(urls.pop());
  }
  function render() {
    clearImages();
    syncSourcePicker();
    list.replaceChildren(
      ...Object.keys(doc.assets).map((name) => {
        const bytes = doc.assets[name],
          image = rasterInfo(name, bytes);
        const tools = [];
        if (image) {
          const file = new File([bytes], name, { type: image.mime }),
            url = URL.createObjectURL(file);
          urls.push(url);
          tools.push(
            el('img', { src: url, alt: '', class: 'asset-thumbnail' }),
            el('span', {}, name),
            button('Insert…', () => {
              box.close();
              chooseFigure(file).catch((error) => info(error.message));
            }),
          );
        } else {
          tools.push(el('span', {}, name));
          if (editableFile(name))
            tools.push(
              button('Edit', () => {
                box.close();
                if (/\.(?:tex|ltx|latex|pgf|tikz)$/i.test(name))
                  editIncluded(name).catch((error) => info(error.message));
                else {
                  selectSourceFile(name);
                  setPanels('source', true);
                }
              }),
            );
        }
        return el(
          'div',
          { class: 'field-actions' },
          ...tools,
          button('Remove', () => {
            checkpoint();
            if (doc.editFile === name) selectSourceFile('');
            delete doc.assets[name];
            if (visualSession) visualSession.source = null;
            reflect();
            requestSave();
            schedulePreview();
            render();
          }),
        );
      }),
    );
  }
  input.onchange = async () => {
    try {
      const incoming = Array.from(input.files),
        used = Object.values(doc.assets).reduce((n, b) => n + b.byteLength, 0);
      if (used + incoming.reduce((n, f) => n + f.size, 0) > 40 * 1024 * 1024)
        throw new Error('Project assets must fit within 40 MB.');
      if (Object.keys(doc.assets).length + incoming.length > 297)
        throw new Error('A project can contain up to 297 attachments.');
      const names = new Set(Object.keys(doc.assets));
      for (const f of incoming) {
        if (!safePath(f.name) || f.name === 'project.json')
          throw new Error('Choose an asset with a simple, distinct filename.');
        if (names.has(f.name)) throw new Error('An asset with that name already exists.');
        names.add(f.name);
      }
      const owner = doc;
      const additions = await Promise.all(
        incoming.map(async (f) => [f.name, new Uint8Array(await f.arrayBuffer())]),
      );
      if (owner !== doc) return;
      checkpoint();
      doc.assets = expandTeXAssets({ ...doc.assets, ...Object.fromEntries(additions) }, doc.source);
      if (visualSession) visualSession.source = null;
      reflect();
      requestSave();
      render();
      schedulePreview();
    } catch (error) {
      body.append(el('p', { role: 'alert' }, error.message));
    }
  };
  const box = modal('Project assets', body);
  box.addEventListener('close', clearImages, { once: true });
  render();
}
function styleDialog() {
  return namedStyles({
    getSource: activeSource,
    getObjects: () => doc.objects,
    selection: [...selection],
    highlight: (ids) => canvas.setSelection(ids),
    apply: changeSource,
  });
}
function copySelection() {
  if (!selection.length) {
    clipboard(activeSource());
    return;
  }
  try {
    clipboard(
      selectionTikz(activeSource(), doc.objects, selection, doc.pictureIndex || 0, doc.scopeIndex ?? null),
    );
    return;
  } catch {}
  const snippet = activeSource();
  const content = el(
    'div',
    { class: 'workspace-form' },
    el(
      'p',
      {},
      'This figure has shared definitions or named anchors. Copy the full figure to include its dependencies.',
    ),
  );
  const b = modal('Copy selection', content);
  content.append(
    button('Copy complete figure', () => {
      b.close();
      clipboard(snippet);
    }),
  );
}
function scaleDialog() {
  const objects = selectedObjects().length ? selectedObjects() : doc.objects,
    b = combinedBounds(objects);
  if (!b || !b.width) {
    info('Select geometry with a measurable width.');
    return;
  }
  const input = el('input', { type: 'number', step: 'any', min: 0.001, value: +b.width.toFixed(3) });
  modal('Set figure width', field('Width (cm) · labels keep their size', input), {
    accept: () => {
      if (!input.reportValidity() || !(input.valueAsNumber > 0)) return false;
      const factor = input.valueAsNumber / b.width,
        ids = new Set(objects.map((o) => o.id)),
        next = structuredClone(doc.objects);
      for (const o of next) {
        if (!ids.has(o.id)) continue;
        for (const k of ['x', 'x2', 'c1x', 'c2x'])
          if (Number.isFinite(o[k])) o[k] = b.x + (o[k] - b.x) * factor;
        for (const k of ['y', 'y2', 'c1y', 'c2y'])
          if (Number.isFinite(o[k])) o[k] = b.y + (o[k] - b.y) * factor;
        for (const k of ['r', 'rx', 'ry']) if (Number.isFinite(o[k])) o[k] *= factor;
        if (o.points)
          o.points = o.points.map((p) => ({ x: b.x + (p.x - b.x) * factor, y: b.y + (p.y - b.y) * factor }));
      }
      sceneChange(next, 'Resized figure');
      canvas.fit();
    },
  });
}
async function exportGraphic(kind) {
  info('Compiling ' + kind.toUpperCase() + '…');
  const currentDoc = doc;
  const { compileTikz } = await import('./compiler.mjs');
  cancelPreview();
  try {
    const result = await compileTikz(currentDoc.source, { assets: currentDoc.assets, output: kind });
    download(
      fileStem(currentDoc.title) + '.' + kind,
      kind === 'svg' ? result.pages[Math.min(activePage, result.pages.length - 1)] : result.pdf,
      kind === 'svg' ? 'image/svg+xml' : 'application/pdf',
    );
    info(kind.toUpperCase() + ' downloaded');
  } finally {
    if (
      doc === currentDoc &&
      lastRenderedSource !== doc.source &&
      (specialView || !$('#preview-panel').hidden)
    )
      schedulePreview();
  }
}
async function action(command, options = {}) {
  if (!command) return;
  try {
    if (command.startsWith('shape:')) {
      await chooseShape(command.slice(6));
      return;
    }
    if (command.startsWith('tool-')) {
      if (visualSession || (specialView && !editShapes())) return;
      if (narrow()) revealCanvas();
      changeTool(command.slice(5));
      $('#canvas').focus({ preventScroll: true });
      return;
    }
    if (command !== 'file' && $('#file-dialog').open) $('#file-dialog').close();
    switch (command) {
      case 'shapes':
        showShapes();
        break;
      case 'actions':
        actionsDialog();
        break;
      case 'shorthands':
        openShorthandReference();
        break;
      case 'file':
        await fileMenu();
        break;
      case 'insert-example':
        examples(undefined, true);
        break;
      case 'featured-examples':
        await examples('Featured');
        break;
      case 'algebraic-geometry-examples':
        await examples('Algebraic geometry');
        break;
      case 'advanced-examples':
        examples('Advanced');
        break;
      case 'scene3d':
        if (sceneRanges(activeSource()).length) await openSurface();
        else if (!doc.editFile && (!doc.source.trim() || doc.source.trim() === EMPTY.trim()))
          await placeFigure({ kind: 'scene3d', source: sceneTeX(sceneDefaults()), assets: {} });
        else await insertSurface(undefined, sceneDefaults());
        break;
      case 'insert-surface':
        await insertSurface(options.surfaceId);
        break;
      case 'examples':
        await examples();
        break;
      case 'new':
        await showDocument(newDocument());
        break;
      case 'paste-tex':
        pasteDialog();
        break;
      case 'open':
        $('#file-input').click();
        break;
      case 'source':
        setPanels('source', $('#source-panel').hidden);
        break;
      case 'close-source':
        setPanels('source', false);
        break;
      case 'inspector':
        setPanels('inspector', $('#inspector-panel').hidden);
        break;
      case 'preview':
        setPanels('preview', true);
        break;
      case 'close-preview':
        setPanels('preview', false);
        break;
      case 'undo':
        history(true);
        break;
      case 'redo':
        history(false);
        break;
      case 'copy':
        await clipboard(doc.source);
        break;
      case 'copy-selection':
        copySelection();
        break;
      case 'duplicate':
        canvas.action(command, { reservedNames: reservedNodeNames() });
        break;
      case 'save-project':
        {
          const project = doc,
            { quiverFiles } = await import('./compiler-quiver.mjs');
          const assets = await quiverFiles(standalone(project.source, project.assets), project.assets);
          download(
            fileStem(project.title) + '.tikz.zip',
            projectZip({ ...project, assets }, standalone),
            'application/zip',
          );
        }
        backedUp = generation;
        info('Project downloaded');
        break;
      case 'assets':
        assetDialog();
        break;
      case 'export-tex':
        download(fileStem(doc.title) + '.tex', standalone(doc.source, doc.assets), 'application/x-tex');
        info('TeX downloaded');
        break;
      case 'export-svg':
      case 'export-pdf':
        await exportGraphic(command.slice(7));
        break;
      case 'snap':
        snap = !snap;
        canvas.setSnap(snap);
        uiPressed(command, snap);
        break;
      case 'snap-options': {
        const body = el('div', { class: 'workspace-form' });
        for (const [k, label] of [
          ['geometry', 'Geometry and contact points'],
          ['guides', 'Alignment and equal spacing'],
          ['grid', 'Grid points'],
        ]) {
          const cb = el('input', { type: 'checkbox', checked: snapOptions[k] });
          cb.onchange = () => {
            snapOptions[k] = cb.checked;
            canvas.setSnapOptions(snapOptions);
          };
          body.append(field(label, cb));
        }
        modal('Snapping', body);
        break;
      }
      case 'about': {
        modal(
          'TikZ Studio',
          el(
            'div',
            { class: 'workspace-form' },
            el('p', {}, 'Figures stay on this device. Download a project for a portable backup.'),
            el(
              'a',
              {
                href: 'https://github.com/zengrf/zengrf.github.io/tree/main/tikz',
                target: '_blank',
                rel: 'noopener',
              },
              'Source code and licenses',
            ),
            el('a', { href: 'https://tikz.dev/', target: '_blank', rel: 'noopener' }, 'PGF/TikZ manual'),
          ),
        );
        break;
      }
      case 'grid':
        if (specialView) break;
        doc.grid.enabled = !doc.grid.enabled;
        canvas.setGrid(doc.grid);
        uiPressed(command, doc.grid.enabled);
        requestSave();
        break;
      case 'grid-options':
        if (specialView) break;
        editGrid(
          doc.grid,
          canvas.getView().scale,
          (draft) => canvas.setGrid(draft),
          (next) => {
            doc.grid = next;
            uiPressed('grid', next.enabled);
            requestSave();
          },
          () => canvas.setGrid(doc.grid),
        );
        break;
      case 'objects':
        setPanels('inspector', true);
        if (inspector.querySelector('details')) inspector.querySelector('details').open = true;
        break;
      case 'styles':
        styleDialog();
        break;
      case 'size':
        scaleDialog();
        break;
      case 'plot':
        await openPlot();
        break;
      case 'insert-figure':
        await chooseFigure();
        break;
      case 'insert-plot':
        await insertPlot();
        break;
      case 'diagram':
        await openDiagram();
        break;
      case 'insert-diagram':
        await insertDiagram();
        break;
      case 'keys':
        gestureGuide();
        break;
      case 'precision':
        precision({ length: 1, angle: 0 });
        break;
      case 'zoom-in':
      case 'zoom-out':
      case 'fit':
      case 'fit-selection':
      case 'actual-size':
        if (visualSession) visualSession.instance?.viewAction?.(command);
        else if (specialView) proofViewport.viewAction(command);
        else canvas.action(command);
        break;
      default:
        canvas.action(command, options);
    }
  } catch (error) {
    if (error.name !== 'AbortError') {
      info(error.message);
      if (command.startsWith('export-')) modal('Export', el('p', {}, error.message));
    }
  }
}
document.addEventListener('click', (event) => {
  const btn = event.target.closest('button[data-tool],button[data-action]');
  if (!btn || btn.disabled) return;
  action(btn.dataset.tool ? 'tool-' + btn.dataset.tool : btn.dataset.action);
});
sourceField.addEventListener('input', () => changeSource(sourceField.value, { typing: true }));
attachShorthandInput(sourceField, activeShorthandMode);
sourceField.addEventListener('blur', () => {
  if (sourceField.value !== activeSource() || (doc.editFile && !isTeXInput(doc.editFile))) return;
  const expanded = expandInFile(sourceField.value, activeShorthandMode());
  if (expanded !== sourceField.value) changeSource(expanded, { record: false });
});
function copySourceText(event) {
  if (!event.clipboardData || (doc.editFile && !isTeXInput(doc.editFile))) return;
  const { value, selectionStart, selectionEnd } = sourceField;
  if (selectionStart === selectionEnd) return;
  const selected = expandTeXSelection(
    value,
    selectionStart,
    selectionEnd,
    doc.editFile ? activeShorthandMode() : undefined,
  );
  if (selected === value.slice(selectionStart, selectionEnd)) return;
  event.clipboardData.setData('text/plain', selected);
  event.preventDefault();
  if (event.type === 'cut') {
    sourceField.setRangeText('', selectionStart, selectionEnd, 'start');
    changeSource(sourceField.value);
  }
}
sourceField.addEventListener('copy', copySourceText);
sourceField.addEventListener('cut', copySourceText);
sourceField.addEventListener('select', () => {
  if (document.activeElement !== sourceField) return;
  const pos = sourceField.selectionStart,
    obj = doc.objects.find((o) => o.sourceStart <= pos && pos < o.sourceEnd);
  if (obj) {
    selection = [obj.id];
    canvas.setSelection(selection);
    refreshInspector();
  }
});
$('#paper-width').onchange = (e) => {
  doc.paper = Number(e.target.value);
  canvas.setPaperWidth(doc.paper);
  requestSave();
};
$('#document-title').onchange = (e) => {
  doc.title = e.target.value.trim() || 'Untitled figure';
  e.target.value = doc.title;
  requestSave();
};
$('#file-input').onchange = async (e) => {
  try {
    await openFile(e.target.files[0]);
  } catch (error) {
    info(error.message);
  }
  e.target.value = '';
};
const area = $('#canvas-area');
area.ondragover = (e) => e.preventDefault();
area.ondrop = async (e) => {
  e.preventDefault();
  const file = e.dataTransfer.files[0];
  try {
    if (file) await openFile(file);
    else {
      const text = e.dataTransfer.getData('text/plain');
      if (text.trim()) await showDocument(imported('Dropped figure', text));
    }
  } catch (error) {
    info(error.message);
  }
};
const isInput = (target) => target?.closest?.('input,textarea,select,[contenteditable=true]');
const objectClipboardType = 'application/x-tikz-studio-objects+json';
function copyObjects(event) {
  if (
    specialView ||
    visualSession ||
    isInput(event.target) ||
    document.querySelector('dialog[open]') ||
    !selection.length ||
    window.getSelection()?.toString() ||
    !event.clipboardData
  )
    return;
  const objects = selectedObjects();
  let text;
  try {
    text = selectionTikz(
      activeSource(),
      doc.objects,
      selection,
      doc.pictureIndex || 0,
      doc.scopeIndex ?? null,
    );
  } catch {
    text = activeSource();
  }
  event.clipboardData.setData('text/plain', portableTeX(text, doc.assets));
  event.clipboardData.setData(objectClipboardType, JSON.stringify({ version: 1, objects }));
  event.preventDefault();
  if (event.type === 'cut') canvas.action('delete');
  else info('Selection copied');
}
document.addEventListener('copy', copyObjects);
document.addEventListener('cut', copyObjects);
document.addEventListener('paste', (e) => {
  if (e.defaultPrevented || isInput(e.target) || document.querySelector('dialog[open]')) return;
  const payload = e.clipboardData?.getData(objectClipboardType);
  if (payload && payload.length < 16 * 1024 * 1024 && !specialView && !visualSession) {
    try {
      const data = JSON.parse(payload);
      if (
        data.version === 1 &&
        data.objects?.length &&
        Array.isArray(data.objects) &&
        data.objects.every(
          (o) =>
            o &&
            typeof o.id === 'string' &&
            typeof o.type === 'string' &&
            Number.isFinite(o.x) &&
            Number.isFinite(o.y),
        )
      ) {
        if (canvas.action('paste-objects', { objects: data.objects, reservedNames: reservedNodeNames() })) {
          e.preventDefault();
          return;
        }
      }
    } catch {}
  }
  const image = Array.from(e.clipboardData?.files || []).find((file) =>
    /^image\/(?:png|jpeg)$/.test(file.type),
  );
  if (image) {
    e.preventDefault();
    chooseFigure(image).catch((error) => info(error.message));
    return;
  }
  const text = e.clipboardData?.getData('text/plain');
  if (text && (looksLikeTeX(text) || looksLikeDiagramLink(text) || expandTeXShorthands(text) !== text)) {
    e.preventDefault();
    Promise.resolve()
      .then(() => showDocument(imported('Pasted figure', text)))
      .catch((error) => info(error.message));
  }
});
const boardSelector = '#canvas, .compiled-figure, .dw-board, .pw-viewport > svg, .s3-board, .surface-board';
function contextMenu(event, keyboard = false) {
  const board = event.target.closest?.(boardSelector);
  if (!board || isInput(event.target) || document.querySelector('dialog[open]')) return false;
  const rect = board.getBoundingClientRect();
  const point = keyboard
    ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    : { x: event.clientX, y: event.clientY };
  const entries = [];
  const add = (label, command) => entries.push([label, () => action(command)]);
  if (board.id === 'canvas' && !visualSession && !specialView) {
    if (!keyboard) canvas.contextSelection(event);
    const chosen = selectedObjects(),
      editable = chosen.filter((o) => !o.locked);
    if (chosen.length) {
      if (chosen.length === 1 && !chosen[0].locked)
        entries.push([chosen[0].image ? 'Image properties…' : 'Edit label…', () => editLabel(chosen[0].id)]);
      add('Copy selection as TikZ', 'copy-selection');
      if (editable.length) add('Duplicate', 'duplicate');
      if (editable.length > 1) add('Group', 'group');
      if (editable.some((o) => o.group)) add('Ungroup', 'ungroup');
      if (chosen.some((o) => o.locked)) add('Unlock', 'unlock');
      if (editable.length) add('Delete', 'delete');
      add('Fit selection', 'fit-selection');
    } else {
      add('Shapes…', 'shapes');
      add('Insert existing figure…', 'insert-figure');
    }
  } else if (visualSession?.instance?.contextActions) {
    entries.push(...(visualSession.instance.contextActions(keyboard ? null : event) || []));
    if (entries.length) add('Fit selection', 'fit-selection');
  } else if (board === compiledFigure) {
    const edit = boardControls.querySelector('button');
    if (edit) entries.push([edit.textContent, () => edit.click()]);
  }
  add('Fit figure', 'fit');
  add('Zoom in', 'zoom-in');
  add('Zoom out', 'zoom-out');
  event.preventDefault();
  openViewportMenu(board, point, entries);
  return true;
}
document.addEventListener('contextmenu', (e) => contextMenu(e, e.button === 0 && !e.clientX && !e.clientY));
function gestureGuide() {
  const mac = isMacPlatform();
  const mod = mac ? '⌘' : 'Ctrl+',
    shiftMod = mac ? '⇧⌘' : 'Ctrl+Shift+',
    option = mac ? 'Option' : 'Alt';
  const rows = [
    [
      'Navigate',
      'Slide two fingers or scroll the mouse wheel to pan. Pinch or hold ' + (mac ? 'Command' : 'Ctrl') + ' while scrolling to zoom. Space-drag also pans.',
    ],
    [
      '3D scene',
      'Drag empty space to orbit. Select a work plane to draw or move handles. In Safari, twist two fingers to rotate.',
    ],
    ['View', 'F or Shift+1 to fit · Shift+2 to fit selection · 0 for actual size · + / − to zoom'],
    ['Object actions', 'Secondary-click an object, or focus the canvas and press Shift+F10.'],
    [
      'Draw',
      mac
        ? '⌘-click extends selection · Option-click selects underneath · Option-drag duplicates'
        : 'Shift-click extends selection · Ctrl+D duplicates',
    ],
    ['Proof', 'Page Up and Page Down turn pages in a multi-page figure.'],
    [
      'Precision',
      'Arrows nudge · Shift+arrow nudges 10× · hold ' + option + ' while drawing to bypass snapping',
    ],
    [
      'Selection',
      mod + 'A select all · ' + mod + 'D duplicate · ' + mod + 'G group · ' + shiftMod + 'G ungroup',
    ],
    ['Clipboard', mod + 'C copy · ' + mod + 'X cut · ' + mod + 'V paste'],
    ['History', mod + 'Z undo · ' + shiftMod + 'Z redo'],
    ['Files', mod + 'O open · ' + mod + 'S download project'],
    [
      'Tools',
      'V Select · H Pan · S Shapes · P Point · L Line · A Arrow · C Circle · R Rectangle · B Curve · T Label',
    ],
    ['Help', '/ or ' + mod + 'K for Actions · ? for this guide'],
  ];
  modal(
    'Gestures and shortcuts',
    el(
      'dl',
      { class: 'shortcut-list' },
      ...rows.flatMap(([name, value]) => [el('dt', {}, name), el('dd', {}, value)]),
    ),
  );
}
document.addEventListener('keydown', (e) => {
  if (
    e.defaultPrevented ||
    e.isComposing ||
    document.querySelector('dialog[open]') ||
    e.target.closest?.('[role=menu]')
  )
    return;
  const key = e.key.toLowerCase(),
    mod = e.ctrlKey || e.metaKey;
  const input = isInput(e.target);
  if (!input && (key === 'contextmenu' || (e.shiftKey && key === 'f10')) && contextMenu(e, true)) return;
  let command;
  if (mod && !e.altKey && !e.shiftKey && key === 's') command = 'save-project';
  else if (e.target === sourceField && mod && !e.altKey && key === 'z')
    command = e.shiftKey ? 'redo' : 'undo';
  else if (input) return;
  else if (e.altKey) {
    if (mod && !e.shiftKey && !visualSession && !specialView && selection.length) {
      if (e.code === 'BracketRight') command = 'bring-front';
      if (e.code === 'BracketLeft') command = 'send-back';
    }
  } else if ((!mod && key === '?') || (mod && !e.shiftKey && key === '/')) command = 'keys';
  else if (!mod && key === '/') command = 'actions';
  else if (mod && key === 'z') command = e.shiftKey ? 'redo' : 'undo';
  else if (mod && !e.metaKey && !e.shiftKey && key === 'y') command = 'redo';
  else if (mod && !e.shiftKey && key === 'k') command = 'actions';
  else if (mod && !e.shiftKey && key === 'o') command = 'open';
  else if (!mod && e.shiftKey && (key === '!' || e.code === 'Digit1')) command = 'fit';
  else if (!mod && e.shiftKey && (key === '@' || e.code === 'Digit2')) command = 'fit-selection';
  else if (!mod || e.target.closest?.(boardSelector)) {
    if (key === '+' || key === '=') command = 'zoom-in';
    if (key === '-' || key === '−') command = 'zoom-out';
    if (key === '0' && !e.shiftKey) command = 'actual-size';
    if (!mod && key === 'f') command = e.shiftKey ? 'fit-selection' : 'fit';
  }
  if (!command && !visualSession && !specialView && !e.altKey) {
    if (mod && key === 'g' && selection.length) {
      const unlocked = selectedObjects().filter((o) => !o.locked);
      if (e.shiftKey ? unlocked.some((o) => o.group) : unlocked.length > 1)
        command = e.shiftKey ? 'ungroup' : 'group';
    } else if (mod && !e.shiftKey) command = { a: 'select-all', d: 'duplicate' }[key];
    else if (!mod && (key === 'delete' || key === 'backspace')) command = 'delete';
  }
  if (!command && !visualSession && !mod && !e.altKey && !e.shiftKey)
    command = {
      v: 'tool-select',
      s: 'shapes',
      h: 'tool-pan',
      p: 'tool-point',
      l: 'tool-line',
      a: 'tool-arrow',
      c: 'tool-circle',
      r: 'tool-rect',
      b: 'tool-curve',
      t: 'tool-label',
    }[key];
  if (command && commandAvailable(command)) {
    e.preventDefault();
    action(command);
  }
});
window.addEventListener('pagehide', flushSave);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) flushSave();
});
async function initialize() {
  let restored;
  try {
    const items = await drafts();
    let last;
    try {
      last = localStorage.getItem('tikz-studio.active');
    } catch {}
    restored = items.find((x) => x.id === last) || items[0];
  } catch {}
  let route, routeError;
  try {
    route = await linkedDocument();
  } catch (error) {
    routeError = error.message;
  }
  await showDocument(route || restored || newDocument(), !!route || !restored, true);
  if (route) clearRoute();
  await openToolRoute();
  if (routeError) info(routeError);
  canvas.setSnap(snap);
  uiPressed('snap', snap);
  document.documentElement.dataset.ready = 'true';
}
async function linkedDocument() {
  if (location.hash.startsWith('#diagram=')) return imported('Shared diagram', location.href);
  const name = new URLSearchParams(location.hash.slice(1)).get('example');
  if (!name) return null;
  const { studioExamples, exampleKey, exampleDocumentSource } = await import('./examples-gallery.mjs');
  const sample = studioExamples.find(([title]) => exampleKey(title) === name);
  return sample ? newDocument(sample[0], await exampleDocumentSource(sample)) : null;
}
function clearRoute() {
  window.history.replaceState(null, '', location.pathname + location.search);
}
async function openToolRoute() {
  const command = {
    '#insert-figure': 'insert-figure',
    '#shapes': 'shapes',
    '#gestures': 'keys',
    '#surfaces': 'insert-surface',
    '#3d': 'scene3d',
    '#examples': 'examples',
    '#featured-examples': 'featured-examples',
    '#advanced-examples': 'advanced-examples',
    '#algebraic-geometry-examples': 'algebraic-geometry-examples',
    '#shorthands': 'shorthands',
    '#insert-diagram': 'insert-diagram',
  }[location.hash];
  if (!command) return false;
  // Consume one user action. Refreshing or navigating back must not insert again.
  clearRoute();
  await action(command);
  return true;
}
window.addEventListener('hashchange', async () => {
  try {
    await startup;
    if (await openToolRoute()) return;
    const next = await linkedDocument();
    if (next) {
      await showDocument(next);
      clearRoute();
    }
  } catch (error) {
    info(error.message);
  }
});
const startup = initialize().catch((e) => info('Could not open figure: ' + e.message));
