import '../helpers/setup.mjs';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import MEASUREMENT, { round } from '../../tracker/modules/measurement.js';
import { exportToPW, exportToCSV, exportToRW3, Serie } from '../../common/common.js';

describe('Tracker Measurement Module', () => {
  it('doit utiliser les timestamps réels quand ils sont fournis', () => {
    const measurement = new MEASUREMENT();
    const fakePlayer = {
      setFrame: () => {}
    };

    const mockDecodedVideo = {
      width: 1920,
      height: 1080,
      duration: 1000,
      frames: [{}, {}, {}, {}],
      timestamps: [0.0, 0.0333, 0.0667, 0.1000]
    };

    measurement.init(mockDecodedVideo, fakePlayer);

    assert.equal(measurement.series[0].length, 4);
    assert.equal(measurement.series[0][0], 0.0);
    assert.equal(measurement.series[0][1], 0.0333);
    assert.equal(measurement.series[0][2], 0.0667);
    assert.equal(measurement.series[0][3], 0.1000);
  });

  it('doit calculer le temps uniforme si les timestamps réels ne sont pas fournis (rétrocompatibilité)', () => {
    const measurement = new MEASUREMENT();
    const fakePlayer = {
      setFrame: () => {}
    };

    const mockDecodedVideo = {
      width: 1920,
      height: 1080,
      duration: 2000, // 2000 ms
      frames: [{}, {}, {}] // 3 frames -> 0, 2/3 s, 4/3 s
    };

    measurement.init(mockDecodedVideo, fakePlayer);

    assert.equal(measurement.series[0].length, 3);
    assert.equal(measurement.series[0][0], 0);
    assert.equal(measurement.series[0][1].toFixed(4), ((2000 / 3) * 1 / 1000).toFixed(4));
    assert.equal(measurement.series[0][2].toFixed(4), ((2000 / 3) * 2 / 1000).toFixed(4));
  });
});

