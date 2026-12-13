(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const colors = ['#087f82', '#cf8a4b'];
  const S = { raw: null, stagedName: '', stagedDemo: false, inferred: false, parsed: null, resultName: '', resultDemo: false, applied: null, frequency: null };
  let loadToken = 0;
  let derivedCache = null;
  const finite = x => typeof x === 'number' && Number.isFinite(x);
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const num = (value, digits = 1) => finite(value) ? value.toFixed(digits) : '—';
  const superscript = value => String(value).replace(/[-+0-9]/g, c => ({ '-': '⁻', '+': '⁺', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' }[c]));
  function precise(value) { if (!finite(value)) return '—'; if (value === 0) return '0'; return Math.abs(value) < .001 || Math.abs(value) >= 10000 ? value.toExponential(3) : String(Number(value.toPrecision(5))); }
  function referenceText(value) { if (!finite(value)) return '—'; if (value >= .001 && value < 10000) return `${Number(value.toPrecision(6))} m/s²`; const [mantissa, exponent] = value.toExponential(3).split('e'); return `${Number(mantissa)} × 10${superscript(Number(exponent))} m/s²`; }
  function pointLevel(point) { return !point || point.status === 'missing' ? '—' : point.status === 'zero' ? '−∞' : num(point.level); }
  function showError(message) { $('vError').textContent = message; $('vError').hidden = false; }
  function clearError() { $('vError').hidden = true; $('vError').textContent = ''; }
  function currentStatus() { if (S.parsed) $('vFileStatus').textContent = `${S.parsed.summary.rowCount}행 · ${S.parsed.series.length}개 채널 · ${S.resultDemo ? '실제 측정이 아닌 합성 예제' : '분석 완료'}`; }
  function readReference() {
    const value = $('vReference').value === 'custom' ? Number($('vCustomReference').value) : Number($('vReference').value);
    if (!finite(value) || value <= 0) throw new Error('기준 가속도 a₀는 0보다 큰 유한한 값이어야 합니다.');
    return value;
  }
  function settings() { return { mode: $('vMode').value, unit: $('vUnit').value, measurement: $('vMeasurement').value, reference: readReference(), removeMean: $('vRemoveMean').checked, confirmed: S.inferred || $('vConfirmed').checked }; }
  function updateFields() {
    const time = $('vMode').value === 'time';
    $('vMeasurementField').hidden = time; $('vRemoveMeanField').hidden = !time;
    $('vCustomReferenceField').hidden = $('vReference').value !== 'custom';
    $('vConfirmLabel').textContent = time ? '파일이 선택한 단위의 부호 있는 시간파형 가속도 샘플임을 확인했습니다.' : $('vMeasurement').value === 'peak-sine' ? '각 주파수 값이 선택한 단위의 정현파 피크 가속도임을 확인했습니다.' : '파일 값이 선택한 단위의 주파수별 RMS 가속도임을 확인했습니다.';
    const suffix = $('vUnit').value === 'mm/s²' ? 'mm_s2' : $('vUnit').value === 'g' ? 'g' : 'm_s2';
    $('vFormatText').innerHTML = time ? `time_s,p1_acc_${suffix},p2_acc_${suffix}<br>0,0.012,-0.004<br>0.001,-0.008,0.006` : `frequency_hz,p1_${$('vMeasurement').value === 'peak-sine' ? 'peak' : 'rms'}_${suffix},p2_${$('vMeasurement').value === 'peak-sine' ? 'peak' : 'rms'}_${suffix}<br>10,0.012,0.006<br>20,0.018,0.009`;
  }
  function inferHeader(input) {
    let text;
    try { text = typeof input === 'string' ? input : new TextDecoder('utf-8').decode(input instanceof ArrayBuffer ? new Uint8Array(input) : input); } catch (_) { return null; }
    const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#'));
    if (!lines.length) return null;
    const columns = lines[0].toLowerCase().replace(/"/g, '').split(/[,;\t]/).map(value => value.trim());
    const time = columns[0] === 'time_s';
    if (!time && columns[0] !== 'frequency_hz') return null;
    const matchers = columns.slice(1).map(column => new RegExp(`^[a-z0-9_]+_${time ? '(acc)' : '(rms|peak)'}_(m_s2|mm_s2|g)$`).exec(column));
    if (!matchers.length || matchers.some(match => !match)) return null;
    if (new Set(matchers.map(match => match[1] + match[2])).size !== 1) return null;
    return { mode: time ? 'time' : 'frequency', requiresConfirmation: !time && matchers[0][1] === 'peak', measurement: matchers[0][1] === 'peak' ? 'peak-sine' : 'rms', unit: matchers[0][2] === 'mm_s2' ? 'mm/s²' : matchers[0][2] === 'g' ? 'g' : 'm/s²' };
  }
  function unsupportedHeader(input) {
    let text;
    try { text = typeof input === 'string' ? input : new TextDecoder('utf-8').decode(input instanceof ArrayBuffer ? new Uint8Array(input) : input); } catch (_) { return false; }
    const header = (text.replace(/^\uFEFF/, '').split(/\r?\n/).find(line => line.trim() && !line.trim().startsWith('#')) || '').normalize('NFKC').toLowerCase();
    const normalized = header.replace(/_/g, ' ').replace(/가속도/g, '');
    if (/(?:\bpsd\b|\basd\b|\bdb(?:a|b|c|z)?\b|decibel|데시벨|density|밀도|velocity|speed|displacement|속도|변위|\b(?:gal|mg|ug|µg|ft)\b|peak[ -]*to[ -]*peak|\bptp\b|\bp2p\b|양진폭)/.test(normalized)) return true;
    if (/(?:mm|cm|m)\s*\/\s*s\b(?![2²])|sqrt\s*hz|√\s*hz|\/\s*hz/.test(normalized)) return true;
    const units = Array.from(header.matchAll(/(?:^|[\s([_{,;])([a-zµμ]+)(?:\/s(?:2|²)|_s2)(?=$|[\s)\]_,};])/g));
    return units.some(match => !['m', 'mm'].includes(match[1]));
  }
  function stageData(raw, name, demo) {
    S.raw = raw; S.stagedName = name; S.stagedDemo = demo;
    const inferred = inferHeader(raw);
    S.inferred = Boolean(inferred && !inferred.requiresConfirmation);
    $('vConfirmField').hidden = S.inferred;
    $('vConfirmed').checked = S.inferred;
    if (inferred) {
      $('vMode').value = inferred.mode; $('vUnit').value = inferred.unit; $('vMeasurement').value = inferred.measurement;
      $('vInputAssumptions').textContent = `열 이름에서 ${inferred.mode === 'time' ? '시간파형' : inferred.measurement === 'peak-sine' ? '정현파 피크값' : '주파수별 RMS'} · ${inferred.unit}를 확인했습니다. 기준값은 아래 설정을 따릅니다.`;
      updateFields();
      if (inferred.requiresConfirmation) {
        $('vInputAssumptions').textContent = `선택 파일: ${name}. peak라는 열 이름만으로 파형을 알 수 없습니다. DC 없는 정현파 피크값인지 아래에서 확인해야 √2로 RMS 환산할 수 있습니다.`;
        $('vFileStatus').textContent = `선택 파일 ${name}의 정현파 확인 대기${S.parsed ? ` · 현재 결과는 ${S.resultName}` : ''}`;
      } else analyzeSource();
    } else {
      if (unsupportedHeader(raw)) {
        $('vConfirmField').hidden = true;
        $('vInputAssumptions').textContent = '이 파일에는 지원하지 않는 측정량 또는 단위가 명시되어 있습니다.';
        try { VibrationEngine.parse(raw, { ...settings(), confirmed: true }); showError('이 파일은 지원하는 선형 가속도 RMS 형식이 아닙니다.'); }
        catch (error) { currentStatus(); showError(`${error.message || error}${S.parsed ? ` 현재 결과는 이전에 분석한 ${S.resultName}입니다.` : ''}`); }
        return;
      }
      $('vInputAssumptions').textContent = `선택 파일: ${name}. 열 이름만으로 값의 종류와 단위를 확인하지 못했습니다. 설정을 확인한 뒤 아래 항목에 체크해 주세요.`;
      $('vFileStatus').textContent = `선택 파일 ${name}의 설정 확인 대기${S.parsed ? ` · 현재 결과는 ${S.resultName}` : ''}`;
      updateFields();
    }
  }
  function analyzeSource() {
    try {
      if (!window.VibrationEngine) throw new Error('변환 엔진을 불러오지 못했습니다. 압축을 모두 풀어 같은 폴더에서 다시 열어 주세요.');
      if (S.raw == null) throw new Error('먼저 CSV 파일을 선택해 주세요.');
      const options = settings();
      const parsed = VibrationEngine.parse(S.raw, options);
      S.parsed = parsed; S.applied = options; S.resultName = S.stagedName; S.resultDemo = S.stagedDemo;
      S.frequency = null;
      $('vFileName').textContent = S.resultName; $('vDemoBadge').hidden = !S.resultDemo;
      currentStatus(); clearError(); render(); calculateManual();
    } catch (error) { currentStatus(); showError(`${error.message || error}${S.parsed ? ` 현재 결과는 이전에 분석한 ${S.resultName}입니다.` : ''}`); }
  }
  function updateReference() {
    updateFields();
    try {
      const reference = readReference();
      if (S.parsed) {
        const parsed = VibrationEngine.analyze(S.parsed, { reference, removeMean: $('vRemoveMean').checked });
        S.parsed = parsed; S.applied.reference = reference; S.applied.removeMean = $('vRemoveMean').checked;
        clearError(); render();
      }
      calculateManual();
    } catch (error) { showError(`${error.message || error} 현재 결과에는 이전 기준값을 유지합니다.`); }
  }
  function derived() {
    if (derivedCache && derivedCache.parsed === S.parsed) return derivedCache;
    const parsed = S.parsed;
    const result = { parsed, frequencies: [], frequencyIndex: new Map(), pointMaps: new Map(), peaks: [], comparisons: [], comparisonMap: new Map(), validComparisons: [], largestGap: null };
    if (!parsed || parsed.mode !== 'frequency') return (derivedCache = result);
    const allFrequencies = new Set();
    parsed.series.forEach(series => {
      const map = new Map(); let peak = null;
      series.points.forEach(point => { map.set(point.frequencyHz, point); if (finite(point.frequencyHz)) allFrequencies.add(point.frequencyHz); if (point.status === 'valid' && finite(point.level) && (!peak || point.level > peak.level)) peak = point; });
      result.pointMaps.set(series, map); result.peaks.push(peak);
    });
    result.frequencies = Array.from(allFrequencies).sort((a, b) => a - b);
    result.frequencies.forEach((frequency, index) => result.frequencyIndex.set(frequency, index));
    if (parsed.series.length >= 2) {
      const first = result.pointMaps.get(parsed.series[0]), second = result.pointMaps.get(parsed.series[1]);
      const sharedAxis = Array.from(new Set([...first.keys(), ...second.keys()])).sort((a, b) => a - b);
      result.comparisons = sharedAxis.map(frequencyHz => ({ frequencyHz, first: first.get(frequencyHz), second: second.get(frequencyHz), difference: validDifference(first.get(frequencyHz), second.get(frequencyHz)) }));
      result.comparisons.forEach(row => { result.comparisonMap.set(row.frequencyHz, row); if (finite(row.difference)) { result.validComparisons.push(row); if (!result.largestGap || Math.abs(row.difference) > Math.abs(result.largestGap.difference)) result.largestGap = row; } });
    }
    return (derivedCache = result);
  }
  function frequencies() { return derived().frequencies; }
  function findPoint(series) { const map = derived().pointMaps.get(series); return map && map.get(S.frequency); }

  function channelName(series, index) { return series.name || `P${index + 1}`; }
  function render() {
    const parsed = S.parsed, time = parsed.mode === 'time';
    const reference = S.applied.reference;
    $('vChartEyebrow').textContent = time ? '시간파형 · 주파수 분해 없음' : '주파수별 진동 가속도 레벨';
    $('vChartTitle').textContent = time ? '시간파형과 RMS' : '주파수별 레벨 비교';
    $('vResultSource').textContent = `${S.resultName} · ${parsed.summary.rowCount}행${S.resultDemo ? ' · 합성 예제: P1 진동원 측 / P2 기초 측' : ''}`;
    $('vYAxis').textContent = time ? '가속도 · m/s²' : `진동 레벨 · dB re ${referenceText(reference)}`;
    $('vLegend').innerHTML = parsed.series.map((series, index) => `<span><i style="background:${colors[index % colors.length]}"></i>${esc(channelName(series, index))}</span>`).join('');
    $('vChartFoot').textContent = time ? `가로축: 시간(s) · 세로축: 가속도(m/s²) · ${S.applied.removeMean ? 'RMS 계산에서 평균(DC)을 제거했습니다.' : 'RMS 계산에 평균(DC)을 포함했습니다.'} FFT 분석은 수행하지 않습니다.` : `가로축: 주파수(Hz), 선형 축 · 세로축: dB re ${referenceText(reference)} · ${S.applied.measurement === 'peak-sine' ? '정현파 피크값을 √2로 나누어 RMS로 환산' : '주파수별 RMS 값'}`;
    $('vCursorControls').hidden = time;
    if (!time) {
      const freq = frequencies();
      if (!freq.includes(S.frequency)) {
        const strongest = derived().peaks[0];
        S.frequency = strongest ? strongest.frequencyHz : freq[0];
      }
      $('vFrequency').innerHTML = freq.map(value => `<option value="${value}"${value === S.frequency ? ' selected' : ''}>${value} Hz</option>`).join('');
      $('vFrequencyRange').max = Math.max(0, freq.length - 1); $('vFrequencyRange').value = Math.max(0, freq.indexOf(S.frequency));
    }
    renderChart(); renderLevels(); renderFrequencyDiagnostics(); renderWarnings(); $('vExport').disabled = false;
  }
  function chartRange(values) {
    const valid = values.filter(finite); if (!valid.length) return [0, 10];
    const lo = valid.reduce((min, value) => Math.min(min, value), Infinity), hi = valid.reduce((max, value) => Math.max(max, value), -Infinity);
    const padding = Math.max((hi - lo) * .12, Math.abs(hi) * .015, 1e-10);
    return [lo - padding, hi + padding];
  }
  function niceStep(value) { const magnitude = Math.pow(10, Math.floor(Math.log10(Math.max(value, 1e-12)))); const normalized = value / magnitude; return (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10) * magnitude; }
  function renderChart() {
    const parsed = S.parsed, time = parsed.mode === 'time';
    const W = 900, H = 330, left = 63, right = 19, top = 25, bottom = 43, pw = W - left - right, ph = H - top - bottom;
    const points = parsed.series.flatMap(series => series.points), key = time ? 'timeSeconds' : 'frequencyHz';
    const xs = points.map(point => point[key]).filter(finite);
    if (!xs.length) { $('vChart').innerHTML = '<div class="v-empty">그래프로 표시할 값이 없습니다.</div>'; return; }
    const minX = xs.reduce((min, value) => Math.min(min, value), 0), maxX = xs.reduce((max, value) => Math.max(max, value), -Infinity), spanX = maxX - minX || 1;
    const values = points.map(point => time ? point.acceleration : point.level);
    let [minY, maxY] = chartRange(values);
    const stepY = niceStep((maxY - minY) / 5);
    minY = Math.floor(minY / stepY) * stepY; maxY = Math.ceil(maxY / stepY) * stepY;
    if (maxY <= minY) maxY = minY + stepY;
    const x = value => left + (value - minX) / spanX * pw, y = value => top + (maxY - value) / (maxY - minY) * ph;
    const elements = [];
    for (let value = minY; value <= maxY + stepY * .01; value += stepY) {
      const label = time ? precise(Math.abs(value) < stepY * 1e-7 ? 0 : value) : String(Number(value.toFixed(4)));
      elements.push(`<line class="v-chart-grid" x1="${left}" x2="${W - right}" y1="${y(value)}" y2="${y(value)}"/><text class="v-axis-text" x="${left - 12}" y="${y(value) + 4}" text-anchor="end">${esc(label)}</text>`);
    }
    const stepX = niceStep(spanX / 6);
    for (let value = Math.ceil(minX / stepX) * stepX; value <= maxX + stepX * .001; value += stepX) elements.push(`<text class="v-axis-text" x="${x(value)}" y="${H - 16}" text-anchor="middle">${Number(value.toPrecision(7))}</text>`);
    parsed.series.forEach((series, index) => {
      let path = '', drawing = false;
      series.points.forEach(point => { const value = time ? point.acceleration : point.level; if (!finite(value) || !finite(point[key])) { drawing = false; return; } path += `${drawing ? 'L' : 'M'}${x(point[key]).toFixed(2)},${y(value).toFixed(2)} `; drawing = true; });
      elements.push(`<path class="v-series-line" stroke="${colors[index % colors.length]}" d="${path}"><title>${esc(channelName(series, index))}</title></path>`);
    });
    elements.push('<g id="vMainCursor">');
    if (!time && finite(S.frequency)) {
      const cursorX = x(S.frequency);
      elements.push(`<line class="v-cursor-line" x1="${cursorX}" x2="${cursorX}" y1="${top}" y2="${H - bottom}"/>`);
      parsed.series.forEach((series, index) => { const point = findPoint(series); if (point && finite(point.level)) elements.push(`<circle class="v-point" cx="${cursorX}" cy="${y(point.level)}" r="4.5" fill="${colors[index % colors.length]}"/><text class="v-chart-label" x="${Math.min(cursorX + 9, W - 65)}" y="${y(point.level) + (index ? 15 : -10)}" fill="${colors[index % colors.length]}">${esc(channelName(series, index))} ${num(point.level)}</text>`); });
      elements.push(`<text class="v-chart-label" x="${Math.min(W - 47, Math.max(left + 25, cursorX))}" y="${top - 11}" text-anchor="middle" fill="#688692">${S.frequency} Hz</text>`);
    }
    elements.push('</g>');
    elements.push(`<rect class="v-cross-hit" x="${left}" y="${top}" width="${pw}" height="${ph}"/>`);
    $('vChart').innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${time ? '시간별 가속도 파형. 시간 단위 s, 가속도 단위 m/s².' : `주파수별 진동 가속도 레벨. 가로축 Hz 선형축, 세로축 dB re ${referenceText(S.applied.reference)}.`}">${elements.join('')}</svg>`;
    $('vChart').dataset.minX = minX; $('vChart').dataset.maxX = maxX; $('vChart').dataset.minY = minY; $('vChart').dataset.maxY = maxY;
  }
  function renderLevels() {
    const parsed = S.parsed, time = parsed.mode === 'time';
    const channels = parsed.series.map((series, index) => ({ name: channelName(series, index), point: time ? parsed.summary.channels[index] : findPoint(series), color: colors[index % colors.length] }));
    const cards = channels.map((channel, index) => {
      const point = channel.point;
      return `<article class="v-level channel-${index + 1}"><p>${esc(channel.name)}<span>${time ? '파형 전체 RMS' : `${S.frequency} Hz`}</span></p><div><strong>${pointLevel(point)}</strong><span>dB</span></div><small>${point && finite(point.rms) ? `${precise(point.rms)} m/s² RMS` : point && point.status === 'zero' ? '0 m/s² RMS' : '해당 값 없음'}<br>re ${esc(referenceText(S.applied.reference))}</small></article>`;
    });
    if (channels.length >= 2) {
      const p1 = channels[0].point, p2 = channels[1].point;
      const difference = p1 && p2 && finite(p1.level) && finite(p2.level) ? p1.level - p2.level : null;
      cards.push(`<article class="v-level delta"><p>${esc(channels[0].name)} − ${esc(channels[1].name)}<span>관측 차이</span></p><div><strong>${finite(difference) && difference > 0 ? '+' : ''}${num(difference)}</strong><span>dB</span></div><small>${finite(difference) ? difference < 0 ? `${esc(channels[1].name)}의 레벨이 더 큽니다.` : difference > 0 ? `${esc(channels[0].name)}의 레벨이 더 큽니다.` : '두 값이 같습니다.' : '두 유한한 레벨값이 필요합니다.'}<br>동일 기준값에서 계산한 산술 차이</small></article>`);
    }
    $('vLevelGrid').classList.toggle('single', channels.length === 1); $('vLevelGrid').innerHTML = cards.join('');
  }
  function signed(value) {
    if (!finite(value)) return '—';
    const rounded = Math.abs(value) < .05 ? 0 : value;
    return `${rounded > 0 ? '+' : ''}${num(rounded)}`;
  }
  function validDifference(first, second) {
    if (!first || !second || first.status !== 'valid' || second.status !== 'valid' || !finite(first.level) || !finite(second.level)) return null;
    const difference = first.level - second.level;
    return finite(difference) ? difference : null;
  }
  function comparisonRows() { return derived().comparisons; }
  function renderFrequencyDiagnostics() {
    const section = $('vFrequencyDiagnostics');
    if (!section) return;
    const frequencyMode = S.parsed.mode === 'frequency';
    section.hidden = !frequencyMode;
    if (!frequencyMode) return;
    const cards = S.parsed.series.map((series, index) => {
      const peak = derived().peaks[index];
      return `<button type="button" class="v-peak-card${peak && peak.frequencyHz === S.frequency ? ' selected' : ''}" ${peak ? `data-jump-frequency="${peak.frequencyHz}"` : 'disabled'}><span class="v-peak-label"><i style="background:${colors[index % colors.length]}"></i>${esc(channelName(series, index))} 최대 RMS 주파수</span><strong>${peak ? `${peak.frequencyHz}<small>Hz</small>` : '—'}</strong><span class="v-peak-detail">${peak ? `${num(peak.level)} dB · ${precise(peak.rms)} m/s² RMS` : '유효한 유한 레벨값 없음'}</span><span class="v-peak-action">${peak ? '이 주파수 보기 ↗' : '0·결측값 제외'}</span></button>`;
    });
    const rows = comparisonRows(), valid = derived().validComparisons;
    if (S.parsed.series.length >= 2) {
      const gap = derived().largestGap;
      const firstName = channelName(S.parsed.series[0], 0), secondName = channelName(S.parsed.series[1], 1);
      cards.push(`<button type="button" class="v-peak-card v-gap-card${gap && gap.frequencyHz === S.frequency ? ' selected' : ''}" ${gap ? `data-jump-frequency="${gap.frequencyHz}"` : 'disabled'}><span class="v-peak-label">최대 절대차 · ${esc(firstName)} − ${esc(secondName)}</span><strong>${gap ? signed(gap.difference) : '—'}<small>dB</small></strong><span class="v-peak-detail">${gap ? `${gap.frequencyHz} Hz · ${esc(gap.difference >= 0 ? firstName : secondName)}의 레벨이 큼` : '비교 가능한 유한값 없음'}</span><span class="v-peak-action">${gap ? '이 주파수 보기 ↗' : '두 채널의 같은 주파수만 비교'}</span></button>`);
    }
    $('vPeakCards').innerHTML = cards.join('');
    $('vDifferencePanel').hidden = S.parsed.series.length < 2;
    if (S.parsed.series.length < 2) return;
    const firstName = channelName(S.parsed.series[0], 0), secondName = channelName(S.parsed.series[1], 1);
    $('vDifferenceTitle').textContent = `${firstName} − ${secondName} 관측 차이`;
    const selected = derived().comparisonMap.get(S.frequency);
    $('vDifferenceSelected').textContent = `${S.frequency} Hz · ${selected && finite(selected.difference) ? `${signed(selected.difference)} dB` : '비교값 없음'}`;
    $('vDifferenceCount').textContent = `${valid.length} / ${rows.length}개 주파수 비교`;
    $('vDifferenceFoot').textContent = `가로축: 주파수(Hz), 선형 축 · 세로축: ${firstName} − ${secondName}(dB) · 0·결측값 ${rows.length - valid.length}개 제외`;
    renderDifferenceChart(rows);
  }
  function renderDifferenceChart(rows) {
    const W = 900, H = 226, left = 63, right = 19, top = 23, bottom = 35, pw = W - left - right, ph = H - top - bottom;
    const valid = derived().validComparisons;
    if (!valid.length) { $('vDifferenceChart').innerHTML = '<div class="v-difference-empty">두 채널에 같은 주파수의 유효한 유한 레벨값이 있어야 차이를 표시할 수 있습니다.</div>'; return; }
    const minX = Math.min(0, rows[0].frequencyHz), maxX = rows[rows.length - 1].frequencyHz, spanX = maxX - minX || 1;
    const maximum = valid.reduce((max, row) => Math.max(max, Math.abs(row.difference)), 0);
    const stepY = niceStep(Math.max(1, maximum) / 3), bound = Math.max(stepY, Math.ceil(maximum / stepY) * stepY);
    const x = value => left + (value - minX) / spanX * pw, y = value => top + (bound - value) / (2 * bound) * ph;
    const elements = [`<defs><clipPath id="vGapPositive"><rect x="${left}" y="${top}" width="${pw}" height="${ph / 2}"/></clipPath><clipPath id="vGapNegative"><rect x="${left}" y="${top + ph / 2}" width="${pw}" height="${ph / 2}"/></clipPath></defs>`];
    for (let value = -bound; value <= bound + stepY * .01; value += stepY) elements.push(`<line class="${Math.abs(value) < stepY * 1e-7 ? 'v-difference-zero' : 'v-chart-grid'}" x1="${left}" x2="${W - right}" y1="${y(value)}" y2="${y(value)}"/><text class="v-axis-text" x="${left - 12}" y="${y(value) + 4}" text-anchor="end">${Math.abs(value) < stepY * 1e-7 ? '0' : value > 0 ? '+' + Number(value.toPrecision(4)) : Number(value.toPrecision(4))}</text>`);
    const stepX = niceStep(spanX / 6);
    for (let value = Math.ceil(minX / stepX) * stepX; value <= maxX + stepX * .001; value += stepX) elements.push(`<text class="v-axis-text" x="${x(value)}" y="${H - 12}" text-anchor="middle">${Number(value.toPrecision(7))}</text>`);
    let path = '', drawing = false;
    rows.forEach(row => { if (!finite(row.difference)) { drawing = false; return; } path += `${drawing ? 'L' : 'M'}${x(row.frequencyHz).toFixed(2)},${y(row.difference).toFixed(2)} `; drawing = true; });
    elements.push(`<path class="v-series-line" stroke="${colors[0]}" clip-path="url(#vGapPositive)" d="${path}"/><path class="v-series-line" stroke="${colors[1]}" clip-path="url(#vGapNegative)" d="${path}"/>`);
    valid.forEach(row => elements.push(`<circle cx="${x(row.frequencyHz)}" cy="${y(row.difference)}" r="1.7" fill="${row.difference >= 0 ? colors[0] : colors[1]}"/>`));
    elements.push('<g id="vDifferenceCursor">');
    const selected = derived().comparisonMap.get(S.frequency);
    if (S.frequency >= minX && S.frequency <= maxX) {
      elements.push(`<line class="v-cursor-line" x1="${x(S.frequency)}" x2="${x(S.frequency)}" y1="${top}" y2="${H - bottom}"/>`);
      if (selected && finite(selected.difference)) elements.push(`<circle class="v-point" cx="${x(S.frequency)}" cy="${y(selected.difference)}" r="4.5" fill="${selected.difference >= 0 ? colors[0] : colors[1]}"/>`);
    }
    elements.push('</g>');
    elements.push(`<rect class="v-cross-hit" x="${left}" y="${top}" width="${pw}" height="${ph}"/>`);
    $('vDifferenceChart').innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="주파수별 두 채널의 레벨 차이. 첫 채널에서 둘째 채널을 뺀 값이며, 양수는 첫 채널이 크고 음수는 둘째 채널이 큽니다. 가로축 Hz 선형축, 세로축 차이 dB.">${elements.join('')}</svg>`;
    $('vDifferenceChart').dataset.minX = minX; $('vDifferenceChart').dataset.maxX = maxX; $('vDifferenceChart').dataset.bound = bound;
  }
  function renderWarnings() {
    const warnings = (S.parsed.warnings || []).filter(value => !/^(?:주파수별 점 값은 대역폭|시간 모드는 균일 간격의 순간|DC 없는 정현파의 peak 진폭이라는 확인에 따라)/.test(typeof value === 'string' ? value : value.message || ''));
    $('vWarnings').hidden = !warnings.length;
    $('vWarnings').innerHTML = warnings.length ? `<details><summary>데이터 확인 사항 ${warnings.length}건</summary><ul>${warnings.map(value => `<li>${esc(typeof value === 'string' ? value : value.message || JSON.stringify(value))}</li>`).join('')}</ul></details>` : '';
  }
  function updateCursors() {
    const chart = $('vChart'), minX = Number(chart.dataset.minX), maxX = Number(chart.dataset.maxX), minY = Number(chart.dataset.minY), maxY = Number(chart.dataset.maxY);
    const cx = 63 + (S.frequency - minX) / (maxX - minX || 1) * 818;
    const parts = [`<line class="v-cursor-line" x1="${cx}" x2="${cx}" y1="25" y2="287"/>`];
    S.parsed.series.forEach((series, index) => { const point = findPoint(series); if (point && finite(point.level)) { const cy = 25 + (maxY - point.level) / (maxY - minY) * 262; parts.push(`<circle class="v-point" cx="${cx}" cy="${cy}" r="4.5" fill="${colors[index % colors.length]}"/><text class="v-chart-label" x="${Math.min(cx + 9, 835)}" y="${cy + (index ? 15 : -10)}" fill="${colors[index % colors.length]}">${esc(channelName(series, index))} ${num(point.level)}</text>`); } });
    parts.push(`<text class="v-chart-label" x="${Math.min(853, Math.max(88, cx))}" y="14" text-anchor="middle" fill="#688692">${S.frequency} Hz</text>`);
    const mainCursor = $('vMainCursor'); if (mainCursor) mainCursor.innerHTML = parts.join('');
    const row = derived().comparisonMap.get(S.frequency), gapChart = $('vDifferenceChart'), gapCursor = $('vDifferenceCursor');
    if (gapCursor) {
      const low = Number(gapChart.dataset.minX), high = Number(gapChart.dataset.maxX), bound = Number(gapChart.dataset.bound), dx = 63 + (S.frequency - low) / (high - low || 1) * 818;
      gapCursor.innerHTML = S.frequency < low || S.frequency > high ? '' : `<line class="v-cursor-line" x1="${dx}" x2="${dx}" y1="23" y2="191"/>${row && finite(row.difference) ? `<circle class="v-point" cx="${dx}" cy="${23 + (bound - row.difference) / (2 * bound) * 168}" r="4.5" fill="${row.difference >= 0 ? colors[0] : colors[1]}"/>` : ''}`;
    }
    $('vDifferenceSelected').textContent = `${S.frequency} Hz · ${row && finite(row.difference) ? `${signed(row.difference)} dB` : '비교값 없음'}`;
    $('vPeakCards').querySelectorAll('[data-jump-frequency]').forEach(button => button.classList.toggle('selected', Number(button.dataset.jumpFrequency) === S.frequency));
  }
  function selectFrequency(value) {
    const frequency = Number(value), index = derived().frequencyIndex.get(frequency);
    if (index === undefined) return;
    S.frequency = frequency; $('vFrequency').value = frequency; $('vFrequencyRange').value = index;
    updateCursors(); renderLevels();
  }

  function calculateManual() {
    try {
      if (!window.VibrationEngine) return;
      const text = $('vManualAcceleration').value.trim();
      if (text === '') throw new Error('RMS 가속도를 입력해 주세요.');
      const input = Number(text); if (!finite(input) || input < 0) throw new Error('RMS 가속도는 0 이상의 유한한 값이어야 합니다.');
      const reference = S.applied ? S.applied.reference : readReference();
      const rms = VibrationEngine.convertAcceleration(input, $('vManualUnit').value);
      const result = VibrationEngine.accelerationLevel(rms, reference);
      $('vManualLevel').textContent = pointLevel(result); $('vManualUnitLabel').textContent = 'dB';
      $('vManualNote').textContent = `${precise(rms)} m/s² RMS · re ${referenceText(reference)}${result.status === 'zero' ? ' · 0은 −∞ dB' : ''}`;
    } catch (error) { $('vManualLevel').textContent = '—'; $('vManualNote').textContent = error.message || String(error); }
  }
  function csvCell(value) { if (value == null) return '""'; let text = String(value); if (typeof value !== 'number' && /^[=+\-@\t\r]/.test(text)) text = "'" + text; return `"${text.replace(/"/g, '""')}"`; }
  function exportCsv() {
    if (!S.parsed) return;
    const time = S.parsed.mode === 'time', series = S.parsed.series, paired = series.length >= 2;
    const firstName = paired ? channelName(series[0], 0) : null, secondName = paired ? channelName(series[1], 1) : null;
    const comparisons = new Map(comparisonRows().map(row => [row.frequencyHz, row]));
    const rows = [[time ? 'time_s' : 'frequency_hz', 'channel', 'input_acceleration', 'input_unit', 'acceleration_m_s2', 'rms_m_s2', 'level_db', 'reference_m_s2', 'status', 'measurement', 'waveform_rms_m_s2', 'waveform_level_db', 'comparison_first_channel', 'comparison_second_channel', 'comparison_first_level_db', 'comparison_second_level_db', 'first_minus_second_db', 'comparison_basis', 'comparison_status']];
    series.forEach((channel, index) => channel.points.forEach(point => {
      const summary = S.parsed.summary.channels[index];
      const pair = !paired ? null : time ? { first: S.parsed.summary.channels[0], second: S.parsed.summary.channels[1] } : comparisons.get(point.frequencyHz);
      const difference = pair ? validDifference(pair.first, pair.second) : null;
      rows.push([time ? point.timeSeconds : point.frequencyHz, channelName(channel, index), point.inputAcceleration, S.applied.unit, point.acceleration, point.rms, point.status === 'zero' ? '-Infinity' : point.level, S.applied.reference, point.status, time ? (S.applied.removeMean ? 'time_samples_mean_removed' : 'time_samples_including_mean') : S.applied.measurement, time ? summary.rms : null, time ? summary.status === 'zero' ? '-Infinity' : summary.level : null, firstName, secondName, pair && pair.first ? pair.first.level : null, pair && pair.second ? pair.second.level : null, difference, paired ? time ? 'whole_waveform_rms' : 'same_frequency' : null, !paired ? 'not_applicable' : finite(difference) ? 'valid' : 'zero_or_missing']);
    }));
    const csv = '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = `${S.resultName.replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')}-진동분석.csv`; document.body.appendChild(anchor); anchor.click(); anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function openFile(file) {
    if (!file) return; const token = ++loadToken;
    if (file.size > 30 * 1024 * 1024) { currentStatus(); showError('30MB 이하의 CSV 파일을 선택해 주세요. 현재 결과는 이전 분석입니다.'); return; }
    $('vFileStatus').textContent = `${file.name} 읽는 중…${S.parsed ? ' 현재 결과는 이전 분석입니다.' : ''}`;
    try { const raw = await file.arrayBuffer(); if (token !== loadToken) return; clearError(); stageData(raw, file.name, false); }
    catch (error) { if (token !== loadToken) return; currentStatus(); showError(`파일을 읽지 못했습니다. ${error.message || error}`); }
  }
  function loadDemo() {
    ++loadToken;
    const source = typeof window.VIBRATION_DEMO === 'string' ? window.VIBRATION_DEMO : window.VIBRATION_DEMO && window.VIBRATION_DEMO.spectra;
    if (!source) { showError('예제 데이터를 읽지 못했습니다. vibration-demo.js 파일을 확인해 주세요.'); return; }
    stageData(source, '진동 주파수 합성 예제.csv', true);
  }
  $('vChooseFile').addEventListener('click', () => $('vFileInput').click());
  $('vFileInput').addEventListener('change', event => { const file = event.target.files[0]; event.target.value = ''; openFile(file); });
  $('vDemoButton').addEventListener('click', loadDemo);
  $('vAnalyze').addEventListener('click', analyzeSource);
  ['vMode', 'vUnit', 'vMeasurement'].forEach(id => $(id).addEventListener('change', () => {
    updateFields();
    const inferred = S.raw == null ? null : inferHeader(S.raw);
    S.inferred = Boolean(inferred && !inferred.requiresConfirmation && inferred.mode === $('vMode').value && inferred.unit === $('vUnit').value && inferred.measurement === $('vMeasurement').value);
    $('vConfirmed').checked = S.inferred; $('vConfirmField').hidden = S.inferred;
    if (S.inferred) analyzeSource();
    else $('vInputAssumptions').textContent = '입력 설정이 바뀌었습니다. 선택한 값의 종류와 단위를 확인해 주세요. 정현파 피크 옵션은 DC 없는 정현파임을 확인해야 합니다.';
  }));
  $('vConfirmed').addEventListener('change', () => { if ($('vConfirmed').checked) analyzeSource(); });
  ['vReference', 'vCustomReference', 'vRemoveMean'].forEach(id => $(id).addEventListener('change', updateReference));
  $('vFrequency').addEventListener('change', event => selectFrequency(event.target.value));
  $('vFrequencyRange').addEventListener('input', event => { const values = frequencies(); selectFrequency(values[Number(event.target.value)]); });
  function frequencyAtPointer(event, element) {
    if (!S.parsed || S.parsed.mode !== 'frequency') return null;
    const svg = element.querySelector('svg'); if (!svg) return null;
    const rect = svg.getBoundingClientRect(), coordinate = Math.max(63, Math.min(881, (event.clientX - rect.left) / rect.width * 900));
    const value = Number(element.dataset.minX) + (coordinate - 63) / 818 * (Number(element.dataset.maxX) - Number(element.dataset.minX));
    const values = frequencies();
    let low = 0, high = values.length - 1;
    while (low < high) { const middle = Math.floor((low + high) / 2); if (values[middle] < value) low = middle + 1; else high = middle; }
    return low > 0 && Math.abs(values[low - 1] - value) <= Math.abs(values[low] - value) ? values[low - 1] : values[low];
  }
  [$('vChart'), $('vDifferenceChart')].filter(Boolean).forEach(element => {
    element.addEventListener('pointermove', event => { if (event.pointerType === 'touch') return; const frequency = frequencyAtPointer(event, element); if (finite(frequency) && frequency !== S.frequency) selectFrequency(frequency); });
    element.addEventListener('click', event => { const frequency = frequencyAtPointer(event, element); if (finite(frequency)) selectFrequency(frequency); });
  });
  $('vPeakCards').addEventListener('click', event => { const button = event.target.closest('[data-jump-frequency]'); if (button) selectFrequency(button.dataset.jumpFrequency); });
  $('vManualCalculate').addEventListener('click', calculateManual);
  $('vManualUnit').addEventListener('change', calculateManual);
  $('vExport').addEventListener('click', exportCsv);
  let dragDepth = 0;
  $('vDropzone').addEventListener('dragenter', event => { event.preventDefault(); dragDepth++; $('vDropzone').classList.add('dragover'); });
  $('vDropzone').addEventListener('dragover', event => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; });
  $('vDropzone').addEventListener('dragleave', event => { event.preventDefault(); if (--dragDepth <= 0) { dragDepth = 0; $('vDropzone').classList.remove('dragover'); } });
  $('vDropzone').addEventListener('drop', event => { event.preventDefault(); dragDepth = 0; $('vDropzone').classList.remove('dragover'); openFile(event.dataTransfer.files[0]); });
  window.addEventListener('dragover', event => event.preventDefault()); window.addEventListener('drop', event => event.preventDefault());
  updateFields(); loadDemo();
})();
