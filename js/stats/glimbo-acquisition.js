import { loadSaveData } from '../save/loader.js';
import { saveData } from '../state.js';
import { optionsListData } from '../save/data.js';
import { glimboTrades } from './data/w7/glimbo.js';
import { glimboCostInputs, glimboCost } from './systems/w7/glimbo.js';
import { glimboAcquisitionNumber as number, glimboRawValue as rawValue,
  glimboStorageSlots, glimboMaterialStock, glimboTrapTimeline,
  glimboWorshipTimeline, glimboTimelineOutcome, glimboAcquisitionMaps } from './systems/w7/glimbo-acquisition.js?v=glimbo-acquisition-2';
import { applyCombatSetup, characterOptions, rowValues } from './systems/common/combat-sim-setup.js';
import { mapDropProfile } from './systems/common/combat-sim-map-drops.js';
import { withCombatTerms } from './systems/common/combat-sim-terms.js';
import { resolveToggleOverrides } from './systems/common/combat-sim-toggles.js';
import { buildCombatInputs } from './systems/common/combat-sim-inputs.js';
import { createCombatSim } from './systems/common/combat-sim-core.js';
import { autoPlayer } from './systems/common/combat-sim-player.js';
import { combatAfkGains } from './systems/common/combat-afk.js';
import { combatTarget } from './systems/common/combat-outcomes.js';
import { refineryProductionInputs, refineryProductionBatch } from './systems/w3/refinery.js?v=glimbo-acquisition-2';
import { trappingCollectionInputs } from './systems/w3/trapping.js';
import { worshipTdInputs } from './systems/w3/worship-td.js';
import { cookingLadleStats, ladleClaimPlan } from './systems/w4/cooking-ladle.js';
import { spelunkAfkLocations, spelunkAfkInputs, spelunkAfkClaim } from './systems/w7/spelunk-afk.js?v=glimbo-acquisition-2';

const trades = glimboTrades();
const combatKeys = new Set(['Coral3', 'Coral4', 'w7B1b', 'w7B11b', 'SilverPen', 'Quest110']);

function requireRows(raw, ci) {
  for (const key of ['Rift', 'Meals', 'Lab', 'StampLv', 'CauldronInfo', 'Spelunk', 'Research',
    'UpgVault', 'Tower', 'GemItemsPurchased', 'AchieveReg', 'Sailing', 'Atoms',
    'Lv0_' + ci, 'SL_' + ci, 'EquipOrder_' + ci, 'EquipQTY_' + ci,
    'CardEquip_' + ci, 'Prayers_' + ci, 'BuffsActive_' + ci, 'POu_' + ci]) {
    const value = rawValue(raw, key);
    if (!value || typeof value !== 'object')
      throw new Error('Required saved inputs are unavailable: ' + key);
  }
  number(rawValue(raw, 'FoodSlO_' + ci), 'Owned food slots');
}

function assertTree(tree) {
  if (!tree || tree.unavailable || tree.notApplicable || tree.error || !Number.isFinite(tree.val))
    throw new Error(tree?.reason || tree?.note || 'Acquisition formula is unavailable.');
  for (const child of tree.children || []) assertTree(child);
}

function load(raw, setup) {
  const patched = setup ? applyCombatSetup(raw, setup) : structuredClone(raw);
  const data = patched.data || patched;
  if (data.OptionsListAccount != null) data.OptLacc = structuredClone(data.OptionsListAccount);
  loadSaveData(patched);
  return patched;
}

