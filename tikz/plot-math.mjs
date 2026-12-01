// All input is parsed as arithmetic. User expressions are never executed as JS.
const functions = {
  sin: [1, Math.sin],
  cos: [1, Math.cos],
  tan: [1, Math.tan],
  asin: [1, Math.asin],
  acos: [1, Math.acos],
  atan: [1, Math.atan],
  atan2: [2, Math.atan2],
  sinh: [1, Math.sinh],
  cosh: [1, Math.cosh],
  tanh: [1, Math.tanh],
  sqrt: [1, Math.sqrt],
  cbrt: [1, Math.cbrt],
  exp: [1, Math.exp],
  ln: [1, Math.log],
  log: [1, Math.log],
  log10: [1, Math.log10],
  abs: [1, Math.abs],
  sign: [1, Math.sign],
  floor: [1, Math.floor],
  ceil: [1, Math.ceil],
  round: [1, Math.round],
  min: [2, Math.min],
  max: [2, Math.max],
  pow: [2, Math.pow],
  hypot: [2, Math.hypot],
  deg: [1, (v) => (v * 180) / Math.PI],
  rad: [1, (v) => (v * Math.PI) / 180],
};
const directTrig = new Set(['sin', 'cos', 'tan']),
  inverseTrig = new Set(['asin', 'acos', 'atan', 'atan2']);
const cache = new Map();
function normalizeText(value) {
  const raw = String(value ?? '').trim();
  if (!raw || raw.length > 3000)
    throw new Error('Enter a mathematical expression of up to 3,000 characters.');
  return raw
    .replace(/\$/g, '')
    .replaceAll('\\left', '')
    .replaceAll('\\right', '')
    .replace(/\\(?:cdot|times)\b/g, '*')
    .replace(/\\[,;! ]/g, '')
    .replace(/[−–]/g, '-')
    .replace(/[×·]/g, '*')
    .replaceAll('÷', '/')
    .replaceAll('π', 'pi')
    .replaceAll('θ', 'theta')
    .replaceAll('√', 'sqrt')
    .replaceAll('²', '^2')
    .replaceAll('³', '^3')
    .replaceAll('{', '(')
    .replaceAll('}', ')')
    .replaceAll('[', '(')
    .replaceAll(']', ')');
}
function tokenize(text) {
  const tokens = [];
  const lexer = /\s+|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|\\?[A-Za-z][A-Za-z0-9_]*|[+*/^(),|\-]/gy;
  let i = 0;
  while (i < text.length) {
    lexer.lastIndex = i;
    const m = lexer.exec(text);
    if (!m) throw new Error('Unexpected character at column ' + (i + 1) + '.');
    i = lexer.lastIndex;
    if (!m[0].trim()) continue;
    const token = m[0].replace(/^\\/, '');
    if (tokens.length >= 512) throw new Error('The expression has too many terms.');
    if (/^[xyt]{2,}$/.test(token)) tokens.push(...token.split(''));
    else tokens.push(token);
  }
  return tokens;
}
const precedence = { '+': 1, '-': 1, '*': 2, '/': 2, '^': 4 };
const num = (v) => ({ type: 'number', v }),
  variable = (v) => ({ type: 'variable', v });
