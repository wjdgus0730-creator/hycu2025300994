'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const E = require('../engine.js');

const near = (actual, expected, tolerance = 1e-8) => {
  assert.equal(typeof actual, 'number');
  assert.ok(Number.isFinite(actual), 'result must be finite');
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`);
};

// Invented tiny instrument export; no field measurement is a committed fixture.
function block({ address = '7001', start = '2035/01/01 00:00:00', duration = '00d 00:00:01.0', leq = 40, low = 30, middle = 45, high = 45, weight = 'A', bandWeight = 'A', max = 55 } = {}) {
  return [
    `Address,${address}`, `Start Time,${start}`, `Measurement Time,${duration}`,
    `Frequency Weighting,${weight}`, 'Time Weighting,F', ',Sub,Main,63 Hz,1 kHz,2 kHz,',
    `Leq,  -.-, ${leq}, ${low}, ${middle}, ${high},`,
    `LE,  -.-, ${(Number(leq) + 10 * Math.log10(duration.endsWith('03.0') ? 3 : 1)).toFixed(1)}, -.-, -.-, -.-,`,
    `Lmax,  -.-, ${max}, 37, 57, 59,`, 'Lmin,  -.-, 37, -3.5, 41, 40,',
    'LN1,  -.-, 42, 33, 47, 48,', 'LN2,  -.-, 41, 32, 46, 47,',
    'LN3,  -.-, 40, 30, 45, 45,', 'LN4,  -.-, 39, 29, 44, 44,',
    'LN5,  -.-, 38, 28, 43, 43,',
    `Frequency Weighting (Band),${bandWeight}`, 'Time Weighting (Band),F',
    'Octave Mode,Octave', 'Percentile 1,5', 'Percentile 2,10', 'Percentile 3,50',
    'Percentile 4,90', 'Percentile 5,95', 'Time Setting,00d 00:05:00.0',
    'Over,----', 'Under,-----', 'Pause,-----', 'Lmax Type,Band', ''
  ].join('\r\n');
}
function twoBlocks(overrides = {}) {
  return '\ufeffCSV\r\n' + block() + '\r\n' + block({ address: '7002', start: '2035/01/01 00:00:10', duration: '00d 00:00:03.0', leq: 50, low: 60, middle: 55, high: '-.-', max: 65, ...overrides });
}

test('dB energy averaging preserves zero and handles unequal duration', () => {
  near(E.energyAverage([0, 0]), 0);
  near(E.energyAverage([40, 50], [1, 3]), 48.8930170250631);
  near(E.energyAverage([null, 40], [0, 1]), 40);
  assert.equal(E.energyAverage([null, undefined, '']), null);
  assert.throws(() => E.energyAverage([40], [-1]));
  assert.throws(() => E.energyAverage([40], [0]));
  assert.throws(() => E.energyAverage([40, 50], [1]));
  assert.throws(() => E.energyAverage([NaN]));
});

test('dB sum is not dB averaging and never converts missing values to zero', () => {
  near(E.dbSum([40, 40]), 43.01029995663981);
  near(E.dbSum([0]), 0);
  assert.equal(E.dbSum([null, '']), null);
  assert.throws(() => E.dbSum([Infinity]));
});

test('background correction exposes the low-separation limit', () => {
  const low = E.backgroundCorrection(53, 50);
  assert.equal(low.status, 'insufficient');
  assert.equal(low.corrected, null);
  const caution = E.backgroundCorrection(56, 50);
  assert.equal(caution.status, 'caution');
  near(caution.corrected, 54.74372422508185);
  const small = E.backgroundCorrection(100, 90);
  assert.equal(small.status, 'small-background');
  near(small.corrected, 99.54242509439325);
  assert.equal(E.backgroundCorrection(49, 50).corrected, null);
  assert.throws(() => E.backgroundCorrection(NaN, 50));
});

test('CSV blocks retain columns, unavailable values, negative dB and LN mapping', () => {
  const parsed = E.parse(twoBlocks());
  assert.equal(parsed.records.length, 2);
  const first = parsed.records[0];
  assert.equal(first.main.Leq, 40);
  assert.equal(first.sub.Leq, null);
  assert.equal(first.durationSeconds, 1);
  assert.equal(first.bands.length, 3);
  assert.deepEqual(first.bands.map(band => band.frequencyHz), [63, 1000, 2000]);
  assert.equal(first.bands[0].values.Lmin, -3.5);
  assert.equal(first.percentiles.find(item => item.index === 1).percent, 5);
  assert.equal(first.percentiles.find(item => item.index === 3).percent, 50);
  assert.equal(parsed.metadata.timezone, 'unspecified');
  assert.equal(first.startTime, '2035/01/01 00:00:00');
});

test('text, UTF-8 bytes, ArrayBuffer and UTF-16 BOM parse to the same records', () => {
  const text = twoBlocks();
  const bytes = new TextEncoder().encode(text);
  const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text.replace(/^\ufeff/, ''), 'utf16le')]);
  for (const input of [text, bytes, bytes.buffer, utf16]) {
    const parsed = E.parse(input);
    assert.equal(parsed.records.length, 2);
    assert.equal(parsed.records[1].main.Leq, 50);
  }
});

test('integration uses Measurement Time and keeps missing band coverage explicit', () => {
  const result = E.analyze(E.parse(twoBlocks()));
  assert.equal(result.count, 2);
  near(result.totalDurationSeconds, 4);
  near(result.validDurationSeconds, 4);
  near(result.leq, 48.8930170250631);
  near(result.sel, 54.91361693834273);
  assert.equal(result.maxLevel, 65);
  assert.equal(result.minLevel, 37);
  assert.equal(result.minLeq, 40);
  assert.equal(result.maxLeq, 50);
  assert.equal(result.weightingCompatible, true);
  const low = result.spectrum.find(item => item.frequencyHz === 63);
  near(low.Leq, 58.7520600409689);
  const high = result.spectrum.find(item => item.frequencyHz === 2000);
  assert.equal(high.validCount, 1);
  assert.equal(high.durationSeconds, 1);
  assert.equal(high.completeCoverage, false);
  near(high.Leq, 45);
  assert.equal(result.quality.missingBandCells, 1);
  assert.equal(result.quality.gapSeconds, 9);
});

test('a selected record uses only its own measured duration and maximum', () => {
  const parsed = E.parse(twoBlocks());
  const result = E.analyze(parsed, { ids: [parsed.records[1].id] });
  assert.equal(result.count, 1);
  assert.equal(result.totalDurationSeconds, 3);
  near(result.leq, 50);
  assert.equal(result.maxLevel, 65);
});

test('different main frequency weightings cannot be pooled as one level', () => {
  const result = E.analyze(E.parse(twoBlocks({ weight: 'C' })));
  assert.equal(result.weightingCompatible, false);
  assert.equal(result.leq, null);
  assert.ok(result.warnings.length > 0);
});

test('different band weightings cannot be pooled into one representative spectrum', () => {
  const result = E.analyze(E.parse(twoBlocks({ bandWeight: 'Z' })));
  assert.equal(result.spectrumCompatible, false);
  assert.equal(result.weightingCompatible, true);
  near(result.leq, 48.8930170250631);
});

test('an unrelated text file produces a clear parse failure', () => {
  assert.throws(() => E.parse('This is not a noise meter export.'));
});

test('a shortened metric row is rejected rather than silently shifting columns', () => {
  const short = twoBlocks().replace('Leq,  -.-, 40, 30, 45, 45,', 'Leq,-.-,40,30');
  assert.throws(() => E.parse(short));
  // A final empty CSV cell is a format convention, not an extra channel.
  assert.equal(E.parse(twoBlocks().replace(/,\r\n/g, '\r\n')).records.length, 2);
});

test('duplicate Main columns are rejected as an ambiguous channel map', () => {
  const ambiguous = twoBlocks().replace(',Sub,Main,63 Hz,1 kHz,2 kHz,', ',Sub,Main,Main,1 kHz,2 kHz,');
  assert.throws(() => E.parse(ambiguous));
});

test('public browser demo is exactly the downloadable synthetic sample', () => {
  const root = path.resolve(__dirname, '..');
  const context = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'demo-data.js'), 'utf8'), context);
  const file = fs.readFileSync(path.join(root, 'sample/demo.rnd'), 'utf8');
  assert.equal(context.window.DEMO_RND, file);
  assert.match(file, /SYNTHETIC PUBLIC DEMONSTRATION/);
  assert.match(file, /CC0-1\.0/);
});

test('public synthetic sample matches independent Python reference results', () => {
  const file = fs.readFileSync(path.resolve(__dirname, '../sample/demo.rnd'), 'utf8');
  const result = E.analyze(E.parse(file));
  assert.equal(result.count, 6);
  assert.equal(result.totalDurationSeconds, 280);
  near(result.leq, 72.84191732341819);
  assert.equal(result.maxLevel, 92.4);
  const expected = new Map([[16, 15.1086641037267], [31.5, 31.881491530094692], [63, 54.43505539920261], [125, 58.9423874298853], [250, 59.79143305046109], [500, 62.179129514788244], [1000, 62.10068176889525], [2000, 66.28652636129233], [4000, 69.48134595424597], [8000, 58.571230964807626], [16000, 38.73605016600317]]);
  assert.equal(result.spectrum.length, expected.size);
  for (const band of result.spectrum) {
    near(band.Leq, expected.get(band.frequencyHz));
    assert.equal(band.validCount, 6);
    assert.equal(band.durationSeconds, 280);
    assert.equal(band.completeCoverage, true);
  }
});
