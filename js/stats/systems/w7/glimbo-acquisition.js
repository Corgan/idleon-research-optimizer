// ===== GLIMBO ACQUISITION PROJECTIONS (W7) =====
import { readRawKey, rowValues } from '../common/combat-sim-setup.js';
import { eventShopOwned } from '../../../game-helpers.js';
import { anvilStorageSlots } from '../w1/anvil.js';
import { trappingCollection } from '../w3/trapping.js';
import { worshipClaimOutcome } from '../w3/worship-td.js';
import { combatFarmingMaps } from '../common/combat-farming.js';
import { mapDropProfile } from '../common/combat-sim-map-drops.js';

export function glimboAcquisitionMaps(raw, ci, material) {
  const keys = material ? [material] : ['Coral3', 'Coral4', 'w7B1b', 'w7B11b', 'SilverPen'];
  return combatFarmingMaps(raw, ci).filter(map => {
    const profile = mapDropProfile(map.mapIdx, map.holeCavern == null ? undefined
      : ({ 8: 'caveB', 14: 'caveC', 17: 'caveD' })[map.holeCavern]);
    return keys.some(key => profile.items[key])
      || (!material || material === 'Quest110')
        && Object.keys(profile.items).some(key => key.startsWith('EquipmentStatues'));
  });
}

export function glimboAcquisitionNumber(value, name, minimum = 0) {
  if (!['number', 'string'].includes(typeof value) || value === ''
    || !Number.isFinite(Number(value)) || Number(value) < minimum)
    throw new Error(name + ' is missing or invalid.');
  return Number(value);
}

export function glimboRawValue(raw, key, path = []) {
  let value = readRawKey(raw, key);
  const decode = value => {
    if (typeof value !== 'string') return value;
    try { return JSON.parse(value); }
    catch { throw new Error('Invalid saved JSON: ' + key); }
  };
  for (const index of path) value = decode(value)?.[index];
  return decode(value);
}

export function glimboStorageSlots(S, raw) {
  const slots = anvilStorageSlots(S, glimboRawValue(raw, 'InvStorageUsed'));
  const chest = S.itemQuantityData?.chest;
  if (!chest?.available || !Number.isInteger(slots) || slots > chest.order.length)
    throw new Error('Unlocked storage quantities are unavailable.');
  return slots;
}

export function glimboMaterialStock(S, raw, ci, material, storageSlots = glimboStorageSlots(S, raw)) {
  const inv = S.itemQuantityData?.inventories?.[ci], chest = S.itemQuantityData?.chest;
  if (!inv?.available || !chest?.available) throw new Error('Inventory/storage quantity pairs are unavailable.');
  const bags = glimboRawValue(raw, 'InvBagsUsed_' + ci);
  if (!bags || typeof bags !== 'object') throw new Error('Saved inventory expansions are unavailable.');
  const options = readRawKey(raw, 'OptionsListAccount') ?? readRawKey(raw, 'OptLacc');
  if (typeof options?.[311] !== 'string') throw new Error('Event Shop inventory-slot metadata is unavailable.');
  const bundle = key => Number(S.bundlesData?.[key]) === 1 ? 1 : 0;
  let invSlots = 16 + Math.round(3 * eventShopOwned(12, options[311])
    + (8 * bundle('bon_f') + (15 * bundle('bon_x') + (19 * bundle('bon_y') + 2 * eventShopOwned(59, options[311])))));
  for (const [key, value] of Object.entries(bags))
    if (key !== 'length') invSlots += glimboAcquisitionNumber(value, 'Inventory expansion');
  invSlots = Math.min(112, Math.round(invSlots + 5 * bundle('bun_i')));
  if (invSlots > inv.order.length || storageSlots > chest.order.length)
    throw new Error('Unlocked slots exceed saved inventory/storage data.');
  const sum = (pair, slots) => {
    let total = 0;
    for (let i = 0; i < slots; i++) if (pair.order[i] === material)
      total += glimboAcquisitionNumber(pair.quantity[i], material + ' quantity');
    if (!Number.isFinite(total)) throw new Error('Material stock overflow.');
    return total;
  };
  const inventory = sum(inv, invSlots), storage = sum(chest, storageSlots);
  let refinery = 0;
  if (material.startsWith('Refinery')) {
    const keys = rowValues(glimboRawValue(raw, 'Refinery', [1]));
    const quantities = rowValues(glimboRawValue(raw, 'Refinery', [2]));
    if (keys.length !== 8 || quantities.length !== 8) throw new Error('Refinery salt buffers are unavailable.');
    const index = keys.indexOf(material);
    if (index >= 0) refinery = glimboAcquisitionNumber(quantities[index], 'Stored salt');
  }
  return { inventory, storage, refinery, total: inventory + storage + refinery };
}

