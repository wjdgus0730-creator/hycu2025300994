/* Offline OOXML export. No external library, network call or Excel formula. */
(function (root) {
  'use strict';

  const encoder = new TextEncoder();
  const METRICS = ['Leq', 'LE', 'Lmax', 'Lmin', 'LN1', 'LN2', 'LN3', 'LN4', 'LN5'];
  const CRC_TABLE = new Uint32Array(256);
  for (let index = 0; index < 256; index++) {
    let value = index;
    for (let bit = 0; bit < 8; bit++) value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
    CRC_TABLE[index] = value >>> 0;
  }

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 255] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  function xml(value) {
    let valid = '';
    for (const character of String(value == null ? '' : value)) {
      const code = character.codePointAt(0);
      valid += (code === 9 || code === 10 || code === 13 ||
        (code >= 32 && code <= 0xd7ff) || (code >= 0xe000 && code <= 0xfffd) ||
        (code >= 0x10000 && code <= 0x10ffff)) ? character : '\ufffd';
    }
    return valid.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  }

  function columnName(index) {
    let name = '';
    for (let number = index + 1; number > 0; number = Math.floor((number - 1) / 26)) {
      name = String.fromCharCode(65 + (number - 1) % 26) + name;
    }
    return name;
  }

  function number(value) { return typeof value === 'number' && Number.isFinite(value) ? value : null; }
  function raw(value) { return value == null ? '' : String(value); }
  function frequencyLabel(hertz) { return hertz >= 1000 ? (hertz / 1000) + ' kHz' : hertz + ' Hz'; }

  function property(record, names, metadataKey) {
    for (const key of names) if (record[key] != null) return record[key];
    const metadata = record.settings || record.metadata || record.meta || {};
    return metadataKey && metadata[metadataKey] != null ? metadata[metadataKey] : '';
  }

  function columns() {
    const result = [
      ['구간 순서', 12, 'integer'], ['원본 구간 ID', 24, 'text'], ['주소', 18, 'text'],
      ['측정 시작 · 원문', 25, 'text'], ['측정 시간(초)', 18, 'decimal'], ['측정 시간 · 원문', 24, 'text'],
      ['주파수 가중', 16, 'text'], ['시간 가중', 14, 'text'], ['분석 모드', 17, 'text'],
      ['Leq(dB)', 15, 'decimal'], ['LE(dB)', 15, 'decimal'], ['Lmax(dB)', 15, 'decimal'], ['Lmin(dB)', 15, 'decimal']
    ];
    for (let index = 1; index <= 5; index++) {
      result.push(['LN' + index + '(dB)', 15, 'decimal'], ['LN' + index + ' 초과율(%)', 20, 'decimal']);
    }
    return result;
  }

  function recordRow(record, index, values, band) {
    const percentiles = new Map((Array.isArray(record.percentiles) ? record.percentiles : [])
      .map(item => [Number(item.index), number(item.percent)]));
    const frequencyWeight = band
      ? property(record, ['bandFrequencyWeighting'], 'Frequency Weighting (Band)')
      : property(record, ['frequencyWeighting', 'mainFrequencyWeighting'], 'Frequency Weighting');
    const timeWeight = band
      ? property(record, ['bandTimeWeighting'], 'Time Weighting (Band)')
      : property(record, ['timeWeighting', 'mainTimeWeighting'], 'Time Weighting');
    const row = [
      index + 1, raw(record.id), raw(property(record, ['address'], 'Address')),
      raw(record.startTime), number(record.durationSeconds),
      raw(property(record, ['measurementTime', 'durationText', 'measurementTimeText'], 'Measurement Time')),
      raw(frequencyWeight), raw(timeWeight), raw(property(record, ['octaveMode'], 'Octave Mode'))
    ];
    for (const metric of METRICS) {
      row.push(number(values && values[metric]));
      if (/^LN[1-5]$/.test(metric)) row.push(percentiles.get(Number(metric.slice(2))) ?? null);
    }
    return row;
  }

  const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const MAIN_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

  function sheetXml(headers, rows) {
    const end = columnName(headers.length - 1) + (rows.length + 1);
    const output = [XML_DECL, '<worksheet xmlns="' + MAIN_NS + '">', '<dimension ref="A1:' + end + '"/>',
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
      '<selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>',
      '<sheetFormatPr defaultRowHeight="19"/><cols>'];
    headers.forEach((header, index) => output.push('<col min="' + (index + 1) + '" max="' + (index + 1) + '" width="' + header[1] + '" customWidth="1"/>'));
    output.push('</cols><sheetData>');
    [headers.map(header => header[0]), ...rows].forEach((row, rowIndex) => {
      output.push('<row r="' + (rowIndex + 1) + '"' + (rowIndex === 0 ? ' ht="31" customHeight="1"' : '') + '>');
      row.forEach((value, index) => {
        const reference = columnName(index) + (rowIndex + 1);
        if (rowIndex === 0) {
          output.push('<c r="' + reference + '" s="1" t="inlineStr"><is><t xml:space="preserve">' + xml(value) + '</t></is></c>');
        } else if (value == null || value === '') {
          output.push('<c r="' + reference + '" s="' + (headers[index][2] === 'decimal' ? 2 : 0) + '"/>');
        } else if (typeof value === 'number') {
          output.push('<c r="' + reference + '" s="' + (headers[index][2] === 'integer' ? 0 : 2) + '"><v>' + value + '</v></c>');
        } else {
          output.push('<c r="' + reference + '" t="inlineStr"><is><t xml:space="preserve">' + xml(value) + '</t></is></c>');
        }
      });
      output.push('</row>');
    });
    output.push('</sheetData><autoFilter ref="A1:' + end + '"/>',
      '<pageMargins left="0.25" right="0.25" top="0.5" bottom="0.5" header="0.2" footer="0.2"/></worksheet>');
    return output.join('');
  }

  function stylesXml() {
    return XML_DECL + '<styleSheet xmlns="' + MAIN_NS + '">' +
      '<numFmts count="1"><numFmt numFmtId="164" formatCode="0.0"/></numFmts>' +
      '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts>' +
      '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF244A68"/><bgColor indexed="64"/></patternFill></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>' +
      '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  }

  function zip(files) {
    if (files.length > 65535) throw new RangeError('XLSX 파일 구성 수가 ZIP 한도를 넘었습니다.');
    const entries = files.map(([name, contents]) => {
      const nameBytes = encoder.encode(name);
      const bytes = encoder.encode(contents);
      return { nameBytes, bytes, checksum: crc32(bytes) };
    });
    const localLength = entries.reduce((total, entry) => total + 30 + entry.nameBytes.length + entry.bytes.length, 0);
    const centralLength = entries.reduce((total, entry) => total + 46 + entry.nameBytes.length, 0);
    const length = localLength + centralLength + 22;
    if (length > 0xffffffff) throw new RangeError('XLSX 파일이 ZIP32 용량 한도를 넘었습니다.');
    const archive = new Uint8Array(length);
    const view = new DataView(archive.buffer);
    let offset = 0;
    const u16 = (at, value) => view.setUint16(at, value, true);
    const u32 = (at, value) => view.setUint32(at, value, true);
    for (const entry of entries) {
      entry.offset = offset;
      u32(offset, 0x04034b50); u16(offset + 4, 20); u16(offset + 6, 0x800);
      u16(offset + 8, 0); u16(offset + 10, 0); u16(offset + 12, 33);
      u32(offset + 14, entry.checksum); u32(offset + 18, entry.bytes.length); u32(offset + 22, entry.bytes.length);
      u16(offset + 26, entry.nameBytes.length); u16(offset + 28, 0);
      archive.set(entry.nameBytes, offset + 30);
      archive.set(entry.bytes, offset + 30 + entry.nameBytes.length);
      offset += 30 + entry.nameBytes.length + entry.bytes.length;
    }
    for (const entry of entries) {
      u32(offset, 0x02014b50); u16(offset + 4, 20); u16(offset + 6, 20); u16(offset + 8, 0x800);
      u16(offset + 10, 0); u16(offset + 12, 0); u16(offset + 14, 33);
      u32(offset + 16, entry.checksum); u32(offset + 20, entry.bytes.length); u32(offset + 24, entry.bytes.length);
      u16(offset + 28, entry.nameBytes.length); u16(offset + 30, 0); u16(offset + 32, 0);
      u16(offset + 34, 0); u16(offset + 36, 0); u32(offset + 38, 0); u32(offset + 42, entry.offset);
      archive.set(entry.nameBytes, offset + 46);
      offset += 46 + entry.nameBytes.length;
    }
    u32(offset, 0x06054b50); u16(offset + 4, 0); u16(offset + 6, 0);
    u16(offset + 8, entries.length); u16(offset + 10, entries.length);
    u32(offset + 12, centralLength); u32(offset + 16, localLength); u16(offset + 20, 0);
    return archive;
  }

  function build(records) {
    if (!Array.isArray(records)) throw new TypeError('구간 배열을 전달하세요.');
    if (!records.length) throw new RangeError('내보낼 구간이 없습니다.');
    if (records.length > 1048575) throw new RangeError('구간 수가 Excel의 행 한도를 넘었습니다.');
    const frequencies = new Set();
    records.forEach(record => {
      if (!record || typeof record !== 'object') throw new TypeError('유효하지 않은 구간입니다.');
      const seen = new Set();
      for (const band of (Array.isArray(record.bands) ? record.bands : [])) {
        if (!band || !Number.isFinite(band.frequencyHz) || band.frequencyHz <= 0) continue;
        if (seen.has(band.frequencyHz)) throw new RangeError('구간 안에 같은 주파수 대역이 두 번 있습니다.');
        seen.add(band.frequencyHz); frequencies.add(band.frequencyHz);
      }
    });
    const headers = columns();
    const sheets = [{ name: '구간 요약', rows: records.map((record, index) => recordRow(record, index, record.main, false)) }];
    for (const frequency of [...frequencies].sort((a, b) => a - b)) {
      sheets.push({ name: frequencyLabel(frequency), rows: records.map((record, index) => {
        const band = (record.bands || []).find(item => item && item.frequencyHz === frequency);
        return recordRow(record, index, band && band.values, true);
      }) });
    }
    const types = XML_DECL + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      sheets.map((_, index) => '<Override PartName="/xl/worksheets/sheet' + (index + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('') + '</Types>';
    const relationships = XML_DECL + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="' + REL_NS + '/officeDocument" Target="xl/workbook.xml"/></Relationships>';
    const workbook = XML_DECL + '<workbook xmlns="' + MAIN_NS + '" xmlns:r="' + REL_NS + '">' +
      '<bookViews><workbookView/></bookViews><sheets>' + sheets.map((sheet, index) => '<sheet name="' + xml(sheet.name) + '" sheetId="' + (index + 1) + '" r:id="rId' + (index + 1) + '"/>').join('') + '</sheets></workbook>';
    const workbookRels = XML_DECL + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      sheets.map((_, index) => '<Relationship Id="rId' + (index + 1) + '" Type="' + REL_NS + '/worksheet" Target="worksheets/sheet' + (index + 1) + '.xml"/>').join('') +
      '<Relationship Id="rId' + (sheets.length + 1) + '" Type="' + REL_NS + '/styles" Target="styles.xml"/></Relationships>';
    const files = [['[Content_Types].xml', types], ['_rels/.rels', relationships], ['xl/workbook.xml', workbook],
      ['xl/_rels/workbook.xml.rels', workbookRels], ['xl/styles.xml', stylesXml()]];
    sheets.forEach((sheet, index) => files.push(['xl/worksheets/sheet' + (index + 1) + '.xml', sheetXml(headers, sheet.rows)]));
    return zip(files);
  }

  const api = { build };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.NoiseWorkbook = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
