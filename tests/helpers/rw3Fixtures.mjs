import { encodeRW3Bytes } from '../../common/modules/rw3.js';

/**
 * Convertit un tableau de lignes en ArrayBuffer binaire natif Regressi Windows
 * (1 octet/caractère selon UnicodeVersRW3 + fins de ligne CRLF).
 * @param {string[]} lines
 * @returns {ArrayBuffer}
 */
export function makeRegressiBinaryBuffer(lines) {
  const bytes = encodeRW3Bytes(lines.join('\n'));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

/**
 * Fixture 1 : Chute libre / projectile avec variables indicées (v_x, v_y, E_c, E_p, E_m),
 * constantes en doublon entre VALEUR CONST et MEMO GRANDEURS, unités dans UNITE VAR (GENRE 1 & 2),
 * encodage binaire natif Regressi.
 */
export function fixtureChuteLibreIndexed() {
  return makeRegressiBinaryBuffer([
    'EVARISTE REGRESSI WINDOWS 1.0',
    '£8 NOM VAR',
    't',
    'x',
    'y',
    'v_x',
    'v_y',
    'E_c',
    'E_p',
    'E_m',
    '£8 GENRE VAR',
    '0',
    '0',
    '0',
    '2',
    '2',
    '1',
    '1',
    '1',
    '£8 UNITE VAR',
    's',
    'm',
    'm',
    'm.s⁻¹',
    'm.s⁻¹',
    'J',
    'J',
    'J',
    '£2 NOM CONST',
    'm',
    'g',
    '£2 UNITE CONST',
    'kg',
    'm.s⁻²',
    '£1 TRIGO',
    '0',
    '£8 MEMO GRANDEURS',
    "'Étude énergétique d'un projectile",
    'm = 0,2',
    'g = 9.81',
    'v_x = diff(x, t)',
    'v_y = diff(y, t)',
    'E_c = 0.5 * m * (v_x^2 + v_y^2)',
    'E_p = m * g * y',
    'E_m = E_c + E_p',
    '£0 GRAPHE VAR',
    '&3 X',
    't',
    't',
    't',
    '&3 Y',
    'E_c',
    'E_p',
    'E_m',
    '£1 PAGE COMMENT',
    'Essai balle de golf',
    '&2 VALEUR CONST',
    '0,2',
    '9,81',
    '&5 VALEUR VAR',
    '0,0\t0,0\t2,000',
    '0,1\t0,2\t1,951',
    '0,2\t0,4\t1,804',
    '0,3\t0,6\t1,559',
    '0,4\t0,8\t1,216',
    '&2 OPTIONS',
    '1',
    '1'
  ]);
}

/**
 * Fixture 2 : Pendule / Optique en degrés (TRIGO = 1) avec lettres grecques Regressi (θ, σ, Ω)
 * et un bloc MODELISATION + GRAPHE CONST secondaire qui ne doit pas polluer GRAPHE VAR.
 */
export function fixtureOptiquePenduleDegres() {
  return makeRegressiBinaryBuffer([
    'EVARISTE REGRESSI WINDOWS 1.0',
    '£4 NOM VAR',
    't',
    'θ',
    'sinTheta',
    'σ',
    '£4 GENRE VAR',
    '0',
    '0',
    '1',
    '0',
    '£4 UNITE VAR',
    's',
    '°',
    '',
    'mS/cm',
    '£1 NOM CONST',
    'R',
    '£1 UNITE CONST',
    'Ω',
    '£1 TRIGO',
    '1',
    '£2 MEMO GRANDEURS',
    'sinTheta = sin(θ)',
    '',
    '£1 MODELISATION',
    'θ=a*cos(w*t+phi)',
    '£0 GRAPHE VAR',
    '&2 X',
    't',
    't',
    '&2 Y',
    'θ',
    'sinTheta',
    '£0 GRAPHE CONST',
    '&1 X',
    'R',
    '&1 Y',
    'R',
    '£0 STATISTIQUE',
    '&1 X',
    'σ',
    '&1 Y',
    't',
    '£1 PAGE COMMENT',
    'Mesures en degrés',
    '&1 VALEUR CONST',
    '4700',
    '&3 VALEUR VAR',
    '0\t0\t1,2',
    '0,5\t30\t1,5',
    '1,0\t90\t1,8'
  ]);
}

/**
 * Fixture 3 : Fichier Regressi multi-pages (3 pages RC avec constantes R et C différentes).
 */
export function fixtureMultiPagesRC() {
  return makeRegressiBinaryBuffer([
    'EVARISTE REGRESSI WINDOWS 1.0',
    '£3 NOM VAR',
    't',
    'U_C',
    'i',
    '£3 GENRE VAR',
    '0',
    '0',
    '1',
    '£3 UNITE VAR',
    's',
    'V',
    'A',
    '£2 NOM CONST',
    'R',
    'C',
    '£2 UNITE CONST',
    'Ω',
    'µF',
    '£1 TRIGO',
    '0',
    '£1 MEMO GRANDEURS',
    'i = U_C / R',
    '£0 GRAPHE VAR',
    '&1 X',
    't',
    '&1 Y',
    'U_C',
    '£1 PAGE COMMENT',
    'Essai R=1k',
    '&2 VALEUR CONST',
    '1000',
    '10',
    '&3 VALEUR VAR',
    '0\t5,0',
    '0,01\t1,84',
    '0,02\t0,68',
    '£1 PAGE COMMENT',
    'Essai R=2k',
    '&2 VALEUR CONST',
    '2000',
    '10',
    '&2 VALEUR VAR',
    '0\t5,0',
    '0,02\t1,84',
    '£1 PAGE COMMENT',
    'Essai R=4.7k',
    '&2 VALEUR CONST',
    '4700',
    '22',
    '&4 VALEUR VAR',
    '0\t5,0',
    '0,05\t3,10',
    '0,10\t1,90',
    '0,15\t1,18'
  ]);
}

/**
 * Fixture 4 : Syntaxes mathématiques Regressi variées (**, sqr, integ, tg, arctg, sh, ch, th, lg, ent, sign, d()/d(), diff(,,2), :=, commentaires ; et ' collé).
 */
export function fixtureSyntaxesRegressi() {
  return makeRegressiBinaryBuffer([
    'EVARISTE REGRESSI WINDOWS 1.0',
    '£2 NOM VAR',
    't',
    'y',
    '£2 GENRE VAR',
    '0',
    '0',
    '£2 UNITE VAR',
    's',
    'm',
    '£1 TRIGO',
    '0',
    '£15 MEMO GRANDEURS',
    '; Commentaire point-virgule Regressi',
    'p1 := t**2',
    "p2 = sqr(t)'commentaire collé",
    'vit = d(y)/d(t)',
    'acc = diff(y, t, 2)',
    'prim = integ(y, t)',
    'valTg = tg(0.5)',
    'valArctg = arctg(1)',
    'valSh = sh(0)',
    'valCh = ch(0)',
    'valTh = th(0)',
    'valLg = lg(100)',
    'valEnt = ent(3.7)',
    'valSign = sign(y - 2)',
    'FOR i=1 TO N',
    '£1 PAGE COMMENT',
    '',
    '&5 VALEUR VAR',
    '0\t0',
    '1\t1',
    '2\t4',
    '3\t9',
    '4\t16'
  ]);
}

/**
 * Fixture 5 : Cellules vides, NaN, sentinelle historique 1e-26, et tabulation finale.
 */
export function fixtureCellulesVidesEtSentinelles() {
  return makeRegressiBinaryBuffer([
    'EVARISTE REGRESSI WINDOWS 1.0',
    '£3 NOM VAR',
    't',
    'x1',
    'x2',
    '£3 GENRE VAR',
    '0',
    '0',
    '0',
    '£3 UNITE VAR',
    's',
    'm',
    'm',
    '£1 PAGE COMMENT',
    '',
    '&6 VALEUR VAR',
    '0\t1,5\t2,5\t',
    '0,1\t\t3,5',
    '\t4,5\t5,5',
    '0,3\tNaN\t1e-26',
    '0,4\t6,5\t',
    '\t\t'
  ]);
}

/**
 * Fixture 6 : Fichier adversarial / malformé (anti-boucle infinie : mots-clés NOM VAR / GENRE VAR / MEMO GRANDEURS sans nombre).
 */
export function fixtureAdversarialNoInfiniteLoop() {
  return makeRegressiBinaryBuffer([
    'EVARISTE REGRESSI WINDOWS 1.0',
    "' Attention : NOM VAR sans chiffre ici !",
    'GENRE VAR invalide',
    'UNITE VAR invalide',
    'MEMO GRANDEURS invalide',
    'NOM CONST invalide',
    'UNITE CONST invalide',
    '£2 NOM VAR',
    't',
    'U',
    '£2 GENRE VAR',
    '0',
    '0',
    '£2 UNITE VAR',
    's',
    'V',
    '£1 PAGE COMMENT',
    '',
    '&2 VALEUR VAR',
    '0\t1,2',
    '1\t2,4'
  ]);
}
