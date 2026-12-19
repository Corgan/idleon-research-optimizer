// ===== GALLERY SYSTEM (W7) =====
// Nametag/PremHat bonus systems.

import { node } from '../../node.js';
import { label } from '../../entity-names.js';
import { optionsListData, labData, klaData } from '../../../save/data.js';
import { computeCardLv } from '../common/cards.js';
import { NAMETAG_TIER_SCALE } from '../../data/common/nametag.js';
import { NAMETAG_DR, NAMETAG_NAMES, TROPHY_DR, TROPHY_NAMES,
  PREMHAT_DR, PREMHAT_NAMES, CAPE_UQ, CAPE_NAMES, GALLERY_STAT_FOR_ID } from '../../data/w7/gallery.js';
import { mineheadBonusQTY } from './minehead.js';
import { rogBonusQTY } from './sushi.js';
import { legendPTSbonus } from './spelunking.js';
import { eventShopOwned, emporiumBonus } from '../../../game-helpers.js';
import { companionBonusForSave, companionLevel2 } from '../../data/common/companions.js';
import { GALLERY_TROPH_CHIP_MULTI } from '../../data/game-constants.js';
import { bubbleBonusY13 } from '../w2/alchemy.js';
import { hasBundle } from './menagerie.js';

// GalleryBonusMulti: 1 + (3*Spelunk[13][4] + 10*chipBonuses("troph") + 3*ClamWorkBonus(7)
//   + KillroyBonuses(3) + min(20, AlchBubbles.Y13) + min(CardLv("w7a11"), 10) + Companions(49)) / 100
// GalleryBonusMulti: 1 + (3*GalleryLv + 10*chipBonuses("troph") + 3*ClamWorkBonus(7)
//   + KillroyBonuses(3) + min(20, AlchBubbles.Y13) + min(CardLv("w7a11"), 10) + Companions(49)) / 100
function _mapCleared(charIdx, mapIdx) {
  var kla = klaData[charIdx == null ? 0 : charIdx] || [];
  var map = kla[mapIdx];
  if (map == null) return false;
  return (Number(Array.isArray(map) ? map[0] : map) || 0) <= 0;
}

export function galleryBonusSystemOn(charIdx) {
  return _mapCleared(charIdx, 250);
}

export function premHatBonusSystemOn(charIdx) {
  return _mapCleared(charIdx, 50);
}

export function capevineBonusSystemOn(charIdx) {
  return _mapCleared(charIdx, 100);
}

export function capevineBonusMulti(saveData, slot = 999) {
  var capes = saveData.spelunkData?.[54] || [];
  var goldenSlots = Math.round(1 + ((Number(optionsListData[669]) || 0) + 3 * hasBundle(saveData, 'ban_o')
    + eventShopOwned(69, saveData.cachedEventShopStr)));
  var multi = 1 + (capes.length + companionBonusForSave(105, saveData)) / 100;
  return goldenSlots > slot || slot === 999 ? multi : .25 * multi;
}

export var capevine = {
  resolve: function(id, ctx) {
    var ids = Array.isArray(id) ? id : [id];
    var names = ids.map(value => GALLERY_STAT_FOR_ID[value]).filter(Boolean);
    var capes = capevineBonusSystemOn(ctx.charIdx) ? ctx.saveData.spelunkData?.[54] || [] : [];
    var total = 0, children = [];
    for (var i = 0; i < capes.length; i++) {
      for (var uq of CAPE_UQ[capes[i]] || []) {
        if (!names.includes(uq.stat)) continue;
        var multi = capevineBonusMulti(ctx.saveData, i);
        var val = multi * (Number(uq.val) || 0);
        total += val;
        children.push(node(CAPE_NAMES[capes[i]] || capes[i], val, [
          node('Cape Vine multiplier', multi, null, { fmt: 'x' }),
          node('Base bonus', Number(uq.val) || 0, null, { fmt: 'raw' }),
        ], { fmt: '+' }));
      }
    }
    return node('Cape Vine Bonuses', total, children, { fmt: '+' });
  },
};

