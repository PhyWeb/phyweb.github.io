import '../helpers/setup.mjs';
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import App from '../../grapher/modules/app.js';
import Data from '../../grapher/modules/data.js';
import Calculation from '../../grapher/modules/calculation.js';

describe('App - applyCalculation() et interdiction de redéfinir les grandeurs existantes', () => {
  let app;
  let data;
  let toastLog = [];

  beforeEach(() => {
    toastLog = [];

    global.__querySelectorOverride = (sel) => {
      if (sel === '.toast-container') return null;
      return null;
    };

    const collectText = (node) => {
      if (!node) return '';
      return [
        node.innerHTML || '',
        node.textContent || '',
        ...(node.children || []).map(collectText)
      ].filter(Boolean).join(' ');
    };

    // Capture des toasts créés via document.createElement
    global.__createElementOverride = (tag) => {
      const children = [];
      const el = {
        tagName: tag,
        className: '',
        textContent: '',
        innerHTML: '',
        children,
        style: {},
        appendChild: (child) => {
          if (child && typeof child === 'object') {
            children.push(child);
            if (el.className === 'toast-container') {
              toastLog.push({
                className: child.className,
                innerHTML: collectText(child)
              });
            }
          }
          return child;
        },
        remove: () => {}
      };
      return el;
    };

    data = new Data({ significantDigits: 4 });
    // Créer des courbes brutes du tableau
    const curveT = data.addCurve('t', 's');
    const curveX = data.addCurve('x', 'm');
    for (let i = 0; i < 5; i++) {
      curveT.push(i);
      curveX.push(i * 2);
    }

    const mockSpreadsheet = {
      build: () => {},
      addCurve: (title, unit) => data.addCurve(title, unit),
      update: () => {}
    };

    const mockGrapher = {
      setXCurve: () => {},
      updateChart: () => {},
      deleteCurve: () => {},
      chart: { series: [], get: () => null }
    };

    const calculation = new Calculation({ derivatePoints: 5, derivateEdges: true });

    const mockEditor = {
      getValue: () => '',
      setValue: () => {}
    };

    const mockUIManager = {
      updateCalculationUI: () => {},
      updateSortUI: () => {},
      updateXAxisSelector: () => {},
      setCalculationsStale: () => {},
      updateRecalculateButtonVisibility: () => {},
      updateModelToolVisibility: () => {}
    };

    app = new App(data, mockSpreadsheet, mockGrapher, calculation, mockEditor, mockUIManager);
  });

  it('doit bloquer la création d\'un paramètre ayant le même nom qu\'une grandeur brute (ex: x = 5)', () => {
    app.applyCalculation('x = 5');

    // Vérifie qu'un toast d'erreur a été affiché
    assert.equal(toastLog.length > 0, true);
    assert.ok(toastLog.some(t => t.innerHTML.includes('Le symbole &quot;x&quot; est une grandeur existante et ne peut pas être redéfini.') ||
                                  t.innerHTML.includes('Le symbole "x" est une grandeur existante et ne peut pas être redéfini.')));

    // Vérifie que x n'a pas été ajouté aux paramètres
    assert.equal(data.parameters['x'], undefined);

    // Vérifie que la courbe x reste intacte dans data.curves
    const curve = data.getCurveByTitle('x');
    assert.ok(curve);
    assert.equal(curve.type, undefined);
    assert.equal(curve.length, 5);
  });

  it('doit bloquer la création d\'un paramètre avec unité ayant le même nom qu\'une grandeur brute (ex: x_m = 5)', () => {
    app.applyCalculation('x_m = 5');

    assert.equal(toastLog.length > 0, true);
    assert.ok(toastLog.some(t => t.innerHTML.includes('Le symbole &quot;x&quot; est une grandeur existante et ne peut pas être redéfini.') ||
                                  t.innerHTML.includes('Le symbole "x" est une grandeur existante et ne peut pas être redéfini.')));
    assert.equal(data.parameters['x'], undefined);
  });

  it('doit bloquer la redéfinition d\'une grandeur brute par une grandeur calculée (ex: x = 2 * t)', () => {
    app.applyCalculation('x = 2 * t');

    assert.equal(toastLog.length > 0, true);
    assert.ok(toastLog.some(t => t.innerHTML.includes('Le symbole &quot;x&quot; est une grandeur existante et ne peut pas être redéfini.') ||
                                  t.innerHTML.includes('Le symbole "x" est une grandeur existante et ne peut pas être redéfini.')));

    // Toujours une seule courbe x qui est la courbe brute d'origine
    const curvesX = data.curves.filter(c => c.title === 'x');
    assert.equal(curvesX.length, 1);
    assert.equal(curvesX[0].type, undefined);
  });

  it('doit autoriser la création et le recalcul d\'un paramètre valide (ex: m = 2 puis m = 3)', () => {
    app.applyCalculation('m = 2');

    assert.ok(data.parameters['m']);
    assert.equal(data.parameters['m'].value, 2);

    // Recalcul avec nouvelle valeur
    app.applyCalculation('m = 3');
    assert.equal(data.parameters['m'].value, 3);
  });

  it('doit autoriser la création et le recalcul d\'une grandeur calculée valide (ex: v = diff(x, t))', () => {
    app.applyCalculation('v = diff(x, t)');

    const curveV = data.getCurveByTitle('v');
    assert.ok(curveV);
    assert.equal(curveV.type, 'calculation');
    assert.equal(curveV[1], 2); // dx/dt = 2

    // Recalcul
    app.applyCalculation('v = diff(x, t) * 2');
    const updatedV = data.getCurveByTitle('v');
    assert.ok(updatedV);
    assert.equal(updatedV[1], 4);
  });

  it('doit bloquer la redéfinition d\'un paramètre de modèle', () => {
    data.parameters['a'] = { value: 1, unit: '', type: 'model' };

    app.applyCalculation('a = 10');

    assert.equal(toastLog.length > 0, true);
    assert.ok(toastLog.some(t => t.innerHTML.includes('Le symbole &quot;a&quot; est un paramètre de modèle et ne peut pas être redéfini.') ||
                                  t.innerHTML.includes('Le symbole "a" est un paramètre de modèle et ne peut pas être redéfini.')));
    assert.equal(data.parameters['a'].value, 1);
  });

  it('doit appeler spreadsheet.update() et grapher.updateChart() même si les valeurs calculées sont inchangées', () => {
    let spreadsheetUpdates = 0;
    let chartUpdates = 0;
    app.spreadsheet.update = () => { spreadsheetUpdates++; };
    app.grapher.updateChart = () => { chartUpdates++; };

    // Premier calcul : création de la grandeur calculée 'y'
    app.applyCalculation('y = 2 * x');
    assert.equal(spreadsheetUpdates, 2); // 1 dans addCurve, 1 à la fin de applyCalculation
    assert.equal(chartUpdates, 1);

    // Deuxième calcul identique : mise à jour in-place sans ré-appeler addCurve
    app.applyCalculation('y = 2 * x');
    // Le tableur et le graphique doivent toujours être mis à jour à la fin (1 update chacun)
    assert.equal(spreadsheetUpdates, 3);
    assert.equal(chartUpdates, 2);
  });

  it('doit préserver la position et l\'ordre des colonnes calculées lors d\'un recalcul (mesure / calculée / mesure)', () => {
    // Ordre initial : t (mesure), x (mesure)
    // On ajoute une grandeur calculée v = diff(x, t)
    app.applyCalculation('v = diff(x, t)');
    // Ordre : t, x, v

    // L'utilisateur ajoute ensuite une nouvelle mesure brute 'z'
    const curveZ = data.addCurve('z', 'm');
    curveZ.push(10, 20, 30, 40, 50);
    // Ordre : t, x, v (calculée), z (mesure)
    assert.deepEqual(data.curves.map(c => c.title), ['t', 'x', 'v', 'z']);

    const originalCurveV = data.getCurveByTitle('v');
    originalCurveV.color = '#ff00ff'; // Propriété personnalisée

    // Recalcul des formules (par exemple en modifiant les données ou en relançant le calcul)
    app.applyCalculation('v = diff(x, t) * 3');

    // L'ordre des colonnes doit impérativement rester : t, x, v, z (v ne doit PAS passer à droite de z)
    assert.deepEqual(data.curves.map(c => c.title), ['t', 'x', 'v', 'z']);
    assert.equal(data.curves[2].title, 'v');
    assert.equal(data.curves[3].title, 'z');

    // La référence de l'objet Curve et sa couleur doivent être préservées
    const updatedCurveV = data.getCurveByTitle('v');
    assert.equal(updatedCurveV, originalCurveV);
    assert.equal(updatedCurveV.color, '#ff00ff');
    // Les nouvelles valeurs doivent être appliquées
    assert.equal(updatedCurveV[1], 6); // dx/dt * 3 = 2 * 3 = 6
  });

  it('doit ajouter les nouvelles grandeurs calculées à la fin et supprimer les obsolètes', () => {
    // 1. Calcul initial avec v
    app.applyCalculation('v = diff(x, t)');
    const curveZ = data.addCurve('z', 'm');
    curveZ.push(1, 2, 3, 4, 5);
    // Ordre : t, x, v, z
    assert.deepEqual(data.curves.map(c => c.title), ['t', 'x', 'v', 'z']);

    // 2. On ajoute une nouvelle grandeur 'a' et on garde 'v'
    app.applyCalculation('v = diff(x, t)\na = v * 2');
    // Ordre attendu : t, x, v (conservé à l'index 2), z (conservé à l'index 3), a (ajouté à la fin)
    assert.deepEqual(data.curves.map(c => c.title), ['t', 'x', 'v', 'z', 'a']);

    // 3. On supprime 'v' du script (ne garde que 'a = 10 * t')
    app.applyCalculation('a = 10 * t');
    // 'v' doit être supprimé, 'a' doit rester
    assert.deepEqual(data.curves.map(c => c.title), ['t', 'x', 'z', 'a']);
    assert.equal(data.getCurveByTitle('v'), undefined);
  });

  it('gère correctement les commentaires inline (#, // et \') lors de l\'évaluation des formules', () => {
    // Cas signalé : enchaînement de dérivées avec commentaires inline
    const script = [
      '# Calcul cinématique',
      'v_m/s = diff(x, t) # vitesse en m/s',
      'a_m/s^2 = diff(v, t) // accélération en m/s^2',
      'd_km = x / 1000 \' distance en km'
    ].join('\n');

    app.applyCalculation(script);

    const curveV = data.getCurveByTitle('v');
    const curveA = data.getCurveByTitle('a');
    const curveD = data.getCurveByTitle('d');

    assert.ok(curveV, 'La courbe v doit exister');
    assert.equal(curveV.unit, 'm/s');
    assert.ok(curveA, 'La courbe a doit exister sans planter sur //');
    assert.equal(curveA.unit, 'm/s^2');
    assert.ok(curveD, 'La courbe d doit exister sans planter sur \'');
    assert.equal(curveD.unit, 'km');

    // Vérifier les valeurs calculées
    assert.equal(curveV[1], 2); // dx/dt = 2
    assert.equal(curveA[1], 0); // dv/dt = 0 (v est constante = 2)
    assert.equal(curveD[2], 4 / 1000); // 4 / 1000 = 0.004
  });

  it('deleteRow doit supprimer la ligne des courbes et marquer les calculs obsolètes sans recalculer automatiquement', () => {
    app.editor.getValue = () => 'y = 2 * x';
    app.applyCalculation('y = 2 * x');

    let staleCalled = null;
    app.uiManager.setCalculationsStale = (val) => { staleCalled = val; };

    let applyCalculationCalled = false;
    const origApply = app.applyCalculation.bind(app);
    app.applyCalculation = (...args) => {
      applyCalculationCalled = true;
      return origApply(...args);
    };

    const curveY = data.getCurveByTitle('y');
    assert.equal(curveY.length, 5);
    assert.deepEqual([...curveY], [0, 4, 8, 12, 16]);

    // Suppression de la ligne 2 (x=4, y=8)
    app.deleteRow(2, 1);

    // Ne doit pas avoir appelé applyCalculation automatiquement
    assert.equal(applyCalculationCalled, false);
    // Doit avoir marqué les calculs comme obsolètes
    assert.equal(staleCalled, true);

    // Les données brutes et calculées doivent avoir 4 éléments
    assert.equal(data.getCurveByTitle('x').length, 4);
    assert.equal(curveY.length, 4);
    assert.deepEqual([...curveY], [0, 4, 12, 16]);
  });

  it('deleteRow doit mettre à jour le tableur et le graphique si l\'éditeur est vide', () => {
    app.editor.getValue = () => '   ';
    let spreadsheetUpdates = 0;
    let chartUpdates = 0;
    app.spreadsheet.update = () => { spreadsheetUpdates++; };
    app.grapher.updateChart = () => { chartUpdates++; };

    app.deleteRow(1, 1);

    assert.equal(data.getCurveByTitle('x').length, 4);
    assert.equal(spreadsheetUpdates, 1);
    assert.equal(chartUpdates, 1);
  });

  it('doit afficher les erreurs d\'évaluation (ex: dérivée non triée) via des toasts is-danger', () => {
    const curveT = data.getCurveByTitle('t');
    curveT.length = 0;
    curveT.push(0, 1, 3, 2, 4);

    const success = app.applyCalculation('v = diff(x, t)');

    assert.equal(success, false);
    assert.equal(toastLog.length > 0, true);
    const errorToast = toastLog.find(t => t.innerHTML.includes('la grandeur de dérivation n\'est pas triée'));
    assert.ok(errorToast, 'Un toast d\'erreur de dérivation non triée doit être affiché');
    assert.ok(errorToast.className.includes('is-danger'));
  });

  it('doit afficher les erreurs de valeurs identiques consécutives via des toasts is-danger', () => {
    const curveT = data.getCurveByTitle('t');
    curveT.length = 0;
    curveT.push(0, 1, 1, 2, 3);

    const success = app.applyCalculation('v = diff(x, t)');

    assert.equal(success, false);
    assert.equal(toastLog.length > 0, true);
    const errorToast = toastLog.find(t => t.innerHTML.includes('la grandeur de dérivation contient deux valeurs identiques consécutives'));
    assert.ok(errorToast, 'Un toast d\'erreur de valeurs identiques consécutives doit être affiché');
    assert.ok(errorToast.className.includes('is-danger'));
  });

  it('doit supprimer une courbe calculée lorsqu\'elle est modifiée en paramètre scalaire (pas de courbe zombie)', () => {
    // 1. L'utilisateur définit une courbe calculée E = 2 * x
    app.applyCalculation('E = 2 * x');

    const curveE = data.getCurveByTitle('E');
    assert.ok(curveE, 'La courbe calculée E doit exister');
    assert.equal(curveE.type, 'calculation');
    assert.equal(data.parameters['E'], undefined, 'E ne doit pas être dans les paramètres');

    // 2. L'utilisateur modifie la ligne en paramètre scalaire : E = 10
    app.applyCalculation('E = 10');

    // E doit être dans data.parameters
    assert.ok(data.parameters['E'], 'E doit être dans data.parameters');
    assert.equal(data.parameters['E'].value, 10);

    // L'ancienne courbe calculée E ne doit plus exister dans data.curves
    assert.equal(data.getCurveByTitle('E'), undefined, 'L\'ancienne courbe E ne doit plus exister dans data.curves');
    assert.equal(data.curves.some(c => c.title === 'E'), false, 'data.curves ne doit pas contenir de courbe zombie E');
  });

  it('doit supprimer les modèles dépendant d\'une courbe calculée devenue paramètre', () => {
    // 1. Création de la courbe calculée E
    app.applyCalculation('E = 2 * x');

    // Ajout d'un modèle dépendant de E
    const mockModel = { id: 'model_1', x: { title: 't' }, y: { title: 'E' }, parameters: [] };
    data.models.push(mockModel);
    assert.equal(data.models.length, 1);

    // 2. Conversion de E en paramètre scalaire
    app.applyCalculation('E = 10');

    // Le modèle dépendant de la courbe E doit être supprimé
    assert.equal(data.models.length, 0, 'Le modèle dépendant de la courbe E doit être supprimé');
    assert.equal(data.getCurveByTitle('E'), undefined, 'La courbe E doit être supprimée');
    assert.equal(data.parameters['E'].value, 10);
  });
});
