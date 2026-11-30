import { buildPlotSamples, findPlotFeatures } from './plot-render-data.mjs';

let lastAxis, lastSamples;
self.onmessage = ({ data }) => {
  try {
    if (data.type === 'sample') {
      lastAxis = data.axis;
      lastSamples = buildPlotSamples(lastAxis, lastAxis.config);
      self.postMessage({ type: 'sample', result: lastSamples });
    } else if (data.type === 'features' && lastSamples) {
      self.postMessage({
        type: 'features',
        result: findPlotFeatures(lastAxis, data.jobs, lastSamples.samples),
      });
    }
  } catch (error) {
    self.postMessage({ type: 'error', operation: data.type, message: error.message });
  }
};
