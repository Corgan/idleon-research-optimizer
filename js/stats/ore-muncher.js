import { loadSaveData } from '../save/loader.js';
import { saveData } from '../state.js';
import { currentMapData, currentMapDataAvailable, afkTargetData, klaData, optionsListData } from '../save/data.js';
import { characterOptions, applyCombatSetupDetailed } from './systems/common/combat-sim-setup.js';
import { getCharacterMapEvidence } from './systems/common/map-access.js';
import { cookingExpReq } from './systems/w4/cooking-ladle.js';
import { gatheringResources } from './data/common/gathering.js';
import { mapDisplayName } from './data/common/maps.js';
import { gatheringInputs, gatheringOutcome } from './systems/common/gathering.js';
import { createStatContext } from './stat-context.js';
import { companionBonusForSave } from './data/common/companions.js';
import { arcadeBonus } from './systems/w2/arcade.js';
import { gridBonusFinal } from './defs/helpers.js';
import { eventShopOwned } from '../game-helpers.js';
import { computePrayerReal } from './systems/w3/prayer.js';
import { glimboRawValue as rawValue, glimboAcquisitionNumber as number,
  glimboStorageSlots } from './systems/w7/glimbo-acquisition.js?v=glimbo-acquisition-2';
import { oreMuncherInputs, oreMuncherExpRate } from './systems/common/ore-muncher.js?v=ore-events-1';

export function oreMuncherResources() {
  const resources = gatheringResources();
  return Array.from({ length: 14 }, (_, i) => {
    const row = resources.find(row => row.key === 'Ore' + (i + 1) && row.mapIdx != null);
    if (!row) throw new Error('Ore location metadata is unavailable.');
    return { ...row, muncher: Math.floor(i / 2) };
  });
}

function requireMiningRows(raw, ci) {
  for (const key of ['Rift', 'Meals', 'Lab', 'StampLv', 'CauldronInfo', 'Spelunk', 'Research',
    'UpgVault', 'Tower', 'GemItemsPurchased', 'AchieveReg', 'Sailing', 'Atoms',
    'Lv0_' + ci, 'SL_' + ci, 'EquipOrder_' + ci, 'EquipQTY_' + ci,
    'CardEquip_' + ci, 'Prayers_' + ci, 'BuffsActive_' + ci, 'POu_' + ci]) {
    const value = rawValue(raw, key);
    if (!value || typeof value !== 'object') throw new Error('Required saved Mining input is missing: ' + key);
  }
  number(rawValue(raw, 'FoodSlO_' + ci), 'Owned food slots');
}

function assertTree(tree) {
  if (!tree || tree.unavailable || tree.notApplicable || tree.error || !Number.isFinite(tree.val))
    throw new Error(tree?.reason || tree?.note || 'Mining formula is unavailable.');
  let partial = !!tree.partial;
  for (const child of tree.children || []) partial = assertTree(child) || partial;
  return partial;
}

// Owns loader state; callers must isolate this evaluator in a worker.
export function evaluateOreMuncher(raw, onProgress = () => {}) {
  const detached = structuredClone(raw), data = detached.data || detached;
  if (data.OptionsListAccount != null) data.OptLacc = structuredClone(data.OptionsListAccount);
  loadSaveData(detached);
  const roster = characterOptions(raw), resources = oreMuncherResources();
  if (!roster.length) throw new Error('No saved characters are available.');
  let input = null, inputError = null;
  try {
    number(rawValue(raw, 'ArcadeUpg', [76]), 'Saved Arcade Muncher upgrade');
    input = oreMuncherInputs(saveData, { companion: companionBonusForSave(179, saveData),
      arcade: arcadeBonus(76, saveData).val, grid: gridBonusFinal(saveData, 210),
      event70: eventShopOwned(70, saveData.cachedEventShopStr) });
    oreMuncherExpRate(input);
  } catch (error) { inputError = error.message; }
  const partial = !saveData.companionDataAvailable || !saveData.activeVoteDataAvailable;
  const matrix = roster.map((character, characterIndex) => {
    let requiredError = null, prayerCap = null, prayerError = null;
    try { requireMiningRows(raw, character.ci); } catch (error) { requiredError = error.message; }
    try {
      if (rawValue(raw, 'Prayers_' + character.ci) == null || rawValue(raw, 'PrayOwned') == null)
        throw new Error('Saved prayer inputs are unavailable.');
      prayerCap = number(computePrayerReal(2, 1, character.ci, saveData).val, 'Prayer claim cap') > 2;
    } catch (error) { prayerError = error.message; }
    const ores = resources.map(resource => {
      onProgress({ fraction: (characterIndex * 14 + Number(resource.key.slice(3))) / (roster.length * 14),
        label: 'Calculating ' + character.name + ': ' + resource.name });
      try {
        if (requiredError) throw new Error(requiredError);
        const ctx = createStatContext({ saveData, charIdx: character.ci, mapIdx: resource.mapIdx,
          layer1: { skillType: 'Mining', isActive: true } });
        ctx.afkTarget = resource.key;
        const inputs = gatheringInputs(saveData, character.ci, resource, ctx);
        const trees = ['skill-efficiency', 'skill-afk', 'skill-exp'].map(id => ctx.resolve(id));
        trees.forEach(assertTree);
        const outcome = gatheringOutcome('Mining', inputs, 3600);
        return { key: resource.key, rate: outcome.itemsPerHour, efficiency: inputs.efficiency,
          chance: outcome.chance, expPerHour: outcome.expPerHour, prayerCap: inputs.prayerCap,
          inputs, partial: partial || trees.some(tree => tree.partial), error: null };
      } catch (error) { return { key: resource.key, rate: null, error: error.message }; }
    });
    const savedOre = resources.find(resource => resource.key === afkTargetData[character.ci])?.key || '';
    return { ...character, mapIdx: currentMapData[character.ci], savedOre, prayerCap, prayerError, ores };
  });
  const stock = Object.fromEntries(resources.map(resource => {
    try {
      const slots = glimboStorageSlots(saveData, detached), chest = saveData.itemQuantityData.chest;
      let total = 0;
      for (let i = 0; i < slots; i++) if (chest.order[i] === resource.key)
        total += number(chest.quantity[i], 'Stored ' + resource.name);
      return [resource.key, { total: number(total, 'Stored ' + resource.name) }];
    } catch (error) { return [resource.key, { total: null, error: error.message }]; }
  }));
  return { resources, matrix, stock, input, inputError, partial };
}