describe('Tracker Scale & Étalonnage (scale.update)', () => {
  let measurement;
  let scaleInputElement;
  const originalQSOverride = global.__querySelectorOverride;

  const createDefaultMock = () => ({
    value: '1',
    textContent: '',
    style: {},
    classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
    addEventListener: () => {},
    removeEventListener: () => {},
    setAttribute: () => {},
    removeAttribute: () => {},
    appendChild: () => {},
    remove: () => {},
    children: []
  });

  beforeEach(() => {
    measurement = new MEASUREMENT();
    scaleInputElement = createDefaultMock();
    scaleInputElement.value = '1';

    global.__querySelectorOverride = (sel) => {
      if (sel === '#scale-input') return scaleInputElement;
      return createDefaultMock();
    };
  });

  afterEach(() => {
    global.__querySelectorOverride = originalQSOverride;
  });

  it('ne doit pas produire Infinity ou NaN si les points du segment sont identiques (dx=0, dy=0)', () => {
    measurement.scale.scaleSegment = { x1: 0.5, y1: 0.5, x2: 0.5, y2: 0.5 };
    scaleInputElement.value = '1';

    measurement.scale.update(1.777);

    assert.equal(Number.isFinite(measurement.scale.value), true, 'measurement.scale.value doit être fini');
    assert.equal(measurement.scale.value, 1, 'measurement.scale.value doit conserver la valeur par défaut 1');
    assert.equal(Number.isFinite(measurement.scale.getOrientedScaleX()), true);
    assert.equal(Number.isFinite(measurement.scale.getOrientedScaleY(1.777)), true);
  });

  it('doit réinitialiser le segment invalide à null si dx=0 et dy=0', () => {
    measurement.scale.scaleSegment = { x1: 0.5, y1: 0.5, x2: 0.5, y2: 0.5 };
    scaleInputElement.value = '1';

    measurement.scale.update(1.777);

    assert.equal(measurement.scale.scaleSegment.x1, null);
    assert.equal(measurement.scale.scaleSegment.y1, null);
    assert.equal(measurement.scale.scaleSegment.x2, null);
    assert.equal(measurement.scale.scaleSegment.y2, null);
  });

  it('ne doit pas produire Infinity ou NaN si la distance est quasi-nulle (inférieure au seuil minimal)', () => {
    measurement.scale.scaleSegment = { x1: 0.5, y1: 0.5, x2: 0.5 + 1e-7, y2: 0.5 };
    scaleInputElement.value = '1';

    measurement.scale.update(1.777);

    assert.equal(Number.isFinite(measurement.scale.value), true);
    assert.equal(measurement.scale.value, 1);
  });

  it('doit calculer correctement l\'échelle quand le segment et l\'input sont valides', () => {
    // x1=0.2, x2=0.7 (dx = 0.5), y1=0.4, y2=0.4 (dy = 0)
    // ratio = 1 -> dist = 0.5
    // scale-input = "2.5" -> value = 2.5 / 0.5 = 5.0
    measurement.scale.scaleSegment = { x1: 0.2, y1: 0.4, x2: 0.7, y2: 0.4 };
    scaleInputElement.value = '2.5';

    measurement.scale.update(1);

    assert.ok(Math.abs(measurement.scale.value - 5) < 1e-9, `Valeur attendue 5, reçu ${measurement.scale.value}`);
    assert.ok(Math.abs(measurement.scale.getOrientedScaleX() - 5) < 1e-9);
  });

  it('doit conserver la valeur par défaut si scale-input est non numérique ou <= 0', () => {
    measurement.scale.scaleSegment = { x1: 0.2, y1: 0.4, x2: 0.7, y2: 0.4 };
    
    // Valeur 0
    scaleInputElement.value = '0';
    measurement.scale.update(1);
    assert.equal(measurement.scale.value, 1);

    // Valeur négative
    scaleInputElement.value = '-2';
    measurement.scale.update(1);
    assert.equal(measurement.scale.value, 1);

    // Valeur invalide
    scaleInputElement.value = 'abc';
    measurement.scale.update(1);
    assert.equal(measurement.scale.value, 1);
  });

  it('ne doit pas corrompre prepareDownloadData() avec des coordonnées Infinity ou NaN en cas de segment nul', () => {
    const fakePlayer = { setFrame: () => {} };
    const mockDecodedVideo = {
      width: 1920,
      height: 1080,
      duration: 1000,
      frames: [{}, {}],
      timestamps: [0.0, 0.0333]
    };
    measurement.init(mockDecodedVideo, fakePlayer);

    // Point mesuré
    measurement.series[1][0] = 0.5; // x
    measurement.series[2][0] = 0.5; // y

    // Segment nul
    measurement.scale.scaleSegment = { x1: 0.5, y1: 0.5, x2: 0.5, y2: 0.5 };
    scaleInputElement.value = '1';

    const data = measurement.prepareDownloadData();

    // Vérifier que x et y ne sont pas Infinity ou NaN
    const xVal = data[1][0];
    const yVal = data[2][0];
    assert.equal(Number.isFinite(xVal), true, `xVal (${xVal}) doit être un nombre fini`);
    assert.equal(Number.isFinite(yVal), true, `yVal (${yVal}) doit être un nombre fini`);
  });

  it('doit préserver la valeur d\'échelle étalonnée si scale-input est temporairement vidé', () => {
    measurement.scale.scaleSegment = { x1: 0, y1: 0, x2: 0.5, y2: 0 };
    scaleInputElement.value = '2.5';
    measurement.scale.update(1);
    assert.equal(measurement.scale.value, 5);

    // Vidage temporaire du champ (ex: suppression de la saisie au clavier)
    scaleInputElement.value = '';
    measurement.scale.update(1);
    assert.equal(measurement.scale.value, 5, 'L\'échelle précédemment étalonnée doit être conservée');
  });

  it('doit préserver la valeur d\'échelle étalonnée si scale-input contient une valeur invalide (texte, négatif, zéro)', () => {
    measurement.scale.scaleSegment = { x1: 0, y1: 0, x2: 0.5, y2: 0 };
    scaleInputElement.value = '2.5';
    measurement.scale.update(1);
    assert.equal(measurement.scale.value, 5);

    // Saisie textuelle invalide
    scaleInputElement.value = 'abc';
    measurement.scale.update(1);
    assert.equal(measurement.scale.value, 5, 'L\'échelle doit être conservée en cas de texte invalide');

    // Saisie négative
    scaleInputElement.value = '-2';
    measurement.scale.update(1);
    assert.equal(measurement.scale.value, 5, 'L\'échelle doit être conservée en cas de valeur négative');

    // Saisie zéro
    scaleInputElement.value = '0';
    measurement.scale.update(1);
    assert.equal(measurement.scale.value, 5, 'L\'échelle doit être conservée en cas de valeur nulle');
  });

  it('doit accepter une virgule comme séparateur décimal (ex: \'1,5\' pour les claviers français)', () => {
    measurement.scale.scaleSegment = { x1: 0, y1: 0, x2: 0.5, y2: 0 }; // dist = 0.5
    scaleInputElement.value = '1,5';
    measurement.scale.update(1);

    // 1.5 / 0.5 = 3.0
    assert.equal(measurement.scale.value, 3);
    assert.equal(measurement.scale.getOrientedScaleX(), 3);
  });

  it('doit accepter une valeur décimale avec espaces et virgule (ex: \'  2,5  \')', () => {
    measurement.scale.scaleSegment = { x1: 0, y1: 0, x2: 0.5, y2: 0 }; // dist = 0.5
    scaleInputElement.value = '  2,5  ';
    measurement.scale.update(1);

    // 2.5 / 0.5 = 5.0
    assert.equal(measurement.scale.value, 5);
  });

  it('ne doit pas écraser l\'étalonnage lors de prepareDownloadData() si scale-input est temporairement vide', () => {
    const fakePlayer = { setFrame: () => {} };
    const mockDecodedVideo = {
      width: 1920,
      height: 1080,
      duration: 1000,
      frames: [{}, {}],
      timestamps: [0.0, 0.0333]
    };
    measurement.init(mockDecodedVideo, fakePlayer);

    measurement.series[1][0] = 0.5; // x
    measurement.series[2][0] = 0.5; // y

    // Étalonnage valide (dist = 0.5, input = 2 -> scale.value = 4)
    measurement.scale.scaleSegment = { x1: 0, y1: 0, x2: 0.5, y2: 0 };
    scaleInputElement.value = '2';
    measurement.scale.update(1);
    assert.equal(measurement.scale.value, 4);

    // Le champ est vidé
    scaleInputElement.value = '';
    const data = measurement.prepareDownloadData();

    // scale.value doit être préservée à 4
    assert.equal(measurement.scale.value, 4);
    // Coordonnée x doit être calculée avec scale = 4, pas scale = 1
    assert.equal(data[1][0], (0.5 - 0) * 4);
  });

  describe('Protection contre les valeurs d\'échelle négatives (d <= 0) et non-inversion des axes X et Y', () => {
    it('ne doit jamais inverser l\'orientation des axes X et Y en cas de saisie d\'une distance négative', () => {
      // Configuration étalonnage : segment horizontal de longueur 0.5
      // Origine par défaut : "topright" (X orienté vers la droite, Y orienté vers le haut)
      measurement.scale.scaleSegment = { x1: 0.1, y1: 0.2, x2: 0.6, y2: 0.2 };
      measurement.scale.origin.type = 'topright';

      // Saisie d'une distance négative d = -2.5
      scaleInputElement.value = '-2.5';
      measurement.scale.update(1);

      // 1. scale.value doit rester strictement positif (valeur par défaut 1 si aucun étalonnage antérieur)
      assert.ok(measurement.scale.value > 0, `scale.value (${measurement.scale.value}) doit être > 0`);
      assert.equal(measurement.scale.value, 1);

      // 2. L'axe X physique doit rester positif vers la droite (> 0)
      const scaleX = measurement.scale.getOrientedScaleX();
      assert.ok(scaleX > 0, `scaleX (${scaleX}) doit être strictement positif pour 'topright'`);

      // 3. L'axe Y physique doit rester positif vers le haut (négatif en coordonnées canvas car Y descend)
      const scaleY = measurement.scale.getOrientedScaleY(1);
      assert.ok(scaleY < 0, `scaleY (${scaleY}) doit être négatif en coordonnées canvas pour 'topright'`);
    });

    it('ne doit pas inverser l\'orientation des axes physiques pour les 4 quadrants d\'origine en cas de valeur négative', () => {
      measurement.scale.scaleSegment = { x1: 0, y1: 0, x2: 0.5, y2: 0 }; // dist = 0.5
      scaleInputElement.value = '2.0'; // Étalonnage initial valide -> scale.value = 4.0
      measurement.scale.update(1);
      assert.equal(measurement.scale.value, 4.0);

      // Saisie d'une distance négative
      scaleInputElement.value = '-5.0';
      measurement.scale.update(1);

      // La valeur 4.0 doit être conservée, jamais écrasée par une valeur négative
      assert.equal(measurement.scale.value, 4.0);

      const orientations = [
        { type: 'topright', expectedXSign: 1, expectedYSign: -1 },
        { type: 'downright', expectedXSign: 1, expectedYSign: 1 },
        { type: 'topleft', expectedXSign: -1, expectedYSign: -1 },
        { type: 'downleft', expectedXSign: -1, expectedYSign: 1 }
      ];

      for (const { type, expectedXSign, expectedYSign } of orientations) {
        measurement.scale.origin.type = type;
        const scaleX = measurement.scale.getOrientedScaleX();
        const scaleY = measurement.scale.getOrientedScaleY(1);

        assert.equal(Math.sign(scaleX), expectedXSign, `Signe X invalide pour ${type} : attendu ${expectedXSign}, reçu ${Math.sign(scaleX)}`);
        assert.equal(Math.sign(scaleY), expectedYSign, `Signe Y invalide pour ${type} : attendu ${expectedYSign}, reçu ${Math.sign(scaleY)}`);
      }
    });

    it('doit refuser l\'écrasement direct de scale.value par une valeur <= 0 via le setter', () => {
      // Étalonnage initial valide
      measurement.scale.value = 3.5;
      assert.equal(measurement.scale.value, 3.5);

      // Tentative d'assignation négative
      measurement.scale.value = -10;
      assert.equal(measurement.scale.value, 3.5, 'La valeur négative ne doit pas modifier scale.value');

      // Tentative d'assignation nulle
      measurement.scale.value = 0;
      assert.equal(measurement.scale.value, 3.5, 'La valeur nulle ne doit pas modifier scale.value');

      // Tentative d'assignation non finie
      measurement.scale.value = -Infinity;
      assert.equal(measurement.scale.value, 3.5, 'La valeur infinie négative ne doit pas modifier scale.value');
      measurement.scale.value = NaN;
      assert.equal(measurement.scale.value, 3.5, 'La valeur NaN ne doit pas modifier scale.value');
    });

    it('doit supporter le paramètre d dans scale.update(ratio, d) et rejeter les distances <= 0', () => {
      measurement.scale.scaleSegment = { x1: 0, y1: 0, x2: 0.5, y2: 0 }; // dist = 0.5

      // Appel avec paramètre direct d valide (numérique)
      measurement.scale.update(1, 2);
      assert.equal(measurement.scale.value, 4);

      // Appel avec paramètre direct d négatif
      measurement.scale.update(1, -3);
      assert.equal(measurement.scale.value, 4, 'scale.value doit conserver sa valeur valide précédente');

      // Appel avec paramètre direct d nul
      measurement.scale.update(1, 0);
      assert.equal(measurement.scale.value, 4, 'scale.value doit conserver sa valeur valide précédente');

      // Appel avec paramètre direct sous forme de chaîne avec virgule
      measurement.scale.update(1, '  1,5  ');
      assert.equal(measurement.scale.value, 3);
    });

    it('ne doit pas inverser les coordonnées physiques calculées dans les séries en cas de saisie négative', () => {
      const fakePlayer = { setFrame: () => {} };
      const mockDecodedVideo = {
        width: 1000,
        height: 1000,
        duration: 1000,
        frames: [{}, {}],
        timestamps: [0.0, 0.0333]
      };
      measurement.init(mockDecodedVideo, fakePlayer);

      // Origine au centre (0.5, 0.5), type "topright"
      measurement.scale.origin.x = 0.5;
      measurement.scale.origin.y = 0.5;
      measurement.scale.origin.type = 'topright';

      // Point à droite et au-dessus de l'origine :
      // Sur le canvas, droite = x > 0.5 (ex: 0.7), haut = y < 0.5 (ex: 0.3)
      measurement.series[1][0] = 0.7; // canvas x
      measurement.series[2][0] = 0.3; // canvas y

      // Étalonnage avec segment dist = 0.5 et d = 1.0 m -> scale.value = 2.0
      measurement.scale.scaleSegment = { x1: 0, y1: 0, x2: 0.5, y2: 0 };
      scaleInputElement.value = '1.0';
      measurement.scale.update(1);

      let data = measurement.prepareDownloadData();
      // x physique = (0.7 - 0.5) * (+2) = +0.4 > 0
      // y physique = (0.3 - 0.5) * (-2) = +0.4 > 0
      assert.ok(data[1][0] > 0, `X physique (${data[1][0]}) doit être positif`);
      assert.ok(data[2][0] > 0, `Y physique (${data[2][0]}) doit être positif`);

      // Maintenant, l'utilisateur tape une distance négative dans scale-input
      scaleInputElement.value = '-10.0';
      measurement.scale.update(1);

      data = measurement.prepareDownloadData();
      // Les coordonnées physiques X et Y ne doivent surtout pas être inversées (devenir négatives)
      assert.ok(data[1][0] > 0, `X physique (${data[1][0]}) ne doit pas s'inverser avec une saisie négative`);
      assert.ok(data[2][0] > 0, `Y physique (${data[2][0]}) ne doit pas s'inverser avec une saisie négative`);
      assert.ok(Math.abs(data[1][0] - 0.4) < 1e-9, `Attendu ~0.4, reçu ${data[1][0]}`);
      assert.ok(Math.abs(data[2][0] - 0.4) < 1e-9, `Attendu ~0.4, reçu ${data[2][0]}`);
    });
  });
});

