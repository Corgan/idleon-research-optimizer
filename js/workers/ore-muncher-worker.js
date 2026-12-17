import { evaluateOreMuncher, createOreMuncherMining, planOreMiningLevels } from '../stats/ore-muncher.js?v=ore-leveling-1';
import { oreMuncherTeam, planOreMuncher } from '../stats/systems/common/ore-muncher.js?v=ore-leveling-1';

self.onmessage = ({ data }) => {
  try {
    const progress = update => self.postMessage({ type: 'progress', id: data.id, ...update });
    let result;
    if (data.type === 'evaluate') result = evaluateOreMuncher(data.rawSave, progress);
    else if (data.type === 'leveling') result = planOreMiningLevels(data.rawSave, data.options, progress);
    else if (data.type === 'plan') {
      const { snapshot, assignments, options } = data;
      if (!snapshot.input) throw new Error(snapshot.inputError || 'Muncher state is unavailable.');
      result = planOreMuncher(snapshot.input, oreMuncherTeam(snapshot.matrix, assignments),
        snapshot.stock, { ...options, matrix: snapshot.matrix, assignments,
          mining: createOreMuncherMining(data.rawSave, snapshot) }, progress);
    } else throw new Error('Unknown Ore Muncher job.');
    self.postMessage({ type: 'done', id: data.id, result });
  } catch (error) {
    self.postMessage({ type: 'error', id: data.id, error: error.message || String(error) });
  }
};
