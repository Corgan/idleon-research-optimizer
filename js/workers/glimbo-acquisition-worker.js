import { evaluateGlimboAcquisition } from '../stats/glimbo-acquisition.js?v=glimbo-acquisition-2';

let busy = false;
self.onmessage = async ({ data }) => {
  if (data.type !== 'run') return;
  if (busy) {
    self.postMessage({ type: 'error', id: data.id, error: 'An acquisition evaluation is already running.' });
    return;
  }
  busy = true;
  try {
    const result = await evaluateGlimboAcquisition(data.rawSave, data.options,
      progress => self.postMessage({ type: 'progress', id: data.id, ...progress }));
    self.postMessage({ type: 'done', id: data.id, result });
  } catch (error) {
    self.postMessage({ type: 'error', id: data.id, error: error.message || String(error) });
  } finally { busy = false; }
};
