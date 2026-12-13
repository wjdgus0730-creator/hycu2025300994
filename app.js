(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const state = { parsed: null, sourceName: '', demo: true, scope: 'all', selected: new Set(), recordId: null, frequency: null, analysis: null, selectedRecords: [] };
  let loadToken = 0;
  const isNumber = x => typeof x === 'number' && Number.isFinite(x);
  const fmt = (x, digits = 1) => isNumber(x) ? x.toFixed(digits) : '—';
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const unique = array => Array.from(new Set(array.filter(value => value != null && value !== '')));
  const labelFrequency = value => value >= 1000 ? `${Number((value / 1000).toFixed(2))}k` : String(value);
  const frequencyText = value => `${labelFrequency(value)} ${value >= 1000 ? 'kHz'.replace('k', '') : 'Hz'}`;
  // Visible labels use e.g. 1 kHz; chart labels use 1k.
  const fullFrequency = value => value >= 1000 ? `${Number((value / 1000).toFixed(2))} kHz` : `${value} Hz`;
  const weightingUnit = value => value && value !== '혼합' && value !== '미기재' ? `dB(${String(value).replace(/weighting|가중/gi, '').trim()})` : 'dB';
  function duration(seconds) {
    if (!isNumber(seconds)) return '—';
    const s = Math.round(seconds), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), rest = s % 60;
    return h ? `${h}시간 ${String(m).padStart(2, '0')}분` : `${m}분 ${String(rest).padStart(2, '0')}초`;
  }
  function showError(message) { $('errorBox').textContent = message; $('errorBox').hidden = false; }
  function clearError() { $('errorBox').textContent = ''; $('errorBox').hidden = true; }
  function selectedRecords() {
    if (!state.parsed) return [];
    if (state.scope === 'record') return state.parsed.records.filter(record => String(record.id) === state.recordId);
    if (state.scope === 'group') return state.parsed.records.filter(record => state.selected.has(String(record.id)));
    return state.parsed.records.slice();
  }
  function selectedWeighting(records, field) { const values = unique(records.map(record => record[field] == null || record[field] === '' ? '미기재' : record[field])); return values.length === 1 ? values[0] : values.length ? '혼합' : '미기재'; }
  function restoreFileStatus() { if (state.parsed) $('fileStatus').textContent = `${state.parsed.records.length}개 구간 · ${state.parsed.metadata.encoding || '텍스트'} · ${state.demo ? '사용법을 위한 합성 데이터이며 실제 측정값이 아닙니다.' : '파일 분석 완료'}`; }
  function analysisTitle() {
    if (state.scope === 'group') return '선택 묶음 분석';
    if (state.scope === 'record') return `구간 ${String(state.parsed.records.findIndex(record => String(record.id) === state.recordId) + 1).padStart(2, '0')} 분석`;
    return '전체 측정 분석';
  }
  function setScope(scope, id) {
    state.scope = scope;
    state.recordId = id == null ? null : String(id);
    render();
  }
  function loadData(input, sourceName, demo) {
    try {
      if (!window.NoiseEngine) throw new Error('분석 엔진을 불러오지 못했습니다. 압축을 모두 해제한 뒤 index.html을 다시 열어 주세요.');
      const parsed = NoiseEngine.parse(input);
      if (!parsed.records || !parsed.records.length) throw new Error('분석할 측정 구간을 찾지 못했습니다.');
      const analysis = NoiseEngine.analyze(parsed);
      state.parsed = parsed; state.sourceName = sourceName; state.demo = demo;
      state.selected = new Set(); state.scope = 'all'; state.recordId = null; state.frequency = null; state.analysis = analysis;
      clearError();
      $('fileName').textContent = sourceName;
      $('sampleBadge').hidden = !demo;
      $('fileStatus').textContent = `${parsed.records.length}개 구간을 읽었습니다 · ${parsed.metadata.encoding || '텍스트'} · ${demo ? '사용법을 위한 합성 데이터이며 실제 측정값이 아닙니다.' : '파일 분석 완료'}`;
      render();
      return true;
    } catch (error) {
      restoreFileStatus();
      showError(`파일을 분석하지 못했습니다. ${error.message || error}${state.parsed ? ' 현재 표시된 결과는 이전 파일의 분석입니다.' : ''}`);
      return false;
    }
  }
  async function openFile(file) {
    if (!file) return;
    const token = ++loadToken;
    if (file.size > 30 * 1024 * 1024) { restoreFileStatus(); showError('30MB 이하의 ASCII 형식 RND 파일을 선택해 주세요. 현재 결과는 이전 분석입니다.'); return; }
    $('fileStatus').textContent = '새 파일을 읽고 있습니다… 현재 결과는 이전 분석입니다.';
    try { const buffer = await file.arrayBuffer(); if (token !== loadToken) return; loadData(buffer, file.name, false); }
    catch (error) { if (token !== loadToken) return; restoreFileStatus(); showError(`파일을 읽지 못했습니다. ${error.message || error}${state.parsed ? ' 현재 결과는 이전 파일의 분석입니다.' : ''}`); }
  }
  function render() {
    if (!state.parsed) return;
    const records = selectedRecords();
    if (!records.length) { setScope('all'); return; }
    let analysis;
    try { analysis = NoiseEngine.analyze(state.parsed, { ids: records.map(record => record.id) }); }
    catch (error) { showError(error.message); return; }
    state.analysis = analysis; state.selectedRecords = records;
    const mainWeight = selectedWeighting(records, 'frequencyWeighting');
    const bandWeight = selectedWeighting(records, 'bandFrequencyWeighting');
    const mainUnit = weightingUnit(mainWeight), bandUnit = weightingUnit(bandWeight);
    $('kpiLeq').textContent = fmt(analysis.leq);
    $('kpiMax').textContent = fmt(analysis.maxLevel);
    $('leqUnit').textContent = mainUnit; $('maxUnit').textContent = mainUnit;
    $('kpiDuration').textContent = duration(analysis.totalDurationSeconds);
    $('kpiCount').textContent = String(records.length);
    const timeWeight = selectedWeighting(records, 'timeWeighting');
    $('kpiWeighting').textContent = `주파수 ${mainWeight} · 시간 ${timeWeight} 가중`;
    $('scopeTitle').innerHTML = `${esc(analysisTitle())} <span class="badge">${state.scope === 'all' ? 'ALL' : state.scope === 'group' ? 'GROUP' : 'DETAIL'}</span>`;
    const octave = selectedWeighting(records, 'octaveMode');
    $('scopeDescription').textContent = `${records.length}개 구간 · ${duration(analysis.totalDurationSeconds)} · 대역 ${String(octave).replace(/^OCT\s*/i, '')}`;
    $('spectrumUnit').textContent = `대역 Leq · ${bandUnit}`;
    $('timelineUnit').textContent = `Leq · ${weightingUnit(selectedWeighting(state.parsed.records, 'frequencyWeighting'))}`;
    $('bandCaution').textContent = analysis.spectrumCompatible
      ? '막대를 누르면 해당 대역의 소음 저감 방향을 볼 수 있습니다.'
      : '같은 대역 설정과 가중치의 구간을 선택하면 통합 대역값이 표시됩니다.';
    $('recordCount').textContent = state.parsed.records.length;
    $('selectionCount').textContent = state.selected.size;
    $('groupScope').disabled = state.selected.size === 0;
    $('groupScope').classList.toggle('active', state.scope === 'group');
    $('allScope').classList.toggle('active', state.scope === 'all');
    $('exportCsv').disabled = false;
    $('exportXlsx').disabled = !window.NoiseWorkbook;
    $('exportCsv').title = `${analysisTitle()}에 포함된 ${records.length}개 구간의 대역별 CSV 저장`;
    $('exportXlsx').title = `${analysisTitle()}에 포함된 ${records.length}개 구간의 대역별 Excel 저장`;
    renderRecords();
    const bands = analysis.spectrum || [];
    if (!bands.some(band => band.frequencyHz === state.frequency)) {
      const strongest = bands.filter(band => isNumber(band.Leq)).sort((a, b) => b.Leq - a.Leq)[0];
      state.frequency = strongest ? strongest.frequencyHz : bands.length ? bands[0].frequencyHz : null;
    }
    renderSpectrum(analysis, bandUnit);
    renderTimeline();
    renderGuidance(bandUnit);
    renderTable(records);
    NoiseScenario.render($('scenario'), analysis, records, state.parsed);
  }
  function renderRecords() {
    $('recordsList').innerHTML = state.parsed.records.map((record, index) => {
      const active = state.scope === 'record' && String(record.id) === state.recordId || state.scope === 'group' && state.selected.has(String(record.id));
      const time = String(record.startTime || record.start || '시각 미기재').replace('T', ' ');
      const clock = /\d{2}:\d{2}:\d{2}/.exec(time);
      const date = /^\d{4}[-/]\d{2}[-/]\d{2}/.exec(time);
      return `<div class="record-row${active ? ' active' : ''}"><input type="checkbox" data-check-id="${esc(record.id)}" ${state.selected.has(String(record.id)) ? 'checked' : ''} aria-label="구간 ${index + 1} 묶음 분석에 선택"><button type="button" class="record-button" data-record-id="${esc(record.id)}" aria-label="구간 ${index + 1}, ${esc(time)}, Leq ${fmt(record.main && record.main.Leq)} 상세 분석"><span class="record-number">${String(index + 1).padStart(2, '0')}</span><span class="record-info"><b>${clock ? clock[0] : esc(time)}</b><small>${date ? date[0] : ''} · ${duration(record.durationSeconds)}</small></span><span class="record-db">${fmt(record.main && record.main.Leq)}<small>dB</small></span></button></div>`;
    }).join('');
  }
  function chartRange(values) {
    const valid = values.filter(isNumber);
    if (!valid.length) return [0, 100];
    const low = Math.floor((Math.min(...valid) - 7) / 10) * 10;
    const high = Math.ceil((Math.max(...valid) + 8) / 10) * 10;
    return [low, Math.max(low + 20, high)];
  }
  function renderSpectrum(analysis, unit) {
    const bands = analysis.spectrum || [];
    if (!bands.length) { $('spectrumChart').innerHTML = '<div class="empty-state">이 파일에는 분석 가능한 주파수 대역값이 없습니다.</div>'; $('bandSelector').innerHTML = ''; return; }
    const W = 900, H = 300, left = 49, right = 12, top = 28, bottom = 39;
    const pw = W - left - right, ph = H - top - bottom;
    const [low, high] = chartRange(bands.map(band => band.Leq));
    const y = value => top + (high - value) / (high - low) * ph;
    const step = pw / bands.length, barWidth = Math.min(42, step * .54);
    const ticks = [];
    for (let tick = low; tick <= high; tick += 10) ticks.push(`<line class="chart-grid" x1="${left}" x2="${W - right}" y1="${y(tick)}" y2="${y(tick)}"/><text class="chart-axis" x="${left - 12}" y="${y(tick) + 4}" text-anchor="end">${tick}</text>`);
    const bars = bands.map((band, index) => {
      const x = left + step * index + step / 2, valid = isNumber(band.Leq), selected = state.frequency === band.frequencyHz;
      return `<g class="spectrum-hit${selected ? ' selected' : ''}" role="button" tabindex="0" data-frequency="${band.frequencyHz}" aria-label="${fullFrequency(band.frequencyHz)}, ${fmt(band.Leq)} ${esc(unit)}, 저감 방향 보기"><title>${fullFrequency(band.frequencyHz)}: ${fmt(band.Leq)} ${esc(unit)}</title>${selected ? `<rect class="selected-band-bg" x="${x - step / 2 + 3}" y="${top - 14}" width="${Math.max(1, step - 6)}" height="${ph + 14}" rx="5"/>` : ''}<rect x="${x - step / 2}" y="${top - 15}" width="${step}" height="${ph + bottom - 2}" fill="transparent"/>${valid ? `<rect class="spectrum-bar" x="${x - barWidth / 2}" y="${y(band.Leq)}" width="${barWidth}" height="${Math.max(0, y(low) - y(band.Leq))}" rx="3"/>` : ''}<text class="bar-label" x="${x}" y="${valid ? y(band.Leq) - 10 : top + ph - 10}" text-anchor="middle">${fmt(band.Leq)}</text><text class="bar-frequency" x="${x}" y="${H - 15}" text-anchor="middle">${labelFrequency(band.frequencyHz)}</text>${selected ? `<circle cx="${x}" cy="${H - 4}" r="2" fill="#087f82"/>` : ''}</g>`;
    }).join('');
    $('spectrumChart').innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="spectrumSvgTitle spectrumSvgDesc"><title id="spectrumSvgTitle">${esc(analysisTitle())}, 옥타브 대역별 Leq</title><desc id="spectrumSvgDesc">가로축은 대역 중심주파수 Hz, 세로축은 ${esc(unit)}입니다. 각 막대를 누르면 해당 대역의 개선 방향을 볼 수 있습니다.</desc>${ticks.join('')}${bars}<text class="chart-axis" x="${W - right}" y="${H - 1}" text-anchor="end" style="font-size:8px">Hz</text></svg>`;
    $('bandSelector').innerHTML = bands.map(band => `<button type="button" class="band-chip${state.frequency === band.frequencyHz ? ' selected' : ''}" data-frequency="${band.frequencyHz}" aria-pressed="${state.frequency === band.frequencyHz}">${fullFrequency(band.frequencyHz)}</button>`).join('');
  }
  function renderTimeline() {
    const records = state.parsed.records, W = 900, H = 176, left = 49, right = 15, top = 26, bottom = 40;
    const [low, high] = chartRange(records.map(record => record.main && record.main.Leq));
    const y = value => top + (high - value) / (high - low) * (H - top - bottom);
    const step = (W - left - right) / Math.max(1, records.length);
    const ticks = [];
    const increment = high - low > 40 ? 20 : 10;
    for (let tick = low; tick <= high; tick += increment) ticks.push(`<line class="chart-grid" x1="${left}" x2="${W - right}" y1="${y(tick)}" y2="${y(tick)}"/><text class="chart-axis" x="${left - 12}" y="${y(tick) + 4}" text-anchor="end">${tick}</text>`);
    const selectedIds = new Set(state.selectedRecords.map(record => String(record.id)));
    const marks = records.map((record, index) => {
      const level = record.main && record.main.Leq, x = left + step * (index + .5), active = selectedIds.has(String(record.id));
      const labelEvery = Math.max(1, Math.ceil(records.length / 18));
      return `<g class="timeline-point${active ? ' selected' : ''}" role="button" tabindex="0" data-record-id="${esc(record.id)}" aria-label="구간 ${index + 1}, Leq ${fmt(level)}, 상세 분석"><title>구간 ${index + 1} · ${esc(record.startTime)} · Leq ${fmt(level)}</title><rect x="${x - step / 2}" y="${top - 12}" width="${Math.max(1, step)}" height="${H - top + 9}" fill="transparent"/>${isNumber(level) ? `<line x1="${x}" x2="${x}" y1="${y(low)}" y2="${y(level)}" stroke="${active ? '#a0c8c4' : '#e0e8ed'}" stroke-width="${Math.max(1, Math.min(16, step * .24))}" stroke-linecap="round"/><circle cx="${x}" cy="${y(level)}" r="4"/>${records.length < 25 ? `<text class="timeline-value" x="${x}" y="${y(level) - 11}" text-anchor="middle">${fmt(level)}</text>` : ''}` : ''}${index % labelEvery === 0 ? `<text class="chart-axis" x="${x}" y="${H - 18}" text-anchor="middle" style="font-size:9px">${String(index + 1).padStart(2, '0')}</text>` : ''}</g>`;
    }).join('');
    $('timelineChart').innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="구간 순서별 등가소음도 비교. 가로축은 동일한 시간 간격이 아닌 구간 순서입니다.">${ticks.join('')}${marks}<text class="chart-axis" x="${W - right}" y="${H - 1}" text-anchor="end" style="font-size:8px">구간 순서</text></svg>`;
  }
  function renderGuidance(unit) {
    const band = (state.analysis.spectrum || []).find(item => item.frequencyHz === state.frequency);
    if (!band || !window.NoiseGuidance) {
      $('guidanceFrequency').textContent = '선택'; $('guidanceSummary').textContent = '분석할 대역을 찾지 못했습니다.';
      $('guidanceCards').innerHTML = ''; $('hypothesisList').innerHTML = ''; $('verificationList').innerHTML = ''; $('sourceLinks').innerHTML = ''; return;
    }
    const guide = NoiseGuidance.forFrequency(band.frequencyHz);
    $('guidanceFrequency').textContent = fullFrequency(band.frequencyHz);
    $('guidanceSummary').textContent = `선택 범위 ${fmt(band.Leq)} ${unit} · ${guide.summary}`;
    $('guidanceCards').innerHTML = guide.tiers.map(tier => `<article class="guidance-card"><div class="guidance-card-header"><span class="level-marker">STEP 0${tier.level}</span><span class="level-dots" aria-hidden="true">${[1, 2, 3].map(i => `<i${i <= tier.level ? ' class="on"' : ''}></i>`).join('')}</span></div><h3>${esc(tier.title)}</h3><ul>${tier.actions.map(action => `<li>${esc(action)}</li>`).join('')}</ul><div class="check-note"><b>확인할 점</b>${esc(tier.check)}</div></article>`).join('');
    $('hypothesisList').innerHTML = guide.hypotheses.map(item => `<li>${esc(item)}</li>`).join('');
    $('verificationList').innerHTML = guide.verification.map(item => `<li>${esc(item)}</li>`).join('');
    $('sourceLinks').innerHTML = guide.sources.map(source => /^https:\/\//.test(source.url) ? `<a href="${esc(source.url)}" target="_blank" rel="noopener noreferrer">${esc(source.title)} ↗</a>` : '').join('');
  }
  function renderTable(records) {
    $('dataTable').innerHTML = records.map(record => `<tr><td>${esc(record.address == null ? record.id : record.address)}</td><td>${esc(record.startTime || record.start || '—')}</td><td>${duration(record.durationSeconds)}</td><td>${esc(record.frequencyWeighting || '—')} / ${esc(record.timeWeighting || '—')}</td><td>${fmt(record.main && record.main.Leq)}</td><td>${fmt(record.main && record.main.Lmax)}</td><td>${fmt(record.main && record.main.Lmin)}</td></tr>`).join('');
  }
  function chooseFrequency(value) {
    const frequency = Number(value);
    if (!isNumber(frequency) || !state.analysis || !(state.analysis.spectrum || []).some(band => band.frequencyHz === frequency)) return;
    state.frequency = frequency;
    const unit = weightingUnit(selectedWeighting(state.selectedRecords, 'bandFrequencyWeighting'));
    renderSpectrum(state.analysis, unit); renderGuidance(unit);
  }
  function handleGraphAction(event) {
    if (event.type === 'keydown' && event.key !== 'Enter' && event.key !== ' ') return;
    const band = event.target.closest('[data-frequency]'), record = event.target.closest('[data-record-id]');
    if (band) { event.preventDefault(); chooseFrequency(band.dataset.frequency); }
    else if (record) { event.preventDefault(); setScope('record', record.dataset.recordId); }
  }
  function download(blob, filename) {
    const url = URL.createObjectURL(blob), anchor = document.createElement('a');
    anchor.href = url; anchor.download = filename; document.body.appendChild(anchor); anchor.click(); anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function exportName(suffix) { return `${(state.sourceName || '소음분석').replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')}-${state.scope === 'all' ? '전체' : state.scope === 'group' ? '선택묶음' : '선택구간'}-${suffix}`; }
  function csvCell(value) {
    if (value == null) return '""';
    let text = String(value);
    if (typeof value !== 'number' && /^[=+\-@\t\r]/.test(text)) text = "'" + text;
    return `"${text.replace(/"/g, '""')}"`;
  }
  function exportCsv() {
    if (!state.analysis) return;
    const fields = ['분석범위', '통합Leq_dB', '누적측정시간_초', '구간ID', '주소', '시작시각_현지시각_시간대미기재', '구간측정시간_초', '메인주파수가중', '메인시간가중', '메인Leq_dB', '메인LE_dB', '메인Lmax_dB', '메인Lmin_dB', '대역중심주파수_Hz', '대역주파수가중', '대역시간가중', '대역Leq_dB', '대역LE_dB', '대역Lmax_dB', '대역Lmin_dB'];
    const rows = [fields];
    state.selectedRecords.forEach(record => {
      const bands = record.bands && record.bands.length ? record.bands : [{ frequencyHz: null, values: {} }];
      bands.forEach(band => rows.push([analysisTitle(), state.analysis.leq, state.analysis.totalDurationSeconds, record.id, record.address, record.startTime, record.durationSeconds, record.frequencyWeighting, record.timeWeighting, record.main.Leq, record.main.LE, record.main.Lmax, record.main.Lmin, band.frequencyHz, record.bandFrequencyWeighting, record.bandTimeWeighting, band.values.Leq, band.values.LE, band.values.Lmax, band.values.Lmin]));
    });
    const csv = '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
    download(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), exportName('대역별.csv'));
  }
  function exportXlsx() {
    if (!state.selectedRecords.length || !window.NoiseWorkbook) return;
    try { const bytes = NoiseWorkbook.build(state.selectedRecords); download(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), exportName('대역별.xlsx')); }
    catch (error) { showError(`엑셀 파일을 만들지 못했습니다. ${error.message || error}`); }
  }
  $('chooseFile').addEventListener('click', () => $('fileInput').click());
  $('fileInput').addEventListener('change', event => { const file = event.target.files[0]; event.target.value = ''; openFile(file); });
  $('demoButton').addEventListener('click', () => { ++loadToken; loadData(window.DEMO_RND || '', '사용법 예제.rnd', true); });
  $('allScope').addEventListener('click', () => setScope('all'));
  $('groupScope').addEventListener('click', () => { if (state.selected.size) setScope('group'); });
  $('selectAll').addEventListener('click', () => { if (state.parsed) { state.selected = new Set(state.parsed.records.map(record => String(record.id))); render(); } });
  $('clearSelection').addEventListener('click', () => { state.selected.clear(); if (state.scope === 'group') state.scope = 'all'; render(); });
  $('recordsList').addEventListener('click', event => { const button = event.target.closest('[data-record-id]'); if (button) setScope('record', button.dataset.recordId); });
  $('recordsList').addEventListener('change', event => { const box = event.target.closest('[data-check-id]'); if (!box) return; box.checked ? state.selected.add(box.dataset.checkId) : state.selected.delete(box.dataset.checkId); if (state.scope === 'group' && !state.selected.size) state.scope = 'all'; render(); });
  [$('spectrumChart'), $('bandSelector'), $('timelineChart')].forEach(element => { element.addEventListener('click', handleGraphAction); element.addEventListener('keydown', handleGraphAction); });
  $('exportCsv').addEventListener('click', exportCsv);
  $('exportXlsx').addEventListener('click', exportXlsx);
  $('helpButton').addEventListener('click', () => { $('helpPanel').open = true; $('helpPanel').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  let dragDepth = 0;
  $('dropzone').addEventListener('dragenter', event => { event.preventDefault(); dragDepth++; $('dropzone').classList.add('dragover'); });
  $('dropzone').addEventListener('dragover', event => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; });
  $('dropzone').addEventListener('dragleave', event => { event.preventDefault(); if (--dragDepth <= 0) { dragDepth = 0; $('dropzone').classList.remove('dragover'); } });
  $('dropzone').addEventListener('drop', event => { event.preventDefault(); dragDepth = 0; $('dropzone').classList.remove('dragover'); openFile(event.dataTransfer.files[0]); });
  window.addEventListener('dragover', event => event.preventDefault());
  window.addEventListener('drop', event => event.preventDefault());
  loadData(window.DEMO_RND || '', '사용법 예제.rnd', true);
})();
