// ===== SAVE CONTEXT =====
// Captures all save-derived constants needed by the sim path into a single
// passable object.  When provided to makeCtx / unifiedSim / optimizers, they
// no longer read global mutable state from state.js.
//
// Usage:
//   import { buildSaveContext } from './save/context.js';
//   const saveCtx = buildSaveContext();      // capture once after loading save
//   const result  = await unifiedSim(config, saveCtx);  // fully deterministic

import {
  calcAllBonusMultiWith,
  computeShapesOwnedAt,
  simTotalExpWith,
} from '../sim-math.js';
import { computeGridPointsBreakdown } from '../stats/systems/w7/research-math.js';
import { buildEventShopArray, buildSuperBitArray, buildEmporiumArray, ribbonBonusAt, cloudBonus } from '../game-helpers.js';
import { buildMhqArray } from '../stats/systems/w7/minehead.js';
import { buildRogArray } from '../stats/systems/w7/sushi.js';
import { saveData } from '../state.js';
import { saveGlobalTime, tournamentDay, optionsListData, numCharacters } from './data.js';
import { companionBonusForSave, companionLevel2 } from '../stats/data/common/companions.js';
import { researchGridPointsTaskLevel } from '../stats/data/w7/tasks.js';
import { jellyRewardBonus } from '../stats/data/w7/jelly-operator.js';
import { hasBundle } from '../stats/systems/w7/menagerie.js';
import { oreMunchBonus, celestialSkullBonus } from '../stats/systems/common/account-progress.js';

function _researchMastery() {
  return {
    unlocked: Number(saveData.riftData?.[0]) >= 15,
    level: Number(saveData.researchLevel) || 0,
    levels: Array.from({ length: numCharacters || saveData.lv0AllData?.length || 0 },
      (_, ci) => Number(saveData.lv0AllData?.[ci]?.[20]) || 0),
  };
}

/**
 * Snapshot every save-derived value the sim path needs.
 * The returned object is safe to store and reuse for multiple sim runs
 * against the same save data.
 */
