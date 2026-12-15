// ===== SAVED ACCOUNT PROGRESSION BONUSES =====
import { oreMunchPerLevel, resourceFundRewards, giftPlushDefinitions } from '../../data/common/account-progress.js';

function _number(value, name) {
  if (value == null) return 0;
  if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '')
    throw new Error(`Invalid saved ${name}.`);
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw new Error(`Invalid saved ${name}.`);
  return n;
}

export function oreMunchBonus(S, ore, upgrade) {
  return oreMunchPerLevel(ore, upgrade) * _number(S?.research?.[20]?.[5 * ore + upgrade], 'Ore Muncher upgrade');
}

export function resourceFundBonus(S, world, bonus) {
  const flags = S?.resourceFundData?.[world] ?? [];
  if (!Array.isArray(flags)) throw new Error('Invalid saved Resource Fund row.');
  const rewards = resourceFundRewards(world);
  let total = 0;
  for (let i = 0; i < flags.length; i++) {
    if (Number(flags[i]) !== 1) continue;
    if (!rewards[i]) throw new Error('Unknown saved Resource Fund reward.');
    if (Number(rewards[i][3]) === bonus) total += Number(rewards[i][4]);
  }
  return total;
}

export function dailyGiftBonus(S, set, bonus) {
  const definitions = giftPlushDefinitions();
  const owned = Array(definitions.length).fill(-1);
  const rows = S?.dailyGiftPlushData ?? [];
  if (!Array.isArray(rows) || (S?.dailyGiftsData?.[0] != null && !Array.isArray(S.dailyGiftsData[0])))
    throw new Error('Invalid saved Daily Gifts rows.');
  for (const row of rows) {
    if (row == null) continue;
    if (!Array.isArray(row)) throw new Error('Invalid saved plush row.');
    for (let i = 0; i < Math.min(28, Math.floor(row.length / 3)); i++) {
      if (row[3 * i] == null || row[3 * i] === '') continue;
      const id = Number(row[3 * i]);
      if (Number.isInteger(id) && id >= 0 && id < owned.length) {
        owned[id] = Math.max(owned[id], _number(row[3 * i + 1], 'plush level'));
      }
    }
  }
  let base = 0;
  for (let id = 0; id < definitions.length; id++) {
    if (Number(definitions[id][0]) !== set) continue;
    for (let level = 0; level <= Math.min(2, owned[id]); level++) {
      const effect = String(definitions[id][5 + level]);
      if (!effect.includes(',') || effect.includes('(Daily)')) continue;
      const fields = effect.split(',');
      if (Number(fields[1]) === bonus) base += Number(fields[2]);
    }
  }
  return _number(S?.dailyGiftsData?.[0]?.[4 * set + bonus], 'Daily Gifts bonus') + base;
}

export function celestialSkullBonus(count, mode) {
  const n = _number(count, 'Celestial skull count');
  return mode === 0 ? Math.max(1, 1 + 5 * n / 100)
    : mode === 1 ? Math.max(1, 1 + (n - 19) / 100)
      : mode === 2 ? Math.max(1, 1 + 3 * (n - 39) / 100) : 1;
}