// Synchronous, worker-owned replay: each fresh context reads the candidate's real Mining formulas.
export function createOreMuncherMining(raw, snapshot) {
  const detached = structuredClone(raw), data = detached.data || detached;
  if (data.OptionsListAccount != null) data.OptLacc = structuredClone(data.OptionsListAccount);
  loadSaveData(detached);
  const original = saveData.research[20], cache = new Map();
  const keyFor = input => input.levels.filter((_, i) => i % 5 === 0).join(',');
  cache.set(keyFor(snapshot.input), snapshot.matrix);
  return input => {
    const key = keyFor(input);
    if (cache.has(key)) return cache.get(key);
    saveData.research[20] = input.levels;
    try {
      const matrix = snapshot.matrix.map(character => ({ ...character, ores: character.ores.map(cell => {
        if (cell.error) return cell;
        const resource = snapshot.resources.find(row => row.key === cell.key);
        const ctx = createStatContext({ saveData, charIdx: character.ci, mapIdx: resource.mapIdx,
          layer1: { skillType: 'Mining', isActive: true } });
        ctx.afkTarget = cell.key;
        const efficiency = ctx.resolve('skill-efficiency'), exp = ctx.resolve('skill-exp');
        assertTree(efficiency); assertTree(exp);
        const inputs = { ...cell.inputs, efficiency: efficiency.val, expMulti: exp.val };
        const outcome = gatheringOutcome('Mining', inputs, 3600);
        return { ...cell, inputs, rate: outcome.itemsPerHour, efficiency: inputs.efficiency,
          chance: outcome.chance, expPerHour: outcome.expPerHour };
      }) }));
      if (cache.size >= 64) cache.delete(cache.keys().next().value);
      cache.set(key, matrix);
      return matrix;
    } finally { saveData.research[20] = original; }
  };
}

