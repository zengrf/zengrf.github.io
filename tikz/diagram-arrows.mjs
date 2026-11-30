import { unbrace, options, keyValue, updateOptions } from './diagram-tex.mjs';
import { group, skip } from './plot-tex.mjs';
import { maskTex } from './tex-import.mjs';

export const arrowDefaults = {
  label: '',
  side: 'left',
  position: 0.5,
  bend: 0,
  shift: 0,
  style: 'solid',
  head: 'normal',
  tail: 'none',
  color: 'black',
  loopAngle: 90,
  shortenStartPt: 0,
  shortenEndPt: 0,
};
const styleKeys = new Map([
  ['dashed', 'dashed'],
  ['dotted', 'dotted'],
  ['Rightarrow', 'double'],
  ['double line', 'double'],
  ['equals', 'equal'],
  ['equal', 'equal'],
  ['phantom', 'phantom'],
]);
const headKeys = new Map([
  ['no head', 'none'],
  ['to head', 'normal'],
  ['two heads', 'two heads'],
  ['harpoon', 'harpoon'],
  ["harpoon'", 'harpoon swap'],
]);
const tailKeys = new Map([
  ['no tail', 'none'],
  ['maps to', 'maps to'],
  ['hook', 'hook'],
  ["hook'", 'hook swap'],
  ['tail', 'tail'],
]);
const colors =
  /^(?:black|white|red|green|blue|cyan|magenta|yellow|gray|darkgray|lightgray|brown|lime|olive|orange|pink|purple|teal|violet)(?:![\w.!-]+)?$/i;