describe('Tracker Unités & Étalonnage (isCalibrated et synchronisation)', () => {
  let measurement;
  let tableHeadMock;
  let tableBodyMock;
  let scaleInputElement;
  const originalQSOverride = global.__querySelectorOverride;
  const originalCreateElementOverride = global.__createElementOverride;

  const createMockTableHead = () => ({
    _innerHTML: '',
    children: [],
    get innerHTML() { return this._innerHTML; },
    set innerHTML(val) {
      this._innerHTML = val;
      if (val === '') this.children = [];
    },
    appendChild(child) {
      this.children.push(child);
    }
  });

  const createMockElement = (tag = 'div') => ({
    tagName: tag,
    innerHTML: '',
    style: {},
    children: [],
    classList: { add: () => {}, remove: () => {} },
    appendChild(child) {
      this.children.push(child);
    }
  });

  beforeEach(() => {
    tableHeadMock = createMockTableHead();
    tableBodyMock = createMockElement('tbody');
    scaleInputElement = createMockElement('input');
    scaleInputElement.value = '1';

    global.__createElementOverride = (tag) => createMockElement(tag);

    global.__querySelectorOverride = (sel) => {
      if (sel === '#table-head') return tableHeadMock;
      if (sel === '#table-body') return tableBodyMock;
      if (sel === '#scale-input') return scaleInputElement;
      return createMockElement();
    };

    measurement = new MEASUREMENT();
  });

  afterEach(() => {
    global.__querySelectorOverride = originalQSOverride;
    global.__createElementOverride = originalCreateElementOverride;
  });

  const setupDefaultVideo = () => {
    const fakePlayer = { setFrame: () => {} };
    const mockDecodedVideo = {
      width: 1000,
      height: 1000,
      duration: 1000,
      frames: [{}, {}],
      timestamps: [0.0, 0.0333]
    };
    measurement.init(mockDecodedVideo, fakePlayer);
    return { fakePlayer, mockDecodedVideo };
  };

  it('doit avoir isCalibrated à false et des unités vides pour x et y à l\'initialisation (sans segment)', () => {
    setupDefaultVideo();

    // 1. isCalibrated doit être false
    assert.equal(measurement.isCalibrated, false);
    assert.equal(measurement.scale.isCalibrated, false);

    // 2. Les unités des séries : t = "s", x = "", y = ""
    assert.equal(measurement.series[0].unit, 's');
    assert.equal(measurement.series[1].unit, '');
    assert.equal(measurement.series[2].unit, '');

    // 3. Les en-têtes du tableau ne doivent pas contenir "(m)"
    assert.ok(tableHeadMock.children.length > 0, 'Le tableHead doit contenir la ligne d\'en-tête');
    const headers = tableHeadMock.children[0].children.map(th => th.innerHTML);
    assert.deepEqual(headers, ['n°', 't (s)', 'x', 'y']);

    // 4. prepareDownloadData() doit exporter des unités vides pour x et y
    const exportedData = measurement.prepareDownloadData();
    assert.equal(exportedData[0].unit, 's');
    assert.equal(exportedData[1].unit, '');
    assert.equal(exportedData[2].unit, '');
  });

  it('doit passer isCalibrated à true et mettre les unités à "m" après étalonnage valide', () => {
    setupDefaultVideo();

    // Configuration d'un segment d'étalonnage valide
    measurement.scale.scaleSegment = { x1: 0.1, y1: 0.2, x2: 0.6, y2: 0.2 };
    scaleInputElement.value = '1.0';

    // Déclenchement de la mise à jour du tableau
    measurement.updateTable();

    // 1. isCalibrated doit être true
    assert.equal(measurement.isCalibrated, true);
    assert.equal(measurement.scale.isCalibrated, true);

    // 2. Les séries spatiales passent à l'unité "m"
    assert.equal(measurement.series[1].unit, 'm');
    assert.equal(measurement.series[2].unit, 'm');

    // 3. Les en-têtes du tableau doivent maintenant afficher "(m)"
    const headers = tableHeadMock.children[0].children.map(th => th.innerHTML);
    assert.deepEqual(headers, ['n°', 't (s)', 'x (m)', 'y (m)']);

    // 4. prepareDownloadData() doit exporter l'unité "m"
    const exportedData = measurement.prepareDownloadData();
    assert.equal(exportedData[1].unit, 'm');
    assert.equal(exportedData[2].unit, 'm');
  });

  it('doit repasser les unités à "" et retirer "(m)" du tableau si le segment est invalidé ou réinitialisé', () => {
    setupDefaultVideo();

    // Étalonnage valide
    measurement.scale.scaleSegment = { x1: 0.1, y1: 0.2, x2: 0.6, y2: 0.2 };
    scaleInputElement.value = '1.0';
    measurement.updateTable();
    assert.equal(measurement.isCalibrated, true);
    assert.equal(measurement.series[1].unit, 'm');

    // Invalidation du segment (dx=0, dy=0)
    measurement.scale.scaleSegment = { x1: 0.5, y1: 0.5, x2: 0.5, y2: 0.5 };
    measurement.updateTable();

    // 1. isCalibrated repasse à false
    assert.equal(measurement.isCalibrated, false);
    assert.equal(measurement.scale.isCalibrated, false);

    // 2. Les séries repassent à ""
    assert.equal(measurement.series[1].unit, '');
    assert.equal(measurement.series[2].unit, '');

    // 3. Les en-têtes du tableau perdent "(m)"
    const headers = tableHeadMock.children[0].children.map(th => th.innerHTML);
    assert.deepEqual(headers, ['n°', 't (s)', 'x', 'y']);

    // 4. prepareDownloadData() exporte des unités vides
    const exportedData = measurement.prepareDownloadData();
    assert.equal(exportedData[1].unit, '');
    assert.equal(exportedData[2].unit, '');
  });

  it('doit gérer correctement les unités lors du changement de points par image (setPointPerFrame)', () => {
    const { fakePlayer } = setupDefaultVideo();

    // 1. Augmentation des ppf AVANT étalonnage
    measurement.setPointPerFrame(2, fakePlayer);

    assert.equal(measurement.series.length, 5); // t, x1, y1, x2, y2
    assert.equal(measurement.series[1].unit, '');
    assert.equal(measurement.series[2].unit, '');
    assert.equal(measurement.series[3].unit, '');
    assert.equal(measurement.series[4].unit, '');

    let headers = tableHeadMock.children[0].children.map(th => th.innerHTML);
    assert.deepEqual(headers, ['n°', 't (s)', 'x1', 'y1', 'x2', 'y2']);

    // 2. Étalonnage avec les ppf = 2
    measurement.scale.scaleSegment = { x1: 0, y1: 0, x2: 0.5, y2: 0 };
    scaleInputElement.value = '2.0';
    measurement.updateTable();

    assert.equal(measurement.isCalibrated, true);
    assert.equal(measurement.series[1].unit, 'm');
    assert.equal(measurement.series[2].unit, 'm');
    assert.equal(measurement.series[3].unit, 'm');
    assert.equal(measurement.series[4].unit, 'm');

    headers = tableHeadMock.children[0].children.map(th => th.innerHTML);
    assert.deepEqual(headers, ['n°', 't (s)', 'x1 (m)', 'y1 (m)', 'x2 (m)', 'y2 (m)']);

    // 3. Augmentation des ppf APRÈS étalonnage (ppf -> 3)
    measurement.setPointPerFrame(3, fakePlayer);

    assert.equal(measurement.series.length, 7); // t, x1, y1, x2, y2, x3, y3
    assert.equal(measurement.series[5].unit, 'm');
    assert.equal(measurement.series[6].unit, 'm');

    headers = tableHeadMock.children[0].children.map(th => th.innerHTML);
    assert.deepEqual(headers, ['n°', 't (s)', 'x1 (m)', 'y1 (m)', 'x2 (m)', 'y2 (m)', 'x3 (m)', 'y3 (m)']);
  });
});

describe('Tracker - Synchronisation de player.currentPoint dans clearRow et clearTable', () => {
  it('doit réinitialiser player.currentPoint à 0 dans clearRow() pour la ligne active', () => {
    const measurement = new MEASUREMENT();
    const fakePlayer = {
      currentFrame: 0,
      currentPoint: 1,
      setFrame: () => {}
    };
    const mockDecodedVideo = {
      width: 100,
      height: 100,
      duration: 1000,
      frames: [{}, {}],
      timestamps: [0.0, 0.0333]
    };
    measurement.init(mockDecodedVideo, fakePlayer);

    measurement.series[1][0] = 0.5;
    measurement.series[2][0] = 0.5;

    measurement.clearRow(0);

    assert.equal(measurement.series[1][0], '');
    assert.equal(measurement.series[2][0], '');
    assert.equal(fakePlayer.currentPoint, 0, 'fakePlayer.currentPoint doit être remis à 0');
  });

  it('doit réinitialiser player.currentPoint à 0 dans clearTable()', () => {
    const measurement = new MEASUREMENT();
    const fakePlayer = {
      currentFrame: 0,
      currentPoint: 2,
      setFrame: () => {}
    };
    const mockDecodedVideo = {
      width: 100,
      height: 100,
      duration: 1000,
      frames: [{}, {}],
      timestamps: [0.0, 0.0333]
    };
    measurement.init(mockDecodedVideo, fakePlayer);

    measurement.clearTable();

    assert.equal(fakePlayer.currentPoint, 0, 'fakePlayer.currentPoint doit être remis à 0');
  });
});

