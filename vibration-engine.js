(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VibrationEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const G = 9.80665;
  const absent = value => value === null || value === undefined || (typeof value === 'string' && value.trim() === '');
  const norm = value => String(value).normalize('NFKC').toLowerCase().replace(/[−–]/g, '-');
  const compact = value => norm(value).replace(/[\s()[\]{}_^·*]/g, '');
  const number = (value, label) => {
    if (absent(value) || typeof value === 'boolean' || typeof value === 'object') throw new Error(`${label || '값'}에는 유한한 숫자가 필요합니다.`);
    const text = String(value).trim();
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text) || !Number.isFinite(Number(text))) throw new Error(`${label || '값'}에는 유한한 숫자가 필요합니다. 소수점은 점(.)을 사용해 주세요.`);
    return Number(text);
  };
  function normalizeUnit(unit) {
    const text = compact(unit);
    if (['m/s2', 'ms2', 'ms-2', 'm/s/s', 'm/sec2'].includes(text)) return 'm/s²';
    if (['mm/s2', 'mms2', 'mms-2', 'mm/s/s', 'mm/sec2'].includes(text)) return 'mm/s²';
    if (text === 'g') return 'g';
    throw new Error('지원하는 가속도 단위는 m/s², mm/s², g입니다. dB·속도·변위·PSD 자료를 가속도 RMS로 해석하지 않습니다.');
  }
  function convertAcceleration(value, unit) {
    const input = number(value, '가속도'), canonical = normalizeUnit(unit);
    const converted = input * (canonical === 'g' ? G : canonical === 'mm/s²' ? .001 : 1);
    if (!Number.isFinite(converted)) throw new Error('SI 단위로 환산한 가속도가 계산 가능한 범위를 벗어납니다.');
    return converted;
  }
  function validReference(reference) {
    const value = number(reference, '기준 가속도');
    if (!(value > 0)) throw new Error('기준 가속도는 m/s² 단위의 유한한 양수여야 합니다.');
    return value;
  }
  function accelerationLevel(rms, reference) {
    reference = validReference(reference);
    if (absent(rms)) return { rms: null, reference, level: null, status: 'missing' };
    rms = number(rms, 'RMS 가속도');
    if (rms < 0) throw new Error('RMS 가속도는 음수가 될 수 없습니다. 순간 시계열 값은 시간 모드에서 입력해 주세요.');
    if (rms === 0) return { rms: 0, reference, level: null, status: 'zero' };
    return { rms, reference, level: 20 * (Math.log10(rms) - Math.log10(reference)), status: 'valid' };
  }

  function decode(input) {
    if (typeof input === 'string') return { text: input.replace(/^\uFEFF/, ''), encoding: '문자열' };
    let bytes;
    if (input instanceof ArrayBuffer) bytes = new Uint8Array(input);
    else if (ArrayBuffer.isView(input)) bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    else throw new Error('텍스트 또는 파일 바이트를 선택해 주세요.');
    if (!bytes.length) throw new Error('파일이 비어 있습니다.');
    let encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le' : bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : 'utf-8';
    if (encoding === 'utf-8' && bytes.length > 8 && bytes[1] === 0 && bytes[3] === 0) encoding = 'utf-16le';
    if (encoding === 'utf-8' && bytes.length > 8 && bytes[0] === 0 && bytes[2] === 0) encoding = 'utf-16be';
    try { return { text: new TextDecoder(encoding, { fatal: true }).decode(bytes).replace(/^\uFEFF/, ''), encoding }; }
    catch (_) {
      if (encoding !== 'utf-8') throw new Error('UTF-16 텍스트를 읽지 못했습니다. UTF-8 텍스트로 다시 저장해 주세요.');
      try { return { text: new TextDecoder('euc-kr', { fatal: true }).decode(bytes), encoding: 'euc-kr' }; }
      catch (_) { throw new Error('텍스트 인코딩을 읽을 수 없습니다. 바이너리 계측기 파일은 텍스트 표로 내보내 주세요.'); }
    }
  }
  function outsideCount(line, delimiter) {
    let quoted = false, count = 0;
    for (let i = 0; i < line.length; i++) {
      if (line[i] === '"') { if (quoted && line[i + 1] === '"') i++; else quoted = !quoted; }
      else if (!quoted && line[i] === delimiter) count++;
    }
    return count;
  }
  function table(text) {
    if (text.includes('\0')) throw new Error('바이너리 파일은 지원하지 않습니다. CSV/TXT 등 텍스트 표로 내보내 주세요.');
    const head = text.split(/\r\n|\n|\r/).find(line => line.trim() && !/^\s*(?:#|\/\/)/.test(line));
    if (!head) throw new Error('헤더와 데이터 행이 필요합니다.');
    const counts = [',', '\t', ';'].map(delimiter => ({ delimiter, count: outsideCount(head, delimiter) })).sort((a, b) => b.count - a.count);
    const delimiter = counts[0].count > 0 ? counts[0].delimiter : 'whitespace';
    const rows = []; let row = [], cell = '', quoted = false, closed = false, present = false;
    function endCell(force) { if (force || present || cell.length) row.push(cell.trim()); cell = ''; present = false; closed = false; }
    function endRow() {
      endCell(delimiter !== 'whitespace');
      if (row.some(value => value !== '') && !/^(?:#|\/\/)/.test(row[0])) rows.push(row);
      row = [];
    }
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else { quoted = false; closed = true; } }
        else cell += c;
      } else if (c === '"') {
        if (cell.trim() || closed) throw new Error('텍스트 표의 따옴표 형식이 올바르지 않습니다.');
        cell = ''; present = true; quoted = true;
      } else if (c === '\r' || c === '\n') {
        endRow(); if (c === '\r' && text[i + 1] === '\n') i++;
      } else if (delimiter === 'whitespace' ? /[ \t]/.test(c) : c === delimiter) endCell(delimiter !== 'whitespace');
      else {
        if (closed && !/\s/.test(c)) throw new Error('닫힌 따옴표 뒤에는 구분자만 올 수 있습니다.');
        if (!closed) { cell += c; present = true; }
      }
    }
    if (quoted) throw new Error('텍스트 표에 닫히지 않은 따옴표가 있습니다.');
    endRow();
    if (rows.length < 2) throw new Error('헤더와 한 개 이상의 데이터 행이 필요합니다.');
    const headers = rows.shift();
    while (headers.length && headers[headers.length - 1] === '') headers.pop();
    const width = headers.length;
    if (width < 2 || headers.some(value => !value)) throw new Error('주파수/시간 열과 이름이 있는 가속도 채널 열이 필요합니다. 공백 구분 헤더는 frequency_hz P1_rms_m_s2처럼 공백 없는 이름을 사용해 주세요.');
    if (new Set(headers.map(value => norm(value).trim())).size !== width) throw new Error('중복된 열 이름이 있습니다.');
    rows.forEach((values, i) => {
      while (values.length > width && values[values.length - 1] === '') values.pop();
      if (values.length !== width) throw new Error(`${i + 2}행의 열 수가 헤더와 다릅니다. 누락값은 빈 CSV 셀 또는 -.-로 표시해 주세요.`);
    });
    return { headers, rows, delimiter };
  }
  function axisInfo(header) {
    const h = compact(header);
    if (/^(?:frequency|freq|f|주파수)(?:hz)?$/.test(h) || h === 'hz') return { mode: 'frequency', factor: 1, unit: 'Hz' };
    if (/^(?:frequency|freq|f|주파수)khz$/.test(h) || h === 'khz') return { mode: 'frequency', factor: 1000, unit: 'kHz' };
    if (/^(?:time|t|시간)(?:s|sec|seconds)?$/.test(h)) return { mode: 'time', factor: 1, unit: 's' };
    if (/^(?:time|t|시간)(?:ms|msec|milliseconds)$/.test(h)) return { mode: 'time', factor: .001, unit: 'ms' };
    return null;
  }
  function headerUnit(header) {
    const h = norm(header).replace(/\^/g, '').replace(/\s*\/\s*/g, '/');
    const units = [];
    // Match complete unit tokens, so cm/s2 and µm/s2 cannot fall through as m/s2.
    const acceleration = /(?:^|[\s([_{,;])([a-zµμ]+(?:\/s2|_s2|[·\s]?s-2|\/s\/s))(?=$|[\s)\]_,};])/g;
    let match;
    while ((match = acceleration.exec(h))) units.push(normalizeUnit(match[1]));
    const gravity = /(?:^|[\s([_{,;])((?:m|u|µ|μ)?g)(?=$|[\s)\]_,};])/g;
    while ((match = gravity.exec(h))) units.push(normalizeUnit(match[1]));
    const distinct = Array.from(new Set(units));
    if (distinct.length > 1) throw new Error('한 채널 헤더에 서로 다른 가속도 단위가 적혀 있습니다.');
    if (distinct.length) return distinct[0];
    return null;
  }
  function inspectHeader(header, mode, measurement) {
    const h = norm(header).replace(/_/g, ' ');
    if (/(?:\bpsd\b|\basd\b|spectral.?density|density|밀도|√\s*hz|sqrt\s*\(?\s*hz|\/\s*hz|hz\s*[-^]\s*1|(?:^|[\s([])(?:m|mm)\s*\^?2\s*\/\s*s\s*\^?4(?:$|[\s)\]])|(?:^|[\s([])g\s*\^?2(?:$|[\s)\]]))/i.test(h)) throw new Error('PSD/ASD 또는 제곱 가속도는 주파수별 RMS 가속도가 아닙니다. 대역폭과 적분 조건 없이 dB로 바꾸지 않습니다.');
    if (/\bdb(?:a|b|c|z)?\b|db\s*\(|decibel|데시벨/.test(h)) throw new Error('이미 dB인 데이터는 가속도 RMS로 다시 변환할 수 없습니다. 원래의 선형 가속도 값을 사용해 주세요.');
    if (/peak[\s_-]*to[\s_-]*peak|p(?:k)?[\s_-]*[-][\s_-]*p(?:k)?|\b(?:pk|peak)[\s_-]+(?:pk|peak)\b|\b(?:ptp|p2p|pp|peak2peak)\b|피크.?투.?피크|양진폭/.test(h)) throw new Error('peak-to-peak는 peak 진폭과 다릅니다. 이 도구의 정현파 peak 옵션으로 해석할 수 없습니다.');
    if (/velocity|displacement|속도|변위|\b(?:gal|mg|ug|µg|ft)\b/.test(h.replace(/가속도/g, ''))) throw new Error('가속도 이외의 측정량 또는 지원하지 않는 단위입니다. 가속도 m/s², mm/s², g로 명확히 내보내 주세요.');
    const knownUnit = headerUnit(header);
    if (!knownUnit && /(?:mm|cm|m)\s*\/\s*s\b/.test(h)) throw new Error('m/s·mm/s 속도 데이터는 m/s² 가속도가 아닙니다.');
    const isRms = /rms|실효/.test(h), isPeak = /peak|\bpk\b|피크/.test(h);
    if (mode === 'time' && (isRms || isPeak)) throw new Error('시간 모드는 순간 가속도 샘플용입니다. RMS/peak 요약값을 원시 시계열로 해석하지 않습니다.');
    if (mode === 'frequency' && measurement === 'rms' && isPeak) throw new Error('헤더는 peak 진폭입니다. RMS 값인지 확인하거나 DC 없는 정현파 peak 옵션을 명시해 주세요.');
    if (mode === 'frequency' && measurement === 'peak-sine' && isRms) throw new Error('헤더는 RMS입니다. 이미 실효값인 자료를 √2로 다시 나누지 않습니다.');
    return knownUnit;
  }
  function cellValue(text, context) {
    if (absent(text) || /^[-.\s]+$/.test(String(text)) || /^(?:n\/?a|null|missing)$/i.test(String(text).trim())) return null;
    return number(text, context);
  }
  function displayName(header) {
    const result = String(header).replace(/\s*[([]\s*(?:m\s*\/\s*s(?:\^?2|²)|mm\s*\/\s*s(?:\^?2|²)|g)\s*[)\]]/ig, '')
      .replace(/[_\s]+(?:rms|acc|acceleration|peak|m_s2|mm_s2|g)(?=$|[_\s])/ig, ' ').trim().replace(/[_\s]+/g, ' ');
    return /^p\d+$/i.test(result) ? result.toUpperCase() : result || header;
  }

  function timeSampling(rows) {
    if (rows.length < 2) throw new Error('시간 모드에는 시간 간격을 확인할 수 있는 2개 이상의 샘플이 필요합니다.');
    const times = rows.map(row => row.timeSeconds);
    for (let i = 1; i < times.length; i++) if (!(times[i] > times[i - 1])) throw new Error('시간은 원본 순서에서 엄격히 증가해야 합니다. 중복·역순 시간을 정렬해서 고치지 않습니다.');
    const step = (times[times.length - 1] - times[0]) / (times.length - 1);
    const tolerance = Math.max(1e-12, Math.abs(step) * 1e-5);
    let maxDeviation = 0;
    for (let i = 1; i < times.length; i++) maxDeviation = Math.max(maxDeviation, Math.abs(times[i] - times[i - 1] - step));
    if (!(step > 0) || !Number.isFinite(step) || maxDeviation > tolerance) throw new Error('시간 샘플 간격이 균일하지 않습니다. 비균일 자료를 단순 샘플 평균 RMS로 계산하지 않습니다. 균일 샘플로 내보내 주세요.');
    return { sampleIntervalSeconds: step, sampleRateHz: 1 / step, samplingToleranceSeconds: tolerance, maxIntervalDeviationSeconds: maxDeviation,
      durationSeconds: times[times.length - 1] - times[0], sampleCount: times.length, nominalSampleSpanSeconds: times.length * step, regularSampling: true };
  }
  function stableRms(values) {
    let scale = 0;
    values.forEach(value => { scale = Math.max(scale, Math.abs(value)); });
    if (scale === 0) return 0;
    return scale * Math.sqrt(values.reduce((total, value) => total + Math.pow(value / scale, 2), 0) / values.length);
  }
  function stableMean(values) {
    let scale = 0;
    values.forEach(value => { scale = Math.max(scale, Math.abs(value)); });
    return scale === 0 ? 0 : scale * (values.reduce((total, value) => total + value / scale, 0) / values.length);
  }
  function analyze(parsed, options) {
    options = options || {};
    if (!parsed || !Array.isArray(parsed.series) || !parsed.metadata) throw new Error('파싱한 진동 자료가 필요합니다.');
    const reference = validReference(options.reference === undefined ? parsed.metadata.reference : options.reference);
    const removeMean = options.removeMean === undefined ? !!parsed.metadata.removeMean : !!options.removeMean;
    const warnings = (parsed.warnings || []).filter(message => !message.startsWith('평균 제거:'));
    const series = parsed.series.map(channel => {
      if (parsed.mode === 'frequency') {
        const points = channel.points.map(point => {
          const converted = accelerationLevel(point.rms, reference);
          return Object.assign({}, point, { level: converted.level, status: converted.status });
        });
        const missingCount = points.filter(point => point.status === 'missing').length;
        return Object.assign({}, channel, { points, summary: { name: channel.name, rms: null, level: null, status: 'not-integrated', sampleCount: points.length - missingCount,
          missingCount, mean: null, peakAbs: null, acRms: null, dcRemoved: false } });
      }
      const points = channel.points.map(point => Object.assign({}, point));
      const values = points.map(point => point.acceleration), missingCount = values.filter(absent).length;
      const usable = values.filter(value => !absent(value));
      if (missingCount) return Object.assign({}, channel, { points, summary: { name: channel.name, rms: null, level: null, status: 'missing', sampleCount: usable.length,
        missingCount, mean: null, peakAbs: null, acRms: null, dcRemoved: removeMean } });
      const mean = stableMean(usable), centered = usable.map(value => value - mean);
      if (centered.some(value => !Number.isFinite(value))) throw new Error('평균 제거 후 값이 수치 범위를 벗어났습니다. 입력 크기를 확인해 주세요.');
      const acRms = stableRms(centered), rms = removeMean ? acRms : stableRms(usable), converted = accelerationLevel(rms, reference);
      let peakAbs = 0; usable.forEach(value => { peakAbs = Math.max(peakAbs, Math.abs(value)); });
      return Object.assign({}, channel, { points, summary: { name: channel.name, rms, level: converted.level, status: converted.status,
        sampleCount: usable.length, missingCount: 0, mean, peakAbs, acRms, dcRemoved: removeMean } });
    });
    if (parsed.mode === 'time' && removeMean) warnings.push('평균 제거: 각 채널의 평균(DC)을 뺀 후 분모 N의 RMS를 계산했습니다. 주파수 가중·필터 처리는 하지 않았습니다.');
    if (parsed.mode === 'time' && series.some(channel => channel.summary.missingCount)) warnings.push('시계열에 빠진 샘플이 있는 채널은 총 RMS와 dB를 제시하지 않습니다. 누락을 0으로 채우지 않습니다.');
    const metadata = Object.assign({}, parsed.metadata, { reference, removeMean, timeRmsIncludesDC: parsed.mode === 'time' && !removeMean });
    const summary = { channelCount: series.length, rowCount: parsed.rows.length, reference,
      durationSeconds: metadata.durationSeconds === undefined ? null : metadata.durationSeconds,
      sampleIntervalSeconds: metadata.sampleIntervalSeconds === undefined ? null : metadata.sampleIntervalSeconds,
      sampleRateHz: metadata.sampleRateHz === undefined ? null : metadata.sampleRateHz,
      channels: series.map(channel => channel.summary) };
    return Object.assign({}, parsed, { series, metadata, summary, warnings: Array.from(new Set(warnings)) });
  }

  function parse(input, options) {
    options = options || {};
    const mode = options.mode || 'frequency', measurement = options.measurement || 'rms';
    if (!['frequency', 'time'].includes(mode)) throw new Error('frequency 또는 time 모드를 선택해 주세요.');
    if (!['rms', 'peak-sine'].includes(measurement)) throw new Error('RMS 또는 DC 없는 정현파 peak 진폭을 명시해 주세요.');
    if (mode === 'frequency' && options.confirmed !== true) throw new Error('입력이 주파수별 RMS인지 확인해 주세요. peak 옵션은 DC 없는 정현파 진폭(peak-to-peak 아님)이라는 확인이 필요합니다.');
    const decoded = decode(input), data = table(decoded.text), axes = data.headers.map(axisInfo);
    const axisIndices = axes.map((axis, i) => axis ? i : -1).filter(i => i >= 0);
    if (axisIndices.length !== 1) throw new Error('주파수 또는 시간 축 열이 정확히 하나 필요합니다. frequency_hz 또는 time_s 헤더를 사용해 주세요.');
    const axisIndex = axisIndices[0], axis = axes[axisIndex];
    if (axis.mode !== mode) throw new Error('파일의 주파수/시간 축과 선택한 모드가 다릅니다. 입력 형식을 바꿔 해석하지 않습니다.');
    const channelIndices = data.headers.map((_, i) => i).filter(i => i !== axisIndex);
    const declaredUnits = channelIndices.map(i => inspectHeader(data.headers[i], mode, measurement));
    const distinctUnits = Array.from(new Set(declaredUnits.filter(Boolean)));
    if (distinctUnits.length > 1) throw new Error('채널 헤더의 단위가 서로 다릅니다. 같은 가속도 단위로 맞춰 내보내 주세요.');
    const requestedUnit = options.unit === undefined ? null : normalizeUnit(options.unit);
    if (requestedUnit && distinctUnits.length && requestedUnit !== distinctUnits[0]) throw new Error('헤더에 적힌 가속도 단위와 선택한 단위가 다릅니다. 단위를 확인해 주세요.');
    const unit = requestedUnit || distinctUnits[0];
    if (!unit) throw new Error('가속도 단위가 불명확합니다. 헤더에 단위를 적거나 m/s²·mm/s²·g 중 실제 입력 단위를 선택해 주세요.');
    const warnings = [];
    if (declaredUnits.some(value => value === null)) warnings.push(`일부 채널 헤더에 단위가 없어 사용자가 확인한 ${unit} 단위를 적용했습니다.`);
    if (mode === 'frequency') {
      warnings.push('주파수별 점 값은 대역폭·직교성·중첩 여부가 확인되지 않아 합쳐 총 RMS로 만들지 않습니다. 주파수 가중도 적용하지 않습니다.');
      if (measurement === 'peak-sine') warnings.push('DC 없는 정현파의 peak 진폭이라는 확인에 따라 √2로 나눠 RMS로 환산했습니다. 일반 파형이나 peak-to-peak에는 적용할 수 없습니다.');
    } else warnings.push('시간 모드는 균일 간격의 순간 가속도 샘플에서 채널별 전체 비가중 RMS를 계산합니다. 기본값은 DC 포함이며 FFT·주파수별 스펙트럼·법적 진동레벨을 추정하지 않습니다.');
    const series = channelIndices.map(index => ({ id: data.headers[index], name: displayName(data.headers[index]), header: data.headers[index], points: [] }));
    const seenNames = new Set();
    series.forEach(channel => { if (seenNames.has(channel.name)) channel.name = channel.header; seenNames.add(channel.name); });
    const seenFrequency = new Set();
    const rows = data.rows.map((values, i) => {
      const coordinate = number(values[axisIndex], `${i + 2}행 ${mode === 'frequency' ? '주파수' : '시간'}`) * axis.factor;
      if (!Number.isFinite(coordinate)) throw new Error('축 단위 환산값이 수치 범위를 벗어납니다.');
      if (mode === 'frequency' && !(coordinate > 0)) throw new Error('주파수는 0 Hz를 제외한 양수여야 합니다. DC(0 Hz)는 이 주파수 그래프에서 지원하지 않습니다.');
      if (mode === 'frequency' && seenFrequency.has(coordinate)) throw new Error(`${coordinate} Hz가 중복됩니다. 주파수별 한 행만 넣어 주세요.`);
      seenFrequency.add(coordinate);
      const row = mode === 'frequency' ? { frequencyHz: coordinate, values: [] } : { timeSeconds: coordinate, values: [] };
      channelIndices.forEach((index, j) => {
        const raw = cellValue(values[index], `${i + 2}행 ${data.headers[index]}`);
        if (mode === 'frequency' && raw !== null && raw < 0) throw new Error('주파수별 RMS/peak 진폭은 음수가 될 수 없습니다. signed 순간 가속도는 시간 모드를 사용해 주세요.');
        const acceleration = raw === null ? null : convertAcceleration(raw, unit);
        const point = Object.assign({}, mode === 'frequency' ? { frequencyHz: coordinate } : { timeSeconds: coordinate }, { inputAcceleration: raw, acceleration, status: raw === null ? 'missing' : 'valid' });
        if (mode === 'frequency') point.rms = acceleration === null ? null : measurement === 'peak-sine' ? acceleration / Math.SQRT2 : acceleration;
        series[j].points.push(point); row.values.push(acceleration);
      });
      return row;
    });
    const sampling = mode === 'time' ? timeSampling(rows) : {};
    if (mode === 'frequency' && rows.some((row, i) => i > 0 && row.frequencyHz < rows[i - 1].frequencyHz)) {
      rows.sort((a, b) => a.frequencyHz - b.frequencyHz);
      series.forEach(channel => channel.points.sort((a, b) => a.frequencyHz - b.frequencyHz));
      warnings.push('표시를 위해 주파수를 오름차순으로 정렬했습니다. 시간 샘플은 정렬하지 않습니다.');
    }
    const reference = validReference(options.reference === undefined ? 1e-6 : options.reference);
    const metadata = Object.assign({ inputUnit: unit, unit: 'm/s²', mode, measurement: mode === 'time' ? 'instantaneous' : measurement,
      confirmed: mode === 'frequency' ? true : null, reference, referenceUnit: 'm/s²', removeMean: !!options.removeMean,
      axis: mode, inputAxisUnit: axis.unit, axisUnit: mode === 'frequency' ? 'Hz' : 's', delimiter: data.delimiter, encoding: decoded.encoding,
      frequencyWeighting: 'none', legalAssessment: false, timeRmsIncludesDC: mode === 'time' && !options.removeMean }, sampling);
    return analyze({ mode, series, rows, warnings, metadata }, options);
  }
  return { parse, analyze, accelerationLevel, accelerationToLevel: accelerationLevel, convertAcceleration, normalizeUnit, decode,
    formula: 'L = 20 log10(aRMS / aRef), 기준 가속도와 RMS는 모두 m/s²', standardGravity: G };
});
