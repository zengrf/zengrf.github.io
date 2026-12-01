import { button, el, field, modal } from './dom.mjs';
import { group, maskTex, split } from './plot-tex.mjs';
import { styleOf, toTexColor } from './source.mjs';

const ns = 'http://www.w3.org/2000/svg';
const widths = /^(?:(?:ultra |very )?(?:thin|thick)|semithick|line width)$/;
const patterns = /^(?:(?:densely |loosely )?(?:dashed|dotted|dash dot(?: dot)?)|solid|dash pattern)$/;
function keyOf(option) {
  return maskTex(option).split('=')[0].trim();
}
function property(option) {
  const key = keyOf(option);
  if (widths.test(key)) return 'width';
  if (patterns.test(key)) return 'pattern';
  return ['draw', 'fill', 'opacity'].includes(key) ? key : '';
}
function setOption(source, prop, value) {
  const options = split(source);
  // A later style name or macro may override this property. Keep its precedence
  // intact and append an explicit override in that case.
  for (let i = options.length - 1; i >= 0; i--) {
    if (!options[i].trim()) continue;
    const key = property(options[i]);
    if (!key || options[i].includes('%')) break;
    if (key === prop) {
      options[i] = options[i].replace(/\S(?:[\s\S]*\S)?/, () => value);
      return options.join(',');
    }
  }
  if (!source.trim()) return value;
  const masked = maskTex(source);
  const separator = /,\s*$/.test(masked) ? '' : ',';
  return source + (/%[^\n]*$/.test(source) ? '\n' : '') + separator + value;
}
function definitions(source) {
  const masked = maskTex(source),
    found = [];
  const re = /(?:\\tikzset\s*\{|[,\[])\s*([\w /.:-]+?)\/\.style\s*=\s*(?=\{)/g;
  let match;
  while ((match = re.exec(masked))) {
    const body = group(masked, re.lastIndex);
    if (!body) continue;
    const start = body.start + 1,
      end = body.end - 1;
    found.push({ name: match[1].trim(), start, end, raw: source.slice(start, end) });
    re.lastIndex = body.end;
  }
  return found;
}
function stylePreview(raw, styles) {
  const expanded = [];
  let budget = 1000;
  function expand(text, seen) {
    for (const option of split(text)) {
      if (--budget < 0) return;
      const token = maskTex(option).trim();
      if (!token) continue;
      const inherited = styles.get(token);
      if (inherited !== undefined && !seen.has(token) && seen.size < 12 && expanded.length < 250)
        expand(inherited, new Set([...seen, token]));
      else expanded.push(token);
    }
  }
  expand(raw, new Set());
  const style = styleOf('draw', expanded);
  const pattern =
    expanded
      .map(keyOf)
      .filter((k) => patterns.test(k))
      .at(-1) || 'solid';
  const dash = pattern.includes('dotted')
    ? '1 3'
    : pattern.includes('dash dot')
      ? '7 3 1 3'
      : pattern.includes('dash')
        ? '7 4'
        : null;
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 150 45');
  svg.setAttribute('aria-hidden', 'true');
  const g = document.createElementNS(ns, 'g');
  g.setAttribute('stroke', style.stroke);
  g.setAttribute('fill', style.fill);
  g.setAttribute('stroke-width', Math.min(18, Math.max(0.3, style.width * 2)));
  g.setAttribute('stroke-linecap', 'round');
  if (dash) g.setAttribute('stroke-dasharray', dash);
  if (style.opacity != null) g.setAttribute('opacity', style.opacity);
  const shape = document.createElementNS(ns, 'path');
  shape.setAttribute('d', 'M9 31 Q13 9 29 9 L51 9 Q57 9 57 15 L57 30 Q57 36 51 36 L14 36 Q8 36 9 31 Z');
  const line = document.createElementNS(ns, 'path');
  line.setAttribute('fill', 'none');
  line.setAttribute('d', 'M70 33 C92 34 91 11 109 16 S130 29 143 7');
  g.append(shape, line);
  svg.append(g);
  return { svg, style, pattern };
}
export function namedStyles({ getSource, getObjects, selection, highlight, apply }) {
  const gallery = el('div', { class: 'workspace-form style-gallery' });
  const box = modal('Named styles', gallery);
  function drawGallery() {
    const source = getSource(),
      entries = definitions(source);
    const styles = new Map(entries.map((d) => [d.name, d.raw]));
    gallery.replaceChildren(
      ...entries.map((d) => {
        const tile = button('', () => edit(d, source, styles), { class: 'style-tile' });
        tile.append(stylePreview(d.raw, styles).svg, el('span', {}, d.name));
        return tile;
      }),
      button('New style', () => edit(null, source, styles)),
    );
  }
  function edit(def, source, styles) {
    const name = el('input', { value: def?.name || '', readonly: !!def, spellcheck: false });
    const raw = el('textarea', { rows: 3, value: def?.raw || 'draw=black', spellcheck: false });
    const sample = el('div', {
      class: 'shared-style-preview',
      role: 'img',
      'aria-label': 'Line and fill preview',
    });
    const tone = (key) => {
      const enabled = el('input', { type: 'checkbox', 'aria-label': 'Enable ' + key });
      const color = el('input', { type: 'color', 'aria-label': key + ' color' });
      const kind = key === 'Stroke' ? 'draw' : 'fill';
      const change = () => {
        raw.value = setOption(
          raw.value,
          kind,
          kind + '=' + (enabled.checked ? toTexColor(color.value) : 'none'),
        );
        refresh();
      };
      enabled.onchange = change;
      color.oninput = () => {
        enabled.checked = true;
        change();
      };
      return {
        enabled,
        color,
        element: el('div', { class: 'shared-style-tone' }, field(key, enabled), color),
      };
    };
    const stroke = tone('Stroke'),
      fill = tone('Fill');
    const width = el('input', { type: 'number', min: 0, step: 'any' });
    const pattern = el('select');
    const names = ['solid', 'dashed', 'dotted', 'dash dot', 'dash dot dot'];
    const opacity = el('input', { type: 'range', min: 0, max: 100, step: 1 });
    const percent = el('output');
    function change(prop, value) {
      raw.value = setOption(raw.value, prop, value);
      refresh();
    }
    width.oninput = () => {
      if (width.value !== '' && width.validity.valid) change('width', 'line width=' + width.value + 'pt');
    };
    width.onblur = () => {
      if (width.value === '' || !width.validity.valid) refresh();
    };
    pattern.onchange = () => change('pattern', pattern.value);
    opacity.oninput = () => change('opacity', 'opacity=' + String(opacity.valueAsNumber / 100));
    function refresh() {
      const p = stylePreview(raw.value, styles);
      sample.replaceChildren(p.svg);
      for (const [control, ink] of [
        [stroke, p.style.stroke],
        [fill, p.style.fill],
      ]) {
        control.enabled.checked = ink !== 'none';
        if (/^#[\da-f]{6}$/i.test(ink)) control.color.value = ink;
      }
      if (document.activeElement !== width) width.value = String(+p.style.width.toFixed(4));
      const current = p.pattern;
      pattern.replaceChildren(
        ...[...new Set([...names, current])].map((s) =>
          el('option', { value: s, selected: s === current }, s[0].toUpperCase() + s.slice(1)),
        ),
      );
      opacity.value = String(Math.round((p.style.opacity ?? 1) * 100));
      percent.textContent = opacity.value + '%';
    }
    raw.oninput = refresh;
    const matches = def
      ? getObjects().filter((o) => {
          const part = maskTex(source.slice(o.sourceStart, o.sourceEnd));
          const open = /^\\(?:filldraw|draw|fill|path|coordinate|node)\s*(\[)/.exec(part);
          return (
            open &&
            split(group(part, open[0].length - 1, '[', ']')?.inner || '').some((s) => s.trim() === def.name)
          );
        })
      : [];
    highlight(matches.map((o) => o.id));
    refresh();
    const form = el(
      'div',
      { class: 'workspace-form' },
      field('Name', name),
      sample,
      el('div', { class: 'fields' }, stroke.element, fill.element),
      el('div', { class: 'fields' }, field('Line weight (pt)', width), field('Pattern', pattern)),
      field('Opacity', el('span', { class: 'shared-style-opacity' }, opacity, percent)),
      el('details', {}, el('summary', {}, 'TikZ options'), field('TikZ options', raw)),
      def
        ? el('small', {}, matches.length + ' directly styled object' + (matches.length === 1 ? '' : 's'))
        : null,
    );
    const dialog = modal(def ? 'Shared style' : 'New style', form, {
      accept: () => {
        if (source !== getSource())
          throw new Error('The source changed. Reopen this style to apply your changes.');
        const body = maskTex('{' + raw.value + '}');
        if (group(body, 0)?.end !== body.length)
          throw new Error('Balance the braces in the TikZ options before applying.');
        const id = name.value.trim();
        if (!def && (!/^[\w][\w /.:-]*$/.test(id) || styles.has(id)))
          throw new Error('Enter a unique style name using letters, numbers, spaces, or path separators.');
        if (def) apply(source.slice(0, def.start) + raw.value + source.slice(def.end));
        else {
          const docStart = /\\begin\s*\{document\}/.exec(maskTex(source));
          const pos = docStart ? docStart.index + docStart[0].length : 0;
          const insert =
            (pos && source[pos - 1] !== '\n' ? '\n' : '') +
            '\\tikzset{' +
            id +
            '/.style={' +
            raw.value +
            '}}\n';
          apply(source.slice(0, pos) + insert + source.slice(pos));
        }
        drawGallery();
      },
    });
    dialog.addEventListener('close', () => highlight(selection), { once: true });
  }
  drawGallery();
  return box;
}
