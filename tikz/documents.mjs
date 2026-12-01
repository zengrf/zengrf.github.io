import { zipSync, unzipSync, strFromU8, strToU8 } from './lib/fflate.mjs';
import { normalizeGrid } from './grid.mjs';
import { expandTeXAssets } from './shorthand-files.mjs';
import { maskTex, portableTeX } from './tex-import.mjs';

export const EMPTY = '\\begin{tikzpicture}\n\n\\end{tikzpicture}\n';
export const uid = () =>
  crypto.randomUUID?.() || 'id-' + Date.now() + '-' + Math.random().toString(36).slice(2);
export function newDocument(title = 'Untitled figure', source = EMPTY) {
  return {
    id: uid(),
    title,
    source,
    objects: [],
    assets: {},
    paper: 12,
    grid: normalizeGrid(),
    modified: Date.now(),
    revision: 0,
  };
}
const database = new Promise((resolve, reject) => {
  let req;
  try {
    req = indexedDB.open('zengrf-tikz-studio', 1);
  } catch (error) {
    reject(error);
    return;
  }
  req.onupgradeneeded = () => req.result.createObjectStore('figures', { keyPath: 'id' });
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
database.catch(() => {});
export async function drafts() {
  const db = await database;
  return new Promise((resolve, reject) => {
    const req = db.transaction('figures').objectStore('figures').getAll();
    req.onsuccess = () => resolve(req.result.sort((a, b) => b.modified - a.modified));
    req.onerror = () => reject(req.error);
  });
}
// Compare and write within a single transaction. A stale tab gets its own draft.
export async function saveDraft(snapshot) {
  const db = await database;
  return new Promise((resolve, reject) => {
    const tx = db.transaction('figures', 'readwrite');
    const store = tx.objectStore('figures');
    const req = store.get(snapshot.id);
    let branched = false;
    req.onsuccess = () => {
      if (req.result && req.result.revision !== snapshot.revision) {
        snapshot.id = uid();
        snapshot.title += ' (recovered copy)';
        branched = true;
      }
      snapshot.revision++;
      snapshot.modified = Date.now();
      store.put(snapshot);
    };
    tx.oncomplete = () =>
      resolve({ id: snapshot.id, title: snapshot.title, revision: snapshot.revision, branched });
    tx.onabort = tx.onerror = () => reject(tx.error || new Error('Storage unavailable'));
  });
}
export function download(name, data, mime = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([data], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
export function fileStem(title) {
  return (title || 'Figure').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').slice(0, 100);
}
const safePath = (name) =>
  typeof name === 'string' &&
  name.length > 0 &&
  name.length <= 200 &&
  /^[a-zA-Z0-9 _./()-]+$/.test(name) &&
  !name.startsWith('/') &&
  name.split('/').every((part) => !['.', '..', '', '__proto__', 'constructor', 'prototype'].includes(part));
export { safePath };
export function projectZip(doc, standalone) {
  const files = Object.create(null);
  const assets = expandTeXAssets(doc.assets || {}, doc.source);
  for (const [name, bytes] of Object.entries(assets)) {
    if (!safePath(name) || name === 'project.json') throw new Error('Invalid project asset path');
    files[name] = new Uint8Array(bytes);
  }
  function available(stem) {
    let name = stem + '.tex',
      i = 1;
    while (Object.hasOwn(files, name)) {
      name = stem + '-' + i + '.tex';
      i++;
    }
    return name;
  }
  const entry = available('figure');
  files[entry] = strToU8(portableTeX(doc.source, assets));
  const standaloneEntry = available('main');
  files[standaloneEntry] = strToU8(standalone(doc.source, assets));
  files['project.json'] = strToU8(
    JSON.stringify({
      format: 'tikz-studio',
      version: 1,
      entry,
      standaloneEntry,
      title: doc.title,
      objects: doc.objects,
      editFile: doc.editFile,
      fileViews: doc.fileViews,
      pictureIndex: doc.pictureIndex || 0,
      scopeIndex: doc.scopeIndex,
      pictureData: doc.pictureData,
      proofFirst: doc.proofFirst,
      paper: doc.paper,
      view: doc.view,
      grid: normalizeGrid(doc.grid),
    }),
  );
  return zipSync(files, { level: 3 });
}
export function readProject(data) {
  let total = 0,
    count = 0;
  const files = unzipSync(data, {
    filter: (entry) => {
      if (entry.name.endsWith('/')) return false;
      total += entry.originalSize;
      if (!safePath(entry.name) || ++count > 300 || total > 48 * 1024 * 1024)
        throw new Error('Unsupported project path or size');
      return true;
    },
  });
  let meta = {};
  if (files['project.json']) {
    try {
      meta = JSON.parse(strFromU8(files['project.json'])) || {};
    } catch {}
  }
  const native = meta.format === 'tikz-studio';
  if (native && meta.version !== 1) throw new Error('Unsupported project version');
  const tex = Object.keys(files).filter((n) => /\.(?:tex|tikz|pgf|ltx|latex)$/i.test(n));
  const entry = native
    ? meta.entry || 'figure.tex'
    : tex.find((n) => n === 'main.tex') ||
      tex.find((n) => /(?:^|\/)main\.tex$/i.test(n)) ||
      tex.find((n) => /\\documentclass\b/.test(maskTex(strFromU8(files[n])))) ||
      tex[0];
  if (!entry || !Object.hasOwn(files, entry)) throw new Error('This ZIP needs a TeX entry file.');
  const doc = newDocument(
    native && typeof meta.title === 'string' ? meta.title : 'Imported figure',
    strFromU8(files[entry]),
  );
  if (native) {
    doc.paper = Number(meta.paper) || 12;
    doc.view = meta.view;
    doc.grid = normalizeGrid(meta.grid);
    doc.proofFirst = Boolean(meta.proofFirst);
    doc.pictureIndex = Number.isInteger(meta.pictureIndex) && meta.pictureIndex >= 0 ? meta.pictureIndex : 0;
    doc.scopeIndex = Number.isInteger(meta.scopeIndex) && meta.scopeIndex >= -1 ? meta.scopeIndex : null;
    function validateObjects(objects) {
      if (
        !Array.isArray(objects) ||
        objects.some((o) => !o || typeof o.id !== 'string' || typeof o.type !== 'string')
      )
        throw new Error('Invalid geometry in project metadata.');
      return objects;
    }
    doc.objects = validateObjects(meta.objects || []);
    function pictureData(data) {
      const pictures = {};
      for (const [key, value] of Object.entries(data || {})) {
        if (/^\d+(?::-?\d+)?$/.test(key)) pictures[key] = validateObjects(value);
      }
      return pictures;
    }
    doc.editFile = safePath(meta.editFile) ? meta.editFile : '';
    doc.fileViews = {};
    for (const [file, view] of Object.entries(meta.fileViews || {})) {
      if ((file === '/' || safePath(file)) && view && typeof view === 'object')
        doc.fileViews[file] = {
          objects: validateObjects(view.objects || []),
          pictureData: pictureData(view.pictureData),
          pictureIndex: Number.isInteger(view.pictureIndex) ? view.pictureIndex : 0,
          scopeIndex: Number.isInteger(view.scopeIndex) ? view.scopeIndex : null,
        };
    }
    doc.pictureData = pictureData(meta.pictureData);
  } else doc.proofFirst = true;
  const dir = entry.slice(0, entry.lastIndexOf('/') + 1);
  const prefix = !native && dir && tex.every((n) => n.startsWith(dir)) ? dir : '';
  const reserved = new Set([entry, 'project.json', ...(native ? [meta.standaloneEntry || 'main.tex'] : [])]);
  for (const [name, bytes] of Object.entries(files)) {
    if (reserved.has(name)) continue;
    const local = name.startsWith(prefix) ? name.slice(prefix.length) : name;
    if (Object.hasOwn(doc.assets, local)) throw new Error('Duplicate project asset: ' + local);
    doc.assets[local] = bytes;
  }
  return doc;
}