describe('Tracker - Cohérence de l\'origine temporelle (originFrame) et prepareDownloadData', () => {
  let measurement;
  let fakePlayer;
  const originalQSOverride = global.__querySelectorOverride;

  const createMockElement = (tag = 'div') => ({
    tagName: tag,
    value: '1',
    innerHTML: '',
    children: [],
    style: {},
    classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
    addEventListener: () => {},
    removeEventListener: () => {},
    appendChild: () => {}
  });

  beforeEach(() => {
    global.__querySelectorOverride = (sel) => createMockElement();

    measurement = new MEASUREMENT();
    fakePlayer = {
      currentFrame: 0,
      currentPoint: 0,
      setFrame: (id) => {
        if (id < measurement.originFrame) id = measurement.originFrame;
        fakePlayer.currentFrame = id;
      }
    };

    const mockDecodedVideo = {
      width: 1000,
      height: 1000,
      duration: 1000,
      frames: [{}, {}, {}, {}, {}],
      timestamps: [0.0, 0.0333, 0.0667, 0.1000, 0.1333]
    };

    measurement.init(mockDecodedVideo, fakePlayer);
  });

  afterEach(() => {
    global.__querySelectorOverride = originalQSOverride;
  });

  it('ne doit pas produire de coordonnées x et y orphelines sans t pour i < originFrame dans prepareDownloadData()', () => {
    // 1. L'utilisateur pointe les images 0, 1, 2 (images 1 à 3 dans l'IHM)
    measurement.changeValue(0, 0, 0.2, 0.3);
    measurement.changeValue(1, 0, 0.4, 0.5);
    measurement.changeValue(2, 0, 0.6, 0.7);

    // Et pointe aussi l'image 3 (image 4 dans l'IHM)
    measurement.changeValue(3, 0, 0.8, 0.9);

    // 2. L'utilisateur règle l'image d'origine sur 4 (index 3)
    measurement.setOriginFrame(3);

    // 3. Préparation des données pour le téléchargement / export
    const data = measurement.prepareDownloadData();

    // Pour toutes les images i < originFrame (0, 1, 2) :
    // Ni t, ni x, ni y ne doivent contenir de données calculées !
    for (let i = 0; i < 3; i++) {
      assert.equal(data[0][i], '', `t pour l'image ${i} (< originFrame) doit être vide`);
      assert.equal(data[1][i], '', `x pour l'image ${i} (< originFrame) doit être vide (pas de coordonnée orpheline sans t)`);
      assert.equal(data[2][i], '', `y pour l'image ${i} (< originFrame) doit être vide (pas de coordonnée orpheline sans t)`);
    }

    // À partir de originFrame (index 3) :
    // t doit valoir 0 (t3 - t3)
    assert.equal(data[0][3], 0);
    // x et y doivent être correctement calculés
    assert.notEqual(data[1][3], '');
    assert.notEqual(data[2][3], '');
    assert.equal(Number.isFinite(data[1][3]), true);
    assert.equal(Number.isFinite(data[2][3]), true);

    // Pour l'image 4 (non pointée) :
    // t = 0.1333 - 0.1000 = 0.0333
    assert.ok(Math.abs(data[0][4] - 0.0333) < 1e-4);
    assert.equal(data[1][4], '');
    assert.equal(data[2][4], '');
  });

  it('doit préserver les données brutes dans this.series lors du changement d\'originFrame (approche non-destructive)', () => {
    // Pointage sur les images 0 et 1
    measurement.changeValue(0, 0, 0.2, 0.3);
    measurement.changeValue(1, 0, 0.4, 0.5);

    // Déplacement de l'origine à 2
    measurement.setOriginFrame(2);

    // Les données brutes dans this.series sont toujours conservées
    assert.equal(measurement.series[1][0], 0.2);
    assert.equal(measurement.series[2][0], 0.3);

    // Mais prepareDownloadData() les masque symétriquement
    let data = measurement.prepareDownloadData();
    assert.equal(data[0][0], '');
    assert.equal(data[1][0], '');
    assert.equal(data[2][0], '');

    // Si l'utilisateur revient à l'origine 0, les données redeviennent actives et calculées
    measurement.setOriginFrame(0);
    data = measurement.prepareDownloadData();
    assert.equal(data[0][0], 0);
    assert.notEqual(data[1][0], '');
    assert.notEqual(data[2][0], '');
  });

  it('doit vider symétriquement x et y pour tous les points par image (ppf > 1) lorsque i < originFrame', () => {
    measurement.setPointPerFrame(2, fakePlayer); // 2 points par image (x1, y1, x2, y2)

    // Image 0 : point 1 et point 2
    measurement.changeValue(0, 0, 0.1, 0.2);
    measurement.changeValue(0, 1, 0.3, 0.4);

    // Image 1 : point 1 et point 2
    measurement.changeValue(1, 0, 0.5, 0.6);
    measurement.changeValue(1, 1, 0.7, 0.8);

    // Image 2 : point 1
    measurement.changeValue(2, 0, 0.9, 0.95);

    // Origine fixée à l'image 2
    measurement.setOriginFrame(2);

    const data = measurement.prepareDownloadData();

    // Vérification pour i = 0 et i = 1
    for (let i = 0; i < 2; i++) {
      assert.equal(data[0][i], '', `t[${i}] doit être vide`);
      assert.equal(data[1][i], '', `x1[${i}] doit être vide`);
      assert.equal(data[2][i], '', `y1[${i}] doit être vide`);
      assert.equal(data[3][i], '', `x2[${i}] doit être vide`);
      assert.equal(data[4][i], '', `y2[${i}] doit être vide`);
    }

    // Vérification pour l'image 2
    assert.equal(data[0][2], 0);
    assert.notEqual(data[1][2], '');
    assert.notEqual(data[2][2], '');
  });
});

