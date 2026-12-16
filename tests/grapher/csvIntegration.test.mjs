import '../helpers/setup.mjs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import Data from '../../grapher/modules/data.js';
import IOManager from '../../grapher/modules/ioManager.js';
import {
  isNumeric,
  isLineNumeric,
  isTabularData,
  detectDelimiter,
  parseCSVBuffer,
  parseTabularText
} from '../../grapher/modules/io/csvCodec.js';
import { exportToCSV, Serie } from '../../common/common.js';

function createMockApp() {
  const data = new Data();
  let editorText = '';
  let resetCount = 0;

  return {
    data,
    get resetCount() { return resetCount; },
    editor: {
      getValue: () => editorText,
      setValue: (v) => { editorText = v; }
    },
    spreadsheet: { focusFirstCell: () => {}, update: () => {} },
    grapher: {
      currentXCurve: null,
      chart: { xAxis: [{ setExtremes: () => {} }], yAxis: [{ setExtremes: () => {} }], series: [] },
      setXCurve(x) { this.currentXCurve = x; },
      updateChart: () => {},
      reorderLegendByVisibility: () => {},
      setVisibilityFromList: () => {}
    },
    uiManager: {
      updateCalculationUI: () => {},
      updateSortUI: () => {},
      updateXAxisSelector: () => {}
    },
    resetSession() {
      resetCount++;
      this.data.curves = [];
      this.data.parameters = {};
      editorText = '';
    },
    addCurve(title, unit) {
      return this.data.addCurve(title, unit);
    },
    applyCalculation: () => true
  };
}

function makeBinaryFile(name, bytes, type = 'text/csv') {
  const u8 = bytes instanceof Uint8Array ? bytes : new TextEncoder().encode(String(bytes));
  return {
    name,
    type,
    size: u8.byteLength,
    arrayBuffer: async () => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength)
  };
}

