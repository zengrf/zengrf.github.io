// The DVI graphics driver needs the bounding box normally supplied by
// extractbb. Read image headers only; the original encoded bytes stay intact.
export function rasterInfo(name, bytes) {
  if (!(bytes instanceof Uint8Array)) return null;
  const length = bytes.byteLength;
  const v = new DataView(bytes.buffer, bytes.byteOffset, length);
  if (
    /\.png$/i.test(name) &&
    length >= 33 &&
    v.getUint32(0) === 0x89504e47 &&
    v.getUint32(4) === 0x0d0a1a0a &&
    v.getUint32(12) === 0x49484452
  ) {
    const width = v.getUint32(16),
      height = v.getUint32(20);
    let xdpi = 72,
      ydpi = 72;
    for (let i = 8; i + 12 <= length; ) {
      const size = v.getUint32(i),
        type = v.getUint32(i + 4);
      if (size > length - i - 12 || type === 0x49444154) break;
      if (type === 0x70485973 && size === 9 && bytes[i + 16] === 1) {
        xdpi = v.getUint32(i + 8) * 0.0254 || 72;
        ydpi = v.getUint32(i + 12) * 0.0254 || 72;
      }
      i += size + 12;
    }
    return width && height
      ? { mime: 'image/png', width: (width * 72) / xdpi, height: (height * 72) / ydpi }
      : null;
  }
  if (!/\.jpe?g$/i.test(name) || length < 12 || v.getUint16(0) !== 0xffd8) return null;
  let xdpi = 72,
    ydpi = 72;
  for (let i = 2; i + 4 <= length; ) {
    if (bytes[i++] !== 255) return null;
    while (bytes[i] === 255) i++;
    const marker = bytes[i++];
    if (marker === 0xda || marker === 0xd9 || i + 2 > length) break;
    const size = v.getUint16(i);
    if (size < 2 || i + size > length) break;
    if (marker === 0xe0 && size >= 16 && v.getUint32(i + 2) === 0x4a464946 && bytes[i + 6] === 0) {
      const units = bytes[i + 9],
        factor = units === 1 ? 1 : units === 2 ? 2.54 : 0;
      xdpi = v.getUint16(i + 10) * factor || 72;
      ydpi = v.getUint16(i + 12) * factor || 72;
    }
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker) && size >= 8) {
      const height = v.getUint16(i + 3),
        width = v.getUint16(i + 5);
      return width && height
        ? { mime: 'image/jpeg', width: (width * 72) / xdpi, height: (height * 72) / ydpi }
        : null;
    }
    i += size;
  }
  return null;
}

export function bitmapFiles(assets) {
  const files = { ...assets };
  let present = false;
  for (const [name, bytes] of Object.entries(assets || {})) {
    const info = rasterInfo(name, bytes);
    if (!info) continue;
    present = true;
    const key = name.replace(/\.[^.]+$/, '.xbb');
    if (!Object.hasOwn(files, key))
      files[key] =
        '%%BoundingBox: 0 0 ' +
        Math.ceil(info.width) +
        ' ' +
        Math.ceil(info.height) +
        '\n%%HiResBoundingBox: 0 0 ' +
        info.width.toFixed(5) +
        ' ' +
        info.height.toFixed(5) +
        '\n';
  }
  return present ? files : null;
}

export function embeddedBitmap(href, assets) {
  const name = href.replace(/^\.\//, '');
  if (!Object.hasOwn(assets, name)) return null;
  const bytes = assets[name],
    info = rasterInfo(name, bytes);
  if (!info) return null;
  const chunks = [];
  for (let i = 0; i < bytes.length; i += 24576)
    chunks.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 24576))));
  return 'data:' + info.mime + ';base64,' + chunks.join('');
}
