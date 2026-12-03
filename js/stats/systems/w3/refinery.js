// ===== REFINERY PRODUCTION (W3) =====
// Source: dispatcher 79783-79808, production 79318-79335, collection
// 79259-79276, auto collection 79660-79677, Storage removal 69243-69255.
// Canonical bonus helpers require the caller's matching, already-loaded save.

import { refineryRecipes, refineryPowerCap } from '../../data/w3/refinery.js';
import { createStatContext } from '../../stat-context.js';
import { computeVialByKey, sigilBonus } from '../w2/alchemy.js';
import { computeFamBonusQTYs, computeMealBonus } from '../common/stats.js';
import { computeSaltLick, computeConstMasteryBonus } from './construction.js';
import { computeStampBonusOfTypeX } from '../w1/stamp.js';
import { computeShinyBonusS } from '../w4/breeding.js';
import { mainframeBonus, grid } from '../w4/lab.js';
import { arcadeBonus } from '../w2/arcade.js';
import { legendPTSbonus } from '../w7/spelunking.js';
import { votingBonusz } from '../w2/voting.js';
import { companionBonusForSave } from '../../data/common/companions.js';
import { cauldronInfoData, stampLvData } from '../../../save/data.js';

const MAX_WORK = 1000000;

function _number(value, label, integer = false) {
  if (value && typeof value === 'object') {
    if (value.unavailable || value.notApplicable) throw new Error('Refinery ' + label + ' is unavailable.');
    value = value.val ?? value.value;
  }
  if (value == null || value === '' || typeof value === 'boolean'
    || !Number.isFinite(Number(value)) || Number(value) < 0
    || (integer && !Number.isInteger(Number(value))))
    throw new Error('Refinery ' + label + ' is missing, invalid or overflowing.');
  return Number(value);
}

function _add(a, b, label) {
  const value = a + b;
  if (!Number.isFinite(value) || (b > 0 && value === a))
    throw new RangeError('Refinery ' + label + ' overflow.');
  return value;
}

function _chest(chest) {
  if (!chest?.available || !Array.isArray(chest.order) || !Array.isArray(chest.quantity)
    || chest.order.length !== chest.quantity.length)
    throw new Error('Refinery chest fuel quantities are unavailable.');
  return {
    order: chest.order.map(key => {
      if (typeof key !== 'string' || !key) throw new Error('Refinery chest item key is invalid.');
      return key;
    }),
    quantity: chest.quantity.map(value => _number(value, 'chest quantity')),
  };
}

function _fuel(state, key) {
  let value = 0;
  for (let i = 0; i < state.chest.order.length; i++)
    if (state.chest.order[i] === key) value = _add(value, state.chest.quantity[i], 'fuel quantity');
  for (let i = 0; i < state.storage.order.length; i++)
    if (state.storage.order[i] === key) value = _add(value, state.storage.quantity[i], 'fuel quantity');
  return value;
}

function _accessibleBalance(state, key, storageSlots) {
  let value = 0;
  for (let i = 0; i < storageSlots; i++)
    if (state.chest.order[i] === key) value = _add(value, state.chest.quantity[i], 'accessible balance');
  const index = state.storage.order.indexOf(key);
  if (index >= 0) value = _add(value, state.storage.quantity[index], 'accessible balance');
  return value;
}

/**
 * Capture fixed-rank production terms; no loading, spending or save writes.
 * Refinery[0] = unlocked count / group seconds; [1..2] = eight salt-storage
 * keys / quantities; [3+slot] = power, rank, unused, running flag, auto percent.
 */
