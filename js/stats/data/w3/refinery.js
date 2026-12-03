// ===== REFINERY DATA (W3) =====

import { RefineryInfo, RANDOlist } from '../game/customlists.js';

export function refineryRecipes() {
  return RefineryInfo.map((row, index) => ({
    index, group: Math.floor(index / 3), key: row[12],
    ingredients: row.slice(0, 6).flatMap((key, position) => key === 'Blank' ? [] : [{
      key, position, quantity: Number(row[position + 6]),
    }]),
  }));
}

export function refineryPowerCap(rank) {
  return Math.max(Number(RANDOlist[18][Math.min(rank, RANDOlist[18].length - 2) | 0]), 25);
}