const binary = (op, a, b) => ({ type: 'binary', op, a, b });
function parse(text) {
  const ts = tokenize(text);
  let i = 0,
    depth = 0,
    inAbs = 0;
  function requireToken(token) {
    if (ts[i++] !== token) throw new Error('Expected ' + token + ' in the expression.');
  }
  function primary() {
    const v = ts[i++];
    if (v === '-') return { type: 'negative', a: expr(3) };
    if (v === '+') return expr(3);
    if (v === '(') {
      const a = expr(0);
      requireToken(')');
      return a;
    }
    if (v === '|') {
      inAbs++;
      const a = expr(0);
      requireToken('|');
      inAbs--;
      return { type: 'call', v: 'abs', args: [a] };
    }
    if (/^(?:\d|\.)/.test(v || '')) {
      const n = Number(v);
      if (!Number.isFinite(n)) throw new Error('Numeric literal is out of range.');
      return num(v);
    }
    if (!v || !/^[A-Za-z]/.test(v))
      throw new Error('Expected a number, variable, or parenthesized expression.');
    if (v === 'frac' || v === 'dfrac' || v === 'tfrac') {
      requireToken('(');
      const a = expr(0);
      requireToken(')');
      requireToken('(');
      const b = expr(0);
      requireToken(')');
      return binary('/', a, b);
    }
    if (Object.hasOwn(functions, v)) {
      const args = [];
      if (ts[i] === '(') {
        i++;
        args.push(expr(0));
        while (ts[i] === ',') {
          i++;
          args.push(expr(0));
        }
        requireToken(')');
      } else args.push(expr(3));
      if (args.length !== functions[v][0]) throw new Error(v + ' takes ' + functions[v][0] + ' argument(s).');
      return { type: 'call', v, args };
    }
    if (['constructor', 'prototype', 'this', 'window', 'globalThis'].includes(v))
      throw new Error('Invalid variable name.');
    return variable(v);
  }
  function expr(min) {
    if (++depth > 80) throw new Error('The expression is nested too deeply.');
    let a = primary();
    while (i < ts.length) {
      const next = ts[i];
      if (next === ')' || next === ',' || (next === '|' && inAbs)) break;
      const implicit = !Object.hasOwn(precedence, next),
        op = implicit ? '*' : next,
        p = precedence[op];
      if (p < min) break;
      if (!implicit) i++;
      a = binary(op, a, expr(op === '^' ? p : p + 1));
    }
    depth--;
    return a;
  }
  const result = expr(0);
  if (i !== ts.length) throw new Error('Unexpected ' + ts[i] + '.');
  return result;
}
function evaluate(a, vars, angleUnit) {
  if (a.type === 'number') return Number(a.v);
  if (a.type === 'variable') {
    if (a.v === 'pi') return Math.PI;
    if (a.v === 'e') return Math.E;
    return Object.hasOwn(vars, a.v) && typeof vars[a.v] === 'number' ? vars[a.v] : NaN;
  }
  if (a.type === 'negative') return -evaluate(a.a, vars, angleUnit);
  if (a.type === 'binary') {
    const x = evaluate(a.a, vars, angleUnit),
      y = evaluate(a.b, vars, angleUnit);
    switch (a.op) {
      case '+':
        return x + y;
      case '-':
        return x - y;
      case '*':
        return x * y;
      case '/':
        return x / y;
      case '^':
        return x ** y;
    }
  }
  const args = a.args.map((n) => evaluate(n, vars, angleUnit));
  if (angleUnit === 'deg' && directTrig.has(a.v)) args[0] *= Math.PI / 180;
  const result = functions[a.v][1](...args);
  return angleUnit === 'deg' && inverseTrig.has(a.v) ? (result * 180) / Math.PI : result;
}
// Surface meshes also evaluate denominator subtrees to separate analytic branches.
export function expressionParts(text) {
  return { ast: parse(normalizeText(text)), evaluate };
}
function emit(a, angle, vars) {
  if (a.type === 'number') return a.v;
  if (a.type === 'variable') return Object.hasOwn(vars, a.v) ? String(vars[a.v]) : a.v;
  if (a.type === 'negative') return '(-' + emit(a.a, angle, vars) + ')';
  if (a.type === 'binary') return '(' + emit(a.a, angle, vars) + a.op + emit(a.b, angle, vars) + ')';
  const args = a.args.map((n) => emit(n, angle, vars));
  if (angle !== 'deg' && directTrig.has(a.v)) args[0] = 'deg(' + args[0] + ')';
  if (a.v === 'hypot') return 'sqrt((' + args[0] + ')^2+(' + args[1] + ')^2)';
  if (a.v === 'cbrt') return '(sign(' + args[0] + ')*abs(' + args[0] + ')^(1/3))';
  if (a.v === 'log10') return '(ln(' + args[0] + ')/ln(10))';
  if (a.v === 'pow') return '(' + args[0] + '^' + args[1] + ')';
  const term = (a.v === 'log' ? 'ln' : a.v) + '(' + args.join(',') + ')';
  return angle !== 'deg' && inverseTrig.has(a.v) ? 'rad(' + term + ')' : term;
}
function compiled(ast) {
  const variables = new Set();
  function visit(node) {
    if (node.type === 'variable' && !['pi', 'e'].includes(node.v)) variables.add(node.v);
    if (node.a) visit(node.a);
    if (node.b) visit(node.b);
    node.args?.forEach(visit);
  }
  visit(ast);
  return {
    variables: [...variables],
    evaluate: (vars = {}, angleUnit = 'rad') => evaluate(ast, vars, angleUnit),
    pgf: ({ variables: vars = {}, angleUnit = 'rad' } = {}) => emit(ast, angleUnit, vars),
  };
}
export function compileExpression(text) {
  const key = normalizeText(text);
  if (cache.has(key)) return cache.get(key);
  const result = compiled(parse(key));
  if (cache.size >= 256) cache.delete(cache.keys().next().value);
  cache.set(key, result);
  return result;
}
export function scalarValue(value, parameters = {}, angleUnit = 'rad') {
  const n = typeof value === 'number' ? value : compileExpression(value).evaluate(parameters, angleUnit);
  if (!Number.isFinite(n)) throw new Error('Expected a finite number for ' + value + '.');
  return n;
}
function splitEquation(raw) {
  const parts = String(raw ?? '').split(/\s*(<=|>=|≤|≥|<|>|=)\s*/);
  if (parts.length === 1) return { lhs: parts[0], rhs: '0' };
  if (parts.length !== 3 || !parts[0].trim() || !parts[2].trim())
    throw new Error('Enter one equation or inequality.');
  return { lhs: parts[0], op: parts[1], rhs: parts[2] };
}
function rhs(text) {
  const eq = splitEquation(text);
  return eq.op ? eq.rhs : eq.lhs;
}
function substituteVariable(text, from, to) {
  return text.replace(new RegExp('\\\\?\\b' + from + '\\b', 'g'), to);
}
export function curveExpressions(curve) {
  const kind = curve.kind,
    exp = String(curve.expression ?? '');
  if (kind === 'implicit') {
    const { lhs, rhs, op } = splitEquation(exp);
    return { implicit: compileExpression('(' + lhs + ')-(' + rhs + ')'), operator: op || '=' };
  }
  if (kind === 'parametric')
    return { x: compileExpression(rhs(curve.xExpression)), y: compileExpression(rhs(curve.yExpression)) };
  if (kind === 'function')
    return { x: compileExpression('t'), y: compileExpression(substituteVariable(rhs(exp), 'x', 't')) };
  if (kind === 'sideways')
    return { x: compileExpression(substituteVariable(rhs(exp), 'y', 't')), y: compileExpression('t') };
  if (kind === 'polar') {
    const value = substituteVariable(rhs(exp).replaceAll('θ', 'theta'), 'theta', 't');
    return { x: compileExpression('(' + value + ')*cos(t)'), y: compileExpression('(' + value + ')*sin(t)') };
  }
  throw new Error('Unknown curve type: ' + kind);
}
const finite = (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
const mix = (p, q, s) => ({ x: p.x + (q.x - p.x) * s, y: p.y + (q.y - p.y) * s, t: p.t + (q.t - p.t) * s });
function viewBounds(v = {}) {
  const box = { xmin: -5, xmax: 5, ymin: -5, ymax: 5, ...v };
  if (
    !['xmin', 'xmax', 'ymin', 'ymax'].every((k) => Number.isFinite(box[k])) ||
    box.xmax <= box.xmin ||
    box.ymax <= box.ymin
  )
    throw new Error('Axis limits must be finite and increasing.');
  return box;
}
function domainOf(c, v, opts) {
  const defaults =
    c.kind === 'sideways'
      ? [v.ymin, v.ymax]
      : c.kind === 'polar'
        ? [0, (c.angleUnit ?? opts.angleUnit) === 'deg' ? 360 : 2 * Math.PI]
        : c.kind === 'parametric'
          ? [-5, 5]
          : [v.xmin, v.xmax];
  return (c.domain ?? defaults).map((x) => scalarValue(x, opts.parameters, c.angleUnit ?? opts.angleUnit));
}
function paramEvaluator(c, opts) {
  const e = curveExpressions(c),
    vars = { ...opts.parameters },
    unit = c.angleUnit ?? opts.angleUnit ?? 'rad';
  for (const v of new Set([...e.x.variables, ...e.y.variables])) {
    if (v !== 't' && !Number.isFinite(vars[v]))
      throw new Error('Give the parameter ' + v + ' a finite value.');
  }
  return (t) => {
    vars.t = t;
    return { x: e.x.evaluate(vars, unit), y: e.y.evaluate(vars, unit), t };
  };
}
export function curvePoint(curve, t, options = {}) {
  if (curve.kind === 'implicit') return null;
  if (curve.kind === 'data') {
    const data = options.sampled ?? dataBranches(curve);
    for (const branch of data.branches) {
      const point = linearAt(branch, t);
      if (point) return point;
    }
    return data.isolated.find((p) => p.t === t) ?? null;
  }
  const p = paramEvaluator(curve, options)(t);
  return finite(p) ? p : null;
}
export function clipSegment(a, b, v) {
  let lo = 0,
    hi = 1;
  for (const [u, du, mini, maxi] of [
    [a.x, b.x - a.x, v.xmin, v.xmax],
    [a.y, b.y - a.y, v.ymin, v.ymax],
  ]) {
    if (du === 0) {
      if (u < mini || u > maxi) return null;
      continue;
    }
    const q = (mini - u) / du,
      r = (maxi - u) / du;
    lo = Math.max(lo, Math.min(q, r));
    hi = Math.min(hi, Math.max(q, r));
    if (lo > hi) return null;
  }
  return [lo === 0 ? a : mix(a, b, lo), hi === 1 ? b : mix(a, b, hi)];
}
function sampleParametric(curve, box, opts) {
  const at = paramEvaluator(curve, opts);
  const [start, end] = domainOf(curve, box, opts);
  if (start === end) {
    const p = at(start);
    return { branches: [], isolated: finite(p) ? [p] : [], warnings: [] };
  }
  const n = clamp(Math.round(opts.samples ?? curve.samples ?? 160) || 160, 16, 2048);
  const sx = box.xmax - box.xmin,
    sy = box.ymax - box.ymin;
  const tol = clamp(Number(opts.tolerance) || 0.0006, 0.00001, 0.03);
  const branches = [],
    warnings = [];
  let active = null,
    budget = 60000,
    exhausted = false;
  function add(a, b) {
    const pair = clipSegment(a, b, box);
    if (!pair) {
      active = null;
      return;
    }
    if (!active || Math.abs(active.at(-1).t - pair[0].t) > 1e-10 * Math.max(1, Math.abs(end - start))) {
      active = [pair[0]];
      branches.push(active);
    }
    active.push(pair[1]);
  }
  function segment(a, b, depth) {
    if (--budget < 0) {
      exhausted = true;
      active = null;
      return;
    }
    const mid = at((a.t + b.t) / 2);
    if (!finite(a) && !finite(b) && !finite(mid)) {
      active = null;
      return;
    }
    let err = Infinity;
    if (finite(a) && finite(b) && finite(mid)) {
      // Chord midpoint error also detects a jump on an otherwise straight line.
      err = Math.hypot((mid.x - (a.x + b.x) / 2) / sx, (mid.y - (a.y + b.y) / 2) / sy);
      if (
        err <= tol ||
        (((a.y > box.ymax && b.y > box.ymax && mid.y > box.ymax) ||
          (a.y < box.ymin && b.y < box.ymin && mid.y < box.ymin)) &&
          depth >= 2)
      ) {
        add(a, b);
        return;
      }
    }
    if (depth >= 10) {
      if (err <= tol * 4) add(a, b);
      else active = null;
      return;
    }
    segment(a, mid, depth + 1);
    segment(mid, b, depth + 1);
  }
  let prev = at(start);
  for (let i = 1; i <= n; i++) {
    const p = at(start + ((end - start) * i) / n);
    segment(prev, p, 0);
    prev = p;
  }
  if (exhausted) warnings.push('Sampling limit reached. Narrow the domain to resolve fine detail.');
  return { branches: branches.filter((b) => b.length > 1), isolated: [], warnings };
}

const zeroSets = new Map();
function zeroFactors(c) {
  const key = String(c.expression);
  if (zeroSets.has(key)) return zeroSets.get(key);
  const eq = splitEquation(key);
  const zero = (text) => /^\s*[+-]?0+(?:\.0*)?\s*$/.test(text);
  let factors;
  if (zero(eq.rhs) || zero(eq.lhs)) {
    const ast = parse(normalizeText(zero(eq.rhs) ? eq.lhs : eq.rhs));
    const power = (n) =>
      n.type === 'binary' && n.op === '^' && n.b.type === 'number' && Number.isInteger(+n.b.v) && +n.b.v > 0;
    // Polynomial factors have no holes in their real domains. In general,
    // factoring e.g. sqrt(x)*(y-1) would incorrectly extend y=1 to x<0.
    const poly = (n) =>
      n.type === 'number' ||
      n.type === 'variable' ||
      (n.type === 'negative' && poly(n.a)) ||
      (n.type === 'binary' &&
        ((['+', '-', '*'].includes(n.op) && poly(n.a) && poly(n.b)) || (power(n) && poly(n.a))));
    const terms = new Map();
    let entirePlane = false;
    function collect(n) {
      if (power(n)) collect(n.a);
      else if (n.type === 'negative') collect(n.a);
      else if (n.type === 'binary' && n.op === '*' && poly(n)) {
        collect(n.a);
        collect(n.b);
      } else if (n.type === 'number') {
        if (!Number(n.v)) entirePlane = true;
      } else terms.set(emit(n, 'deg', {}), compiled(n));
    }
    collect(ast);
    if (!entirePlane && terms.size && terms.size <= 12) factors = [...terms.values()];
  }
  factors ??= [curveExpressions(c).implicit];
  if (zeroSets.size >= 128) zeroSets.delete(zeroSets.keys().next().value);
  zeroSets.set(key, factors);
  return factors;
}
function implicitEvaluator(c, opts, override) {
  const factors = zeroFactors(c);
  const e = override ?? (factors.length === 1 ? factors[0] : curveExpressions(c).implicit),
    vars = { ...opts.parameters },
    unit = c.angleUnit ?? opts.angleUnit ?? 'rad';
  for (const v of e.variables)
    if (v !== 'x' && v !== 'y' && !Number.isFinite(vars[v]))
      throw new Error('Give the parameter ' + v + ' a finite value.');
  return (x, y) => {
    vars.x = x;
    vars.y = y;
    return e.evaluate(vars, unit);
  };
}
function interpolateRoot(a, b, fa, fb, f) {
  if (fa === 0) return { x: a.x, y: a.y };
  if (fb === 0) return { x: b.x, y: b.y };
  let lo = 0,
    hi = 1,
    value,
    point;
  const scale = Math.max(Math.abs(fa), Math.abs(fb), Number.MIN_VALUE);
  for (let i = 0; i < 27; i++) {
    const t = (lo + hi) / 2;
    point = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    value = f(point.x, point.y);
    if (!Number.isFinite(value)) return null;
    if (Math.abs(value) <= scale * 1e-9) return point;
    if (value < 0 === fa < 0) lo = t;
    else hi = t;
  }
  // Opposite signs at a pole have no zero between them.
  return Math.abs(value) < scale * 0.02 ? point : null;
}
function onLevel(f, point, h, lockX = false) {
  const p = { ...point };
  for (let i = 0; i < 12; i++) {
    const z = f(p.x, p.y);
    if (z === 0) break;
    const gx = lockX ? 0 : (f(p.x + h, p.y) - f(p.x - h, p.y)) / (2 * h);
    const gy = (f(p.x, p.y + h) - f(p.x, p.y - h)) / (2 * h),
      g = gx * gx + gy * gy;
    if (!Number.isFinite(z) || !g || !Number.isFinite(g)) break;
    const dx = (z * gx) / g,
      dy = (z * gy) / g;
    if (!Number.isFinite(dx + dy) || Math.hypot(dx, dy) > h * 1e5) break;
    p.x -= dx;
    p.y -= dy;
    if (Math.hypot(dx, dy) < h * 1e-4) break;
  }
  return p;
}
function stitchSegments(segments, box, nx, ny) {
  const nodes = new Map(),
    edges = [];
  function endpoint(p) {
    const key =
      Math.round(((p.x - box.xmin) / (box.xmax - box.xmin)) * nx * 1e6) +
      ',' +
      Math.round(((p.y - box.ymin) / (box.ymax - box.ymin)) * ny * 1e6);
    if (!nodes.has(key)) nodes.set(key, { ...p, adj: [] });
    return nodes.get(key);
  }
  for (const [p, q] of segments) {
    const a = endpoint(p),
      b = endpoint(q);
    if (a === b) continue;
    const edge = { a, b, used: false };
    edges.push(edge);
    a.adj.push(edge);
    b.adj.push(edge);
  }
  const paths = [];
  function trace(start, first) {
    let node = start,
      edge = first,
      arc = 0;
    const branch = [{ x: node.x, y: node.y, t: 0 }];
    while (edge && !edge.used) {
      edge.used = true;
      const next = edge.a === node ? edge.b : edge.a;
      const dx = next.x - node.x,
        dy = next.y - node.y;
      arc += Math.hypot(dx, dy);
      branch.push({ x: next.x, y: next.y, t: arc });
      if (next === start) break;
      const remaining = next.adj.filter((e) => !e.used);
      let best = -Infinity;
      edge = null;
      for (const e of remaining) {
        const v = e.a === next ? e.b : e.a;
        const score = (dx * (v.x - next.x) + dy * (v.y - next.y)) / (dist(v, next) || 1);
        if (score > best) {
          best = score;
          edge = e;
        }
      }
      node = next;
    }
    if (arc > 0) paths.push(branch);
  }
  for (const node of nodes.values()) if (node.adj.length === 1 && !node.adj[0].used) trace(node, node.adj[0]);
  for (const edge of edges) if (!edge.used) trace(edge.a, edge);
  return paths;
}
function criticalNear(f, seed, dx, dy) {
  const hx = dx * 0.002,
    hy = dy * 0.002;
  let x = seed.x,
    y = seed.y,
    det,
    xx,
    yy;
  for (let i = 0; i < 24; i++) {
    const z = f(x, y),
      r = f(x + hx, y),
      l = f(x - hx, y),
      u = f(x, y + hy),
      d = f(x, y - hy);
    const gx = (8 * (r - l) - (f(x + 2 * hx, y) - f(x - 2 * hx, y))) / (12 * hx);
    const gy = (8 * (u - d) - (f(x, y + 2 * hy) - f(x, y - 2 * hy))) / (12 * hy);
    xx = (r + l - 2 * z) / hx ** 2;
    yy = (u + d - 2 * z) / hy ** 2;
    const xy =
      (f(x + hx, y + hy) - f(x + hx, y - hy) - f(x - hx, y + hy) + f(x - hx, y - hy)) / (4 * hx * hy);
    det = xx * yy - xy ** 2;
    const gradientLimit =
      1e-12 *
      Math.max(Math.abs(xx * dx), Math.abs(yy * dy), Math.abs(xy) * Math.max(dx, dy), Number.MIN_VALUE);
    if (Math.hypot(gx, gy) < gradientLimit) return { x, y, value: z, det, xx, yy };
    if (
      !Number.isFinite(det) ||
      Math.abs(det) < Number.EPSILON * (Math.abs(xx * yy) + xy ** 2 + Number.MIN_VALUE)
    )
      return null;
    const ax = (yy * gx - xy * gy) / det,
      ay = (xx * gy - xy * gx) / det;
    x -= ax;
    y -= ay;
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      Math.abs(x - seed.x) > dx * 1.6 ||
      Math.abs(y - seed.y) > dy * 1.6
    )
      return null;
    if (Math.abs(ax / dx) + Math.abs(ay / dy) < 1e-6) return { x, y, value: f(x, y), det, xx, yy };
  }
  return null;
}
function sampleImplicit(c, box, opts, expr) {
  const f = implicitEvaluator(c, opts, expr);
  // An odd subdivision count keeps symmetric axes inside cells. Edge roots
  // are cached so two adjacent cells share exactly the same crossing.
  const res = clamp(Math.round(opts.resolution ?? Math.sqrt(1 / (opts.tolerance || 0.00016))) || 79, 24, 220);
  const nx = res | 1,
    ny = res | 1,
    cols = nx + 1,
    dx = (box.xmax - box.xmin) / nx,
    dy = (box.ymax - box.ymin) / ny;
  const values = new Float64Array(cols * (ny + 1)),
    edgeCache = new Map(),
    segments = [],
    isolated = [],
    extra = [];
  const warnings = new Set(['Implicit branches are numerically traced within the current axis limits.']);
  const coords = (k) => ({ x: box.xmin + (k % cols) * dx, y: box.ymin + Math.floor(k / cols) * dy });
  let nonzero = false;
  for (let j = 0, k = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++, k++) {
      const p = coords(k);
      values[k] = f(p.x, p.y);
      if (Number.isFinite(values[k]) && values[k] !== 0) nonzero = true;
    }
  if (!nonzero)
    return {
      branches: [],
      isolated: [],
      warnings: ['The equation has no resolved one-dimensional curve in this window.'],
    };
  function crossing(a, b) {
    const key = Math.min(a, b) * 2 + (Math.abs(a - b) > 1 ? 1 : 0);
    if (!edgeCache.has(key))
      edgeCache.set(key, interpolateRoot(coords(a), coords(b), values[a], values[b], f));
    return edgeCache.get(key);
  }
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * cols + i,
        ids = [k, k + 1, k + 1 + cols, k + cols],
        sign = ids.map((n) => values[n] < 0);
      if (!ids.every((n) => Number.isFinite(values[n]))) continue;
      const points = [];
      for (let side = 0; side < 4; side++)
        if (sign[side] !== sign[(side + 1) % 4]) {
          const p = crossing(ids[side], ids[(side + 1) % 4]);
          if (p) points.push(p);
        }
      if (points.length === 2) segments.push(points);
      if (points.length === 4) {
        const seed = { x: box.xmin + (i + 0.5) * dx, y: box.ymin + (j + 0.5) * dy },
          center = f(seed.x, seed.y);
        const crit = criticalNear(f, seed, dx, dy),
          scale = Math.max(...ids.map((n) => Math.abs(values[n])));
        if (
          crit &&
          crit.det < 0 &&
          Math.abs(crit.value) <= scale * 1e-8 &&
          Math.abs(crit.x - seed.x) <= dx / 2 &&
          Math.abs(crit.y - seed.y) <= dy / 2
        ) {
          for (const p of points) segments.push([p, crit]);
        } else if (center < 0 === sign[0]) segments.push([points[0], points[1]], [points[2], points[3]]);
        else segments.push([points[0], points[3]], [points[1], points[2]]);
      }
    }
  // In a nodal cell two arcs can enter and leave through the same side.
  // Ordinary marching squares cannot see those two roots from its corner
  // signs. Find stationary zeros independently and reconnect their incident
  // arcs through the singular point before stitching the full branches.
  const singular = [];
  const gradX = (k) => values[k + 1] - values[k - 1],
    gradY = (k) => values[k + cols] - values[k - cols];
  for (let j = 1; j < ny - 1; j++)
    for (let i = 1; i < nx - 1; i++) {
      const k = j * cols + i,
        corners = [k, k + 1, k + cols, k + cols + 1];
      const xs = corners.map(gradX),
        ys = corners.map(gradY);
      function missesZero(s, deriv, step) {
        if (Math.min(...s) <= 0 && Math.max(...s) >= 0) return false;
        // At a cusp a first derivative can touch zero without changing sign.
        if (i <= 1 || i >= nx - 2 || j <= 1 || j >= ny - 2) return true;
        const spread = Math.max(...corners.map((n) => Math.abs(deriv(n + step) - deriv(n - step))));
        return Math.min(...s.map(Math.abs)) > spread;
      }
      if (missesZero(xs, gradX, 1) || missesZero(ys, gradY, cols)) continue;
      const seed = { x: box.xmin + (i + 0.5) * dx, y: box.ymin + (j + 0.5) * dy };
      const p = criticalNear(f, seed, dx, dy);
      if (!p || singular.some((q) => Math.abs(q.x - p.x) < dx * 0.1 && Math.abs(q.y - p.y) < dy * 0.1))
        continue;
      const scale = Math.max(...corners.map((n) => Math.abs(values[n])));
      if (Math.abs(p.value) > scale * 1e-8 || p.det > 1e-6 * (p.xx * p.xx + p.yy * p.yy)) continue;
      singular.push(p);
    }
  for (const p of singular) {
    const reach = Math.abs(p.det) < 0.005 * (p.xx * p.xx + p.yy * p.yy) ? 4 : 1.6;
    const patch = {
      xmin: p.x - dx * reach,
      xmax: p.x + dx * reach,
      ymin: p.y - dy * reach,
      ymax: p.y + dy * reach,
    };
    const outside = [];
    function spoke(end) {
      let prev = p;
      for (let j = 1; j <= 8; j++) {
        const q = j === 8 ? end : onLevel(f, mix(p, end, j / 8), Math.min(dx, dy) * 1e-3);
        outside.push([prev, q]);
        prev = q;
      }
    }
    for (const [a, b] of segments) {
      const cut = clipSegment({ ...a, t: 0 }, { ...b, t: 1 }, patch);
      if (!cut) {
        outside.push([a, b]);
        continue;
      }
      if (cut[0].t > 0) {
        outside.push([a, cut[0]]);
        spoke(cut[0]);
      }
      if (cut[1].t < 1) {
        spoke(cut[1]);
        outside.push([cut[1], b]);
      }
    }
    segments.length = 0;
    for (const edge of outside) segments.push(edge);
  }
  const examined = [];
  for (let j = 1; j < ny; j++)
    for (let i = 1; i < nx; i++) {
      const k = j * cols + i,
        z = Math.abs(values[k]);
      if (!Number.isFinite(z)) continue;
      const adjacent = [-cols - 1, -cols, -cols + 1, -1, 1, cols - 1, cols, cols + 1];
      if (!adjacent.every((off) => z <= Math.abs(values[k + off]))) continue;
      const p = criticalNear(f, coords(k), dx, dy);
      if (
        !p ||
        p.det <= 0 ||
        examined.some((q) => Math.abs(q.x - p.x) < dx * 0.05 && Math.abs(q.y - p.y) < dy * 0.05)
      )
        continue;
      examined.push(p);
      const scale = Math.max(Math.abs(p.xx * dx * dx), Math.abs(p.yy * dy * dy), Number.MIN_VALUE);
      if (Math.abs(p.value) < scale * 1e-9) {
        isolated.push({ x: p.x, y: p.y });
        continue;
      }
      // A tiny oval may fit entirely inside a cell: test radial brackets around
      // an interior extremum where the lattice has a uniform exterior sign.
      const ci = clamp(Math.floor((p.x - box.xmin) / dx), 0, nx - 1),
        cj = clamp(Math.floor((p.y - box.ymin) / dy), 0, ny - 1),
        cell = cj * cols + ci;
      if (![cell, cell + 1, cell + cols, cell + cols + 1].every((n) => values[n] < 0 !== p.value < 0))
        continue;
      const loop = [];
      for (let a = 0; a < 48; a++) {
        const angle = (2 * Math.PI * a) / 48,
          q = { x: p.x + dx * Math.cos(angle) * 2, y: p.y + dy * Math.sin(angle) * 2 },
          v = f(q.x, q.y);
        if (!Number.isFinite(v) || v < 0 === p.value < 0) break;
        const root = interpolateRoot(p, q, p.value, v, f);
        if (!root) break;
        loop.push(root);
      }
      if (loop.length === 48) {
        loop.push({ ...loop[0] });
        let length = 0;
        for (let k = 0; k < loop.length; k++) {
          if (k) length += dist(loop[k - 1], loop[k]);
          loop[k].t = length;
        }
        extra.push(loop);
      }
    }
  const branches = stitchSegments(segments, box, nx, ny).concat(extra);
  if (!branches.length && !isolated.length)
    warnings.add('No component resolved. Try another window or a finer tolerance.');
  return { branches, isolated, warnings: [...warnings] };
}
function dataBranches(curve) {
  const segments = [];
  let current = [];
  for (const p of curve.points || []) {
    if (finite(p)) current.push({ x: p.x, y: p.y, t: 0 });
    else if (current.length) {
      segments.push(current);
      current = [];
    }
  }
  if (current.length) segments.push(current);
  let offset = 0;
  const branches = [],
    isolated = [];
  for (const ps of segments) {
    ps.forEach((p, i) => (p.t = offset + i));
    offset += ps.length + 1;
    if (ps.length === 1) {
      isolated.push(ps[0]);
      continue;
    }
    const mode = curve.interpolation;
    if (mode === 'step') {
      const step = [ps[0]];
      for (let i = 1; i < ps.length; i++) step.push({ x: ps[i].x, y: ps[i - 1].y, t: ps[i].t - 0.5 }, ps[i]);
      branches.push(step);
    } else if (mode === 'smooth') {
      branches.push(
        ps.map((p, i) =>
          i === 0 || i === ps.length - 1
            ? p
            : { x: p.x, y: (ps[i - 1].y + 2 * p.y + ps[i + 1].y) / 4, t: p.t },
        ),
      );
    } else if (mode === 'spline') {
      const branch = [ps[0]];
      for (let i = 0; i + 1 < ps.length; i++) {
        const [a, b, c, d] = [ps[Math.max(0, i - 1)], ps[i], ps[i + 1], ps[Math.min(i + 2, ps.length - 1)]];
        for (let j = 1; j <= 12; j++) {
          const s = j / 12,
            p = { t: b.t + s };
          for (const key of ['x', 'y'])
            p[key] =
              0.5 *
              (2 * b[key] +
                (-a[key] + c[key]) * s +
                (2 * a[key] - 5 * b[key] + 4 * c[key] - d[key]) * s * s +
                (-a[key] + 3 * b[key] - 3 * c[key] + d[key]) * s * s * s);
          branch.push(p);
        }
      }
      branches.push(branch);
    } else branches.push(ps);
  }
  return { branches, isolated, warnings: [] };
}
export function sampleCurve(curve, viewport, options = {}) {
  const box = viewBounds(viewport);
  if (curve.kind === 'data') return dataBranches(curve);
  if (curve.kind !== 'implicit') return sampleParametric(curve, box, options);
  const factors = zeroFactors(curve);
  if (factors.length === 1) return sampleImplicit(curve, box, options, factors[0]);
  const branches = [],
    isolated = [],
    factorIndices = [],
    warnings = new Set();
  for (const [i, expression] of factors.entries()) {
    const result = sampleImplicit(curve, box, options, expression);
    for (const branch of result.branches) {
      branches.push(branch);
      factorIndices.push(i);
    }
    for (const point of result.isolated)
      if (!isolated.some((q) => dist(point, q) < 1e-9)) isolated.push(point);
    for (const message of result.warnings) warnings.add(message);
  }
  return { branches, isolated, factorIndices, warnings: [...warnings] };
}

