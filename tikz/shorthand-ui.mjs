import { button, el, modal } from './dom.mjs';
import { shorthandEntries } from './math-shorthand-catalog.mjs';
import { expandLabelShorthands, shorthandAtCaret } from './math-shorthand.mjs';
import { labelGlyph, mathGlyph } from './math-labels.mjs';

const examples = [
  'bX',
  'cX',
  'sX',
  'sfX',
  'Hom',
  'Spec',
  'frac',
  'sqrt',
  'frg',
  'Ext',
  'Tor',
  'Gal',
  'GL',
  'rank',
  'ker',
  'pi',
  'nabla',
  'Pr',
  'argmin',
  'forall',
  'emptyset',
  'otimes',
];
const priority = new Map(examples.map((name, i) => [name, i]));
// Search the alias first. Searching for a discipline, alphabet or printed TeX
// command also works in the full reference.
const entries = shorthandEntries.map((entry) => ({
  entry,
  name: entry.name.toLowerCase(),
  words: [entry.tex, entry.description, entry.category, entry.family].filter(Boolean).join(' ').toLowerCase(),
}));
function matches(query, category, prefixOnly = false) {
  const needle = query.toLowerCase(),
    terms = needle.split(/\s+/).filter(Boolean);
  const found = [];
  for (const { entry, name, words } of entries) {
    if (category && category !== entry.category) continue;
    let score;
    if (!needle) score = 0;
    else if (entry.name === query) score = 0;
    else if (name === needle) score = 1;
    else if (entry.name.startsWith(query)) score = 2;
    else if (name.startsWith(needle)) score = 3;
    else if (!prefixOnly && terms.every((term) => name.includes(term) || words.includes(term))) score = 4;
    else continue;
    // Keep the generated alphabet letters from crowding out commands like /frac.
    const rank = priority.get(entry.name) ?? (entry.family && !entry.args ? 2000 : 1000);
    found.push({ entry, score, priority: rank });
  }
  found.sort((a, b) => a.score - b.score || a.priority - b.priority);
  return found.map((m) => m.entry);
}

