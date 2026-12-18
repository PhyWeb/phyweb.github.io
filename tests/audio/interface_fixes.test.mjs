import '../helpers/setup.mjs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Common, Serie } from '../../common/common.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe('Audio - Correctifs d\'interface, de configuration et de typage', () => {
  it('Common.colors contient primaryRGB avec la bonne valeur', () => {
    if (!document.documentElement) {
      document.documentElement = {
        addEventListener: () => {},
        removeEventListener: () => {},
        classList: { add: () => {}, remove: () => {}, contains: () => false }
      };
    }
    const common = new Common('TestApp');
    assert.equal(common.colors.primaryRGB, 'rgb(0, 209, 178)');
    assert.equal(common.colors.primary, 'hsl(171, 100.00%, 41.00%)');
  });

  it('audio/index.html a max="60" pour #sample-length-input', () => {
    const htmlPath = path.resolve(__dirname, '../../audio/index.html');
    const html = fs.readFileSync(htmlPath, 'utf8');
    assert.match(
      html,
      /<input[^>]*id="sample-length-input"[^>]*max="60"/,
      'L\'élément #sample-length-input doit avoir max="60"'
    );
  });

  it('audio/main.js convertit la fréquence en nombre sur change', () => {
    const mainPath = path.resolve(__dirname, '../../audio/main.js');
    const main = fs.readFileSync(mainPath, 'utf8');

    assert.ok(
      main.includes('recSampleRate = parseFloat($("#rec-samplerate-select").value);'),
      'recSampleRate doit être converti avec parseFloat()'
    );

    assert.ok(
      main.includes('$("#save-samplerate-select").addEventListener("change", () => {'),
      'save-samplerate-select doit écouter l\'événement change'
    );
    assert.ok(
      main.includes('baseSampleRate / parseFloat($("#save-samplerate-select").value);'),
      'displaySampleRateLvl doit utiliser parseFloat sur la valeur du select'
    );
  });

  it('audio/main.js met à jour l\'axe X avec setExtremes dans recordGraphDraw', () => {
    const mainPath = path.resolve(__dirname, '../../audio/main.js');
    const main = fs.readFileSync(mainPath, 'utf8');

    assert.ok(
      main.includes('recWaveChart.xAxis[0].setExtremes(0, recWaveData.getDuration(), false);'),
      'recWaveChart doit appeler setExtremes sur xAxis[0]'
    );
    assert.ok(
      !main.includes('recWaveChart.xAxis.max = recWaveData.getDuration();'),
      'L\'ancienne assignation inopérante xAxis.max doit être retirée'
    );
  });

  it('audio/main.js formate l\'étiquette d\'amplification avec virgule et une décimale', () => {
    const mainPath = path.resolve(__dirname, '../../audio/main.js');
    const main = fs.readFileSync(mainPath, 'utf8');

    assert.ok(
      main.includes('$("#amplification-label").innerHTML = "x " + parseFloat(audio.gain).toFixed(1).replace(\'.\', \',\');'),
      'L\'étiquette d\'amplification doit formater avec toFixed(1) et remplacer le point par une virgule'
    );
  });

  it('audio/main.js initialise range avec [0, rtLength] lors de la sauvegarde depuis le Temps Réel', () => {
    const mainPath = path.resolve(__dirname, '../../audio/main.js');
    const main = fs.readFileSync(mainPath, 'utf8');

    // Vérifie que tabManager.activeTab == 0 a [0, rtLength]
    const rtSaveBlockMatch = main.match(/if\s*\(\s*tabManager\.activeTab\s*==\s*0\s*\)\s*\{[\s\S]*?else\s*\{/);
    assert.ok(rtSaveBlockMatch, 'Le bloc if(tabManager.activeTab == 0) doit être présent');
    assert.ok(
      rtSaveBlockMatch[0].includes('range: {xRange: [0, rtLength], yRange: [undefined, undefined]}'),
      'L\'onglet Temps Réel doit avoir xRange: [0, rtLength]'
    );

    // Et que le bloc else a [undefined, undefined]
    const elseBlockMatch = main.match(/else\s*\{[\s\S]*?tabManager\.newTab/);
    assert.ok(elseBlockMatch, 'Le bloc else doit être présent');
    assert.ok(
      elseBlockMatch[0].includes('range: {xRange: [undefined, undefined], yRange: [undefined, undefined]}'),
      'L\'onglet Acquisition doit conserver xRange: [undefined, undefined]'
    );
  });

  it('audio/main.js exporte vers Grapher avec le commentaire PhyWeb Audio', () => {
    const mainPath = path.resolve(__dirname, '../../audio/main.js');
    const main = fs.readFileSync(mainPath, 'utf8');

    assert.ok(
      main.includes('exportToPW(series, {rowMustBeComplete : false}, "Audio", "// Enregistrement PhyWeb Audio");'),
      'L\'export vers Grapher doit porter le commentaire // Enregistrement PhyWeb Audio'
    );
    assert.ok(
      !main.includes('exportToPW(series, {rowMustBeComplete : false}, "Audio", "// Enregistrement PhyWeb Tracker");'),
      'L\'ancien commentaire PhyWeb Tracker doit être retiré'
    );
  });

  it('audio/index.html et audio.css gèrent correctement les ombres de la navbar et de la barre d\'onglets sans double ombre', () => {
    const htmlPath = path.resolve(__dirname, '../../audio/index.html');
    const html = fs.readFileSync(htmlPath, 'utf8');

    // Le conteneur parent ne doit pas avoir has-box-shadow (sinon double ombre quand tab-bar est masqué)
    assert.match(
      html,
      /<div class="p-0 has-background-white">\s*<nav class="navbar has-box-shadow/,
      'Le conteneur ne doit pas avoir has-box-shadow, mais la navbar doit l\'avoir'
    );

    // #tab-bar doit avoir has-box-shadow pour projeter l'ombre inférieure sous les onglets
    assert.match(
      html,
      /<div class="[^"]*has-box-shadow[^"]*" id="tab-bar"/,
      '#tab-bar doit avoir has-box-shadow'
    );

    // audio.css doit définir z-index < 30 pour que l'ombre de la navbar passe par-dessus tab-bar
    const cssPath = path.resolve(__dirname, '../../audio/lib/audio.css');
    const css = fs.readFileSync(cssPath, 'utf8');
    assert.match(
      css,
      /#tab-bar\s*\{[^}]*position:\s*relative;[^}]*z-index:\s*10;/,
      '#tab-bar doit être position: relative avec z-index: 10 dans audio.css'
    );

    // Retrait du petit trait à la jonction entre navbar et tab-bar (pas de bordure ni d'anneau 1px de box-shadow)
    assert.match(
      css,
      /\.navbar\s*\{[^}]*border-bottom:\s*none[^}]*box-shadow:\s*[^;]+!important;/,
      'La navbar doit avoir border-bottom: none et une ombre explicite'
    );
    assert.doesNotMatch(
      css,
      /\.navbar\s*\{[^}]*0px\s+0px\s+0px\s+1px/,
      'La navbar ne doit pas avoir d\'anneau 1px sur les 4 côtés'
    );
    assert.match(
      css,
      /#tab-bar\s*\{[^}]*border-top:\s*none[^}]*box-shadow:\s*[^;]+!important;/,
      '#tab-bar doit avoir border-top: none et une ombre explicite'
    );
    assert.doesNotMatch(
      css,
      /#tab-bar\s*\{[^}]*0px\s+0px\s+0px\s+1px/,
      '#tab-bar ne doit pas avoir d\'anneau 1px sur les 4 côtés'
    );

    // #save-tabs vide ne doit pas avoir de border-bottom (qui remonterait en haut à y=0 et créerait un trait entre les barres)
    assert.match(
      css,
      /#save-tabs:empty[^{]*\{[^}]*border-bottom:\s*none/s,
      '#save-tabs:empty doit supprimer border-bottom'
    );
    assert.match(
      html,
      /<ul id="save-tabs"><\/ul>/,
      '#save-tabs doit être strictement vide dans le HTML initial'
    );
  });

  it('audio/index.html configure l\'attribut autofocus pour le nom d\'onglet (#save-name-input) et le nom de fichier de sauvegarde (#file-name-input)', () => {
    const htmlPath = path.resolve(__dirname, '../../audio/index.html');
    const html = fs.readFileSync(htmlPath, 'utf8');

    assert.match(
      html,
      /<input[^>]*id="save-name-input"[^>]*autofocus/,
      '#save-name-input doit avoir l\'attribut autofocus'
    );
    assert.match(
      html,
      /<input[^>]*id="file-name-input"[^>]*autofocus/,
      '#file-name-input doit avoir l\'attribut autofocus'
    );
    assert.match(
      html,
      /<div id="save-modal"[^>]*>[\s\S]*?<header class="modal-card-head[^"]*">[\s\S]*?<button class="delete modal-close-button"[^>]*data-modal-cancel/,
      '#save-modal doit posséder un bouton de fermeture avec data-modal-cancel'
    );
  });

  it('audio/main.js utilise modalManager.openModal pour ouvrir les modales #save-modal et #download-modal', () => {
    const mainPath = path.resolve(__dirname, '../../audio/main.js');
    const main = fs.readFileSync(mainPath, 'utf8');

    // Vérifie l'ouverture de save-modal via modalManager
    assert.ok(
      main.includes('common.modalManager.openModal($("#save-modal"));'),
      '#save-modal doit être ouvert via common.modalManager.openModal'
    );
    assert.ok(
      !main.includes('$("#save-modal").classList.add("is-active");'),
      '#save-modal ne doit plus être ouvert par classList.add("is-active")'
    );

    // Vérifie l'ouverture de download-modal via modalManager
    assert.ok(
      main.includes('common.modalManager.openModal($("#download-modal"));'),
      '#download-modal doit être ouvert via common.modalManager.openModal'
    );
    assert.ok(
      !main.includes('$("#download-modal").classList.add("is-active");'),
      '#download-modal ne doit plus être ouvert par classList.add("is-active")'
    );
  });

  it('audio/main.js ne duplique pas la validation Entrée gérée par ModalManager sur #save-name-input et #file-name-input', () => {
    const mainPath = path.resolve(__dirname, '../../audio/main.js');
    const htmlPath = path.resolve(__dirname, '../../audio/index.html');
    const main = fs.readFileSync(mainPath, 'utf8');
    const html = fs.readFileSync(htmlPath, 'utf8');

    assert.match(html, /id="confirm-save-button"[^>]*data-modal-confirm/, '#confirm-save-button doit porter data-modal-confirm');
    assert.match(html, /id="download-file-button"[^>]*data-modal-confirm/, '#download-file-button doit porter data-modal-confirm');

    assert.ok(
      !main.includes('$("#save-name-input").addEventListener("keyup"'),
      '#save-name-input ne doit pas dupliquer la validation Entrée via keyup'
    );
    assert.ok(
      !main.includes('$("#file-name-input").addEventListener("keyup"'),
      '#file-name-input ne doit pas dupliquer la validation Entrée via keyup'
    );
  });

  it('audio/main.js appelle rtFourierChart.reflow() au démarrage en mode complet', () => {
    const mainPath = path.resolve(__dirname, '../../audio/main.js');
    const main = fs.readFileSync(mainPath, 'utf8');

    const completeModeMatch = main.match(/\$\("#complete-mode-button"\)\.addEventListener\("click",[\s\S]*?\n\}\);/);
    assert.ok(completeModeMatch, 'Le gestionnaire de #complete-mode-button doit être présent');
    assert.ok(
      completeModeMatch[0].includes('rtWaveChart.reflow();'),
      'rtWaveChart.reflow() doit être appelé au démarrage en mode complet'
    );
    assert.ok(
      completeModeMatch[0].includes('rtFourierChart.reflow();'),
      'rtFourierChart.reflow() doit être appelé au démarrage en mode complet pour éviter le graphique tronqué'
    );
  });

  it('audio/main.js applique l\'échelle dB au spectrogramme temporel et recalcule le spectre sur changement de sampleRate', () => {
    const mainPath = path.resolve(__dirname, '../../audio/main.js');
    const main = fs.readFileSync(mainPath, 'utf8');

    assert.ok(main.includes('function formatTemporalFourierForDisplay('), 'formatTemporalFourierForDisplay doit être définie');
    assert.ok(main.includes('function updateTemporalFourierScaleOptions('), 'updateTemporalFourierScaleOptions doit être définie');
    assert.ok(main.includes('savTemporalFourierChart.series[0].setData(formatTemporalFourierForDisplay('), 'Le spectrogramme doit passer par formatTemporalFourierForDisplay');
    assert.ok(main.includes('if (chunks.length === 0)'), 'onFourierReplotButtonClick doit protéger contre chunks.length === 0');
    assert.ok(
      main.includes('currentSave.fLinearData = computeFourier(currentSave.linearData, newSampleRate, currentSave.fourierPlottingRange);'),
      'Le changement de #save-samplerate-select doit recalculer le spectre'
    );
  });

  it('audio/index.html et audio/main.js alignent la modale #file-length-modal sur 60s, corrigent la hauteur d\'aperçu et l\'arrêt de pré-écoute', () => {
    const htmlPath = path.resolve(__dirname, '../../audio/index.html');
    const mainPath = path.resolve(__dirname, '../../audio/main.js');
    const html = fs.readFileSync(htmlPath, 'utf8');
    const main = fs.readFileSync(mainPath, 'utf8');

    assert.match(html, /id="file-preview-graph-container" class="mb-4" style="height: 130px; width: 100%;"/);
    assert.match(html, /id="start-length-input"[^>]*step="any"|step="any"[^>]*id="start-length-input"/);
    assert.match(html, /id="end-length-input"[^>]*step="any"|step="any"[^>]*id="end-length-input"/);
    assert.ok(main.includes('const MAX_FILE_LOAD_DURATION = 60;'));
    assert.ok(main.includes('_rawData.duration > MAX_FILE_LOAD_DURATION'));
    assert.ok(main.includes('document.querySelectorAll("#file-length-modal .modal-close-button, #file-length-modal .modal-background")'));
  });

  it('audio/index.html utilise <button type="button"> pour Pause/Copier et step="any" sur tous les champs de bornes temporelles', () => {
    const htmlPath = path.resolve(__dirname, '../../audio/index.html');
    const html = fs.readFileSync(htmlPath, 'utf8');

    assert.match(html, /<button type="button"[^>]*id="pause-button"/);
    assert.match(html, /<button type="button"[^>]*id="rt-save-to-tab-button"/);
    for (const id of ['start-size-input', 'end-size-input', 'stg-start-size-input', 'stg-end-size-input', 'start-length-input', 'end-length-input']) {
      assert.match(html, new RegExp(`step="any"[^>]*id="${id}"|id="${id}"[^>]*step="any"`), `#${id} doit avoir step="any"`);
    }
  });

  it('audio/main.js protège les enregistrements non sauvegardés (Acquisition + onglets) dans hasAudioData()', () => {
    const mainPath = path.resolve(__dirname, '../../audio/main.js');
    const main = fs.readFileSync(mainPath, 'utf8');

    assert.ok(
      main.includes('const hasAudioData = () => audioSaveState.hasUnsavedData(saves);'),
      'hasAudioData doit déléguer à audioSaveState.hasUnsavedData(saves)'
    );
  });

  it('audio/main.js vérifie series[0].length (et non series[0].data) lors de la sauvegarde et de l\'envoi vers Grapher', () => {
    const s = new Serie('Temps', 's');
    s.setData([0, 0.001, 0.002]);
    assert.equal(s.length, 3);
    assert.equal(s.data, undefined, 'Serie étend Array et ne possède pas de propriété .data');

    const mainPath = path.resolve(__dirname, '../../audio/main.js');
    const main = fs.readFileSync(mainPath, 'utf8');

    assert.ok(
      !main.includes('series[0].data'),
      'audio/main.js ne doit pas tester series[0].data sur une instance Serie'
    );
    const matches = main.match(/if \(!series \|\| !series\[0\] \|\| series\[0\]\.length === 0\)/g) || [];
    assert.equal(
      matches.length,
      2,
      'Les deux parcours (sauvegarde fichier et envoi vers Grapher) doivent tester series[0].length === 0'
    );
    assert.ok(
      main.includes('let s = saves[tabManager.activeTab - 2];\r\n    if (!s) return null;') ||
      main.includes('let s = saves[tabManager.activeTab - 2];\n    if (!s) return null;'),
      'getActiveData() doit retourner null si aucun onglet sauvegardé ne correspond'
    );
  });
});
