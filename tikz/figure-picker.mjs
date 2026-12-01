import { el, button, modal } from './dom.mjs';
import { drafts, EMPTY, readProject } from './documents.mjs';
import { pastedTeX } from './tex-import.mjs';
import { readDiagramLink } from './diagram-links.mjs';
import { canPlaceInPicture, figureCandidates, figurePreview, rasterFigure } from './figure-insert.mjs';

const sources = [
  ['saved', 'On this device'],
  ['file', 'From file'],
  ['paste', 'Paste TeX'],
];
const acceptTypes = '.tex,.tikz,.pgf,.ltx,.latex,.zip,.png,.jpg,.jpeg,image/png,image/jpeg';
const maxFileBytes = 48 * 1024 * 1024;
const rasterType = (file) => {
  if (/\.png$/i.test(file.name) || file.type === 'image/png') return 'image/png';
  if (/\.jpe?g$/i.test(file.name) || file.type === 'image/jpeg') return 'image/jpeg';
  return '';
};

function pastedDocument(value) {
  if (value.includes('\0')) throw new Error('Paste TeX text or choose a file.');
  const linked = readDiagramLink(value.trim(), location.href);
  return {
    source: linked ? linked.source : pastedTeX(value),
    assets: {},
    title: linked?.title || 'Pasted figure',
  };
}
function imageFrom(clipboard) {
  return Array.from(clipboard?.items || [])
    .find((item) => item.kind === 'file' && /^(?:image\/png|image\/jpeg)$/.test(item.type))
    ?.getAsFile();
}

