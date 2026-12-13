'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const V = require('../vibration-engine.js');

function near(actual, expected, tolerance = 1e-9) {
  assert.equal(typeof actual, 'number');
  assert.ok(Number.isFinite(actual));
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} differs from ${expected}`);
}
const frequencyCSV = [
  'frequency_hz,p1_rms_m_s2,p2_rms_m_s2',
  '10,0.001,0.0001',
  '20,0.002,0.004',
  '40,0.00001,0.00002',
].join('\r\n');
const options = { mode: 'frequency', unit: 'm/s²', measurement: 'rms', confirmed: true, reference: 1e-6 };
const signedTimeCSV = ['time_s,p1_acc_m_s2,p2_acc_m_s2', '0,1,1', '0.25,-1,3', '0.50,1,1', '0.75,-1,3'].join('\n');

test('acceleration level uses amplitude 20 log10, not energy 10 log10', () => {
  near(V.accelerationLevel(1e-6, 1e-6).level, 0);
  near(V.accelerationLevel(1e-5, 1e-6).level, 20);
  near(V.accelerationLevel(2e-6, 1e-6).level, 6.020599913279624);
  near(V.accelerationLevel(1e-7, 1e-6).level, -20);
});

test('zero is an explicit logarithmic singularity and missing stays missing', () => {
  const zero = V.accelerationLevel(0, 1e-6);
  assert.equal(zero.status, 'zero');
  assert.equal(zero.rms, 0);
  assert.equal(zero.level, null);
  assert.equal(V.accelerationLevel(null, 1e-6).status, 'missing');
  assert.equal(V.accelerationLevel(undefined, 1e-6).level, null);
});

test('frequency RMS and reference acceleration must be physically valid', () => {
  assert.throws(() => V.accelerationLevel(-1, 1e-6));
  assert.throws(() => V.accelerationLevel(NaN, 1e-6));
  assert.throws(() => V.accelerationLevel(Infinity, 1e-6));
  for (const reference of [0, -1, NaN, Infinity]) assert.throws(() => V.accelerationLevel(1, reference));
});

test('unit conversion consistently produces SI acceleration', () => {
  for (const unit of ['m/s²', 'm/s2', 'm_s2']) near(V.convertAcceleration(1, unit), 1);
  for (const unit of ['mm/s²', 'mm/s2', 'mm_s2']) near(V.convertAcceleration(1000, unit), 1);
  near(V.convertAcceleration(1, 'g'), 9.80665);
  assert.throws(() => V.convertAcceleration(1, 'mm/s'));
  assert.throws(() => V.convertAcceleration(1, 'dB'));
});

test('frequency RMS points retain separate P1/P2 channels and their axis', () => {
  const parsed = V.parse(frequencyCSV, options);
  assert.equal(parsed.mode, 'frequency');
  assert.equal(parsed.series.length, 2);
  assert.equal(parsed.summary.rowCount, 3);
  assert.deepEqual(parsed.series[0].points.map(point => point.frequencyHz), [10, 20, 40]);
  near(parsed.series[0].points[0].rms, 0.001);
  near(parsed.series[0].points[0].level, 60);
  near(parsed.series[1].points[0].level, 40);
  assert.equal(parsed.summary.channels[0].status, 'not-integrated');
  assert.equal(parsed.summary.channels[0].rms, null);
});

test('selected amplitude units are converted before calculating frequency levels', () => {
  const mm = V.parse('frequency_hz,P1\n10,1000', { ...options, unit: 'mm/s²', reference: 1 });
  near(mm.series[0].points[0].rms, 1);
  near(mm.series[0].points[0].level, 0);
  const gravity = V.parse('frequency_hz,P1\n10,1', { ...options, unit: 'g', reference: 9.80665 });
  near(gravity.series[0].points[0].rms, 9.80665);
  near(gravity.series[0].points[0].level, 0);
});

test('switching reference shifts all levels while preserving P1 minus P2', () => {
  const original = V.parse(frequencyCSV, { ...options, reference: 1e-5 });
  const lower = V.analyze(original, { reference: 1e-6 });
  const legacy = V.analyze(original, { reference: 1 });
  for (let channel = 0; channel < 2; channel++) {
    for (let index = 0; index < 3; index++) {
      near(lower.series[channel].points[index].level - original.series[channel].points[index].level, 20);
      near(lower.series[channel].points[index].level - legacy.series[channel].points[index].level, 120);
      near(lower.series[channel].points[index].rms, original.series[channel].points[index].rms);
    }
  }
  for (let index = 0; index < 3; index++) {
    const difference = parsed => parsed.series[0].points[index].level - parsed.series[1].points[index].level;
    near(difference(original), difference(lower));
    near(difference(original), difference(legacy));
  }
  near(lower.series[0].points[0].level - lower.series[1].points[0].level, 20);
  near(lower.series[0].points[1].level - lower.series[1].points[1].level, -6.020599913279624);
});

test('frequency zero stays zero after a reference change', () => {
  const parsed = V.parse('frequency_hz,p1_rms_m_s2\n10,0\n20,0.001', options);
  const revised = V.analyze(parsed, { reference: 1e-5 });
  for (const result of [parsed, revised]) {
    assert.equal(result.series[0].points[0].status, 'zero');
    assert.equal(result.series[0].points[0].level, null);
    assert.equal(result.series[0].points[0].rms, 0);
  }
});

test('frequency RMS must be explicitly confirmed; negative amplitudes are rejected', () => {
  assert.throws(() => V.parse(frequencyCSV, { ...options, confirmed: false }));
  assert.throws(() => V.parse(frequencyCSV.replace('10,0.001,0.0001', '10,-0.001,0.0001'), options));
});

test('sine peak is converted to RMS only under the explicit peak-sine mode', () => {
  const text = `frequency_hz,P1\n10,${Math.SQRT2}`;
  const rms = V.parse(text, { ...options, reference: 1 });
  const peak = V.parse(text, { ...options, measurement: 'peak-sine', reference: 1 });
  near(rms.series[0].points[0].rms, Math.SQRT2);
  near(peak.series[0].points[0].rms, 1);
  near(peak.series[0].points[0].level, 0);
});

test('time samples may be signed and use root mean square over samples', () => {
  const parsed = V.parse(signedTimeCSV, { mode: 'time', unit: 'm/s²', reference: 1 });
  assert.equal(parsed.mode, 'time');
  near(parsed.summary.sampleIntervalSeconds, 0.25);
  near(parsed.summary.sampleRateHz, 4);
  near(parsed.summary.channels[0].rms, 1);
  near(parsed.summary.channels[0].level, 0);
  near(parsed.summary.channels[1].rms, Math.sqrt(5));
  near(parsed.summary.channels[1].level, 6.989700043360188);
  assert.equal(parsed.summary.channels[0].sampleCount, 4);
});

test('optional mean removal is explicit and changes the time RMS definition', () => {
  const parsed = V.parse(signedTimeCSV, { mode: 'time', unit: 'm/s²', reference: 1, removeMean: false });
  const ac = V.analyze(parsed, { removeMean: true });
  near(parsed.summary.channels[1].rms, Math.sqrt(5));
  near(ac.summary.channels[1].mean, 2);
  near(ac.summary.channels[1].rms, 1);
  near(ac.summary.channels[1].level, 0);
  assert.equal(ac.summary.channels[1].dcRemoved, true);
});

test('irregular time samples and mismatched mode/unit do not produce plausible levels', () => {
  assert.throws(() => V.parse(signedTimeCSV.replace('0.50,1,1', '0.55,1,1'), { mode: 'time', unit: 'm/s²', reference: 1e-6 }));
  assert.throws(() => V.parse(signedTimeCSV, options));
  assert.throws(() => V.parse(frequencyCSV, { ...options, unit: 'g' }));
  assert.throws(() => V.parse('frequency_hz,P1_dB\n10,60\n20,62', options));
  assert.throws(() => V.parse('frequency_hz,P1_PSD_m2_s4_Hz\n10,0.01\n20,0.02', options));
});

test('UTF-8 file bytes produce the same frequency levels as text', () => {
  const text = V.parse(frequencyCSV, options);
  const bytes = V.parse(new TextEncoder().encode('\ufeff' + frequencyCSV), options);
  near(bytes.series[0].points[0].level, text.series[0].points[0].level);
});

test('built-in vibration data exactly matches the downloadable public sample', () => {
  const root = path.resolve(__dirname, '..');
  const context = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'vibration-demo.js'), 'utf8'), context);
  assert.equal(context.window.VIBRATION_DEMO, fs.readFileSync(path.join(root, 'sample/vibration-frequency.csv'), 'utf8'));
});

test('frequency demonstration matches the independent Python amplitude-level check', () => {
  const text = fs.readFileSync(path.resolve(__dirname, '../sample/vibration-frequency.csv'), 'utf8');
  const parsed = V.parse(text, options);
  assert.equal(parsed.summary.rowCount, 60);
  const peaks = parsed.series.map(channel => channel.points.reduce((best, point) => point.rms > best.rms ? point : best));
  assert.equal(peaks[0].frequencyHz, 55);
  near(peaks[0].rms, 0.054527055367, 1e-12);
  near(peaks[0].level, 94.73224090096066);
  assert.equal(peaks[1].frequencyHz, 95);
  near(peaks[1].rms, 0.024851997955, 1e-12);
  near(peaks[1].level, 87.90722618408451);
});

test('time demonstration matches independent Python full-record RMS', () => {
  const text = fs.readFileSync(path.resolve(__dirname, '../sample/vibration-time.csv'), 'utf8');
  const parsed = V.parse(text, { mode: 'time', unit: 'm/s²', reference: 1e-6 });
  assert.equal(parsed.summary.rowCount, 2048);
  near(parsed.summary.sampleRateHz, 1024);
  near(parsed.summary.channels[0].rms, 0.07492917543467738, 1e-12);
  near(parsed.summary.channels[0].level, 97.49301906777946);
  near(parsed.summary.channels[1].rms, 0.031883906425465715, 1e-12);
  near(parsed.summary.channels[1].level, 90.07143051739823);
});
