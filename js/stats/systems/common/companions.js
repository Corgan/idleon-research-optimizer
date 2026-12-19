// ===== COMPANIONS SYSTEM =====
// Companion ownership checks with flat bonus and capped-multiplier variants.

import { node } from '../../node.js';
import { label } from '../../entity-names.js';
import { companionBonusForSave, companionLevel2 } from '../../data/common/companions.js';

export function companions(idx, saveData) {
  return companionBonusForSave(idx, saveData);
}

export function petBonusTokensOwned(saveData) {
  var options = saveData && saveData.olaData || [];
  return Math.round(Math.min(1, Number(options[605]) || 0)
    + (Math.min(1, Number(options[615]) || 0) + Math.min(1, Number(options[674]) || 0)));
}

export var companion = {
  resolve: function(id, ctx) {
    var name = label('Companion', id);
    var owned = ctx.saveData.companionIds ? ctx.saveData.companionIds.has(id) : false;
    var bonusVal = companionBonusForSave(id, ctx.saveData);
    var val = owned ? bonusVal : 0;
    var ownership = {
      ...node(owned ? 'Owned' : 'Not owned', owned ? 1 : 0, null, { fmt: 'raw' }),
      ...(ctx.formulaDetails ? { gameInput: { type: 'companion', id } } : {}),
    };
    if (!owned) return node(name, 0, [ownership]);
    return node(name, val, [
      ownership,
      node('Bonus', bonusVal, null, { fmt: '+' }),
      ...(companionLevel2(id, ctx.saveData)
        ? [node('Pet+', 1, null, { fmt: 'raw' })]
        : []),
    ], { fmt: '+' });
  },
};

export var compMulti = {
  resolve: function(id, ctx, args) {
    var cap = args ? args[0] : 1;
    var divisor = args ? args[1] : 1;
    var name = label('Companion', id);
    var owned = ctx.saveData.companionIds ? ctx.saveData.companionIds.has(id) : false;
    var bonusVal = owned ? companionBonusForSave(id, ctx.saveData) : 0;
    var raw = divisor > 1 ? bonusVal / divisor : bonusVal;
    var val = Math.max(1, Math.min(cap, 1 + raw));
    return node(name, val, [
      {
        ...node(owned ? 'Owned' : 'Not owned', owned ? 1 : 0, null, { fmt: 'raw' }),
        ...(ctx.formulaDetails ? { gameInput: { type: 'companion', id } } : {}),
      },
      node('Raw bonus', bonusVal, null, { fmt: '+' }),
      node('Cap', cap, null, { fmt: 'x' }),
      node('Result', val, null, { fmt: 'x' }),
    ], { fmt: 'x' });
  },
};
