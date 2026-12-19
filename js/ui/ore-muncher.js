import { initSaveLoader } from './save-loader.js';
import { fmtVal } from '../renderers/format.js';
import { oreMuncherTeam, oreMuncherExpRate, oreMuncherRankRequirement,
  settleOreMuncherRank, oreMuncherRankEta, oreMuncherUpgradeEtas,
  oreMuncherUpgradeProjection, oreMuncherRankProjection, ORE_MUNCHER_GOALS } from '../stats/systems/common/ore-muncher.js?v=ore-events-1';

const $ = id => document.getElementById(id);
const esc = value => String(value).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
let latestRaw = null, snapshot = null, worker = null, job = 0, active = null;
let saveRevision = 0;
let assignments = {}, plan = null, rosterKey = '', snapshotRaw = null;
let planGroups = [];
const openMunchers = new Set();
const openProjections = new Set(), projectionSelections = new Map(), openProjectionTables = new Set();
let projections = new Map();
const exact = (value, suffix = '', note = '') => value == null ? 'Unavailable'
  : `<span class="exact" tabindex="0" data-exact="${value}" data-tip="${esc(String(value) + suffix + (note ? '\n' + note : ''))}">${fmtVal(value)}${esc(suffix)}</span>`;
const time = hours => hours == null ? 'Not estimable' : hours === 0 ? 'Ready now'
  : exact(hours, ' h', hours >= 24 ? (hours / 24).toFixed(2) + ' days' : '');
