// ===== ORE MUNCHER =====
import { oreMunchDefinitions } from '../../data/common/account-progress.js';

const definitions = oreMunchDefinitions();

function _number(value, name, integer = false) {
  if (!['number', 'string'].includes(typeof value) || String(value).trim() === ''
    || !Number.isFinite(Number(value)) || Number(value) < 0
    || integer && !Number.isSafeInteger(Number(value))) throw new Error(name + ' is missing or invalid.');
  return Number(value);
}

function _index(value, count, name) {
  value = _number(value, name, true);
  if (value >= count) throw new Error('Invalid ' + name + '.');
  return value;
}

export function oreMuncherInputs(S, { companion, arcade, grid = 0, event70 = 0 }) {
  return {
    ranks: Array.from({ length: 7 }, (_, i) => _number(S.research?.[19]?.[2 * i], 'Muncher rank', true)),
    exp: Array.from({ length: 7 }, (_, i) => _number(S.research?.[19]?.[2 * i + 1], 'Muncher EXP')),
    levels: Array.from({ length: 35 }, (_, i) => _number(S.research?.[20]?.[i], 'Upgrade level', true)),
    companion: _number(companion, 'Companion EXP bonus'),
    arcade: _number(arcade, 'Arcade EXP bonus'),
    grid: _number(grid, 'Research Grid EXP bonus'),
    event70: _number(event70, 'Event Shop cost reduction'),
  };
}

function _bonus(input, muncher, upgrade) {
  return definitions[muncher][upgrade].perLevel * input.levels[5 * muncher + upgrade];
}

export function oreMuncherExpRate(input) {
  const rate = (1 + input.companion / 100) * (1 + input.arcade / 100)
    * (1 + (input.grid ?? 0) / 100)
    * (1 + (_bonus(input, 0, 1) + (_bonus(input, 2, 1)
      + (_bonus(input, 4, 1) + _bonus(input, 6, 1)))) / 100);
  return _number(rate, 'Muncher EXP rate');
}

export function oreMuncherRankRequirement(rank) {
  rank = _number(rank, 'Muncher rank', true);
  return _number(Math.pow(rank, 2) + (5 * Math.pow(1.12, rank) + 3 * rank), 'Rank requirement');
}

export function oreMuncherQuote(input, muncher, upgrade) {
  muncher = _index(muncher, 7, 'Muncher');
  upgrade = _index(upgrade, 5, 'upgrade');
  const definition = definitions[muncher][upgrade];
  const rank = input.ranks[muncher], level = input.levels[5 * muncher + upgrade];
  const reduction = Math.max(.001,
    1 / (1 + rank * (1 + _bonus(input, 1, 1)) / 100)
    * (1 / (1 + _bonus(input, 3, 1) / 100))
    * (1 / (1 + _bonus(input, 5, 1) / 100))
    * (1 / (1 + 2 * (input.event70 ?? 0))));
  const cost = _number(reduction * definition.baseCost * Math.pow(definition.growth, level), 'Upgrade quote');
  return { ...definition, rank, level, reduction, cost, bonus: _bonus(input, muncher, upgrade),
    nextBonus: definition.perLevel * (level + 1), unlocked: rank >= definition.rankRequired };
}

export function settleOreMuncherRank(rank, exp) {
  rank = _number(rank, 'Muncher rank', true);
  exp = _number(exp, 'Muncher EXP');
  let gained = 0;
  while (exp >= oreMuncherRankRequirement(rank)) {
    if (++gained > 10000) throw new Error('Rank settlement exceeds 10000 levels.');
    exp -= oreMuncherRankRequirement(rank);
    rank++;
  }
  return { rank, exp, gained, requirement: oreMuncherRankRequirement(rank) };
}

export function oreMuncherTeam(matrix, assignments) {
  const totals = Array.from({ length: 14 }, (_, i) => ({ key: 'Ore' + (i + 1), rate: 0, characters: [], errors: [] }));
  for (const character of matrix) {
    const key = assignments[character.ci];
    if (key == null || key === '') continue;
    const row = totals.find(row => row.key === key);
    if (!row) throw new Error('Invalid ore assignment.');
    const cell = character.ores.find(cell => cell.key === key);
    row.characters.push(character.ci);
    if (cell?.error || !cell || !Number.isFinite(cell.rate) || cell.rate < 0) row.errors.push(character.name + ': ' + (cell?.error || 'Rate unavailable.'));
    else row.rate += cell.rate;
    _number(row.rate, 'Team ore rate');
  }
  return totals.map(row => ({ ...row, rate: row.errors.length ? null : row.rate }));
}

