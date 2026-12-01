import { objectDefaults, sceneDefaults, validateScene } from './scene3d-model.mjs';

export function selectionSnapshot(objects, ids) {
  const source = new Map(objects.map((o) => [o.id, o]));
  const keep = new Set();
  function include(id) {
    if (keep.has(id)) return;
    const object = source.get(id);
    if (!object) throw new Error('The selection changed. Reopen the object library.');
    keep.add(id);
    for (const parent of Object.values(object.refs ?? {})) include(parent);
    if (object.kind === 'inset')
      for (const item of object.items) {
        if (item.kind === 'projection' && item.sourceId) include(item.sourceId);
      }
  }
  for (const id of ids) include(id);
  if (!keep.size) throw new Error('Select at least one object.');
  return structuredClone(
    validateScene({ ...sceneDefaults(), objects: objects.filter((o) => keep.has(o.id)) }).objects,
  );
}

export function copyPresetObjects(objects) {
  const source = validateScene({ ...sceneDefaults(), objects }).objects;
  const ids = new Map(source.map((o) => [o.id, objectDefaults('point').id]));
  return source.map((o) => {
    const copy = structuredClone(o);
    copy.id = ids.get(o.id);
    if (copy.refs) for (const [key, id] of Object.entries(copy.refs)) copy.refs[key] = ids.get(id);
    if (copy.kind === 'inset')
      for (const item of copy.items) {
        if (item.kind === 'projection' && item.sourceId) item.sourceId = ids.get(item.sourceId);
      }
    return copy;
  });
}

const key = 'tikz-studio.3d-presets.v1';
const empty = () => ({ favorites: [], recent: [], custom: [] });
let memory = empty();
function read() {
  try {
    const text = localStorage.getItem(key);
    if (text === null) return empty();
    const value = JSON.parse(text);
    return Object.fromEntries(
      Object.keys(empty()).map((k) => [k, Array.isArray(value?.[k]) ? value[k] : []]),
    );
  } catch {
    return memory;
  }
}
// Re-read before writes so separate app tabs can add to the same collection.
export function changeCollection(fn, required = true) {
  const next = structuredClone(read());
  fn(next);
  try {
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    if (required) throw new Error('Browser storage is unavailable or full. Free space to save this preset.');
  }
  memory = next;
  return next;
}
export const readCollection = read;
export function customPreset(label, objects) {
  label = String(label).trim();
  if (!label || label.length > 80) throw new Error('Enter a preset name of up to 80 characters.');
  return { id: 'custom-' + objectDefaults('point').id, label, objects: structuredClone(objects) };
}
export function customCatalog(record) {
  return {
    id: record.id,
    label: record.label,
    group: 'Saved',
    keywords: 'custom selection ' + record.objects.map((o) => o.name).join(' '),
    params: [],
    defaults: {},
    custom: true,
    create: () => copyPresetObjects(record.objects),
  };
}