export function galleryBonusMulti(saveData, charIdx, dnsmCache) {
  var sp = saveData.spelunkData || [];
  var galleryLv = Number((sp[13] && sp[13][4]) || 0);
  var trophChip = 0;
  var chipSlots = labData && labData[1 + (charIdx == null ? 0 : charIdx)];
  if (chipSlots) {
    for (var s = 0; s < 7; s++) {
      if (Number(chipSlots[s]) === 16) { trophChip = 1; break; }
    }
  }
  // AlchBubbles.Y13: Kazam cauldron bubble 13, gallery bonus.
  // TalentCalc(-2) computes AlchBubbles at login, before gallery bonuses run.
  var cachedBubbles = dnsmCache && dnsmCache.alchBubbles;
  var y13 = cachedBubbles
    ? (Object.prototype.hasOwnProperty.call(cachedBubbles, 'Y13')
      ? Number(cachedBubbles.Y13) || 0 : 0)
    : bubbleBonusY13(saveData);
  var y13capped = Math.min(20, y13);
  var cardLv = Math.min(computeCardLv('w7a11', saveData), 10);
  var comp49 = companionBonusForSave(49, saveData);
  var sushiRoG54 = rogBonusQTY(54, saveData.cachedUniqueSushi || 0);
  var clamWork7 = (Number(optionsListData[464]) || 0) > 7 ? 1 : 0;
  var ola467 = Number(optionsListData[467]) || 0;
  var killroy3 = ola467 / (200 + ola467) * 10;
  var sum = 3 * galleryLv + GALLERY_TROPH_CHIP_MULTI * trophChip + 3 * clamWork7 + killroy3 + y13capped + cardLv + comp49 + sushiRoG54;
  var val = 1 + sum / 100;
  var ch = [];
  if (galleryLv > 0) ch.push(node('Gallery Level', 3 * galleryLv, [node('Level', galleryLv, null, { fmt: 'raw' })], { fmt: 'raw', note: '3 per level' }));
  if (trophChip) ch.push(node(label('Chip', 16), GALLERY_TROPH_CHIP_MULTI, null, { fmt: 'raw', note: 'chip 16' }));
  if (clamWork7) ch.push(node(label('ClamWork', 7), 3, null, { fmt: 'raw' }));
  if (killroy3 > 0) ch.push(node(label('Killroy', 3), killroy3, null, { fmt: 'raw' }));
  if (y13capped > 0) ch.push(node('Bubble Y13 (capped 20)', y13capped, null, { fmt: 'raw', note: 'kazam bubble 13' }));
  if (cardLv > 0) ch.push(node('Card w7a11 (capped 10)', cardLv, null, { fmt: 'raw' }));
  if (comp49 > 0) ch.push(node(label('Companion', 49), comp49, null, { fmt: 'raw' }));
  if (sushiRoG54 > 0) ch.push(node(label('RoG', 54), sushiRoG54, null, { fmt: 'raw' }));
  return { val: val, children: ch };
}

// HatrackBonusMulti: 1 + (Spelunk[46].length + 10*EventShopOwned(30) + MineheadBonusQTY(21) + RoG_BonusQTY(36)) / 100
export function hatrackBonusMulti(saveData) {
  var sp = saveData.spelunkData || [];
  var hatCount = (sp[46] && sp[46].length) || 0;
  var mineFloor = (saveData.stateR7 && saveData.stateR7[4]) || 0;
  var mhq21 = mineheadBonusQTY(21, mineFloor);
  var evStr = saveData.cachedEventShopStr || '';
  var evShop30 = eventShopOwned(30, evStr);
  var sushiRoG36 = rogBonusQTY(36, saveData.cachedUniqueSushi || 0);
  var comp31 = companionBonusForSave(31, saveData);
  var sum = hatCount + comp31 + 10 * evShop30 + mhq21 + sushiRoG36;
  var val = 1 + sum / 100;
  var ch = [];
  if (hatCount > 0) ch.push(node('Hats Owned', hatCount, null, { fmt: 'raw' }));
  if (comp31 > 0) ch.push(node(label('Companion', 31), comp31, null, { fmt: 'raw' }));
  if (evShop30 > 0) ch.push(node(label('Event', 30), 10 * evShop30, null, { fmt: 'raw' }));
  if (mhq21 > 0) ch.push(node(label('Minehead Floor', 21), mhq21, null, { fmt: 'raw', note: 'minehead 21' }));
  if (sushiRoG36 > 0) ch.push(node(label('RoG', 36), sushiRoG36, null, { fmt: 'raw' }));
  return { val: val, children: ch };
}

// Podium tier computation for trophy slots 48+.
// Game: PodiumsOwned_Lv4/Lv3/Lv2 from _customBlock_Gallery.
function podiumsOwnedLv4(saveData) {
  var sail33 = Number((saveData.sailingData && saveData.sailingData[3] && saveData.sailingData[3][33]) || 0);
  var comp28 = Math.min(1, companionBonusForSave(28, saveData));
  var comp28Enhanced = Math.min(1, companionLevel2(28, saveData));
  var evStr = saveData.cachedEventShopStr || '';
  var evShop29 = eventShopOwned(29, evStr);
  return Math.round(comp28 + comp28Enhanced + (evShop29 + (Math.min(1, Math.floor(sail33 / 6))
    + (Math.min(1, Math.floor(sail33 / 7)) + hasBundle(saveData, 'ban_m')))));
}

