'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Workbook = require('../workbook.js');

// Independent reader for ZIP method 0. Validate both directory and local data,
// including CRC, instead of accepting a file just because it starts with PK.
function readArchive(bytes) {
  assert.ok(bytes instanceof Uint8Array);
  const data = Buffer.from(bytes);
  const eocd = data.length - 22;
  assert.equal(data.readUInt32LE(eocd), 0x06054b50);
  const count = data.readUInt16LE(eocd + 10);
  const directorySize = data.readUInt32LE(eocd + 12);
  const directoryStart = data.readUInt32LE(eocd + 16);
  assert.equal(directoryStart + directorySize, eocd);
  const files = new Map();
  let offset = directoryStart;
  for (let index = 0; index < count; index++) {
    assert.equal(data.readUInt32LE(offset), 0x02014b50);
    assert.equal(data.readUInt16LE(offset + 10), 0);
    const size = data.readUInt32LE(offset + 24);
    const nameLength = data.readUInt16LE(offset + 28);
    const extraLength = data.readUInt16LE(offset + 30);
    const commentLength = data.readUInt16LE(offset + 32);
    const local = data.readUInt32LE(offset + 42);
    const name = data.subarray(offset + 46, offset + 46 + nameLength).toString('utf8');
    assert.equal(data.readUInt32LE(local), 0x04034b50);
    assert.equal(data.readUInt16LE(local + 8), 0);
    assert.equal(data.readUInt32LE(local + 22), size);
    const localNameLength = data.readUInt16LE(local + 26);
    const localExtraLength = data.readUInt16LE(local + 28);
    assert.equal(data.subarray(local + 30, local + 30 + localNameLength).toString('utf8'), name);
    const content = data.subarray(local + 30 + localNameLength + localExtraLength, local + 30 + localNameLength + localExtraLength + size);
    let crc = 0xffffffff;
    for (const byte of content) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc & 1) ? ((crc >>> 1) ^ 0xedb88320) : (crc >>> 1);
    }
    crc = (crc ^ 0xffffffff) >>> 0;
    assert.equal(data.readUInt32LE(offset + 16), crc);
    assert.equal(data.readUInt32LE(local + 14), crc);
    files.set(name, content.toString('utf8'));
    offset += 46 + nameLength + extraLength + commentLength;
  }
  assert.equal(offset, eocd);
  return files;
}

function cells(sheet, row) {
  const rowText = sheet.match(new RegExp('<row r="' + row + '"[^>]*>(.*?)</row>'))[1];
  return new Map([...rowText.matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>(.*?)<\/c>)/g)]
    .map(match => [match[1], { attributes: match[2], contents: match[3] || '' }]));
}

function fixture() {
  return [{
    id: 'record-1', address: '=1+1', startTime: '2036/08/12 13:01:02', durationSeconds: 45,
    settings: { 'Measurement Time': '00d 00:00:45.0' },
    frequencyWeighting: 'A', timeWeighting: 'F', bandFrequencyWeighting: 'Z', bandTimeWeighting: 'S', octaveMode: 'Octave',
    percentiles: [{ index: 1, percent: 5 }, { index: 2, percent: 10 }, { index: 3, percent: 50 }, { index: 4, percent: 90 }, { index: 5, percent: 95 }],
    main: { Leq: 0, LE: null, Lmax: 9.5, Lmin: -3.5, LN1: 4, LN2: 3, LN3: 1, LN4: -1, LN5: -2 },
    bands: [{ frequencyHz: 1000, values: { Leq: -5, LE: null, Lmax: 0 } }, { frequencyHz: 63, values: { Leq: 20 } }]
  }, {
    id: 'record-2', address: '@SUM(1,2)', startTime: 'literal <site> & "time"\u0001', durationSeconds: null,
    frequencyWeighting: 'C', timeWeighting: 'S', bandFrequencyWeighting: 'A', bandTimeWeighting: 'F', octaveMode: 'Octave',
    measurementTime: 'unknown', percentiles: [{ index: 1, percent: 1 }, { index: 2, percent: 20 }],
    main: { Leq: NaN, Lmax: Infinity, LN1: 11, LN2: 10 },
    bands: [{ frequencyHz: 1000, values: { Leq: 50, LN1: 54, LN2: 52 } }]
  }];
}

test('OOXML ZIP package has ordered sheets, relationships, styles and frozen header', () => {
  const files = readArchive(Workbook.build(fixture()));
  assert.equal(files.size, 8);
  assert.deepEqual([...files.keys()].filter(name => name.startsWith('xl/worksheets/')), ['xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml', 'xl/worksheets/sheet3.xml']);
  const workbook = files.get('xl/workbook.xml');
  assert.match(workbook, /name="구간 요약" sheetId="1"/);
  assert.match(workbook, /name="63 Hz" sheetId="2"/);
  assert.match(workbook, /name="1 kHz" sheetId="3"/);
  assert.match(files.get('xl/_rels/workbook.xml.rels'), /Target="styles.xml"/);
  assert.match(files.get('[Content_Types].xml'), /spreadsheetml.sheet.main\+xml/);
  assert.match(files.get('xl/styles.xml'), /formatCode="0.0"/);
  for (const [name, contents] of files) {
    if (!name.startsWith('xl/worksheets/')) continue;
    assert.match(contents, /ySplit="1" topLeftCell="A2"[^>]*state="frozen"/);
    assert.match(contents, /<cols><col[^>]*customWidth="1"/);
    assert.match(contents, /<autoFilter ref="A1:W3"/);
    assert.doesNotMatch(contents, /<f(?:\s|>)/);
  }
});