export function openFigurePicker({ current, onInsert, allowPlace = false, initialFile }) {
  const existing = document.querySelector('dialog.figure-picker[open]');
  if (existing) return existing;
  const uid = 'figure-picker-' + Date.now().toString(36);
  const tabs = el('div', { class: 'fp-tabs', role: 'tablist', 'aria-label': 'Figure source' });
  const panels = new Map();
  const tabButtons = new Map();
  let mode = 'saved',
    selected = 0,
    draftItems = [],
    fileItems = [],
    selection = [];
  let loadVersion = 0,
    pastedVersion = 0,
    parseTimer,
    previewController,
    previewVersion = 0;
  let previewUrl,
    busy = false,
    userNavigated = false;
  let filePending = false;
  let fileError;
  const previews = new Map();
  const images = new WeakMap();
  const draftSelect = el('select', { 'aria-label': 'Saved drawing' });
  const fileInput = el('input', {
    type: 'file',
    accept: acceptTypes,
    hidden: true,
    'aria-label': 'Figure file',
  });
  const fileName = el('span', { class: 'fp-file-name' }, 'TeX, project ZIP, PNG or JPEG');
  const choose = button('Choose file…', () => fileInput.click());
  const paste = el('textarea', {
    rows: 3,
    spellcheck: false,
    autocapitalize: 'off',
    autocomplete: 'off',
    'aria-label': 'Figure TeX or link',
    placeholder: 'Paste TikZ, LaTeX, or a diagram link',
  });
  const stage = el('div', { class: 'fp-stage', 'aria-label': 'Figure preview' });
  const status = el('span', { class: 'fp-status', role: 'status' });
  const sourceError = el('p', { class: 'fp-error', role: 'alert', hidden: true });
  const previous = button('‹', () => chooseCandidate(selected - 1), { 'aria-label': 'Previous figure' });
  const next = button('›', () => chooseCandidate(selected + 1), { 'aria-label': 'Next figure' });
  const which = el('select', { 'aria-label': 'Figure to insert' });
  const navigation = el('div', { class: 'fp-nav', hidden: true }, previous, which, next);
  const sourceCode = el('pre');
  const details = el(
    'details',
    { class: 'fp-source', hidden: true },
    el('summary', {}, 'Figure source'),
    sourceCode,
  );
  const controls = el('div', { class: 'fp-inputs' });
  for (const [key, label] of sources) {
    const id = uid + '-' + key;
    const tab = button(
      label,
      () => {
        switchMode(key, true);
        if (key === 'paste') paste.focus();
      },
      {
        id,
        role: 'tab',
        'aria-controls': id + '-panel',
        'aria-selected': key === mode,
        tabindex: key === mode ? 0 : -1,
      },
    );
    const panel = el('div', {
      id: id + '-panel',
      class: 'fp-panel',
      role: 'tabpanel',
      'aria-labelledby': id,
      hidden: true,
    });
    tabs.append(tab);
    controls.append(panel);
    tabButtons.set(key, tab);
    panels.set(key, panel);
  }
  panels.get('saved').append(draftSelect);
  panels.get('file').append(choose, fileName, fileInput);
  panels.get('paste').append(paste);
  const inDrawing = el('input', { type: 'radio', name: uid + '-placement', checked: true });
  const separate = el('input', { type: 'radio', name: uid + '-placement' });
  const placement = el(
    'fieldset',
    { class: 'fp-placement', hidden: true },
    el('legend', {}, 'Placement'),
    el('label', {}, inDrawing, 'In current drawing'),
    el('label', {}, separate, 'As a separate figure'),
  );
  const body = el(
    'div',
    { class: 'fp-content' },
    tabs,
    controls,
    sourceError,
    navigation,
    stage,
    placement,
    details,
  );
  const dialog = modal('Insert existing figure', body, { wide: true });
  dialog.classList.add('figure-picker');
  const commit = button('Insert figure', submit, { class: 'primary', disabled: true });
  const cancel = button('Cancel', () => dialog.close());
  dialog.append(el('footer', { class: 'dialog-foot' }, cancel, commit));

  function note(message, error = false) {
    sourceError.hidden = !error;
    sourceError.textContent = error ? message : '';
    status.textContent = error ? '' : message;
    stage.replaceChildren(status);
  }
  function stopPreview() {
    previewVersion++;
    previewController?.abort();
    previewController = null;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
    stage.removeAttribute('aria-busy');
  }
  function paint(blob, title) {
    previewUrl = URL.createObjectURL(blob);
    stage.replaceChildren(el('img', { src: previewUrl, alt: title }));
  }
  async function showPreview(candidate) {
    const version = previewVersion;
    const image = images.get(candidate);
    if (image) return paint(image, candidate.title);
    const cached = previews.get(candidate);
    if (cached) return paint(cached, candidate.title);
    note('Rendering preview…');
    stage.setAttribute('aria-busy', 'true');
    const controller = new AbortController();
    previewController = controller;
    try {
      const { compileTikz } = await import('./compiler.mjs');
      if (controller.signal.aborted) return;
      const proof = await compileTikz(figurePreview(candidate), {
        assets: candidate.assets,
        signal: controller.signal,
      });
      if (version !== previewVersion || !dialog.open) return;
      const svg = new Blob([proof.svg], { type: 'image/svg+xml' });
      if (previews.size >= 4) previews.delete(previews.keys().next().value);
      previews.set(candidate, svg);
      paint(svg, candidate.title);
    } catch (err) {
      if (version !== previewVersion || !dialog.open) return;
      status.textContent =
        err.name === 'AbortError' ? 'Preview interrupted.' : 'Preview unavailable. ' + err.message;
      stage.replaceChildren(
        el(
          'div',
          { class: 'fp-preview-error' },
          status,
          button('Retry preview', () => chooseCandidate(selected)),
        ),
      );
    } finally {
      if (version === previewVersion) stage.removeAttribute('aria-busy');
    }
  }
  function chooseCandidate(index) {
    if (index < 0 || index >= selection.length || busy) return;
    stopPreview();
    selected = index;
    const candidate = selection[index];
    which.value = String(index);
    previous.disabled = index === 0;
    next.disabled = index === selection.length - 1;
    sourceError.hidden = true;
    placement.hidden = !(
      allowPlace &&
      current &&
      canPlaceInPicture(current, candidate, current.pictureIndex || 0)
    );
    commit.disabled = false;
    details.hidden = false;
    sourceCode.textContent = candidate.source;
    showPreview(candidate);
  }
  function display(items, message) {
    stopPreview();
    selection = items;
    selected = 0;
    details.open = false;
    details.hidden = !items.length;
    sourceCode.textContent = '';
    sourceError.hidden = true;
    which.replaceChildren(...items.map((candidate, i) => el('option', { value: i }, candidate.title)));
    navigation.hidden = items.length < 2;
    placement.hidden = true;
    commit.disabled = !items.length;
    if (items.length) chooseCandidate(0);
    else note(message || 'No figures found in this source.');
  }
  function sourceFailure(err) {
    display([]);
    note(err.message || String(err), true);
  }
  function showDraft() {
    const draft = draftItems[Number(draftSelect.value)];
    if (!draft) return display([], 'No saved drawings yet. Choose a file or paste TeX.');
    try {
      display(figureCandidates(draft), 'This drawing has no figures to insert.');
    } catch (err) {
      sourceFailure(err);
    }
  }
  function showPaste() {
    const value = paste.value;
    if (!value.trim()) return display([], 'Paste a figure to preview it.');
    try {
      display(figureCandidates(pastedDocument(value)));
    } catch (err) {
      sourceFailure(err);
    }
  }
  function switchMode(key, interactive) {
    if (busy || !panels.has(key)) return;
    if (interactive) userNavigated = true;
    clearTimeout(parseTimer);
    pastedVersion++;
    mode = key;
    for (const [name, panel] of panels) {
      const active = name === mode;
      panel.hidden = !active;
      const tab = tabButtons.get(name);
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
    }
    if (key === 'saved') showDraft();
    if (key === 'file') {
      if (fileError) sourceFailure(fileError);
      else if (filePending) display([], 'Opening file…');
      else
        display(fileItems, loadVersion ? 'No figures found in this file.' : 'Choose or drop a figure file.');
    }
    if (key === 'paste') showPaste();
  }
  async function loadFile(file) {
    if (!file || busy) return;
    const version = ++loadVersion;
    fileItems = [];
    filePending = true;
    fileError = undefined;
    fileName.textContent = file.name;
    switchMode('file', true);
    try {
      if (file.size > maxFileBytes) throw new Error('Maximum file size is 48 MB.');
      const type = rasterType(file);
      let items;
      if (type) {
        const name = file.name || 'pasted-image.' + (type === 'image/png' ? 'png' : 'jpg');
        const candidate = rasterFigure(name, new Uint8Array(await file.arrayBuffer()));
        images.set(candidate, file);
        items = [candidate];
      } else if (/\.zip$/i.test(file.name)) {
        items = figureCandidates(readProject(new Uint8Array(await file.arrayBuffer())));
      } else {
        if (/\.(?:pdf|svg|gif|webp|tiff?|eps)$/i.test(file.name))
          throw new Error('Choose TeX, a project ZIP, a PNG, or a JPEG.');
        const text = await file.text();
        items = figureCandidates({ ...pastedDocument(text), title: file.name.replace(/\.[^.]+$/, '') });
      }
      if (version !== loadVersion || !dialog.open) return;
      fileItems = items;
      if (mode === 'file') display(items);
    } catch (err) {
      if (version !== loadVersion || !dialog.open) return;
      fileError = err;
      if (mode === 'file') sourceFailure(err);
    } finally {
      if (version === loadVersion) filePending = false;
    }
  }
  async function submit() {
    const candidate = selection[selected];
    if (!candidate || busy) return;
    busy = true;
    previewController?.abort();
    commit.disabled = true;
    body.inert = true;
    cancel.disabled = true;
    dialog.querySelector('.dialog-head button').disabled = true;
    try {
      const destination =
        !placement.hidden && inDrawing.checked ? { intoPicture: current.pictureIndex || 0 } : {};
      if ((await onInsert(candidate, destination)) === false) return;
      if (dialog.open) dialog.close('inserted');
    } catch (err) {
      if (dialog.open) {
        sourceError.textContent = err.message || String(err);
        sourceError.hidden = false;
      }
    } finally {
      busy = false;
      if (dialog.open) {
        body.inert = false;
        cancel.disabled = false;
        dialog.querySelector('.dialog-head button').disabled = false;
        commit.disabled = false;
      }
    }
  }
  tabs.addEventListener('keydown', (e) => {
    const i = sources.findIndex(([key]) => tabButtons.get(key) === e.target);
    if (i < 0) return;
    const pos = { ArrowLeft: (i + 2) % 3, ArrowRight: (i + 1) % 3, Home: 0, End: 2 }[e.key];
    if (pos === undefined) return;
    e.preventDefault();
    switchMode(sources[pos][0], true);
    tabButtons.get(sources[pos][0]).focus();
  });
  which.onchange = () => chooseCandidate(Number(which.value));
  draftSelect.onchange = showDraft;
  fileInput.onchange = () => {
    const selectedFile = fileInput.files[0];
    fileInput.value = '';
    loadFile(selectedFile);
  };
  paste.oninput = () => {
    const version = ++pastedVersion;
    clearTimeout(parseTimer);
    display([], paste.value.trim() ? 'Reading figures…' : 'Paste a figure to preview it.');
    parseTimer = setTimeout(() => {
      if (dialog.open && mode === 'paste' && version === pastedVersion) showPaste();
    }, 280);
  };
  dialog.addEventListener('dragover', (e) => {
    if (e.dataTransfer.types.includes('Files')) e.preventDefault();
  });
  dialog.addEventListener('drop', (e) => {
    if (!e.dataTransfer.files.length) return;
    e.preventDefault();
    e.stopPropagation();
    loadFile(e.dataTransfer.files[0]);
  });
  dialog.addEventListener('paste', (e) => {
    const file = imageFrom(e.clipboardData);
    if (file) {
      e.preventDefault();
      loadFile(file);
    } else if (e.target !== paste) {
      const text = e.clipboardData?.getData('text/plain');
      if (!text?.trim()) return;
      e.preventDefault();
      paste.value = text;
      switchMode('paste', true);
      paste.focus();
    }
  });
  dialog.addEventListener(
    'close',
    () => {
      clearTimeout(parseTimer);
      stopPreview();
    },
    { once: true },
  );
  dialog.addEventListener('cancel', (e) => {
    if (busy) e.preventDefault();
  });
  panels.get('saved').hidden = false;
  draftSelect.disabled = true;
  display([], 'Loading drawings…');
  if (initialFile) loadFile(initialFile);
  Promise.resolve()
    .then(async () => {
      let stored = [];
      try {
        stored = await drafts();
      } catch {
        /* The open drawing also works without local storage. */
      }
      if (!dialog.open) return;
      const hasContent = (d) => d?.source?.trim() && d.source.trim() !== EMPTY.trim();
      const other = stored.filter((d) => d.id !== current?.id && hasContent(d));
      draftItems = [...other, ...(hasContent(current) ? [current] : [])];
      draftSelect.replaceChildren(
        ...draftItems.map((d, i) =>
          el('option', { value: i }, d === current ? d.title + ' · Current drawing' : d.title),
        ),
      );
      draftSelect.disabled = !draftItems.length;
      if (mode !== 'saved') return;
      if (!userNavigated && !draftItems.length) {
        switchMode('file', false);
        tabButtons.get('file').focus();
      } else showDraft();
    })
    .catch(sourceFailure);
  return dialog;
}
