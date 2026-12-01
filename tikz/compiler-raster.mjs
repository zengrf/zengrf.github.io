import { rasterInfo } from './raster-info.mjs';
export { rasterInfo };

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
