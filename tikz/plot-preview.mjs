import { el, modal } from './dom.mjs';
import { onLabelsReady } from './math-labels.mjs';
import { svg, viewFor, paintPlot } from './plot-display.mjs';
import { buildPlotSamples } from './plot-render-data.mjs';

export function itemPreview(axis, group) {
  return (draft) => {
    const items = Array.isArray(draft) ? draft : [draft];
    const byId = new Map(items.map((item) => [item.id, item]));
    const list = axis[group].map((item) => {
      const replacement = byId.get(item.id);
      byId.delete(item.id);
      return replacement || item;
    });
    return { ...axis, [group]: [...list, ...byId.values()] };
  };
}

// Both preview and Apply read the same draft. Only Apply writes to the figure.
export function plotDialog(title, content, { axis, read, preview, save }) {
  const chart = svg('svg', { role: 'img', 'aria-label': title + ' preview' });
  const warning = el('small', { role: 'status', hidden: true });
  const area = el('div', { class: 'pw-preview' }, chart, warning);
  content.prepend(area);
  const dialog = modal(title, content, { accept: () => save(read()) });
  const clipId = 'preview' + crypto.randomUUID();
  let timer,
    worker,
    renderedAxis,
    samples,
    revision = 0;
  function paint() {
    if (!dialog.open || !samples) return;
    const { width, height } = chart.getBoundingClientRect();
    if (width < 1 || height < 1) return;
    chart.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
    const view = viewFor(renderedAxis.config, width, height);
    paintPlot(chart, renderedAxis, renderedAxis.config, samples, view, null, clipId);
  }
  function render(showError, version) {
    let draft;
    try {
      draft = preview(read());
      warning.hidden = true;
    } catch (e) {
      draft = axis;
      warning.textContent = e.message;
      warning.hidden = !showError;
    }
    function apply(result) {
      if (!dialog.open || version !== revision) return;
      renderedAxis = draft;
      samples = result;
      paint();
    }
    function drawLocally() {
      try {
        apply(buildPlotSamples(draft, draft.config));
      } catch (e) {
        samples = null;
        chart.replaceChildren();
        warning.textContent = e.message;
        warning.hidden = false;
      }
    }
    const heavy =
      draft.curves.some((c) => c.kind === 'implicit' || c.points?.length > 1200) ||
      draft.regions.some((r) => r.kind === 'inequality') ||
      draft.curves.length > 8;
    if (!heavy || typeof Worker !== 'function') return drawLocally();
    try {
      const job = new Worker(new URL('./plot-render-worker.mjs', import.meta.url), { type: 'module' });
      worker = job;
      function finish(result) {
        job.terminate();
        if (job !== worker || !dialog.open || version !== revision) return;
        worker = null;
        if (result) apply(result);
        else drawLocally();
      }
      job.onmessage = ({ data }) => finish(data.type === 'sample' && data.result);
      job.onerror = () => finish(null);
      job.postMessage({ type: 'sample', axis: draft });
    } catch {
      worker?.terminate();
      worker = null;
      drawLocally();
    }
  }
  function schedule() {
    worker?.terminate();
    worker = null;
    clearTimeout(timer);
    const version = ++revision;
    timer = setTimeout(() => render(true, version), 90);
  }
  content.addEventListener('input', schedule);
  content.addEventListener('change', schedule);
  const observer = new ResizeObserver(paint);
  observer.observe(chart);
  const stopLabels = onLabelsReady(paint);
  dialog.addEventListener(
    'close',
    () => {
      clearTimeout(timer);
      worker?.terminate();
      observer.disconnect();
      stopLabels();
    },
    { once: true },
  );
  render(false, revision);
  return dialog;
}