export function refineryProductionInputs(S, charIdx = 0, { storageSlots } = {}) {
  _number(charIdx, 'character index', true);
  if (!S.lv0AllData?.[charIdx]) throw new Error('Refinery character context is unavailable.');
  const ref = S.refineryData, recipes = refineryRecipes();
  if (!Array.isArray(ref) || !Array.isArray(ref[0]) || !Array.isArray(ref[1])
    || !Array.isArray(ref[2]) || ref[1].length !== 8 || ref[2].length !== 8)
    throw new Error('Saved Refinery state or salt storage is unavailable.');
  const unlocked = _number(ref[0][0], 'unlocked slots', true);
  if (unlocked > recipes.length) throw new Error('Unsupported Refinery slot count.');
  const chest = _chest(S.itemQuantityData?.chest);
  storageSlots = _number(storageSlots, 'accessible chest slots', true);
  if (storageSlots > chest.order.length) throw new Error('Accessible chest slots exceed saved storage.');
  const storage = {
    order: ref[1].map(key => {
      if (typeof key !== 'string' || !key) throw new Error('Refinery stored salt key is invalid.');
      return key;
    }),
    quantity: ref[2].map(value => _number(value, 'stored salt quantity')),
  };
  if (storage.order.some((key, index) => key === 'Blank' && storage.quantity[index] !== 0))
    throw new Error('Refinery blank salt storage has a nonzero quantity.');
  const notes = [
    'Fixed ranks and fixed save-derived bonuses; no rank-ups, restocking or sustainable-rate assumption.',
    'Nominal one-second checks with native strict progress > cycleSeconds; unsaved callback/cache phases are not reconstructed.',
    'Fuel eligibility uses the frozen storage cache; debits use unlocked chest slots and the first matching salt buffer.',
    'Printer replenishment, manual collection/rank-ups and other material consumption are excluded. This is finite captured-fuel production, not sustainable income.',
    'Collected salts remain in Refinery storage and can fuel later slots; nothing is automatically deposited into the chest.',
  ];
  let partial = false;
  for (const [present, label] of [
    [S.companionDataAvailable, 'companion ownership'],
    [S.activeVoteDataAvailable, 'server vote'],
    [cauldronInfoData?.[4]?.length, 'Alchemy vials'],
    [stampLvData?.some(row => row?.length), 'stamp levels'],
    [S.saltLickData?.length, 'Salt Lick'],
    [S.cauldronP2WData?.[4]?.length, 'Sigils'],
    [S.riftData?.length && S.towerData?.length, 'Construction mastery'],
    [S.spelunkData?.[18]?.length, 'Legend talents'],
    [S.gridLevels?.length && S.shapeOverlay?.length, 'Research grid'],
    [S.mealsData?.[0]?.length, 'Meals'],
    [S.breedingData?.length, 'Breeding shiny bonuses'],
    [S.labMainBonusFull?.length, 'Lab bonuses'],
  ]) if (!present) {
    partial = true;
    notes.push('Missing ' + label + ' metadata: canonical helper defaults remain partial.');
  }
  const ctx = createStatContext({ saveData: S, charIdx });
  const value = (term, label) => {
    if (term?.unavailable) throw new Error('Refinery ' + label + ' is unavailable.');
    if (term?.partial) { partial = true; notes.push('Partial ' + label + '.'); }
    return _number(term, label);
  };
  const bonuses = {
    vial: value(computeVialByKey('RefSpd', S, charIdx), 'vial speed'),
    saltLick: value(computeSaltLick(2, S), 'Salt Lick speed'),
    family: value(computeFamBonusQTYs(charIdx, S)[24] ?? 0, 'family speed'),
    sigil: value(sigilBonus(10, S, charIdx), 'Sigil speed'),
    stamp: value(computeStampBonusOfTypeX('RefinerySpd', S, charIdx), 'stamp speed'),
    shiny: value(computeShinyBonusS(15, S), 'shiny speed'),
    mastery: value(computeConstMasteryBonus(0, S), 'Construction mastery speed'),
    arcade: value(arcadeBonus(25, S), 'Arcade speed'),
    vote: value(votingBonusz(33, value(ctx.resolve('voting-multi'), 'voting multiplier'), S), 'vote speed'),
    grid49: value(grid.resolve(49, ctx), 'grid 49 speed'),
    lab: value(mainframeBonus(2, S), 'Lab speed'),
    legend: value(legendPTSbonus(19, S), 'Legend speed'),
    polymer: value(computeMealBonus('PolyRefSpd', S, charIdx), 'polymer meal speed')
      + value(grid.resolve(48, ctx), 'grid 48 speed'),
    companion35: value(companionBonusForSave(35, S), 'companion power'),
  };
  const b = bonuses;
  const additive = b.vial + (b.saltLick + b.family + (b.sigil + (b.stamp
    + (b.shiny + (b.mastery + (b.arcade + (b.vote + b.grid49)))))));
  const groupCount = Math.round(1 + Math.floor(unlocked / 3));
  if (groupCount * 3 > recipes.length) throw new Error('Unsupported Refinery group marker.');
  const groups = Array.from({ length: groupCount }, (_, index) => {
    const cycleSeconds = Math.ceil(900 * Math.pow(4, Math.floor(index))
      * Math.pow(25, Math.max(0, index - 1)) / ((1 + additive / 100)
      * Math.max(1, b.lab) * (1 + b.legend / 100) * (1 + (index === 2 ? b.polymer : 0) / 100)));
    if (!Number.isSafeInteger(cycleSeconds) || cycleSeconds < 1)
      throw new RangeError('Refinery cycle seconds overflow.');
    return { index, cycleSeconds, progress: _number(ref[0][index + 1], 'group progress') };
  });
  const slots = recipes.slice(0, groupCount * 3).map(recipe => {
    const row = ref[3 + recipe.index];
    if (!Array.isArray(row)) throw new Error('Refinery slot state is missing.');
    const rank = _number(row[1], 'rank', true);
    const running = _number(row[3], 'running flag', true);
    const ingredients = recipe.ingredients.map(ingredient => ({
      ...ingredient,
      quantity: _number(Math.floor(Math.pow(rank,
        ingredient.key.includes('Refinery')
          && _number(S.tasksGlobalData?.[2]?.[2]?.[6], 'Salty Spitoon task') >= recipe.index
          ? 1.3 : 1.5)) * ingredient.quantity, 'ingredient cost', true),
    }));
    const powerPerCycle = Math.floor(Math.min(250000, Math.pow(rank, 1.3) * (1 + b.companion35)));
    return { index: recipe.index, group: recipe.group, key: recipe.key, rank,
      power: _number(row[0], 'power'), cap: refineryPowerCap(rank),
      powerPerCycle: _number(powerPerCycle, 'power per cycle', true),
      cycleSeconds: groups[recipe.group].cycleSeconds, progress: groups[recipe.group].progress,
      paused: running !== 1, autoThreshold: _number(row[4], 'auto threshold'), ingredients };
  });
  const state = { chest, storage };
  const fuel = {}, chestFuel = {};
  for (const slot of slots) for (const ingredient of slot.ingredients) {
    fuel[ingredient.key] = _fuel(state, ingredient.key);
    chestFuel[ingredient.key] = _fuel({ chest, storage: { order: [], quantity: [] } }, ingredient.key);
  }
  return { slots, groups, marker: unlocked, storageSlots, storage: state.storage, chest, fuel, chestFuel, bonuses, notes, partial };
}

