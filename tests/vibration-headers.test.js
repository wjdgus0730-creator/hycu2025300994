'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const V = require('../vibration-engine.js');
const options = { mode: 'frequency', unit: 'm/s²', measurement: 'rms', confirmed: true, reference: 1 };

test('일반적인 한국어 가속도 헤더는 속도 데이터로 오인하지 않는다', () => {
  const result = V.parse('주파수(Hz),P1 가속도 RMS(m/s²),P2 가속도 RMS(m/s²)\n10,1,0.1\n20,2,0.2', options);
  assert.equal(result.series.length, 2);
  assert.equal(result.series[0].points[0].level, 0);
  assert.equal(result.series[1].points[0].level, -20);
});

test('cm/s²와 마이크로미터 단위는 m/s²의 부분문자열로 인식하지 않는다', () => {
  for (const unit of ['cm/s²', 'cm/s2', 'µm/s²', 'μm/s²', 'um/s2', 'ft/s2', 'mg']) {
    assert.throws(() => V.parse(`frequency_hz,P1 RMS(${unit})\n10,1`, options), /단위|가속도/);
  }
});

test('지원하는 가속도 단위는 정확한 토큰으로 인식하고 환산한다', () => {
  const mm = V.parse('frequency_hz,P1 가속도 RMS(mm/s²)\n10,1000', { ...options, unit: 'mm/s²' });
  assert.equal(mm.series[0].points[0].rms, 1);
  const g = V.parse('frequency_hz,P1 RMS(g)\n10,1', { ...options, unit: 'g' });
  assert.equal(g.series[0].points[0].rms, 9.80665);
  const underlined = V.parse('frequency_hz,p1_rms_m_s2\n10,1', options);
  assert.equal(underlined.series[0].points[0].rms, 1);
});

test('dB·dBA·dB(A)·dBC 등 기존 레벨을 선형 RMS로 다시 해석하지 않는다', () => {
  for (const header of ['P1_dB', 'P1_dBA', 'P1 dB(A)', 'P1 [dBC]', 'P1 dB(Z)']) {
    assert.throws(() => V.parse(`frequency_hz,${header}\n10,60`, options), /이미 dB/);
  }
});

test('한국어 속도와 변위 헤더는 가속도 단위 선택으로 덮어쓰지 않는다', () => {
  for (const header of ['P1 속도 RMS(mm/s)', 'P1 변위 RMS(mm)', 'P1 velocity RMS(m/s)']) {
    assert.throws(() => V.parse(`frequency_hz,${header}\n10,1`, options), /가속도 이외|속도/);
  }
});

test('제곱 가속도와 peak-to-peak 약어도 선형 RMS 또는 정현파 peak로 오인하지 않는다', () => {
  for (const header of ['P1 (m²/s⁴)', 'P1 (g²)', 'P1_pk_pk', 'P1_pp']) {
    assert.throws(() => V.parse(`frequency_hz,${header}\n10,1`, { ...options, measurement: 'peak-sine' }), /제곱 가속도|peak-to-peak/);
  }
});

test('구분자가 다른 명시적 텍스트 표를 같은 값으로 파싱한다', () => {
  for (const delimiter of [';', '\t', ' ']) {
    const text = ['frequency_hz', 'p1_rms_m_s2', 'p2_rms_m_s2'].join(delimiter) + '\n' + ['10', '1', '0.1'].join(delimiter);
    const result = V.parse(text, options);
    assert.equal(result.series[0].points[0].level, 0);
    assert.equal(result.series[1].points[0].level, -20);
  }
});

test('평균 제거 선택을 바꾸면 DC 포함 여부 메타데이터도 함께 바뀐다', () => {
  const result = V.parse('time_s,P1 가속도(m/s²)\n0,1\n1,3', { mode: 'time', unit: 'm/s²', reference: 1 });
  assert.equal(result.metadata.timeRmsIncludesDC, true);
  assert.equal(V.analyze(result, { removeMean: true }).metadata.timeRmsIncludesDC, false);
});