const cell = (label, html) => `<td data-label="${esc(label)}">${html}</td>`;
const errorHtml = message => `<span class="error">${esc(message)}</span>`;
function showError(message) { $('error').textContent = message || ''; $('error').hidden = !message; }
function clearPlan() { plan = null; planGroups = []; $('plan-result').replaceChildren(); }
function clearLeveling() { $('level-result').replaceChildren(); }
function cancel(label = 'Cancelled.') {
  if (!active && !worker) return;
  worker?.terminate(); worker = null; active = null; job++;
  $('progress').hidden = true; $('cancel').disabled = true; $('status').textContent = label;
  $('plan').disabled = !snapshot?.input;
  $('level-run').disabled = !snapshot;
}
function run(type, payload) {
  cancel();
  showError('');
  const id = ++job;
  const revision = saveRevision;
  active = type;
  $('cancel').disabled = false; $('plan').disabled = true;
  $('level-run').disabled = true;
  $('progress').hidden = false; $('progress').value = 0;
  $('status').textContent = type === 'evaluate' ? 'Calculating saved Mining rates...'
    : type === 'leveling' ? 'Projecting Mining levels...' : 'Comparing purchase sequences...';
  const fail = message => {
    if (id !== job) return;
    cancel('Calculation failed.'); showError(message);
  };
  try {
    worker = new Worker(new URL('../workers/ore-muncher-worker.js?v=ore-events-1', import.meta.url), { type: 'module' });
    worker.onerror = event => { event.preventDefault(); fail(event.message || 'Ore Muncher worker failed.'); };
    worker.onmessageerror = () => fail('Could not read the worker response.');
    worker.onmessage = ({ data }) => {
      if (id !== job || data.id !== id) return;
      if (data.type === 'progress') {
        $('progress').value = Math.max($('progress').value, data.fraction);
        $('status').textContent = data.label; return;
      }
      if (data.type === 'error') { fail(data.error); return; }
      if (data.type !== 'done') return;
      if (!data.result) { fail('Worker returned no result.'); return; }
      cancel('Finished.');
      try {
        if (type === 'evaluate') {
          snapshot = data.result;
          snapshotRaw = payload.rawSave;
          renderSnapshot();
          $('stale').hidden = revision === saveRevision;
        } else if (type === 'leveling') renderLeveling(data.result);
        else { plan = data.result; renderPlan(); }
      } catch (error) { showError(error.message); }
      $('plan').disabled = !snapshot?.input;
      $('level-run').disabled = !snapshot;
    };
    worker.postMessage({ type, id, ...payload });
  } catch (error) { fail(error.message); }
}
function recalculate() {
  if (!latestRaw) return;
  $('stale').hidden = !snapshot;
  clearPlan(); clearLeveling();
  run('evaluate', { rawSave: latestRaw });
}
function renderRoster() {
  const selected = $('level-character').value;
  const roster = JSON.stringify(snapshot.matrix.map(row => [row.ci, row.name]));
  if ($('level-character').dataset.roster !== roster) {
    $('level-character').dataset.roster = roster;
    $('level-character').innerHTML = snapshot.matrix.map(row =>
      `<option value="${row.ci}">${esc(row.name)}</option>`).join('');
    if (snapshot.matrix.some(row => String(row.ci) === selected)) $('level-character').value = selected;
  }
  const key = JSON.stringify(snapshot.matrix.map(row => [row.ci, row.name]));
  if (key !== rosterKey) {
    rosterKey = key;
    assignments = Object.fromEntries(snapshot.matrix.map(row => [row.ci, row.savedOre || '']));
    $('assignments').innerHTML = snapshot.matrix.map(row =>
      `<label class="card">${esc(row.name)} <span class="muted">${esc(row.className)}</span>
      <select data-assignment="${row.ci}" aria-label="Ore assignment for ${esc(row.name)}">
      <option value="">Not assigned</option>${snapshot.resources.map(ore =>
        `<option value="${ore.key}">${esc(ore.name)}</option>`).join('')}</select></label>`).join('');
  }
  $('assignments').querySelectorAll('[data-assignment]').forEach(select => {
    select.value = assignments[select.dataset.assignment];
  });
}
function renderSnapshot() {
  renderRoster();
  $('partial').hidden = !snapshot.partial;
  renderMatrix();
  renderDependent();
}
function renderMatrix() {
  const best = Object.fromEntries(snapshot.resources.map(ore => [ore.key, Math.max(-1,
    ...snapshot.matrix.map(row => row.ores.find(cell => cell.key === ore.key))
      .filter(cell => !cell.error).map(cell => cell.rate))]));
  const button = (row, ore) => {
    const result = row.ores.find(cell => cell.key === ore.key);
    const chosen = assignments[row.ci] === ore.key;
    const tip = result.error || `${row.name}: ${ore.name}\n${result.rate} ore/hour\nEfficiency: ${result.efficiency}\nHarvest chance: ${result.chance * 100}%`
      + (result.partial ? '\nPartial saved metadata.' : '');
    return `<button data-select-ore="${ore.key}" data-ci="${row.ci}" aria-pressed="${chosen}"
      data-tip="${esc(tip)}" aria-label="${esc(row.name + ': assign ' + ore.name + ', ' + (result.error || result.rate + ' ore/hour'))}">
      <span class="ore-name">${esc(ore.name)}</span><strong>${result.error ? 'Unavailable' : fmtVal(result.rate)}</strong>
      ${result.partial ? '<small>Partial</small>' : ''}</button>`;
  };
  $('matrix').innerHTML = `<div class="table-wrap desktop-rates" tabindex="0" aria-label="Character by ore rate matrix">
    <table class="matrix"><thead><tr><th rowspan="2">Character</th>${snapshot.resources.filter((_, i) => i % 2 === 0).map(ore =>
      `<th class="muncher-heading" colspan="2" scope="colgroup">${esc(ore.name)} Muncher</th>`).join('')}</tr><tr>${snapshot.resources.map(ore =>
      `<th class="num">${esc(ore.name)}</th>`).join('')}</tr></thead><tbody>${snapshot.matrix.map(row =>
      `<tr><th scope="row">${esc(row.name)}</th>${snapshot.resources.map(ore => {
        const result = row.ores.find(cell => cell.key === ore.key);
        return `<td class="num ${!result.error && result.rate > 0 && result.rate === best[ore.key] ? 'best' : ''} ${assignments[row.ci] === ore.key ? 'assigned' : ''}">${button(row, ore)}</td>`;
      }).join('')}</tr>`).join('')}</tbody></table></div>
    <div class="mobile-rates">${snapshot.matrix.map(row =>
      `<article class="card"><h3>${esc(row.name)}</h3>${snapshot.resources.filter((_, i) => i % 2 === 0).map(ore =>
        `<fieldset class="ore-pair"><legend>${esc(ore.name)} Muncher</legend><div class="ore-grid">${snapshot.resources.filter(item => item.muncher === ore.muncher).map(item => button(row, item)).join('')}</div></fieldset>`).join('')}</article>`).join('')}</div>`;
  $('matrix').querySelectorAll('.matrix .ore-name').forEach(element => { element.hidden = true; });
}
function renderDependent() {
  if (!snapshot) return;
  showError('');
  try {
    const team = oreMuncherTeam(snapshot.matrix, assignments);
    $('assignment-count').textContent = `(${Object.values(assignments).filter(Boolean).length} / ${snapshot.matrix.length} assigned)`;
    const stock = snapshot.stock;
    $('team').innerHTML = `<table class="team-table"><thead><tr><th>Ore</th><th>Assigned characters</th><th>Ore/hour</th><th>Storage</th><th>Fastest character</th></tr></thead><tbody>
      ${snapshot.resources.map(ore => {
        const row = team.find(row => row.key === ore.key);
        const candidates = snapshot.matrix.map(character => ({ character, result: character.ores.find(cell => cell.key === ore.key) }))
          .filter(row => !row.result.error).sort((a, b) => b.result.rate - a.result.rate);
        const fastest = candidates[0];
        return `<tr>${cell('Ore', esc(ore.name))}${cell('Assigned characters', esc(row.characters.map(ci =>
          snapshot.matrix.find(character => character.ci === ci).name).join(', ') || 'None'))}
          ${cell('Ore/hour', row.errors.length ? errorHtml(row.errors.join(' ')) : exact(row.rate, '/h'))}
          ${cell('Storage', stock[ore.key].error ? errorHtml(stock[ore.key].error) : exact(stock[ore.key].total))}
          ${cell('Fastest character', fastest ? esc(fastest.character.name) + ': ' + exact(fastest.result.rate, '/h') : 'Unavailable')}</tr>`;
      }).join('')}</tbody></table>`;
    renderRanks();
  } catch (error) { showError(error.message); }
}
function effectText(row) {
  if (row.perLevel === 0) return 'No implemented effect';
  const value = row.description.replaceAll('{', String(row.bonus)).replaceAll('}', String(1 + row.bonus / 100))
    .replaceAll('$', String(row.muncher === 0 && row.upgrade === 1
      ? oreMuncherExpRate(snapshot.input) : row.muncher === 1 && row.upgrade === 1 ? 1 + row.bonus : row.bonus));
  return esc(value);
}
function projectionTooltip(projection, index) {
  const row = projection.rows[index], unit = projection.unit;
  return `${projection.rank ? 'Rank' : 'Level'} ${row.level}\n${projection.rank ? 'Required' : 'Individual cost'}: ${row.cost} ${unit}`
    + `\nCumulative total: ${row.cumulativeCost} ${unit}\nTime from now: ${row.hours == null ? 'Not estimable' : row.hours === 0 ? 'Ready now' : row.hours + ' hours'}`;
}
function projectionTable(projection) {
  return `<div class="table-wrap" tabindex="0" aria-label="Exact progression values"><table><thead><tr>
    <th>${projection.rank ? 'Rank' : 'Level'}</th><th>This level (${esc(projection.unit)})</th><th>Cumulative (${esc(projection.unit)})</th><th>Time from now</th>
    </tr></thead><tbody>${projection.rows.map(row => `<tr><td>${row.level}</td><td>${exact(row.cost)}</td>
    <td>${exact(row.cumulativeCost)}</td><td>${time(row.hours)}</td></tr>`).join('')}</tbody></table></div>`;
}
function projectionGraph(projection, key, index) {
  const W = 520, H = 230, left = 64, right = 64, top = 28, bottom = 30;
  const series = [{ key: 'cost', name: projection.rank ? 'Rank EXP' : 'Cost', color: '#4dd0e1' },
    { key: 'cumulativeCost', name: 'Total', color: '#ffd700' },
    { key: 'hours', name: 'Time from now', color: '#bb86fc' }];
  const axis = keys => {
    const values = projection.rows.flatMap(row => keys.map(key => row[key])).filter(value => value != null);
    const max = Math.max(0, ...values), positive = values.filter(value => value > 0);
    const log = positive.length > 0 && max / Math.min(...positive) > 100;
    const scale = value => log ? Math.log10(1 + value) : value;
    const ceiling = scale(max) || 1;
    return { available: values.length > 0, log, max, ceiling,
      y: value => top + (1 - scale(value) / ceiling) * (H - top - bottom) };
  };
  const costs = axis(['cost', 'cumulativeCost']), hours = axis(['hours']);
  const x = i => left + i / (projection.rows.length - 1 || 1) * (W - left - right);
  let svg = `<text data-axis="cost" x="${left}" y="13">${esc(projection.unit)}${costs.log ? ' (log)' : ''}</text>
    <text data-axis="time" class="projection-time-axis" x="${W - right}" y="13" text-anchor="end">Hours${hours.log ? ' (log)' : ''}</text>`;
  for (let i = 0; i <= 4; i++) {
    const py = top + (1 - i / 4) * (H - top - bottom);
    svg += `<line x1="${left}" x2="${W - right}" y1="${py}" y2="${py}" stroke="#33415b"/>`;
    for (const [scale, px, anchor, className] of [[costs, left - 6, 'end', ''], [hours, W - right + 6, 'start', 'projection-time-axis']]) {
      if (!scale.available) continue;
      const value = scale.log ? Math.pow(10, scale.ceiling * i / 4) - 1 : scale.max * i / 4;
      svg += `<text class="${className}" x="${px}" y="${py + 4}" text-anchor="${anchor}">${esc(fmtVal(value))}</text>`;
    }
  }
  for (const i of [0, 12, 24, 37, 49].filter(i => i < projection.rows.length))
    svg += `<text x="${x(i)}" y="${H - 9}" text-anchor="middle">${projection.rows[i].level}</text>`;
  for (const line of series) {
    const { y } = line.key === 'hours' ? hours : costs;
    const points = projection.rows.map((row, i) => row[line.key] == null ? null : `${x(i)},${y(row[line.key])}`).filter(Boolean);
    svg += `<polyline data-series="${line.key}" points="${points.join(' ')}" fill="none" stroke="${line.color}" stroke-width="2"${line.key === 'hours' ? ' stroke-dasharray="5 3"' : ''}/>`;
    projection.rows.forEach((row, i) => {
      if (row[line.key] == null) return;
      svg += `<circle cx="${x(i)}" cy="${y(row[line.key])}" r="2.5" fill="${line.color}"/>`;
    });
  }
  svg += `<line data-projection-marker x1="${x(index)}" x2="${x(index)}" y1="${top}" y2="${H - bottom}" stroke="#eee" stroke-dasharray="4 3"/>`;
  const step = (W - left - right) / (projection.rows.length - 1 || 1);
  projection.rows.forEach((row, i) => {
    const start = Math.max(left, x(i) - step / 2), end = Math.min(W - right, x(i) + step / 2);
    svg += `<rect x="${start}" y="${top}" width="${end - start}" height="${H - top - bottom}" fill="transparent"
      data-projection-index="${i}" data-tip="${esc(projectionTooltip(projection, i))}"/>`;
  });
  return `<figure><svg viewBox="0 0 ${W} ${H}" tabindex="0" role="group" data-projection-chart="${key}" data-index="${index}"
    data-tip="${esc(projectionTooltip(projection, index))}" aria-label="${esc(projectionTooltip(projection, index))}. Arrow keys inspect levels; Home and End jump to endpoints.">${svg}</svg>
    <div class="projection-legend">${series.map(line => `<span style="color:${line.color}">${esc(line.name)} (${line.key === 'hours' ? 'right' : 'left'})</span>`).join('')}</div></figure>`;
}
function renderProjection(key, build, rank = false) {
  if (!openProjections.has(key)) return '';
  try {
    const projection = { ...build(), rank };
    projection.unit = rank ? 'EXP' : snapshot.resources.find(ore => ore.key === projection.material).name;
    projections.set(key, projection);
    const index = Math.min(projectionSelections.get(key) || 0, projection.rows.length - 1);
    return `<div class="progression" data-projection="${key}">
      ${!rank && !projection.unlocked ? `<p class="warning">Requires Muncher rank ${projection.rankRequired}. Costs are hypothetical; unlock time is not included.</p>` : ''}
      ${projection.error ? `<p class="error">${esc(projection.error)}</p>` : ''}
      ${projectionGraph(projection, key, index)}
      <details data-projection-table="${key}"${openProjectionTables.has(key) ? ' open' : ''}><summary>Exact values (${projection.rows.length} levels)</summary>
        <div data-projection-table-body>${openProjectionTables.has(key) ? projectionTable(projection) : ''}</div></details>
      <script type="application/json" hidden>${JSON.stringify(projection.rows)}</script></div>`;
  } catch (error) { return `<p class="error">${esc(error.message)}</p>`; }
}
function renderRanks() {
  hideTip();
  projections = new Map();
  const projectionFocus = document.activeElement?.dataset.projectionChart
    ? ['data-projection-chart', document.activeElement.dataset.projectionChart]
    : document.activeElement?.dataset.projectionToggle
      ? ['data-projection-toggle', document.activeElement.dataset.projectionToggle] : null;
  const projectionFocusIndex = projectionFocus ? [...$('ranks').querySelectorAll(
    `[${projectionFocus[0]}="${projectionFocus[1]}"]`)].indexOf(document.activeElement) : -1;
  const focusedCard = document.activeElement?.closest('[data-muncher]');
  const focusKey = focusedCard ? {
    muncher: focusedCard.dataset.muncher,
    index: [...focusedCard.querySelectorAll('summary,[tabindex="0"]')].indexOf(document.activeElement),
  } : null;
  const scrolls = new Map();
  const scrollKey = wrap => wrap.closest('[data-projection]')?.dataset.projection
    || `muncher-${wrap.closest('[data-muncher]')?.dataset.muncher}`;
  $('ranks').querySelectorAll('[data-projection-table]').forEach(details => {
    if (details.open) openProjectionTables.add(details.dataset.projectionTable);
    else openProjectionTables.delete(details.dataset.projectionTable);
  });
  $('ranks').querySelectorAll('.table-wrap').forEach(wrap => {
    scrolls.set(scrollKey(wrap), [wrap.scrollLeft, wrap.scrollTop]);
  });
  $('ranks').querySelectorAll('[data-muncher-upgrades]').forEach(details => {
    const m = Number(details.dataset.muncherUpgrades);
    if (details.open) openMunchers.add(m); else openMunchers.delete(m);
  });
  if (!snapshot.input) { $('rank-summary').textContent = ''; $('ranks').innerHTML = errorHtml(snapshot.inputError); return; }
  const rate = oreMuncherExpRate(snapshot.input);
  $('rank-summary').innerHTML = `${exact(rate, ' EXP/h')} per assigned character`;
  const team = oreMuncherTeam(snapshot.matrix, assignments);
  const stock = snapshot.stock;
  const upgrades = oreMuncherUpgradeEtas(snapshot.input, team, stock);
  $('ranks').innerHTML = snapshot.resources.filter((_, i) => i % 2 === 0).map(ore => {
    try {
      const m = ore.muncher, rank = snapshot.input.ranks[m], exp = snapshot.input.exp[m];
      const settled = settleOreMuncherRank(rank, exp);
      const characters = snapshot.matrix.filter(row => {
        const assigned = snapshot.resources.find(ore => ore.key === assignments[row.ci]);
        return assigned?.muncher === m;
      });
      let eta, etaError;
      try { eta = oreMuncherRankEta(snapshot.input, m, characters); }
      catch (error) { etaError = error.message; }
      const quotes = upgrades.filter(row => row.muncher === m);
      const unavailable = quotes.filter(row => row.error).length;
      const rankKey = `rank-${m}`;
      return `<article class="muncher-card" data-muncher="${m}"><header><h3>${esc(ore.name)} Muncher</h3><span class="rank-badge">Rank ${rank}</span></header>
        <dl class="rank-stats"><div><dt>Banked EXP / required</dt><dd>${exact(exp)} / ${exact(oreMuncherRankRequirement(rank))}</dd></div>
        <div><dt>Total EXP/hour</dt><dd data-rank-rate="${eta?.rate ?? ''}">${etaError ? errorHtml(etaError) : exact(eta.rate, ' EXP/h')}</dd></div>
        <div><dt>Next rank (estimated)</dt><dd data-rank-hours="${eta?.hours ?? ''}">${etaError ? errorHtml(etaError)
          : `<button class="projection-link" data-projection-toggle="${rankKey}" aria-expanded="${openProjections.has(rankKey)}">Rank progression: ${time(eta.hours).replaceAll(' tabindex="0"', '')}</button>`}</dd></div></dl>
        ${renderProjection(rankKey, () => oreMuncherRankProjection(snapshot.input, m, characters), true)}
        ${settled.gained ? `<p class="warning">Ready to settle ${settled.gained} rank(s), reaching rank ${settled.rank}.</p>` : ''}
        <p class="muted">${esc(snapshot.resources.filter(item => item.muncher === m).map(item => item.name).join(' / '))} &middot; ${characters.length} assigned character(s)</p>
        <details data-muncher-upgrades="${m}"${openMunchers.has(m) ? ' open' : ''}><summary>Upgrades &amp; next costs (5)${unavailable ? ` <span class="error">${unavailable} unavailable</span>` : ''}</summary>
        <div class="table-wrap"><table class="upgrade-table"><thead><tr><th>Upgrade / effect</th><th>Level</th><th>Next cost</th><th>Farm time</th></tr></thead><tbody>
        ${quotes.map(row => {
          const key = `upgrade-${m}-${row.upgrade}`;
          const button = html => `<button class="projection-link" data-projection-toggle="${key}" aria-label="Show progression for ${esc(row.name)}"
            aria-expanded="${openProjections.has(key)}">${html.replaceAll(' tabindex="0"', '')}</button>`;
          return `<tr>${cell('Upgrade / effect', button(`<strong>${esc(row.name)}</strong>`) + `<p class="muted">${row.bonus == null ? 'Unavailable' : effectText(row)}</p>`)}
        ${cell('Level', row.level == null ? 'Unavailable' : exact(row.level))}
        ${cell('Next cost', row.cost == null ? errorHtml(row.error) : button(exact(row.cost) + ' ' + esc(snapshot.resources.find(ore => ore.key === row.material).name)))}
        ${cell('Farm time', row.error ? errorHtml(row.error) : !row.unlocked ? 'Requires rank ' + row.rankRequired : time(row.hours))}</tr>
        ${openProjections.has(key) ? `<tr class="projection-row"><td colspan="4">${renderProjection(key,
          () => oreMuncherUpgradeProjection(snapshot.input, m, row.upgrade, team, stock))}</td></tr>` : ''}`;
        }).join('')}
        </tbody></table></div></details></article>`;
    } catch (error) { return `<article class="muncher-card">${esc(ore.name)}: ${errorHtml(error.message)}</article>`; }
  }).join('');
  $('ranks').querySelectorAll('.table-wrap').forEach(wrap => {
    const scroll = scrolls.get(scrollKey(wrap));
    if (scroll) [wrap.scrollLeft, wrap.scrollTop] = scroll;
  });
  if (projectionFocus) $('ranks').querySelectorAll(`[${projectionFocus[0]}="${projectionFocus[1]}"]`)[projectionFocusIndex]?.focus({ preventScroll: true });
  else if (focusKey?.index >= 0) $('ranks').querySelector(`[data-muncher="${focusKey.muncher}"]`)
    ?.querySelectorAll('summary,[tabindex="0"]')[focusKey.index]?.focus({ preventScroll: true });
}
function renderPlan() {
  const goal = ORE_MUNCHER_GOALS.find(row => row.id === plan.goal);
  const oreName = key => esc(snapshot.resources.find(ore => ore.key === key).name);
  const farming = layout => {
    const counts = new Map();
    for (const key of Object.values(layout).filter(Boolean)) counts.set(key, (counts.get(key) || 0) + 1);
    return [...counts].map(([key, count]) => `<span class="plan-chip">${count} &times; ${oreName(key)}</span>`).join('')
      || '<span class="muted">No assigned miners</span>';
  };
  const ranks = events => {
    const grouped = new Map();
    for (const event of events) {
      const previous = grouped.get(event.muncher);
      grouped.set(event.muncher, { from: previous?.from ?? event.rank - 1, to: event.rank });
    }
    return [...grouped].map(([m, row]) =>
      `<span class="plan-chip plan-rank">${oreName('Ore' + (2 * m + 1))} rank ${row.from} &rarr; ${row.to}</span>`).join('');
  };
  planGroups = [];
  for (const action of plan.actions) {
    const previous = planGroups.at(-1), last = previous?.at(-1);
    if (last && last.muncher === action.muncher && last.upgrade === action.upgrade
      && last.material === action.material && last.toLevel + 1 === action.toLevel) previous.push(action);
    else planGroups.push([action]);
  }
  const value = number => plan.goal === 'feed-cost' ? exact(100 * (1 - 1 / number), '%')
    : exact(number, plan.goal === 'muncher-exp' ? ' EXP/h' : 'x');
  $('plan-result').innerHTML = `<div class="cards plan-summary">
    <div class="card"><h3>${esc(goal.name)} · no purchases</h3><div class="value">${value(plan.baseline)}</div></div>
    <div class="card"><h3>Planned</h3><div class="value">${value(plan.value)}</div></div>
    <div class="card"><h3>${plan.goal === 'feed-cost' ? 'Purchasing power gain' : 'Projected gain'}</h3><div class="value">${exact(plan.gain * 100, '%')}</div><p class="muted">Over ${exact(plan.hours, ' h')}</p></div></div>
    <h3>Purchase order <span class="muted">${plan.actions.length} purchases &middot; ${planGroups.length} groups</span></h3>
    ${plan.initialRankUps.length ? `<div class="plan-step-meta">Settle now ${ranks(plan.initialRankUps)}</div>` : ''}
    ${plan.actions.length ? `<ol class="plan-steps">${planGroups.map((rows, index) => {
      const first = rows[0], last = rows.at(-1);
      const layouts = rows.filter(row => row.waitHours > 0).filter((row, i, all) =>
        i === 0 || JSON.stringify(row.assignments) !== JSON.stringify(all[i - 1].assignments));
      const farmHours = rows.reduce((sum, row) => sum + row.waitHours, 0);
      return `<li><details class="plan-group" data-plan-group="${index}" data-purchases="${rows.length}"><summary>
        <span class="plan-timing">${time(first.hours)}${first.hours !== last.hours ? ' &ndash; ' + time(last.hours) : ''}</span>
        <span class="plan-upgrade"><strong>${esc(first.name)}</strong><span>Lv ${first.toLevel}${rows.length > 1 ? ' &ndash; ' + last.toLevel + ' <span class="muted">(+' + rows.length + ')</span>' : ''}</span></span>
        <span class="plan-cost">${exact(rows.reduce((sum, row) => sum + row.cost, 0))} ${oreName(first.material)}</span>
        </summary><div data-plan-group-body></div></details>
        <div class="plan-step-meta">${farmHours > 0 ? `<span>Mine ${time(farmHours)}</span>${farming(rows.find(row => row.waitHours > 0).assignments)}${layouts.length > 1 ? `<span class="muted">+${layouts.length - 1} team changes</span>` : ''}` : ''}
        ${ranks(rows.flatMap(row => row.rankUps))}</div></li>`;
    }).join('')}</ol>`
      : '<p>No improving purchase within this horizon.</p>'}
    ${plan.tail.hours > 0 ? `<div class="plan-tail"><strong>Finish farming</strong><div class="plan-step-meta"><span>${time(plan.tail.hours)} remaining</span>${farming(plan.tail.assignments)}${ranks(plan.tail.rankUps)}</div>
      <details data-plan-tail><summary>Details</summary><div data-plan-group-body></div></details></div>` : ''}
    <details class="plan-search"><summary>Search details</summary><p class="muted">Compared ${plan.evaluated} states with a ${plan.beamWidth}-state beam and no total purchase cap. Best-found, not a global optimum. Storage funding; continuous ore/EXP estimates, not exact claim rounding or stack debits. Claim and settle ranks before buying. Mining income rebuilds after purchases; gear, character levels and food remain fixed. Mining goals show Muncher upgrade multipliers only. Feed reduction compares geometric mean purchasing power across the seven projected ranks. Parallel phases compare bounded two-ore splits; unassigned characters never join. Check map access in game.</p></details>`;
}
$('plan-result').addEventListener('toggle', event => {
  const details = event.target;
  if (!details.matches('[data-plan-group],[data-plan-tail]') || !details.open || !details.isConnected || !plan) return;
  const body = details.querySelector('[data-plan-group-body]');
  if (body.hasChildNodes()) return;
  const rows = details.hasAttribute('data-plan-tail') ? [] : planGroups[Number(details.dataset.planGroup)];
  const events = [];
  const rankRow = row => events.push({ hours: row.hours, text: esc(snapshot.resources[2 * row.muncher].name)
    + ' Muncher rank ' + row.rank, value: '' });
  const farmRow = (layout, hours, duration) => {
    const ores = new Map();
    for (const [ci, key] of Object.entries(layout).filter(([, key]) => key)) {
      if (!ores.has(key)) ores.set(key, []);
      ores.get(key).push(snapshot.matrix.find(character => character.ci === Number(ci)).name);
    }
    events.push({ hours, text: 'Mine ' + [...ores].map(([key, names]) =>
      esc(snapshot.resources.find(ore => ore.key === key).name) + ': ' + names.map(esc).join(', ')).join('; '),
      value: time(duration) });
  };
  for (const row of rows) {
    if (row.waitHours > 0) farmRow(row.assignments, row.hours - row.waitHours, row.waitHours);
    row.rankUps.forEach(rankRow);
    events.push({ hours: row.hours, text: esc(row.name) + ' &rarr; Lv ' + row.toLevel
      + '<br><span class="muted">Shared rate ' + exact(row.expRate, ' EXP/h') + '</span>',
      value: exact(row.cost) + ' ' + esc(snapshot.resources.find(ore => ore.key === row.material).name),
      cost: row.cost, level: row.toLevel, upgrade: row.muncher + '-' + row.upgrade, material: row.material });
  }
  if (details.hasAttribute('data-plan-tail')) {
    farmRow(plan.tail.assignments, plan.tail.startHours, plan.tail.hours);
    plan.tail.rankUps.forEach(rankRow);
  }
  body.innerHTML = events.length ? `<div class="table-wrap" tabindex="0" role="region" aria-label="Exact farming, rank and purchase events"><table><thead><tr><th>At</th><th>Event</th><th>Cost / duration</th></tr></thead>
    <tbody>${events.map(row => `<tr data-event-hours="${row.hours}"${row.cost != null
      ? ` data-purchase-cost="${row.cost}" data-level="${row.level}" data-upgrade="${row.upgrade}" data-material="${row.material}"` : ''}><td>${time(row.hours)}</td><td>${row.text}</td><td>${row.value}</td></tr>`).join('')}</tbody></table></div>`
    : '<p class="muted">No further rank-ups.</p>';
}, true);
$('upgrades').addEventListener('toggle', event => {
  const details = event.target;
  if (details.matches('[data-projection-table]') && details.isConnected) {
    const key = details.dataset.projectionTable;
    if (details.open) {
      openProjectionTables.add(key);
      const body = details.querySelector('[data-projection-table-body]');
      if (!body.hasChildNodes() && projections.has(key)) body.innerHTML = projectionTable(projections.get(key));
    } else openProjectionTables.delete(key);
    return;
  }
  if (!details.matches('[data-muncher-upgrades]') || !details.isConnected) return;
  const m = Number(details.dataset.muncherUpgrades);
  if (details.open) openMunchers.add(m); else openMunchers.delete(m);
}, true);
$('ranks').addEventListener('click', event => {
  const button = event.target.closest('[data-projection-toggle]');
  if (!button) return;
  const key = button.dataset.projectionToggle;
  if (openProjections.has(key)) openProjections.delete(key); else openProjections.add(key);
  renderRanks();
});
function inspectProjection(chart, index) {
  const key = chart.dataset.projectionChart, projection = projections.get(key);
  projectionSelections.set(key, index);
  chart.dataset.index = index;
  chart.dataset.tip = projectionTooltip(projection, index);
  chart.setAttribute('aria-label', chart.dataset.tip + '. Arrow keys inspect levels; Home and End jump to endpoints.');
  const marker = chart.querySelector('[data-projection-marker]');
  const x = 64 + index / (projection.rows.length - 1 || 1) * (520 - 128);
  marker.setAttribute('x1', x); marker.setAttribute('x2', x);
}
$('ranks').addEventListener('pointerover', event => {
  const point = event.target.closest('[data-projection-index]');
  if (point) inspectProjection(point.closest('svg'), Number(point.dataset.projectionIndex));
});
$('ranks').addEventListener('pointerdown', event => {
  const point = event.target.closest('[data-projection-index]');
  if (point) showTip(point);
});
$('ranks').addEventListener('keydown', event => {
  const chart = event.target.closest('[data-projection-chart]');
  if (!chart || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const last = projections.get(chart.dataset.projectionChart).rows.length - 1;
  const index = event.key === 'Home' ? 0 : event.key === 'End' ? last
    : Math.max(0, Math.min(last, Number(chart.dataset.index) + (event.key === 'ArrowRight' ? 1 : -1)));
  inspectProjection(chart, index); showTip(chart);
});
function changed() {
  if (active === 'plan') cancel('Inputs changed; purchase search cancelled.');
  clearPlan(); renderDependent();
}
function renderLeveling(result) {
  const names = { target: 'Target reached', horizon: 'Projection complete', 'no-progress': 'No Mining EXP source' };
  $('level-result').innerHTML = `<h3>${esc(result.character.name)}: ${esc(names[result.status])}</h3>
    <div class="cards">
      <div class="card">Mining level <strong>${result.start.level} &rarr; ${result.end.level}</strong></div>
      <div class="card">EXP/hour ${exact(result.startRate)} &rarr; ${exact(result.endRate)}</div>
      <div class="card">Time ${time(result.hours)}${result.target != null && !result.targetReached ? '<br>Target not reached' : ''}</div>
      <div class="card">EXP gained ${exact(result.earned)}<br>Next level ${exact(result.end.exp)} / ${exact(result.end.requirement)}</div>
    </div>${result.partial ? '<p class="muted">Partial saved metadata.</p>' : ''}
    <div class="table-wrap" tabindex="0" aria-label="Mining leveling route"><table class="data-table">
    <thead><tr><th>Time</th><th>Level</th><th>Action</th><th>EXP/hour</th></tr></thead><tbody>${result.steps.map(step =>
      `<tr>${cell('Time', exact(step.hours, ' h'))}${cell('Level', String(step.level))}
      ${cell('Action', step.type === 'mine' ? 'Mine ' + esc(step.name) + '<br><span class="muted">' + esc(step.mapName) + '</span>' : 'Level up')}
      ${cell('EXP/hour', step.type === 'mine' ? exact(step.expPerHour) : '')}</tr>`).join('')}</tbody></table></div>
    <details><summary>Level ${result.rateStartLevel} ore comparison &amp; projection details</summary>
    <div class="table-wrap"><table class="data-table"><thead><tr><th>Ore</th><th>EXP/hour</th><th>Ore/hour</th></tr></thead>
    <tbody>${result.comparisons.map(row => `<tr>${cell('Ore', esc(row.name) + '<br><span class="muted">' + esc(row.mapName) + '</span>')}${cell('EXP/hour', exact(row.expPerHour))}
      ${cell('Ore/hour', exact(row.orePerHour))}</tr>`).join('')}</tbody></table></div>
    <p class="muted">Continuous AFK-rate projection, rebuilding stats and choosing the highest EXP/hour accessible overworld ore after each level.
    Saved first-level requirement and overflow are retained. Gear, food, upgrades, other characters and map unlocks stay fixed.
    Claims must be made before Prayer caps; claim rounding, pending AFK time, travel, food depletion, Equinox/Hole resources and level-up side effects are excluded.
    This route does not buy Muncher upgrades or change your save.</p></details>`;
}
$('assignments').addEventListener('change', event => {
  const select = event.target.closest('[data-assignment]');
  if (!select) return;
  assignments[select.dataset.assignment] = select.value; updateSelection(); changed();
});
function updateSelection() {
  $('matrix').querySelectorAll('[data-select-ore]').forEach(button => {
    const selected = assignments[button.dataset.ci] === button.dataset.selectOre;
    button.setAttribute('aria-pressed', String(selected));
    button.closest('td')?.classList.toggle('assigned', selected);
  });
}
$('matrix').addEventListener('click', event => {
  const button = event.target.closest('[data-select-ore]');
  if (!button) return;
  assignments[button.dataset.ci] = button.dataset.selectOre;
  $('assignments').querySelector(`[data-assignment="${button.dataset.ci}"]`).value = button.dataset.selectOre;
  updateSelection(); changed();
});
for (const id of ['horizon', 'goal', 'farming']) $(id).addEventListener('change', () => {
  if (active === 'plan') cancel('Planner settings changed.'); clearPlan();
});
$('plan').addEventListener('click', () => {
  if (!snapshot?.input) return;
  clearPlan();
  run('plan', { snapshot, rawSave: snapshotRaw, assignments, options: { hours: $('horizon').value,
    goal: $('goal').value, farming: $('farming').value } });
});
for (const id of ['level-character', 'level-hours', 'level-target']) $(id).addEventListener('change', () => {
  if (active === 'leveling') cancel('Leveling settings changed.');
  clearLeveling();
});
$('level-run').addEventListener('click', () => {
  if (!snapshot) return;
  clearLeveling();
  run('leveling', { rawSave: snapshotRaw, options: { ci: $('level-character').value,
    hours: $('level-hours').value, target: $('level-target').value } });
});
$('recalculate').addEventListener('click', recalculate);
$('cancel').addEventListener('click', () => cancel());
document.querySelectorAll('[data-tab]').forEach(button => button.addEventListener('click', () => {
  document.querySelectorAll('[data-tab]').forEach(tab => {
    const selected = tab === button;
    tab.setAttribute('aria-selected', String(selected));
    $('panel-' + tab.dataset.tab).hidden = !selected;
  });
}));
const tip = $('ore-tooltip');
let tipTarget = null;
function hideTip() { tip.hidden = true; tipTarget = null; }
function showTip(target) {
  tipTarget = target; tip.textContent = target.dataset.tip; tip.hidden = false;
  const box = target.getBoundingClientRect();
  tip.style.left = Math.max(10, Math.min(box.left, innerWidth - tip.offsetWidth - 10)) + 'px';
  tip.style.top = Math.max(10, Math.min(box.bottom + 6, innerHeight - tip.offsetHeight - 10)) + 'px';
}
for (const name of ['pointerover', 'focusin']) $('main-content').addEventListener(name, event => {
  const target = event.target.closest('[data-tip]');
  if (target && target !== tipTarget) showTip(target);
});
for (const name of ['pointerout', 'focusout']) $('main-content').addEventListener(name, event => {
  if (tipTarget && !tipTarget.contains(event.relatedTarget)) hideTip();
});
document.addEventListener('keydown', event => { if (event.key === 'Escape') hideTip(); });
addEventListener('scroll', hideTip, true); addEventListener('resize', hideTip);
initSaveLoader({ target: '#save-area', auth: true, skipLoad: true, onLoad: (_S, raw, metadata) => {
  saveRevision++;
  latestRaw = structuredClone(raw); $('recalculate').disabled = false;
  if (metadata?.source === 'auto-refresh' && (snapshot || worker)) {
    $('stale').hidden = false; return;
  }
  cancel(); snapshot = null; rosterKey = ''; clearPlan(); clearLeveling();
  $('matrix').replaceChildren(); $('team').replaceChildren(); $('ranks').replaceChildren(); $('rank-summary').replaceChildren();
  recalculate();
} });