// Full loader state belongs exclusively to the calculation worker.
export function planOreMiningLevels(raw, options = {}, onProgress = () => {}) {
  const ci = number(options.ci, 'Character index');
  if (!Number.isSafeInteger(ci)) throw new Error('Character index must be an integer.');
  const character = characterOptions(raw).find(row => row.ci === ci);
  if (!character) throw new Error('Selected saved character is unavailable.');
  const hours = number(options.hours, 'Leveling horizon');
  if (hours <= 0 || hours > 8760) throw new Error('Leveling horizon must be above zero and at most 8760 hours.');
  const target = options.target == null || options.target === '' ? null : number(options.target, 'Target level');
  if (target != null && (!Number.isSafeInteger(target) || target < 1))
    throw new Error('Target level must be a positive integer.');
  requireMiningRows(raw, ci);
  if (rawValue(raw, 'PrayOwned') == null) throw new Error('Saved prayer inputs are unavailable.');
  let level = number(rawValue(raw, 'Lv0_' + ci, [1]), 'Saved Mining level');
  let exp = number(rawValue(raw, 'Exp0_' + ci, [1]), 'Saved Mining EXP');
  let requirement = number(rawValue(raw, 'ExpReq0_' + ci, [1]), 'Saved Mining EXP requirement');
  if (!Number.isSafeInteger(level) || level < 1 || requirement <= 0)
    throw new Error('Saved Mining level or EXP requirement is invalid.');
  const savedAccess = rawValue(raw, 'KLA_' + ci);
  const accessKeys = savedAccess && typeof savedAccess === 'object'
    ? Object.keys(savedAccess).filter(key => /^\d+$/.test(key)) : [];
  if (!savedAccess || typeof savedAccess !== 'object'
    || !accessKeys.length || accessKeys.some(key => {
      const row = savedAccess[key];
      return !row || typeof row !== 'object' || row[0] == null || row[0] === ''
        || !Number.isFinite(Number(row[0]));
    }))
    throw new Error('Saved map access is unavailable for this character.');
  const detached = structuredClone(raw), data = detached.data || detached;
  if (data.OptionsListAccount != null) data.OptLacc = structuredClone(data.OptionsListAccount);
  loadSaveData(detached);
  const access = { klaData, currentMapData, currentMapDataAvailable, optionsListData,
    dreamData: saveData.dreamData, saveData };
  const resources = gatheringResources().filter(row => row.skill === 'Mining'
    && row.mapIdx != null && row.mapIdx !== 120 && row.mapIdx !== 216
    && getCharacterMapEvidence(ci, row.mapIdx, access).accessible);
  if (!resources.length) throw new Error('No accessible ore locations are verified in this save.');
  let partial = !saveData.companionDataAvailable || !saveData.activeVoteDataAvailable;
  const start = { level, exp, requirement }, steps = [], comparisons = [];
  let elapsed = 0, earned = 0, startRate = null, endRate = null, rateStartLevel = null, status = 'horizon', events = 0;
  const rates = () => {
    const patches = [['Lv0_', level], ['Exp0_', exp], ['ExpReq0_', requirement]].map(([key, value]) =>
      ({ system: 'raw', key: key + ci, path: [1], value }));
    const variant = applyCombatSetupDetailed(detached, { version: 1, charIdx: ci, patches });
    if (variant.warnings.length) throw new Error(variant.warnings.join(' '));
    loadSaveData(variant.raw);
    return resources.map(resource => {
      const ctx = createStatContext({ saveData, charIdx: ci, mapIdx: resource.mapIdx,
        layer1: { skillType: 'Mining', isActive: true } });
      ctx.afkTarget = resource.key;
      const inputs = gatheringInputs(saveData, ci, resource, ctx);
      ['skill-efficiency', 'skill-afk', 'skill-exp'].forEach(id => {
        partial = assertTree(ctx.resolve(id)) || partial;
      });
      const outcome = gatheringOutcome('Mining', inputs, 3600);
      return { key: resource.key, name: resource.name, mapIdx: resource.mapIdx,
        mapName: mapDisplayName(resource.mapIdx).replaceAll('_', ' '),
        expPerHour: outcome.expPerHour, orePerHour: outcome.itemsPerHour };
    }).sort((a, b) => b.expPerHour - a.expPerHour || a.mapIdx - b.mapIdx || a.key.localeCompare(b.key));
  };
  while (true) {
    if (++events > 10000) throw new Error('Mining projection exceeds the 10000-level event limit.');
    while (exp >= requirement) {
      if (++events > 10000) throw new Error('Mining projection exceeds the 10000-level event limit.');
      exp -= requirement; level++;
      requirement = cookingExpReq(level);
      if (!Number.isFinite(requirement) || requirement <= 0) throw new Error('Mining EXP requirement overflow.');
      steps.push({ hours: elapsed, level, exp, requirement, type: 'level' });
    }
    const candidates = rates(), best = candidates[0];
    if (startRate == null) { startRate = best.expPerHour; rateStartLevel = level; comparisons.push(...candidates); }
    endRate = best.expPerHour;
    onProgress({ fraction: Math.min(1, elapsed / hours), label: 'Rebuilding Mining level ' + level });
    if (target != null && level >= target) { status = 'target'; break; }
    if (elapsed >= hours) break;
    if (best.expPerHour <= 0) { status = 'no-progress'; break; }
    const needed = requirement - exp, untilLevel = needed / best.expPerHour;
    const duration = Math.min(hours - elapsed, untilLevel);
    const previous = steps.at(-1);
    if (previous?.type !== 'mine' || previous.key !== best.key || previous.level !== level)
      steps.push({ type: 'mine', hours: elapsed, level, ...best });
    const gain = duration === untilLevel ? needed : duration * best.expPerHour;
    if (!Number.isFinite(gain) || elapsed + duration === elapsed)
      throw new Error('Mining projection exceeds numeric precision.');
    exp = duration === untilLevel ? requirement : exp + gain;
    earned += gain; elapsed += duration;
    if (!Number.isFinite(earned)) throw new Error('Mining EXP exceeds finite numeric limits.');
  }
  return { character, start, end: { level, exp, requirement }, hours: elapsed, horizonHours: hours,
    target, targetReached: target != null && level >= target, status, earned, startRate, endRate,
    comparisons, rateStartLevel, steps, partial };
}