const colorToken = (s) => (/[,=]/.test(s) ? '{' + s + '}' : s);
const positions = new Map([
  ['midway', 0.5],
  ['near start', 0.25],
  ['near end', 0.75],
  ['very near start', 0.125],
  ['very near end', 0.875],
  ['at start', 0],
  ['at end', 1],
]);
const num = (s, d) => (s !== '' && Number.isFinite(Number(s)) ? Number(s) : d);
const opposite = (v) => (v ? 'right' : 'left');
function quote(part) {
  if (!part.text.startsWith('"')) return null;
  const raw = part.raw.slice(part.lo, part.hi),
    t = maskTex(raw);
  let at = 1,
    depth = 0;
  for (; at < t.length; at++) {
    if (t[at] === '\\') at++;
    else if (t[at] === '{') depth++;
    else if (t[at] === '}') depth--;
    else if (!depth && t[at] === '"') break;
  }
  if (at >= t.length) return null;
  const content = raw.slice(1, at);
  const next = skip(t, at + 1),
    primes = /^'*/.exec(t.slice(next))[0],
    prime = primes.length % 2 === 1,
    start = skip(t, next + primes.length),
    g = group(t, start);
  const settings = g ? raw.slice(g.start + 1, g.end - 1) : raw.slice(start).trim();
  const q = options(settings),
    keys = q.map((p) => p.key);
  return {
    label: unbrace(content),
    side: keys.some((k) => ['description', 'marking'].includes(k))
      ? 'center'
      : opposite(prime || keys.includes('swap')),
    position: num(keyValue(q, 'pos'), positions.get(keys.find((k) => positions.has(k))) ?? 0.5),
    name: keyValue(q, 'name') || keyValue(q, 'alias'),
    color: keyValue(q, 'text') || keyValue(q, 'color') || '',
    settings,
    prime,
    content,
    raw,
    options: q,
  };
}
const loopSides = { 'loop above': 90, 'loop below': 270, 'loop left': 180, 'loop right': 0 };
export function parseArrow(cmd) {
  const parts = options(cmd.opts),
    data = { ...arrowDefaults },
    refs = {},
    named = [],
    anchorPositions = {},
    labels = [],
    slots = {};
  const index = (field, i) => (slots[field] ??= []).push(i);
  let hasLoop = false,
    angleOut,
    angleIn,
    globalSide,
    globalPos,
    reversed = false,
    line = 'solid',
    body,
    reset = -1;
  parts.forEach((p, i) => {
    const k = p.key,
      v = p.value,
      q = quote(p);
    if (q) {
      if (q.name) {
        named.push(q.name);
        anchorPositions[q.name] = q.position;
      }
      if (q.label || !q.name) labels.push({ ...q, index: i });
      return;
    }
    if (k === 'from' || k === 'to') {
      refs[k] = v;
      index('refs', i);
    } else if (/^[udlr]+$/.test(k)) {
      refs.to = k;
      index('refs', i);
    } else if (styleKeys.has(k)) {
      const name = styleKeys.get(k);
      if (name === 'dashed' || name === 'dotted') {
        line = name;
        index('line', i);
      } else {
        body = name;
        index('style', i);
        if (['double', 'equal'].includes(name)) {
          reset = i;
          data.head = name === 'equal' ? 'none' : 'normal';
          data.tail = 'none';
          reversed = false;
        }
      }
    } else if (k === 'leftarrow' || k === 'Leftarrow' || k === 'rightarrow') {
      reversed = k !== 'rightarrow';
      body = k === 'Leftarrow' ? 'double' : 'solid';
      if (reversed) index('reversed', i);
      else index('style', i);
      reset = i;
      data.head = 'normal';
      data.tail = 'none';
    } else if (k === 'nfold' || k === 'scaling nfold') {
      if (Number(v) > 1) data.level = Number(v);
    } else if (k === 'distance') {
      data.loopDistance = v;
    } else if (k === 'between') {
      const m = /^\{([\d.]+)\}\s*\{([\d.]+)\}$/.exec(v);
      if (m) {
        data.shortenStart = 100 * Number(m[1]);
        data.shortenEnd = 100 * (1 - Number(m[2]));
      }
    } else if (k === 'shorten <' || k === 'shorten >') {
      const h = /^([+-]?[\d.]+)pt$/.exec(v);
      if (h) {
        const field = k === 'shorten <' ? 'shortenStartPt' : 'shortenEndPt';
        data[field] = Number(h[1]);
        index(field, i);
      }
    } else if (headKeys.has(k)) {
      data.head = headKeys.get(k);
      index('head', i);
    } else if (tailKeys.has(k)) {
      data.tail = tailKeys.get(k);
      index('tail', i);
    } else if (k === 'dash' || k === 'mapsto' || k === 'hookrightarrow' || k === 'twoheadrightarrow') {
      const prop = k === 'mapsto' || k === 'hookrightarrow' ? 'tail' : 'head';
      data[prop] = {
        dash: 'none',
        mapsto: 'maps to',
        hookrightarrow: 'hook',
        twoheadrightarrow: 'two heads',
      }[k];
      index(prop, i);
    } else if (k === 'color' || k === 'draw' || colors.test(k)) {
      data.color = v || k;
      index('color', i);
    } else if (k === 'shift left' || k === 'shift right') {
      data.shift = (k.endsWith('left') ? 1 : -1) * num(v, 1);
      index('shift', i);
    } else if (k === 'bend left' || k === 'bend right') {
      data.bend = (k.endsWith('left') ? 1 : -1) * num(v, 30);
      index('bend', i);
    } else if (k === 'curve') {
      const h = /\bheight\s*=\s*([+-]?[\d.]+)pt/.exec(v);
      if (h) {
        data.curveHeightPt = Number(h[1]);
        index('bend', i);
      }
    } else if (k === 'loop' || k in loopSides) {
      hasLoop = true;
      data.loopAngle = loopSides[k] ?? 90;
      index('loop', i);
    } else if (k === 'out' || k === 'in') {
      if (k === 'out') angleOut = num(v);
      else angleIn = num(v);
      index('loop', i);
    } else if (k === 'swap' || k === 'description') {
      globalSide = k === 'swap' ? 'right' : 'center';
      index('globalSide', i);
    } else if (k === 'pos' || positions.has(k)) {
      globalPos = k === 'pos' ? num(v, 0.5) : positions.get(k);
      index('globalPos', i);
    }
  });
  data.style = body || line;
  if (body && line !== 'solid') data.line = line;
  const label = labels[0];
  if (label) {
    if (label.color) data.labelColor = label.color;
    data.label = label.label;
    data.side = globalSide ?? label.side;
    data.position = globalPos ?? label.position;
  }
  if (labels.length > 1)
    data.extraLabels = labels.slice(1).map(({ label, side, position, color, index }) => ({
      id: 'label' + index,
      label,
      side,
      position,
      ...(color ? { color } : {}),
    }));
  if (hasLoop && angleOut != null && angleIn != null) {
    const d = ((angleIn - angleOut + 540) % 360) - 180;
    data.loopAngle = (angleOut + d / 2 + 360) % 360;
  }
  return { data, refs, named, labels, anchorPositions, slots, parts, hasLoop, reversed, reset };
}

