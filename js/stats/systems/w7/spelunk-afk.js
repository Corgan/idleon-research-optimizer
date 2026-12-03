// ===== SPELUNKING CHAPTER AFK PAGES (W7) =====
// Capture from the currently loaded save/module stores; never load or mutate a save.
// Main-resource generation only: no reading, EXP, rare drops or pickup settlement.
import '../../registry.js';
import * as D from '../../../save/data.js';
import { createStatContext } from '../../stat-context.js';
import { MONSTERS } from '../../data/game/monsters.js';
import { ITEMS } from '../../data/game/items.js';
import { SpelunkingOverworldZones } from '../../data/game/custommaps.js';
import { getCharacterMapEvidence } from '../common/map-access.js';
import { gatheringHarvestChance } from '../common/gathering.js';
import { computeAllSkillProwess } from '../../defs/skill-exp.js';
import { talent, maxTalentBonusDetail } from '../common/talent.js';
import { etcBonus } from '../common/etcBonus.js';
import { computeVialByKey, finalBubbleValByKey } from '../w2/alchemy.js';
import { mainframeBonus } from '../w4/lab.js';
import { computePrayerReal } from '../w3/prayer.js';
import { chapterBonus } from './spelunking.js';
import { jellyRewardBonus } from '../../data/w7/jelly-operator.js';
import { readRawKey, characterOptions } from '../common/combat-sim-setup.js';

function _number(value, name) {
  const raw = value && typeof value === 'object' ? value.val ?? value.value : value;
  if (value?.unavailable || value?.notApplicable || raw == null || typeof raw === 'boolean' || raw === ''
      || !Number.isFinite(Number(raw))) throw new Error(name + ' is unavailable or invalid.');
  return Number(raw);
}

function _locations() {
  return Object.entries(SpelunkingOverworldZones).map(([map, encoded]) => {
    const [node, key] = String(encoded).split(',');
    const def = MONSTERS[key];
    if (def?.AFKtype !== 'SPELUNKING' || !ITEMS[key]) return null;
    return { mapIdx: Number(map), node: Number(node), key, item: key,
      chapter: Number(key.replace('Spelunking', '')), name: def.Name.replaceAll('_', ' '),
      defence: Number(def.Defence) };
  }).filter(Boolean);
}

export function spelunkAfkLocations(S, ci, { accessibleOnly = false } = {}) {
  const snapshot = { saveData: S, klaData: D.klaData, currentMapData: D.currentMapData,
    currentMapDataAvailable: D.currentMapDataAvailable, charClassData: D.charClassData };
  return _locations().map(location => {
    const known = D.klaData[ci]?.length > 0 || D.currentMapDataAvailable[ci] === true;
    const evidence = known ? getCharacterMapEvidence(ci, location.mapIdx, snapshot) : null;
    return { ...location, accessible: evidence ? evidence.accessible || evidence.current : null,
      accessReason: evidence?.evidence || (known ? 'No saved access evidence.' : 'Saved map access is missing.') };
  }).filter(location => !accessibleOnly || location.accessible === true);
}