describe('Tracker - Export de données et objets occultés (ppf >= 2)', () => {
  let measurement;
  let fakePlayer;

  beforeEach(() => {
    measurement = new MEASUREMENT();
    fakePlayer = {
      currentFrame: 0,
      currentPoint: 0,
      setFrame: () => {}
    };

    const mockDecodedVideo = {
      width: 1000,
      height: 1000,
      duration: 1000,
      frames: [{}, {}, {}, {}],
      timestamps: [0.0, 0.0333, 0.0667, 0.1000]
    };

    measurement.init(mockDecodedVideo, fakePlayer);
    measurement.setPointPerFrame(2, fakePlayer); // 2 objets (x1, y1, x2, y2)

    // Frame 0 : les 2 objets sont pointés
    measurement.changeValue(0, 0, 0.10, 0.20);
    measurement.changeValue(0, 1, 0.50, 0.60);

    // Frame 1 : Objet 1 pointé, Objet 2 OCCULTÉ (non pointé)
    measurement.changeValue(1, 0, 0.15, 0.25);

    // Frame 2 : les 2 objets sont pointés
    measurement.changeValue(2, 0, 0.20, 0.30);
    measurement.changeValue(2, 1, 0.55, 0.65);

    // Frame 3 : aucun objet n'est pointé (image non pointée en fin de vidéo)
  });

  it('confirme le bug : rowMustBeComplete: true supprime la ligne de l\'image 1 où l\'objet 2 est occulté', () => {
    const series = measurement.prepareDownloadData();

    // 1. Export PW avec rowMustBeComplete: true (comportement actuellement codé en dur)
    const pwJson = JSON.parse(exportToPW(series, { rowMustBeComplete: true }, 'Tracker'));
    const tCurve = pwJson.data.curves.find(c => c.title === 't');
    const x1Curve = pwJson.data.curves.find(c => c.title === 'x1');
    const x2Curve = pwJson.data.curves.find(c => c.title === 'x2');

    // Le bug supprime complètement l'image 1 : seules 2 images sont exportées au lieu de 3
    assert.equal(tCurve.values.length, 2, 'Avec rowMustBeComplete: true, la courbe t perd une image');
    assert.equal(x1Curve.values.length, 2, 'Avec rowMustBeComplete: true, x1 perd sa mesure valide de l\'image 1');
    assert.deepEqual(tCurve.values, [0, 0.0667], 'L\'horodatage 0.0333 de l\'image 1 a été éliminé');
    assert.deepEqual(x1Curve.values, [0.1, 0.2], 'La mesure x1=0.15 a été perdue');
    assert.deepEqual(x2Curve.values, [0.5, 0.55]);

    // 2. Export CSV avec rowMustBeComplete = true
    const csv = exportToCSV(series, true);
    const csvLines = csv.trim().split(/\r?\n/).slice(1); // sans les en-têtes
    assert.equal(csvLines.length, 2, 'Le CSV ne contient que 2 lignes de données au lieu de 3');
    assert.equal(csv.includes('0,15'), false, 'Le CSV ne contient pas la mesure de l\'objet 1 pour l\'image 1');

    // 3. Export RW3 avec rowMustBeComplete = true
    const rw3 = exportToRW3(series, true, 'Pointage PhyWeb Tracker');
    assert.equal(rw3.includes('0,15'), false, 'Le fichier RW3 ne contient pas la mesure de l\'objet 1');
  });

  it('démontre le comportement attendu : préserver les lignes partiellement pointées tout en ignorant les images non pointées', () => {
    const series = measurement.prepareDownloadData();

    // Logique de filtrage attendue :
    // On conserve les lignes à partir de originFrame où AU MOINS UN objet est mesuré
    const indicesToKeep = [];
    for (let i = 0; i < series[0].length; i++) {
      if (i < measurement.originFrame) continue;
      let hasAtLeastOnePoint = false;
      for (let j = 1; j < series.length; j++) {
        if (series[j][i] !== '' && series[j][i] !== undefined && series[j][i] !== null) {
          hasAtLeastOnePoint = true;
          break;
        }
      }
      if (hasAtLeastOnePoint) {
        indicesToKeep.push(i);
      }
    }

    // Les images à conserver sont bien les images 0, 1 et 2 (l'image 3 non pointée est écartée)
    assert.deepEqual(indicesToKeep, [0, 1, 2]);

    const filteredSeries = series.map(s => {
      const filtered = structuredClone(s);
      filtered.length = 0;
      indicesToKeep.forEach(idx => filtered.push(s[idx]));
      return filtered;
    });

    // 1. Export PW avec les séries filtrées et rowMustBeComplete: false
    const pwJson = JSON.parse(exportToPW(filteredSeries, { rowMustBeComplete: false }, 'Tracker'));
    const tCurve = pwJson.data.curves.find(c => c.title === 't');
    const x1Curve = pwJson.data.curves.find(c => c.title === 'x1');
    const x2Curve = pwJson.data.curves.find(c => c.title === 'x2');

    assert.equal(tCurve.values.length, 3, 'Les 3 images pointées sont conservées');
    assert.equal(x1Curve.values.length, 3, 'x1 conserve ses 3 mesures y compris celle de l\'image 1');
    assert.deepEqual(x1Curve.values, [0.1, 0.15, 0.2]);
    // Pour x2, la mesure à l'image 1 est vide/absente (occultée) mais les indices restent alignés
    assert.equal(x2Curve.values[0], 0.5);
    assert.equal(x2Curve.values[1], '');
    assert.equal(x2Curve.values[2], 0.55);

    // 2. Export CSV avec les séries filtrées et rowMustBeComplete = false
    const csv = exportToCSV(filteredSeries, false);
    const csvLines = csv.trim().split(/\r?\n/).slice(1);
    assert.equal(csvLines.length, 3, 'Le CSV contient exactement 3 lignes de données');
    assert.ok(csvLines[1].includes('0,15'), 'Ligne 1 contient la mesure de l\'objet 1');
    assert.ok(csvLines[1].endsWith(';;'), 'Ligne 1 contient des champs vides pour l\'objet 2 occulté');

    // 3. Export RW3 avec les séries filtrées et rowMustBeComplete = false
    const rw3 = exportToRW3(filteredSeries, false, 'Pointage PhyWeb Tracker');
    assert.ok(rw3.includes('0,15'), 'Le RW3 contient la mesure de l\'objet 1');
  });

  it('doit extraire correctement les données via getExportSeries() sans perte de points occultés', () => {
    const exportSeries = measurement.getExportSeries();

    // Doit contenir 5 séries (t, x1, y1, x2, y2)
    assert.equal(exportSeries.length, 5);
    // Doit avoir une longueur de 3 images (frames 0, 1, 2) ; la frame 3 non pointée est exclue
    assert.equal(exportSeries[0].length, 3);
    assert.equal(exportSeries[1].length, 3);
    assert.equal(exportSeries[2].length, 3);
    assert.equal(exportSeries[3].length, 3);
    assert.equal(exportSeries[4].length, 3);

    // Objet 1 : présent sur les 3 images
    assert.deepEqual(Array.from(exportSeries[1]), [0.1, 0.15, 0.2]);
    assert.deepEqual(Array.from(exportSeries[2]), [0.8, 0.75, 0.7]);

    // Objet 2 : occulté à l'image 1 (valeur vide ''), mais présent aux images 0 et 2
    assert.equal(exportSeries[3][0], 0.5);
    assert.equal(exportSeries[3][1], '');
    assert.equal(exportSeries[3][2], 0.55);

    assert.equal(exportSeries[4][0], 0.4);
    assert.equal(exportSeries[4][1], '');
    assert.equal(exportSeries[4][2], 0.35);

    // Export PW sans perte
    const pwJson = JSON.parse(exportToPW(exportSeries, { rowMustBeComplete: false }, 'Tracker'));
    assert.equal(pwJson.data.curves[0].values.length, 3);
    assert.equal(pwJson.data.curves[1].values.length, 3);
    assert.equal(pwJson.data.curves[3].values.length, 3);
    assert.equal(pwJson.data.curves[1].values[1], 0.15);
    assert.equal(pwJson.data.curves[3].values[1], '');

    // Export CSV sans perte
    const csv = exportToCSV(exportSeries, false);
    const csvLines = csv.trim().split(/\r?\n/).slice(1);
    assert.equal(csvLines.length, 3);
    assert.ok(csvLines[1].includes('0,15'));

    // Export RW3 sans perte
    const rw3 = exportToRW3(exportSeries, false, 'Pointage PhyWeb Tracker');
    assert.ok(rw3.includes('0,15'));
  });

  it('exportToCSV() doit supporter les différentes options unitFormat (parentheses, row, none)', () => {
    const exportSeries = measurement.getExportSeries();
    exportSeries[1].unit = 'm';
    exportSeries[2].unit = 'm';
    exportSeries[3].unit = 'm';
    exportSeries[4].unit = 'm';

    // 1. Format 'parentheses' : les unités sont intégrées dans l'en-tête (t (s);x1 (m)...)
    const csvParentheses = exportToCSV(exportSeries, { rowMustBeComplete: false, unitFormat: 'parentheses' });
    const linesParentheses = csvParentheses.trim().split(/\r?\n/);
    assert.equal(linesParentheses[0].replace('\uFEFF', ''), 't (s);x1 (m);y1 (m);x2 (m);y2 (m)');
    assert.equal(linesParentheses.length, 4, '1 ligne d\'en-tête + 3 lignes de données');

    // 2. Format 'row' : 2 lignes d'en-têtes (noms puis unités)
    const csvRow = exportToCSV(exportSeries, { rowMustBeComplete: false, unitFormat: 'row' });
    const linesRow = csvRow.trim().split(/\r?\n/);
    assert.equal(linesRow[0].replace('\uFEFF', ''), 't;x1;y1;x2;y2');
    assert.equal(linesRow[1], 's;m;m;m;m');
    assert.equal(linesRow.length, 5, '2 lignes d\'en-têtes + 3 lignes de données');

    // 3. Format 'none' (ou par défaut) : 1 seule ligne de noms sans unités
    const csvNone = exportToCSV(exportSeries, { rowMustBeComplete: false, unitFormat: 'none' });
    const linesNone = csvNone.trim().split(/\r?\n/);
    assert.equal(linesNone[0].replace('\uFEFF', ''), 't;x1;y1;x2;y2');
    assert.equal(linesNone.length, 4, '1 ligne d\'en-tête + 3 lignes de données');
  });

  it('exportToCSV() doit gérer l\'option includeBOM (true par défaut, false sans BOM)', () => {
    const exportSeries = measurement.getExportSeries();

    // Par défaut : inclut le BOM pour la compatibilité Excel
    const csvWithBOMDefault = exportToCSV(exportSeries);
    assert.equal(csvWithBOMDefault.startsWith('\uFEFF'), true, 'Doit inclure le BOM par défaut');
    assert.equal(csvWithBOMDefault.charCodeAt(0), 0xFEFF);

    // includeBOM: true explicite
    const csvWithBOMExplicit = exportToCSV(exportSeries, { includeBOM: true });
    assert.equal(csvWithBOMExplicit.startsWith('\uFEFF'), true);
    assert.equal(csvWithBOMExplicit.charCodeAt(0), 0xFEFF);

    // includeBOM: false
    const csvWithoutBOM = exportToCSV(exportSeries, { includeBOM: false });
    assert.equal(csvWithoutBOM.startsWith('\uFEFF'), false, 'Ne doit pas inclure le BOM avec includeBOM: false');
    assert.notEqual(csvWithoutBOM.charCodeAt(0), 0xFEFF);
    assert.equal(csvWithoutBOM.startsWith('t;'), true);

    // bom: false (alias)
    const csvWithoutBOMAlias = exportToCSV(exportSeries, { bom: false });
    assert.equal(csvWithoutBOMAlias.startsWith('\uFEFF'), false, 'Ne doit pas inclure le BOM avec bom: false');
    assert.notEqual(csvWithoutBOMAlias.charCodeAt(0), 0xFEFF);
  });

  it('exportToPW() doit replier xCurve sur la 1re série et yCurves sur les suivantes si aucune série n\'a type === "x"', () => {
    const s1 = new Serie('A', 'm');
    s1.setData([1, 2]);
    const s2 = new Serie('B', 's');
    s2.setData([3, 4]);

    const pw = JSON.parse(exportToPW([s1, s2], {}, 'TestApp'));
    assert.equal(pw.grapher.xCurve, 'A');
    assert.deepEqual(pw.grapher.yCurves, ['B']);
  });
});