export function oreMuncherRankEta(input, muncher, characters) {
  muncher = _index(muncher, 7, 'Muncher');
  const requirement = oreMuncherRankRequirement(input.ranks[muncher]);
  const remaining = Math.max(0, requirement - _number(input.exp[muncher], 'Muncher EXP'));
  const rate = _number(oreMuncherExpRate(input) * characters.length, 'Team Muncher EXP rate');
  return { hours: remaining === 0 ? 0 : rate > 0 ? remaining / rate : null,
    rate, remaining, ready: remaining === 0 };
}

export function oreMuncherUpgradeEtas(input, team, stock) {
  return definitions.flat().map(definition => {
    try {
      const quote = oreMuncherQuote(input, definition.muncher, definition.upgrade);
      const owned = stock[definition.material];
      const rate = team.find(row => row.key === definition.material)?.rate;
      const error = owned?.error || (owned == null ? 'Spendable stock is unavailable.' : null);
      const missing = error ? null : Math.max(0, quote.cost - _number(owned.total, 'Ore stock'));
      return { ...quote, owned: error ? null : owned.total, rate, error,
        hours: !quote.unlocked || missing == null ? null : missing === 0 ? 0
          : rate > 0 ? missing / rate : null };
    } catch (error) { return { ...definition, error: error.message, hours: null }; }
  });
}

function _projectionCount(count) {
  count = _number(count, 'Projection levels', true);
  if (count < 1 || count > 50) throw new Error('Projection requires 1-50 levels.');
  return count;
}

export function oreMuncherUpgradeProjection(input, muncher, upgrade, team, stock, count = 50) {
  count = _projectionCount(count);
  const first = oreMuncherQuote(input, muncher, upgrade);
  const owned = stock[first.material], stream = team.find(row => row.key === first.material);
  let ownedTotal = null, rate = null;
  const errors = [];
  try {
    if (owned?.error) throw new Error(owned.error);
    ownedTotal = _number(owned?.total, 'Spendable ore stock');
  } catch (error) { errors.push(error.message); }
  try {
    if (stream?.errors?.length) throw new Error(stream.errors.join(' '));
    rate = _number(stream?.rate, 'Assigned ore rate');
  } catch (error) { errors.push(error.message); }
  const state = { ...input, levels: [...input.levels] }, rows = [];
  let cumulativeCost = 0;
  for (let i = 0; i < count; i++) {
    const quote = oreMuncherQuote(state, muncher, upgrade);
    cumulativeCost = _number(cumulativeCost + quote.cost, 'Cumulative upgrade cost');
    const missing = ownedTotal == null ? null : Math.max(0, cumulativeCost - ownedTotal);
    rows.push({ level: quote.level + 1, cost: quote.cost, cumulativeCost,
      hours: !quote.unlocked || missing == null ? null : missing === 0 ? 0
        : rate > 0 ? _number(missing / rate, 'Upgrade farming time') : null });
    state.levels[5 * first.muncher + first.upgrade]++;
  }
  return { material: first.material, unlocked: first.unlocked, rankRequired: first.rankRequired,
    owned: ownedTotal, rate, error: errors.join(' ') || null, rows };
}

export function oreMuncherRankProjection(input, muncher, characters, count = 50) {
  count = _projectionCount(count);
  const eta = oreMuncherRankEta(input, muncher, characters);
  const rank = _number(input.ranks[muncher], 'Muncher rank', true), exp = _number(input.exp[muncher], 'Muncher EXP');
  let cumulativeExp = 0;
  const rows = Array.from({ length: count }, (_, i) => {
    const requirement = oreMuncherRankRequirement(rank + i);
    cumulativeExp = _number(cumulativeExp + requirement, 'Cumulative rank EXP');
    const remaining = Math.max(0, cumulativeExp - exp);
    return { level: rank + i + 1, cost: requirement, cumulativeCost: cumulativeExp,
      hours: remaining === 0 ? 0 : eta.rate > 0 ? _number(remaining / eta.rate, 'Rank farming time') : null };
  });
  return { rate: eta.rate, rows };
}