export function buildSaveContext() {
  const eventShopStr = saveData.cachedEventShopStr;
  const gamingData12 = saveData.gamingData[12];
  const ninjaData102_9 = saveData.ninjaData?.[102]?.[9];
  const olaStr379 = saveData.olaData[379];
  const mineFloor = saveData.stateR7[4] || 0;
  const jellyResearchMulti = [0, 23, 46, 54].reduce(
    (multi, index) => multi * (1 + jellyRewardBonus(saveData, index) / 100),
    1
  );

  return {
    // Server variable for research EXP curve
    serverVarResXP: saveData.serverVarResXP,

    // Companion booleans
    companionHas55: saveData.companionIds.has(55),
    companionHas54: saveData.companionIds.has(54),
    companionHas0:  saveData.companionIds.has(0),
    companionHas153: saveData.companionIds.has(153),
    companion54Level2: companionLevel2(54, saveData),
    companion153Level2: companionLevel2(153, saveData),
    companion55Value: companionBonusForSave(55, saveData),
    cachedComp0DivOk: saveData.cachedComp0DivOk,

    // Cached scalars used by makeCtx
    comp52TrueMulti: saveData.comp52TrueMulti,
    cachedStickerFixed: saveData.cachedStickerFixed,
    cachedBoonyCount: saveData.cachedBoonyCount,
    cachedEvShop37: saveData.cachedEvShop37,
    cachedExtPctExSticker: saveData.cachedExtPctExSticker,
    cachedSpelunkyUpg7: saveData.cachedSpelunkyUpg7,
    cachedResearchExp: saveData.cachedResearchExp,

    // Pre-computed shop/minehead constants (avoid global-reading functions)
    // Pre-computed lookup arrays (avoid per-call string searches)
    evShop: buildEventShopArray(eventShopStr),
    sb: buildSuperBitArray(gamingData12),
    emp: buildEmporiumArray(ninjaData102_9),
    cbGridAll: cloudBonus(71, saveData.weeklyBossData) + cloudBonus(72, saveData.weeklyBossData) + cloudBonus(76, saveData.weeklyBossData),
    ribbon100: ribbonBonusAt(100, saveData.ribbonData, olaStr379, saveData.weeklyBossData, undefined, jellyRewardBonus(saveData, 60)),
    mhq: buildMhqArray(mineFloor),

    // Button & Killroy research multipliers
    button0: saveData.cachedButtonBonus0,
    btnBaseNoGrid: saveData.cachedBtnBaseNoGrid,
    killroy5: saveData.cachedKillroy5,
    dream14: saveData.cachedDream14,
    cglunko11: saveData.cachedCglunko11,
    fountain2_16: saveData.cachedFountain2_16,
    royalResearch: saveData.cachedRoyalResearch,
    stickerMultiplicative: saveData.cachedStickerMultiplicative ? 1 : 0,
    arcade63: saveData.cachedArcade63 || 0,
    clamWork9: saveData.cachedClamWork9 || 0,
    menagerieB3: saveData.cachedMenagerieB3 || 0,
    researchEquipmentMulti: saveData.cachedResearchEquipmentMulti || 1,
    bundleBanM: hasBundle(saveData, 'ban_m'),
    bundleBanK: hasBundle(saveData, 'ban_k'),
    jellyResearchMulti,
    jellyInsightPct: jellyRewardBonus(saveData, 7),
    jellyKaleiPct: jellyRewardBonus(saveData, 25),
    jellyGridPoint4: jellyRewardBonus(saveData, 4),
    jellyGridPoint57: jellyRewardBonus(saveData, 57),
    jellyObservationMaxRoll: jellyRewardBonus(saveData, 12),
    researchMastery: _researchMastery(),
    oreMunchResearch: oreMunchBonus(saveData, 1, 3),
    celestialResearch: celestialSkullBonus(optionsListData[670], 2),

    // Sushi RoG bonuses (full precomputed array)
    rog: buildRogArray(saveData.cachedUniqueSushi),
    sailingArt37: saveData.cachedSailingArt37,
    researchGridPointsTaskLevel: researchGridPointsTaskLevel(saveData),
    cachedUniqueSushi: saveData.cachedUniqueSushi,

    // Mutable-array defaults (used as fallbacks in unifiedSim when config
    // doesn't override).  Stored as references - callers .slice() before mutation.
    gridLevels: saveData.gridLevels,
    insightLvs: saveData.insightLvs,
    insightProgress: saveData.insightProgress,
    occFound: saveData.occFound,
    shapeOverlay: saveData.shapeOverlay,
    magData: saveData.magData,
    magnifiersOwned: saveData.magnifiersOwned,
    researchLevel: saveData.researchLevel,
    magMaxPerSlot: saveData.magMaxPerSlot,
    shapePositions: saveData.shapePositions,
    cachedFailedRolls: saveData.cachedFailedRolls,
    glimboTrades: (saveData.research?.[12] || []).reduce((sum, value) => sum + Math.round(Math.max(0, Number(value) || 0)), 0),
    observationRollsRemaining: Number(saveData.research?.[7]?.[2]) || 0,

    // Shape cache (mutable - updated in-place during sim)
    shapeTiers: saveData.shapeTiers,
    covLUTCache:  saveData._covLUTCache,
    covLUTCacheN: saveData._covLUTCacheN,



    // Display-only (not used by sim math, but handy for callers)
    externalResearchPct: saveData.externalResearchPct,

    // Server time (Unix epoch seconds) — used to compute tournament reset offset
    saveGlobalTime: saveGlobalTime,

    // Tournament: OLA[511] = last registered tournament day + 1
    tourneyLastDay: Number(optionsListData?.[511]) || 0,
    // OLA[496] = client-cached getTournamentDay() (updated when tournament menu opens)
    tourneyCachedDay: Number(optionsListData?.[496]) || 0,
    // Game's internal tournament day counter (from tournament.global.T) — can be stale
    tournamentDay: tournamentDay,
  };
}

// ===== Sim context factory =====
// When sc (saveCtx) is provided, builds from it instead of the global saveData.
// This is required for Web Workers where saveData is a separate, unpopulated module.