function unit(x, y) {
  const n = Math.hypot(x, y);
  return n && Number.isFinite(n) ? { x: x / n, y: y / n } : null;
}
function frame(point, direction, singular = false) {
  return direction ? { point, direction, normal: { x: -direction.y, y: direction.x }, singular } : null;
}
function golden(fn, a, b, maximize = false) {
  if (a > b) [a, b] = [b, a];
  const r = (Math.sqrt(5) - 1) / 2;
  let x1 = b - r * (b - a),
    x2 = a + r * (b - a),
    f1 = fn(x1),
    f2 = fn(x2);
  for (let i = 0; i < 45; i++) {
    if (maximize ? f1 > f2 : f1 < f2) {
      b = x2;
      x2 = x1;
      f2 = f1;
      x1 = b - r * (b - a);
      f1 = fn(x1);
    } else {
      a = x1;
      x1 = x2;
      f1 = f2;
      x2 = a + r * (b - a);
      f2 = fn(x2);
    }
  }
  return f1 * (maximize ? -1 : 1) < f2 * (maximize ? -1 : 1) ? x1 : x2;
}
function linearAt(branch, t) {
  if (!branch?.length || !Number.isFinite(t) || (t - branch[0].t) * (t - branch.at(-1).t) > 0) return null;
  let lo = 0,
    hi = branch.length - 1;
  const increasing = branch[hi].t >= branch[0].t;
  while (hi - lo > 1) {
    const i = (hi + lo) >> 1;
    if (increasing ? branch[i].t < t : branch[i].t > t) lo = i;
    else hi = i;
  }
  const a = branch[lo],
    b = branch[hi];
  return { ...mix(a, b, b.t === a.t ? 0 : (t - a.t) / (b.t - a.t)), segment: lo };
}
function atEvaluator(curve, options, branch) {
  if (curve.kind === 'data') return (t) => linearAt(branch, t);
  if (curve.kind !== 'implicit') return paramEvaluator(curve, options);
  const f = implicitEvaluator(curve, options);
  return (t) => {
    const p = linearAt(branch, t);
    if (!p) return null;
    return onLevel(f, p, 1e-6 * Math.max(1, Math.abs(p.x), Math.abs(p.y)));
  };
}
function projectSegment(p, a, b, sx, sy) {
  const x = (b.x - a.x) * sx,
    y = (b.y - a.y) * sy,
    d = x * x + y * y;
  const u = d ? clamp(((p.x - a.x) * sx * x + (p.y - a.y) * sy * y) / d, 0, 1) : 0;
  const q = mix(a, b, u);
  return { ...q, distance: Math.hypot((p.x - q.x) * sx, (p.y - q.y) * sy) };
}
export function nearestOnBranches(branches, point, scales = { x: 1, y: 1 }) {
  const sx = Math.abs(scales.x) || 1,
    sy = Math.abs(scales.y) || 1,
    out = [];
  branches.forEach((path, branch) => {
    const candidates = [];
    for (let i = 1; i < path.length; i++)
      candidates.push({ ...projectSegment(point, path[i - 1], path[i], sx, sy), branch, segment: i - 1 });
    for (let i = 0; i < candidates.length; i++) {
      const q = candidates[i];
      if (
        q.distance > (candidates[i - 1]?.distance ?? Infinity) + 1e-13 ||
        q.distance > (candidates[i + 1]?.distance ?? Infinity) + 1e-13
      )
        continue;
      const prev = out.at(-1);
      if (prev?.branch === branch && Math.abs(prev.t - q.t) < 1e-9) continue;
      out.push(q);
    }
  });
  return out.sort((a, b) => a.distance - b.distance);
}
function segmentDirection(path, point) {
  if (!path?.length) return null;
  const j = clamp(Math.floor(point.segment ?? 0), 0, path.length - 2),
    a = path[j],
    b = path[j + 1];
  return unit(b.x - a.x, b.y - a.y);
}
export function tangentAt(curve, t, options = {}) {
  if (curve.kind === 'implicit') return null;
  if (curve.kind === 'data') {
    const branch = (options.sampled ?? dataBranches(curve)).branches[options.branch ?? 0],
      point = linearAt(branch, t);
    return point ? frame(point, segmentDirection(branch, point)) : null;
  }
  const at = paramEvaluator(curve, options),
    p = at(t);
  if (!finite(p)) return null;
  const h = 1e-4 * Math.max(1, Math.abs(t));
  const a = at(t - h),
    b = at(t + h),
    l = at(t - h / 2),
    r = at(t + h / 2);
  if (!finite(l) || !finite(r)) {
    const q = finite(l) ? l : r;
    if (!finite(q)) return null;
    const sign = finite(l) ? -1 : 1;
    return frame(p, unit(sign * (q.x - p.x), sign * (q.y - p.y)));
  }
  const left = unit(p.x - l.x, p.y - l.y),
    right = unit(r.x - p.x, r.y - p.y);
  if (!left || !right) return null;
  const cos = left.x * right.x + left.y * right.y;
  if (Math.abs(cos) < 0.985) return null; // A corner has no single two-sided tangent.
  if (cos < 0) {
    // A cusp can reverse direction while retaining the same tangent line.
    return frame(p, unit(right.x - left.x, right.y - left.y), true);
  }
  return frame(
    p,
    finite(a) && finite(b) ? unit(8 * (r.x - l.x) - (b.x - a.x), 8 * (r.y - l.y) - (b.y - a.y)) : right,
  );
}
export function frameAt(curve, point, options = {}) {
  if (!finite(point)) return null;
  if (curve.kind !== 'implicit') {
    const value = tangentAt(curve, point.t, { ...options, branch: point.branch ?? 0 });
    return value ? { ...value, point } : null;
  }
  const factor = options.sampled?.factorIndices?.[point.branch];
  const f = implicitEvaluator(curve, options, zeroFactors(curve)[factor]),
    { x, y } = point;
  const h = 1e-5 * Math.max(1, Math.abs(x), Math.abs(y));
  const l = f(x - h, y),
    r = f(x + h, y),
    u = f(x, y + h),
    d = f(x, y - h),
    z = f(x, y);
  const gx = (r - l) / (2 * h),
    gy = (u - d) / (2 * h),
    second = Math.max(Math.abs(r + l - 2 * z), Math.abs(u + d - 2 * z)) / h;
  if (Math.hypot(gx, gy) > 8 * second && Number.isFinite(gx + gy)) return frame(point, unit(-gy, gx));
  const sampled = segmentDirection(options.sampled?.branches?.[point.branch], point);
  const xx = (r + l - 2 * z) / (h * h),
    yy = (u + d - 2 * z) / (h * h);
  const xy = (f(x + h, y + h) - f(x + h, y - h) - f(x - h, y + h) + f(x - h, y - h)) / (4 * h * h);
  const scale = Math.max(Math.abs(xx), Math.abs(yy), Math.abs(xy));
  const discriminant = xy * xy - xx * yy;
  if (!scale || discriminant < -1e-5 * scale ** 2) return null; // isolated point
  const rad = Math.abs(discriminant) < 1e-5 * scale ** 2 ? 0 : Math.sqrt(Math.max(0, discriminant));
  let dirs;
  if (Math.abs(yy) > Math.abs(xx) && yy !== 0) dirs = [unit(yy, -xy + rad), unit(yy, -xy - rad)];
  else if (xx !== 0) dirs = [unit(-xy + rad, xx), unit(-xy - rad, xx)];
  else
    dirs = [
      { x: 1, y: 0 },
      { x: 0, y: 1 },
    ];
  if (rad && !sampled) return null; // multiple tangent directions require a selected branch
  if (sampled)
    dirs.sort(
      (a, b) => Math.abs(b.x * sampled.x + b.y * sampled.y) - Math.abs(a.x * sampled.x + a.y * sampled.y),
    );
  return frame(point, dirs[0], true);
}
export function resolveAnchor(curve, anchor, viewport, options = {}) {
  const box = viewBounds(viewport);
  const sampled = options.sampled ?? sampleCurve(curve, box, options),
    branches = sampled.branches;
  const mode = anchor.mode ?? 'nearest',
    value = anchor.value ?? anchor.t;
  const refine = (p) =>
    p && curve.kind === 'implicit'
      ? onLevel(
          implicitEvaluator(curve, options, zeroFactors(curve)[sampled.factorIndices?.[p.branch]]),
          p,
          Math.min(box.xmax - box.xmin, box.ymax - box.ymin) * 1e-6,
          mode === 'x',
        )
      : p;
  if (mode === 'parameter' || mode === 't') {
    const t = scalarValue(value, options.parameters, curve.angleUnit ?? options.angleUnit);
    for (let i = 0; i < branches.length; i++) {
      const span = linearAt(branches[i], t);
      if (!span || (curve.kind === 'implicit' && anchor.branch != null && anchor.branch !== i)) continue;
      const p = atEvaluator(curve, options, branches[i])(t);
      if (finite(p)) return refine({ ...span, ...p, branch: i });
    }
    return null;
  }
  const index = anchor.branch ?? 0,
    path = branches[index];
  if (mode === 'arc' || mode === 'arcFraction') {
    if (!path) return null;
    const lens = path.slice(1).map((p, i) => dist(p, path[i])),
      total = lens.reduce((x, y) => x + y, 0);
    let left = scalarValue(value, options.parameters) * (mode === 'arcFraction' ? total : 1);
    if (left < 0 || left > total + 1e-10) return null;
    for (let i = 0; i < lens.length; i++)
      if (left <= lens[i] + 1e-10) {
        const q = mix(path[i], path[i + 1], lens[i] ? clamp(left / lens[i], 0, 1) : 0);
        const real = atEvaluator(curve, options, path)(q.t);
        return refine({ ...(finite(real) ? real : q), branch: index, segment: i });
      } else left -= lens[i];
    return null;
  }
  if (mode === 'x') {
    const x = scalarValue(value ?? anchor.x, options.parameters),
      out = [];
    for (let j = 0; j < branches.length; j++) {
      if (anchor.branch != null && j !== anchor.branch) continue;
      const b = branches[j],
        at = atEvaluator(curve, options, b);
      for (let i = 1; i < b.length; i++)
        if ((b[i - 1].x - x) * (b[i].x - x) <= 0) {
          const t = bisect((t) => at(t).x - x, b[i - 1].t, b[i].t);
          if (t != null) out.push({ ...at(t), branch: j, segment: i - 1 });
        }
    }
    out.sort(
      (p, q) =>
        Math.abs(p.t - (anchor.t ?? p.t)) - Math.abs(q.t - (anchor.t ?? q.t)) ||
        Math.abs(p.y - (anchor.y ?? p.y)) - Math.abs(q.y - (anchor.y ?? q.y)),
    );
    return refine(out[0] ?? null);
  }
  if (!Number.isFinite(anchor.x) || !Number.isFinite(anchor.y)) return null;
  const near = nearestOnBranches(branches, anchor, options.scales);
  const candidates = anchor.branch != null ? near.filter((p) => p.branch === anchor.branch) : near;
  const q = candidates[0];
  if (!q) return sampled.isolated.find((p) => dist(p, anchor) < 1e-8) ?? null;
  // A self-crossing belongs to one polyline but two local parameter intervals.
  const eps = Math.max(box.xmax - box.xmin, box.ymax - box.ymin) * 0.0001;
  const tied = candidates.filter((p) => p.distance <= q.distance + eps);
  if (anchor.t != null) tied.sort((a, b) => Math.abs(a.t - anchor.t) - Math.abs(b.t - anchor.t));
  const p = tied[0],
    b = branches[p.branch],
    at = atEvaluator(curve, options, b);
  const [a, z] = [b[p.segment], b[p.segment + 1]],
    sx = options.scales?.x ?? 1,
    sy = options.scales?.y ?? 1;
  const score = (t) => {
    const v = at(t);
    return Math.hypot((v.x - anchor.x) * sx, (v.y - anchor.y) * sy);
  };
  const t = golden(score, a.t, z.t);
  const best = [p.t, t, a.t, z.t].sort((u, v) => score(u) - score(v))[0];
  return refine({ ...p, ...at(best) });
}
function bisect(fn, a, b) {
  let fa = fn(a),
    fb = fn(b);
  if (fa === 0) return a;
  if (fb === 0) return b;
  if (!Number.isFinite(fa) || !Number.isFinite(fb) || Math.sign(fa) === Math.sign(fb)) return null;
  for (let i = 0; i < 44; i++) {
    const m = (a + b) / 2,
      v = fn(m);
    if (!Number.isFinite(v)) return null;
    if (v === 0) return m;
    if (Math.sign(v) === Math.sign(fa)) {
      a = m;
      fa = v;
    } else {
      b = m;
      fb = v;
    }
  }
  return (a + b) / 2;
}
function appendDistinct(list, p, eps) {
  if (!list.some((q) => q.branch === p.branch && Math.abs(q.t - p.t) < eps && q.axis === p.axis))
    list.push(p);
}
export function curveFeatures(curve, viewport, options = {}) {
  const sampled = options.sampled ?? sampleCurve(curve, viewport, options);
  const roots = [],
    extrema = [];
  sampled.branches.forEach((path, branch) => {
    const at = atEvaluator(curve, options, path),
      eps = 1e-7 * Math.max(1, Math.abs(path.at(-1).t - path[0].t));
    const y = (t) => at(t).y;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i];
      if (a.y * b.y <= 0 && (a.y !== 0 || b.y !== 0)) {
        const t = bisect(y, a.t, b.t);
        if (t != null) appendDistinct(roots, { ...at(t), branch, segment: i - 1, kind: 'root' }, eps);
      }
      if (i === path.length - 1) continue;
      const c = path[i + 1];
      for (const axis of ['x', 'y']) {
        const first = b[axis] - a[axis],
          second = c[axis] - b[axis];
        if (first * second > 0 || (first === 0 && second === 0)) continue;
        const max = b[axis] >= a[axis] && b[axis] >= c[axis];
        if (!max && !(b[axis] <= a[axis] && b[axis] <= c[axis])) continue;
        const t = golden((t) => at(t)[axis], a.t, c.t, max);
        const p = {
          ...at(t),
          branch,
          segment: t <= b.t ? i - 1 : i,
          axis,
          kind: max ? 'maximum' : 'minimum',
        };
        appendDistinct(extrema, p, eps);
        if (axis === 'y' && Math.abs(p.y) < 1e-10 * Math.max(1, viewport.ymax - viewport.ymin))
          appendDistinct(roots, { ...p, axis: undefined, kind: 'root' }, eps);
      }
    }
  });
  return { roots, extrema };
}

