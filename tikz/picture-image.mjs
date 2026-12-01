import { rasterInfo } from './raster-info.mjs';

const units = { cm: 1, mm: 0.1, in: 2.54, pt: 2.54 / 72.27, bp: 2.54 / 72 };
export function imageInNode(object, assets) {
  if (object.type !== 'label' || !object.text?.includes('\\includegraphics')) return;
  const match = /^\s*\\includegraphics\s*(?:\[([^\]]*)\]\s*)?\{([^{}\\]+)\}\s*$/.exec(object.text);
  if (!match) return;
  const name = match[2].trim().replace(/^\.\//, '');
  const file = [name, name + '.png', name + '.jpg', name + '.jpeg'].find((key) => Object.hasOwn(assets, key));
  const info = file && rasterInfo(file, assets[file]);
  if (!info) return;
  let w,
    h,
    keep = false;
  for (const option of (match[1] || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)) {
    if (option === 'keepaspectratio') {
      keep = true;
      continue;
    }
    const dimension = /^(width|height)\s*=\s*(\d*\.?\d+)\s*(cm|mm|in|pt|bp)$/.exec(option);
    if (!dimension) return;
    const value = Number(dimension[2]) * units[dimension[3]];
    if (!(value > 0)) return;
    if (dimension[1] === 'width') w = value;
    else h = value;
  }
  const aspect = info.width / info.height;
  const width = keep && w && h ? Math.min(w, h * aspect) : (w ?? (h ? h * aspect : info.width * units.bp));
  const height = keep ? width / aspect : (h ?? width / aspect);
  return { file, width, height, naturalAspect: aspect, mime: info.mime };
}
export function resizeImage(object, width) {
  const img = object.image;
  if (!img || !Number.isFinite(width) || width < 0.01) return;
  const height = (width * img.height) / img.width;
  const fmt = (cm) => Number(cm.toFixed(4)) + 'cm';
  const options =
    'width=' +
    fmt(width) +
    (Math.abs(img.width / img.height - img.naturalAspect) > 1e-5 ? ',height=' + fmt(height) : '');
  object.text = object.text.replace(/(\\includegraphics)\s*(?:\[[^\]]*\]\s*)?/, '$1[' + options + ']');
  object.image = { ...img, width, height };
}

// Blob URLs are shared between redraws and released when the document changes.
export function imageLayer() {
  const urls = new Map();
  return {
    sync(assets) {
      let changed = false;
      for (const [name, data] of urls) {
        if (assets[name] === data.bytes) continue;
        URL.revokeObjectURL(data.url);
        urls.delete(name);
        changed = true;
      }
      return changed;
    },
    draw(group, img, bytes, scale) {
      if (!bytes) return false;
      if (!urls.has(img.file))
        urls.set(img.file, { bytes, url: URL.createObjectURL(new Blob([bytes], { type: img.mime })) });
      const node = document.createElementNS('http://www.w3.org/2000/svg', 'image');
      const w = img.width * scale,
        h = img.height * scale;
      for (const [attr, value] of Object.entries({
        x: -w / 2,
        y: -h / 2,
        width: w,
        height: h,
        preserveAspectRatio: 'none',
        href: urls.get(img.file).url,
        'aria-label': img.file,
      }))
        node.setAttribute(attr, value);
      group.append(node);
      return true;
    },
  };
}
