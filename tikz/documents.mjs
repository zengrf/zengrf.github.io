import { zipSync, unzipSync, strFromU8, strToU8 } from './lib/fflate.mjs';
import { normalizeGrid } from './grid.mjs';

export const EMPTY = '\\begin{tikzpicture}\n\n\\end{tikzpicture}\n';
export const uid = () =>
  crypto.randomUUID?.() || 'id-' + Date.now() + '-' + Math.random().toString(36).slice(2);
export function newDocument(title = 'Untitled figure', source = EMPTY) {
  return { id: uid(), title, source, objects: [], assets: {}, paper: 12, grid: normalizeGrid(), modified: Date.now(), revision: 0 };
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
  files['figure.tex'] = strToU8(doc.source);
  files['project.json'] = strToU8(
    JSON.stringify({
      format: 'tikz-studio',
      version: 1,
      title: doc.title,
      objects: doc.objects,
      paper: doc.paper,
      view: doc.view,
      grid: normalizeGrid(doc.grid),
    }),
  );
  files['main.tex'] = strToU8(standalone(doc.source));
  for (const [name, bytes] of Object.entries(doc.assets || {})) {
    if (!safePath(name) || Object.hasOwn(files, name)) throw new Error('Invalid project asset path');
    files[name] = new Uint8Array(bytes);
  }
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
  const meta = files['project.json'] ? JSON.parse(strFromU8(files['project.json'])) : {};
  if (meta.format && (meta.format !== 'tikz-studio' || meta.version !== 1))
    throw new Error('Unsupported project version');
  const entry = files['figure.tex']
    ? 'figure.tex'
    : files['main.tex']
      ? 'main.tex'
      : Object.keys(files).find((x) => x.endsWith('.tex'));
  if (!entry) throw new Error('This ZIP needs a .tex file');
  const doc = newDocument(
    typeof meta.title === 'string' ? meta.title : 'Imported figure',
    strFromU8(files[entry]),
  );
  doc.paper = Number(meta.paper) || 12;
  doc.view = meta.view;
  doc.grid = normalizeGrid(meta.grid);
  doc.objects = Array.isArray(meta.objects) ? meta.objects : [];
  if (
    doc.objects.some(
      (o) => !o || typeof o !== 'object' || typeof o.id !== 'string' || typeof o.type !== 'string',
    )
  )
    throw new Error('Invalid geometry in project metadata.');
  for (const [name, bytes] of Object.entries(files))
    if (![entry, 'project.json', ...(meta.format ? ['main.tex'] : [])].includes(name))
      doc.assets[name] = bytes;
  return doc;
}