export const ORE_MUNCHER_GOALS = Object.freeze([
  { id: 'muncher-exp', name: 'Muncher EXP/hour' },
  { id: 'mining-exp', name: 'Mining EXP multiplier' },
  { id: 'mining-efficiency', name: 'Mining efficiency multiplier' },
  { id: 'feed-cost', name: 'Feed cost reduction' },
]);

function _goalValue(input, goal) {
  if (goal === 'muncher-exp') return oreMuncherExpRate(input);
  if (goal === 'feed-cost') {
    return Math.exp(input.ranks.reduce((sum, _, m) =>
      sum - Math.log(oreMuncherQuote(input, m, 0).reduction), 0) / 7);
  }
  const munchers = goal === 'mining-exp' ? [0, 2, 4] : [1, 3, 5, 6];
  return munchers.reduce((value, m) => value * (1 + _bonus(input, m, 0) / 100), 1);
}

function _farm(input, team, hours) {
  const updated = { ...input, ranks: [...input.ranks], exp: [...input.exp] };
  const rate = oreMuncherExpRate(input);
  const counts = _teamCounts(team);
  for (let m = 0; m < 7; m++) {
    const settled = settleOreMuncherRank(input.ranks[m], input.exp[m] + hours * rate * counts[m]);
    updated.ranks[m] = settled.rank; updated.exp[m] = settled.exp;
  }
  return updated;
}

function _teamCounts(team) {
  const counts = Array(7).fill(0);
  for (const row of team) counts[Math.floor((Number(row.key.slice(3)) - 1) / 2)] += row.characters?.length || 0;
  return counts;
}

function _rankEvents(input, team, hours, startHours) {
  const counts = _teamCounts(team), rate = oreMuncherExpRate(input), events = [];
  const endRanks = _farm(input, team, hours).ranks;
  for (let m = 0; m < 7; m++) {
    let rank = input.ranks[m], needed = -input.exp[m], gained = 0;
    const end = endRanks[m];
    while (rank < end) {
      needed += oreMuncherRankRequirement(rank++);
      events.push({ muncher: m, rank, hours: startHours + (needed <= 0 ? 0 : needed / (rate * counts[m])) });
      if (++gained > 10000) throw new Error('Rank events exceed 10000 levels.');
    }
  }
  return events.sort((a, b) => a.hours - b.hours || a.muncher - b.muncher);
}

function _farmingLayouts(matrix, assignments, farming, target, candidates, input, balances) {
  if (farming === 'current') return [assignments];
  const participants = matrix.filter(row => assignments[row.ci]);
  const canMine = (row, key) => row.ores.some(cell =>
    cell.key === key && !cell.error && Number.isFinite(cell.rate) && cell.rate >= 0);
  if (!participants.length) return [];
  const focused = Object.fromEntries(matrix.map(row =>
    [row.ci, assignments[row.ci] ? (canMine(row, target) ? target : assignments[row.ci]) : '']));
  const layouts = participants.every(row => canMine(row, target)) ? [focused] : [];
  if (farming === 'parallel') {
    layouts.push(assignments);
    const otherKeys = [...new Set(candidates.map(candidate => candidate.material))].filter(key => key !== target);
    for (const other of otherKeys) {
      const costs = key => Math.min(...candidates.filter(candidate => candidate.material === key)
        .map(candidate => Math.max(0, oreMuncherQuote(input, candidate.muncher, candidate.upgrade).cost - balances[key])));
      const targetCost = Math.max(1, costs(target)), otherCost = Math.max(1, costs(other));
      const ordered = [...participants].sort((a, b) => {
        const advantage = row => (row.ores.find(cell => cell.key === target && !cell.error)?.rate || 0) / targetCost
          - (row.ores.find(cell => cell.key === other && !cell.error)?.rate || 0) / otherCost;
        return advantage(b) - advantage(a) || a.ci - b.ci;
      });
      for (const fraction of [.25, .5, .75]) {
        const layout = { ...focused }, count = Math.max(1, Math.round(ordered.length * fraction));
        ordered.forEach((row, i) => {
          const preferred = i < count ? target : other;
          layout[row.ci] = canMine(row, preferred) ? preferred : assignments[row.ci];
        });
        layouts.push(layout);
      }
    }
  }
  return [...new Map(layouts.map(layout => [JSON.stringify(layout), layout])).values()];
}