/**
 * Production/collection event projection with native auto thresholds only.
 * Fuel is chest plus Refinery salt storage.
 * salts measures newly generated whole-salt potential; powerGenerated retains
 * exact unrounded power deltas. collected includes any captured starting power.
 * Uncollected power is not spendable. Throws instead of truncating >1M steps.
 * storageBalances[key] = {before,after,change} totals unlocked chest plus the first salt buffer,
 * excluding Blank and uncollected power. Add the unchanged active inventory
 * separately for Glimbo affordability; gross salts is NOT the spendable gain.
 */
export function refineryProductionBatch(input, seconds, { onBalance, stopWhen } = {}) {
  seconds = _number(seconds, 'seconds');
  if (stopWhen != null && typeof stopWhen !== 'function') throw new Error('Refinery stop predicate is invalid.');
  const state = structuredClone(input);
  state.chest = _chest({ ...state.chest, available: true });
  if (!Array.isArray(state.groups) || !Array.isArray(state.slots)
    || !Array.isArray(state.storage?.order) || state.storage.order.length !== 8
    || state.storage.quantity?.length !== 8) throw new Error('Refinery production input is invalid.');
  state.storage.quantity = state.storage.quantity.map(value => _number(value, 'stored salt quantity'));
  const marker = _number(state.marker, 'unlock marker', true);
  const storageSlots = _number(state.storageSlots, 'accessible chest slots', true);
  if (storageSlots > state.chest.order.length) throw new Error('Accessible chest slots exceed saved storage.');
  const salts = {}, powerGenerated = {}, collected = {}, fuelUsed = {}, fuelQuoted = {}, slots = [], next = [];
  let work = 0;
  function step() {
    if (++work > MAX_WORK) throw new RangeError('Unsupported Refinery horizon: exceeds 1000000 production/event steps.');
  }
  function add(map, key, quantity) { map[key] = _add(map[key] ?? 0, quantity, key); }
  for (let i = 0; i < state.groups.length; i++) {
    const group = state.groups[i];
    if (group.index !== i) throw new Error('Refinery group order is invalid.');
    group.progress = _number(group.progress, 'progress');
    group.cycleSeconds = _number(group.cycleSeconds, 'cycle seconds', true);
    if (_number(group.cycleSeconds, 'cycle seconds', true) < 1) throw new Error('Refinery cycle seconds must be positive.');
    if (!stopWhen && Math.floor(_add(group.progress, seconds, 'projected progress') / group.cycleSeconds) > MAX_WORK)
      throw new RangeError('Unsupported Refinery horizon: exceeds 1000000 production/event steps.');
    next[i] = Math.max(1, Math.floor(group.cycleSeconds - group.progress) + 1);
  }
  for (let i = 0; i < state.storage.order.length; i++) {
    const key = state.storage.order[i];
    if (typeof key !== 'string' || !key || (key === 'Blank' && state.storage.quantity[i] !== 0))
      throw new Error('Refinery stored salt state is invalid.');
  }
  for (let i = 0; i < state.slots.length; i++) {
    const slot = state.slots[i];
    if (slot.index !== i || slot.group !== Math.floor(i / 3) || !state.groups[slot.group]
      || typeof slot.key !== 'string' || typeof slot.paused !== 'boolean'
      || !Array.isArray(slot.ingredients))
      throw new Error('Refinery slot input/order is invalid.');
    for (const key of ['rank', 'power', 'cap', 'powerPerCycle', 'autoThreshold']) slot[key] = _number(slot[key], key);
    if (slot.cap < 1) throw new Error('Refinery cap must be positive.');
    for (const ingredient of slot.ingredients) {
      ingredient.quantity = _number(ingredient.quantity, 'ingredient cost', true);
      if (typeof ingredient.key !== 'string' || !Number.isInteger(ingredient.position)
        || ingredient.position < 0 || ingredient.position > 5)
        throw new Error('Refinery ingredient input is invalid.');
    }
    slots.push({ index: i, key: slot.key, cycles: 0, salts: 0, supplyLimitedCycles: 0,
      capacityLimitedCycles: 0, collectionBlocked: false, missingIngredients: [] });
  }
  const balanceKeys = new Set([...state.chest.order, ...state.storage.order,
    ...state.slots.map(slot => slot.key)]);
  balanceKeys.delete('Blank');
  const storageBalances = {};
  for (const key of balanceKeys) storageBalances[key] = { before: _accessibleBalance(state, key, storageSlots) };
  let cache = {};
  function refresh() {
    cache = {};
    for (const key of balanceKeys) cache[key] = _fuel(state, key);
  }
  refresh();
  let repeatIndex = 0;
  function collect(slot) {
    const quantity = Math.floor(slot.power);
    if (quantity < 1) return;
    let index = state.storage.order.indexOf(slot.key);
    const existing = index >= 0;
    if (!existing) index = state.storage.order.indexOf('Blank');
    if (index < 0) { slots[slot.index].collectionBlocked = true; return; }
    state.storage.order[index] = slot.key;
    state.storage.quantity[index] = existing
      ? _add(state.storage.quantity[index], quantity, 'collection') : quantity;
    add(collected, slot.key, quantity);
    slot.power = 0;
  }
  function autoCollect() {
    for (let group = 0; group < 7; group++) if (Math.ceil(marker / 3) > group)
      for (let index = 0; index < 3; index++) {
        repeatIndex = index;
        const slot = state.slots[3 * group + index];
        if (slot && marker > slot.index && slot.autoThreshold > 1e-5
          && slot.power / slot.cap * 100 >= slot.autoThreshold) collect(slot);
      }
  }
  function remove(key, quantity) {
    const before = _fuel(state, key);
    let debt = quantity;
    // Native Storage removes only the first matching salt-buffer row, then
    // chest rows in order. Its debt subtracts the whole old buffer quantity.
    if (key.includes('Refinery')) {
      const index = state.storage.order.indexOf(key);
      if (index >= 0) {
        const old = state.storage.quantity[index];
        debt -= old;
        state.storage.quantity[index] = Math.round(Math.max(old - quantity, 0));
        if (state.storage.quantity[index] <= 0) {
          state.storage.order[index] = 'Blank';
          state.storage.quantity[index] = 0;
        }
      }
    }
    for (let i = 0; i < storageSlots && debt > 0; i++)
      if (state.chest.order[i] === key) {
        const old = state.chest.quantity[i], used = Math.min(old, debt);
        debt -= used;
        state.chest.quantity[i] = Math.round(old - used);
        if (state.chest.quantity[i] <= 0) state.chest.order[i] = 'Blank';
      }
    if (debt > 0) add(unpaidFuel, key, debt);
    add(fuelQuoted, key, quantity);
    add(fuelUsed, key, before - _fuel(state, key));
  }
  const unpaidFuel = {};
  function report(time) {
    const balances = {};
    for (const key of balanceKeys) {
      balances[key] = _accessibleBalance(state, key, storageSlots);
    }
    onBalance?.(time, balances);
    return stopWhen?.(time, balances) === true;
  }
  let stopped = report(0);
  let elapsed = 0;
  let nextAuto = 10;
  while (!stopped) {
    const time = Math.min(...next, nextAuto);
    if (time > seconds) break;
    step();
    for (const group of state.groups) group.progress = _add(group.progress, time - elapsed, 'progress');
    elapsed = time;
    repeatIndex = 0;
    for (let g = 0; g < next.length; g++) if (next[g] === time) {
      const group = state.groups[g], cycles = Math.floor(group.progress / group.cycleSeconds);
      if (!Number.isSafeInteger(cycles)) throw new RangeError('Refinery cycle count overflow.');
      group.progress = Math.max(group.progress - group.cycleSeconds * cycles, 0);
      for (const slot of state.slots.filter(slot => slot.group === g)) {
        if (slot.paused) continue;
        const result = slots[slot.index];
        const capacity = Math.round((slot.cap - slot.power) / Math.max(slot.powerPerCycle, 1));
        let fuel = 0;
        for (const ingredient of slot.ingredients) {
          const available = Math.floor((cache[ingredient.key] ?? 0) / Math.max(0, ingredient.quantity));
          if (available < fuel || ingredient.position === 0) fuel = available;
          if (available < 1) result.missingIngredients.push(ingredient.key);
        }
        const count = Math.min(fuel, capacity, cycles);
        result.supplyLimitedCycles += fuel < cycles ? cycles - Math.max(0, fuel) : 0;
        result.capacityLimitedCycles += capacity < cycles ? cycles - Math.max(0, capacity) : 0;
        if (count > 0) {
          for (const ingredient of slot.ingredients) {
            remove(ingredient.key, count * ingredient.quantity);
            if (ingredient.position === 0) {
              const before = slot.power;
              slot.power = Math.min(_add(slot.power, count * slot.powerPerCycle, 'power'), slot.cap);
              const gain = slot.power - before;
              const whole = Math.floor(slot.power) - Math.floor(before);
              add(powerGenerated, slot.key, gain);
              add(salts, slot.key, whole);
              result.salts = _add(result.salts, whole, 'generated salts');
              autoCollect();
            }
          }
          refresh();
          result.cycles += count;
        }
      }
      next[g] = _add(time, Math.max(1, Math.floor(group.cycleSeconds - group.progress) + 1), 'event time');
    }
    if (repeatIndex === 1) refresh();
    if (nextAuto === time) {
      autoCollect();
      refresh();
      nextAuto = _add(nextAuto, 10, 'auto event time');
    }
    stopped = report(time);
  }
  if (stopped) seconds = elapsed;
  for (const group of state.groups) group.progress = _add(group.progress, seconds - elapsed, 'final progress');
  for (const slot of state.slots) slot.progress = state.groups[slot.group].progress;
  state.fuel = {};
  for (const slot of state.slots) for (const ingredient of slot.ingredients)
    state.fuel[ingredient.key] = _fuel(state, ingredient.key);
  state.chestFuel = {};
  for (const slot of state.slots) for (const ingredient of slot.ingredients)
    state.chestFuel[ingredient.key] = _fuel({ chest: state.chest, storage: { order: [], quantity: [] } }, ingredient.key);
  for (const [key, balance] of Object.entries(storageBalances)) {
    balance.after = _accessibleBalance(state, key, storageSlots);
    balance.change = balance.after - balance.before;
  }
  const notes = [...(input.notes ?? [])];
  notes.push('Use net storageBalances plus unchanged active inventory for affordability; gross production excludes downstream fuel spending.');
  notes.push('Native auto-collection only. Nominal ten-second auto/cache refresh; Printer replenishment excluded.');
  if (Object.keys(unpaidFuel).length) notes.push('Frozen cache admitted underfunded debits; native production still proceeds.');
  return { state, salts, powerGenerated, collected, fuelUsed, fuelQuoted, unpaidFuel, storageBalances, slots, seconds, stopped,
    supplyLimited: slots.some(slot => slot.supplyLimitedCycles > 0), work,
    partial: !!input.partial, notes };
}
