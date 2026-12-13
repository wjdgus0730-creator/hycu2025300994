/* Independent band reductions and their logarithmic energy budget. */
(function (root) {
  'use strict';
  const sourceStates = new WeakMap();
  function logarithmicSum(levels) {
    const reference = levels.reduce((max, level) => Math.max(max, level), -Infinity);
    return reference + 10 * Math.log10(levels.reduce((total, level) => total + 10 ** ((level - reference) / 10), 0));
  }
  function sameMetadata(bands, name) {
    const supplied = bands.filter(band => band[name] !== undefined);
    if (!supplied.length) return true;
    return supplied.length === bands.length && supplied.every(band => band[name] === supplied[0][name]);
  }
  function estimateCombined(bands, targets) {
    if (!Array.isArray(bands) || !bands.length || !Array.isArray(targets)) return null;
    const frequencies = new Set();
    for (const band of bands) {
      if (!band || !Number.isFinite(band.frequencyHz) || band.frequencyHz <= 0 || !Number.isFinite(band.Leq) ||
          band.completeCoverage === false || frequencies.has(band.frequencyHz)) return null;
      if (band.durationSeconds !== undefined && (!Number.isFinite(band.durationSeconds) || band.durationSeconds <= 0)) return null;
      frequencies.add(band.frequencyHz);
    }
    if (!['durationSeconds', 'validCount', 'frequencyWeighting', 'timeWeighting'].every(name => sameMetadata(bands, name))) return null;
    const reductions = new Map();
    for (const target of targets) {
      if (!target || !Number.isFinite(target.frequencyHz) || !frequencies.has(target.frequencyHz) || reductions.has(target.frequencyHz) ||
          !Number.isFinite(target.attenuationDb) || target.attenuationDb < 0) return null;
      reductions.set(target.frequencyHz, target.attenuationDb);
    }
    const adjusted = bands.map(band => band.Leq - (reductions.get(band.frequencyHz) || 0));
    if (adjusted.some(level => !Number.isFinite(level))) return null;
    const beforeDb = logarithmicSum(bands.map(band => band.Leq));
    let afterDb = logarithmicSum(adjusted);
    if (![beforeDb, afterDb, beforeDb - afterDb].every(Number.isFinite) || afterDb > beforeDb + 1e-9) return null;
    afterDb = Math.min(beforeDb, afterDb);
    const reference = bands.reduce((max, band) => Math.max(max, band.Leq), -Infinity);
    const energies = bands.map(band => 10 ** ((band.Leq - reference) / 10));
    const total = energies.reduce((a, b) => a + b, 0);
    const selected = bands.reduce((value, band, i) => value + (reductions.has(band.frequencyHz) ? energies[i] : 0), 0);
    return {
      beforeDb, afterDb, differenceDb: beforeDb - afterDb, sharePercent: 100 * selected / total,
      targetCount: targets.length, activeCount: targets.filter(target => target.attenuationDb > 0).length,
      bandResults: bands.map((band, i) => ({ frequencyHz: band.frequencyHz, label: band.label,
        beforeDb: band.Leq, afterDb: adjusted[i], attenuationDb: reductions.get(band.frequencyHz) || 0,
        selected: reductions.has(band.frequencyHz), sharePercent: 100 * energies[i] / total }))
    };
  }
  function estimate(bands, targetHz, attenuationDb) {
    const result = estimateCombined(bands, [{ frequencyHz: targetHz, attenuationDb }]);
    return result ? { beforeDb: result.beforeDb, afterDb: result.afterDb, differenceDb: result.differenceDb, sharePercent: result.sharePercent } : null;
  }
  function render(section, analysis, records, source) {
    if (!section) return;
    analysis = analysis || {};
    records = Array.isArray(records) ? records : [];
    const bands = Array.isArray(analysis.spectrum) ? analysis.spectrum : [];
    function node(tag, text, cls) {
      const item = document.createElement(tag);
      if (text !== undefined && text !== null) item.textContent = text;
      if (cls) item.className = cls;
      return item;
    }
    function button(text, cls) {
      const item = node('button', text, cls); item.type = 'button'; return item;
    }
    section.hidden = false;
    section.replaceChildren();
    const heading = node('h2', '대역 저감 시뮬레이션');
    heading.id = 'scenario-title'; section.setAttribute('aria-labelledby', heading.id); section.append(heading);
    let unavailable = '';
    if (!records.length || !bands.length) unavailable = '주파수별 Leq가 있는 측정 구간을 선택하면 대역별 저감량을 비교할 수 있어요.';
    else if (!analysis.spectrumCompatible) unavailable = '밴드 가중치와 옥타브 설정이 같은 구간을 선택해 주세요. 서로 다른 설정의 대역 합계는 비교하지 않습니다.';
    else if (bands.some(band => !band.completeCoverage || !Number.isFinite(band.Leq)) || !estimateCombined(bands, [])) unavailable = '일부 대역의 값이나 측정 시간이 빠져 있어 전후 합계를 계산할 수 없어요. 모든 대역이 기록된 같은 측정 구간을 선택해 주세요.';
    else if (records.some(record => !(record.durationSeconds > 0) || !record.bandFrequencyWeighting || !record.bandTimeWeighting || !record.octaveMode)) unavailable = '밴드 가중치·측정 시간·옥타브 설정을 확인할 수 있는 자료가 필요해요.';
    section.dataset.available = unavailable ? 'false' : 'true';
    if (unavailable) { section.append(node('p', unavailable, 'sim-unavailable')); return; }
    const stateKey = source && (typeof source === 'object' || typeof source === 'function') ? source : section;
    const dominant = bands.reduce((a, b) => a.Leq >= b.Leq ? a : b);
    if (!sourceStates.has(stateKey)) sourceStates.set(stateKey, { targets: [{ frequencyHz: dominant.frequencyHz, attenuationDb: 6 }] });
    const state = sourceStates.get(stateKey);
    state.targets = state.targets.filter(target => bands.some(band => band.frequencyHz === target.frequencyHz));
    const unit = analysis.bandFrequencyWeighting ? 'dB(' + analysis.bandFrequencyWeighting + ')' : 'dB';
    const format = value => Math.abs(value) < .00001 ? '0.0' : value.toFixed(1);
    section.append(node('p', '대역을 추가해 각각의 저감량을 정해 보세요. 선택하지 않은 대역은 그대로 두고, 같은 측정 구간의 대역 에너지 합을 비교합니다.', 'sim-intro'));
    const layout = node('div', null, 'sim-layout'), controls = node('div', null, 'sim-settings');
    const controlsHeading = node('div', null, 'sim-controls-heading'); controlsHeading.append(node('h3', '줄여 볼 대역'));
    const count = node('span', null, 'sim-count'); controlsHeading.append(count);
    const rowList = node('div', null, 'sim-targets'); rowList.id = 'scenario-targets';
    const add = button('+ 대역 추가', 'sim-add'); add.id = 'scenario-add-band';
    const actions = node('div', null, 'sim-actions');
    const zero = button('모두 0 dB', 'sim-text-button'); zero.id = 'scenario-clear';
    const reset = button('기본 설정', 'sim-text-button'); reset.id = 'scenario-reset'; actions.append(zero, reset);
    const error = node('p', '', 'sim-error'); error.id = 'scenario-input-error'; error.setAttribute('role', 'status'); error.hidden = true;
    controls.append(controlsHeading, rowList, add, actions, error);
    const visual = node('div', null, 'sim-visual'), chartCard = node('figure', null, 'sim-chart-card');
    const chartHeader = node('div', null, 'sim-chart-heading'), legend = node('div', null, 'sim-legend');
    legend.append(node('span', '저감 전', 'sim-key-before'), node('span', '저감 후 · 가정', 'sim-key-after'));
    chartHeader.append(node('h3', '대역별 저감 전후'), legend);
    const chart = node('div', null, 'sim-chart-scroll'); chart.id = 'scenario-band-chart';
    const chartHelp = node('figcaption', '막대를 누르면 해당 대역을 추가하거나 뺄 수 있어요. 키보드에서는 Tab과 Enter를 사용하세요.', 'sim-chart-help');
    chartHelp.id = 'scenario-chart-help'; chart.setAttribute('aria-describedby', chartHelp.id); chartCard.append(chartHeader, chart, chartHelp);
    const metrics = node('div', null, 'sim-metrics');
    function metric(label, cls) {
      const cell = node('div', null, 'sim-metric ' + cls); cell.append(node('span', label));
      const value = node('strong'); cell.append(value); metrics.append(cell); return value;
    }
    const beforeValue = metric('저감 전 · 대역 합', 'sim-metric-before'), afterValue = metric('저감 후 · 대역 합', 'sim-metric-after');
    const reductionCell = node('div', null, 'sim-metric sim-metric-difference'); reductionCell.append(node('span', '예상 변화'));
    const result = node('output', null, 'sim-result'); result.id = 'scenario-result'; result.setAttribute('aria-live', 'polite'); reductionCell.append(result); metrics.append(reductionCell);
    const details = node('p', null, 'sim-detail'); details.id = 'scenario-detail';
    const tableDetails = node('details', null, 'sim-table-details'); tableDetails.append(node('summary', '대역별 수치 보기'));
    const tableWrap = node('div', null, 'sim-table-scroll'); tableDetails.append(tableWrap);
    visual.append(chartCard, metrics, details, tableDetails); layout.append(controls, visual);
    section.append(layout, node('p', '표시된 대역만 합산한 가정값으로 광대역 Main과 다를 수 있습니다. 실제 저감 효과는 같은 위치와 운전 조건에서 전후를 측정해 확인하세요.', 'sim-limit'));
    function selectedTarget(hz) { return state.targets.find(target => target.frequencyHz === hz); }
    function drawRows(focusIndex) {
      rowList.replaceChildren(); count.textContent = state.targets.length + ' / ' + bands.length;
      if (!state.targets.length) rowList.append(node('p', '아직 선택한 대역이 없어요. 대역을 추가하거나 그래프의 막대를 눌러 보세요.', 'sim-empty'));
      state.targets.forEach((target, index) => {
        const row = node('div', null, 'sim-target-row'); row.dataset.frequency = String(target.frequencyHz);
        const label = node('label', '대역'), select = node('select'); select.setAttribute('aria-label', (index + 1) + '번째 저감 대역');
        bands.forEach(band => {
          const option = node('option', band.label || band.frequencyHz + ' Hz'); option.value = String(band.frequencyHz);
          option.disabled = band.frequencyHz !== target.frequencyHz && !!selectedTarget(band.frequencyHz); select.append(option);
        });
        select.value = String(target.frequencyHz); label.append(select);
        const reductionLabel = node('label', '저감량'), fieldWrap = node('span', null, 'sim-number-wrap');
        const input = node('input'); input.type = 'number'; input.min = '0'; input.max = '60'; input.step = 'any'; input.inputMode = 'decimal'; input.value = String(target.attenuationDb);
        const currentLabel = bands.find(band => band.frequencyHz === target.frequencyHz).label || target.frequencyHz + ' Hz';
        input.setAttribute('aria-label', currentLabel + ' 저감량 dB'); input.setAttribute('aria-describedby', error.id);
        fieldWrap.append(input, node('span', 'dB')); reductionLabel.append(fieldWrap);
        const remove = button('삭제', 'sim-remove'); remove.setAttribute('aria-label', currentLabel + ' 대역 삭제');
        select.addEventListener('change', () => { target.frequencyHz = Number(select.value); drawRows(index); update(); });
        input.addEventListener('input', () => {
          const valid = input.value.trim() !== '' && Number.isFinite(Number(input.value)) && Number(input.value) >= 0 && Number(input.value) <= 60;
          target.attenuationDb = valid ? Number(input.value) : NaN; input.setAttribute('aria-invalid', valid ? 'false' : 'true'); update();
        });
        remove.addEventListener('click', () => { state.targets.splice(index, 1); drawRows(Math.min(index, state.targets.length - 1)); update(); if (!state.targets.length) add.focus(); });
        row.append(label, reductionLabel, remove); rowList.append(row);
      });
      add.disabled = state.targets.length >= bands.length;
      if (focusIndex !== undefined && focusIndex >= 0) { const fields = rowList.querySelectorAll('select'); if (fields[focusIndex]) fields[focusIndex].focus(); }
    }
    function toggleBand(hz) {
      const index = state.targets.findIndex(target => target.frequencyHz === hz);
      if (index >= 0) state.targets.splice(index, 1); else state.targets.push({ frequencyHz: hz, attenuationDb: 6 });
      drawRows(); update(); const restored = chart.querySelector('[data-band="' + hz + '"]'); if (restored) restored.focus({ preventScroll: true });
    }
    function drawChart(model) {
      chart.replaceChildren();
      const levels = model.bandResults.flatMap(band => [band.beforeDb, band.afterDb]);
      const low = Math.min(0, Math.floor(Math.min(...levels) / 10) * 10), high = Math.max(10, Math.ceil(Math.max(...levels) / 10) * 10);
      const span = high - low, height = value => 100 * (value - low) / span;
      const plot = node('div', null, 'sim-plot'); plot.style.minWidth = Math.max(360, bands.length * 61 + 43) + 'px';
      const scale = node('div', null, 'sim-scale'); scale.setAttribute('aria-hidden', 'true');
      const bars = node('div', null, 'sim-bars'); bars.style.gridTemplateColumns = 'repeat(' + bands.length + ', minmax(0, 1fr))';
      const grid = node('div', null, 'sim-grid'); grid.setAttribute('aria-hidden', 'true');
      for (let i = 0; i <= 4; i++) {
        const value = low + span * i / 4;
        const tick = node('span', Number.isInteger(value) ? String(value) : value.toFixed(1)); tick.style.bottom = (i * 25) + '%'; scale.append(tick);
        const line = node('span'); line.style.bottom = (i * 25) + '%'; grid.append(line);
      }
      bars.append(grid);
      model.bandResults.forEach(band => {
        const bandName = band.label || band.frequencyHz + ' Hz', item = button(null, 'sim-band-button' + (band.selected ? ' is-selected' : ''));
        item.dataset.band = String(band.frequencyHz); item.setAttribute('aria-pressed', band.selected ? 'true' : 'false');
        const description = bandName + ', 저감 전 ' + format(band.beforeDb) + ', 저감 후 ' + format(band.afterDb) + ' ' + unit + ', ' + format(band.attenuationDb) + ' dB 저감 가정. 누르면 ' + (band.selected ? '대역 삭제' : '대역 추가');
        item.setAttribute('aria-label', description); item.title = description;
        const pair = node('span', null, 'sim-bar-pair'); pair.setAttribute('aria-hidden', 'true');
        const beforeBar = node('span', null, 'sim-bar sim-bar-before'); beforeBar.style.height = height(band.beforeDb) + '%';
        const afterBar = node('span', null, 'sim-bar sim-bar-after'); afterBar.style.height = height(band.afterDb) + '%'; pair.append(beforeBar, afterBar);
        item.append(pair, node('span', bandName, 'sim-band-label'), node('span', band.selected ? '−' + format(band.attenuationDb) + ' dB' : '변경 없음', 'sim-band-change'));
        item.addEventListener('click', () => toggleBand(band.frequencyHz)); bars.append(item);
      });
      plot.append(scale, bars); chart.append(plot);
    }
    function drawTable(model) {
      const table = node('table'), caption = node('caption', '대역별 저감 전후 ' + unit); table.append(caption);
      const head = node('thead'), headerRow = node('tr');
      ['대역', '저감 전', '저감 후', '설정 저감량'].forEach(text => { const cell = node('th', text); cell.scope = 'col'; headerRow.append(cell); }); head.append(headerRow);
      const body = node('tbody');
      model.bandResults.forEach(band => {
        const row = node('tr'), name = node('th', band.label || band.frequencyHz + ' Hz'); name.scope = 'row'; row.append(name);
        [format(band.beforeDb), format(band.afterDb), format(band.attenuationDb) + ' dB'].forEach(text => row.append(node('td', text))); body.append(row);
      });
      table.append(head, body); tableWrap.replaceChildren(table);
    }
    function update() {
      const invalid = state.targets.some(target => !Number.isFinite(target.attenuationDb) || target.attenuationDb < 0 || target.attenuationDb > 60);
      const model = invalid ? null : estimateCombined(bands, state.targets);
      error.hidden = !!model; error.textContent = model ? '' : '저감량을 0~60 dB의 숫자로 입력해 주세요.';
      chartCard.hidden = !model; tableDetails.hidden = !model;
      if (!model) { beforeValue.textContent = '—'; afterValue.textContent = '—'; result.textContent = '입력 확인'; details.textContent = ''; return; }
      beforeValue.textContent = format(model.beforeDb) + ' ' + unit; afterValue.textContent = format(model.afterDb) + ' ' + unit; result.textContent = format(model.differenceDb) + ' dB 감소';
      details.textContent = model.activeCount ? model.activeCount + '개 대역에 저감 적용 · 설정 대역의 기존 에너지 비중 ' + format(model.sharePercent) + '%' : '현재 저감량이 0 dB이므로 전후 값이 같습니다.';
      drawChart(model); drawTable(model);
    }
    add.addEventListener('click', () => {
      const next = bands.filter(band => !selectedTarget(band.frequencyHz)).sort((a, b) => b.Leq - a.Leq)[0];
      if (next) { state.targets.push({ frequencyHz: next.frequencyHz, attenuationDb: 6 }); drawRows(state.targets.length - 1); update(); }
    });
    zero.addEventListener('click', () => { state.targets.forEach(target => { target.attenuationDb = 0; }); drawRows(); update(); });
    reset.addEventListener('click', () => { state.targets = [{ frequencyHz: dominant.frequencyHz, attenuationDb: 6 }]; drawRows(); update(); });
    drawRows(); update();
  }
  const api = { estimate, estimateCombined, render };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.NoiseScenario = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
