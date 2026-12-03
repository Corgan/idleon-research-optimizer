import { characterOptions } from '../stats/systems/common/combat-sim-setup.js';
import { glimboAcquisitionMaps } from '../stats/systems/w7/glimbo-acquisition.js?v=glimbo-acquisition-2';
import { glimboTrades } from '../stats/data/w7/glimbo.js';
import { readCombatLoadouts, readCombatDraft, COMBAT_DRAFT_PREFIX } from './combat-sim-loadouts.js';
import { entityName } from '../stats/entity-names.js';
import { fmtVal } from '../renderers/format.js';
import { esc, iconHtml, installIconFallback, showTip, hideTip } from './combat-sim-picker.js';

export function mountGlimboAcquisition(host) {
  host.innerHTML = `<h2>Reach the next trade</h2>
    <div class="toolbar">
      <label>Material<select data-control="material">${glimboTrades().map(trade =>
        `<option value="${esc(trade.material)}">${esc(entityName('Item', trade.material))}</option>`).join('')}</select></label>
      <label>Character<select data-control="character"></select></label>
      <label>Loadout<select data-control="loadout"></select></label>
      <label data-field="combat">Source<select data-control="mode"><option value="active">Active Auto</option><option value="afk">One AFK claim</option></select></label>
      <label data-field="map">Map<select data-control="map"></select></label>
      <span data-source></span>
      <label>Maximum hours<input data-control="hours" type="number" min="0.034" max="720" value="168" step="any"></label>
      <label data-field="checkin">Claim every (hours)<input data-control="checkin" type="number" min="0.034" value="10" step="any"></label>
    </div>
    <details data-field="advanced"><summary>Advanced</summary><div class="toolbar">
      <label>Combat trials<input data-control="trials" type="number" min="1" max="8" value="1"></label>
      <label class="acq-check"><input data-control="buffs" type="checkbox">Keep saved combat buffs</label>
    </div></details>
    <div class="acq-actions"><button data-action="run" disabled>Run until affordable</button><button data-action="cancel" hidden>Cancel</button></div>
    <p class="partial" data-stale hidden>Save refreshed. These estimates retain the previous snapshot; run again to use the new save.</p>
    <div role="status" data-status>Load a save to estimate acquisition.</div>
    <progress data-progress max="1" value="0" hidden></progress>
    <div class="cards acq-results" data-results></div>`;
  const control = key => host.querySelector(`[data-control="${key}"]`);
  const run = host.querySelector('[data-action="run"]'), cancel = host.querySelector('[data-action="cancel"]');
  const status = host.querySelector('[data-status]'), progress = host.querySelector('[data-progress]');
  const results = host.querySelector('[data-results]'), stale = host.querySelector('[data-stale]');
  let raw = null, worker = null, serial = 0, loadouts = new Map();
  installIconFallback(results);
  function stop() {
    serial++;
    worker?.terminate(); worker = null;
    cancel.hidden = true; progress.hidden = true;
    run.disabled = !raw;
  }
  function invalidate() {
    stop(); results.replaceChildren(); stale.hidden = true;
    status.className = 'muted'; status.textContent = raw ? 'Ready.' : 'Load a save to estimate acquisition.';
  }
  function choices() {
    const ci = Number(control('character').value);
    const previousLoadout = control('loadout').value, previousMap = control('map').value;
    loadouts = new Map();
    const owned = readCombatLoadouts(localStorage, ci);
    const draftText = localStorage.getItem(COMBAT_DRAFT_PREFIX + ci)
      || localStorage.getItem('combat-sim-setup:__active__');
    if (draftText && Number(JSON.parse(draftText).charIdx) === ci)
      loadouts.set('draft', readCombatDraft(localStorage, ci));
    for (const entry of owned) loadouts.set('named:' + entry.name, entry.setup);
    setOptions(control('loadout'), '<option value="">Imported save</option>'
      + [...loadouts].map(([key, setup]) => `<option value="${esc(key)}">${esc(key === 'draft' ? 'Working edits' : setup.label || key.slice(6))}</option>`).join(''));
    if (loadouts.has(previousLoadout)) control('loadout').value = previousLoadout;
    const material = control('material').value;
    const combat = ['Coral3', 'Coral4', 'w7B1b', 'w7B11b', 'SilverPen', 'Quest110'].includes(material);
    control('mode').options[1].disabled = material === 'Quest110';
    if (material === 'Quest110') control('mode').value = 'active';
    const maps = combat ? glimboAcquisitionMaps(raw, ci, material)
      .filter(map => material !== 'Quest110' || control('mode').value === 'active') : [];
    setOptions(control('map'), maps.length ? maps.map(map =>
      `<option value="${esc(map.id)}">${esc(map.name)}</option>`).join('')
      : '<option value="">No relevant accessible map</option>');
    if (maps.some(map => String(map.id) === previousMap)) control('map').value = previousMap;
    for (const name of ['combat', 'map', 'advanced']) host.querySelector(`[data-field="${name}"]`).hidden = !combat;
    host.querySelector('[data-field="checkin"]').hidden = combat && control('mode').value === 'active'
      || material.startsWith('Refinery') || material.startsWith('Critter')
      || ['Pearl6', 'Timecandy5'].includes(material);
    host.querySelector('[data-source]').textContent = combat ? ''
      : material.startsWith('Refinery') ? 'Source: finite-fuel Refinery'
      : material.startsWith('Critter') ? 'Source: saved traps on cooldown'
      : material === 'Soul8' ? 'Source: Worship All Quick'
      : material === 'Ladle' ? 'Source: guaranteed Cooking claims'
      : material === 'Spelunking4' ? 'Source: overworld AFK page gathering'
      : 'No repeatable source modeled; accessible stock still counts.';
  }
  function setOptions(select, html) {
    if (select.dataset.options === html) return;
    select.innerHTML = html;
    select.dataset.options = html;
  }
  function fail(error) {
    stop(); status.className = 'error'; status.textContent = error.message || String(error);
  }
  const number = value => value == null ? 'Unavailable' : esc(fmtVal(value));
  const time = value => value == null ? 'Not reached' : value === 0 ? 'Ready now'
    : value < 3600 ? Math.ceil(value / 60) + 'm' : value < 86400 ? (value / 3600).toFixed(1) + 'h' : (value / 86400).toFixed(1) + 'd';
  const exact = value => value == null ? 'Unavailable' : `<span tabindex="0" data-exact="${value}">${number(value)}</span>`;
  function render(result) {
    if (!Array.isArray(result?.rows)) throw new Error('Acquisition worker returned no material rows.');
    results.innerHTML = result.rows.map(row => {
      const name = entityName('Item', row.material);
      return `<article class="trade" data-material="${esc(row.material)}">
        <header>${iconHtml('items', row.material, name, { size: 40 })}<h3>${esc(name)}</h3></header>
        <div class="quotes"><div>Next saved quote<strong>${exact(row.cost)}</strong></div>
          <div>Accessible stock<strong>${exact(row.stock?.total)}</strong></div>
          <div>Shortfall<strong>${exact(row.shortfall)}</strong></div></div>
        ${row.error ? `<p class="error">${esc(row.error)}</p>` : ''}
        ${row.partial ? '<p class="partial">Partial: some account metadata is missing.</p>' : ''}
        <p class="acq-eta">${row.etaSeconds == null && !row.sources.some(source => !source.error) ? 'Unavailable' : time(row.etaSeconds)}${row.best ? ' - ' + esc(row.best.etaLabel || row.best.label) : ''}</p>
        ${row.sources.flatMap(source => source.attempts || []).map((attempt, index) =>
          `<p>Trial ${index + 1}: ${attempt.reached ? time(attempt.elapsedSeconds) : 'Not reached'}
            (${number(attempt.quantity)} new items; ${time(attempt.elapsedSeconds)} simulated)
            - ${esc(attempt.reason)}</p>`).join('')}
        <details data-sources><summary>Acquisition details</summary><div data-body></div></details></article>`;
    }).join('');
    for (const [index, details] of [...results.querySelectorAll('[data-sources]')].entries()) {
      details.addEventListener('toggle', () => {
        const body = details.querySelector('[data-body]');
        if (!details.open || body.children.length) return;
        body.innerHTML = `<div class="table-wrap" tabindex="0"><table>
          <thead><tr><th>Source</th><th>Net quantity at stop</th><th>Simulated time</th><th>Next trade threshold</th></tr></thead>
          <tbody>${result.rows[index].sources.map(source => `<tr><td>${esc(source.label)}</td><td>${exact(source.quantity)}</td>
            <td>${source.elapsedSeconds == null ? 'Unavailable' : time(source.elapsedSeconds)}</td>
            <td>${source.error ? 'Unavailable' : time(source.etaSeconds)}</td></tr>${source.error ? `<tr><td colspan="4" class="error">${esc(source.error)}</td></tr>` : ''}
            ${source.notes?.length ? `<tr><td colspan="4" class="acq-notes">${esc(source.notes.join(' '))}</td></tr>` : ''}`).join('')}</tbody>
        </table></div>`;
      });
    }
    const notes = document.createElement('p');
    notes.className = 'muted'; notes.textContent = result.notes.join(' '); results.appendChild(notes);
  }
  host.addEventListener('change', event => {
    if (!event.target.matches('[data-control]')) return;
    invalidate();
    if (['character', 'material', 'mode'].some(key => event.target === control(key)))
      try { choices(); } catch (error) { fail(error); }
  });
  results.addEventListener('pointerover', event => {
    const target = event.target.closest('[data-exact]');
    if (target) showTip(target, esc(target.dataset.exact));
  });
  results.addEventListener('focusin', event => {
    if (event.target.dataset.exact) showTip(event.target, esc(event.target.dataset.exact));
  });
  results.addEventListener('pointerout', hideTip);
  results.addEventListener('focusout', hideTip);
  host.addEventListener('keydown', event => { if (event.key === 'Escape') hideTip(); });
  window.addEventListener('pagehide', stop);
  cancel.addEventListener('click', () => { stop(); status.textContent = 'Cancelled.'; });
  run.addEventListener('click', () => {
    invalidate();
    try {
      const id = ++serial;
      const options = { charIdx: Number(control('character').value),
        material: control('material').value,
        setup: loadouts.get(control('loadout').value), mode: control('mode').value, mapId: control('map').value,
        hours: Number(control('hours').value), checkinHours: Number(control('checkin').value),
        trials: Number(control('trials').value),
        seed: crypto.getRandomValues(new Uint32Array(1))[0], useSavedBuffs: control('buffs').checked };
      worker = new Worker(new URL('../workers/glimbo-acquisition-worker.js?v=glimbo-acquisition-2', import.meta.url), { type: 'module' });
      run.disabled = true; cancel.hidden = false; progress.hidden = false;
      status.textContent = 'Evaluating acquisition...'; progress.value = 0;
      worker.onerror = event => { if (id === serial) fail(new Error(event.message)); };
      worker.onmessageerror = () => { if (id === serial) fail(new Error('Acquisition result transfer failed.')); };
      worker.onmessage = ({ data }) => {
        if (id !== serial || data.id !== id) return;
        try {
          if (data.type === 'progress') {
            progress.value = Math.max(progress.value, data.fraction);
            status.textContent = data.label;
          } else if (data.type === 'error') fail(new Error(data.error));
          else if (data.type === 'done') { render(data.result); stop(); status.textContent = 'Finished.'; }
        } catch (error) { fail(error); }
      };
      worker.postMessage({ type: 'run', id, rawSave: raw, options });
    } catch (error) { fail(error); }
  });
  return { load(next, metadata = {}) {
    const retained = metadata.source === 'auto-refresh' && (worker || results.children.length);
    raw = next;
    if (!retained) invalidate(); else stale.hidden = false;
    try {
      const ci = control('character').value;
      const characters = characterOptions(raw);
      setOptions(control('character'), characters.map(character =>
        `<option value="${character.ci}">${esc(character.name)}</option>`).join(''));
      if (characters.some(character => String(character.ci) === ci)) control('character').value = ci;
      choices(); run.disabled = !!worker || !characters.length;
    } catch (error) { fail(error); }
  } };
}