// This evaluator owns loader state and must run in a dedicated worker.
export async function evaluateGlimboAcquisition(raw, options, onProgress = () => {}) {
  const targeted = options.material != null;
  const ci = Number(options.charIdx);
  if (!characterOptions(raw).some(character => character.ci === ci))
    throw new Error('Choose a real saved character.');
  if (options.setup && Number(options.setup.charIdx) !== ci) throw new Error('Loadout belongs to another character.');
  const seconds = Math.round(number(options.hours, 'Projection hours', 121 / 3600) * 3600);
  const sampleSeconds = number(options.sampleSeconds ?? (targeted ? 1 : undefined), 'Combat sample seconds', 1);
  const checkin = Math.round(number(options.checkinHours, 'Claim check-in hours', 121 / 3600) * 3600);
  const trials = number(options.trials, 'Combat trials', 1);
  const seed = number(options.seed, 'Combat seed');
  if (!Number.isInteger(seed) || seed > 0xffffffff) throw new Error('Combat seed must be a 32-bit unsigned integer.');
  if (seconds > 30 * 86400 || sampleSeconds > 86400 || trials > 8 || !Number.isInteger(trials))
    throw new Error('Use at most 30 days, 24-hour samples and eight trials.');
  if (!['active', 'afk'].includes(options.mode)) throw new Error('Choose Active or AFK combat.');
  if (targeted && !trades.some(trade => trade.material === options.material))
    throw new Error('Choose a Glimbo trade material.');
  const patched = load(raw, options.setup), reductions = glimboCostInputs(saveData, optionsListData);
  const rows = trades.filter(trade => !targeted || trade.material === options.material).map(trade => {
    let cost = null, stock = null, error = null;
    try {
      if (reductions.trades[trade.index] == null) throw new Error('Paid trade count is unavailable.');
      cost = glimboCost(trade.index, reductions.trades[trade.index], reductions).cost;
      number(cost, 'Trade quote', 1);
      stock = glimboMaterialStock(saveData, patched, ci, trade.material);
    } catch (failure) { error = failure.message; }
    return { ...trade, cost, stock, shortfall: cost != null && stock ? Math.max(0, cost - stock.total) : null,
      partial: reductions.partial, error, sources: [] };
  });
  const finish = () => {
    onProgress({ fraction: 1, label: 'Finished.' });
    return { rows, options: { ...options, setup: undefined }, notes: [
      'Each source is an independent activity scenario. No purchases, imported-save changes or editor writes.',
      targeted ? 'Runs stop at the next captured quote or the selected time ceiling. Expected claim thresholds and seeded combat outcomes are not guarantees.'
        : 'Expected or sampled reward thresholds are not guaranteed acquisition times.',
      'Mechanics and component overrides apply only to combat; noncombat sources retain fixed saved bonuses and exclude pickup losses.',
    ] };
  };
  if (targeted && (rows[0].shortfall === 0 || rows[0].error)) {
    rows[0].etaSeconds = rows[0].shortfall === 0 ? 0 : null;
    rows[0].best = null;
    rows[0].sources = [{ label: 'Accessible saved stock', quantity: 0, etaSeconds: rows[0].etaSeconds,
      error: rows[0].error, elapsedSeconds: 0 }];
    return finish();
  }
  const add = (material, source) => {
    const row = rows.find(row => row.material === material);
    if (row) row.sources.push(source);
  };
  const family = (materials, label, work) => {
    materials = materials.filter(material => rows.some(row => row.material === material));
    if (!materials.length) return;
    const lengths = new Map(materials.map(material => [material, rows.find(row => row.material === material).sources.length]));
    try { work(); }
    catch (error) {
      for (const material of materials) {
        rows.find(row => row.material === material).sources.length = lengths.get(material);
        add(material, { label, error: error.message });
      }
    }
  };
  const timeline = (material, label, events, notes) => {
    const row = rows.find(row => row.material === material);
    const outcome = glimboTimelineOutcome(events, material, row.shortfall ?? Number.MAX_VALUE, targeted);
    add(material, { label, ...outcome, etaSeconds: row.shortfall == null ? null : outcome.etaSeconds,
      elapsedSeconds: targeted ? outcome.etaSeconds ?? seconds : seconds,
      partial: true, notes });
  };
  onProgress({ fraction: 0, label: 'Evaluating fixed-save acquisition' });
  family(trades.filter(row => row.material.startsWith('Refinery')).map(row => row.material), 'Refinery', () => {
    const slots = glimboStorageSlots(saveData, patched);
    const inputs = refineryProductionInputs(saveData, ci, { storageSlots: slots });
    const etas = new Map();
    const saltRows = rows.filter(row => row.material.startsWith('Refinery'));
    const result = refineryProductionBatch(inputs, seconds, {
      stopWhen: targeted ? (time, balances) => saltRows.some(row =>
        row.stock.inventory + (balances[row.material] ?? 0) >= row.cost) : undefined,
      onBalance: (time, balances) => {
      for (const row of saltRows) if (!etas.has(row.material) && row.stock && row.cost != null
        && row.stock.inventory + balances[row.material] >= row.cost) etas.set(row.material, time);
    } });
    for (const row of saltRows) {
      const balance = result.storageBalances[row.material];
      if (!balance) {
        row.sources.push({ label: 'Finite-fuel Refinery', error: 'This salt recipe is not unlocked in the saved Refinery.' });
        continue;
      }
      add(row.material, { label: 'Finite-fuel Refinery', quantity: balance.change, initial: null, generated: null,
        etaSeconds: etas.get(row.material) ?? null,
        elapsedSeconds: result.seconds,
        partial: result.partial, notes: [...result.notes,
          'Net spendable change includes collection of saved power and newly produced salts, minus downstream fuel debits.',
          'Saved ranks, running flags, automatic collection and fuel only; no manual refining, rank-ups or Printer refills. Uncollected power is not spendable.'],
        supplyLimited: result.supplyLimited });
    }
  });
  const critters = ['Critter7A', 'Critter9A', 'Critter10A', 'Critter11'];
  family(critters, 'Saved traps', () => {
    requireRows(patched, ci);
    number(optionsListData[363], 'Compounder days');
    const built = buildCombatInputs(saveData, ci, Number(rawValue(patched, 'CurrentMap_' + ci)), { rawSave: patched });
    if (built.entries.boostFoodEffect.status === 'unavailable') throw new Error('Collector food effect is unavailable.');
    const inputs = trappingCollectionInputs(saveData, ci, built.values.boostFoodEffect);
    const traps = [];
    for (const owner of characterOptions(patched)) {
      const saved = rawValue(patched, 'PldTraps_' + owner.ci);
      if (!saved || typeof saved !== 'object') throw new Error('Saved traps missing for ' + owner.name);
      for (const row of rowValues(saved).slice(0, 8)) {
        const value = rowValues(typeof row === 'string' ? JSON.parse(row) : row);
        if (Number(value[0]) === -1) continue;
        number(value[0], 'Trap map');
        traps.push({ key: value[3], progress: number(value[2], 'Trap progress'),
          quantity: number(value[4], 'Stored trap quantity'), seconds: number(value[6], 'Trap duration'),
          exp: number(value[7], 'Stored trap EXP'), rarePct: number(value[8], 'Stored shiny percentage') });
      }
    }
    const events = glimboTrapTimeline(traps, inputs, seconds,
      targeted ? { material: options.material, shortfall: rows[0].shortfall } : undefined);
    for (const material of critters.filter(key => rows.some(row => row.material === key)))
      timeline(material, 'Saved traps: Collect All on cooldown', events, [
      'Assumes access to nondestructive Collect All and immediate collection whenever each saved trap finishes.',
      'Stored placements are not repriced. Collector bonuses, Compounder days, food and levels stay fixed; inventory retention is not guaranteed.',
      'Shiny quantities and their time thresholds are expectations, not guaranteed finds.',
    ]);
  });
  family(['Soul8'], 'Worship All Quick', () => {
    requireRows(patched, ci);
    number(rawValue(patched, 'PlayerStuff_' + ci, [0]), 'Saved Worship charge');
    number(rawValue(patched, 'TotemInfo', [0, 7]), 'Soul 8 record', 5);
    number(optionsListData[501], 'First All Quick flag');
    const input = worshipTdInputs(saveData, ci);
    for (const key of ['speed', 'chargeMax', 'souls', 'efficiency']) assertTree(input.breakdowns[key]);
    const events = glimboWorshipTimeline(input, seconds, checkin,
      Math.max(0, number(rawValue(patched, 'TimeAway', ['ShopRestock']), 'Daily reset countdown', -Number.MAX_VALUE)),
      targeted ? rows[0].shortfall : undefined);
    timeline('Soul8', 'Soul 8: All Quick at check-ins', events, [
      'Assumes the selected Soul 8 trial menu is available at each check-in; its trial supplies both the charge cost and reward.',
      'Saved initial charge is claimed immediately. Later charge is capacity-clamped; daily resets restore the first-All-Quick bonus.',
      'Fixed skull, food, cards, levels and bonuses; per-pass food/card rewards, travel and storage losses are excluded.',
    ]);
  });
  family(['Ladle'], 'Cooking claims', () => {
    requireRows(patched, ci);
    const stats = cookingLadleStats(saveData, ci, { claimHours: checkin / 3600 });
    for (const key of ['efficiency', 'afk', 'prowess']) assertTree(stats.trees[key]);
    const claimers = [{ charIdx: ci, rawPerHour: stats.rawPerHour, capHours: stats.claimCapHours,
      doubleChance: stats.doubleChance, claimHours: checkin / 3600 }];
    let expected = 0, events = [];
    if (targeted) {
      let acquired = 0;
      for (let start = 0; start < seconds && acquired < rows[0].shortfall; start += checkin) {
        const window = Math.min(checkin, seconds - start);
        if (window <= 120) break;
        const batch = ladleClaimPlan(claimers, window / 3600, { ignorePending: true });
        for (const claim of batch.claims) {
          events.push({ seconds: start + Math.round(claim.atHours * 3600), quantity: claim.min });
          expected += claim.expected;
          acquired += claim.min;
          if (acquired >= rows[0].shortfall) break;
        }
      }
    } else {
      const plan = ladleClaimPlan(claimers, seconds / 3600, { ignorePending: true });
      expected = plan.expectedLadles;
      events = plan.claims.map(claim => ({
        seconds: Math.round(claim.atHours * 3600), quantity: claim.min,
      }));
    }
    timeline('Ladle', 'Cooking: guaranteed claims', events,
      ['Independent selected-character Cooking scenario; fresh AFK time only. Prayer caps and per-claim floors apply.',
      'Post Office doubling is upside only; expected total: ' + expected + '. No Blue Jellyfish hours become ladles.']);
  });
  family(['Spelunking4'], 'Chapter-page AFK collection', () => {
    const location = spelunkAfkLocations(saveData, ci, { accessibleOnly: true }).find(row => row.item === 'Spelunking4');
    if (!location) throw new Error('Chapter-page resource location is not verified accessible.');
    const input = spelunkAfkInputs(saveData, ci, { mapIdx: location.mapIdx, afkTarget: location.key, rawSave: patched });
    if (!input.available) throw new Error(input.reasons.join(' '));
    const events = [];
    let acquired = 0;
    for (let at = checkin; at <= seconds; at += checkin) {
      const quantity = spelunkAfkClaim(input, checkin).pages;
      events.push({ seconds: at, quantity });
      acquired += quantity;
      if (targeted && acquired >= rows[0].shortfall) break;
    }
    if ((!targeted || acquired < rows[0].shortfall) && seconds % checkin > 120)
      events.push({ seconds, quantity: spelunkAfkClaim(input, seconds % checkin).pages });
    timeline('Spelunking4', location.name + ': overworld AFK gathers', events, [
      'Main chapter-page resource claims at the accessible overworld node, not reading or expeditions.',
      'Fresh AFK time, frozen equipment/food/levels; Prayer caps and double flooring apply. Rare drops, skill EXP and pickup capacity are excluded.',
    ]);
  });
  for (const material of ['Pearl6', 'Timecandy5']) add(material, {
    label: 'No repeatable source modeled', error: 'A repeatable acquisition frequency is not established. Saved accessible stock still counts.',
  });
  const needsCombat = !targeted || combatKeys.has(options.material);
  const availableMaps = needsCombat ? glimboAcquisitionMaps(raw, ci, targeted ? options.material : undefined) : [];
  if (targeted && needsCombat && options.mapId === 'all')
    throw new Error('Choose one combat map for the selected material.');
  if (needsCombat && options.mapId !== 'all' && !availableMaps.some(map => String(map.id) === String(options.mapId)))
    throw new Error('The selected combat map is not verified accessible or relevant.');
  const maps = availableMaps.filter(map => (options.mapId === 'all' || String(map.id) === String(options.mapId))
    && (options.mode !== 'afk' || combatTarget(saveData, ci, map.mapIdx,
      { afkClaim: true, holeCavern: map.holeCavern }).applicable));
  if (needsCombat && options.mapId !== 'all' && !maps.length) throw new Error('The selected map does not support an AFK fighting claim.');
  const count = maps.length * (options.mode === 'active' ? trials : 1);
  let completed = 0;
  for (const map of maps) {
    const profile = mapDropProfile(map.mapIdx, map.holeCavern == null ? undefined
      : ({ 8: 'caveB', 14: 'caveC', 17: 'caveD' })[map.holeCavern]);
    const keys = [...combatKeys].filter(key => (!targeted || key === options.material) && (profile.items[key] || key === 'Quest110'
      && options.mode === 'active' && Object.keys(profile.items).some(key => key.startsWith('EquipmentStatues'))));
    if (!keys.length) continue;
    const totals = Object.fromEntries(keys.map(key => [key, 0]));
    let duration = 0, failures = [], notes = [];
    const attempts = [];
    for (let trial = 0; trial < (options.mode === 'active' ? trials : 1); trial++) {
      try {
        let combatRaw = patched;
        if (options.mode === 'active' && keys.includes('Quest110')) {
          const order = rowValues(rawValue(patched, 'InventoryOrder_' + ci));
          const patches = order.flatMap((key, index) => String(key).startsWith('EquipmentStatues')
            ? [{ system: 'raw', key: 'ItemQTY_' + ci, path: [index], value: 0 }] : []);
          combatRaw = applyCombatSetup(patched, { charIdx: ci, patches });
        }
        loadSaveData(combatRaw);
        if (options.mode === 'afk') {
          const claimAt = at => withCombatTerms(options.setup?.termOverrides, () => combatAfkGains(saveData, ci, map.mapIdx, at / 3600, {
            rawSave: combatRaw, toggles: options.setup?.toggles, holeCavern: map.holeCavern,
          }));
          let result, elapsed = seconds;
          const boundaries = targeted ? Array.from({ length: Math.floor(seconds / checkin) },
            (_, index) => (index + 1) * checkin) : [seconds];
          if (!boundaries.length || boundaries.at(-1) !== seconds) boundaries.push(seconds);
          for (const at of boundaries) {
            result = claimAt(at);
            if (result.unavailable) throw new Error(result.reason);
            if (!Array.isArray(result.drops)) throw new Error('AFK drop outcomes are unavailable.');
            elapsed = at;
            if (targeted && number(result.drops.find(row => row.key === options.material)?.expected ?? 0,
              'AFK reward') >= rows[0].shortfall) break;
          }
          if (result.unavailable) throw new Error(result.reason);
          if (!Array.isArray(result.drops)) throw new Error('AFK drop outcomes are unavailable.');
          for (const key of keys) totals[key] += number(result.drops.find(row => row.key === key)?.expected ?? 0, 'AFK reward');
          duration += elapsed;
          if (targeted) attempts.push({ elapsedSeconds: elapsed, quantity: totals[options.material],
            reached: totals[options.material] >= rows[0].shortfall, reason: 'Single AFK claim expectation' });
          notes.push(...(result.warnings || []), ...(result.notes || []),
            'One finite AFK claim before pickup limits. Earlier check-ins evaluate alternative single-claim durations, not accumulated claims.');
        } else {
          const baseOverrides = { ...(map.holeCavern == null ? {} : { holeCavern: map.holeCavern }),
            useSavedBuffs: !!options.useSavedBuffs || !!options.setup?.patches?.some(patch => patch.system === 'buffs') };
          const overrides = options.setup?.toggles ? withCombatTerms(options.setup.termOverrides, () => resolveToggleOverrides({
            saveData, charIdx: ci, mapIdx: map.mapIdx, rawSave: combatRaw, toggles: options.setup.toggles, baseOverrides,
          })) : baseOverrides;
          const sim = withCombatTerms(options.setup?.termOverrides, () => createCombatSim({
            saveData, charIdx: ci, mapIdx: map.mapIdx, seed: (seed + trial) >>> 0,
            options: { rawSave: combatRaw, player: autoPlayer(), inputOverrides: overrides, telemetry: false,
              eventLogMax: 0, timelineEveryMs: Number.MAX_SAFE_INTEGER },
          }));
          if (sim.unsupported) throw new Error(sim.unsupported);
          const limit = targeted ? seconds : sampleSeconds;
          const acquired = () => sim.rewardsState.ledger.byItem[options.material]?.qtyPicked ?? 0;
          let reached = false;
          while (sim.timeMs < limit * 1000 && !sim.ended && !reached) {
            const steps = Math.min(4000, Math.ceil((limit * 1000 - sim.timeMs) / 10));
            withCombatTerms(options.setup?.termOverrides, () => {
              for (let step = 0; step < steps && !sim.ended && !reached; step++) {
                sim.step();
                if (targeted) reached = acquired() >= rows[0].shortfall;
              }
            });
            if (targeted) onProgress({ fraction: .15 + .85 * (trial + sim.timeMs / (limit * 1000)) / trials,
              label: 'Trial ' + (trial + 1) + '/' + trials + ': ' + acquired() + '/' + rows[0].shortfall
                + ' new items, ' + Math.floor(sim.timeMs / 1000) + 's' });
            await new Promise(resolve => setTimeout(resolve, 0));
          }
          const early = sim.timeMs < limit * 1000 && !reached;
          if (early && !targeted) throw new Error('Combat ended early: ' + sim.ended?.reason);
          if (early) failures.push('Combat ended early: ' + sim.ended?.reason);
          const result = sim.summary();
          notes.push(...Object.entries(sim.inputs.entries || {}).filter(([, entry]) =>
            entry.status === 'unavailable' || entry.status === 'partial').map(([key, entry]) =>
            key + ': ' + (entry.reason || entry.note || entry.status)));
          notes.push(...Object.entries(result.unmodelled || {}).map(([key, value]) => key + ': ' + JSON.stringify(value)));
          if (!result.rewards?.byItem) throw new Error('Combat pickup ledger is unavailable.');
          for (const key of keys) totals[key] += number(result.rewards.byItem[key]?.qtyPicked ?? 0, 'Picked reward');
          duration += sim.timeMs / 1000;
          if (targeted) attempts.push({ seed: (seed + trial) >>> 0, elapsedSeconds: sim.timeMs / 1000,
            quantity: acquired(), reached, reason: reached ? 'Next quote reached'
              : early ? 'Combat ended early: ' + sim.ended?.reason : 'Time ceiling reached' });
          notes.push('Actual newly picked items; starting statue supply is excluded from Zenith samples. No unlimited inventory, replay or telemetry.',
            targeted ? 'One uninterrupted seeded run per trial, including modeled food, bag and level changes. No rate extrapolation.'
              : 'Sampled mean rate held fixed beyond the sample; food, levels, bag capacity and account progression are not projected through that tail.');
        }
      } catch (error) {
        failures.push(error.message);
        if (targeted) attempts.push({ seed: (seed + trial) >>> 0, elapsedSeconds: null,
          quantity: null, reached: false, reason: error.message });
      }
      completed++;
      onProgress({ fraction: .15 + .85 * completed / Math.max(1, count), label: map.name + ' (' + completed + '/' + count + ')' });
    }
    for (const key of keys) {
      const row = rows.find(row => row.material === key);
      const rate = failures.length ? null : number(totals[key] / duration, 'Measured reward rate');
      const quantity = failures.length ? null : number(targeted ? totals[key] / Math.max(1, attempts.length)
        : options.mode === 'active' ? rate * seconds : totals[key], 'Projected reward');
      const etaSeconds = targeted ? !failures.length && attempts.length
        && attempts.every(attempt => attempt.reached) ? duration / attempts.length : null
        : failures.length || row.shortfall == null ? null : row.shortfall === 0 ? 0 : options.mode === 'active' && rate > 0 ? row.shortfall / rate
        : options.mode === 'afk' && row.shortfall != null && quantity >= row.shortfall ? seconds : null;
      add(key, { label: (options.mode === 'active' ? 'Active: ' : 'AFK: ') + map.name, mapId: map.id,
        quantity, initial: failures.length ? null : 0, generated: quantity, perHour: rate == null ? null : rate * 3600, etaSeconds, partial: true,
        error: failures.length ? failures.join('; ') : null, notes: [...new Set(notes)],
        attempts, elapsedSeconds: attempts.some(attempt => attempt.elapsedSeconds == null)
          ? null : duration / Math.max(1, attempts.length),
        etaLabel: options.mode === 'afk' ? 'Expected single-claim threshold'
          : targeted ? 'Mean reached time (all trials reached)' : 'Sampled rate estimate' });
    }
  }
  for (const row of rows) {
    const valid = row.sources.filter(source => !source.error);
    row.best = valid.filter(source => source.etaSeconds != null).sort((a, b) => a.etaSeconds - b.etaSeconds)[0] || null;
    row.etaSeconds = row.shortfall === 0 ? 0 : row.best?.etaSeconds ?? null;
    if (!row.sources.length) row.sources.push({ label: 'No selected source', error: 'No relevant accessible map was selected.' });
  }
  return finish();
}
