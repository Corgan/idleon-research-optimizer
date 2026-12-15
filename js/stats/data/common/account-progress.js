import { OreMunch, ResourceFund, GiftsPlushies, DeathNoteMobs } from '../game/customlists.js';

export function oreMunchPerLevel(ore, upgrade) {
  return Number(OreMunch[ore]?.[upgrade]?.[3]) || 0;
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