describe('Tracker - Fonction d\'arrondi sécurisée et absence de pollution du prototype global', () => {
  it('ne doit pas polluer Number.prototype avec une méthode round', () => {
    assert.equal(typeof (123).round, 'undefined', 'Number.prototype ne doit pas posséder de méthode round');
    assert.equal(Object.prototype.hasOwnProperty.call(Number.prototype, 'round'), false);
    assert.equal('round' in Number.prototype, false);
  });

  it('doit arrondir correctement des nombres avec la précision demandée et gérer Number.EPSILON', () => {
    assert.equal(round(1.2345, 2), 1.23);
    assert.equal(round(1.2355, 2), 1.24);
    assert.equal(round(0.1 + 0.2, 1), 0.3);
    assert.equal(round(1.005, 2), 1.01);
    assert.equal(round(-1.005, 2), -1.01);
    assert.equal(round(-2.555, 2), -2.56);
    assert.equal(round(0, 3), 0);
    assert.equal(round(42), 42);
    assert.equal(round(42.8), 43);
  });

  it('ne doit pas lever de TypeError et renvoyer la valeur de repli pour chaîne vide, null ou undefined', () => {
    assert.equal(round(''), '');
    assert.equal(round('', 3), '');
    assert.equal(round('', 3, null), null);
    assert.equal(round('', 3, 'vide'), 'vide');
    assert.equal(round(null, 2), '');
    assert.equal(round(undefined, 2), '');
    assert.equal(round('   ', 2), '');
  });

  it('doit protéger contre NaN, Infinity et -Infinity sans les propager', () => {
    assert.equal(round(NaN, 3), '');
    assert.equal(round(Infinity, 3), '');
    assert.equal(round(-Infinity, 3), '');
    assert.equal(round(NaN, 3, 'fallback'), 'fallback');
    assert.equal(round(Infinity, 3, 'fallback'), 'fallback');
    assert.equal(round('abc', 2), '');
  });

  it('doit supporter les chaînes numériques avec point ou virgule décimale', () => {
    assert.equal(round('1.2345', 2), 1.23);
    assert.equal(round('1,2345', 2), 1.23);
    assert.equal(round('  3,14159  ', 2), 3.14);
    assert.equal(round('-4,555', 2), -4.56);
  });

  it('doit gérer les paramètres de décimales n invalides ou non entiers avec sécurité', () => {
    assert.equal(round(3.14159, -2), 3);
    assert.equal(round(3.14159, null), 3);
    assert.equal(round(3.14159, 'abc'), 3);
    assert.equal(round(3.14159, 2.7), 3);
  });

  describe('Intégration dans MEASUREMENT (updateRow, updateTable, init)', () => {
    let measurement;
    const elementsById = new Map();
    const originalQSOverride = global.__querySelectorOverride;

    const createMockElement = (id = '') => ({
      id,
      innerHTML: '',
      value: '1',
      children: [],
      classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
      addEventListener: () => {},
      removeEventListener: () => {},
      appendChild(child) { this.children.push(child); }
    });

    beforeEach(() => {
      elementsById.clear();
      global.__querySelectorOverride = (sel) => {
        if (sel.startsWith('#')) {
          const id = sel.slice(1);
          if (!elementsById.has(id)) {
            elementsById.set(id, createMockElement(id));
          }
          return elementsById.get(id);
        }
        return createMockElement();
      };

      measurement = new MEASUREMENT();
      const fakePlayer = { currentFrame: 0, setFrame: () => {} };
      const mockDecodedVideo = {
        width: 1000,
        height: 1000,
        duration: 1000,
        frames: [{}, {}, {}],
        timestamps: [0.0, 0.03333333, 0.06666667]
      };
      measurement.init(mockDecodedVideo, fakePlayer);
    });

    afterEach(() => {
      global.__querySelectorOverride = originalQSOverride;
    });

    it('doit formater correctement t, x et y sans crash TypeError lors de updateRow', () => {
      // Pointage à l'image 1 : x = 0.5, y = 0.4
      measurement.changeValue(1, 0, 0.5, 0.4);
      measurement.updateRow(1);

      const tEl = measurement.labelsCache[1].t;
      const xEl = measurement.labelsCache[1].x[1];
      const yEl = measurement.labelsCache[1].y[1];

      assert.equal(tEl.textContent, 0.033);
      assert.equal(typeof xEl.textContent, 'number');
      assert.equal(typeof yEl.textContent, 'number');
    });

    it('doit laisser les cellules vides pour les points non saisis sans lever TypeError', () => {
      // Image 0 non pointée
      measurement.updateRow(0);

      const xEl = measurement.labelsCache[0].x[1];
      const yEl = measurement.labelsCache[0].y[1];

      assert.equal(xEl.textContent, '');
      assert.equal(yEl.textContent, '');
    });

    it('ne doit pas afficher "NaN" ni "Infinity" dans le tableau en cas de valeur corrompue', () => {
      // Valeur NaN simulée dans la série temporelle
      measurement.series[0][1] = NaN;
      measurement.updateRow(1);

      const tEl = measurement.labelsCache[1].t;
      assert.equal(tEl.textContent, '', 'La cellule de temps doit être vide et non "NaN"');

      // Point avec coordonnée produisant NaN
      measurement.series[1][1] = NaN;
      measurement.updateRow(1);

      const xEl = measurement.labelsCache[1].x[1];
      assert.equal(xEl.textContent, '', 'La cellule x doit être vide et non "NaN"');
    });
  });
});

describe('Tracker - Export sans vidéo chargée ou sans pointage (Protection contre series vide)', () => {
  it('prepareDownloadData() ne doit pas lever TypeError si series est vide ([]) et doit retourner []', () => {
    const measurement = new MEASUREMENT();
    assert.deepEqual(measurement.series, []);
    let result;
    assert.doesNotThrow(() => {
      result = measurement.prepareDownloadData();
    });
    assert.deepEqual(result, []);
  });

  it('prepareDownloadData() doit gérer series null ou undefined sans planter', () => {
    const measurement = new MEASUREMENT();
    measurement.series = null;
    assert.deepEqual(measurement.prepareDownloadData(), []);

    measurement.series = undefined;
    assert.deepEqual(measurement.prepareDownloadData(), []);

    measurement.series = [null];
    assert.deepEqual(measurement.prepareDownloadData(), []);
  });

  it('getExportSeries() ne doit pas lever d\'erreur si series est vide ([]) et doit retourner []', () => {
    const measurement = new MEASUREMENT();
    assert.deepEqual(measurement.series, []);
    let result;
    assert.doesNotThrow(() => {
      result = measurement.getExportSeries();
    });
    assert.deepEqual(result, []);
  });

  it('downloadData() ne doit pas lever d\'exception si series est vide et ne doit pas déclencher de téléchargement', () => {
    const measurement = new MEASUREMENT();
    assert.doesNotThrow(() => {
      measurement.downloadData('pw', 'pointage');
      measurement.downloadData('csv', 'pointage');
      measurement.downloadData('rw3', 'pointage');
    });
  });

  it('exportToClipboard() ne doit pas lever d\'exception si series est vide', () => {
    const measurement = new MEASUREMENT();
    assert.doesNotThrow(() => {
      measurement.exportToClipboard();
    });
  });

  it('exportToClipboard() doit copier les données avec la ligne d\'unités (format 2 lignes compatible Grapher)', async () => {
    let writtenText = null;
    const originalClipboard = global.navigator.clipboard;
    const originalQSOverride = global.__querySelectorOverride;
    global.navigator.clipboard = {
      writeText: async (text) => {
        writtenText = text;
      }
    };
    global.__querySelectorOverride = (sel) => (sel === '#scale-input' ? { value: '1' } : null);

    try {
      const measurement = new MEASUREMENT();
      measurement.pointPerFrame = 1;
      measurement.scale = {
        update: () => {},
        isCalibrated: true,
        origin: { x: 0, y: 0 },
        getOrientedScaleX: () => 1,
        getOrientedScaleY: () => 1
      };
      measurement.series = [
        new Serie('t', 's'),
        new Serie('x', 'm'),
        new Serie('y', 'm')
      ];
      measurement.series[0].push(0, 0.04);
      measurement.series[1].push(0.1, 0.2);
      measurement.series[2].push(0.5, 0.6);

      measurement.exportToClipboard();
      assert.ok(writtenText, 'Des données ont été écrites dans le presse-papiers');
      const lines = writtenText.trim().split(/\r?\n/);
      assert.equal(lines[0], 't\tx\ty', 'L\'en-tête ne doit pas contenir de caractère invisible BOM');
      assert.equal(lines[1], 's\tm\tm');
      assert.ok(lines[2].includes('0,1'));
    } finally {
      global.navigator.clipboard = originalClipboard;
      global.__querySelectorOverride = originalQSOverride;
    }
  });

  it('exportToClipboard() ne doit JAMAIS polluer le presse-papiers avec le caractère BOM \\uFEFF', async () => {
    let writtenText = null;
    const originalClipboard = global.navigator.clipboard;
    const originalQSOverride = global.__querySelectorOverride;
    global.navigator.clipboard = {
      writeText: async (text) => {
        writtenText = text;
      }
    };
    global.__querySelectorOverride = (sel) => (sel === '#scale-input' ? { value: '1' } : null);

    try {
      const measurement = new MEASUREMENT();
      measurement.pointPerFrame = 1;
      measurement.scale = {
        update: () => {},
        isCalibrated: true,
        origin: { x: 0, y: 0 },
        getOrientedScaleX: () => 1,
        getOrientedScaleY: () => 1
      };
      measurement.series = [
        new Serie('t', 's'),
        new Serie('x', 'm'),
        new Serie('y', 'm')
      ];
      measurement.series[0].push(0);
      measurement.series[1].push(1.5);
      measurement.series[2].push(2.5);

      measurement.exportToClipboard();

      assert.ok(writtenText);
      // Vérification stricte de l'absence du caractère BOM U+FEFF
      assert.equal(writtenText.startsWith('\uFEFF'), false, 'Le texte ne doit pas commencer par \\uFEFF');
      assert.equal(writtenText.includes('\uFEFF'), false, 'Le texte ne doit contenir aucun BOM \\uFEFF');
      assert.notEqual(writtenText.charCodeAt(0), 0xFEFF, 'Le code du premier caractère ne doit pas être 65279 (U+FEFF)');
      assert.equal(writtenText.charCodeAt(0), 116, 'Le premier caractère doit être "t" (code 116)');

      // Vérification que le premier en-tête de colonne est exactement 't' sans caractère parasite
      const firstLine = writtenText.split(/\r?\n/)[0];
      const headers = firstLine.split('\t');
      assert.equal(headers[0], 't');
      assert.equal(headers[0].length, 1, 'La longueur du nom de variable "t" doit être exactement 1');
    } finally {
      global.navigator.clipboard = originalClipboard;
      global.__querySelectorOverride = originalQSOverride;
    }
  });
});