export function planOreMuncher(input, team, stock, {
  hours = 168, depth = null, beamWidth = 24, goal = 'muncher-exp', farming = 'current',
  matrix = null, assignments = {}, mining = null,
} = {}, onProgress = () => {}) {
  hours = _number(hours, 'Farming horizon');
  if (depth != null) depth = _number(depth, 'Purchase limit', true);
  beamWidth = _number(beamWidth, 'Beam width', true);
  if (hours > 8760 || (depth != null && (depth < 1 || depth > 64)) || beamWidth < 1 || beamWidth > 64)
    throw new Error('Planner limits: one year, 1-64 beam states, and optional 1-64 purchase depth.');
  if (!ORE_MUNCHER_GOALS.some(row => row.id === goal)) throw new Error('Invalid planner goal.');
  if (!['current', 'single', 'parallel'].includes(farming)) throw new Error('Invalid farming mode.');
  if (farming !== 'current' && !matrix) throw new Error('Character Mining rates are required for reassignment.');
  if (matrix && !Object.values(assignments).some(Boolean) && farming !== 'current')
    throw new Error('Assign at least one participating miner.');
  if (goal === 'mining-efficiency' && hours > 0 && !mining)
    throw new Error('Mining formula replay is required for efficiency purchases.');
  const direct = goal === 'mining-exp' ? [0, 2, 4] : goal === 'mining-efficiency' ? [1, 3, 5, 6] : [];
  const candidates = definitions.flat().filter(row => row.upgrade === 1
    || row.upgrade === 0 && direct.includes(row.muncher));
  const balances = {};
  for (const key of Array.from({ length: 14 }, (_, i) => 'Ore' + (i + 1))) {
    if (stock[key]?.error) throw new Error(stock[key].error);
    balances[key] = _number(stock[key]?.total, 'Stored ' + key + ' stock');
  }
  const savedExpRate = oreMuncherExpRate(input);
  const initialInput = _farm(input, team, 0);
  const finish = state => _farm(state.input, state.team, hours - state.time);
  let best = { input: initialInput, balances, time: 0, actions: [], team, assignments };
  const baseline = _goalValue(finish(best), goal);
  best.score = baseline;
  if (goal === 'feed-cost' && farming !== 'current') {
    const currentMatrix = mining ? mining(initialInput) : matrix;
    for (const candidate of candidates) for (const layout of _farmingLayouts(
      currentMatrix, assignments, farming, candidate.material, candidates, initialInput, balances)) {
      const state = { ...best, team: oreMuncherTeam(currentMatrix, layout), assignments: layout };
      state.score = _goalValue(finish(state), goal);
      if (state.score > best.score) best = state;
    }
  }
  let beam = [best], evaluated = 0;
  const better = (a, b) => a.score > b.score || a.score === b.score
    && (a.actions.length < b.actions.length || a.actions.length === b.actions.length && a.time < b.time);
  for (let pass = 0; (depth == null || pass < depth) && beam.length; pass++) {
    const next = [], seen = new Set();
    for (const state of beam) {
      const currentMatrix = mining ? mining(state.input) : matrix;
      const layouts = new Map(), phaseRate = oreMuncherExpRate(state.input);
      for (const candidate of candidates) {
        if (!layouts.has(candidate.material)) layouts.set(candidate.material, _farmingLayouts(
          currentMatrix, assignments, farming, candidate.material, candidates, state.input, state.balances)
          .map(layout => {
            const streams = currentMatrix ? oreMuncherTeam(currentMatrix, layout) : state.team;
            return { layout, streams, counts: _teamCounts(streams) };
          }));
        for (const { layout, streams, counts } of layouts.get(candidate.material)) {
          const rates = Object.fromEntries(streams.map(row => [row.key, _number(row.rate, 'Assigned ' + row.key + ' rate')]));
          const available = hours - state.time;
          const trial = wait => {
            const m = candidate.muncher;
            const projected = { ...state.input, ranks: [...state.input.ranks] };
            projected.ranks[m] = settleOreMuncherRank(state.input.ranks[m],
              state.input.exp[m] + wait * phaseRate * counts[m]).rank;
            const quote = oreMuncherQuote(projected, candidate.muncher, candidate.upgrade);
            return { quote, affordable: quote.unlocked
              && state.balances[quote.material] + wait * rates[quote.material] >= quote.cost };
          };
          let wait = 0, result = trial(0);
          if (!result.affordable) {
            if (!trial(available).affordable) continue;
            let lo = 0, hi = available;
            for (let i = 0; i < 40; i++) {
              const mid = (lo + hi) / 2;
              if (trial(mid).affordable) hi = mid; else lo = mid;
            }
            wait = hi; result = trial(wait);
          }
          const { quote } = result, projected = _farm(state.input, streams, wait), time = state.time + wait;
          const balances = Object.fromEntries(Object.keys(state.balances).map(key =>
            [key, _number(state.balances[key] + wait * (rates[key] || 0), 'Projected ore balance')]));
          balances[quote.material] = Math.max(0, balances[quote.material] - quote.cost);
          const updated = { ...projected, levels: [...projected.levels] };
          updated.levels[5 * candidate.muncher + candidate.upgrade]++;
          if (!Number.isSafeInteger(updated.levels[5 * candidate.muncher + candidate.upgrade]))
            throw new Error('Upgrade level exceeds numeric precision.');
          const child = { input: updated, balances, time, team: streams, assignments: layout,
            actions: [...state.actions, { ...quote, hours: time, waitHours: wait, toLevel: quote.level + 1,
              expRate: oreMuncherExpRate(updated), assignments: { ...layout },
              ranksBefore: [...state.input.ranks], ranksAfter: [...projected.ranks] }] };
          child.score = _goalValue(finish(child), goal);
          const key = JSON.stringify([updated.levels, updated.ranks, updated.exp, time, balances, layout]);
          if (seen.has(key)) continue;
          seen.add(key); evaluated++; next.push(child);
          if (better(child, best)) best = child;
        }
      }
      // Preserve every possible finalist of the diversity selection below without retaining all children.
      next.sort((a, b) => b.score - a.score || a.time - b.time);
      const retained = new Set(next.slice(0, beamWidth));
      for (const candidate of candidates) {
        const champion = next.find(row => row.actions.at(-1).muncher === candidate.muncher
          && row.actions.at(-1).upgrade === candidate.upgrade);
        if (champion) retained.add(champion);
      }
      for (let i = next.length - 1; i >= 0; i--) if (!retained.has(next[i])) next.splice(i, 1);
    }
    next.sort((a, b) => b.score - a.score || a.time - b.time);
    const diverse = [];
    for (const candidate of candidates) {
      const row = next.find(row => row.actions.at(-1).muncher === candidate.muncher
        && row.actions.at(-1).upgrade === candidate.upgrade);
      if (row && diverse.length < beamWidth) diverse.push(row);
    }
    for (const row of next) if (diverse.length < beamWidth && !diverse.includes(row)) diverse.push(row);
    beam = diverse;
    onProgress({ fraction: depth == null ? (pass + 1) / (pass + 9) : (pass + 1) / depth,
      label: 'Comparing purchase sequences: ' + (pass + 1) + ' purchases deep' });
  }
  let eventInput = initialInput, eventTime = 0;
  const initialRankUps = _rankEvents(input, team, 0, 0);
  const actions = best.actions.map(action => {
    const phaseTeam = matrix ? oreMuncherTeam(matrix, action.assignments) : team;
    const rankUps = _rankEvents(eventInput, phaseTeam, action.waitHours, eventTime);
    eventInput = _farm(eventInput, phaseTeam, action.waitHours);
    eventInput = { ...eventInput, levels: [...eventInput.levels] };
    eventInput.levels[5 * action.muncher + action.upgrade]++;
    eventTime = action.hours;
    return { ...action, rankUps };
  });
  const tailRankUps = _rankEvents(best.input, best.team, hours - best.time, best.time);
  onProgress({ fraction: 1, label: 'Purchase comparison complete' });
  return { actions, initialRankUps, goal, farming, baseline, value: best.score,
    expRate: oreMuncherExpRate(best.input), savedExpRate, gain: best.score / baseline - 1,
    ranks: finish(best).ranks, tail: { hours: hours - best.time, startHours: best.time,
      rankUps: tailRankUps, assignments: { ...best.assignments } },
    hours, evaluated, depth, beamWidth, proven: false, quotedBudget: true };
}
