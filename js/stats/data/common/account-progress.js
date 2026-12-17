import { OreMunch, ResourceFund, GiftsPlushies, DeathNoteMobs } from '../game/customlists.js';

export function oreMunchPerLevel(ore, upgrade) {
  return Number(OreMunch[ore]?.[upgrade]?.[3]) || 0;
}

export function oreMunchDefinitions() {
  return OreMunch.map((rows, muncher) => rows.map((row, upgrade) => ({
    muncher, upgrade, name: String(row[0]).replaceAll('_', ' '),
    baseCost: Number(row[1]), growth: Number(row[2]), perLevel: Number(row[3]),
    description: String(row[4]).replaceAll('_', ' '),
    rankRequired: [0, 0, 5, 15, 25][upgrade],
    material: 'Ore' + Math.round(2 * muncher + 1 + Math.floor(upgrade / 3)),
  })));
}

export function resourceFundRewards(world) {
  return ResourceFund[world] || [];
}

export function giftPlushDefinitions() {
  return GiftsPlushies;
}

export function celestialSkullTarget(index) {
  let at = 0;
  for (const world of DeathNoteMobs) for (const monster of world) {
    if (at++ === index) return monster;
  }
  return 'Nah';
}
