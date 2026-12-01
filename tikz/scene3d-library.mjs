import { button, el, field, modal } from './dom.mjs';
import { library } from './scene3d-presets.mjs';
import { thumbnailArt } from './scene3d-preset-art.mjs';
import {
  changeCollection,
  customCatalog,
  customPreset,
  readCollection,
  selectionSnapshot,
} from './scene3d-preset-store.mjs';
export { library } from './scene3d-presets.mjs';

const svgNS = 'http://www.w3.org/2000/svg',
  sprite = new URL('./scene3d-presets.svg', import.meta.url).href;
const groups = ['Geometry', 'Solids', 'Curves', 'Surfaces', 'Fields', 'Constructions', 'Saved', 'Recent'];
const fold = (s) =>
  String(s ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[-–_]/g, ' ');
const recentLimit = 12;
let previousGroup = 'Geometry';
function icon(kind) {
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('s3-preset-icon');
  const path = document.createElementNS(svgNS, 'path');
  path.setAttribute(
    'd',
    {
      options: 'M4 7h4m5 0h7M4 17h9m5 0h2M8 4v6m5 4v6',
      star: 'm12 3 2.7 5.5 6 .9-4.4 4.3 1 6-5.3-2.8-5.3 2.8 1-6-4.4-4.3 6-.9Z',
      clock: 'M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-8-5v5l3 2',
    }[kind],
  );
  svg.append(path);
  return svg;
}
function thumbnail(item, markup) {
  const node = document.createElementNS(svgNS, 'svg');
  node.setAttribute('viewBox', '0 0 110 72');
  node.setAttribute('aria-hidden', 'true');
  if (markup !== undefined) node.innerHTML = markup;
  else {
    const use = document.createElementNS(svgNS, 'use');
    use.setAttribute('href', sprite + '#' + item.id);
    node.append(use);
  }
  return node;
}
function configured(item, settings = {}, ink = '') {
  return {
    ...item,
    create: (objects, selected) => {
      const result = item.create(objects, selected, settings);
      if (ink)
        for (const o of result) {
          o.color = ink;
          if (o.fill) o.fill = ink;
          if (o.kind === 'inset')
            for (const item of o.items) {
              item.color = ink;
              if (item.fill) item.fill = ink;
            }
        }
      return result;
    },
  };
}
function addRecent(collection, entry) {
  collection.recent = [entry, ...collection.recent.filter((r) => r.id !== entry.id)].slice(0, recentLimit);
}
export function chooseSceneObject(add, trigger, { objects = [], selectedIds = [] } = {}) {
  const body = el('div', { class: 's3-library' });
  const box = modal('Add a 3D object', body, { wide: true });
  box.classList.add('s3-library-dialog');
  const search = el('input', {
    type: 'search',
    placeholder: 'Search all objects',
    'aria-label': 'Search 3D objects',
    autocomplete: 'off',
    spellcheck: 'false',
  });
  const mobileGroup = el(
    'select',
    { 'aria-label': 'Preset collection' },
    el('option', { value: '', disabled: true }, 'All objects'),
    ...groups.map((group) => el('option', { value: group }, group)),
  );
  const filters = el(
    'div',
    { class: 's3-preset-filters' },
    search,
    el('div', { class: 's3-preset-collection' }, mobileGroup),
  );
  const nav = el('nav', { class: 's3-categories', 'aria-label': 'Object categories' });
  const tiles = el('div', { class: 's3-tiles', 'aria-label': 'Presets' });
  const grid = el('div', { class: 's3-preset-grid' }, nav, tiles),
    detail = el('section', { class: 's3-preset-detail', hidden: true });
  const error = el('p', { class: 's3-preset-error', role: 'alert', hidden: true }),
    count = el('output', { class: 's3-preset-count', 'aria-live': 'polite' });
  const navButtons = new Map(),
    customThumbnails = new Map();
  let group = previousGroup,
    collection = readCollection(),
    choice = null,
    detailReturn = null,
    previewFrame = 0,
    closed = false,
    chosen = false;
  let observer,
    customJobs = [],
    idleHandle;
  const idle = window.requestIdleCallback?.bind(window) ?? ((callback) => setTimeout(callback, 10));
  const unidle = window.cancelIdleCallback?.bind(window) ?? clearTimeout;
  function stopPreviews() {
    observer?.disconnect();
    customJobs = [];
    if (idleHandle !== undefined) {
      unidle(idleHandle);
      idleHandle = undefined;
    }
    if (previewFrame) cancelAnimationFrame(previewFrame);
    previewFrame = 0;
  }
  function fail(e) {
    error.textContent = e.message;
    error.hidden = false;
  }
  function guarded(fn) {
    return (...args) => {
      try {
        return fn(...args);
      } catch (e) {
        fail(e);
      }
    };
  }
  function closePicked(entry, creator) {
    add(creator);
    chosen = true;
    collection = changeCollection((s) => addRecent(s, entry), false);
    box.close();
  }
  function customEntries() {
    return collection.custom
      .filter((r) => typeof r?.id === 'string' && typeof r.label === 'string' && Array.isArray(r.objects))
      .map(customCatalog);
  }
  function updateCount(length) {
    count.textContent = length + ' ' + (length === 1 ? 'preset' : 'presets');
  }
  function setMode(details) {
    grid.hidden = filters.hidden = footer.hidden = details;
    detail.hidden = !details;
    error.hidden = true;
    choice = null;
    stopPreviews();
  }
  function goBack() {
    setMode(false);
    redraw();
    const back =
      detailReturn &&
      [...tiles.querySelectorAll('[data-options]')].find((b) => b.dataset.options === detailReturn);
    (back || search).focus();
    detailReturn = null;
  }
  function loadThumbnail(job) {
    if (!job.node.isConnected || detail.hidden === false || closed) return;
    try {
      if (!customThumbnails.has(job.item.id)) customThumbnails.set(job.item.id, thumbnailArt(job.item));
      job.node.replaceChildren(thumbnail(job.item, customThumbnails.get(job.item.id)));
    } catch {
      job.node.textContent = '◇';
    }
  }
  function requestThumbnail() {
    if (idleHandle !== undefined || !customJobs.length) return;
    idleHandle = idle(() => {
      idleHandle = undefined;
      const job = customJobs.shift();
      if (job) loadThumbnail(job);
      requestThumbnail();
    });
  }
  function redraw() {
    stopPreviews();
    error.hidden = true;
    const words = fold(search.value).trim().split(/\s+/).filter(Boolean),
      custom = customEntries(),
      all = [...library, ...custom];
    const byId = new Map(all.map((item) => [item.id, item]));
    const recentSetting = new Map(collection.recent.map((r) => [r.id, r]));
    const favorites = new Map(collection.favorites.map((r) => [r.id, r]));
    const settings = group === 'Recent' ? recentSetting : group === 'Saved' ? favorites : new Map();
    let show;
    if (words.length) {
      show = all
        .filter((item) => {
          const text = fold(item.label + ' ' + item.id + ' ' + item.group + ' ' + item.keywords);
          return words.every((w) => text.includes(w));
        })
        .sort(
          (a, b) => Number(fold(b.label).startsWith(words[0])) - Number(fold(a.label).startsWith(words[0])),
        );
    } else if (group === 'Saved')
      show = [...custom, ...collection.favorites.map((r) => byId.get(r.id)).filter(Boolean)];
    else if (group === 'Recent') show = collection.recent.map((r) => byId.get(r.id)).filter(Boolean);
    else show = library.filter((item) => item.group === group);
    for (const [k, b] of navButtons) b.setAttribute('aria-pressed', String(!words.length && k === group));
    mobileGroup.value = words.length ? '' : group;
    tiles.replaceChildren();
    tiles.scrollTop = 0;
    updateCount(show.length);
    if (!show.length) {
      const msg = words.length
        ? 'No matching objects.'
        : group === 'Saved'
          ? 'Save a selection, or favorite an object in its preset options.'
          : 'Objects you add will appear here.';
      tiles.append(el('p', { class: 's3-preset-empty' }, msg));
      return;
    }
    const jobs = new Map();
    const rows = show.map((item) => {
      const config = (!words.length && settings.get(item.id)) || {};
      const settingsValue = config.settings ?? {},
        ink = config.ink ?? '';
      const entry = { id: item.id, settings: settingsValue, ink };
      const glyph = el('span', { class: 's3-preset-glyph' });
      if (item.custom || Object.keys(settingsValue).length || ink) {
        const variation = configured(item, settingsValue, ink);
        const key = item.id + JSON.stringify([settingsValue, ink]);
        jobs.set(glyph, { item: { ...variation, id: key }, node: glyph });
      } else glyph.append(thumbnail(item));
      const primary = button(
        '',
        guarded(() => closePicked(entry, configured(item, settingsValue, ink))),
        { 'aria-label': item.label, class: 's3-preset-tile' },
      );
      primary.append(glyph, el('span', { class: 's3-preset-name' }, item.label));
      const label = item.label + ' options';
      const options = button('', () => showDetail(item, entry), {
        class: 's3-preset-options',
        'data-options': item.id,
        'aria-label': label,
        title: label,
      });
      options.append(icon(favorites.has(item.id) ? 'star' : 'options'));
      if (favorites.has(item.id)) options.classList.add('is-favorite');
      return el('div', { class: 's3-preset-card' }, primary, options);
    });
    tiles.append(...rows);
    if (jobs.size) {
      if (typeof IntersectionObserver === 'function') {
        observer = new IntersectionObserver(
          (entries) => {
            for (const hit of entries)
              if (hit.isIntersecting) {
                customJobs.push(jobs.get(hit.target));
                observer?.unobserve(hit.target);
              }
            requestThumbnail();
          },
          { root: tiles },
        );
        for (const glyph of jobs.keys()) observer.observe(glyph);
      } else {
        customJobs = [...jobs.values()];
        requestThumbnail();
      }
    }
  }
  function showDetail(item, entry) {
    detailReturn = item.id;
    setMode(true);
    choice = item;
    const settings = { ...item.defaults, ...entry.settings };
    let favoriteButton;
    const saved = collection.favorites.find((r) => r.id === item.id);
    const favoriteMatches = () =>
      saved &&
      (saved.ink ?? '') === ink &&
      Object.keys(item.defaults).every((k) => settings[k] === (saved.settings?.[k] ?? item.defaults[k]));
    let ink = entry.ink ?? '',
      valid = true;
    const preview = el('div', { class: 's3-preset-large' });
    const back = button('Back', goBack, { class: 's3-preset-back' });
    const title = el('h3', {}, item.label),
      controls = el('div', { class: 's3-preset-parameters' });
    const addButton = button(
      'Add to scene',
      guarded(() => {
        draw();
        if (!valid) return;
        closePicked({ id: item.id, settings: changed(), ink }, configured(item, settings, ink));
      }),
      { class: 'primary' },
    );
    function changed() {
      return Object.fromEntries(Object.entries(settings).filter(([k, v]) => v !== item.defaults[k]));
    }
    function validFields() {
      return [...controls.querySelectorAll('input')].every((n) => n.checkValidity());
    }
    function draw() {
      if (closed || choice !== item) return;
      valid = validFields();
      if (favoriteButton)
        favoriteButton.textContent = saved
          ? favoriteMatches()
            ? 'Remove favorite'
            : 'Update favorite'
          : 'Save favorite';
      addButton.disabled = !valid;
      if (!valid) return;
      try {
        const creator = configured(item, settings, ink);
        preview.replaceChildren(
          thumbnail(item, thumbnailArt(item, item.construction ? undefined : creator.create())),
        );
        error.hidden = true;
      } catch (e) {
        valid = false;
        addButton.disabled = true;
        fail(e);
      }
    }
    function schedule() {
      addButton.disabled = !validFields();
      if (!previewFrame)
        previewFrame = requestAnimationFrame(() => {
          previewFrame = 0;
          draw();
        });
    }
    for (const p of item.params) {
      if (p.type === 'checkbox') {
        const control = el('input', { type: 'checkbox', checked: settings[p.key], 'aria-label': p.label });
        control.onchange = () => {
          settings[p.key] = control.checked;
          schedule();
        };
        controls.append(el('label', { class: 's3-presets-check' }, control, p.label));
      } else {
        const control = el('input', {
          type: 'number',
          value: settings[p.key],
          required: true,
          min: p.min,
          max: p.max,
          step: p.step === 1 ? 1 : 'any',
          'aria-label': p.label,
        });
        control.oninput = () => {
          settings[p.key] = control.valueAsNumber;
          schedule();
        };
        controls.append(field(p.label, control));
      }
    }
    const useInk = el('input', { type: 'checkbox', checked: !!ink, 'aria-label': 'Use one ink' });
    const color = el('input', {
      type: 'color',
      value: ink || '#236a70',
      disabled: !ink,
      'aria-label': 'Preset ink',
    });
    const updateInk = () => {
      ink = useInk.checked ? color.value : '';
      color.disabled = !useInk.checked;
      schedule();
    };
    useInk.onchange = updateInk;
    color.oninput = updateInk;
    controls.append(
      el(
        'div',
        { class: 's3-preset-ink' },
        el('label', { class: 's3-presets-check' }, useInk, 'Use one ink'),
        color,
      ),
    );
    const actions = el('div', { class: 's3-preset-actions' }, addButton);
    if (!item.custom) {
      favoriteButton = button(
        'Save favorite',
        guarded(() => {
          const remove = favoriteMatches();
          if (!remove) {
            draw();
            if (!valid) return;
          }
          collection = changeCollection((s) => {
            s.favorites = s.favorites.filter((r) => r.id !== item.id);
            if (!remove) s.favorites.push({ id: item.id, settings: changed(), ink });
          });
          goBack();
        }),
      );
      actions.append(favoriteButton);
    } else {
      const remove = button('Delete preset', () => {
        const cancel = button('Keep preset', () => {
          actions.replaceChildren(addButton, remove);
          remove.focus();
        });
        const confirm = button(
          'Delete saved preset',
          guarded(() => {
            collection = changeCollection((s) => {
              s.custom = s.custom.filter((r) => r.id !== item.id);
              s.recent = s.recent.filter((r) => r.id !== item.id);
            });
            goBack();
          }),
        );
        actions.replaceChildren(cancel, confirm);
        cancel.focus();
      });
      actions.append(remove);
    }
    detail.replaceChildren(
      el('div', { class: 's3-preset-heading' }, back, title),
      el('div', { class: 's3-preset-settings' }, preview, controls),
      actions,
    );
    draw();
    back.focus();
  }
  function saveSelection() {
    const snapshot = selectionSnapshot(objects, selectedIds);
    setMode(true);
    detailReturn = null;
    const name = el('input', {
      value: selectedIds.length === 1 ? objects.find((o) => o.id === selectedIds[0])?.name : '',
      maxlength: 80,
      placeholder: 'Preset name',
      'aria-label': 'Preset name',
    });
    const save = button(
      'Save preset',
      guarded(() => {
        const record = customPreset(name.value, snapshot);
        collection = changeCollection((s) => {
          if (s.custom.some((r) => fold(r.label) === fold(record.label)))
            throw new Error('Choose a different name for this preset.');
          s.custom.push(record);
        });
        group = 'Saved';
        search.value = '';
        goBack();
      }),
      { class: 'primary' },
    );
    name.onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        save.click();
      }
    };
    const extra = snapshot.length - selectedIds.length;
    const summary =
      snapshot.length +
      ' ' +
      (snapshot.length === 1 ? 'object' : 'objects') +
      (extra ? ' including ' + extra + ' linked ' + (extra === 1 ? 'input' : 'inputs') : '');
    const preview = el('div', { class: 's3-preset-large' }, thumbnail({}, thumbnailArt({}, snapshot)));
    detail.replaceChildren(
      el('div', { class: 's3-preset-heading' }, button('Back', goBack), el('h3', {}, 'Save selection')),
      el(
        'div',
        { class: 's3-preset-settings' },
        preview,
        el('div', { class: 's3-preset-parameters' }, field('Name', name), el('p', {}, summary)),
      ),
      el('div', { class: 's3-preset-actions' }, save),
    );
    name.focus();
    name.select();
  }
  function selectGroup(name) {
    group = previousGroup = name;
    search.value = '';
    redraw();
  }
  mobileGroup.onchange = () => selectGroup(mobileGroup.value);
  for (const name of groups) {
    const b = button(name, () => selectGroup(name));
    if (name === 'Saved' || name === 'Recent') {
      b.classList.add('s3-collection');
      b.prepend(icon(name === 'Saved' ? 'star' : 'clock'));
    }
    navButtons.set(name, b);
    nav.append(b);
  }
  const importData = button('Import XYZ data…', async () => {
    try {
      const { openXYZData } = await import('./scene3d-data.mjs');
      if (!box.open) return;
      openXYZData({
        onAdd: (items) => {
          add({ id: 'data', label: 'XYZ data', create: () => items });
          chosen = true;
          box.close();
        },
      });
    } catch (e) {
      fail(e);
    }
  });
  const footer = el(
    'div',
    { class: 's3-library-foot' },
    importData,
    selectedIds.length ? button('Save selection…', guarded(saveSelection)) : undefined,
    count,
  );
  search.oninput = redraw;
  search.onkeydown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      tiles.querySelector('.s3-preset-tile')?.focus();
    }
    if (e.key === 'Enter' && tiles.querySelectorAll('.s3-preset-tile').length === 1) {
      e.preventDefault();
      tiles.querySelector('.s3-preset-tile').click();
    }
  };
  tiles.onkeydown = (e) => {
    if (!e.target.matches('.s3-preset-tile')) return;
    const all = [...tiles.querySelectorAll('.s3-preset-tile')],
      i = all.indexOf(e.target);
    const perRow = Math.max(
      1,
      all.filter((b) => Math.abs(b.getBoundingClientRect().top - all[0].getBoundingClientRect().top) < 1)
        .length,
    );
    const next = {
      ArrowRight: i + 1,
      ArrowLeft: i - 1,
      ArrowUp: i - perRow,
      ArrowDown: i + perRow,
      Home: 0,
      End: all.length - 1,
    }[e.key];
    if (next !== undefined) {
      e.preventDefault();
      all[Math.max(0, Math.min(next, all.length - 1))]?.focus();
    }
  };
  box.addEventListener('cancel', (e) => {
    if (!detail.hidden) {
      e.preventDefault();
      goBack();
    } else if (search.value) {
      e.preventDefault();
      search.value = '';
      redraw();
      search.focus();
    }
  });
  box.addEventListener(
    'close',
    () => {
      closed = true;
      stopPreviews();
      if (!chosen) trigger?.focus();
    },
    { once: true },
  );
  body.append(filters, grid, detail, footer, error);
  redraw();
  search.focus();
  return box;
}
