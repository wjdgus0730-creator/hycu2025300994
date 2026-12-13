(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NoiseEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const METRICS = ['Leq', 'LE', 'Lmax', 'Lmin', 'LN1', 'LN2', 'LN3', 'LN4', 'LN5'];
  const metricName = value => METRICS.find(name => name.toLowerCase() === value.trim().toLowerCase());
  const missing = value => value === null || value === undefined || (typeof value === 'string' && value.trim() === '');
  const unique = values => Array.from(new Set(values));
  const clean = value => String(value === undefined ? '' : value).trim();
  const sum = values => values.reduce((a, b) => a + b, 0);

  function finiteNumber(value, label) {
    if (missing(value) || (typeof value !== 'number' && typeof value !== 'string')) throw new Error(`${label || '값'}에 유한한 숫자가 필요합니다.`);
    const text = typeof value === 'string' ? value.trim() : String(value);
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) throw new Error(`${label || '값'}에 유한한 숫자가 필요합니다.`);
    const result = Number(text);
    if (!Number.isFinite(result)) throw new Error(`${label || '값'}이 계산 가능한 범위를 벗어났습니다.`);
    return result;
  }

  function dbSum(levels) {
    if (!Array.isArray(levels)) throw new Error('데시벨 값 배열이 필요합니다.');
    const valid = levels.filter(value => !missing(value)).map(value => finiteNumber(value, '데시벨'));
    if (!valid.length) return null;
    const peak = Math.max(...valid);
    return peak + 10 * Math.log10(sum(valid.map(value => Math.pow(10, (value - peak) / 10))));
  }

  function energyAverage(levels, weights) {
    if (!Array.isArray(levels) || (weights !== undefined && (!Array.isArray(weights) || weights.length !== levels.length))) throw new Error('레벨과 같은 길이의 시간 가중치 배열이 필요합니다.');
    const selected = [];
    levels.forEach((value, i) => {
      if (missing(value)) return;
      const level = finiteNumber(value, '데시벨'), weight = weights === undefined ? 1 : finiteNumber(weights[i], '시간 가중치');
      if (!(weight > 0)) throw new Error('시간 가중치는 0보다 커야 합니다.');
      selected.push({ level, weight });
    });
    if (!selected.length) return null;
    const peak = Math.max(...selected.map(item => item.level));
    const largestWeight = Math.max(...selected.map(item => item.weight));
    const denominator = sum(selected.map(item => item.weight / largestWeight));
    const numerator = sum(selected.map(item => item.weight / largestWeight * Math.pow(10, (item.level - peak) / 10)));
    return peak + 10 * Math.log10(numerator / denominator);
  }

  function backgroundCorrection(total, background) {
    total = finiteNumber(total, '합성 소음'), background = finiteNumber(background, '배경 소음');
    const deltaDb = total - background;
    if (deltaDb <= 3) return { total, background, deltaDb, corrected: null, status: 'insufficient', reason: '합성 소음과 배경 소음의 차이가 3 dB 이하입니다. 배경 분리의 불확실성이 커 보정값을 제시하지 않습니다.' };
    const corrected = total + 10 / Math.LN10 * Math.log(-Math.expm1(-deltaDb * Math.LN10 / 10));
    return { total, background, deltaDb, corrected, status: deltaDb >= 10 ? 'small-background' : 'caution',
      reason: (deltaDb >= 10 ? '배경 소음의 에너지 기여가 비교적 작습니다. 정확한 에너지 차로 계산했습니다.' : '배경 소음 영향이 있어 보정값의 불확실성에 유의해야 합니다.') + ' 같은 주파수 가중, 독립적인 소음원, 대표성 있는 배경 측정 조건을 전제로 하며 적합성 판정을 대신하지 않습니다.' };
  }

  function decode(input) {
    if (typeof input === 'string') return { text: input.replace(/^\uFEFF/, ''), encoding: '문자열' };
    let bytes;
    if (input instanceof ArrayBuffer) bytes = new Uint8Array(input);
    else if (ArrayBuffer.isView(input)) bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    else throw new Error('RND 텍스트 또는 파일 바이트가 필요합니다.');
    if (!bytes.length) throw new Error('파일이 비어 있습니다.');
    let encoding = 'utf-8';
    if (bytes[0] === 0xFF && bytes[1] === 0xFE) encoding = 'utf-16le';
    else if (bytes[0] === 0xFE && bytes[1] === 0xFF) encoding = 'utf-16be';
    else if (bytes.length > 10) {
      const head = Array.from(bytes.slice(0, 200));
      const oddZeros = head.filter((v, i) => i % 2 === 1 && v === 0).length;
      const evenZeros = head.filter((v, i) => i % 2 === 0 && v === 0).length;
      if (oddZeros > head.length * 0.25 && evenZeros < 2) encoding = 'utf-16le';
      else if (evenZeros > head.length * 0.25 && oddZeros < 2) encoding = 'utf-16be';
    }
    let text;
    try { text = new TextDecoder(encoding, { fatal: true }).decode(bytes); }
    catch (_) {
      if (encoding !== 'utf-8') throw new Error('문자 인코딩을 읽을 수 없습니다. UTF-8 CSV로 저장한 뒤 다시 시도해 주세요.');
      try { encoding = 'euc-kr'; text = new TextDecoder(encoding, { fatal: true }).decode(bytes); }
      catch (_) { throw new Error('UTF-8·UTF-16·한국어 CP949 계열 텍스트로 읽을 수 없습니다. 바이너리 RND는 지원하지 않습니다.'); }
    }
    return { text: text.replace(/^\uFEFF/, ''), encoding };
  }

  function parseCSV(text) {
    const rows = []; let row = [], cell = '', quoted = false, closed = false, line = 1, rowLine = 1;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"') {
          if (text[i + 1] === '"') { cell += '"'; i++; }
          else { quoted = false; closed = true; }
        } else { cell += c; if (c === '\n') line++; }
      } else if (c === '"') {
        if (cell.trim() || closed) throw new Error(`${line}행 CSV 따옴표 형식이 올바르지 않습니다.`);
        cell = ''; quoted = true;
      } else if (c === ',' || c === '\n' || c === '\r') {
        row.push(cell.trim()); cell = ''; closed = false;
        if (c !== ',') {
          if (row.some(value => value !== '')) rows.push({ cells: row, line: rowLine });
          row = [];
          if (c === '\r' && text[i + 1] === '\n') i++;
          line++; rowLine = line;
        }
      } else {
        if (closed && !/\s/.test(c)) throw new Error(`${line}행 닫힌 따옴표 뒤에 잘못된 문자가 있습니다.`);
        if (!closed) cell += c;
      }
    }
    if (quoted) throw new Error('CSV에 닫히지 않은 따옴표가 있습니다.');
    row.push(cell.trim());
    if (row.some(value => value !== '')) rows.push({ cells: row, line: rowLine });
    return rows;
  }

  function duration(text) {
    const match = /^(?:(\d+)\s*d\s*)?(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/i.exec(clean(text));
    if (!match || +match[3] >= 60 || +match[4] >= 60 || (match[1] !== undefined && +match[2] >= 24)) throw new Error(`측정 시간 '${text}'을 일·시:분:초 형식으로 읽을 수 없습니다.`);
    const seconds = (+match[1] || 0) * 86400 + +match[2] * 3600 + +match[3] * 60 + +match[4];
    if (!(seconds > 0) || !Number.isFinite(seconds)) throw new Error('측정 시간은 유한한 0초 초과 값이어야 합니다.');
    return seconds;
  }

  function startTime(text) {
    const match = /^(\d{4})[\/-](\d{2})[\/-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?$/.exec(clean(text));
    if (!match || +match[4] > 23 || +match[5] > 59 || +match[6] > 59) throw new Error(`시작 시각 '${text}'을 읽을 수 없습니다. 시간대 없는 YYYY/MM/DD HH:MM:SS 형식이 필요합니다.`);
    const iso = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}` + (match[7] ? '.' + match[7] : '');
    const ms = Date.parse(iso + 'Z');
    if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== iso.slice(0, 10)) throw new Error(`시작 시각 '${text}'에 실제로 존재하지 않는 날짜가 있습니다.`);
    return { start: iso, startWallMs: ms };
  }

  function frequency(label) {
    const match = /^(\d+(?:\.\d+)?)\s*(k?hz)$/i.exec(clean(label));
    if (!match) return null;
    const hz = Number(match[1]) * (match[2].toLowerCase() === 'khz' ? 1000 : 1);
    return Number.isFinite(hz) && hz > 0 ? hz : null;
  }

  function level(value, context, warnings) {
    const text = clean(value);
    if (!text || /^[-.\s]+$/.test(text) || /^(?:n\/?a|nan|null|missing)$/i.test(text)) return null;
    if (/^(?:over|under|overload|underload)$/i.test(text)) { warnings.push(`${context}: '${text}'을 결측으로 처리했습니다.`); return null; }
    return finiteNumber(text, context);
  }
  function flagged(value) { return !!value && !/^(?:[-.\s]+|off|none|no|false|0)$/i.test(value); }

  function buildRecord(block) {
    const settings = block.settings, get = name => settings[name] === undefined ? '' : settings[name];
    if (!block.header || !block.rows.Leq) throw new Error(`Address ${block.address}: Main 헤더와 Leq 통계행이 필요합니다.`);
    const warnings = [], durationSeconds = duration(get('Measurement Time')), start = startTime(get('Start Time'));
    const endWallMs = start.startWallMs + durationSeconds * 1000;
    if (!Number.isFinite(endWallMs) || !Number.isFinite(new Date(endWallMs).getTime())) throw new Error(`Address ${block.address}: 측정 종료 시각이 날짜 계산 범위를 벗어납니다.`);
    const header = block.header, mainIndex = header.findIndex(value => value.toLowerCase() === 'main'), subIndex = header.findIndex(value => value.toLowerCase() === 'sub');
    if (mainIndex < 0) throw new Error(`Address ${block.address}: Main 열이 없습니다.`);
    if (header.filter(value => value.toLowerCase() === 'main').length !== 1 || header.filter(value => value.toLowerCase() === 'sub').length > 1) throw new Error(`Address ${block.address}: Main 또는 Sub 열이 중복됩니다.`);
    const requiredColumns = header.reduce((last, value, index) => value ? index + 1 : last, 0);
    const main = {}, sub = {}, bands = [];
    const frequencies = new Set();
    header.forEach((label, index) => {
      const frequencyHz = frequency(label);
      if (frequencyHz === null) return;
      if (frequencies.has(frequencyHz)) throw new Error(`Address ${block.address}: 주파수 밴드 ${label}가 중복됩니다.`);
      frequencies.add(frequencyHz); bands.push({ frequencyHz, label, index, values: {} });
    });
    for (const metric of METRICS) {
      const values = block.rows[metric];
      if (values) {
        if (values.length < requiredColumns) throw new Error(`Address ${block.address}: ${metric} 통계행의 열 수가 헤더보다 부족합니다. 빈 값도 쉼표 또는 -.-로 표시해 주세요.`);
        const extra = values.slice(header.length).filter(Boolean);
        if (extra.length) throw new Error(`Address ${block.address}: ${metric} 통계행에 헤더보다 많은 값이 있습니다.`);
      }
      main[metric] = values ? level(values[mainIndex], `Address ${block.address} Main ${metric}`, warnings) : null;
      sub[metric] = values && subIndex >= 0 ? level(values[subIndex], `Address ${block.address} Sub ${metric}`, warnings) : null;
      bands.forEach(band => { band.values[metric] = values ? level(values[band.index], `Address ${block.address} ${band.label} ${metric}`, warnings) : null; });
    }
    bands.sort((a, b) => a.frequencyHz - b.frequencyHz);
    bands.forEach(band => delete band.index);
    const percentiles = Array.from({ length: 5 }, (_, i) => {
      const raw = get('Percentile ' + (i + 1));
      const percent = raw ? finiteNumber(raw, `Address ${block.address} 초과율`) : null;
      if (percent !== null && (percent < 0 || percent > 100)) throw new Error(`Address ${block.address}: 초과율은 0~100% 범위여야 합니다.`);
      return { index: i + 1, percent, metric: 'LN' + (i + 1), value: main['LN' + (i + 1)] };
    });
    const calculatedSEL = main.Leq === null ? null : main.Leq + 10 * Math.log10(durationSeconds);
    const selResidualDb = calculatedSEL !== null && main.LE !== null ? main.LE - calculatedSEL : null;
    const selConsistent = selResidualDb === null ? null : Math.abs(selResidualDb) <= 0.2;
    if (selConsistent === false) warnings.push(`Address ${block.address}: LE와 Leq+10log10(측정초)의 차이가 0.2 dB를 넘습니다. 원본 설정과 내보내기 값을 확인해 주세요.`);
    if (main.Leq === null) warnings.push(`Address ${block.address}: Main Leq가 없어 에너지 평균에서 제외합니다.`);
    if (main.Leq !== null && ((main.Lmax !== null && main.Lmax + .11 < main.Leq) || (main.Lmin !== null && main.Lmin - .11 > main.Leq))) warnings.push(`Address ${block.address}: Leq·Lmax·Lmin의 순서를 원본에서 확인해 주세요.`);
    const flags = { over: get('Over'), under: get('Under'), pause: get('Pause') };
    if (Object.values(flags).some(flagged)) warnings.push(`Address ${block.address}: Over·Under·Pause 표시가 있습니다. 계측기 원본을 확인해 주세요.`);
    percentiles.forEach(item => { if (item.value !== null && item.percent === null) warnings.push(`Address ${block.address}: ${item.metric}의 초과율 설정이 없어 L5 등의 이름으로 추정하지 않습니다.`); });
    return Object.assign({ id: String(block.address), address: String(block.address), startTime: get('Start Time'), measurementTime: get('Measurement Time'), durationSeconds,
      end: new Date(endWallMs).toISOString().replace(/Z$/, ''), endWallMs,
      frequencyWeighting: get('Frequency Weighting').toUpperCase() || null, timeWeighting: get('Time Weighting').toUpperCase() || null,
      bandFrequencyWeighting: get('Frequency Weighting (Band)').toUpperCase() || null, bandTimeWeighting: get('Time Weighting (Band)').toUpperCase() || null,
      octaveMode: get('Octave Mode') || null, main, sub, bands, percentiles, settings, flags, warnings,
      checks: { calculatedSEL, selResidualDb, selConsistent, bandSumLeq: dbSum(bands.map(band => band.values.Leq)) }
    }, start);
  }

  function parse(input) {
    const decoded = decode(input), text = decoded.text;
    if (text.includes('\0')) throw new Error('텍스트에 NUL 문자가 있습니다. 바이너리 RND 또는 지원하지 않는 인코딩일 수 있습니다.');
    const rows = parseCSV(text), blocks = [], globalSettings = Object.create(null); let block = null, csvMarker = false;
    const addresses = new Set();
    rows.forEach(row => {
      const cells = row.cells, name = clean(cells[0]);
      if (name.toLowerCase() === 'csv' && cells.length === 1) { csvMarker = true; return; }
      if (name.toLowerCase() === 'address') {
        if (!clean(cells[1])) throw new Error(`${row.line}행 Address가 비어 있습니다.`);
        const address = clean(cells[1]);
        if (addresses.has(address)) throw new Error(`${row.line}행 Address ${address}가 중복됩니다. 서로 다른 파일의 동일 번호를 임의 결합하지 않습니다.`);
        addresses.add(address); block = { address, settings: Object.create(null), rows: Object.create(null), header: null }; blocks.push(block); return;
      }
      if (!block) {
        if (csvMarker && name && cells.length >= 2) { globalSettings[name] = cells.slice(1).join(',').trim(); return; }
        throw new Error(`${row.line}행: Address 반복 블록이 있는 텍스트 CSV 형식 RND가 아닙니다. 다른 바이너리 RND 형식은 지원하지 않습니다.`);
      }
      if (!name && cells.some(value => value.toLowerCase() === 'main')) {
        if (block.header) throw new Error(`Address ${block.address}: 측정 헤더가 중복됩니다.`);
        block.header = cells; return;
      }
      const metric = metricName(name);
      if (metric) {
        if (block.rows[metric]) throw new Error(`Address ${block.address}: ${metric} 통계행이 중복됩니다.`);
        block.rows[metric] = cells; return;
      }
      if (!name) return;
      if (Object.hasOwn(block.settings, name) && block.settings[name] !== clean(cells[1])) throw new Error(`Address ${block.address}: ${name} 설정이 서로 다르게 중복됩니다.`);
      block.settings[name] = cells.slice(1).join(',').trim();
    });
    if (!blocks.length) throw new Error('지원하는 Address 측정 블록을 찾지 못했습니다. 계측기에서 텍스트 CSV로 내보낸 RND가 필요합니다.');
    const records = blocks.map(buildRecord);
    const warnings = ['이 파일은 각 측정 구간의 통계 요약입니다. 연속 원시 파형이나 시간별 샘플을 복원하지 않습니다.', '시작 시각에 시간대 정보가 없습니다. 파일의 표시 시각을 유지하며 한국 시간이나 UTC로 변환하지 않습니다.'];
    records.forEach(record => warnings.push(...record.warnings));
    if (records.some(record => record.percentiles.some(item => item.value !== null))) warnings.push('LN은 설정된 초과율의 레벨입니다. 여러 구간의 LN을 평균하거나 합쳐 전체 백분위수로 만들 수 없습니다.');
    return { records, measurements: records, warnings: unique(warnings), metadata: { encoding: decoded.encoding, format: 'CSV Address 반복 블록 RND', timezone: 'unspecified', rawTimeSeries: false, sourceRecordCount: records.length, settings: globalSettings } };
  }

  function rangeCoverage(records) {
    const intervals = records.map(record => [record.startWallMs, record.endWallMs]).filter(pair => Number.isFinite(pair[0]) && Number.isFinite(pair[1])).sort((a, b) => a[0] - b[0]);
    if (!intervals.length) return { gapSeconds: null, intervalOverlapCount: 0, elapsedSeconds: null };
    let end = intervals[0][1], gap = 0, overlaps = 0;
    intervals.slice(1).forEach(pair => { if (pair[0] < end) overlaps++; else gap += pair[0] - end; end = Math.max(end, pair[1]); });
    return { gapSeconds: gap / 1000, intervalOverlapCount: overlaps, elapsedSeconds: (end - intervals[0][0]) / 1000 };
  }

  function analyze(parsed, options) {
    options = options || {};
    const all = Array.isArray(parsed) ? parsed : parsed && parsed.records;
    if (!Array.isArray(all)) throw new Error('파싱한 측정 기록이 필요합니다.');
    let records = all;
    if (options.ids !== undefined) {
      if (!Array.isArray(options.ids)) throw new Error('선택 구간 ID는 배열이어야 합니다.');
      const ids = new Set(options.ids.map(String));
      if (Array.from(ids).some(id => !all.some(record => record.id === id))) throw new Error('선택한 구간 ID가 측정 자료에 없습니다.');
      records = all.filter(record => ids.has(record.id));
    }
    const warnings = Array.isArray(parsed.warnings) ? parsed.warnings.slice() : [];
    const valid = records.filter(record => record.main.Leq !== null && record.durationSeconds > 0);
    const totalDurationSeconds = sum(records.map(record => record.durationSeconds));
    const validDurationSeconds = sum(valid.map(record => record.durationSeconds));
    const weights = unique(records.map(record => record.frequencyWeighting)), times = unique(records.map(record => record.timeWeighting));
    const bandWeights = unique(records.map(record => record.bandFrequencyWeighting)), bandTimes = unique(records.map(record => record.bandTimeWeighting)), modes = unique(records.map(record => record.octaveMode));
    const weightingCompatible = records.length > 0 && weights.length === 1 && times.length === 1 && !!weights[0] && !!times[0];
    const spectrumCompatible = records.length > 0 && bandWeights.length === 1 && bandTimes.length === 1 && modes.length === 1 && !!bandWeights[0] && !!bandTimes[0] && !!modes[0];
    if (records.length && !weightingCompatible) warnings.push('주파수·시간 가중 설정이 서로 다르거나 빠져 있어 Main 통합값을 계산하지 않습니다.');
    if (records.length && !spectrumCompatible) warnings.push('밴드 가중 또는 옥타브 설정이 서로 다르거나 빠져 있어 밴드 통합값을 계산하지 않습니다.');
    const leq = weightingCompatible ? energyAverage(valid.map(record => record.main.Leq), valid.map(record => record.durationSeconds)) : null;
    const sel = leq !== null && validDurationSeconds > 0 ? leq + 10 * Math.log10(validDurationSeconds) : null;
    const metricExtreme = (metric, type) => {
      const values = records.map(record => record.main[metric]).filter(value => value !== null);
      return weightingCompatible && values.length ? (type === 'max' ? Math.max(...values) : Math.min(...values)) : null;
    };
    const frequencies = unique(records.flatMap(record => record.bands.map(band => band.frequencyHz))).sort((a, b) => a - b);
    const spectrum = frequencies.map(frequencyHz => {
      const pairs = records.map(record => ({ record, band: record.bands.find(band => band.frequencyHz === frequencyHz) })).filter(pair => pair.band);
      const usable = pairs.filter(pair => pair.band.values.Leq !== null);
      const durationSeconds = sum(usable.map(pair => pair.record.durationSeconds));
      const Leq = spectrumCompatible ? energyAverage(usable.map(pair => pair.band.values.Leq), usable.map(pair => pair.record.durationSeconds)) : null;
      const extreme = (metric, type) => {
        const values = pairs.map(pair => pair.band.values[metric]).filter(value => value !== null);
        return spectrumCompatible && values.length ? (type === 'max' ? Math.max(...values) : Math.min(...values)) : null;
      };
      return { frequencyHz, label: pairs[0].band.label, Leq, LE: Leq !== null ? Leq + 10 * Math.log10(durationSeconds) : null,
        Lmax: extreme('Lmax', 'max'), Lmin: extreme('Lmin', 'min'), validCount: usable.length, durationSeconds,
        completeCoverage: usable.length === records.length, frequencyWeighting: bandWeights.length === 1 ? bandWeights[0] : null,
        timeWeighting: bandTimes.length === 1 ? bandTimes[0] : null };
    });
    const coverage = rangeCoverage(records);
    if (coverage.gapSeconds > 0) warnings.push('측정 사이에 기록되지 않은 시간이 있습니다. 통합 Leq와 LE는 선택한 측정 구간만 대표하며 전체 경과 시간의 소음이 아닙니다.');
    if (coverage.intervalOverlapCount) warnings.push('표시 시각이 겹치는 구간이 있습니다. 통합값은 선택 구간의 에너지 가중 요약이며 연속 노출량으로 해석하지 마세요.');
    if (valid.length !== records.length) warnings.push('Main Leq가 없는 구간은 에너지 평균과 해당 유효 시간에서 제외했습니다. 결측을 0 dB로 넣지 않습니다.');
    const missingBandCells = spectrum.reduce((count, band) => count + records.length - band.validCount, 0);
    if (missingBandCells) warnings.push('일부 밴드 Leq가 없습니다. 주파수마다 유효 구간 수와 시간이 다를 수 있습니다.');
    return { count: records.length, totalDurationSeconds, validDurationSeconds, leq, sel,
      maxLevel: metricExtreme('Lmax', 'max'), minLevel: metricExtreme('Lmin', 'min'),
      minLeq: metricExtreme('Leq', 'min'), maxLeq: metricExtreme('Leq', 'max'), weightingCompatible, spectrumCompatible,
      frequencyWeighting: weights.length === 1 ? weights[0] : null, timeWeighting: times.length === 1 ? times[0] : null,
      bandFrequencyWeighting: bandWeights.length === 1 ? bandWeights[0] : null, bandTimeWeighting: bandTimes.length === 1 ? bandTimes[0] : null,
      series: records.map(record => ({ id: record.id, address: record.address, start: record.start, startTime: record.startTime, durationSeconds: record.durationSeconds, Leq: record.main.Leq, LE: record.main.LE, Lmax: record.main.Lmax, Lmin: record.main.Lmin })),
      spectrum, warnings: unique(warnings), coverage,
      quality: { validLeqCount: valid.length, missingLeqCount: records.length - valid.length, missingBandCells,
        flaggedRecords: records.filter(record => Object.values(record.flags).some(flagged)).length,
        selCheckedCount: records.filter(record => record.checks.selConsistent !== null).length,
        selMismatchCount: records.filter(record => record.checks.selConsistent === false).length,
        intervalOverlapCount: coverage.intervalOverlapCount, gapSeconds: coverage.gapSeconds },
      formula: 'Leq = 10 log10(Σ Ti·10^(Li/10) / Σ Ti), LE = Leq + 10 log10(유효 측정초 / 1초)',
      scope: '선택한 측정 구간의 요약. 측정 사이 공백·전체 일일 노출·미측정 주파수를 추정하지 않습니다.' };
  }

  return { parse, parseRND: parse, decode, analyze, dbSum, energyAverage, backgroundCorrection, parseDuration: duration };
});