// TikZ's leftarrow puts the head at the start of the stored path. The
// drawing model always orients the path from the mathematical source.
export function reverseNative(a) {
  const flipSide = (s) => (s === 'center' ? 'center' : s === 'right' ? 'left' : 'right');
  const mapped = {
    ...a,
    from: a.to,
    to: a.from,
    side: flipSide(a.side),
    position: 1 - a.position,
    bend: -a.bend,
    shift: -a.shift,
  };
  if (a.curveHeightPt != null) mapped.curveHeightPt = -a.curveHeightPt;
  if (a.extraLabels)
    mapped.extraLabels = a.extraLabels.map((l) => ({
      ...l,
      side: flipSide(l.side),
      position: 1 - l.position,
    }));
  [mapped.shortenStartPt, mapped.shortenEndPt] = [a.shortenEndPt, a.shortenStartPt];
  if (a.shortenStart != null || a.shortenEnd != null)
    [mapped.shortenStart, mapped.shortenEnd] = [a.shortenEnd, a.shortenStart];
  return mapped;
}

function renderLabel(a, prior, changed) {
  const label = a.label || '';
  if (!label && !prior?.name) return '';
  let side = a.side ?? 'left',
    position = a.position ?? 0.5;
  if (prior && !changed('side') && !changed('position') && !changed('labelColor')) {
    const content = label === prior.label ? prior.content : label ? '{' + label + '}' : '';
    return '"' + content + prior.raw.slice(1 + prior.content.length);
  }
  let settings = prior?.settings || '';
  const retained = new Map();
  (prior?.options || []).forEach((p, i) => {
    if (changed('side') && ['swap', 'description', 'marking'].includes(p.key)) retained.set(i, null);
    if (changed('position') && (p.key === 'pos' || positions.has(p.key))) retained.set(i, null);
    if (changed('labelColor') && ['color', 'text'].includes(p.key)) retained.set(i, null);
  });
  if (changed('side') && side === 'center') retained.set('side', 'description');
  if (changed('position') && position !== 0.5) retained.set('pos', 'pos=' + position);
  if (changed('labelColor') && a.labelColor) retained.set('color', 'text=' + colorToken(a.labelColor));
  settings = updateOptions(settings, retained);
  const prime = changed('side') ? side === 'right' : prior?.prime;
  const content = prior && !changed('label') ? prior.content : label ? '{' + label + '}' : '';
  return '"' + content + '"' + (prime ? "'" : '') + (settings ? '{' + settings + '}' : '');
}

