import '../helpers/setup.mjs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  RW3_BYTE_TO_UNICODE,
  encodeRW3Bytes,
  decodeRW3Bytes,
  decodeRW3Buffer,
  buildRW3Text
} from '../../common/modules/rw3.js';
import { parseRW3Buffer, moveUnitSuffixToLHS } from '../../grapher/modules/io/rw3Codec.js';
import { transliterateGreek, sanitizeSymbol, updateFormulasReferences } from '../../grapher/modules/io/formulaUtils.js';
import {
  makeRegressiBinaryBuffer,
  fixtureChuteLibreIndexed,
  fixtureOptiquePenduleDegres,
  fixtureMultiPagesRC,
  fixtureCellulesVidesEtSentinelles,
  fixtureAdversarialNoInfiniteLoop
} from '../helpers/rw3Fixtures.mjs';

describe('RW3 Codec Binaire & Encodage Regressi (common/modules/rw3.js)', () => {
  it('encodeRW3Bytes encode £ sur 1 octet (0xA3, jamais 0xC2 0xA3) et utilise CRLF', () => {
    const text = 'EVARISTE REGRESSI WINDOWS 1.0\n£2 NOM VAR\nt\nθ\n£2 UNITE VAR\ns\n°';
    const bytes = encodeRW3Bytes(text);

    // Vérifie l'absence de séquence UTF-8 0xC2 0xA3
    for (let i = 0; i < bytes.length - 1; i++) {
      assert.notEqual(
        bytes[i] === 0xC2 && bytes[i + 1] === 0xA3,
        true,
        'Ne doit jamais écrire £ en UTF-8 (0xC2 0xA3)'
      );
    }

    // Compte les octets 0xA3 (2 marqueurs £)
    const poundCount = Array.from(bytes).filter(b => b === 0xA3).length;
    assert.equal(poundCount, 2);

    // Vérifie les fins de ligne CRLF (\r\n)
    let crlfCount = 0;
    for (let i = 0; i < bytes.length - 1; i++) {
      if (bytes[i] === 0x0D && bytes[i + 1] === 0x0A) crlfCount++;
    }
    assert.equal(crlfCount, 6);

    // Vérifie les octets propriétaires Regressi : θ = 0x8C, ° = 0xB0
    assert.ok(bytes.includes(0x8C), 'θ doit être encodé en 0x8C');
    assert.ok(bytes.includes(0xB0), '° doit être encodé en 0xB0');
  });

  it('encodeRW3Bytes / decodeRW3Bytes préservent fidèlement les lettres grecques, exposants et accents', () => {
    const sample = 'αβγδεζηθλμνξπρστυφχψω ΓΔΘΛΞΠΣΦΨΩ µ°²³¹⁰⁻⁺ éèêàçôù';
    const bytes = encodeRW3Bytes(sample);
    const decoded = decodeRW3Bytes(bytes);

    // Vérifie les symboles critiques de physique-chimie
    for (const ch of ['α', 'β', 'γ', 'δ', 'ε', 'θ', 'λ', 'π', 'ρ', 'σ', 'τ', 'φ', 'ω', 'Δ', 'Θ', 'Σ', 'Ω', 'µ', '°', '²', '³', '¹', '⁰', '⁻', '⁺', 'é', 'è', 'à', 'ç']) {
      assert.ok(decoded.includes(ch), `Le caractère "${ch}" doit survivre au round-trip binaire RW3`);
    }
    assert.equal(RW3_BYTE_TO_UNICODE[0x8C], 'θ');
    assert.equal(RW3_BYTE_TO_UNICODE[0x8E], 'σ');
    assert.equal(RW3_BYTE_TO_UNICODE[0x9D], 'Ω');
    assert.equal(RW3_BYTE_TO_UNICODE[0xAA], '⁻');
  });

  it('decodeRW3Buffer gère CP1252/Regressi natif, UTF-8 pur, UTF-8 avec BOM et double encodage Â£', () => {
    // 1. Natif Regressi 1 octet
    const nativeBytes = encodeRW3Bytes('EVARISTE REGRESSI WINDOWS 1.0\n£1 NOM VAR\nσ\n£1 UNITE VAR\nΩ');
    const decNative = decodeRW3Buffer(nativeBytes);
    assert.ok(decNative.includes('£1 NOM VAR'));
    assert.ok(decNative.includes('σ'));
    assert.ok(decNative.includes('Ω'));

    // 2. UTF-8 pur
    const utf8Buf = new TextEncoder().encode('EVARISTE REGRESSI WINDOWS 1.0\n£1 NOM VAR\nθ\n');
    const decUtf8 = decodeRW3Buffer(utf8Buf);
    assert.ok(decUtf8.includes('£1 NOM VAR'));
    assert.ok(decUtf8.includes('θ'));

    // 3. UTF-8 avec BOM
    const bomBuf = new TextEncoder().encode('\uFEFFEVARISTE REGRESSI WINDOWS 1.0\n£1 NOM VAR\nt\n');
    const decBom = decodeRW3Buffer(bomBuf);
    assert.ok(decBom.startsWith('EVARISTE REGRESSI WINDOWS 1.0'));

    // 4. Double encodage UTF-8 contenant littéralement "Â£"
    const doubleEnc = new TextEncoder().encode('EVARISTE REGRESSI WINDOWS 1.0\nÂ£1 NOM VAR\nt\n');
    const decDouble = decodeRW3Buffer(doubleEnc);
    assert.ok(decDouble.includes('£1 NOM VAR'));
    assert.equal(decDouble.includes('Â£'), false);
  });

  it('buildRW3Text écrit NaN pour les cellules manquantes et respecte l\'ordre canonique Regressi', () => {
    const series = [
      { title: 't', unit: 's', type: 'x', length: 3, 0: 0, 1: 0.1, 2: 0.2 },
      { title: 'x1', unit: 'm', type: 'y', length: 3, 0: 1.0, 1: null, 2: 2.0 }
    ];
    const rw3 = buildRW3Text({ series, title: 'Test NaN', angleUnit: 'deg' });

    assert.ok(rw3.includes('£2 GENRE VAR\n0\n0\n'));
    assert.ok(rw3.includes('£1 TRIGO\n1\n'));
    assert.ok(rw3.includes('0,1\tNaN'));

    // Vérifie l'ordre : MEMO GRANDEURS et GRAPHE VAR AVANT PAGE COMMENT et VALEUR VAR
    assert.ok(rw3.indexOf('MEMO GRANDEURS') < rw3.indexOf('PAGE COMMENT'));
    assert.ok(rw3.indexOf('GRAPHE VAR') < rw3.indexOf('VALEUR VAR'));
  });
});