function residualOf(curve, options) {
  if (curve.kind === 'implicit') {
    const f = implicitEvaluator(curve, options);
    return (p) => f(p.x, p.y);
  }
  if (curve.kind === 'function' || curve.kind === 'sideways') {
    const at = paramEvaluator(curve, options);
    return curve.kind === 'function' ? (p) => p.y - at(p.x).y : (p) => p.x - at(p.y).x;
  }
  return null;
}
export function curveIntersections(curveA, curveB, viewport, options = {}) {
  const box = viewBounds(viewport),
    span = Math.max(box.xmax - box.xmin, box.ymax - box.ymin);
  const description = (c) => [
    c.kind,
    c.expression,
    c.xExpression,
    c.yExpression,
    c.domain,
    c.points,
    c.angleUnit,
    c.interpolation,
  ];
  if (curveA === curveB || JSON.stringify(description(curveA)) === JSON.stringify(description(curveB)))
    return [];
  const eps = span * 1e-7,
    close = span * 0.0015;
  const A = options.sampledA ?? sampleCurve(curveA, box, options),
    B = options.sampledB ?? sampleCurve(curveB, box, options);
  const out = [];
  function append(p) {
    if (
      finite(p) &&
      p.x >= box.xmin - eps &&
      p.x <= box.xmax + eps &&
      p.y >= box.ymin - eps &&
      p.y <= box.ymax + eps &&
      !out.some((q) => dist(q, p) <= eps * 4 && q.branch === p.branch && q.otherBranch === p.otherBranch)
    )
      out.push(p);
  }
  // For graphs and level sets use the signed residual along the other curve.
  // Extrema of |residual| detect tangencies which do not change sign.
  function residualHits(src, srcSample, target, targetSample, swapped) {
    const equation = residualOf(target, options);
    if (!equation) return;
    srcSample.branches.forEach((path, branch) => {
      const at = atEvaluator(src, options, path),
        residual = (t) => equation(at(t)),
        vals = path.map(equation);
      if (vals.every((x) => Math.abs(x) < 1e-14)) return; // coincident arc
      function found(t) {
        if (t == null) return;
        const p = at(t);
        if (!finite(p)) return;
        const q = nearestOnBranches(targetSample.branches, p)[0];
        if (!q || q.distance > close * 4) return;
        if (target.kind === 'function' || target.kind === 'sideways') {
          const param = target.kind === 'function' ? p.x : p.y,
            exact = curvePoint(target, param, options);
          if (!finite(exact) || dist(exact, p) > eps) return;
          q.t = param;
        } else {
          const f = implicitEvaluator(target, options),
            d = span * 1e-6;
          const gradient =
            Math.hypot(f(p.x + d, p.y) - f(p.x - d, p.y), f(p.x, p.y + d) - f(p.x, p.y - d)) / (2 * d);
          if (Math.abs(equation(p)) > eps * Math.max(gradient, Number.MIN_VALUE)) return;
        }
        append(
          swapped
            ? { ...p, t: q.t, otherT: t, branch: q.branch, otherBranch: branch }
            : { ...p, t, otherT: q.t, branch, otherBranch: q.branch },
        );
      }
      for (let j = 0; j < path.length; j++) {
        if (Math.abs(vals[j]) <= 1e-14) found(path[j].t);
        if (j && vals[j - 1] * vals[j] < 0) found(bisect(residual, path[j - 1].t, path[j].t));
        if (
          j &&
          j + 1 < path.length &&
          Math.abs(vals[j]) < Math.abs(vals[j - 1]) &&
          Math.abs(vals[j]) <= Math.abs(vals[j + 1])
        )
          found(golden((t) => Math.abs(residual(t)), path[j - 1].t, path[j + 1].t));
      }
    });
  }
  residualHits(curveA, A, curveB, B, false);
  if (curveA.kind === 'implicit' || !residualOf(curveB, options)) residualHits(curveB, B, curveA, A, true);
  if (!residualOf(curveA, options) && !residualOf(curveB, options)) {
    const buckets = new Map(),
      n = 48,
      cellX = (box.xmax - box.xmin) / n,
      cellY = (box.ymax - box.ymin) / n;
    function visit(a, b, action) {
      const index = (p, min, h) => clamp(Math.floor((p - min) / h), 0, n - 1);
      const l = index(Math.min(a.x, b.x) - close, box.xmin, cellX),
        r = index(Math.max(a.x, b.x) + close, box.xmin, cellX),
        d = index(Math.min(a.y, b.y) - close, box.ymin, cellY),
        u = index(Math.max(a.y, b.y) + close, box.ymin, cellY);
      for (let y = d; y <= u; y++) for (let x = l; x <= r; x++) action(y * n + x);
    }
    B.branches.forEach((path, j) => {
      for (let i = 1; i < path.length; i++) {
        const segment = { a: path[i - 1], b: path[i], j };
        visit(segment.a, segment.b, (key) => {
          if (!buckets.has(key)) buckets.set(key, []);
          buckets.get(key).push(segment);
        });
      }
    });
    A.branches.forEach((path, branch) => {
      const at = atEvaluator(curveA, options, path);
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1],
          b = path[i],
          set = new Set();
        visit(a, b, (key) => {
          for (const s of buckets.get(key) || []) set.add(s);
        });
        for (const s of set) {
          const ax = b.x - a.x,
            ay = b.y - a.y,
            bx = s.b.x - s.a.x,
            by = s.b.y - s.a.y,
            cx = s.a.x - a.x,
            cy = s.a.y - a.y;
          const det = ax * by - ay * bx;
          const u = (cx * by - cy * bx) / det,
            v = (cx * ay - cy * ax) / det;
          const bt = atEvaluator(curveB, options, B.branches[s.j]);
          if (!(u >= -1e-6 && u <= 1.000001 && v >= -1e-6 && v <= 1.000001)) {
            // Grazing curves may have disjoint polygonal chords. Minimize
            // their true distance on both short parameter intervals.
            const gap = Math.min(
              projectSegment(a, s.a, s.b, 1, 1).distance,
              projectSegment(b, s.a, s.b, 1, 1).distance,
              projectSegment(s.a, a, b, 1, 1).distance,
              projectSegment(s.b, a, b, 1, 1).distance,
            );
            if (gap > close || (curveA.kind === 'data' && curveB.kind === 'data')) continue;
            const bestK = (p) => golden((k) => dist(p, bt(k)), s.a.t, s.b.t);
            const separation = (t) => {
              const p = at(t);
              return dist(p, bt(bestK(p)));
            };
            const t = golden(separation, a.t, b.t),
              p = at(t),
              k = bestK(p);
            const tol = span * 1e-10;
            if (dist(p, bt(k)) <= tol && Math.max(separation(a.t), separation(b.t)) > tol)
              append({ ...p, t, branch, otherT: k, otherBranch: s.j });
            continue;
          }
          let t = a.t + (b.t - a.t) * u,
            k = s.a.t + (s.b.t - s.a.t) * v;
          for (let j = 0; j < 8; j++) {
            const p = at(t),
              q = bt(k);
            if (!finite(p) || !finite(q)) break;
            if (dist(p, q) < eps) {
              append({ ...p, t, branch, otherT: k, otherBranch: s.j });
              break;
            }
            const dt = (b.t - a.t) * 1e-4,
              dk = (s.b.t - s.a.t) * 1e-4,
              pa = at(t + dt),
              qb = bt(k + dk);
            if (!finite(pa) || !finite(qb) || !dt || !dk) break;
            const vx = (pa.x - p.x) / dt,
              vy = (pa.y - p.y) / dt,
              wx = (qb.x - q.x) / dk,
              wy = (qb.y - q.y) / dk;
            const D = vx * wy - vy * wx,
              ex = q.x - p.x,
              ey = q.y - p.y;
            if (Math.abs(D) < 1e-14) break;
            t += (ex * wy - ey * wx) / D;
            k += (ex * vy - ey * vx) / D;
          }
        }
      }
    });
  }
  if (out.length < 2) return out;
  // Non-identical parameterizations or sampled data may describe the same
  // arc. Points along an overlap are not isolated intersection targets. Test
  // the actual curves between neighboring candidates, not just their chords.
  const groups = new Map(),
    overlap = new Set();
  for (const p of out) {
    const key = p.branch + ',' + p.otherBranch;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }
  for (const candidates of groups.values()) {
    candidates.sort((a, b) => a.t - b.t);
    const first = candidates[0],
      bp = B.branches[first.otherBranch];
    const aEval = atEvaluator(curveA, options, A.branches[first.branch]),
      bEval = atEvaluator(curveB, options, bp);
    function belongs(t) {
      const p = aEval(t);
      if (!finite(p)) return false;
      const nearest = nearestOnBranches([bp], p)[0];
      if (!nearest || nearest.distance > close) return false;
      const i = nearest.segment,
        lo = bp[Math.max(0, i - 1)].t,
        hi = bp[Math.min(bp.length - 1, i + 2)].t;
      const k = golden((u) => dist(p, bEval(u)), lo, hi);
      return dist(p, bEval(k)) < span * 1e-9;
    }
    for (let i = 1; i < candidates.length; i++) {
      const a = candidates[i - 1],
        b = candidates[i];
      if ([0.19, 0.47, 0.81].every((s) => belongs(a.t + (b.t - a.t) * s))) {
        overlap.add(a);
        overlap.add(b);
      }
    }
  }
  return out.filter((p) => !overlap.has(p));
}

