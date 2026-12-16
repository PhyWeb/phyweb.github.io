import '../helpers/setup.mjs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildCSVText, decodeTabularBuffer, CSV_PROFILES } from '../../common/modules/csv.js';
import { exportToCSV, Serie } from '../../common/common.js';

describe('common/modules/csv.js — Décodage multi-encodages & export CSV unifié', () => {
  describe('decodeTabularBuffer()', () => {
    it('décode un buffer UTF-8 standard et retire un BOM UTF-8 éventuel', () => {
      const plain = new TextEncoder().encode('Température (°C);Tension (V)\n20,5;3,2');
      const resPlain = decodeTabularBuffer(plain);
      assert.equal(resPlain.encoding, 'utf-8');
      assert.equal(resPlain.text, 'Température (°C);Tension (V)\n20,5;3,2');

      const withBom = new Uint8Array([0xEF, 0xBB, 0xBF, ...plain]);
      const resBom = decodeTabularBuffer(withBom);
      assert.equal(resBom.encoding, 'utf-8-bom');
      assert.equal(resBom.text.startsWith('\uFEFF'), false);
      assert.equal(resBom.text, 'Température (°C);Tension (V)\n20,5;3,2');
    });

    it('bascule automatiquement en Windows-1252 sur un CSV Excel FR non-UTF-8 (accents, °, µ, €)', () => {
      // "Température (°C);Durée (µs)" encodé en Windows-1252 :
      // é = 0xE9, ° = 0xB0, µ = 0xB5
      const win1252 = new Uint8Array([
        0x54, 0x65, 0x6D, 0x70, 0xE9, 0x72, 0x61, 0x74, 0x75, 0x72, 0x65, // Température
        0x20, 0x28, 0xB0, 0x43, 0x29, 0x3B,                               //  (°C);
        0x44, 0x75, 0x72, 0xE9, 0x65, 0x20, 0x28, 0xB5, 0x73, 0x29        // Durée (µs)
      ]);

      const res = decodeTabularBuffer(win1252);
      assert.equal(res.encoding, 'windows-1252');
      assert.equal(res.text, 'Température (°C);Durée (µs)');
      assert.equal(res.text.includes('\uFFFD'), false);
    });

    it('décode un fichier UTF-16LE avec BOM (export Excel "Texte Unicode")', () => {
      const str = 'Temps (s)\tÉnergie (J)\n0\t1,5';
      const bytes = new Uint8Array(2 + str.length * 2);
      bytes[0] = 0xFF;
      bytes[1] = 0xFE;
      for (let i = 0; i < str.length; i++) {
        const code = str.charCodeAt(i);
        bytes[2 + i * 2] = code & 0xFF;
        bytes[2 + i * 2 + 1] = (code >> 8) & 0xFF;
      }

      const res = decodeTabularBuffer(bytes);
      assert.equal(res.encoding, 'utf-16le');
      assert.equal(res.text, str);
    });

    it('décode un fichier UTF-16BE avec BOM', () => {
      const str = 'Temps (s);Température (°C)\n0;21,5';
      const bytes = new Uint8Array(2 + str.length * 2);
      bytes[0] = 0xFE;
      bytes[1] = 0xFF;
      for (let i = 0; i < str.length; i++) {
        const code = str.charCodeAt(i);
        bytes[2 + i * 2] = (code >> 8) & 0xFF;
        bytes[2 + i * 2 + 1] = code & 0xFF;
      }

      const res = decodeTabularBuffer(bytes);
      assert.equal(res.encoding, 'utf-16be');
      assert.equal(res.text, str);
    });
  });

  describe('buildCSVText() & exportToCSV() — Profils Excel FR et Python / Standard', () => {
    it('expose les deux profils excel-fr et standard', () => {
      assert.deepEqual(CSV_PROFILES['excel-fr'], { delimiter: ';', decimalSeparator: ',', includeBOM: true });
      assert.deepEqual(CSV_PROFILES.standard, { delimiter: ',', decimalSeparator: '.', includeBOM: false });
    });

    it('exporte au profil Excel FR par défaut (BOM UTF-8, ;, virgule décimale)', () => {
      const t = new Serie('t', 's'); t.setData([0, 0.5, 1.25]);
      const u = new Serie('U', 'V'); u.setData([1.2, 2.4, 3.6]);

      const csv = exportToCSV([t, u], { unitFormat: 'parentheses', profile: 'excel-fr' });
      assert.equal(csv.startsWith('\uFEFF'), true);
      const lines = csv.replace(/^\uFEFF/, '').split(/\r?\n/);
      assert.equal(lines[0], 't (s);U (V)');
      assert.equal(lines[1], '0;1,2');
      assert.equal(lines[2], '0,5;2,4');
      assert.equal(lines[3], '1,25;3,6');
    });

    it('exporte au profil Python / Standard (sans BOM, virgule séparateur, point décimal)', () => {
      const t = new Serie('t', 's'); t.setData([0, 0.5, 1.25]);
      const u = new Serie('U', 'V'); u.setData([1.2, 2.4, 3.6]);

      const csv = exportToCSV([t, u], { unitFormat: 'none', profile: 'standard' });
      assert.equal(csv.startsWith('\uFEFF'), false, 'Aucun BOM ne doit être présent en mode Python');
      const lines = csv.split(/\r?\n/);
      assert.equal(lines[0], 't,U');
      assert.equal(lines[1], '0,1.2');
      assert.equal(lines[2], '0.5,2.4');
      assert.equal(lines[3], '1.25,3.6');
    });

    it('remplace NaN, Infinity et -Infinity par des cellules vides à l\'export CSV', () => {
      const x = new Serie('x', 'm'); x.setData([0, 1, 2, 3]);
      const y = new Serie('y', '1/m'); y.setData([Infinity, 1, NaN, -Infinity]);

      const csvFr = buildCSVText([x, y], { unitFormat: 'none', profile: 'excel-fr', includeBOM: false });
      const linesFr = csvFr.split(/\r?\n/);
      assert.deepEqual(linesFr, ['x;y', '0;', '1;1', '2;', '3;']);

      const csvPy = buildCSVText([x, y], { unitFormat: 'none', profile: 'standard' });
      const linesPy = csvPy.split(/\r?\n/);
      assert.deepEqual(linesPy, ['x,y', '0,', '1,1', '2,', '3,']);
    });

    it('respecte rowMustBeComplete même lorsque une cellule vaut NaN ou Infinity', () => {
      const x = new Serie('x', 'm'); x.setData([0, 1, 2]);
      const y = new Serie('y', 'm'); y.setData([NaN, 2.5, Infinity]);

      const csv = buildCSVText([x, y], { rowMustBeComplete: true, unitFormat: 'none', profile: 'standard' });
      const lines = csv.split(/\r?\n/);
      assert.deepEqual(lines, ['x,y', '1,2.5']);
    });
  });
});
