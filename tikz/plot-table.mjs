// Detect delimiters outside quoted fields; an empty cell cannot turn into a measured zero.
export function readDelimited(raw) {
  const input = raw.trim().replace(/^\uFEFF/, '');
  if (!input) throw new Error('Paste a table or choose a CSV file.');
  const firstLine = input.split(/\r?\n/, 1)[0];
  const sep = ['\t', ',', ';'].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0];
  const rows = [];
  let values = [],
    value = '',
    quoted = false;
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (c === '"') {
      if (quoted && input[i + 1] === '"') {
        value += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (c === sep || c === '\n' || c === '\r')) {
      values.push(value.trim());
      value = '';
      if (c !== sep) {
        if (c === '\r' && input[i + 1] === '\n') i++;
        if (values.some((x) => x !== '')) rows.push(values);
        values = [];
      }
    } else value += c;
    if (rows.length > 10000) throw new Error('Use up to 10,000 data rows.');
  }
  if (quoted) throw new Error('A quoted cell is incomplete.');
  values.push(value.trim());
  if (values.some((x) => x !== '')) rows.push(values);
  const width = rows[0]?.length || 0;
  if (width < 2) throw new Error('The table needs at least two columns.');
  if (rows.some((r) => r.length !== width)) throw new Error('Each row needs the same number of columns.');
  const headed = rows[0].some((v) => v !== '' && !Number.isFinite(Number(v)));
  const names = headed ? rows.shift() : Array.from({ length: width }, (_, i) => 'Column ' + (i + 1));
  if (!rows.length) throw new Error('The table has no data rows.');
  return { names, rows };
}