test('metadata remains inline text, numeric zero/negative survive, unavailable values stay blank', () => {
  const files = readArchive(Workbook.build(fixture()));
  const summary = files.get('xl/worksheets/sheet1.xml');
  const first = cells(summary, 2);
  const second = cells(summary, 3);
  assert.match(first.get('A2').contents, /<v>1<\/v>/);
  assert.match(second.get('A3').contents, /<v>2<\/v>/);
  assert.match(first.get('C2').attributes, /t="inlineStr"/);
  assert.match(first.get('C2').contents, />=1\+1<\/t>/);
  assert.match(second.get('C3').contents, />@SUM\(1,2\)<\/t>/);
  assert.match(second.get('D3').contents, /literal &lt;site&gt; &amp; &quot;time&quot;\ufffd/);
  assert.match(first.get('F2').contents, /00d 00:00:45.0/);
  assert.match(first.get('J2').contents, /<v>0<\/v>/);
  assert.equal(first.get('K2').contents, '');
  assert.match(first.get('M2').contents, /<v>-3.5<\/v>/);
  assert.equal(second.get('J3').contents, '');
  assert.equal(second.get('L3').contents, '');
  assert.doesNotMatch(summary, /NaN|Infinity|<f>/);
});

test('band sheets retain all source rows, independent weighting and per-record LN settings', () => {
  const files = readArchive(Workbook.build(fixture()));
  const low = files.get('xl/worksheets/sheet2.xml');
  const high = files.get('xl/worksheets/sheet3.xml');
  const lowSecond = cells(low, 3);
  assert.equal(lowSecond.get('J3').contents, '');
  const highFirst = cells(high, 2);
  const highSecond = cells(high, 3);
  assert.match(highFirst.get('G2').contents, />Z<\/t>/);
  assert.match(highFirst.get('H2').contents, />S<\/t>/);
  assert.match(highFirst.get('J2').contents, /<v>-5<\/v>/);
  assert.match(highFirst.get('O2').contents, /<v>5<\/v>/);
  assert.match(highSecond.get('O3').contents, /<v>1<\/v>/);
  assert.match(highSecond.get('Q3').contents, /<v>20<\/v>/);
  assert.equal(highSecond.get('S3').contents, '');
  assert.match(high, /LN1 초과율\(%\)/);
  assert.doesNotMatch(high, /L5\(dB\)/);
});

test('public RND exports all eleven bands and six records in original order', () => {
  const Engine = require('../engine.js');
  const text = fs.readFileSync(path.join(__dirname, '../sample/demo.rnd'), 'utf8');
  const records = Engine.parse(text).records;
  const files = readArchive(Workbook.build(records));
  const workbook = files.get('xl/workbook.xml');
  assert.equal((workbook.match(/<sheet /g) || []).length, 12);
  assert.match(workbook, /name="16 Hz"/);
  assert.match(workbook, /name="31.5 Hz"/);
  assert.match(workbook, /name="16 kHz"/);
  const summary = files.get('xl/worksheets/sheet1.xml');
  assert.equal((summary.match(/<row /g) || []).length, 7);
  assert.match(cells(summary, 2).get('C2').contents, />9001<\/t>/);
  assert.match(cells(summary, 7).get('C7').contents, />9006<\/t>/);
  assert.match(cells(summary, 5).get('J5').contents, /<v>80.9<\/v>/);
  const fourKhz = files.get('xl/worksheets/sheet10.xml');
  assert.match(cells(fourKhz, 5).get('J5').contents, /<v>79<\/v>/);
});

test('browser global works without Node modules and input errors are explicit', () => {
  const context = { TextEncoder };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../workbook.js'), 'utf8'), context);
  assert.equal(typeof context.NoiseWorkbook.build, 'function');
  const bytes = context.NoiseWorkbook.build(fixture());
  assert.equal(Object.prototype.toString.call(bytes), '[object Uint8Array]');
  assert.throws(() => Workbook.build(null), /구간 배열/);
  assert.throws(() => Workbook.build([]), /내보낼 구간/);
  assert.throws(() => Workbook.build([null]), /유효하지 않은/);
  const duplicate = fixture()[0];
  duplicate.bands.push({ frequencyHz: 1000, values: {} });
  assert.throws(() => Workbook.build([duplicate]), /두 번/);
});
