import VIDEOLIST from "./modules/videolist.js"

import EXTRACTOR from "./modules/extractor.js"
import MEASUREMENT from "./modules/measurement.js"
import PLAYER from "./modules/player.js"
import { isSupportedVideoFile } from "./modules/videoValidator.js"
import { computeColumnWidth, applyResize } from "./modules/layoutResizer.js"

import {Common, setupGlobalShortcuts, alertModal, shortcutsModal, showToast, NavigationManager, exportToPW, FileDropManager, isNumber} from "../common/common.js"

import ExchangeManager from '../common/modules/ExchangeManager.js';

const $ = document.querySelector.bind(document);

let videolist = new VIDEOLIST();
let extractor = new EXTRACTOR();
let measurement = new MEASUREMENT();
let player = new PLAYER($("#videoContainer"), $("#videoCanvas"), measurement, extractor);

// Gestionnaire de redimensionnement des colonnes
let isHandlerDragging = false;

document.addEventListener('DOMContentLoaded', () => {
// Common
let common = new Common("Tracker");
extractor.setModalManager(common.modalManager);
player.setModalManager(common.modalManager);

// Initialisation des raccourcis clavier globaux
const isCalibrating = () => player.isCalibrating;

const openShortcutsModal = () => {
  shortcutsModal({
    app: 'Tracker',
    sections: [
      {
        title: 'Fichier & Onglets',
        items: [
          { label: 'Ouvrir une vidéo', keys: ['Ctrl+O', 'Ctrl+N'] },
          { label: 'Sauvegarder', keys: 'Ctrl+S' },
          { label: 'Envoyer vers Grapher', keys: 'Ctrl+Maj+G' },
          { label: 'Paramètres', keys: 'Ctrl+,' },
          { label: 'Onglet Étalonnage', keys: 'Alt+1' },
          { label: 'Onglet Mesures', keys: 'Alt+2' },
          { label: 'Plein écran', keys: 'F11' },
          { label: 'Annuler origine / étalonnage', keys: 'Échap' },
          { label: 'Raccourcis clavier', keys: ['?', 'F1'] }
        ]
      },
      {
        title: 'Lecteur & Pointage',
        items: [
          { label: 'Lecture / Pause', keys: 'Espace' },
          { label: 'Image suivante / précédente', keys: ['→ / ←', '↓ / ↑'] },
          { label: 'Avancer / reculer de 10 images', keys: ['Maj+Flèches', 'Page↓ / Page↑'] },
          { label: 'Première / dernière image', keys: ['Début', 'Fin'] },
          { label: 'Activer / masquer la loupe', keys: ['L', 'M'] },
          { label: 'Afficher / masquer les coordonnées', keys: 'C' },
          { label: 'Annuler le dernier point', keys: 'Ctrl+Z' },
          { label: 'Effacer le point de l’image', keys: ['Suppr', 'Retour'] }
        ]
      }
    ]
  });
};

$("#shortcuts-button")?.addEventListener("click", openShortcutsModal);

setupGlobalShortcuts({
  onSave: () => {
    if (isCalibrating()) return;
    $("#save-button").click();
  },
  onNew: () => {
    if (isCalibrating()) return;
    $("#open-video-button").click();
  },
  onOpen: () => {
    if (isCalibrating()) return;
    $("#open-video-button").click();
  },
  onSettings: () => {
    if (isCalibrating()) return;
    $("#settings-button")?.click();
  },
  onHelp: () => {
    if (isCalibrating()) return;
    openShortcutsModal();
  },
  onEscape: () => {
    // Si une modale est ouverte, on annule uniquement celle du premier plan
    if (common?.modalManager?.getActiveModal()) {
      common.modalManager.cancelActiveModal();
      return;
    }
    if (player.originFlag !== "none") {
      player.exitOriginMode();
      return;
    }
    if (player.isScaleMode || (player.segment && player.segment.x1 !== null)) {
      player.exitScaleMode();
      return;
    }
  },
  onTab1: () => {
    if (isCalibrating() || !player.decodedVideo) return;
    $("#etalonnage-button")?.click();
  },
  onTab2: () => {
    if (isCalibrating() || !player.decodedVideo) return;
    $("#mesures-button")?.click();
  },
  onDebug: () => {
  }
});




if ("VideoDecoder" in window) {
  console.log("VideoDecoder supported")
} else {
  console.log("VideoDecoder NOT supported")
  alertModal({
    type: "danger",
    title: "Navigateur non compatible",
    body: `<div class="content has-text-justified">
          <p>PhyWeb utilise des technologies modernes pour fonctionner. Votre navigateur ne prend pas en charge toutes les fonctions nécessaires. </p>
          <p>Exemples de navigateurs compatibles :</p>
          <ul>
            <li>Google Chrome version 94 et +</li>
            <li>Microsoft Edge version 94 et +</li>
            <li>Mozilla Firefox version 130 et +</li>
          </ul>
        </div>`,
    confirm: "OK",
    width: "42rem"
  })
}

// NAVIGATION MANAGER
let lastSavedHash = null;
function markAsSaved() {
  lastSavedHash = JSON.stringify(measurement.getExportSeries());
}

function hasUnsavedData() {
  if(!measurement.series[0]){
    return false;
  }

  let empty = true;
  for(let i = measurement.originFrame; i < measurement.series[0].length; i++){
    for(let j = 0; j < (measurement.series.length - 1) / 2; j++){
      if(measurement.series[(j * 2) + 1][i] !== "" || measurement.series[(j * 2) + 2][i] !== ""){
        empty = false;
      }
    }
  }
  
  if (empty) return false;
  
  const currentHash = JSON.stringify(measurement.getExportSeries());
  return lastSavedHash !== currentHash;
}

const navManager = new NavigationManager(hasUnsavedData);

// Lier les boutons de la barre de navigation
navManager.addLink($('#navbar-brand-home-button'), '../index.html');
navManager.addLink($('#navbar-home-button'), '../index.html');
navManager.addLink($('#navbar-audio-button'), '../audio/index.html');
navManager.addLink($('#navbar-grapher-button'), '../grapher/index.html');

// TABS
$("#etalonnage-button").addEventListener("click", ()=>{
  $("#etalonnage-button").classList.add("is-active");
  $("#mesures-button").classList.remove("is-active");
  $("#etalonnage-panel").classList.remove("is-hidden");
  $("#mesures-panel").classList.remove("is-flex");
  $("#mesures-panel").classList.add("is-hidden");
  if (player.decodedVideo) player.drawFrame(player.currentFrame);
});
$("#mesures-button").addEventListener("click", ()=>{
  $("#mesures-button").classList.add("is-active");
  $("#etalonnage-button").classList.remove("is-active");
  $("#mesures-panel").classList.remove("is-hidden");
  $("#mesures-panel").classList.add("is-flex");
  $("#etalonnage-panel").classList.add("is-hidden");
  if (player.decodedVideo) player.drawFrame(player.currentFrame);
});

function ensureValidScaleForExport() {
  if (!measurement.hasValidScaleInput()) {
    showToast("La distance d'étalonnage (d) est invalide. Veuillez saisir une valeur strictement positive avant d'exporter.", "is-warning");
    $("#etalonnage-button")?.click();
    $("#scale-input")?.focus();
    return false;
  }
  return true;
}

$("#save-button").addEventListener("click", () => {
  if (!ensureValidScaleForExport()) return;
  const series = measurement.getExportSeries();
  if (!series || series.length === 0 || (series[0] && series[0].length === 0)) {
    showToast("Aucune donnée à sauvegarder. Veuillez d'abord charger une vidéo et effectuer un pointage.", "is-warning");
    return;
  }
  common.modalManager.openModal($("#download-modal"));
});

$("#send-to-grapher-button").addEventListener("click", async () => {
  if (!ensureValidScaleForExport()) return;
  const series = measurement.getExportSeries();
  if (!series || series.length === 0 || (series[0] && series[0].length === 0)) {
    showToast("Aucune donnée à exporter vers Grapher. Veuillez d'abord charger une vidéo et effectuer un pointage.", "is-warning");
    return;
  }
  const pw = exportToPW(series, {rowMustBeComplete : false}, "Tracker", "// Pointage PhyWeb Tracker");

  try {
    // Attente de l'enregistrement dans IndexedDB (ou IPC Electron)
    await ExchangeManager.sendToGrapher(pw);
  } catch(e) {
    console.error(e);
    showToast("Une erreur est survenue lors de l'envoi des données à Grapher.", "is-danger");
  }
});

$("#empty-state-phyweb-video-btn")?.addEventListener("click", () => {
  common.modalManager.closeAllModals();
  $("#open-phyweb-video-button")?.click();
});

$("#empty-state-local-video-btn")?.addEventListener("click", () => {
  common.modalManager.closeAllModals();
  $("#file-input")?.click();
});

$("#open-video-button").addEventListener("click", () => {
  common.modalManager.openModal($("#new-modal"));
});

$("#open-phyweb-video-button").addEventListener("click", () => {
  common.modalManager.openModal($("#open-modal"));
});

$("#menu-dropdown-toggle").addEventListener("click", function (event) {
  event.stopPropagation();
  $("#navbar-dropdown")?.classList?.remove("is-active");
  $("#menu-dropdown-container").classList.toggle("is-active");
});

// Fermeture du menu déroulant lors d'un clic extérieur
document.addEventListener("click", function () {
  $("#menu-dropdown-container").classList.remove("is-active");
});

// VIDEOLIST
videolist.init("assets/list.json");
$("#open-video").addEventListener("click", () => {
  const selectedPath = videolist.getSelectedPath?.() || $(".video-item.is-active")?.dataset?.path;
  if (!selectedPath) {
    return;
  }
  if (document.activeElement && typeof document.activeElement.blur === 'function') {
    document.activeElement.blur();
  }
  navManager.confirmAction(() => {
    common.modalManager.closeAllModals();
    player.load("assets/" + selectedPath, $("#force-filesize-modal-input")?.checked ?? false);
  }, {
    title: "Charger la vidéo",
    body: "Le chargement d'une nouvelle vidéo remplacera la vidéo actuelle. Les données non sauvegardées seront perdues.",
    confirmLabel: "Charger"
  });
});

// FILEINPUT
$("#file-input").addEventListener("change", () => {
  if(!$("#file-input").files || !$("#file-input").files[0]){
    return;
  }
  const file = $("#file-input").files[0];
  if (!isSupportedVideoFile(file)) {
    common.modalManager.closeAllModals();
    alertModal({
      type: "danger",
      title: "Codec video non supporté",
      body: `<div class="content">
          <p>La vidéo doit être dans l'un des formats supportés (mp4, webm, mkv, avi, mov, flv) et encodée de manière lisible (ex: H.264, H.265, AV1, VP8, VP9).</p>
        </div>`,
      confirm: {
        label: "OK",
        cb: () => {
          common.modalManager.openModal($("#new-modal"));
        }
      },
      width: "45rem"
    });
    return;
  }

  // Fermer les modales ouvertes (notamment la modale "Ouvrir une vidéo")
  common.modalManager.closeAllModals();

  navManager.confirmAction(() => {
    common.modalManager.closeAllModals();
    player.load(file, $("#force-filesize-modal-input").checked);
  }, {
    title: "Ouvrir un fichier",
    body: "Le chargement d'une nouvelle vidéo remplacera la vidéo actuelle. Les données non sauvegardées seront perdues.",
    confirmLabel: "Ouvrir"
  });
});

$("#file-input").addEventListener("click", () => {
  $("#file-input").value = null; // Réinitialise l'entrée pour autoriser la sélection répétée du même fichier
});

// DRAG AND DROP
const videoDropManager = new FileDropManager(document.body, async (file) => {
  if (!file) return;

  // 1. Vérification du format (exactement comme pour l'input #file-input)
  if (!isSupportedVideoFile(file)) {
    alertModal({
      type: "danger",
      title: "Codec video non supporté",
      body: `<div class="content">
          <p>La vidéo doit être dans l'un des formats supportés (mp4, webm, mkv, avi, mov, flv) et encodée de manière lisible (ex: H.264, H.265, AV1, VP8, VP9).</p>
        </div>`,
      confirm: "OK",
      width: "45rem"
    });
    return;
  }

  // 2. Fermer les éventuelles modales ouvertes (comme la modale "Nouveau")
  common.modalManager.closeAllModals();

  // 3. Demander confirmation avant d'écraser la session courante
  navManager.confirmAction(() => {
    // 4. Charger la vidéo dans le player
    player.load(file, $("#force-filesize-modal-input").checked);
  }, {
    title: "Ouvrir un fichier",
    body: "Le chargement d'une nouvelle vidéo remplacera la vidéo actuelle. Les données non sauvegardées seront perdues.",
    confirmLabel: "Ouvrir"
  });
});

// RESIZEVIDEO
$("#open-resized-video").addEventListener("click", ()=>{
  common.modalManager.closeAllModals();
  extractor.extract();
});

document.querySelectorAll("#file-size-modal .modal-background, #file-size-modal .modal-close-button, #file-size-modal .delete").forEach((el) => {
  el.addEventListener("click", () => {
    extractor.cancelPendingAnalysis();
  });
});

// Curseur de sélection de fichier
noUiSlider.create($("#file-slider"), {
  start: [0, 10],
  connect: true,
  range: {
    'min': 0,
    'max': 10
  },
  behaviour: 'tap-drag',
  tooltips: false,
  pips: {
    mode: 'steps',
    stepped: true,
    density: 4
	}
});
$("#file-slider").noUiSlider.on('update', function (values, handle) {
  let value = values[handle];

  if (handle) {
    $("#end-size-input").value = value;
  } else {
    $("#start-size-input").value = value;
  }

  if($("#file-size-modal").classList.contains("is-active")){
    player.extractor.updateSize();
  }
});
$("#start-size-input").addEventListener('change', function () {
  $("#file-slider").noUiSlider.set([this.value, null]);
});
$("#end-size-input").addEventListener('change', function () {
  $("#file-slider").noUiSlider.set([null, this.value]);
});

// MAGNIFIER
$("#magnifier-button").addEventListener("click", ()=>{player.toggleMagnifier();});

// SETTINGS
// Coordinates
function isCoordinatesPanelExpanded() {
  return $("#toggle-arrow").classList.contains("fa-chevron-left");
}

// Fonction centrale pour appliquer le style du tiroir selon l'état souhaité
function setCoordinatesPanelExpanded(isExpanded) {
  const panel = $("#coordinates-panel");
  const arrow = $("#toggle-arrow");
  const checkbox = $("#show-coordinates-input");

  checkbox.checked = isExpanded;

  if (isExpanded) {
    // Déploiement
    panel.style.transform = "translateX(calc(100% + 10px))";
    panel.style.boxShadow = ""; // Restaure l'ombre Bulma
    
    arrow.classList.remove("fa-chevron-right");
    arrow.classList.add("fa-chevron-left");
  } else {
    // Repli
    panel.style.transform = "translateX(24px)";
    panel.style.boxShadow = "none"; // Coupe l'ombre pour éviter la superposition
    
    arrow.classList.remove("fa-chevron-left");
    arrow.classList.add("fa-chevron-right");
  }
}

// Clic sur le bouton de bascule du panneau latéral
$("#toggle-coordinates-button").addEventListener("click", () => {
  setCoordinatesPanelExpanded(!isCoordinatesPanelExpanded());
});

// Boîte de dialogue des paramètres
$("#settings-button").addEventListener("click", ()=>{
  $("#max-digits-input").value = measurement.maxDigits;
  $("#show-coordinates-input").checked = isCoordinatesPanelExpanded();
});

$("#validate-settings-button").addEventListener("click", ()=>{
  const rawDigits = $("#max-digits-input").value;
  const parsedDigits = parseInt(rawDigits, 10);
  if (!isNumber(rawDigits) || isNaN(parsedDigits)) {
    showToast("Valeur invalide pour le nombre de décimales.", "is-warning");
    return;
  }
  const clampedDigits = Math.min(9, Math.max(0, parsedDigits));
  $("#max-digits-input").value = clampedDigits;
  measurement.setMaxDigits(clampedDigits);
  setCoordinatesPanelExpanded($("#show-coordinates-input").checked);
  common.modalManager.closeModal($("#settings-modal"));
});

// CONTROLBAR
$("#play-button").addEventListener("click", ()=>{player.play();});
$("#pause-button").addEventListener("click", ()=>{player.pause();});
$("#first-button").addEventListener("click", ()=>{player.firstFrame();});
$("#previous-button").addEventListener("click", ()=>{player.previousFrame();});
$("#next-button").addEventListener("click", ()=>{player.nextFrame();});
$("#last-button").addEventListener("click", ()=>{player.lastFrame();});

$("#frame-scrubber")?.addEventListener("input", (e) => {
  if (!player.decodedVideo) return;
  const targetFrame = parseInt(e.target.value, 10);
  if (!isNaN(targetFrame)) {
    player.setFrame(targetFrame);
  }
});

$("#frame-scrubber")?.addEventListener("change", (e) => {
  e.target.blur?.();
});

// RACCOURCIS CLAVIER DU LECTEUR ET DE L'INTERFACE
document.addEventListener('keydown', (e) => {
  const isAltGr = Boolean(e.getModifierState && e.getModifierState('AltGraph'));
  const isCtrlOrCmd = (e.ctrlKey || e.metaKey) && !isAltGr;
  const isAlt = e.altKey && !isAltGr;
  const key = e.key ? e.key.toLowerCase() : '';

  if (!e.repeat && !isCalibrating() && !document.querySelector('.modal.is-active')) {
    if (isCtrlOrCmd && e.shiftKey && !isAlt && key === 'g') {
      e.preventDefault();
      $("#send-to-grapher-button")?.click();
      return;
    }

    if (!isCtrlOrCmd && !isAlt && !e.shiftKey && !isAltGr && key === 'c' && player.decodedVideo) {
      const activeEl = document.activeElement;
      const tag = activeEl?.tagName ? String(activeEl.tagName).toLowerCase() : '';
      const isTyping = tag === 'input' ||
                       tag === 'textarea' ||
                       tag === 'select' ||
                       Boolean(activeEl?.isContentEditable);
      if (!isTyping) {
        e.preventDefault();
        $("#toggle-coordinates-button")?.click();
        return;
      }
    }
  }

  player.handleKeydown(e);
});

// ORIGIN
$("#topright").addEventListener("click", ()=> {
  player.enterOriginMode("topright");
  $("#videoCanvas").style.cursor = "url(lib/cursors/upright.svg) 8 22, crosshair"
})

$("#topleft").addEventListener("click", ()=> {
  player.enterOriginMode("topleft");
  $("#videoCanvas").style.cursor = "url(lib/cursors/upleft.svg) 22 22, crosshair"
})

$("#downright").addEventListener("click", ()=> {
  player.enterOriginMode("downright");
  $("#videoCanvas").style.cursor = "url(lib/cursors/downright.svg) 8 8, crosshair"
})

$("#downleft").addEventListener("click", ()=> {
  player.enterOriginMode("downleft");
  $("#videoCanvas").style.cursor = "url(lib/cursors/downleft.svg) 22 8, crosshair"
})

// SCALE
$("#segment-button").addEventListener("click", ()=> {
  player.enterScalenMode();
})

// keyboard shortcut
$("#scale-input").addEventListener("keyup", (event)=> {
	if (event.key === "Enter") {
		event.preventDefault();
		$("#scale-input").blur();
	}
});

$("#scale-input").addEventListener("input", ()=> {
  const rawVal = $("#scale-input").value;
  const cleanVal = typeof rawVal === "string" ? rawVal.trim().replace(",", ".") : rawVal;
  const val = parseFloat(cleanVal);
  if(!isNumber(cleanVal) || !Number.isFinite(val) || val <= 0){
    $("#scale-input").classList.add("has-background-danger");
  } else {
    $("#scale-input").classList.remove("has-background-danger");
    measurement.updateTable();
    if (player.decodedVideo) player.drawFrame(player.currentFrame);
  }
})

// keyboard shortcut
$("#origin-frame-input").addEventListener("keyup", (event)=> {
	if (event.key === "Enter") {
		event.preventDefault();
		$("#origin-frame-input").blur();
	}
});
$("#origin-frame-input").addEventListener("change", (e)=> {
  if(e.target.value < 1){e.target.value = 1;}
  if(e.target.value > measurement.series[0].length){e.target.value = measurement.series[0].length;}
  player.setOriginFrame(parseInt(e.target.value) - 1);
});

$("#set-current-origin-frame-button")?.addEventListener("click", (e) => {
  if (!player.decodedVideo || !measurement.series[0]) return;
  const frameNumber = player.currentFrame + 1;
  $("#origin-frame-input").value = frameNumber;
  player.setOriginFrame(player.currentFrame);
  e.currentTarget?.blur?.();
});

// keyboard shortcut
$("#frame-step-input").addEventListener("keyup", (event) => {
	if (event.key === "Enter") {
		event.preventDefault();
		$("#frame-step-input").blur();
	}
});

$("#frame-step-input").addEventListener("change", (e) => {
  const maxStep = Math.max(1, (measurement.series[0]?.length || 50) - 1);
  let val = parseInt(e.target.value, 10);
  if (isNaN(val) || val < 1) {
    val = 1;
  } else if (val > maxStep) {
    val = maxStep;
  }
  e.target.value = val;
  player.frameStep = parseInt(e.target.value, 10) || 1;
});

// keyboard shortcut
$("#ppf-input").addEventListener("keyup", (event)=> {
	if (event.key === "Enter") {
		event.preventDefault();
		$("#ppf-input").blur();
	}
});

$("#ppf-input").addEventListener("change", (e)=> {
  if(e.target.value < 1){e.target.value = 1;}
  if(e.target.value > 9){e.target.value = 9;}
  measurement.setPointPerFrame(parseInt(e.target.value), player);
});

// TABLE CONTROLS
$("#undo-point-button")?.addEventListener("click", (e) => {
  player.undoLastPoint();
  e.currentTarget?.blur?.();
});

$("#clear-table-button").addEventListener("click", ()=> {
  alertModal({
    type: "warning",
    title: "Vider le tableau",
    body: "Etes-vous sûr de vouloir vider le tableau de toutes ses données ?",
    confirm:{
      label: "Vider le tableau",
      cb: ()=>{
        measurement.clearTable();
        player.currentPoint = 0;
        player.drawFrame(player.currentFrame);
      }},
    cancel: "Annuler"
  })
});

$("#clear-row").addEventListener("click", ()=> {
  measurement.clearRow(player.currentFrame);
  player.currentPoint = 0;
  player.drawFrame(player.currentFrame);
});

$("#copy-table-button").addEventListener("click", ()=> {
  if (!ensureValidScaleForExport()) return;
  measurement.exportToClipboard()
});

$("#mesures-send-to-grapher-button")?.addEventListener("click", (e) => {
  $("#send-to-grapher-button")?.click();
  e.currentTarget?.blur?.();
});

// DOWNLOAD
$("#pw-button").addEventListener("click", ()=>{
  $("#pw-button").classList.add('is-link');
  $("#csv-button").classList.remove('is-link');
  $("#rw3-button").classList.remove('is-link');
  $("#csv-options")?.classList.add('is-hidden');
  $("#file-name-input").placeholder = "pointage";
  $("#file-extension-label").textContent = ".pw";
});
$("#csv-button").addEventListener("click", ()=>{
  $("#pw-button").classList.remove('is-link');
  $("#csv-button").classList.add('is-link');
  $("#rw3-button").classList.remove('is-link');
  $("#csv-options")?.classList.remove('is-hidden');
  $("#file-name-input").placeholder = "pointage";
  $("#file-extension-label").textContent = ".csv";
});
$("#rw3-button").addEventListener("click", ()=>{
  $("#pw-button").classList.remove('is-link');
  $("#rw3-button").classList.add('is-link');
  $("#csv-button").classList.remove('is-link');
  $("#csv-options")?.classList.add('is-hidden');
  $("#file-name-input").placeholder = "pointage";
  $("#file-extension-label").textContent = ".rw3";
});

$("#download-file-button").addEventListener("click", ()=>{
  if (!ensureValidScaleForExport()) {
    common.modalManager.closeAllModals();
    return;
  }
  let filename = "pointage";
  if($("#file-name-input").value !== ""){
    filename = $("#file-name-input").value;
  }
  let downloaded = false;
  if($("#pw-button").classList.contains("is-link")){
    downloaded = measurement.downloadData("pw", filename);
  } else if($("#csv-button").classList.contains("is-link")){
    downloaded = measurement.downloadData("csv", filename);
  } else{
    downloaded = measurement.downloadData("rw3", filename);
  }

  if (downloaded) {
    markAsSaved();
  }
  common.modalManager.closeAllModals();
});

// RESIZE
window.addEventListener('resize', () => {
  player.resize();
}, false);

function resize(column2Size) {
  applyResize($("#right-column"), column2Size, player);
}

// HANDLER
const handlerEl = $('.handler');
const stopHandlerDragging = () => {
  if (!isHandlerDragging) return;
  isHandlerDragging = false;
  handlerEl.classList.remove('is-dragging');
  document.body.classList.remove('is-resizing-panel');
};

handlerEl.addEventListener('mousedown', function(e) {
  e.preventDefault();
  isHandlerDragging = true;
  handlerEl.classList.add('is-dragging');
  document.body.classList.add('is-resizing-panel');
});

document.addEventListener('mousemove', (e) => {
  if (!isHandlerDragging) {
    return false;
  }

  const column2Size = computeColumnWidth($("#handler-wrapper").offsetWidth, e.clientX);
  applyResize($("#right-column"), column2Size, player);
});

document.addEventListener('mouseup', stopHandlerDragging);
window.addEventListener('blur', stopHandlerDragging);

resize();

});

export { isSupportedVideoFile };