export function makeSimCtx(gl, sc) {
  if (sc) {
    const hasComp55 = sc.companionHas55;
    const hasComp0DivOk = sc.companionHas0 && sc.cachedComp0DivOk;
    return {
      abm: calcAllBonusMultiWith(gl, hasComp55, hasComp0DivOk, sc.cbGridAll, (sc.rog && sc.rog[53]) || 0, sc.companion55Value),
      c52:            sc.comp52TrueMulti,
      stickerFixed:   sc.cachedStickerFixed,
      boonyCount:     sc.cachedBoonyCount,
      evShop37:       sc.cachedEvShop37,
      extPctExSticker:sc.cachedExtPctExSticker,
      hasComp55,
      companion55Value: sc.companion55Value,
      hasComp0DivOk,
      hasComp54:      sc.companionHas54,
      companionHas153: sc.companionHas153,
      evShop:         sc.evShop || [],
      sb:             sc.sb || [],
      emp:            sc.emp || [],
      cbGridAll:      sc.cbGridAll,
      rog:            sc.rog || [],
      mhq:           sc.mhq || [],
      spelunkyUpg7:   sc.cachedSpelunkyUpg7,
      serverVarResXP: sc.serverVarResXP,
      button0:        sc.button0 || 0,
      btnBaseNoGrid:  sc.btnBaseNoGrid || 0,
      killroy5:       sc.killroy5 ?? 1,
      dream14:        sc.dream14 || 0,
      cglunko11:      sc.cglunko11 || 0,
      fountain2_16:   sc.fountain2_16 || 0,
      companion54Level2: sc.companion54Level2 || 0,
      royalResearch: sc.royalResearch || 1,
      stickerMultiplicative: sc.stickerMultiplicative ? 1 : 0,
      arcade63:       sc.arcade63 || 0,
      clamWork9:      sc.clamWork9 || 0,
      menagerieB3:    sc.menagerieB3 || 0,
      researchEquipmentMulti: sc.researchEquipmentMulti || 1,
      banM:           sc.bundleBanM ? 1 : 0,
      jellyResearchMulti: sc.jellyResearchMulti || 1,
      jellyInsightPct: sc.jellyInsightPct || 0,
      jellyKaleiPct: sc.jellyKaleiPct || 0,
      researchMastery: sc.researchMastery,
      oreMunchResearch: sc.oreMunchResearch || 0,
      celestialResearch: sc.celestialResearch || 1,
    };
  }

  const mineFloor = saveData.stateR7[4] || 0;
  const eventShopStr = saveData.cachedEventShopStr;
  const gamingData12 = saveData.gamingData[12];
  const ninjaData102_9 = saveData.ninjaData?.[102]?.[9];

  const hasComp55 = saveData.companionIds.has(55);
  const hasComp0DivOk = saveData.companionIds.has(0) && saveData.cachedComp0DivOk;
  const _cbGridAll = cloudBonus(71, saveData.weeklyBossData) + cloudBonus(72, saveData.weeklyBossData) + cloudBonus(76, saveData.weeklyBossData);
  const _rog = buildRogArray(saveData.cachedUniqueSushi);
  return {
    abm: calcAllBonusMultiWith(gl, hasComp55, hasComp0DivOk, _cbGridAll, _rog[53] || 0, companionBonusForSave(55, saveData)),
    c52:            saveData.comp52TrueMulti,
    stickerFixed:   saveData.cachedStickerFixed,
    boonyCount:     saveData.cachedBoonyCount,
    evShop37:       saveData.cachedEvShop37,
    extPctExSticker:saveData.cachedExtPctExSticker,
    hasComp55,
    companion55Value: companionBonusForSave(55, saveData),
    hasComp0DivOk,
    hasComp54:      saveData.companionIds.has(54),
    companionHas153: saveData.companionIds.has(153),
    evShop:         buildEventShopArray(eventShopStr),
    sb:             buildSuperBitArray(gamingData12),
    emp:            buildEmporiumArray(ninjaData102_9),
    cbGridAll:      _cbGridAll,
    rog:            _rog,
    mhq:           buildMhqArray(mineFloor),
    spelunkyUpg7:   saveData.cachedSpelunkyUpg7,
    serverVarResXP: saveData.serverVarResXP,
    dream14:        saveData.cachedDream14 || 0,
    button0:        saveData.cachedButtonBonus0 || 0,
    btnBaseNoGrid:  saveData.cachedBtnBaseNoGrid || 0,
    killroy5:       saveData.cachedKillroy5 ?? 1,
    cglunko11:      saveData.cachedCglunko11 || 0,
    fountain2_16:   saveData.cachedFountain2_16 || 0,
    companion54Level2: companionLevel2(54, saveData),
    royalResearch: saveData.cachedRoyalResearch || 1,
    stickerMultiplicative: saveData.cachedStickerMultiplicative ? 1 : 0,
    arcade63:       saveData.cachedArcade63 || 0,
    clamWork9:      saveData.cachedClamWork9 || 0,
    menagerieB3:    saveData.cachedMenagerieB3 || 0,
    researchEquipmentMulti: saveData.cachedResearchEquipmentMulti || 1,
    banM:           hasBundle(saveData, 'ban_m'),
    jellyResearchMulti: [0, 23, 46, 54].reduce(
      (multi, index) => multi * (1 + jellyRewardBonus(saveData, index) / 100),
      1
    ),
    jellyInsightPct: jellyRewardBonus(saveData, 7),
    jellyKaleiPct: jellyRewardBonus(saveData, 25),
    researchMastery: _researchMastery(),
    oreMunchResearch: oreMunchBonus(saveData, 1, 3),
    celestialResearch: celestialSkullBonus(optionsListData[670], 2),
  };
}

export function getResearchCurrentExp(_saveCtx) {
  if (_saveCtx && _saveCtx.cachedResearchExp !== undefined) return _saveCtx.cachedResearchExp;
  return saveData.cachedResearchExp;
}

export function computeShapesOwned(rLv, gl, _saveCtx) {
  return computeShapesOwnedAt(rLv, makeSimCtx(gl, _saveCtx));
}

export function computeGridPointsAvailable(rLv, gl, bonusPts) {
  return computeGridPointsBreakdown(rLv, gl, bonusPts).finalFree;
}

export function getGridPointsBreakdown(rLv, gl, bonusPts) {
  return computeGridPointsBreakdown(rLv, gl, bonusPts);
}

export function simTotalExp(opts, _saveCtx) {
  const { gridLevels: gl, shapeOverlay: so, magData: md, insightLvs: il, occFound: occ, researchLevel: rLv } = opts;
  const ctx = makeSimCtx(gl, _saveCtx);
  return simTotalExpWith(gl, so, md, il, occ, rLv, ctx, true);
}