describe('Export to RW3 (Regressi) - Robustesse et cas limites', () => {
  it('doit gérer un tableau vide ([]) sans lever d\'exception TypeError', () => {
    let rw3;
    assert.doesNotThrow(() => {
      rw3 = exportToRW3([], false, 'Test Vide');
    });
    assert.ok(rw3.includes('EVARISTE REGRESSI WINDOWS 1.0'));
    assert.ok(rw3.includes('£0 NOM VAR'));
    assert.ok(rw3.includes('&0 X'));
    assert.ok(rw3.includes('&0 Y'));
    assert.equal(rw3.includes('undefined'), false, 'Le fichier RW3 ne doit pas contenir "undefined"');
  });

  it('doit gérer series null ou undefined sans lever d\'erreur', () => {
    assert.doesNotThrow(() => {
      const rw3Null = exportToRW3(null);
      assert.ok(rw3Null.includes('EVARISTE REGRESSI WINDOWS 1.0'));
      assert.equal(rw3Null.includes('undefined'), false);
    });

    assert.doesNotThrow(() => {
      const rw3Undef = exportToRW3(undefined);
      assert.ok(rw3Undef.includes('EVARISTE REGRESSI WINDOWS 1.0'));
      assert.equal(rw3Undef.includes('undefined'), false);
    });
  });

  it('ne doit pas crasher si _series ne contient qu\'une seule série sans type "y"', () => {
    const singleSerie = {
      title: 't',
      type: 'x',
      unit: 's',
      length: 2,
      0: 0,
      1: 0.5
    };

    let rw3;
    assert.doesNotThrow(() => {
      rw3 = exportToRW3([singleSerie], false, 'Série Unique');
    });

    assert.ok(rw3.includes('£1 NOM VAR'));
    assert.ok(rw3.includes('&1 X'));
    assert.ok(rw3.includes('&1 Y'));
    assert.ok(rw3.includes('t\n&1 Y\nt'));
    assert.equal(rw3.includes('undefined'), false, 'Ne doit pas accéder à _series[1].title et crasher');
  });

  it('doit gérer correctement une seule série avec type "y"', () => {
    const singleYSerie = {
      title: 'amplitude',
      type: 'y',
      unit: 'V',
      length: 1,
      0: 3.3
    };

    let rw3;
    assert.doesNotThrow(() => {
      rw3 = exportToRW3([singleYSerie], false, 'Série Y Unique');
    });

    assert.ok(rw3.includes('£1 NOM VAR'));
    assert.ok(rw3.includes('&1 X'));
    assert.ok(rw3.includes('&1 Y'));
    assert.ok(rw3.includes('amplitude'));
    assert.equal(rw3.includes('undefined'), false);
  });

  it('ne doit pas écrire "\'undefined" dans MEMO GRANDEURS si _title n\'est pas fourni', () => {
    const series = [
      { title: 't', type: 'x', length: 1, 0: 0 },
      { title: 'x', type: 'y', length: 1, 0: 1.5 }
    ];

    // Appel sans argument de titre
    const rw3SansTitre = exportToRW3(series, false);
    assert.equal(rw3SansTitre.includes('undefined'), false, 'Le contenu ne doit jamais inclure le mot "undefined"');
    assert.ok(rw3SansTitre.includes('£1 MEMO GRANDEURS\n\n£2 ACQUISITION') || rw3SansTitre.includes('£1 MEMO GRANDEURS\r\n\r\n£2 ACQUISITION'));

    // Appel avec titre explicite undefined
    const rw3TitreUndefined = exportToRW3(series, false, undefined);
    assert.equal(rw3TitreUndefined.includes('undefined'), false);

    // Appel avec titre renseigné
    const rw3AvecTitre = exportToRW3(series, false, 'Mon Pointage');
    assert.ok(rw3AvecTitre.includes("'Mon Pointage"));
  });

  it('doit mapper la 1ère série sur X et la 2ème sur Y si aucune n\'est explicitement de type "y"', () => {
    const series = [
      { title: 'temps', length: 2, 0: 0, 1: 1 },
      { title: 'position', length: 2, 0: 10, 1: 20 }
    ];

    const rw3 = exportToRW3(series, false, 'Deux Séries Sans Type');
    assert.ok(rw3.includes('&1 X\ntemps'));
    assert.ok(rw3.includes('&1 Y\nposition'));
  });

  it('doit exporter correctement les données complètes du Tracker sans régression et avec des virgules décimales', () => {
    const series = [
      { title: 't', type: 'x', unit: 's', length: 2, 0: 0, 1: 0.1 },
      { title: 'x1', type: 'y', unit: 'm', length: 2, 0: 1.2, 1: 1.3 },
      { title: 'y1', type: 'y', unit: 'm', length: 2, 0: 2.4, 1: 2.5 }
    ];

    const rw3 = exportToRW3(series, false, 'Pointage PhyWeb Tracker');
    assert.ok(rw3.includes('£3 NOM VAR'));
    assert.ok(rw3.includes('t\nx1\ny1'));
    assert.ok(rw3.includes('&2 X\nt\nt'));
    assert.ok(rw3.includes('&2 Y\nx1\ny1'));
    assert.ok(rw3.includes("'Pointage PhyWeb Tracker"));
    assert.equal(rw3.includes('undefined'), false);

    // Vérifie le formatage des décimales avec virgule pour Regressi FR
    assert.ok(rw3.includes('0\t1,2\t2,4'));
    assert.ok(rw3.includes('0,1\t1,3\t2,5'));
    assert.equal(rw3.includes('0.1'), false);
    assert.equal(rw3.includes('1.2'), false);
  });

  it('doit retirer les accents des titres, unités, graphes et mémo pour la compatibilité Regressi', () => {
    const series = [
      { title: 'Durée', type: 'x', unit: 'µs / mètre', length: 2, 0: 0, 1: 1.5 },
      { title: 'Énergie', type: 'y', unit: 'mètre', length: 2, 0: 10.25, 1: 20.75 },
      { title: 'Fréquence', type: 'y', unit: 'hertz (précis)', length: 2, 0: 50.1, 1: 60.2 }
    ];

    const rw3 = exportToRW3(series, false, 'Expérience de référence');

    // Noms sans accents
    assert.ok(rw3.includes('Duree'));
    assert.ok(rw3.includes('Energie'));
    assert.ok(rw3.includes('Frequence'));
    assert.equal(rw3.includes('Durée'), false);
    assert.equal(rw3.includes('Énergie'), false);
    assert.equal(rw3.includes('Fréquence'), false);

    // Unités sans accents
    assert.ok(rw3.includes('metre'));
    assert.ok(rw3.includes('precis'));
    assert.equal(rw3.includes('mètre'), false);
    assert.equal(rw3.includes('précis'), false);

    // Graphe VAR sans accents
    assert.ok(rw3.includes('&2 X\nDuree\nDuree'));
    assert.ok(rw3.includes('&2 Y\nEnergie\nFrequence'));

    // Mémo grandeur sans accents
    assert.ok(rw3.includes("'Experience de reference"));
    assert.equal(rw3.includes('Expérience'), false);

    // Virgules décimales
    assert.ok(rw3.includes('1,5'));
    assert.ok(rw3.includes('10,25'));
    assert.ok(rw3.includes('20,75'));
    assert.equal(rw3.includes('10.25'), false);
  });
});