describe('RW3 Parseur (parseRW3Buffer) - Robustesse, cas limites et fidélité Regressi', () => {
  it('ne boucle jamais à l\'infini sur des lignes malformées contenant NOM VAR / GENRE VAR sans nombre', () => {
    const start = Date.now();
    const parsed = parseRW3Buffer(fixtureAdversarialNoInfiniteLoop());
    const elapsed = Date.now() - start;

    assert.ok(elapsed < 500, `Le parsing doit être rapide (${elapsed} ms)`);
    assert.deepEqual(parsed.columns.map(c => c.title), ['t', 'U']);
    assert.deepEqual(parsed.columns[0].values, [0, 1]);
    assert.deepEqual(parsed.columns[1].values, [1.2, 2.4]);
  });

  it('préserve l\'alignement exact des colonnes sur cellules vides (début, milieu, fin), NaN et sentinelle 1e-26', () => {
    const parsed = parseRW3Buffer(fixtureCellulesVidesEtSentinelles());

    assert.deepEqual(parsed.columns.map(c => c.title), ['t', 'x1', 'x2']);
    assert.deepEqual(parsed.columns[0].values, [0, 0.1, null, 0.3, 0.4, null]);
    assert.deepEqual(parsed.columns[1].values, [1.5, null, 4.5, null, 6.5, null]);
    assert.deepEqual(parsed.columns[2].values, [2.5, 3.5, 5.5, null, null, null]);
    assert.equal(parsed.warnings.truncatedColumns, false, 'Une tabulation finale ne doit pas déclencher un faux warning');
  });

  it('décode les grecs propriétaires Regressi (θ, σ, Ω), détecte TRIGO=deg et isole GRAPHE VAR de GRAPHE CONST / STATISTIQUE', () => {
    const parsed = parseRW3Buffer(fixtureOptiquePenduleDegres());

    assert.equal(parsed.angleUnit, 'deg');
    assert.deepEqual(parsed.columns.map(c => c.title), ['t', 'theta', 'sigma']);
    assert.deepEqual(parsed.columns.map(c => c.unit), ['s', '°', 'mS/cm']);
    assert.deepEqual(parsed.graphX, ['t', 't']);
    assert.deepEqual(parsed.graphY, ['theta', 'sinTheta']);
    assert.ok(parsed.finalText.includes('R_Ω = 4700'));
    assert.ok(parsed.finalText.includes('sinTheta = sin(theta)'));
    assert.equal(parsed.warnings.hasModels, true);
  });

  it('déduplique VALEUR CONST / MEMO GRANDEURS, préserve les variables indicées (v_x, E_c) et réinjecte les unités UNITE VAR', () => {
    const parsed = parseRW3Buffer(fixtureChuteLibreIndexed());

    // Pas de double définition de m ou g
    const mDefs = parsed.finalText.split('\n').filter(l => /^m(?:_|\s*=)/.test(l.trim()));
    const gDefs = parsed.finalText.split('\n').filter(l => /^g(?:_|\s*=)/.test(l.trim()));
    assert.equal(mDefs.length, 1, 'm ne doit pas être défini en doublon');
    assert.equal(gDefs.length, 1, 'g ne doit pas être défini en doublon');

    // Unités réinjectées depuis UNITE CONST et UNITE VAR
    assert.ok(parsed.finalText.includes('m_kg = 0,2'));
    assert.ok(parsed.finalText.includes('g_m.s⁻² = 9.81'));
    assert.ok(parsed.finalText.includes('vX_m.s⁻¹ = diff(x, t)'));
    assert.ok(parsed.finalText.includes('vY_m.s⁻¹ = diff(y, t)'));
    assert.ok(parsed.finalText.includes('EC_J = 0.5 * m * (vX^2 + vY^2)'));
    assert.ok(parsed.finalText.includes('EP_J = m * g * y'));
    assert.ok(parsed.finalText.includes('EM_J = EC + EP'));

    // GRAPHE VAR remappé vers les symboles propres
    assert.deepEqual(parsed.graphY, ['EC', 'EP', 'EM']);
  });

  it('extrait proprement toutes les pages d\'un fichier multi-pages avec leurs constantes respectives', () => {
    const parsed = parseRW3Buffer(fixtureMultiPagesRC());

    assert.equal(parsed.pages.length, 3);
    assert.equal(parsed.warnings.pageCount, 3);

    assert.equal(parsed.pages[0].comment, 'Essai R=1k');
    assert.equal(parsed.pages[0].rowCount, 3);
    assert.ok(parsed.pages[0].finalText.includes('R_Ω = 1000'));
    assert.ok(parsed.pages[0].finalText.includes('C_µF = 10'));
    assert.ok(parsed.pages[0].finalText.includes('i_A = UC / R'));

    assert.equal(parsed.pages[1].comment, 'Essai R=2k');
    assert.equal(parsed.pages[1].rowCount, 2);
    assert.ok(parsed.pages[1].finalText.includes('R_Ω = 2000'));

    assert.equal(parsed.pages[2].comment, 'Essai R=4.7k');
    assert.equal(parsed.pages[2].rowCount, 4);
    assert.ok(parsed.pages[2].finalText.includes('R_Ω = 4700'));
    assert.ok(parsed.pages[2].finalText.includes('C_µF = 22'));
  });

  it('gère un fichier EXAO tiers où VALEUR VAR contient toutes les colonnes sans MEMO GRANDEURS', () => {
    const buf = makeRegressiBinaryBuffer([
      'EVARISTE REGRESSI WINDOWS 1.0',
      '£3 NOM VAR',
      't',
      'x',
      'v',
      '£3 GENRE VAR',
      '0',
      '0',
      '1',
      '£3 UNITE VAR',
      's',
      'm',
      'm/s',
      '£1 PAGE COMMENT',
      '',
      '&2 VALEUR VAR',
      '0\t0\t1,5',
      '1\t1,5\t1,5'
    ]);
    const parsed = parseRW3Buffer(buf);
    assert.deepEqual(parsed.columns.map(c => c.title), ['t', 'x', 'v']);
    assert.deepEqual(parsed.columns[2].values, [1.5, 1.5]);
  });

  it('gère un fichier modèle de TP vierge (&0 VALEUR VAR)', () => {
    const buf = makeRegressiBinaryBuffer([
      'EVARISTE REGRESSI WINDOWS 1.0',
      '£2 NOM VAR',
      't',
      'x',
      '£2 GENRE VAR',
      '0',
      '0',
      '£2 UNITE VAR',
      's',
      'm',
      '£1 MEMO GRANDEURS',
      'v = diff(x, t)',
      '£1 PAGE COMMENT',
      'TP vierge',
      '&0 VALEUR VAR'
    ]);
    const parsed = parseRW3Buffer(buf);
    assert.deepEqual(parsed.columns.map(c => c.title), ['t', 'x']);
    assert.equal(parsed.pages[0].rowCount, 0);
    assert.ok(parsed.finalText.includes('v = diff(x, t)'));
  });

  it('moveUnitSuffixToLHS gère la syntaxe Regressi _unité en fin d\'expression et préserve les variables indicées (v_x, U_R)', () => {
    const known = new Set(['v_x', 'U_R', 'm', 'x', 't', 'Ec', 'I', 'P', 'Nbo']);
    // Variables indicées connues non mutées
    assert.equal(moveUnitSuffixToLHS('Ec = 0.5 * m * v_x^2', known), 'Ec = 0.5 * m * v_x^2');
    assert.equal(moveUnitSuffixToLHS('Ec = 0.5 * m * v_x', known), 'Ec = 0.5 * m * v_x');
    assert.equal(moveUnitSuffixToLHS('P = U_R * I', known), 'P = U_R * I');

    // Syntaxe officielle Regressi (compile.pas:3159) : _unité en fin de RHS
    assert.equal(moveUnitSuffixToLHS('v = diff(x, t)_m/s', known), 'v_m/s = diff(x, t)');
    assert.equal(moveUnitSuffixToLHS('v_x = diff(x, t)_m/s', known), 'v_x_m/s = diff(x, t)');
    assert.equal(moveUnitSuffixToLHS('Ec = 0.5 * m * v_x^2_J', known), 'Ec_J = 0.5 * m * v_x^2');
    assert.equal(moveUnitSuffixToLHS('g = 9.81_m.s⁻²', known), 'g_m.s⁻² = 9.81');
    assert.equal(moveUnitSuffixToLHS('T = t / Nbo_s', known), 'T_s = t / Nbo');
    assert.equal(moveUnitSuffixToLHS('c = n / V_mol.L⁻¹', known), 'c_mol.L⁻¹ = n / V');

    // Cas multi-termes historique
    assert.equal(moveUnitSuffixToLHS('Em = Ec_J + Ep_J', known), 'Em_J = Ec + Ep');
  });

  it('normalise les espaces internes des unités dans les formules (mol L⁻¹ -> mol.L⁻¹) et détecte uniteSI=1 avec préfixes non-SI', () => {
    const buf = makeRegressiBinaryBuffer([
      'EVARISTE REGRESSI WINDOWS 1.0',
      '£3 NOM VAR',
      't',
      'x',
      'c',
      '£3 GENRE VAR',
      '0',
      '0',
      '1',
      '£3 UNITE VAR',
      'ms',
      'cm',
      'mol L⁻¹',
      '£1 uniteSI',
      '1',
      '£2 MEMO GRANDEURS',
      'v = diff(x, t)_m.s⁻¹',
      'c = x / 10',
      '£1 PAGE COMMENT',
      '',
      '&2 VALEUR VAR',
      '0\t0',
      '1\t2'
    ]);

    const parsed = parseRW3Buffer(buf);
    assert.ok(parsed.finalText.includes('v_m.s⁻¹ = diff(x, t)'));
    assert.ok(parsed.finalText.includes('c_mol.L⁻¹ = x / 10'));
    assert.equal(parsed.warnings.hasUnitSIConversion, true);
  });

  it('transliterateGreek, sanitizeSymbol et updateFormulasReferences préservent les noms scientifiques et variables indicées', () => {
    assert.equal(transliterateGreek('Δt'), 'Deltat');
    const used = new Set();
    assert.equal(sanitizeSymbol('θ', used), 'theta');
    assert.equal(sanitizeSymbol('σ', used), 'sigma');
    assert.equal(sanitizeSymbol('v_x', used), 'vX');

    const updated = updateFormulasReferences('v_x = diff(x, t)\nv_x_m/s = diff(x, t)\nEc = 0.5 * m * v_x^2', { v_x: 'vX' });
    assert.equal(updated, 'vX = diff(x, t)\nvX_m/s = diff(x, t)\nEc = 0.5 * m * vX^2');
  });

  it('buildRW3Text déduplique les noms en collision après retrait d\'accents (e / é) et évite tout nom vide', () => {
    const s1 = Object.assign([0, 1], { title: 'e', unit: 'm' });
    const s2 = Object.assign([2, 3], { title: 'é', unit: 'm' });
    const s3 = Object.assign([4, 5], { title: '', unit: 's' });

    const text = buildRW3Text({
      series: [s1, s2, s3],
      graphX: 'e',
      graphY: ['é']
    });

    assert.ok(text.includes('£3 NOM VAR\ne\ne2\nvar3\n'), 'NOM VAR doit être unique et non vide');
    assert.ok(text.includes('&1 X\ne\n&1 Y\ne2\n'), 'GRAPHE VAR doit référencer le nom dédupliqué');
  });
});