export function arrowCode(arrow, old, { anchors, endpointCode, repoint, loop }) {
  const prior = old?.info,
    cmd = old?.command,
    orient = prior?.reversed ? reverseNative : (value) => value;
  const a = orient({ ...arrowDefaults, ...arrow }),
    previousModel = old && orient({ ...arrowDefaults, ...old.model });
  const edits = new Map();
  const changed = (key) => !old || a[key] !== previousModel[key];
  function changeField(field, valu) {
    const indexes = prior?.slots[field] || [];
    const append = !indexes.length || (['head', 'tail'].includes(field) && indexes.at(-1) < prior.reset);
    indexes.forEach((i, j) => edits.set(i, j === indexes.length - 1 && !append ? valu : null));
    if (append && valu) edits.set(field, valu);
  }
  if (!old || repoint) {
    changeField('refs', null);
    edits.set(
      'from',
      'from=' + endpointCode(a.from, prior?.reversed ? arrow.toPosition : arrow.fromPosition),
    );
    edits.set('to', 'to=' + endpointCode(a.to, prior?.reversed ? arrow.fromPosition : arrow.toPosition));
  }
  if (changed('style')) {
    const simpleLine = ['solid', 'dashed', 'dotted'].includes(a.style);
    if (prior?.reversed) {
      changeField('reversed', a.style === 'double' ? 'Leftarrow' : 'leftarrow');
      changeField('style', a.style === 'phantom' ? 'phantom' : a.style === 'equal' ? 'double line' : null);
    } else
      changeField(
        'style',
        simpleLine ? null : { double: 'Rightarrow', equal: 'equal', phantom: 'phantom' }[a.style],
      );
    changeField('line', simpleLine ? (a.style === 'solid' ? null : a.style) : a.line || null);
  }
  if (changed('head') || (changed('style') && a.head !== 'normal' && a.style !== 'equal'))
    changeField(
      'head',
      { none: 'no head', normal: null, 'harpoon swap': "harpoon'" }[a.head] ??
        (a.head === 'normal' ? null : a.head),
    );
  if (changed('tail') || (changed('style') && a.tail !== 'none'))
    changeField('tail', { none: null, 'hook swap': "hook'" }[a.tail] ?? (a.tail === 'none' ? null : a.tail));
  if (changed('color')) changeField('color', a.color !== 'black' ? 'color=' + colorToken(a.color) : null);
  for (const [field, key] of [
    ['shortenStartPt', 'shorten <'],
    ['shortenEndPt', 'shorten >'],
  ]) {
    if (changed(field)) changeField(field, a[field] ? key + '=' + a[field] + 'pt' : null);
  }
  if (changed('shift'))
    changeField(
      'shift',
      a.shift ? (a.shift > 0 ? 'shift left' : 'shift right') + '=' + Math.abs(a.shift) : null,
    );
  if (changed('bend') || changed('curveHeightPt')) {
    const curve =
      a.curveHeightPt != null && (!old || !changed('bend'))
        ? 'curve={height=' + a.curveHeightPt + 'pt}'
        : null;
    changeField(
      'bend',
      curve || (a.bend ? (a.bend > 0 ? 'bend left' : 'bend right') + '=' + Math.abs(a.bend) : null),
    );
  }
  if (!changed('style') && changed('line')) changeField('line', a.line === 'solid' ? null : a.line);
  if (
    (!old && loop) ||
    (old && (old.model.from === old.model.to) !== loop) ||
    (loop && changed('loopAngle'))
  ) {
    changeField('loop', null);
    if (loop) {
      edits.set('loop', 'loop');
      edits.set('out', 'out=' + ((a.loopAngle + 35 + 360) % 360));
      edits.set('in', 'in=' + ((a.loopAngle - 35 + 360) % 360));
      if (!prior?.parts.some((p) => p.key === 'distance')) edits.set('distance', 'distance=2em');
    }
  }
  if (['label', 'side', 'position', 'labelColor'].some(changed)) {
    if (changed('side')) changeField('globalSide', null);
    if (changed('position')) changeField('globalPos', null);
    const label = prior?.labels[0],
      value = renderLabel(a, label, changed);
    if (label) edits.set(label.index, value);
    else if (value) edits.set('label', value);
  }
  const extras = a.extraLabels || [],
    previous = prior?.labels.slice(1) || [];
  if (JSON.stringify(extras) !== JSON.stringify(previousModel?.extraLabels || [])) {
    const matched = new Set();
    extras.forEach((l, i) => {
      let q = l.id ? previous.find((v) => 'label' + v.index === l.id) : previous[i];
      if (matched.has(q) || (q && !l.id && extras.some((o) => o.id === 'label' + q.index))) q = null;
      if (q) matched.add(q);
      const target = { ...arrowDefaults, ...l, labelColor: l.color || '' };
      const oldLabel = q ? { ...q, labelColor: q.color || '' } : null;
      const value = renderLabel(target, q, (k) => !oldLabel || target[k] !== oldLabel[k]);
      edits.set(q ? q.index : 'extra' + i, value);
    });
    for (const q of previous)
      if (!matched.has(q))
        edits.set(
          q.index,
          q.name ? renderLabel({ ...q, label: '', labelColor: q.color }, q, (k) => k === 'label') : null,
        );
  }
  for (const anchor of anchors) {
    edits.set(
      anchor.name,
      '""{name=' +
        anchor.name +
        ', anchor=center, inner sep=0' +
        (anchor.position === 0.5 ? '' : ', pos=' + anchor.position) +
        '}',
    );
  }
  if (!edits.size && old) return cmd.raw;
  const opts = updateOptions(cmd?.opts || '', edits);
  return (cmd?.modern ? cmd.prefix : '\\arrow[') + opts + ']';
}