function podiumsOwnedLv3(saveData) {
  var gem40 = Number((saveData.gemItemsData && saveData.gemItemsData[40]) || 0);
  var sail33 = Number((saveData.sailingData && saveData.sailingData[3] && saveData.sailingData[3][33]) || 0);
  return Math.round(Math.floor(gem40 / 3) + Math.min(1, Math.floor(sail33 / 5)) + podiumsOwnedLv4(saveData));
}

function podiumsOwnedLv2(saveData) {
  var gem40 = Number((saveData.gemItemsData && saveData.gemItemsData[40]) || 0);
  var sail33 = Number((saveData.sailingData && saveData.sailingData[3] && saveData.sailingData[3][33]) || 0);
  var comp42 = companionBonusForSave(42, saveData);
  // ClamWorkBonus(0): OLA[464] > 0 ? 1 : 0
  var clamWork0 = (Number(optionsListData[464]) || 0) > 0 ? 1 : 0;
  // KillroyBonuses(3): OLA[467] / (200 + OLA[467]) * 10
  var ola467 = Number(optionsListData[467]) || 0;
  var killroy3 = ola467 / (200 + ola467) * 10;
  // LegendPTS_bonus(9)
  var legendPts9 = legendPTSbonus(9, saveData);
  var sailPart = Math.max(0, Math.min(2, Math.round(sail33) - 2) - Math.min(1, Math.floor(sail33 / 5)));
  return Math.round(2 * clamWork0 + Math.min(2, killroy3) + comp42 + Math.floor(gem40 / 2) + podiumsOwnedLv3(saveData) + legendPts9 + sailPart);
}

function podiumsOwned(saveData) {
  var sp = saveData.spelunkData || [];
  var galleryLv = Number((sp[13] && sp[13][4]) || 0);
  var gem40 = Number((saveData.gemItemsData && saveData.gemItemsData[40]) || 0);
  var sail33 = Number((saveData.sailingData && saveData.sailingData[3] && saveData.sailingData[3][33]) || 0);
  var ninjaStr = String((saveData.ninjaData && saveData.ninjaData[102] && saveData.ninjaData[102][9]) || '');
  var emp42 = emporiumBonus(42, ninjaStr);
  var loreFlag5 = (Number((sp[0] && sp[0][5]) || 0) >= 1) ? 1 : 0;
  var evStr = saveData.cachedEventShopStr || '';
  var evShop26 = eventShopOwned(26, evStr);
  return Math.min(19, 1 + Math.ceil(galleryLv / 4) + Math.min(1, emp42)
    + Math.floor(gem40 / 1) + 2 * loreFlag5
    + Math.min(2, Math.round(sail33)) + evShop26);
}

export function trophyTier(slotIndex, saveData) {
  if (slotIndex < 48) return 0.3;
  var offset = slotIndex - 48;
  if (podiumsOwnedLv4(saveData) > offset) return 2.5;
  if (podiumsOwnedLv3(saveData) > offset) return 2.0;
  if (podiumsOwnedLv2(saveData) > offset) return 1.5;
  return 1.0;
}

// Gallery Nametag system: sums nametag UQ stat bonuses for a given EtcBonuses ID.
// Game: GalleryNametagBonTOT[statName] += tier Ã— GalleryBonusMulti Ã— UQ_val
export var nametag = {
  resolve: function(id, ctx) {
    var ids = Array.isArray(id) ? id : [id];
    var statNameMap = {};
    for (var si = 0; si < ids.length; si++) { var s = GALLERY_STAT_FOR_ID[ids[si]]; if (s) statNameMap[s] = true; }
    if (!Object.keys(statNameMap).length) return node('Nametag ' + id, 0, null, { note: 'nametag ' + id });
    var saveData = ctx.saveData;
    if (!galleryBonusSystemOn(ctx.charIdx)) return node('Nametag Bonuses', 0, [
      node('Map 250 Not Cleared', 0, null, { fmt: 'raw' }),
    ], { fmt: '+', note: 'nametag ' + id });
    var sp = saveData.spelunkData || [];
    var levels = sp[17] || [];
    var gbmObj = galleryBonusMulti(saveData, ctx.charIdx, ctx.dnsmCache);
    var gbm = gbmObj.val;
    var total = 0;
    var children = [];
    for (var i = 0; i < levels.length; i++) {
      var lv = Number(levels[i]) || 0;
      if (lv < 1) continue;
      var drEntries = NAMETAG_DR[i];
      if (!drEntries) continue;
      var tier = lv >= 5 && eventShopOwned(72, saveData.cachedEventShopStr) ? 3 : NAMETAG_TIER_SCALE[Math.min(4, lv - 1)];
      for (var j = 0; j < drEntries.length; j++) {
        if (!statNameMap[drEntries[j].stat]) continue;
        var val = tier * gbm * drEntries[j].val;
        total += val;
        var tagName = NAMETAG_NAMES[i] || ('Tag #' + i);
        children.push(node(tagName + ' Level ' + lv, val, [
          node('Tier', tier, null, { fmt: 'x' }),
          node('Gallery Bonus Multi', gbm, gbmObj.children, { fmt: 'x' }),
          node('Base', drEntries[j].val, null, { fmt: 'raw' }),
        ], { fmt: '+' }));
      }
    }
    return node('Nametag Bonuses', total, children, { fmt: '+', note: 'nametag ' + id });
  },
};