export function spelunkAfkInputs(S, ci, { mapIdx, afkTarget, rawSave } = {}) {
  const result = { available: false, unavailable: true, partial: false, reasons: [],
    charIdx: ci, mapIdx: null, target: null, key: null, item: null, chapter: null,
    efficiency: null, speed: null, chance: null, prowess: null, multi: null,
    ore: null, afk: null, hourly: null, prayerCap: null };
  const reasons = result.reasons;
  const requireNumber = (value, name) => {
    try { return _number(value, name); }
    catch (error) { reasons.push(error.message); return null; }
  };
  const requireRow = (value, name) => {
    if (!value || typeof value !== 'object')
      reasons.push('Saved ' + name + ' is missing or invalid.');
  };
  const requireRaw = (key, path = [], numeric = false) => {
    if (!rawSave) return;
    let value = readRawKey(rawSave, key);
    for (const index of path) {
      if (typeof value === 'string') {
        try { value = JSON.parse(value); }
        catch { value = undefined; }
      }
      value = value && typeof value === 'object' ? value[index] : undefined;
    }
    if (typeof value === 'string') {
      try { value = JSON.parse(value); }
      catch { value = undefined; }
    }
    if (numeric) requireNumber(value, key + path.map(index => '[' + index + ']').join(''));
    else requireRow(value, key + path.map(index => '[' + index + ']').join(''));
  };
  const requireTalent = (index, id) => {
    const key = 'SL_' + index;
    const row = readRawKey(rawSave, key);
    requireRow(row, key);
    if (row && typeof row === 'object' && row[id] != null)
      requireNumber(row[id], key + '[' + id + ']');
  };
  if (!Number.isInteger(ci) || ci < 0 || !S) {
    reasons.push('A saved character context is required.');
    return result;
  }
  for (const key of ['Rift', 'Meals', 'AchieveReg', 'Lab', 'StampLv', 'CauldronInfo',
    'CardEquip_' + ci, 'Prayers_' + ci]) requireRaw(key);
  if (!rawSave) {
    reasons.push('Raw-save presence is unverified; empty loader rows do not establish saved inputs.');
    return result;
  }
  const validationStart = 0;
  const map = requireNumber(mapIdx ?? (D.currentMapDataAvailable[ci] ? D.currentMapData[ci] : null),
    'CurrentMap_' + ci);
  const key = afkTarget ?? D.afkTargetData[ci];
  const location = _locations().find(row => row.mapIdx === map && row.key === key);
  if (!location) reasons.push('The map/AFK target is not a native Spelunking chapter location.');
  else Object.assign(result, { mapIdx: map, target: key, key, item: location.item,
    chapter: location.chapter });

  // Loader defaults cannot establish that an absent native row was really zero.
  requireNumber(S.lv0AllData?.[ci]?.[19], 'Lv0_' + ci + '[19]');
  requireRaw('Lv0_' + ci, [19], true);
  requireTalent(ci, 637);
  for (const [row, indices] of [[8, [0, 1, 2, 4]], [5, [56]], [11, [2]],
    [18, [7]], [45, [5]]])
    for (const index of indices) {
      requireNumber(S.spelunkData?.[row]?.[index], 'Spelunk[' + row + '][' + index + ']');
      requireRaw('Spelunk', [row, index], true);
    }
  requireRaw('Research', [7, 9], true);
  requireRaw('Sailing', [3, 35], true);
  requireNumber(S.research?.[7]?.[9], 'Research[7][9]');
  requireNumber(S.sailingData?.[3]?.[35], 'Sailing[3][35]');
  requireRow(S.riftData, 'Rift');
  requireRow(S.mealsData?.[0], 'Meals[0]');
  requireRow(S.achieveRegData, 'AchieveReg');
  requireRow(D.labData, 'Lab');
  requireRow(D.stampLvData, 'StampLv');
  for (let cauldron = 0; cauldron < 5; cauldron++)
    requireRow(D.cauldronInfoData[cauldron], 'CauldronInfo[' + cauldron + ']');
  if (D.optionsListData[384] == null) reasons.push('Saved account option 384 (Prisma flags) is missing.');
  const presence = D.combatAfkInputDataAvailable[ci];
  if (!presence?.equipment) reasons.push('Saved EquipOrder_' + ci + ' is missing.');
  if (!presence?.equipmentQty) reasons.push('Saved EquipQTY_' + ci + ' is missing.');
  if (!presence?.buffs) reasons.push('Saved BuffsActive_' + ci + ' is missing.');
  if (!presence?.foodSlots) reasons.push('Saved FoodSlO_' + ci + ' is missing.');
  requireRow(D.cardEquipData[ci], 'CardEquip_' + ci);
  requireRow(D.equipOrderData[ci], 'EquipOrder_' + ci);
  requireRow(D.equipQtyData[ci], 'EquipQTY_' + ci);
  requireRow(D.prayersPerCharData[ci], 'Prayers_' + ci);
  if ((D.prayersPerCharData[ci] || []).some(id => Number(id) === 2))
    requireNumber(S.prayOwnedData?.[2], 'PrayOwned[2]');
  // Account-best talent 237 must not silently ignore an incomplete real roster.
  const roster = rawSave ? characterOptions(rawSave).map(row => row.ci)
    : Array.from({ length: D.numCharacters }, (_, index) => index);
  if (!roster.includes(ci)) reasons.push('Selected character is not in the saved roster.');
  for (const index of roster) {
    requireRow(S.lv0AllData[index], 'Lv0_' + index);
    requireRaw('Lv0_' + index);
    requireTalent(index, 237);
    requireRaw('Spelunk', [20 + index]);
    requireRaw('Spelunk', [32 + index]);
    requireRow(S.spelunkData?.[20 + index], 'Spelunk[' + (20 + index) + ']');
    requireRow(S.spelunkData?.[32 + index], 'Spelunk[' + (32 + index) + ']');
  }
  if (reasons.length > validationStart) return result;

  try {
    const ctx = createStatContext({ saveData: S, charIdx: ci, mapIdx: map,
      layer1: { skillType: 'Spelunking', afkTarget: key } });
    const read = (value, name) => {
      if (value?.partial) {
        result.partial = true;
        if (value.reason && !reasons.includes(value.reason)) reasons.push(value.reason);
      }
      return _number(value, name);
    };
    const efficiency = read(ctx.resolve('skill-efficiency'), 'Spelunking efficiency');
    const afk = read(ctx.resolve('skill-afk'), 'Spelunking AFK rate');
    const prowess = read(computeAllSkillProwess(ci, ctx), 'Spelunking prowess');
    const t637 = read(talent.resolve(637, ctx), 'Talent 637');
    const equipment = read(etcBonus.resolve('61', ctx), 'Equipment skill speed');
    const jewel = read(mainframeBonus(112, S), 'Mainframe 112');
    const vial = read(computeVialByKey('7spelunkspd', S, ci), 'Spelunking speed vial');
    const chapter = read(chapterBonus(0, 2, S), 'Chapter reading speed');
    const t237 = read(maxTalentBonusDetail(237, ci, S, { mode: 2 }), 'Account-best talent 237 tab 2');
    // SpelunkingSpeed / MultiOre, source 92752-92753: keep the nested additive pool.
    const speed = Math.max(2, 40 / (1 + (t637 + (equipment
      + (Math.round(jewel / 20) + (vial + (chapter + t237))))) / 100));
    const multi = Math.min(100, 2 + (read(finalBubbleValByKey('W11', ci, S), 'Processed W11')
      + read(jellyRewardBonus(S, 47), 'Jelly reward 47')));
    const chance = gatheringHarvestChance(efficiency, location.defence);
    const ore = Math.floor(Math.max(Math.pow(efficiency / (10 * location.defence), .25 + prowess), 1));
    // HourlyKillRate("Spelunking"), source 66928: no +.4, attack factor or /1.15.
    const hourly = Math.round(3600 / speed * Math.min(1, chance));
    const prayer = read(computePrayerReal(2, 1, ci, S), 'Prayer 2 curse');
    if (![efficiency, speed, chance, prowess, multi, ore, afk, hourly].every(Number.isFinite)
        || efficiency < 0 || speed < 2 || afk < 0 || multi < 0 || prowess < 0)
      throw new Error('Spelunking AFK inputs exceed valid numeric limits.');
    Object.assign(result, { available: true, unavailable: false,
      efficiency, speed, chance, prowess, multi, ore, afk, hourly, prayerCap: prayer > 2 });
    // These shared pools lack loader presence flags: an empty default does not
    // verify that the account really owns none of their bonuses.
    for (const field of ['gemItemsData', 'guildData', 'arcadeUpgData', 'summonData',
      'holesData', 'vaultData', 'ninjaData', 'breedingData', 'atomsData',
      'divinityAllData', 'arcaneData', 'compassData', 'statueData',
      'bribeStatusData', 'tasksGlobalData']) {
      if (!S[field] || typeof S[field] !== 'object' || !Object.keys(S[field]).some(key => key !== 'length')) {
        result.partial = true;
        reasons.push('Shared skill input ' + field + ' is missing or empty; its neutral fallback is unverified.');
      }
    }
    if (!S.cards0Data || typeof S.cards0Data !== 'object' || (rawSave && readRawKey(rawSave, 'Cards0') == null)) {
      result.partial = true;
      reasons.push('Cards0 is missing or empty; zero card bonuses are unverified.');
    }
  } catch (error) {
    result.available = false;
    result.unavailable = true;
    reasons.push(error.message);
  }
  return result;
}

