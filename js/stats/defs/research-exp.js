// ===== RESEARCH EXP DESCRIPTOR =====
// Replaces computeExternalBonuses() from save/external.js.
// Computes the additive research EXP percentage and true multipliers.
//
// Additive pool: sticker (unless Menagerie unlock 22), dancingCoral, zenith, cards,
//   prehistoricSet, slabbo, meal, cropSC, msa, loreEpi, grid, Pet Arena Crucible 2/8
// True multipliers: grid70, sticker (unlock 22), ClamWork9, dream14, button0, arcade63,
//   killroy5, comp52/153/54, rog0, cglunko11, fountain2_16, jelly, Menagerie B3, royal

import { dancingCoralBase, stickerBase } from '../data/w7/research.js';
import { gbWith } from '../../sim-math.js';
import { emporiumBonus, eventShopOwned, ribbonBonusAt, superBitType, cloudBonus } from '../../game-helpers.js';
import { mainframeBonus } from '../systems/w4/lab.js';
import { arcadeBonus } from '../systems/w2/arcade.js';
import { computeCardLv } from '../systems/common/cards.js';
import { computeMeritocBonusz } from '../systems/w7/meritoc.js';
import { cookingMealMulti } from '../systems/common/cooking.js';

import { exoticBonusQTY40 } from '../systems/w6/farming.js';
import { grimoireUpgBonus22 } from '../systems/mc/grimoire.js';
import { legendPTSbonus, shopUpgBonus } from '../systems/w7/spelunking.js';
import { rogBonusQTY } from '../systems/w7/sushi.js';
import { outpostROGBonus } from '../systems/w7/royal-guardian.js';
import { createDescriptor, gridBonusFinal, computeButtonBonus, computeKillroyBonus } from './helpers.js';
import { cosmoBonus, gambitBonus15 } from '../systems/w5/hole.js';
import { companionBonusForSave, companionLevel2 } from '../data/common/companions.js';
import { jellyRewardBonus } from '../data/w7/jelly-operator.js';
import { menagerieUnlockOwned, menagerieBoostQTY, menagerieBoostLevel, petArenaCrucBonus, arenaCrucibleCount } from '../systems/w7/menagerie.js';
import { clamWorkBonus } from '../systems/w7/clamworks.js';
import { equipSetBonus } from '../data/common/equipment.js';
import { label } from '../entity-names.js';
import { dreamData, optionsListData } from '../../save/data.js';
import { oreMunchBonus, celestialSkullBonus } from '../systems/common/account-progress.js';
import { etcBonus } from '../systems/common/etcBonus.js';
import { computeRiftSkillBonus } from '../systems/w4/rift.js';