// Gallery Trophy system: sums trophy UQ stat bonuses for a given EtcBonuses ID.
// Game: GalleryTrophyBonTOT[statName] += tier Ã— GalleryBonusMulti Ã— UQ_val
// Trophy tier: slots 0-47 = 0.3, slots 48+ = podium-dependent (1/1.5/2/2.5)
// The trophy item looked up is Trophy{Spelunk[16][slot]}.
export var trophy = {
  resolve: function(id, ctx) {
    var ids = Array.isArray(id) ? id : [id];
    var statNameMap = {};
    for (var si = 0; si < ids.length; si++) { var s = GALLERY_STAT_FOR_ID[ids[si]]; if (s) statNameMap[s] = true; }
    if (!Object.keys(statNameMap).length) return node('Trophy ' + id, 0, null, { note: 'trophy ' + id });
    var saveData = ctx.saveData;
    if (!galleryBonusSystemOn(ctx.charIdx)) return node('Trophy Bonuses', 0, [
      node('Map 250 Not Cleared', 0, null, { fmt: 'raw' }),
    ], { fmt: '+', note: 'trophy ' + id });
    var sp = saveData.spelunkData || [];
    var trophySlots = sp[16] || [];
    var gbmObj = galleryBonusMulti(saveData, ctx.charIdx, ctx.dnsmCache);
    var gbm = gbmObj.val;
    var total = 0;
    var children = [];
    for (var i = 0; i < trophySlots.length; i++) {
      var trophyId = Number(trophySlots[i]) || 0;
      if (trophyId < 1) continue;
      var drEntries = TROPHY_DR[trophyId];
      if (!drEntries) continue;
      var tier = trophyTier(i, saveData);
      for (var j = 0; j < drEntries.length; j++) {
        if (!statNameMap[drEntries[j].stat]) continue;
        var val = tier * gbm * drEntries[j].val;
        total += val;
        var tName = TROPHY_NAMES[trophyId] || ('Trophy' + trophyId);
        children.push(node(tName + ' slot ' + i, val, [
          node('Tier', tier, null, { fmt: 'x' }),
          node('Gallery Bonus Multi', gbm, gbmObj.children, { fmt: 'x' }),
          node('Base', drEntries[j].val, null, { fmt: 'raw' }),
        ], { fmt: '+' }));
      }
    }
    return node('Trophy Bonuses', total, children, { fmt: '+', note: 'trophy ' + id });
  },
};

// PremHat (Hatrack) system: sums hat UQ stat bonuses for a given EtcBonuses ID.
// Game: PremHatBonTOT[statName] += HatrackBonusMulti Ã— UQ_val
export var premhat = {
  resolve: function(id, ctx) {
    var ids = Array.isArray(id) ? id : [id];
    var statNameMap = {};
    for (var si = 0; si < ids.length; si++) { var s = GALLERY_STAT_FOR_ID[ids[si]]; if (s) statNameMap[s] = true; }
    if (!Object.keys(statNameMap).length) return node('Hatrack ' + id, 0, null, { note: 'premhat ' + id });
    var saveData = ctx.saveData;
    if (!premHatBonusSystemOn(ctx.charIdx)) return node('Hatrack Bonuses', 0, [
      node('Map 50 Not Cleared', 0, null, { fmt: 'raw' }),
    ], { fmt: '+', note: 'premhat ' + id });
    var sp = saveData.spelunkData || [];
    var hats = sp[46] || [];
    var hbmObj = hatrackBonusMulti(saveData);
    var hbm = hbmObj.val;
    var total = 0;
    var children = [];
    for (var i = 0; i < hats.length; i++) {
      var hatName = hats[i];
      if (!hatName || typeof hatName !== 'string') continue;
      var drEntries = PREMHAT_DR[hatName];
      if (!drEntries) continue;
      for (var j = 0; j < drEntries.length; j++) {
        if (!statNameMap[drEntries[j].stat]) continue;
        var val = hbm * drEntries[j].val;
        total += val;
        children.push(node(PREMHAT_NAMES[hatName] || hatName, val, [
          node('Hatrack Bonus Multi', hbm, hbmObj.children, { fmt: 'x' }),
          node('Base', drEntries[j].val, null, { fmt: 'raw' }),
        ], { fmt: '+' }));
      }
    }
    return node('Hatrack Bonuses', total, children, { fmt: '+', note: 'premhat ' + id });
  },
};