export function spelunkAfkClaim(input, seconds) {
  seconds = _number(seconds, 'Claim seconds');
  if (seconds < 0) throw new Error('Claim seconds must be nonnegative.');
  const result = { available: false, eligible: seconds > 120, partial: !!input?.partial,
    reasons: [...(input?.reasons || [])], target: input?.target ?? null,
    item: input?.item ?? null, mapIdx: input?.mapIdx ?? null,
    creditedSeconds: null, pages: null, count: null, hourlyQuantity: null, harvests: null };
  if (!input?.available || input.unavailable || typeof input.prayerCap !== 'boolean') {
    result.reasons.push('Spelunking AFK inputs are unavailable.');
    return result;
  }
  const hourly = _number(input.hourly, 'Hourly harvests');
  const afk = _number(input.afk, 'AFK rate');
  const multi = _number(input.multi, 'Multi-page percentage');
  const ore = _number(input.ore, 'Pages per harvest');
  if (hourly < 0 || afk < 0 || multi < 0 || ore < 1)
    throw new Error('Invalid Spelunking AFK claim inputs.');
  const creditedSeconds = seconds > 120 ? (input.prayerCap
    ? Math.min(Math.round(seconds), 36000) : Math.round(seconds)) : 0;
  const hourlyQuantity = Math.floor(hourly * afk * (1 + multi / 100) * ore);
  const pages = Math.floor(creditedSeconds / 3600 * hourlyQuantity);
  const harvests = Math.floor(creditedSeconds / 3600 * hourly * afk);
  if (![creditedSeconds, hourlyQuantity, pages, harvests].every(Number.isFinite))
    throw new Error('Spelunking AFK claim exceeds finite numeric limits.');
  return { ...result, available: true, creditedSeconds, hourlyQuantity, pages, count: pages, harvests };
}