export function openShorthandReference() {
  const query = el('input', {
    type: 'search',
    'aria-label': 'Search math shorthands',
    placeholder: 'Search a shortcut, TeX command, or subject',
    autocomplete: 'off',
  });
  const category = el(
    'select',
    { 'aria-label': 'Shorthand subject' },
    el('option', { value: '' }, 'All subjects'),
    ...[...new Set(shorthandEntries.map((e) => e.category))].sort().map((c) => el('option', { value: c }, c)),
  );
  const list = el('ul', {
    class: 'shorthand-results',
    'aria-label': 'Shorthands and their standard TeX',
    tabindex: 0,
  });
  const status = el('small', { class: 'shorthand-count', role: 'status' });
  const more = button('Show more', () => append());
  const body = el(
    'section',
    { class: 'shorthand-reference' },
    el(
      'p',
      {},
      'Type / for suggestions and Tab to complete. In math, alphabet shortcuts also work without the slash, as in bX, cX, sX and sfX.',
    ),
    el('div', { class: 'shorthand-search' }, query, category),
    status,
    list,
    more,
  );
  const dialog = modal('Math shorthands', body, { wide: true });
  let results = [],
    shown = 0;
  function append() {
    const batch = results.slice(shown, shown + 32);
    for (const item of batch) {
      const name = el('code', { class: 'shorthand-name' }, '/' + item.name);
      const formula = item.tex + '{x}'.repeat(item.args || 0);
      const glyph = el('span', { class: 'shorthand-glyph', 'aria-hidden': true });
      const row = el(
        'li',
        {},
        name,
        glyph,
        el(
          'div',
          { class: 'shorthand-meaning' },
          el('code', {}, item.tex + (item.args ? '{…}'.repeat(item.args) : '')),
          el('small', {}, item.description || item.category),
        ),
      );
      list.append(row);
      const render = (g) => {
        if (!g || !row.isConnected) return;
        glyph.replaceChildren(el('img', { src: g.url, alt: '', width: g.w, height: g.h }));
      };
      const entry = mathGlyph(formula);
      if (entry.complete) render(entry.value);
      else entry.ready.then(render);
    }
    shown += batch.length;
    more.hidden = shown >= results.length;
    status.textContent = results.length
      ? shown + ' of ' + results.length + ' shortcuts'
      : 'No matching shortcuts.';
  }
  function search() {
    results = matches(query.value.trim().replace(/^\//, ''), category.value);
    shown = 0;
    list.replaceChildren();
    list.scrollTop = 0;
    append();
  }
  query.oninput = category.onchange = search;
  search();
  query.focus();
  return dialog;
}

let closeActive;
let menuId = 0;
// A source editor can fill the entire screen. Mirror its text layout to anchor
// completion to the edited line, including wrapped and horizontally scrolled text.
function caretRect(input) {
  const bounds = input.getBoundingClientRect();
  if (input.tagName !== 'TEXTAREA') return bounds;
  const style = getComputedStyle(input);
  const mirror = el('div', { 'aria-hidden': true });
  Object.assign(mirror.style, {
    position: 'fixed',
    top: '0',
    left: '0',
    width: input.clientWidth + 'px',
    boxSizing: 'border-box',
    visibility: 'hidden',
    pointerEvents: 'none',
    font: style.font,
    letterSpacing: style.letterSpacing,
    tabSize: style.tabSize,
    overflowWrap: style.overflowWrap,
    whiteSpace: style.whiteSpace,
    padding: style.padding,
  });
  const pos = input.selectionStart;
  const marker = el('span', {}, '\u200b');
  mirror.append(input.value.slice(0, pos), marker, input.value.slice(pos));
  document.body.append(mirror);
  const caret = marker.getBoundingClientRect();
  const top = Math.max(
    bounds.top,
    Math.min(bounds.bottom - caret.height, bounds.top + input.clientTop + caret.top - input.scrollTop),
  );
  const left = Math.max(
    bounds.left,
    Math.min(bounds.right, bounds.left + input.clientLeft + caret.left - input.scrollLeft),
  );
  mirror.remove();
  return { top, left, bottom: top + caret.height };
}
// The input keeps its original spelling and native caret/undo while typing.
// The caller expands its value for preview and on commit.
export function attachShorthandInput(input, mode = 'math') {
  const readMode = typeof mode === 'function' ? mode : () => mode;
  if (input.tagName !== 'TEXTAREA') input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'false');
  input.autocomplete = 'off';
  let popup = null,
    list,
    active = 0,
    navigated = false,
    suggestions = [],
    lifetime;
  const current = () => {
    const m = readMode();
    return m && m !== 'off' && input.selectionStart === input.selectionEnd
      ? shorthandAtCaret(input.value, input.selectionStart, m)
      : null;
  };
  function close() {
    if (!popup) return;
    lifetime.abort();
    popup.remove();
    popup = null;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-controls');
    input.removeAttribute('aria-activedescendant');
    if (closeActive === close) closeActive = null;
  }
  function position() {
    if (!popup) return;
    if (!input.isConnected || !input.getClientRects().length) return close();
    const field = caretRect(input);
    const viewport = window.visualViewport;
    const left = viewport?.offsetLeft || 0,
      top = viewport?.offsetTop || 0;
    const right = left + (viewport?.width || document.documentElement.clientWidth);
    const bottom = top + (viewport?.height || document.documentElement.clientHeight);
    const w = Math.min(380, right - left - 16);
    popup.style.width = w + 'px';
    const above = field.top - top - 8,
      below = bottom - field.bottom - 8;
    popup.style.maxHeight = Math.max(40, Math.max(above, below) - 4) + 'px';
    const h = popup.offsetHeight;
    popup.style.top = (below >= h || below >= above ? field.bottom + 4 : field.top - h - 4) + 'px';
    popup.style.left = Math.max(left + 8, Math.min(field.left, right - w - 8)) + 'px';
  }
  function highlight() {
    [...list.children].forEach((option, i) => option.setAttribute('aria-selected', String(i === active)));
    input.setAttribute('aria-activedescendant', list.children[active].id);
    const row = list.children[active];
    if (row.offsetTop < popup.scrollTop) popup.scrollTop = row.offsetTop;
    if (row.offsetTop + row.offsetHeight > popup.scrollTop + popup.clientHeight)
      popup.scrollTop = row.offsetTop + row.offsetHeight - popup.clientHeight;
  }
  function choose(index) {
    const token = current(),
      entry = suggestions[index];
    close();
    if (!token || !entry) return;
    const alreadyBraced = input.value[token.end] === '{';
    const braces = !alreadyBraced && entry.args ? '{}'.repeat(entry.args) : '';
    const value = '/' + entry.name;
    input.setSelectionRange(token.start, token.end);
    // Native insertion makes accepting a suggestion a single text-undo step.
    if (!input.ownerDocument.execCommand?.('insertText', false, value + braces)) {
      input.setRangeText(value + braces, token.start, token.end, 'end');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (braces || (alreadyBraced && entry.args)) {
      const inside = token.start + value.length + 1;
      input.setSelectionRange(inside, inside);
    }
    close();
  }
  function show(e) {
    if (e?.isComposing || input.ownerDocument.activeElement !== input) return close();
    const token = current();
    if (!token) return close();
    suggestions = matches(token.query, '', true).slice(0, 6);
    if (!suggestions.length) return close();
    if (!popup) {
      closeActive?.();
      closeActive = close;
      lifetime = new AbortController();
      const id = 'shorthands-' + ++menuId;
      list = el('ul', { id, role: 'listbox', 'aria-label': 'Math shorthand suggestions' });
      popup = el(
        'aside',
        { class: 'shorthand-completions' },
        list,
        el('small', { 'aria-hidden': true }, '↑ ↓ to choose · Tab to complete'),
      );
      (input.closest('dialog') || document.body).append(popup);
      input.setAttribute('aria-controls', id);
      input.setAttribute('aria-expanded', 'true');
      const opts = { signal: lifetime.signal };
      window.addEventListener('resize', position, opts);
      window.visualViewport?.addEventListener('resize', position, opts);
      document.addEventListener(
        'scroll',
        (event) => {
          if (!popup?.contains(event.target)) position();
        },
        { ...opts, capture: true },
      );
      // A programmatic document switch can remove an active input without a blur.
      const observer = new MutationObserver(() => {
        if (!input.isConnected) close();
      });
      observer.observe(document.body, { childList: true, subtree: true });
      lifetime.signal.addEventListener('abort', () => observer.disconnect(), { once: true });
      list.addEventListener('pointerdown', (event) => event.preventDefault());
      list.addEventListener('click', (event) => {
        const option = event.target.closest('[role=option]');
        if (option) choose(Number(option.dataset.index));
      });
    }
    navigated = false;
    active = 0;
    list.replaceChildren(
      ...suggestions.map((item, i) =>
        el(
          'li',
          {
            id: list.id + '-' + i,
            role: 'option',
            'data-index': i,
          },
          el('code', { class: 'shorthand-name' }, '/' + item.name),
          el('code', {}, item.tex),
        ),
      ),
    );
    position();
    highlight();
  }
  input.addEventListener('input', show);
  input.addEventListener('compositionend', show);
  input.addEventListener('click', show);
  input.addEventListener('blur', close);
  // Plot legends, tick labels and annotations live in text-mode dialogs. Show
  // their actual glyphs alongside the field while the equation stays editable.
  if (mode === 'label') {
    let preview, timer;
    const update = () => {
      clearTimeout(timer);
      const value = input.value;
      timer = setTimeout(async () => {
        if (!input.isConnected || !input.closest('dialog')) return;
        const canonical = expandLabelShorthands(value);
        const glyph = labelGlyph(canonical);
        const result = glyph?.value || (await glyph?.ready);
        if (!input.isConnected || input.value !== value) return;
        if (!result) {
          preview?.remove();
          return;
        }
        preview ||= el('img', { class: 'shorthand-field-glyph', alt: 'Typeset label', title: canonical });
        preview.src = result.url;
        preview.width = Math.ceil(result.w);
        preview.height = Math.ceil(result.h);
        preview.title = canonical;
        if (!preview.isConnected) input.after(preview);
        position();
      }, 90);
    };
    input.addEventListener('input', update);
    input.addEventListener('focus', update);
  }
  input.addEventListener(
    'keydown',
    (e) => {
      if (!popup || e.isComposing) return;
      if (!current()) return close();
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const step = e.key === 'ArrowDown' ? 1 : -1;
        active = (active + step + suggestions.length) % suggestions.length;
        navigated = true;
        highlight();
      } else if ((e.key === 'Tab' && !e.shiftKey) || (e.key === 'Enter' && navigated)) {
        choose(active);
      } else if (e.key === 'Escape') close();
      else {
        if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Tab'].includes(e.key)) close();
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
  return input;
}