export default createDescriptor({
  id: 'research-exp',
  name: 'Research EXP Multiplier',
  scope: 'account',
  category: 'research',

  combine: function(pools, ctx) {
    var saveData = ctx.saveData;
    if (!saveData) return { val: 0, children: null };
    var evStr = saveData.cachedEventShopStr;
    var gd12 = saveData.gamingData[12];
    var nd102_9 = saveData.ninjaData && saveData.ninjaData[102] && saveData.ninjaData[102][9];
    var olaStr379 = saveData.olaData[379];

    // ---- Additive sources ----
    var items = [];

    // 1. Sticker
    var stkLv = saveData.research && saveData.research[9] && saveData.research[9][1] || 0;
    var stkBase = stickerBase(1) || 5;
    var boonyCount = saveData.research && saveData.research[11] && saveData.research[11].length || 0;
    var gb68 = gridBonusFinal(saveData, 68);
    var evShop37 = eventShopOwned(37, evStr);
    var stkCrownMulti = 1 + (gb68 * boonyCount + 30 * evShop37) / 100;
    var sb62 = superBitType(62, gd12);
    var stkSb62 = 1 + 20 * sb62 / 100;
    var stickerRaw = stkCrownMulti * stkSb62 * stkLv * stkBase;
    // StickerBonus(1,99) is additive unless Menagerie unlock 22 is owned; then StickerBonus(1,100)
    // becomes a separate (1 + sticker/100) multiplier instead.
    var stickerMultiplicative = menagerieUnlockOwned(saveData, 22) === 1;
    var sticker = stickerMultiplicative ? 0 : stickerRaw;
    var stickerMultiPct = stickerMultiplicative ? stickerRaw : 0;
    var stickerChildren = stkLv > 0 ? [
        { name: 'Sticker Lv', val: stkLv, fmt: 'raw' },
        { name: 'Base', val: stkBase, fmt: 'raw' },
        { name: 'Crown Multi', val: stkCrownMulti, fmt: 'x', note: 'GB68=' + gb68.toFixed(1) + ' x' + boonyCount + ' boonies + 30x' + evShop37 + ' evShop' },
        { name: label('Super Bit', 62), val: stkSb62, fmt: 'x' },
      ] : null;
    items.push({ name: 'Sticker Bonus', val: sticker,
      note: stickerMultiplicative ? 'Moved to a separate multiplier by Menagerie unlock 22' : '',
      children: stickerMultiplicative ? null : stickerChildren });

    // 2. Dancing Coral
    var tower22 = saveData.towerData[22] || 0;
    var dcBase = dancingCoralBase(4) || 3;
    var dancingCoral = dcBase * Math.max(0, tower22 - 200);
    items.push({ name: 'Dancing Coral', val: dancingCoral });

    // 3. Zenith Market
    var zmLevel = saveData.spelunkData && saveData.spelunkData[45] && saveData.spelunkData[45][8] || 0;
    items.push({ name: 'Zenith Market', val: Math.floor(1 * zmLevel) });

    // 4-6. Cards
    var clvW7b1 = computeCardLv('w7b1', ctx.saveData);
    var clvW7b4 = computeCardLv('w7b4', ctx.saveData);
    var clvW7a11 = computeCardLv('w7a11', ctx.saveData);
    var clvW7b8 = computeCardLv('w7b8', ctx.saveData);
    items.push({ name: 'Trench Fish Card', val: Math.min(clvW7b1, 10) });
    items.push({ name: 'Eggroll Card', val: Math.min(2 * clvW7b4, 15) });
    items.push({ name: 'Coralcave Crab Card', val: Math.min(clvW7a11, 10) });
    items.push({ name: 'Seaweed Serpent Card', val: Math.min(3 * clvW7b8, 20) });

    var paperHardhat = shopUpgBonus(63, saveData);
    items.push({ name: 'Paper Hardhat', val: paperHardhat });

    // 6. Prehistoric Set (game caps at 50)
    var ola379 = String(saveData.olaData[379] || '');
    items.push({ name: 'Prehistoric Set', val: ola379.includes('PREHISTORIC_SET') ? Math.min(50, equipSetBonus('PREHISTORIC_SET')) : 0 });

    // 7. Slabbo
    var hasSB34 = superBitType(34, gd12);
    var c1len = saveData.cards1Data.length || 0;
    var slabboBase = Math.floor(Math.max(0, c1len - 1300) / 5);
    var slabboMF15 = mainframeBonus(15, ctx.saveData);
    var slabboMeritoc23 = computeMeritocBonusz(23, ctx.saveData, ctx.charIdx);
    var slabboLegend28 = legendPTSbonus(28, ctx.saveData);
    var vub74 = saveData.vaultData[74] || 0;
    var slabboMult = (1 + slabboMF15 / 100) * (1 + slabboMeritoc23 / 100) * (1 + slabboLegend28 / 100) * (1 + vub74 / 100);
    var slabbo = hasSB34 ? 0.1 * slabboMult * slabboBase : 0;
    items.push({ name: 'Slab Bonus', val: slabbo,
      children: hasSB34 && slabboBase > 0 ? [
        { name: 'Cards Found', val: c1len, fmt: 'raw' },
        { name: 'Base', val: slabboBase, fmt: 'raw', note: 'floor((cards-1300)/5)' },
        { name: 'Multi', val: slabboMult, fmt: 'x', children: [
          { name: label('Mainframe', 15), val: slabboMF15 },
          { name: label('Meritoc', 23), val: slabboMeritoc23 },
          { name: label('Legend', 28), val: slabboLegend28 },
          { name: label('Vault Upg', 74), val: vub74 },
        ] },
      ] : null });

    // 8. Arcade 63 is a separate true multiplier as of 2026-10-16 (see multItems below).
    var _arcade63 = arcadeBonus(63, ctx.saveData);
    var arcade63 = Number(_arcade63) || 0;

    // 9. Meal (Giga Chip)
    var mealLv = saveData.mealsData && saveData.mealsData[0] && saveData.mealsData[0][72] || 0;
    var ribBon = ribbonBonusAt(100, saveData.ribbonData, olaStr379, saveData.weeklyBossData, undefined, jellyRewardBonus(saveData, 60));
    // BonusMultiCook(72): per-meal mastery bonus = 1 + CookMaster[0][72]/(CookMaster[0][72]+5)
    var masteryLv72 = Number(saveData.cookMasterData && saveData.cookMasterData[0] && saveData.cookMasterData[0][72]) || 0;
    var mealMastery = 1 + masteryLv72 / (masteryLv72 + 5);
    var cm = cookingMealMulti(saveData, ctx.charIdx);
    var meal = mealMastery * cm.val * ribBon * mealLv * 0.01;
    items.push({ name: 'Meal (Giga Chip)', val: meal,
      children: mealLv > 0 ? [
        { name: 'Meal Lv', val: mealLv, fmt: 'raw' },
        { name: 'Ribbon', val: ribBon, fmt: 'x' },
        { name: 'Mastery', val: mealMastery, fmt: 'x', note: 'Lv ' + masteryLv72 },
        { name: 'Cook Multi', val: cm.val, fmt: 'x', children: [
          { name: label('Mainframe', 116), val: cm.mfb116 },
          { name: label('Breeding', 20), val: cm.shinyS20 },
          { name: label('WinBonus', 26), val: cm.winBon26 },
          { name: label('Companion', 162, ' (1.25x meals)'), val: cm.comp162, note: saveData.companionIds.has(162) ? 'Owned' : 'Not owned' },
        ] },
      ] : null });

    // 10. Crop Scientist
    var hasEmp44 = emporiumBonus(44, nd102_9);
    var cropRaw = hasEmp44 ? Math.floor(Math.max(0, (saveData.farmCropCount - 200) / 10)) : 0;
    var mf17 = mainframeBonus(17, ctx.saveData);
    var gub22 = grimoireUpgBonus22(ctx.saveData);
    var exo40 = exoticBonusQTY40(ctx.saveData);
    var vub79 = saveData.vaultData[79] || 0;
    var cropSCmulti = (1 + mf17 / 100) * (1 + (gub22 + exo40 + vub79) / 100);
    var cropSC = cropRaw * cropSCmulti;
    items.push({ name: 'Crop Scientist', val: cropSC,
      children: hasEmp44 && cropRaw > 0 ? [
        { name: 'Crops', val: saveData.farmCropCount, fmt: 'raw' },
        { name: 'Base', val: cropRaw, fmt: 'raw', note: 'floor((crops-200)/10)' },
        { name: 'Multi', val: cropSCmulti, fmt: 'x' },
      ] : null });

    // 11. MSA (SuperBit 44 gate, 0.3 × max(0, floor((stars-300)/10)))
    var hasSB44 = superBitType(44, gd12);
    var gamingStars = Array.isArray(saveData.totemInfoData[0]) ? saveData.totemInfoData[0].reduce(function(a, v) { return a + (Number(v) || 0); }, 0) : 0;
    var msa = hasSB44 ? 0.3 * Math.max(0, Math.floor((gamingStars - 300) / 10)) : 0;
    items.push({ name: 'MSA Bonus', val: msa });

    // 12. Lore Episode / Tome
    var loreEpisodes = saveData.spelunkData && saveData.spelunkData[13] && saveData.spelunkData[13][2] || 0;
    var loreVal = 0;
    if (loreEpisodes > 7 && saveData.totalTomePoints > 0) {
      var g17 = saveData.grimoireData && saveData.grimoireData[17] || 0;
      var trollSet = String(saveData.olaData[379] || '').includes('TROLL_SET') ? equipSetBonus('TROLL_SET') : 0;
      var loreMult = 1 + (g17 + trollSet) / 100;
      var x = Math.floor(Math.max(0, saveData.totalTomePoints - 16000) / 100);
      var xp = Math.pow(x, 0.7);
      loreVal = loreMult * 20 * Math.max(0, xp / (25 + xp));
    } else if (saveData.totalTomePoints <= 0 && saveData.extBonusOverrides && saveData.extBonusOverrides.loreEpi) {
      loreVal = parseFloat(saveData.extBonusOverrides.loreEpi) || 0;
    }
    items.push({ name: 'Tome Bonus', val: loreVal,
      children: loreVal > 0 && saveData.totalTomePoints > 0 ? [
        { name: 'Tome PTS', val: saveData.totalTomePoints, fmt: 'raw' },
      ] : null });

    // ABM (Grid AllBonusMulti) — applied inside every gridBonusFinal call
    var _comp55 = companionBonusForSave(55, saveData);
    var _comp0 = saveData.companionIds.has(0) && saveData.cachedComp0DivOk && (saveData.gridLevels[173] || 0) > 0 ? 5 : 0;
    var _cbGA = (saveData.weeklyBossData ? cloudBonus(71, saveData.weeklyBossData) + cloudBonus(72, saveData.weeklyBossData) + cloudBonus(76, saveData.weeklyBossData) : 0);
    var _rog53 = rogBonusQTY(53, saveData.cachedUniqueSushi);
    var abmVal = 1 + (_comp55 + _comp0 + _cbGA + _rog53) / 100;
    var _abmChildren = [
      { name: label('Companion', 55), val: _comp55, note: saveData.companionIds.has(55) ? (saveData.enhancedCompanionIds && saveData.enhancedCompanionIds.has(55) ? 'Enhanced' : 'Owned') : 'Not owned' },
      { name: label('Companion', 0, ' (+5%)'), val: _comp0, note: saveData.companionIds.has(0) ? 'Owned' : 'Not owned' },
      { name: 'Cloud Bonus: Grid', val: _cbGA },
      { name: label('RoG', 53), val: _rog53, note: saveData.cachedUniqueSushi + ' unique sushi' },
    ];
    function _gbItem(idx) {
      return { name: label('Grid', idx), val: gridBonusFinal(saveData, idx),
        children: [{ name: 'All Bonus Multi', val: abmVal, fmt: 'x', children: _abmChildren }] };
    }

    // 13-19. Grid bonuses (additive, game source confirmed)
    items.push(_gbItem(50));
    items.push(_gbItem(51));
    items.push(_gbItem(90));
    items.push(_gbItem(110));
    items.push(_gbItem(31));

    // Grid(112,2) and Grid(94,2): game multiplies base by TotalOccurrencesFound / TotalObsLVs
    var rLv = saveData.researchLevel || 0;
    var occCount = rLv < 1 ? 0 : (saveData.research[2][0] === 0 ? 1 :
      Math.min(43, 5 * Math.floor((rLv + 10) / 10) - Math.floor(rLv / 20) - Math.floor(rLv / 30) - Math.floor(rLv / 50)));
    var totalOccFound = 0, totalObsLVs = 0;
    var resObs = saveData.research[2] || [];
    var resObsLv = saveData.research[4] || [];
    for (var oi = 0; oi < occCount; oi++) {
      if ((Number(resObs[oi]) || 0) >= 1) totalOccFound++;
      var olv = Number(resObsLv[oi]) || 0;
      if (olv >= 1) totalObsLVs += olv;
    }
    var g112base = gridBonusFinal(saveData, 112);
    var g112val = g112base * totalOccFound;
    items.push({ name: label('Grid', 112) + ' ×' + totalOccFound + ' occ', val: g112val,
      children: [{ name: 'Grid Base', val: g112base }, { name: 'Occurrences Found', val: totalOccFound, fmt: 'raw' }] });
    var g94base = gridBonusFinal(saveData, 94);
    var g94val = g94base * totalObsLVs;
    items.push({ name: label('Grid', 94) + ' ×' + totalObsLVs + ' obsLv', val: g94val,
      children: [{ name: 'Grid Base', val: g94base }, { name: 'Total Obs Levels', val: totalObsLVs, fmt: 'raw' }] });

    // Pet Arena Crucible 2 (+25%) and 8 (+35%), the last additive group in the source.
    var cruc2 = petArenaCrucBonus(saveData, 2);
    var cruc8 = petArenaCrucBonus(saveData, 8);
    var crucible = 25 * cruc2 + 35 * cruc8;
    items.push({ name: 'Pet Arena Crucible', val: crucible,
      note: 'Crucibles reached: ' + arenaCrucibleCount(saveData),
      children: crucible > 0 ? [
        { name: 'Crucible 2', val: 25 * cruc2, note: cruc2 ? 'Reached' : 'Not reached' },
        { name: 'Crucible 8', val: 35 * cruc8, note: cruc8 ? 'Reached' : 'Not reached' },
      ] : null });

    // ---- Sum additive ----
    var masteryAdditive = 10 * computeRiftSkillBonus(19, 0, saveData)
      + 15 * computeRiftSkillBonus(19, 3, saveData);
    items.push({ name: 'Research Skill Mastery', val: masteryAdditive });
    items.push({ name: 'Ore Muncher Research EXP', val: oreMunchBonus(saveData, 1, 3) });
    var totalAdd = 0;
    for (var i = 0; i < items.length; i++) totalAdd += items[i].val;

    // ---- True multipliers ----
    // Game: (1+add/100) × (1+Grid70/100) × (1+Sticker(1,100)/100) × (1+.25*ClamWork9) × (1+3*Dream14/100)
    //   × equipment × (1+Button(0)/100) × (1+Arcade63/100) × max(1,Killroy(5)) × max(1,(1+C52)×(1+C153)×(1+.5*C54L2))
    //   × (1+RoG0/100) × (1+Cglunko11/100) × (1+Fountain2_16/100) × Jelly0/23/46/54 × (1+B3/100) × max(1,Royal)
    var multItems = [];

    var grid70 = gridBonusFinal(saveData, 70);
    multItems.push({ name: label('Grid', 70), val: 1 + grid70 / 100, fmt: 'x',
      children: [{ name: 'Research Grid All-Bonus Multiplier', val: abmVal, fmt: 'x', children: _abmChildren }] });

    var equipmentResearch = etcBonus.resolve('108', { ...ctx, charIdx: ctx.charIdx || 0 });
    var equipmentMulti = Math.max(1, Math.min(15, 1 + equipmentResearch.val / 100));
    multItems.push({ name: 'Equipment Research EXP', val: equipmentMulti, fmt: 'x',
      children: [equipmentResearch], note: 'Capped at 15x' });

    if (stickerMultiplicative) {
      multItems.push({ name: 'Sticker Bonus', val: 1 + stickerMultiPct / 100, fmt: 'x',
        note: 'Menagerie unlock 22 multiplier', children: stickerChildren });
    }

    multItems.push({ name: 'Research Skill Mastery multiplier',
      val: 1 + 10 * computeRiftSkillBonus(19, 5, saveData) / 100, fmt: 'x' });
    var clamWork9 = clamWorkBonus(9);
    multItems.push({ name: 'ClamWork Promotion 9', val: 1 + 0.25 * clamWork9, fmt: 'x', note: clamWork9 ? 'Promoted' : 'Not promoted' });

    // Nonstop_Studies: DreamUpg[12], coeff 3. Dream save array uses +2 offset, so Dream[14] is correct.
    var dream14Lv = Number((dreamData && dreamData[14]) || 0);
    multItems.push({ name: 'Nonstop Studies', val: 1 + 3 * dream14Lv / 100, fmt: 'x' });

    // Button_Bonuses(0): button presses contribute to 9 rotating slots
    var buttonPresses = Number(saveData.olaData[594]) || 0;
    var buttonBonus0 = computeButtonBonus(0, saveData);
    multItems.push({ name: label('Button', 0), val: 1 + buttonBonus0 / 100, fmt: 'x', note: buttonPresses + ' presses' });

    multItems.push({ name: label('Arcade', 63), val: 1 + arcade63 / 100, fmt: 'x', children: _arcade63.children });
    multItems.push({ name: 'Celestial Skulls', val: celestialSkullBonus(optionsListData[670], 2), fmt: 'x' });

    // KillroyBonuses(5) is already a multiplier.
    var killroy5raw = computeKillroyBonus(5, saveData);
    multItems.push({ name: label('Killroy', 5), val: Math.max(1, killroy5raw), fmt: 'x' });

    var comp52owned = saveData.companionIds.has(52);
    var comp52val = companionBonusForSave(52, saveData);
    multItems.push({ name: label('Companion', 52, ' (1.5x)'), val: 1 + comp52val, fmt: 'x', note: comp52owned ? 'Owned' : 'Not owned' });

    var comp153owned = saveData.companionIds.has(153);
    var comp153val = companionBonusForSave(153, saveData) + companionLevel2(153, saveData);
    multItems.push({ name: label('Companion', 153, ' (2x / 3x enhanced)'), val: 1 + comp153val, fmt: 'x', note: comp153owned ? (companionLevel2(153, saveData) ? 'Enhanced' : 'Owned') : 'Not owned' });

    var comp54Enhanced = companionLevel2(54, saveData);
    multItems.push({ name: label('Companion', 54, ' (enhanced)'), val: 1 + 0.5 * comp54Enhanced, fmt: 'x', note: comp54Enhanced ? 'Enhanced' : 'Not enhanced' });

    var rog0val = rogBonusQTY(0, saveData.cachedUniqueSushi);
    multItems.push({ name: label('RoG', 0), val: 1 + rog0val / 100, fmt: 'x', note: saveData.cachedUniqueSushi > 0 ? saveData.cachedUniqueSushi + ' unique sushi' : 'No sushi' });

    // Cglunko upgrade 11: Research EXP boost (perLv=1)
    var _cg11Lv = Number(saveData.olaData && saveData.olaData[641]) || 0;
    var _cg11 = _cg11Lv * 1;
    if (_cg11 > 0) multItems.push({ name: 'Cglunko: Glunko Research', val: 1 + _cg11 / 100, fmt: 'x', note: 'Level ' + _cg11Lv });

    // Fountain W2U16 (Pen N Paper): Research EXP boost (bonPerLv=1)
    var _fLv2_16 = Number(saveData.holesData && saveData.holesData[31] && saveData.holesData[31][2] && saveData.holesData[31][2][16]) || 0;
    var _fMlv2_16 = Number(saveData.holesData && saveData.holesData[32] && saveData.holesData[32][2] && saveData.holesData[32][2][16]) || 0;
    var _fMb = _fMlv2_16 <= 0 ? 1 : 1.5 + 0.5 * _fMlv2_16;
    var _fBon2_16 = Math.round(_fMb * _fLv2_16 * 1);
    if (_fBon2_16 > 0) multItems.push({ name: 'Fountain: Pen N Paper', val: 1 + _fBon2_16 / 100, fmt: 'x', note: 'Level ' + _fLv2_16 + ((_fMlv2_16 > 0) ? ', Marble Level ' + _fMlv2_16 : '') });

    for (var ji = 0; ji < 4; ji++) {
      var jellyIndex = [0, 23, 46, 54][ji];
      var jellyBonus = jellyRewardBonus(saveData, jellyIndex);
      multItems.push({
        name: label('Jelly Reward', jellyIndex),
        val: 1 + jellyBonus / 100,
        fmt: 'x',
        note: jellyBonus > 0 ? '+' + jellyBonus + '% Research EXP' : 'Not cleared',
      });
    }

    var menagerieB3 = menagerieBoostQTY(saveData, 3);
    multItems.push({ name: 'Menagerie Boost 3', val: 1 + menagerieB3 / 100, fmt: 'x', note: 'Level ' + menagerieBoostLevel(saveData, 3) });

    var royalResearch = outpostROGBonus(saveData, 1);
    multItems.push({ name: 'Royal Guardian: Research Focus', val: Math.max(1, royalResearch), fmt: 'x', note: saveData.royalGDataAvailable === false ? 'RoyalG unavailable' : 'Research focus selection' });

    // ---- Build result ----
    var additiveItems = [];
    for (var i = 0; i < items.length; i++) {
      if (items[i].val > 0) additiveItems.push(items[i]);
    }
    var trueMultiplier = 1;
    for (var mi = 0; mi < multItems.length; mi++) trueMultiplier *= Number(multItems[mi].val) || 1;
    var fullMultiplier = (1 + totalAdd / 100) * trueMultiplier;
    var missingMetadata = [];
    if (saveData.companionDataAvailable === false) missingMetadata.push('companion ownership');
    if (saveData.royalGDataAvailable === false) missingMetadata.push('RoyalG');

    return {
      val: fullMultiplier,
      additivePct: totalAdd,
      masteryAdditivePct: masteryAdditive,
      stickerBonus: sticker,
      stickerMultiplicative: stickerMultiplicative,
      stickerMultiPct: stickerMultiPct,
      crucibleBonus: crucible,
      arcade63: arcade63,
      clamWork9: clamWork9,
      menagerieB3: menagerieB3,
      equipmentMulti: equipmentMulti,
      trueMultiplier: trueMultiplier,
      children: [
        { name: 'Additive Research EXP', val: totalAdd, children: additiveItems, fmt: 'raw' },
        { name: 'True Multipliers', val: trueMultiplier, children: multItems, fmt: 'x' },
      ],
      partial: missingMetadata.length > 0,
      reason: missingMetadata.length > 0
        ? 'Partial total: the imported JSON does not include ' + missingMetadata.join(' or ') + ' metadata.'
        : '',
    };
  },
});