export function fitData(points, kind = 'linear') {
  if (!Array.isArray(points) || !points.every(finite)) throw new Error('Fit finite x and y measurements.');
  const degrees = { linear: 1, quadratic: 2, cubic: 3, exponential: 1 };
  const degree = Object.hasOwn(degrees, kind) ? degrees[kind] : 0;
  if (!degree || points.length < degree + 1)
    throw new Error('This fit needs at least ' + (degree ? degree + 1 : 2) + ' measurements.');
  const exponential = kind === 'exponential';
  if (exponential && points.some((p) => p.y <= 0))
    throw new Error('An exponential fit requires positive ordinates.');
  const mean = points.reduce((sum, p) => sum + p.x / points.length, 0);
  let scale = 0;
  for (const p of points) scale = Math.max(scale, Math.abs(p.x - mean));
  if (!scale) throw new Error('The x coordinates must be distinct.');
  const z = points.map((p) => (p.x - mean) / scale),
    y = points.map((p) => (exponential ? Math.log(p.y) : p.y));
  const columns = [],
    r = Array.from({ length: degree + 1 }, () => Array(degree + 1).fill(0)),
    proj = [],
    coefficients = [];
  for (let j = 0; j <= degree; j++) {
    const v = z.map((value) => value ** j);
    // Reorthogonalized QR on a centered, scaled Vandermonde matrix. Avoids
    // the condition-number squaring of normal equations.
    for (let pass = 0; pass < 2; pass++)
      for (let k = 0; k < j; k++) {
        let c = 0;
        for (let i = 0; i < v.length; i++) c += v[i] * columns[k][i];
        r[k][j] += c;
        for (let i = 0; i < v.length; i++) v[i] -= c * columns[k][i];
      }
    const norm = Math.sqrt(v.reduce((sum, x) => sum + x * x, 0));
    if (norm < 1e-10 * Math.sqrt(points.length))
      throw new Error('Too few distinct x coordinates for this fit.');
    r[j][j] = norm;
    columns.push(v.map((x) => x / norm));
    proj.push(columns[j].reduce((s, x, i) => s + x * y[i], 0));
  }
  for (let j = degree; j >= 0; j--) {
    let c = proj[j];
    for (let k = j + 1; k <= degree; k++) c -= r[j][k] * coefficients[k];
    coefficients[j] = c / r[j][j];
  }
  const format = (n) => Number(n.toPrecision(13)).toString();
  // Return a short conventional polynomial for ordinary data. Samples
  // clustered about a large x require the centered basis to retain accuracy.
  const ordinary = Math.abs(mean / scale) < 30,
    basis = ordinary ? 'x' : '((x-(' + format(mean) + '))/' + format(scale) + ')';
  let terms = coefficients;
  if (ordinary) {
    terms = [coefficients[degree]];
    for (let j = degree - 1; j >= 0; j--) {
      const next = Array(terms.length + 1).fill(0);
      terms.forEach((coefficient, k) => {
        next[k] -= (mean / scale) * coefficient;
        next[k + 1] += coefficient / scale;
      });
      next[0] += coefficients[j];
      terms = next;
    }
  }
  const peak = y.reduce((n, v) => Math.max(n, Math.abs(v)), 0);
  const extent = ordinary ? points.reduce((n, p) => Math.max(n, Math.abs(p.x)), 0) : 1;
  const pieces = [];
  for (let k = degree; k >= 0; k--) {
    const a = terms[k];
    if (Math.abs(a) * extent ** k <= 1e-13 * peak || !a) continue;
    const mag = format(Math.abs(a));
    const term = k ? (mag === '1' ? '' : mag + '*') + basis + (k > 1 ? '^' + k : '') : mag;
    pieces.push((a < 0 ? '-' : pieces.length ? '+' : '') + term);
  }
  let expression = pieces.join('') || '0';
  if (exponential) expression = 'exp(' + expression + ')';
  const fitted = points.map((p, i) => {
    let q = 0;
    for (let j = degree; j >= 0; j--) q = q * z[i] + coefficients[j];
    return { x: p.x, y: exponential ? Math.exp(q) : q };
  });
  const rmse = Math.sqrt(points.reduce((s, p, i) => s + (p.y - fitted[i].y) ** 2, 0) / points.length);
  return { expression, points: fitted, rmse, coefficients, center: mean, scale };
}
