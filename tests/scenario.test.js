const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const NoiseEngine = require('../engine.js');
const { estimate, estimateCombined } = require('../scenario.js');

function near(actual, expected, tolerance = 1e-9) {
  assert.equal(typeof actual, 'number');
  assert.ok(Number.isFinite(actual));
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} differs from ${expected}`);
}

const bands = [{frequencyHz: 1000, Leq: 70}, {frequencyHz: 2000, Leq: 70}];
test('identical bands each account for half the energy', () => {
  const model = estimate(bands, 1000, 10);
  assert.equal(model.sharePercent, 50);
  assert.ok(Math.abs(model.beforeDb - 73.0102999566) < 1e-8);
  assert.ok(Math.abs(model.afterDb - 70.4139268516) < 1e-8);
});
test('zero reduction preserves energy and unavailable input cannot become a value', () => {
  assert.equal(estimate(bands, 1000, 0).differenceDb, 0);
  assert.equal(estimate(bands, 3000, 6), null);
  assert.equal(estimate([{frequencyHz: 1000, Leq:null}], 1000, 6), null);
});

test('combined equal reductions shift the entire band sum once, without adding dB reductions', () => {
  const named = bands.map((band, index) => ({ ...band, label: `${index + 1} kHz` }));
  const original = JSON.parse(JSON.stringify(named));
  const model = estimateCombined(named, [
    { frequencyHz: 1000, attenuationDb: 6 },
    { frequencyHz: 2000, attenuationDb: 6 }
  ]);
  near(model.beforeDb, 73.01029995663981);
  near(model.afterDb, 67.01029995663981);
  near(model.differenceDb, 6);
  near(model.sharePercent, 100);
  assert.equal(model.bandResults.length, 2);
  assert.deepEqual(model.bandResults.map(band => ({ frequencyHz: band.frequencyHz, label: band.label, beforeDb: band.beforeDb, afterDb: band.afterDb, attenuationDb: band.attenuationDb })), [
    { frequencyHz: 1000, label: '1 kHz', beforeDb: 70, afterDb: 64, attenuationDb: 6 },
    { frequencyHz: 2000, label: '2 kHz', beforeDb: 70, afterDb: 64, attenuationDb: 6 }
  ]);
  assert.deepEqual(named, original);
});

test('combined unequal reductions follow independent energy fractions', () => {
  const model = estimateCombined(bands, [
    { frequencyHz: 1000, attenuationDb: 3 },
    { frequencyHz: 2000, attenuationDb: 10 }
  ]);
  near(model.afterDb, 67.79009749652566);
  near(model.differenceDb, 5.220202460114147);
});

test('cleared and explicit zero targets give an unchanged finite result', () => {
  const clear = estimateCombined(bands, []);
  near(clear.beforeDb, clear.afterDb);
  assert.equal(clear.differenceDb, 0);
  assert.equal(clear.sharePercent, 0);
  assert.ok(clear.bandResults.every(band => band.attenuationDb === 0 && band.beforeDb === band.afterDb));
  const zero = estimateCombined(bands, [{ frequencyHz: 1000, attenuationDb: 0 }]);
  assert.equal(zero.differenceDb, 0);
  near(zero.sharePercent, 50);
  assert.equal(zero.bandResults.find(band => band.frequencyHz === 2000).afterDb, 70);
});

test('invalid, duplicated, unknown and missing combined inputs return null', () => {
  const target = { frequencyHz: 1000, attenuationDb: 6 };
  assert.equal(estimateCombined([], [target]), null);
  assert.equal(estimateCombined(bands, null), null);
  assert.equal(estimateCombined(bands, [target, target]), null);
  assert.equal(estimateCombined(bands, [{ frequencyHz: 3000, attenuationDb: 6 }]), null);
  assert.equal(estimateCombined(bands, [{ frequencyHz: 1000, attenuationDb: -1 }]), null);
  assert.equal(estimateCombined(bands, [{ frequencyHz: 1000, attenuationDb: NaN }]), null);
  assert.equal(estimateCombined(bands, [{ frequencyHz: 1000, attenuationDb: Infinity }]), null);
  assert.equal(estimateCombined([{ frequencyHz: 1000, Leq: null }], [target]), null);
  assert.equal(estimateCombined([{ frequencyHz: 1000, Leq: 70 }, { frequencyHz: 1000, Leq: 60 }], [target]), null);
  assert.equal(estimateCombined([{ frequencyHz: 1000, Leq: 70, completeCoverage: false }], [target]), null);
});

test('different coverage or weighting is not silently combined', () => {
  const target = [{ frequencyHz: 1000, attenuationDb: 6 }];
  assert.equal(estimateCombined([{ frequencyHz: 1000, Leq: 70, durationSeconds: 10 }, { frequencyHz: 2000, Leq: 70, durationSeconds: 20 }], target), null);
  assert.equal(estimateCombined([{ frequencyHz: 1000, Leq: 70, frequencyWeighting: 'A' }, { frequencyHz: 2000, Leq: 70, frequencyWeighting: 'Z' }], target), null);
  assert.equal(estimateCombined([{ frequencyHz: 1000, Leq: 70, validCount: 2 }, { frequencyHz: 2000, Leq: 70 }], target), null);
});

test('large finite levels and reductions remain stable in the logarithmic domain', () => {
  const model = estimateCombined([{ frequencyHz: 1000, Leq: 8000 }, { frequencyHz: 2000, Leq: 7990 }], [
    { frequencyHz: 1000, attenuationDb: 6000 },
    { frequencyHz: 2000, attenuationDb: 6000 }
  ]);
  near(model.beforeDb, 8000.413926851582, 1e-8);
  near(model.afterDb, 2000.4139268515823, 1e-8);
  near(model.differenceDb, 6000, 1e-8);
  near(model.sharePercent, 100);
});

test('public demo combined reduction matches independent Python reference', () => {
  const parsed = NoiseEngine.parse(fs.readFileSync(path.resolve(__dirname, '../sample/demo.rnd'), 'utf8'));
  const spectrum = NoiseEngine.analyze(parsed).spectrum;
  const model = estimateCombined(spectrum, [
    { frequencyHz: 2000, attenuationDb: 6 },
    { frequencyHz: 4000, attenuationDb: 6 }
  ]);
  near(model.beforeDb, 72.82030766022585);
  near(model.afterDb, 69.69152554035973);
  near(model.differenceDb, 3.128782119866127);
  near(model.sharePercent, 68.56952270328858);
  assert.equal(model.bandResults.length, 11);
  assert.equal(model.bandResults.filter(band => band.attenuationDb === 6).length, 2);
});