export function glimboTrapTimeline(traps, inputs, seconds, target) {
  seconds = glimboAcquisitionNumber(seconds, 'Projection seconds');
  const events = [], pending = [];
  let acquired = 0;
  if (target) glimboAcquisitionNumber(target.shortfall, 'Material shortfall');
  for (const trap of traps) {
    if (target && trap.key !== target.material && trap.key + 'A' !== target.material) continue;
    const duration = glimboAcquisitionNumber(trap.seconds, 'Saved trap duration');
    if (duration <= 50) continue;
    const progress = glimboAcquisitionNumber(trap.progress, 'Saved trap progress');
    const reward = trappingCollection(trap, inputs, { mode: 'all' });
    const first = Math.max(0, duration - progress);
    pending.push({ time: first, first, duration, trap, reward });
  }
  while (pending.length) {
    const time = Math.min(...pending.map(row => row.time));
    if (time > seconds || target && acquired >= target.shortfall) break;
    for (const row of pending) if (row.time === time) {
      if (events.length >= 10000) throw new Error('Trap projection exceeds 10000 collections.');
      const event = { seconds: time, key: row.trap.key, quantity: row.reward.quantity,
        rareKey: row.trap.key + 'A', rareQuantity: row.reward.rareExpected,
        initial: row.first === 0 && time === 0 };
      events.push(event);
      if (target) acquired = glimboAcquisitionNumber(acquired + (event.key === target.material
        ? event.quantity : event.rareKey === target.material ? event.rareQuantity : 0), 'Trap reward total');
      row.time += row.duration;
    }
  }
  return events;
}

export function glimboWorshipTimeline(input, seconds, checkinSeconds, resetSeconds, shortfall) {
  seconds = glimboAcquisitionNumber(seconds, 'Projection seconds');
  checkinSeconds = glimboAcquisitionNumber(checkinSeconds, 'Worship check-in seconds', 121);
  resetSeconds = glimboAcquisitionNumber(resetSeconds, 'Daily reset countdown');
  let charge = glimboAcquisitionNumber(input.charge, 'Saved Worship charge');
  const cap = glimboAcquisitionNumber(input.chargeMax, 'Worship charge capacity', 1);
  const speed = glimboAcquisitionNumber(input.worshipSpeed, 'Worship charge per hour');
  const best = glimboAcquisitionNumber(input.bestWaves?.[7], 'Soul 8 best wave', 5);
  const bonus = glimboAcquisitionNumber(input.msaBonus, 'First All Quick bonus');
  if (typeof input.msaUsed !== 'boolean') throw new Error('First All Quick flag is unavailable.');
  let used = input.msaUsed, reset = resetSeconds, elapsed = 0, acquired = 0;
  if (shortfall != null) glimboAcquisitionNumber(shortfall, 'Material shortfall');
  const events = [];
  if (shortfall == null && Math.floor(seconds / checkinSeconds) > 10000) throw new Error('Worship projection exceeds 10000 check-ins.');
  for (let time = 0; time <= seconds; time += checkinSeconds) {
    if (events.length >= 10000) throw new Error('Worship projection exceeds 10000 check-ins.');
    charge = time === 0 ? charge : Math.min(cap, charge + speed * ((time - elapsed) / 3600));
    elapsed = time;
    if (reset <= time) {
      used = false;
      reset += (1 + Math.floor((time - reset) / 86400)) * 86400;
    }
    const msa = !used && bonus >= 1 ? 1 + bonus / 100 : 1;
    const claim = worshipClaimOutcome({ ...input, msa }, 7, best, charge).all;
    if (!claim.complete) throw new Error('Worship All Quick exceeded its native pass limit.');
    charge = claim.remainingCharge;
    if (msa > 1) used = true;
    events.push({ seconds: time, quantity: claim.souls, initial: time === 0,
      charge, batches: claim.batches, msa });
    acquired = glimboAcquisitionNumber(acquired + claim.souls, 'Worship reward total');
    if (shortfall != null && acquired >= shortfall) break;
  }
  return events;
}

export function glimboTimelineOutcome(events, material, shortfall, untilTarget = false) {
  shortfall = glimboAcquisitionNumber(shortfall, 'Material shortfall');
  let quantity = 0, initial = 0, etaSeconds = shortfall === 0 ? 0 : null;
  for (const event of events) {
    if (untilTarget && etaSeconds != null && event.seconds > etaSeconds) break;
    const gain = event.key == null || event.key === material ? event.quantity
      : event.rareKey === material ? event.rareQuantity : 0;
    quantity += glimboAcquisitionNumber(gain, 'Projected reward');
    if (event.initial) initial += gain;
    if (etaSeconds == null && quantity >= shortfall) etaSeconds = event.seconds;
  }
  if (!Number.isFinite(quantity)) throw new Error('Projection reward overflow.');
  return { quantity, initial, generated: quantity - initial, etaSeconds };
}