describe('Grapher - Audit & robustesse complète de l\'import/export CSV, TXT et presse-papiers', () => {
  describe('P0.1 — Encodage Windows-1252 / UTF-8 / UTF-16LE', () => {
    it('importe un CSV Excel FR encodé en Windows-1252 sans corrompre les accents ni les unités (°C, µs)', async () => {
      const app = createMockApp();
      const io = new IOManager(app);

      // "Température (°C);Durée (µs)\r\n20,5;12,3\r\n25,0;18,7\r\n" en Windows-1252
      const win1252 = new Uint8Array([
        0x54, 0x65, 0x6D, 0x70, 0xE9, 0x72, 0x61, 0x74, 0x75, 0x72, 0x65, // Température
        0x20, 0x28, 0xB0, 0x43, 0x29, 0x3B,                               //  (°C);
        0x44, 0x75, 0x72, 0xE9, 0x65, 0x20, 0x28, 0xB5, 0x73, 0x29,       // Durée (µs)
        0x0D, 0x0A,
        0x32, 0x30, 0x2C, 0x35, 0x3B, 0x31, 0x32, 0x2C, 0x33, 0x0D, 0x0A, // 20,5;12,3
        0x32, 0x35, 0x2C, 0x30, 0x3B, 0x31, 0x38, 0x2C, 0x37, 0x0D, 0x0A  // 25,0;18,7
      ]);

      await io.loadFile(makeBinaryFile('excel_fr.csv', win1252));

      assert.deepEqual(app.data.curves.map(c => c.title), ['Température', 'Durée']);
      assert.deepEqual(app.data.curves.map(c => c.unit), ['°C', 'µs']);
      assert.deepEqual(Array.from(app.data.curves[0]), [20.5, 25.0]);
      assert.deepEqual(Array.from(app.data.curves[1]), [12.3, 18.7]);
    });
  });

  describe('P0.2 — Auto-détection du délimiteur sur CSV français avec virgules décimales', () => {
    it('détecte ";" (et non ",") sur un CSV numérique FR sans en-tête (0,1;1,2)', async () => {
      const csv = '0,1;1,2\n0,2;2,4\n0,3;3,6\n';
      assert.equal(detectDelimiter(csv).delimiter, ';');

      const app = createMockApp();
      const io = new IOManager(app);
      await io.loadFile(makeBinaryFile('sans_entete.csv', csv));

      assert.deepEqual(app.data.curves.map(c => c.title), ['Colonne1', 'Colonne2']);
      assert.deepEqual(Array.from(app.data.curves[0]), [0.1, 0.2, 0.3]);
      assert.deepEqual(Array.from(app.data.curves[1]), [1.2, 2.4, 3.6]);
    });

    it('détecte "," sur un CSV standard Python/US (0.1,1.2)', async () => {
      const csv = 't,U\n0.1,1.2\n0.2,2.4\n';
      assert.equal(detectDelimiter(csv).delimiter, ',');

      const app = createMockApp();
      const io = new IOManager(app);
      await io.loadFile(makeBinaryFile('python.csv', csv));

      assert.deepEqual(app.data.curves.map(c => c.title), ['t', 'U']);
      assert.deepEqual(Array.from(app.data.curves[0]), [0.1, 0.2]);
      assert.deepEqual(Array.from(app.data.curves[1]), [1.2, 2.4]);
    });
  });

  describe('P0.3 — Détection robuste de la première ligne de données (NaN, milliers, signe −)', () => {
    it('accepte les séparateurs de milliers par espace/NBSP et le signe moins Unicode (−) dans isNumeric()', () => {
      assert.equal(isNumeric('1 200,5'), true);
      assert.equal(isNumeric('1\u00A0234\u00A0567,89'), true);
      assert.equal(isNumeric('1\u202F500'), true);
      assert.equal(isNumeric('−2,5'), true);
      assert.equal(isNumeric('−1,5e-3'), true);
      // Ne doit pas accepter deux petits nombres séparés par espace comme un seul nombre
      assert.equal(isNumeric('1 2'), false);
    });

    it('ne confond pas une 1re ligne contenant NaN, N/A ou "-" avec une ligne d\'unités', async () => {
      assert.equal(isLineNumeric(['0', 'NaN', '1,2']), true);
      assert.equal(isLineNumeric(['0', '-', '1,2']), true);
      assert.equal(isLineNumeric(['0', '#DIV/0!', '1,2']), true);
      assert.equal(isLineNumeric(['s', 'm', 'V']), false);
      assert.equal(isLineNumeric(['NaN', 'N/A']), false);

      const app = createMockApp();
      const io = new IOManager(app);
      const csv = 't (s),v (m/s),x (m)\n0.0,NaN,0.5\n0.1,1.2,0.62\n';
      await io.loadFile(makeBinaryFile('pandas_deriv.csv', csv));

      assert.deepEqual(app.data.curves.map(c => c.title), ['t', 'v', 'x']);
      assert.deepEqual(app.data.curves.map(c => c.unit), ['s', 'm/s', 'm']);
      assert.deepEqual(Array.from(app.data.curves[0]), [0, 0.1]);
      assert.deepEqual(Array.from(app.data.curves[1]), [null, 1.2]);
      assert.deepEqual(Array.from(app.data.curves[2]), [0.5, 0.62]);
    });

    it('importe correctement les nombres avec séparateur de milliers et signe moins typographique (−)', async () => {
      const app = createMockApp();
      const io = new IOManager(app);
      const csv = 'Fréquence (Hz);Gain (dB)\n1\u00A0000;−3,2\n2 500,5;−12,4\n';
      await io.loadFile(makeBinaryFile('bode.csv', csv));

      assert.deepEqual(app.data.curves.map(c => c.title), ['Fréquence', 'Gain']);
      assert.deepEqual(app.data.curves.map(c => c.unit), ['Hz', 'dB']);
      assert.deepEqual(Array.from(app.data.curves[0]), [1000, 2500.5]);
      assert.deepEqual(Array.from(app.data.curves[1]), [-3.2, -12.4]);
    });
  });

  describe('P1 — Directives sep=, commentaires #, cellules multilignes, colonnes vides et unités IUPAC', () => {
    it('gère la directive Excel sep=; en première ligne', async () => {
      const app = createMockApp();
      const io = new IOManager(app);
      const csv = 'sep=;\r\nt (s);U (V)\r\n0;1,5\r\n1;3,0\r\n';
      await io.loadFile(makeBinaryFile('excel_sep.csv', csv));

      assert.deepEqual(app.data.curves.map(c => c.title), ['t', 'U']);
      assert.deepEqual(app.data.curves.map(c => c.unit), ['s', 'V']);
      assert.deepEqual(Array.from(app.data.curves[0]), [0, 1]);
      assert.deepEqual(Array.from(app.data.curves[1]), [1.5, 3]);
    });

    it('ignore les commentaires # en tête et récupère un en-tête numpy.savetxt (# t, U)', async () => {
      const app = createMockApp();
      const io = new IOManager(app);
      const csv = '# Acquisition oscilloscope\n# Date: 2026-01-10\n# t (s), U (V)\n0.0, 0.5\n0.2, 1.5\n';
      await io.loadFile(makeBinaryFile('numpy_out.csv', csv));

      assert.deepEqual(app.data.curves.map(c => c.title), ['t', 'U']);
      assert.deepEqual(app.data.curves.map(c => c.unit), ['s', 'V']);
      assert.deepEqual(Array.from(app.data.curves[0]), [0, 0.2]);
      assert.deepEqual(Array.from(app.data.curves[1]), [0.5, 1.5]);
    });

    it('aplatit les cellules multilignes entre guillemets et supprime les colonnes fantômes de ";" terminal', async () => {
      const app = createMockApp();
      const io = new IOManager(app);
      const csv = '"Temps\n(s)";"Tension\n(V)";\r\n0;1,2;\r\n1;2,4;\r\n';
      await io.loadFile(makeBinaryFile('excel_multiline.csv', csv));

      assert.equal(app.data.curves.length, 2, 'Aucune colonne fantôme Colonne3 ne doit être créée');
      assert.deepEqual(app.data.curves.map(c => c.title), ['Temps', 'Tension']);
      assert.deepEqual(app.data.curves.map(c => c.unit), ['s', 'V']);
      assert.deepEqual(Array.from(app.data.curves[0]), [0, 1]);
      assert.deepEqual(Array.from(app.data.curves[1]), [1.2, 2.4]);
    });

    it('extrait les unités au format IUPAC "Grandeur / unité"', async () => {
      const app = createMockApp();
      const io = new IOManager(app);
      const csv = 'Temps / s;Tension / V\n0;2.5\n1;5.0\n';
      await io.loadFile(makeBinaryFile('iupac.csv', csv));

      assert.deepEqual(app.data.curves.map(c => c.title), ['Temps', 'Tension']);
      assert.deepEqual(app.data.curves.map(c => c.unit), ['s', 'V']);
    });

    it('gère "sep=;" entre guillemets et les commentaires # en milieu de fichier (sans casser #DIV/0!)', async () => {
      const app = createMockApp();
      const io = new IOManager(app);
      const csv = [
        '"sep=;"',
        't (s);U (V)',
        '0;1,2',
        '# Pause acquisition, changement de calibre',
        '1;#DIV/0!',
        '2;3,6'
      ].join('\r\n');

      const parsed = parseTabularText(csv);
      assert.equal(parsed.skippedComments, 1);

      await io.loadFile(makeBinaryFile('mid_comments.csv', csv));
      assert.deepEqual(app.data.curves.map(c => c.title), ['t', 'U']);
      assert.deepEqual(app.data.curves.map(c => c.unit), ['s', 'V']);
      assert.deepEqual(Array.from(app.data.curves[0]), [0, 1, 2]);
      assert.deepEqual(Array.from(app.data.curves[1]), [1.2, null, 3.6]);
    });

    it('saute les préambules de métadonnées d\'oscilloscope (sans #) tout en gardant en-têtes et unités', async () => {
      const app = createMockApp();
      const io = new IOManager(app);
      const oscilloCsv = [
        'Record Length,1000',
        'Sample Interval,0.0001',
        'Trigger Point,0',
        'Source,CH1',
        't,CH1',
        's,V',
        '0.0,0.02',
        '0.0001,0.15',
        '0.0002,0.28'
      ].join('\n');

      const parsed = parseTabularText(oscilloCsv);
      assert.equal(parsed.skippedPreamble, 4);

      await io.loadFile(makeBinaryFile('rigol.csv', oscilloCsv));
      assert.deepEqual(app.data.curves.map(c => c.title), ['t', 'CH1']);
      assert.deepEqual(app.data.curves.map(c => c.unit), ['s', 'V']);
      assert.deepEqual(Array.from(app.data.curves[0]), [0, 0.0001, 0.0002]);
      assert.deepEqual(Array.from(app.data.curves[1]), [0.02, 0.15, 0.28]);
    });

    it('saute un préambule de lignes de titre (même majoritaires) au-dessus d\'un tableau multi-colonnes', async () => {
      const app = createMockApp();
      const io = new IOManager(app);
      const csv = [
        'TP Physique - Chute libre',
        'Classe : Terminale',
        'Date : 16/12/2026',
        'Auteur : Prof',
        't (s);x (m);y (m)',
        '0;0;1,5',
        '0,1;0,2;1,45'
      ].join('\n');

      const parsed = parseTabularText(csv);
      assert.equal(parsed.delimiter, ';');
      assert.equal(parsed.skippedPreamble, 4);

      await io.loadFile(makeBinaryFile('avec_titre.csv', csv));
      assert.deepEqual(app.data.curves.map(c => c.title), ['t', 'x', 'y']);
      assert.deepEqual(app.data.curves.map(c => c.unit), ['s', 'm', 'm']);
      assert.deepEqual(Array.from(app.data.curves[0]), [0, 0.1]);
      assert.deepEqual(Array.from(app.data.curves[2]), [1.5, 1.45]);
    });

    it('saute une seule ligne de titre sans casser une ligne d\'unités partielle', async () => {
      const appTitle = createMockApp();
      const ioTitle = new IOManager(appTitle);
      await ioTitle.loadFile(makeBinaryFile('un_titre.csv', 'Expérience 1\nt (s);x (m);y (m)\n0;0;1,5\n0,1;0,2;1,4\n'));
      assert.deepEqual(appTitle.data.curves.map(c => c.title), ['t', 'x', 'y']);
      assert.deepEqual(appTitle.data.curves.map(c => c.unit), ['s', 'm', 'm']);

      // Vérifie qu'une ligne d'unités partielle (t;n / s;) n'est PAS prise pour un préambule
      const appPartialUnit = createMockApp();
      const ioPartialUnit = new IOManager(appPartialUnit);
      await ioPartialUnit.loadFile(makeBinaryFile('unite_partielle.csv', 't;n\ns;\n0;1\n1;2\n'));
      assert.deepEqual(appPartialUnit.data.curves.map(c => c.title), ['t', 'n']);
      assert.deepEqual(appPartialUnit.data.curves.map(c => c.unit), ['s', '']);
      assert.deepEqual(Array.from(appPartialUnit.data.curves[0]), [0, 1]);
    });

    it('protège les unités déjà extraites en ligne 1 si la 1re ligne de mesures contient un texte imprévu', async () => {
      const app = createMockApp();
      const io = new IOManager(app);
      const csv = 't (s);U (V)\n0;hors gamme\n1;2,5\n';

      await io.loadFile(makeBinaryFile('erreur_mesure.csv', csv));
      assert.deepEqual(app.data.curves.map(c => c.title), ['t', 'U']);
      assert.deepEqual(app.data.curves.map(c => c.unit), ['s', 'V']);
      assert.deepEqual(Array.from(app.data.curves[0]), [0, 1]);
      assert.deepEqual(Array.from(app.data.curves[1]), [null, 2.5]);
    });
  });

  describe('Extension .txt et presse-papiers polyvalent (loadClipboard / isTabularData)', () => {
    it('accepte un fichier .txt tabulaire (ex: Arduino / EXAO séparé par espaces ou tabulations)', async () => {
      const app = createMockApp();
      const io = new IOManager(app);
      const txt = 't x y\n0.0 0.1 1.5\n0.1 0.2 1.4\n0.2 0.3 1.2\n';

      await io.loadFile(makeBinaryFile('arduino.txt', txt, 'text/plain'));

      assert.deepEqual(app.data.curves.map(c => c.title), ['t', 'x', 'y']);
      assert.deepEqual(Array.from(app.data.curves[0]), [0, 0.1, 0.2]);
      assert.deepEqual(Array.from(app.data.curves[2]), [1.5, 1.4, 1.2]);
    });

    it('rejette un fichier .txt de prose non numérique sans réinitialiser la session active', async () => {
      const app = createMockApp();
      const existing = app.addCurve('oldX', 's');
      existing.push(1, 2);
      const io = new IOManager(app);

      const prose = 'Compte rendu de TP\nCeci est un texte libre sans données.\n';
      await assert.rejects(
        () => io.loadFile(makeBinaryFile('notes.txt', prose, 'text/plain')),
        /données tabulaires numériques/
      );
      assert.equal(app.resetCount, 0);
      assert.equal(app.data.curves[0].title, 'oldX');
    });

    it('accepte le collage de CSV (; ou ,) et de tableaux séparés par espaces, tout en rejetant la prose', () => {
      assert.equal(isTabularData('t;U\n0;1,2\n1;2,4'), true);
      assert.equal(isTabularData('t,U\n0,1.2\n1,2.4'), true);
      assert.equal(isTabularData('0 1.2\n1 2.4\n2 3.6'), true);
      assert.equal(isTabularData('Bonjour le monde\nSalut les amis'), false);
      assert.equal(isTabularData('Bonjour, comment vas-tu ?\nTrès bien, merci beaucoup.'), false);

      const app = createMockApp();
      const io = new IOManager(app);
      io.loadClipboard('t (s);U (V)\n0;1,2\n1;2,4');
      assert.deepEqual(app.data.curves.map(c => c.title), ['t', 'U']);
      assert.deepEqual(app.data.curves.map(c => c.unit), ['s', 'V']);
      assert.deepEqual(Array.from(app.data.curves[1]), [1.2, 2.4]);
    });

    it('accepte le collage presse-papiers Excel contenant des cellules multilignes entre guillemets', () => {
      const app = createMockApp();
      const io = new IOManager(app);
      const excelClipboard = '"Temps\n(s)"\t"Tension\n(V)"\r\n0\t1,2\r\n1\t2,4';

      assert.equal(isTabularData(excelClipboard), true);
      io.loadClipboard(excelClipboard);
      assert.deepEqual(app.data.curves.map(c => c.title), ['Temps', 'Tension']);
      assert.deepEqual(app.data.curves.map(c => c.unit), ['s', 'V']);
      assert.deepEqual(Array.from(app.data.curves[0]), [0, 1]);
      assert.deepEqual(Array.from(app.data.curves[1]), [1.2, 2.4]);
    });
  });

  describe('Cas réels Phase 4 (pandas, Phyphox, délimiteur |, doublons, Blob sans BOM, Tracker)', () => {
    it('importe un export pandas.to_csv() avec colonne d\'index sans en-tête (,t,U)', async () => {
      const app = createMockApp();
      const io = new IOManager(app);
      const pandasCsv = ',t,U\n0,0.0,1.2\n1,0.5,2.4\n2,1.0,3.6\n';

      await io.loadFile(makeBinaryFile('pandas.csv', pandasCsv));
      assert.deepEqual(app.data.curves.map(c => c.title), ['Colonne1', 't', 'U']);
      assert.deepEqual(Array.from(app.data.curves[0]), [0, 1, 2]);
      assert.deepEqual(Array.from(app.data.curves[1]), [0, 0.5, 1]);
      assert.deepEqual(Array.from(app.data.curves[2]), [1.2, 2.4, 3.6]);
    });

    it('importe un export Phyphox avec en-têtes entre guillemets et unités composées', async () => {
      const app = createMockApp();
      const io = new IOManager(app);
      const phyphoxCsv = [
        '"Time (s)","Linear Acceleration x (m/s^2)","Absolute acceleration (m/s^2)"',
        '0.000000000E0,-1.23456E-1,9.81000E0',
        '1.000000000E-2,2.50000E-1,9.85000E0'
      ].join('\n');

      await io.loadFile(makeBinaryFile('phyphox.csv', phyphoxCsv));
      assert.deepEqual(app.data.curves.map(c => c.title), ['Time', 'LinearAccelerationX', 'AbsoluteAcceleration']);
      assert.deepEqual(app.data.curves.map(c => c.unit), ['s', 'm/s^2', 'm/s^2']);
      assert.deepEqual(Array.from(app.data.curves[0]), [0, 0.01]);
      assert.deepEqual(Array.from(app.data.curves[1]), [-0.123456, 0.25]);
      assert.deepEqual(Array.from(app.data.curves[2]), [9.81, 9.85]);
    });

    it('détecte le délimiteur pipe "|" et déduplique les en-têtes identiques (t;t)', async () => {
      const appPipe = createMockApp();
      const ioPipe = new IOManager(appPipe);
      await ioPipe.loadFile(makeBinaryFile('pipe.csv', 't (s)|U (V)\n0|1.2\n1|2.4\n'));
      assert.deepEqual(appPipe.data.curves.map(c => c.title), ['t', 'U']);
      assert.deepEqual(appPipe.data.curves.map(c => c.unit), ['s', 'V']);
      assert.deepEqual(Array.from(appPipe.data.curves[1]), [1.2, 2.4]);

      const appDup = createMockApp();
      const ioDup = new IOManager(appDup);
      await ioDup.loadFile(makeBinaryFile('doublons.csv', 't;t;U\n0;10;1,5\n1;20;3,0\n'));
      assert.deepEqual(appDup.data.curves.map(c => c.title), ['t', 't2', 'U']);
      assert.deepEqual(Array.from(appDup.data.curves[0]), [0, 1]);
      assert.deepEqual(Array.from(appDup.data.curves[1]), [10, 20]);
    });

    it('saveFile() génère un Blob avec BOM en profil excel-fr et SANS BOM en profil standard (Python)', async () => {
      const app = createMockApp();
      const t = app.addCurve('t', 's'); t.push(0, 0.5);
      const u = app.addCurve('U', 'V'); u.push(1.2, 2.4);
      const io = new IOManager(app);

      const capturedBlobs = [];
      const downloadedNames = [];
      const origCreateObjectURL = URL.createObjectURL;
      const origRevokeObjectURL = URL.revokeObjectURL;
      const origCreateElement = document.createElement;
      URL.createObjectURL = (blob) => {
        capturedBlobs.push(blob);
        return 'blob:mock';
      };
      URL.revokeObjectURL = () => {};
      document.createElement = (tag) => {
        if (tag === 'a') {
          const anchor = { href: '', download: '', click() { downloadedNames.push(this.download); } };
          return anchor;
        }
        return origCreateElement.call(document, tag);
      };

      try {
        io.saveFile('mesures_fr.csv', 'csv', { profile: 'excel-fr', unitFormat: 'parentheses' });
        io.saveFile('mesures_py.csv', 'csv', { profile: 'standard', unitFormat: 'none' });

        assert.equal(capturedBlobs.length, 2);
        assert.deepEqual(downloadedNames, ['mesures_fr.csv', 'mesures_py.csv']);
        const bytesFr = new Uint8Array(await capturedBlobs[0].arrayBuffer());
        assert.equal(bytesFr[0], 0xEF, 'Le Blob excel-fr doit commencer par le BOM UTF-8');
        assert.equal(bytesFr[1], 0xBB);
        assert.equal(bytesFr[2], 0xBF);
        const textFr = await capturedBlobs[0].text();
        assert.ok(textFr.replace(/^\uFEFF/, '').startsWith('t (s);U (V)\r\n0;1,2\r\n0,5;2,4'));

        const bytesPy = new Uint8Array(await capturedBlobs[1].arrayBuffer());
        assert.notEqual(bytesPy[0], 0xEF, 'Le Blob standard (Python) ne doit PAS contenir de BOM UTF-8');
        const textPy = await capturedBlobs[1].text();
        assert.equal(textPy.startsWith('\uFEFF'), false);
        assert.equal(textPy, 't,U\r\n0,1.2\r\n0.5,2.4');
      } finally {
        URL.createObjectURL = origCreateObjectURL;
        URL.revokeObjectURL = origRevokeObjectURL;
        document.createElement = origCreateElement;
      }
    });

    it('Round-Trip Tracker (2 objets dont 1 occulté) -> exportToCSV (FR et Python) -> Grapher sans décalage', async () => {
      const t = new Serie('t', 's'); t.setData([0, 0.04, 0.08]);
      const x1 = new Serie('x1', 'm'); x1.setData([0.1, 0.2, 0.3]);
      const x2 = new Serie('x2', 'm'); x2.setData([0.5, '', 0.65]);

      for (const profile of ['excel-fr', 'standard']) {
        const csv = exportToCSV([t, x1, x2], { rowMustBeComplete: false, unitFormat: 'parentheses', profile });
        const app = createMockApp();
        const io = new IOManager(app);
        await io.loadFile(makeBinaryFile(`tracker_${profile}.csv`, csv));

        assert.deepEqual(app.data.curves.map(c => c.title), ['t', 'x1', 'x2']);
        assert.deepEqual(app.data.curves.map(c => c.unit), ['s', 'm', 'm']);
        assert.deepEqual(Array.from(app.data.curves[0]), [0, 0.04, 0.08]);
        assert.deepEqual(Array.from(app.data.curves[1]), [0.1, 0.2, 0.3]);
        assert.deepEqual(Array.from(app.data.curves[2]), [0.5, null, 0.65]);
      }
    });
  });

  describe('Round-Trips complets (Grapher / Tracker / Audio -> CSV Excel FR & Python -> Grapher)', () => {
    it('Grapher -> generateCSV(excel-fr et standard) -> loadCSVFile préserve valeurs, unités et trous (null)', async () => {
      const appSrc = createMockApp();
      const t = appSrc.addCurve('t', 's'); t.push(0, 0.5, 1.0);
      const u = appSrc.addCurve('U', 'V'); u.push(1.5, null, 4.25);
      const v = appSrc.addCurve('v', 'm/s'); v.push(NaN, 2.0, Infinity);
      const ioSrc = new IOManager(appSrc);

      // Profil Excel FR (2 lignes d'en-tête)
      const csvFr = ioSrc.generateCSV(undefined, 'row', { profile: 'excel-fr' });
      assert.ok(csvFr.includes('0,5;'));
      assert.equal(csvFr.includes('NaN'), false);
      assert.equal(csvFr.includes('Infinity'), false);

      const appDstFr = createMockApp();
      const ioDstFr = new IOManager(appDstFr);
      await ioDstFr.loadFile(makeBinaryFile('export_fr.csv', '\uFEFF' + csvFr));
      assert.deepEqual(appDstFr.data.curves.map(c => c.title), ['t', 'U', 'v']);
      assert.deepEqual(appDstFr.data.curves.map(c => c.unit), ['s', 'V', 'm/s']);
      assert.deepEqual(Array.from(appDstFr.data.curves[0]), [0, 0.5, 1]);
      assert.deepEqual(Array.from(appDstFr.data.curves[1]), [1.5, null, 4.25]);
      assert.deepEqual(Array.from(appDstFr.data.curves[2]), [null, 2, null]);

      // Profil Python / Standard (sans unités, virgule séparateur, point décimal, sans BOM)
      const csvPy = ioSrc.generateCSV(undefined, 'none', { profile: 'standard' });
      assert.equal(csvPy.startsWith('\uFEFF'), false);
      assert.ok(csvPy.startsWith('t,U,v\r\n0,1.5,\r\n0.5,,2\r\n1,4.25,'));

      const appDstPy = createMockApp();
      const ioDstPy = new IOManager(appDstPy);
      await ioDstPy.loadFile(makeBinaryFile('export_py.csv', csvPy));
      assert.deepEqual(appDstPy.data.curves.map(c => c.title), ['t', 'U', 'v']);
      assert.deepEqual(Array.from(appDstPy.data.curves[0]), [0, 0.5, 1]);
      assert.deepEqual(Array.from(appDstPy.data.curves[1]), [1.5, null, 4.25]);
      assert.deepEqual(Array.from(appDstPy.data.curves[2]), [null, 2, null]);
    });

    it('Audio (signal + FFT de longueurs inégales) -> exportToCSV -> Grapher sans décalage', async () => {
      const t = new Serie('Temps', 's'); t.setData([0, 0.001, 0.002, 0.003]);
      const a = new Serie('Amplitude', 'u.a.'); a.setData([0, 0.8, 0, -0.8]);
      const f = new Serie('Fréquence', 'Hz'); f.setData([0, 250]);
      const s = new Serie('Amplitude spectrale', 'u.a.'); s.setData([0.05, 0.9]);

      const csv = exportToCSV([t, a, f, s], { rowMustBeComplete: false, unitFormat: 'parentheses', profile: 'excel-fr' });
      const app = createMockApp();
      const io = new IOManager(app);
      await io.loadFile(makeBinaryFile('audio.csv', csv));

      assert.deepEqual(app.data.curves.map(c => c.title), ['Temps', 'Amplitude', 'Fréquence', 'AmplitudeSpectrale']);
      assert.deepEqual(app.data.curves.map(c => c.unit), ['s', 'u.a.', 'Hz', 'u.a.']);
      assert.deepEqual(Array.from(app.data.curves[0]), [0, 0.001, 0.002, 0.003]);
      assert.deepEqual(Array.from(app.data.curves[2]), [0, 250, null, null]);
      assert.deepEqual(Array.from(app.data.curves[3]), [0.05, 0.9, null, null]);
    });
  });

  describe('parseCSVBuffer & parseTabularText — API utilitaires', () => {
    it('retourne l\'encodage détecté et le nombre de commentaires ignorés', () => {
      const buf = new TextEncoder().encode('# commentaire\n# autre\nt;U\n0;1\n');
      const parsed = parseCSVBuffer(buf);
      assert.equal(parsed.encoding, 'utf-8');
      assert.equal(parsed.skippedComments, 2);
      assert.deepEqual(parsed.rows, [['t', 'U'], ['0', '1']]);

      const empty = parseTabularText('   \n  ');
      assert.deepEqual(empty.rows, []);
    });
  });
});