describe('Tracker - setPointPerFrame (Réduction destructive)', () => {
  let measurement;
  let fakePlayer;
  const originalQSOverride = global.__querySelectorOverride;
  const originalCreateElement = global.document.createElement;

  let modalConfirmCallback = null;
  let modalCancelCallback = null;
  let modalCreated = false;

  const createMockElement = () => ({
    value: '1',
    innerHTML: '',
    style: {},
    children: [],
    classList: { add: () => {}, remove: () => {} },
    appendChild: function(child) { this.children.push(child); },
    addEventListener: function(type, cb) {
      if (!this.listeners) this.listeners = {};
      if (!this.listeners[type]) this.listeners[type] = [];
      this.listeners[type].push(cb);
    },
    click: function() {
      if (this.listeners && this.listeners['click']) {
        this.listeners['click'].forEach(cb => cb());
      }
    }
  });

  beforeEach(() => {
    measurement = new MEASUREMENT();
    fakePlayer = { setFrame: () => {} };
    modalConfirmCallback = null;
    modalCancelCallback = null;
    modalCreated = false;

    global.__querySelectorOverride = () => createMockElement();
    
    // Intercept document.createElement to capture modal buttons
    global.document.createElement = (tag) => {
      const el = createMockElement();
      el.tagName = tag;
      
      // Override className setter to detect buttons
      Object.defineProperty(el, 'className', {
        set: function(val) {
          this._className = val;
          if (val.includes('alert-modal')) {
            modalCreated = true;
          }
          if (val.includes('button is-danger') || val === 'button is-primary') { // Confirm button
            // Hook into click
            const origAddEventListener = this.addEventListener.bind(this);
            this.addEventListener = (type, cb) => {
              if (type === 'click') modalConfirmCallback = cb;
              origAddEventListener(type, cb);
            };
          }
          if (val === 'button' && !val.includes('is-')) { // Cancel button
            const origAddEventListener = this.addEventListener.bind(this);
            this.addEventListener = (type, cb) => {
              if (type === 'click') modalCancelCallback = cb;
              origAddEventListener(type, cb);
            };
          }
        },
        get: function() {
          return this._className;
        }
      });
      return el;
    };

    const mockDecodedVideo = {
      width: 1000, height: 1000, duration: 1000,
      frames: [{}, {}], timestamps: [0.0, 0.033]
    };
    measurement.init(mockDecodedVideo, fakePlayer);
  });

  afterEach(() => {
    global.document.createElement = originalCreateElement;
    global.__querySelectorOverride = originalQSOverride;
  });

  it("doit demander confirmation avant de supprimer un pointage s'il contient des données et ne pas amputer si annulé", () => {
    measurement.setPointPerFrame(2, fakePlayer);
    measurement.changeValue(0, 1, 0.5, 0.5); // Donnée sur le 2ème objet (index 1)

    measurement.setPointPerFrame(1, fakePlayer);
    
    assert.equal(modalCreated, true);
    
    // Simulate clicking cancel
    if (modalCancelCallback) modalCancelCallback();
    
    assert.equal(measurement.series.length, 5, "La série ne doit pas être amputée si l'utilisateur annule");
  });

  it('ne doit pas demander confirmation si le pointage supprimé est vide et doit amputer', () => {
    measurement.setPointPerFrame(2, fakePlayer);
    // Aucune donnée ajoutée sur le 2ème objet

    measurement.setPointPerFrame(1, fakePlayer);
    
    assert.equal(modalCreated, false);
    assert.equal(measurement.series.length, 3, "La série doit être amputée directement");
  });

  it("doit amputer si l'utilisateur confirme la suppression de données existantes", () => {
    let drawFrameCalls = [];
    let selectedRows = [];
    fakePlayer.currentFrame = 1;
    fakePlayer.currentPoint = 1;
    fakePlayer.drawFrame = (f) => { drawFrameCalls.push(f); };
    const origSelectRow = measurement.selectRow.bind(measurement);
    measurement.selectRow = (idx, scroll) => {
      selectedRows.push({ idx, scroll });
      origSelectRow(idx, scroll);
    };

    measurement.setPointPerFrame(2, fakePlayer);
    drawFrameCalls = [];
    selectedRows = [];
    fakePlayer.currentPoint = 1;
    measurement.changeValue(0, 1, 0.5, 0.5); // Donnée sur le 2ème objet
    
    measurement.setPointPerFrame(1, fakePlayer);
    
    assert.equal(modalCreated, true);
    assert.equal(drawFrameCalls.length, 0, "Le canvas ne doit pas être redessiné avant confirmation");

    // Simulate clicking confirm
    if (modalConfirmCallback) modalConfirmCallback();
    
    assert.equal(measurement.series.length, 3, "La série doit être amputée après confirmation");
    assert.equal(fakePlayer.currentPoint, 0, "currentPoint doit être réinitialisé");
    assert.deepEqual(drawFrameCalls, [1], "drawFrame doit être appelé sur currentFrame après confirmation");
    assert.deepEqual(selectedRows, [{ idx: 1, scroll: false }], "selectRow doit restaurer le surlignage de la ligne courante");
  });
});

describe('Tracker - Validation de #scale-input avant export (hasValidScaleInput)', () => {
  let measurement;
  let scaleInputElement;
  let removedClasses;
  let clipboardWriteCalled;
  const originalQSOverride = global.__querySelectorOverride;
  const originalClipboard = global.navigator?.clipboard;

  const createMockElement = () => ({
    value: '1',
    textContent: '',
    innerHTML: '',
    style: {},
    classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
    addEventListener: () => {},
    removeEventListener: () => {},
    setAttribute: () => {},
    removeAttribute: () => {},
    appendChild: () => {},
    remove: () => {},
    children: []
  });

  beforeEach(() => {
    measurement = new MEASUREMENT();
    removedClasses = [];
    clipboardWriteCalled = false;

    scaleInputElement = createMockElement();
    scaleInputElement.value = '1';
    scaleInputElement.classList = {
      add: () => {},
      remove: (cls) => { removedClasses.push(cls); },
      toggle: () => {},
      contains: () => false
    };

    global.__querySelectorOverride = (sel) => {
      if (sel === '#scale-input') return scaleInputElement;
      return createMockElement();
    };

    if (global.navigator) {
      Object.defineProperty(global.navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async () => { clipboardWriteCalled = true; }
        }
      });
    }

    const fakePlayer = { setFrame: () => {} };
    measurement.init({
      width: 1000,
      height: 1000,
      duration: 1000,
      frames: [{}, {}],
      timestamps: [0.0, 0.033]
    }, fakePlayer);
    measurement.changeValue(0, 0, 0.5, 0.5);
  });

  afterEach(() => {
    global.__querySelectorOverride = originalQSOverride;
    if (global.navigator) {
      Object.defineProperty(global.navigator, 'clipboard', {
        configurable: true,
        value: originalClipboard
      });
    }
  });

  it('retourne true si aucun segment d\'étalonnage n\'est tracé, même si #scale-input est vide ou <= 0', () => {
    assert.equal(measurement.isCalibrated, false);
    scaleInputElement.value = '';
    assert.equal(measurement.hasValidScaleInput(), true);
    scaleInputElement.value = '0';
    assert.equal(measurement.hasValidScaleInput(), true);
    scaleInputElement.value = '-5';
    assert.equal(measurement.hasValidScaleInput(), true);
  });

  it('valide correctement les valeurs positives (point ou virgule) lorsqu\'un segment est tracé', () => {
    measurement.scale.scaleSegment = { x1: 0, y1: 0, x2: 0.5, y2: 0 };
    assert.equal(measurement.isCalibrated, true);

    scaleInputElement.value = '2.5';
    assert.equal(measurement.hasValidScaleInput(), true);

    scaleInputElement.value = '1,25';
    assert.equal(measurement.hasValidScaleInput(), true);
  });

  it('retourne false si étalonné et que #scale-input est vide, nul, négatif ou non numérique', () => {
    measurement.scale.scaleSegment = { x1: 0, y1: 0, x2: 0.5, y2: 0 };

    for (const invalidVal of ['', '   ', '0', '-1', '-0.5', 'abc']) {
      scaleInputElement.value = invalidVal;
      assert.equal(
        measurement.hasValidScaleInput(),
        false,
        `hasValidScaleInput() devrait retourner false pour "${invalidVal}"`
      );
    }
  });

  it('bloque downloadData() et exportToClipboard() quand étalonné avec #scale-input invalide', async () => {
    measurement.scale.scaleSegment = { x1: 0, y1: 0, x2: 0.5, y2: 0 };
    scaleInputElement.value = '2';
    measurement.scale.update(1);
    assert.equal(measurement.scale.value, 4);

    // L'utilisateur vide ou invalide le champ après étalonnage
    scaleInputElement.value = '0';

    const downloaded = measurement.downloadData('pw', 'pointage');
    assert.equal(downloaded, false, 'downloadData() doit être bloqué et retourner false');

    await measurement.exportToClipboard();
    assert.equal(clipboardWriteCalled, false, 'exportToClipboard() ne doit pas écrire dans le presse-papiers');
  });

  it('nettoie la classe has-background-danger de #scale-input lors de init()', () => {
    assert.ok(
      removedClasses.includes('has-background-danger'),
      'init() doit retirer has-background-danger sur #scale-input'
    );
  });

  it('exportToClipboard() utilise le repli textarea + execCommand si navigator.clipboard est indisponible', async () => {
    const origExecCommand = global.document.execCommand;
    const origCreateElement = global.document.createElement;
    let execCommandCalledWith = null;
    let copiedTextareaValue = null;
    let selected = false;
    let removed = false;

    Object.defineProperty(global.navigator, 'clipboard', {
      configurable: true,
      value: undefined
    });
    global.document.execCommand = (cmd) => {
      execCommandCalledWith = cmd;
      return true;
    };
    global.document.createElement = (tag) => {
      const el = createMockElement();
      el.tagName = tag;
      el.select = () => {
        selected = true;
        copiedTextareaValue = el.value;
      };
      el.remove = () => { removed = true; };
      return el;
    };

    try {
      await assert.doesNotReject(async () => {
        await measurement.exportToClipboard();
      });
      assert.equal(execCommandCalledWith, 'copy');
      assert.equal(selected, true);
      assert.equal(removed, true);
      assert.ok(copiedTextareaValue && copiedTextareaValue.includes('\t'), 'Le TSV doit être copié via le textarea de repli');
    } finally {
      global.document.execCommand = origExecCommand;
      global.document.createElement = origCreateElement;
    }
  });

  it('exportToClipboard() ne crashe pas si navigator.clipboard et execCommand sont tous deux indisponibles', async () => {
    const origExecCommand = global.document.execCommand;
    Object.defineProperty(global.navigator, 'clipboard', {
      configurable: true,
      value: undefined
    });
    global.document.execCommand = undefined;

    try {
      await assert.doesNotReject(async () => {
        await measurement.exportToClipboard();
      });
    } finally {
      global.document.execCommand = origExecCommand;
    }
  });
});
