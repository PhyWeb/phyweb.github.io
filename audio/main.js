import FOURIER from "./modules/fourier.js"
import {PhyAudio, convertFloat32ToInt16, resampleLinear, LinearData, clampSampleRange, formatAudioDuration} from "./modules/audio.js"

import {Common, setupGlobalShortcuts ,alertModal, shortcutsModal, showToast, TabManager, NavigationManager, downloadFile, exportToPW, exportToCSV, exportToRW3, Serie, FileDropManager} from "../common/common.js"

import ExchangeManager from '../common/modules/ExchangeManager.js';

const $ = document.querySelector.bind(document);

document.addEventListener('DOMContentLoaded', () => {

// Common
let common = new Common("Audio");

const openShortcutsModal = () => {
  shortcutsModal({
    app: 'Audio',
    sections: [
      {
        title: 'Fichier & Affichage',
        items: [
          { label: 'Nouvelle session', keys: 'Ctrl+N' },
          { label: 'Ouvrir un fichier audio', keys: 'Ctrl+O' },
          { label: 'Sauvegarder', keys: 'Ctrl+S' },
          { label: 'Plein écran', keys: 'F11' },
          { label: 'Fermer une fenêtre', keys: 'Échap' },
          { label: 'Raccourcis clavier', keys: ['?', 'F1'] }
        ]
      },
      {
        title: 'Contrôle & Navigation',
        items: [
          { label: 'Pause / Reprise (Temps réel) ou Lecture / Arrêt', keys: 'Espace' },
          { label: 'Lancer / Arrêter l’acquisition micro', keys: 'R' },
          { label: 'Changer d’onglet', keys: 'Alt+1…9' }
        ]
      }
    ]
  });
};

$("#shortcuts-button")?.addEventListener("click", openShortcutsModal);

// Initialisation des raccourcis clavier globaux
setupGlobalShortcuts({
  onSave: () => {
    $("#save-button").click();
  },
  onNew: () => {
    $("#new-session-button").click();
  },
  onOpen: () => {
    $("#menu-open-file-button").click();
  },
  onTab: (tabNumber) => {
    const idx = tabNumber - 1;
    if (idx < 0 || idx >= tabManager.tabs.length) return false;
    if (idx !== tabManager.activeTab) {
      tabManager.onTabClicked(idx);
    }
  },
  onHelp: openShortcutsModal,
  onDebug: () => {
  }
});

// Raccourcis clavier spécifiques à Audio (Espace, R)
document.addEventListener('keydown', (e) => {
  if (e.repeat) return;

  const isAltGr = Boolean(e.getModifierState && e.getModifierState('AltGraph'));
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || isAltGr) return;

  // Ne rien faire si une modale est active
  if (document.querySelector('.modal.is-active')) return;

  // Ne rien faire si l'utilisateur saisit dans un champ
  const activeEl = document.activeElement;
  const tag = activeEl?.tagName ? String(activeEl.tagName).toLowerCase() : '';
  const isTyping = tag === 'input' ||
                   tag === 'textarea' ||
                   tag === 'select' ||
                   Boolean(activeEl?.isContentEditable);
  if (isTyping) return;

  if (e.key === ' ' || e.code === 'Space') {
    if (tabManager.activeTab === 0) {
      e.preventDefault();
      $("#pause-button")?.click();
    } else if (tabManager.activeTab === 1) {
      const stopBtn = $("#rec-stop-button");
      const playBtn = $("#rec-play-button");
      if (stopBtn && !stopBtn.classList.contains("is-hidden")) {
        e.preventDefault();
        stopBtn.click();
      } else if (recWaveData && playBtn && !playBtn.classList.contains("is-hidden") && !playBtn.disabled) {
        e.preventDefault();
        playBtn.click();
      }
    } else if (tabManager.activeTab >= 2) {
      const stopBtn = $("#sav-stop-button");
      const playBtn = $("#sav-play-button");
      if (stopBtn && !stopBtn.classList.contains("is-hidden")) {
        e.preventDefault();
        stopBtn.click();
      } else if (saves[tabManager.activeTab - 2] && playBtn && !playBtn.classList.contains("is-hidden") && !playBtn.disabled) {
        e.preventDefault();
        playBtn.click();
      }
    }
    return;
  }

  if (e.key && e.key.toLowerCase() === 'r') {
    const stopSampleBtn = $("#stop-sample-button");
    const sampleBtn = $("#sample-button");
    const micPanel = $("#mic-panel");
    if (stopSampleBtn && !stopSampleBtn.classList.contains("is-hidden")) {
      e.preventDefault();
      stopSampleBtn.click();
    } else if (
      tabManager.activeTab === 1 &&
      micPanel && !micPanel.classList.contains("is-hidden") &&
      sampleBtn && !sampleBtn.classList.contains("is-hidden") && !sampleBtn.disabled
    ) {
      e.preventDefault();
      sampleBtn.click();
    }
  }
});

// Mode simplifié
let simpleMode = false;
let fourierDbScale = false;

// Variables d'état
let rtWaveData;
let recWaveData;
let rtFourierData;
let recFourierData;

let rtWaveChart, rtFourierChart;
let recWaveChart, recFourierChart;
let savWaveChart, savFourierChart, savTemporalFourierChart;
let filePreviewChart;

const rtBasebufferSize = 4096;
const rtLength = 0.04;
const chunkLength = 0.1;

// Indique si le tracé temps réel doit être entièrement rafraîchi
let rtInitialDraw = true;

// Instanciation de Fourier, PhyAudio et FileReader
let fourier = new FOURIER(rtBasebufferSize);
let audio = new PhyAudio(rtBasebufferSize);
let fileReader = new FileReader();

// Fréquence d'échantillonnage par défaut du contexte audio
let baseSampleRate;

// Variables temps réel
let paused = false;
let lastFftDrawTime = 0; // stocke le temps de la dernière FFT

// Variables d'enregistrement
let sampleLength = parseFloat($("#sample-length-input").value);
let recSampleRate; // Fréquence d'enregistrement cible
let recordedSampleRate; // Fréquence d'enregistrement effective

let samplingStartTime;

let onAudioDecodeEndedBuffer;
let pendingImportedFileName = null;
let currentRecFileName = null;

// Variables de sauvegarde
let saves = [];

async function safeStartAudio(mode) {
  const isAllowed = await audio.startAudio(mode);
  
  if (!isAllowed) {
    alertModal({
      type: "danger",
      title: "Accès au micro refusé",
      body: `
        <p>L'application n'a pas pu accéder à votre microphone.</p>
        <p>Veuillez vérifier les <strong>autorisations de votre navigateur</strong> ou vérifier qu'un autre programme n'utilise pas déjà le micro. Puis rechargez la page.</p>
      `,
      confirm: "OK"
    });
  }
  return isAllowed;
}

/*----------------------------------------------------------------------------------------------
----------------------------------------------TABS----------------------------------------------
----------------------------------------------------------------------------------------------*/
let tabManager = new TabManager($("#save-tabs"));

tabManager.newTab({
  tabButton: $("#rt-tab-button"),
  tab: $("#rt-panel"),
  clickCB: ()=>{
    stopActivePlayback();
    safeStartAudio("RT").then(ok => {
      if(ok) {
        rtWaveChart.reflow();
        rtFourierChart.reflow();
      }
    });
  }
});
tabManager.newTab({
  tabButton: $("#rec-tab-button"),
  tab: $("#rec-panel"),
  clickCB: ()=>{
    stopActivePlayback();
    recWaveChart.reflow();
    if (!simpleMode) {
      recFourierChart.reflow();
    }
    if ($("#mic-tab-button").classList.contains("is-active")) {
      safeStartAudio("REC");
    } else {
      audio.ensureAudioContext();
    }
  }
});

// Onglets d'acquisition
$("#mic-tab-button").addEventListener("click",()=>{
  $("#mic-tab-button").classList.add("is-active");
  $("#file-tab-button").classList.remove("is-active");
  $("#mic-panel").classList.remove("is-hidden");
  $("#file-panel").classList.add("is-hidden");
  if (!audio.mediaStream || !audio.processorNode) {
    safeStartAudio("REC");
  }
})
$("#file-tab-button").addEventListener("click",()=>{
  $("#file-tab-button").classList.add("is-active");
  $("#mic-tab-button").classList.remove("is-active");
  $("#mic-panel").classList.add("is-hidden");
  $("#file-panel").classList.remove("is-hidden");
  audio.ensureAudioContext();
})

// Onglets de Fourier
$("#regular-fourier-button").addEventListener("click",()=>{
  if ($("#regular-fourier-button").classList.contains("is-active")) return;
  $("#regular-fourier-button").classList.add("is-active");
  $("#temporal-fourier-button").classList.remove("is-active");
  if (tabManager.activeTab >= 2 && saves[tabManager.activeTab - 2]) {
    onFourierReplotButtonClick();
  }
})
$("#temporal-fourier-button").addEventListener("click",()=>{
  if ($("#temporal-fourier-button").classList.contains("is-active")) return;
  $("#regular-fourier-button").classList.remove("is-active");
  $("#temporal-fourier-button").classList.add("is-active");
  if (tabManager.activeTab >= 2 && saves[tabManager.activeTab - 2]) {
    const ok = onFourierReplotButtonClick();
    if (ok === false) {
      // Rétablir l'état visuel du bouton si le passage en mode temporel a été refusé (ex: durée < 0,5 s)
      const isRegular = saves[tabManager.activeTab - 2].fourierType === 0;
      $("#regular-fourier-button").classList.toggle("is-active", isRegular);
      $("#temporal-fourier-button").classList.toggle("is-active", !isRegular);
    }
  }
})

/*----------------------------------------------------------------------------------------------
-------------------------------------------NAVIGATION-------------------------------------------
----------------------------------------------------------------------------------------------*/
const hasAudioData = () => tabManager.tabs.length > 2 || Boolean(recWaveData);
const navManager = new NavigationManager(hasAudioData);

navManager.addLink(document.querySelector('#navbar-brand-home-button'), '../index.html');
navManager.addLink(document.querySelector('#navbar-home-button'), '../index.html');
navManager.addLink(document.querySelector('#navbar-tracker-button'), '../tracker/index.html');
navManager.addLink(document.querySelector('#navbar-grapher-button'), '../grapher/index.html');

// Libération propre du micro et du contexte audio à la sortie de la page
window.addEventListener("pagehide", () => {
  audio.close();
});

/*----------------------------------------------------------------------------------------------
-----------------------------------------DROPDOWN MENU-----------------------------------------
----------------------------------------------------------------------------------------------*/
$("#menu-dropdown-toggle").addEventListener("click", function (event) {
  event.stopPropagation();
  $("#menu-dropdown-container").classList.toggle("is-active");
});

// Fermeture du menu déroulant lors d'un clic extérieur
document.addEventListener("click", function () {
  $("#menu-dropdown-container").classList.remove("is-active");
});

$("#new-session-button").addEventListener("click", ()=>{
  navManager.confirmAction(
    () => {
      location.reload();
    }
  );
});

$("#menu-open-file-button").addEventListener("click", () => {
  // Déclenche un clic virtuel sur l'input file original
  $("#file-input").click();
});

/*----------------------------------------------------------------------------------------------
-----------------------------------------DRAG AND DROP------------------------------------------
----------------------------------------------------------------------------------------------*/
const audioDropManager = new FileDropManager(document.body, async (file) => {
  if (!file) return;

  // Vérification basique du type de fichier (optionnel mais recommandé)
  if (!file.type.startsWith('audio/') && !file.name.match(/\.(wav|mp3|ogg|flac|m4a)$/i)) {
    showToast("Le fichier déposé n'est pas un audio valide.", "is-warning");
    return;
  }

  // Initialisation sécurisée sans micro si on est sur l'écran d'accueil
  if (!$("#empty-state-container").classList.contains("is-hidden")) {
    if (!await audioInit(false)) return;
    
    $("#empty-state-container").classList.add("is-hidden");
    $("#tab-bar").classList.remove("is-hidden");
    simpleMode = false; // On choisit le mode complet par défaut
    startDrawLoop(); // On lance la boucle d'affichage
  } else {
    // Si l'appli tourne déjà, on assure le contexte audio sans exiger le micro
    audio.ensureAudioContext();
  }

  // 2. Basculer l'interface visuellement sur "Acquisition" -> "Fichier"
  // On active d'abord le sous-onglet "Fichier" pour que l'onglet Acquisition ne demande pas le micro
  $("#file-tab-button").classList.add("is-active");
  $("#mic-tab-button").classList.remove("is-active");
  $("#mic-panel").classList.add("is-hidden");
  $("#file-panel").classList.remove("is-hidden");

  // On passe sur l'onglet principal "Acquisition" via TabManager
  tabManager.onTabClicked(1);

  // 3. Lire le fichier avec le fileReader existant
  pendingImportedFileName = file.name ? file.name.replace(/\.[^/.]+$/, '') : null;
  fileReader.readAsArrayBuffer(file);

  // 4. Mettre à jour l'UI (masquer le bouton, afficher la barre de progression)
  $("#sample-panel").classList.add("is-hidden");
  $("#file-label").classList.add("is-hidden");
  $("#file-progress-bar").classList.remove("is-hidden");
});

/*----------------------------------------------------------------------------------------------
------------------------------------------MODE SWITCH-------------------------------------------
----------------------------------------------------------------------------------------------*/
$("#simple-mode-button").addEventListener("click", async ()=>{
  if(!await audioInit()) return;
  tabManager.activeTab = 0;

  simpleMode = true;

  // Affichage du panneau temps réel
  $("#rt-panel").classList.remove("is-hidden");
  $("#empty-state-container").classList.add("is-hidden");
  $("#tab-bar").classList.remove("is-hidden");

  // Masquage des graphes de Fourier
  $("#rt-fourier-container").style.display = "none";
  $("#rec-fourier-container").style.display = "none";
  $("#sav-fourier-container").style.display = "none";
  $("#sav-temporal-fourier-container").style.display = "none";

  $("#rt-fourier-scale-panel").style.display = "none";
  $("#rec-fourier-scale-panel").style.display = "none";

  // Masquage des réglages de Fourier
  $("#fourier-settings-panel").style.display = "none";

  // Ajustement des marges (la hauteur s'adapte automatiquement en Flexbox)
  $("#rt-graph-container").style.marginBottom = "0px";
  $("#rec-graph-container").style.marginBottom = "0px";
  $("#sav-graph-container").style.marginBottom = "0px";

  // Rafraîchissement des graphiques
  rtWaveChart.reflow();

  startDrawLoop();
});

$("#complete-mode-button").addEventListener("click", async ()=>{
	if(!await audioInit()) return;
  tabManager.activeTab = 0;

  // Affichage du panneau temps réel
  $("#rt-panel").classList.remove("is-hidden");
  $("#empty-state-container").classList.add("is-hidden");
  $("#tab-bar").classList.remove("is-hidden");

  simpleMode = false;

  // Rafraîchissement des graphiques
  rtWaveChart.reflow();
  rtFourierChart.reflow();

  paused = false;

  startDrawLoop();
});

async function audioInit(withMic = true){
  if (withMic) {
    const ok = await safeStartAudio("RT");
    if (!ok) return false; // Arrête l'init si pas d'accès
  } else {
    audio.ensureAudioContext();
  }

  baseSampleRate = audio.getSampleRate();
  recSampleRate = baseSampleRate; // Fréquence d'enregistrement cible

  populateSampleRateSelect($("#rec-samplerate-select"), 1, 16);
  return true;
}

/*----------------------------------------------------------------------------------------------
--------------------------------------------RT LOGIC--------------------------------------------
----------------------------------------------------------------------------------------------*/
$("#amplification-slider").addEventListener("input", onRtAmplificationSliderChange);
$("#amplification-slider").addEventListener("dblclick", onRtAmplificationSliderDblClick);
$("#amplification-label").addEventListener("dblclick", onRtAmplificationSliderDblClick);
function onRtAmplificationSliderChange() {
	audio.setGain($("#amplification-slider").value);
	$("#amplification-label").innerHTML = "x " + parseFloat(audio.gain).toFixed(1).replace('.', ',');
}

function onRtAmplificationSliderDblClick() {
	$("#amplification-slider").value = 1;
	onRtAmplificationSliderChange();
}

// Bouton Pause
$("#pause-button").addEventListener("click", ()=>{
  if(paused == true){
		paused = false;
		$("#pause-button").classList.remove("is-warning");
		$("#pause-button").innerHTML = '<span class="icon"><i class="fas fa-pause fa-lg"></i></span><span>Pause</span>';
		// Masquage du bouton d'enregistrement
		$("#rt-save-to-tab-button").parentNode.classList.add("is-hidden");
	}
	else{
		paused = true;
		$("#pause-button").classList.add("is-warning");
		$("#pause-button").innerHTML = '<span class="icon"><i class="fas fa-play fa-lg"></i></span><span>Reprendre</span>';
		// Affichage du bouton d'enregistrement
		$("#rt-save-to-tab-button").parentNode.classList.remove("is-hidden");
	}
});

// Bouton d'enregistrement temps réel
$("#rt-save-to-tab-button").addEventListener("click", ()=>{
	$("#save-name-input").value = "";
	// Affichage de la boîte de dialogue de sauvegarde d'onglet
	common.modalManager.openModal($("#save-modal"));
})

// Bouton d'enregistrement acquisition
$("#rec-save-to-tab-button").addEventListener("click", ()=>{
	$("#save-name-input").value = currentRecFileName || "";
	// Affichage de la boîte de dialogue de sauvegarde d'onglet
	common.modalManager.openModal($("#save-modal"));
})

/*----------------------------------------------------------------------------------------------
-----------------------------------------SAVE A NEW TAB-----------------------------------------
----------------------------------------------------------------------------------------------*/
$("#confirm-save-button").addEventListener("click", ()=>{
	// Récupération du nom de sauvegarde
	let text;
	if($("#save-name-input").value == ""){
		text = "Enreg";
	}
	else{
		text = $("#save-name-input").value;
	}

	if(tabManager.activeTab == 0){
		if(!rtWaveData || !rtWaveData.data || rtWaveData.data.length === 0){
			showToast("Aucune donnée temps réel à copier.", "is-warning");
			common.modalManager.closeAllModals();
			return;
		}
		const savedFourierData = simpleMode
			? null
			: (rtFourierData ? rtFourierData.clone() : computeFourier(rtWaveData, baseSampleRate));

		saves.push({
			name: text,
			linearData: rtWaveData.clone(),
			fLinearData: savedFourierData,
			fTemporalData: [],
			recordedSampleRateLvl: 1,
			displaySampleRateLvl: 1,
			range: {xRange: [0, rtLength], yRange: [undefined, undefined]},
			fourierRange: {xRange: [undefined, undefined], yRange: [undefined, undefined]},
			fourierType: 0
		});
	}
	else{
		if(!recWaveData || !recWaveData.data || recWaveData.data.length === 0){
			showToast("Aucune donnée d'acquisition à copier.", "is-warning");
			common.modalManager.closeAllModals();
			return;
		}
		saves.push({
			name: text,
			linearData: recWaveData.clone(),
			fLinearData: recFourierData ? recFourierData.clone() : null,
			fTemporalData: [],
			recordedSampleRateLvl: baseSampleRate / recordedSampleRate,
			displaySampleRateLvl: baseSampleRate / recordedSampleRate,
			range: {xRange: [undefined, undefined], yRange: [undefined, undefined]},
			fourierRange: {xRange: [undefined, undefined], yRange: [undefined, undefined]},
			fourierType: 0
		});
	}
	// Ajout de l'onglet
	tabManager.newTab({
    tab: $("#save-panel"),
    name: text,
    isActive: true,
    clickCB: saveDraw,
    deleteCB: onCloseTabButton
  })

  function onCloseTabButton(_id){
		// Suppression des données de l'onglet
		saves.splice(_id - 2,1);
  }

	// Réinitialisation du champ et fermeture de la modale
	$("#save-name-input").value = "";
	common.modalManager.closeAllModals();
})

/*----------------------------------------------------------------------------------------------
----------------------------------------REC SAMPLE LOGIC----------------------------------------
----------------------------------------------------------------------------------------------*/
function updateSampleLengthPresetButtons() {
  const currentVal = parseFloat($("#sample-length-input").value);
  document.querySelectorAll(".sample-length-preset").forEach((btn) => {
    const presetVal = parseFloat(btn.dataset.duration);
    if (Number.isFinite(currentVal) && Math.abs(currentVal - presetVal) < 1e-6) {
      btn.classList.add("is-link");
    } else {
      btn.classList.remove("is-link");
    }
  });
}

document.querySelectorAll(".sample-length-preset").forEach((btn) => {
  btn.addEventListener("click", () => {
    $("#sample-length-input").value = btn.dataset.duration;
    sampleLength = parseFloat(btn.dataset.duration);
    updateSampleLengthPresetButtons();
  });
});

$("#sample-length-input").addEventListener("input", updateSampleLengthPresetButtons);

$("#sample-button").addEventListener("click", async ()=>{
	// Validation de la durée d'enregistrement
	if($("#sample-length-input").value === ""){
    showToast("La durée d'enregistrement n'est pas un nombre valide.", "is-warning");
		return;
	}
	if($("#sample-length-input").value < 0.01){
    showToast("La durée d'enregistrement minimale est de 0,01 s.", "is-warning");
		return;
	}
	if($("#sample-length-input").value > 60){
    showToast("La durée d'enregistrement maximale est de 60 s.", "is-warning");
		return;
	}
	if (!audio.mediaStream || !audio.processorNode) {
		const ok = await safeStartAudio("REC");
		if (!ok) return;
	}
	// Récupération de la durée d'enregistrement
	sampleLength = parseFloat($("#sample-length-input").value);

  // Mémorisation de la fréquence d'échantillonnage
	recordedSampleRate = recSampleRate;

	// Arrêt d'une éventuelle lecture en cours avant une nouvelle acquisition
	stopActivePlayback();

	// Démarrage de l'acquisition des données
	audio.startRecording(sampleLength);

	// Masquage des contrôles de lecture
	$("#sample-panel").classList.add("is-hidden");

	// Heure de début d'échantillonnage
	samplingStartTime = Date.now();

	// Affichage de la barre de progression
  $("#sample-length-input-group").classList.add("is-hidden");
  $("#sample-length-presets")?.classList.add("is-hidden");
	$("#sample-progress-bar").classList.remove("is-hidden");
  $("#sample-button").classList.add("is-hidden");
	$("#stop-sample-button").classList.remove("is-hidden");
});

$("#stop-sample-button").addEventListener("click",()=>{
  audio.stopRecording();
});

/*----------------------------------------------------------------------------------------------
------------------------------------REC & SAVE PLAY AND STOP------------------------------------
----------------------------------------------------------------------------------------------*/
$("#rec-play-button").addEventListener("click", ()=>{
  stopActivePlayback();
  $("#rec-play-button").classList.add("is-hidden");
  $("#rec-stop-button").classList.remove("is-hidden");

  let onRecPlaybackEnded = ()=>{
    $("#rec-play-button").classList.remove("is-hidden");
    $("#rec-stop-button").classList.add("is-hidden");
  }
  audioPlayback(recWaveData.getData(baseSampleRate / recordedSampleRate), recordedSampleRate, onRecPlaybackEnded, recWaveChart);
});

$("#rec-stop-button").addEventListener("click", ()=>{
  stopActivePlayback();
});

$("#sav-play-button").addEventListener("click", ()=>{
  stopActivePlayback();
  $("#sav-play-button").classList.add("is-hidden");
  $("#sav-stop-button").classList.remove("is-hidden");

  let onSavPlaybackEnded = ()=>{
    $("#sav-play-button").classList.remove("is-hidden");
    $("#sav-stop-button").classList.add("is-hidden");
  }
	// Rééchantillonnage des données si nécessaire
	let sr = baseSampleRate / saves[tabManager.activeTab-2].displaySampleRateLvl;
	audioPlayback(saves[tabManager.activeTab-2].linearData.getData(saves[tabManager.activeTab-2].displaySampleRateLvl), sr, onSavPlaybackEnded, savWaveChart);
});

$("#sav-stop-button").addEventListener("click", ()=>{
  stopActivePlayback();
});

/*----------------------------------------------------------------------------------------------
-------------------------------------------SAMPLERATE-------------------------------------------
----------------------------------------------------------------------------------------------*/

$("#rec-samplerate-select").addEventListener("change", ()=>{
  recSampleRate = parseFloat($("#rec-samplerate-select").value);
});

// Sauvegarde de la fréquence d'échantillonnage
$("#save-samplerate-select").addEventListener("change", () => {
	const currentSave = saves[tabManager.activeTab-2];
	if (!currentSave) return;
	currentSave.displaySampleRateLvl = baseSampleRate / parseFloat($("#save-samplerate-select").value);
	if (!simpleMode && currentSave.fourierType === 0) {
		const newSampleRate = baseSampleRate / currentSave.displaySampleRateLvl;
		currentSave.fLinearData = computeFourier(currentSave.linearData, newSampleRate, currentSave.fourierPlottingRange);
	}
	saveDraw();
	if (!simpleMode && currentSave.fourierType === 1) {
		onFourierReplotButtonClick();
	}
});

function populateSampleRateSelect(_select, _initLvl = 1, _l = 4){
	// Suppression des options précédentes
	while (_select.firstChild) {
    _select.removeChild(_select.firstChild);
	}
	// Remplissage des sélecteurs de fréquence d'échantillonnage
	for (let i = _initLvl; i <= _l; i = i * 2) {
		let option = document.createElement("option");
		option.value = baseSampleRate / i;
		option.text = (baseSampleRate / i).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ") + " Hz";
		_select.add(option);
	}
}

/*----------------------------------------------------------------------------------------------
-------------------------------------------FILE LOAD--------------------------------------------
----------------------------------------------------------------------------------------------*/
$("#file-input").addEventListener("change", async (event)=>{
  if(!$("#file-input").files.length) return; // Annulation si aucun fichier n'est sélectionné

  // Initialisation sécurisée sans micro si on est sur l'écran d'accueil
  if (!$("#empty-state-container").classList.contains("is-hidden")) {
    if (!await audioInit(false)) return;
    
    $("#empty-state-container").classList.add("is-hidden");
    $("#tab-bar").classList.remove("is-hidden");
    simpleMode = false;
    startDrawLoop();
  } else {
    audio.ensureAudioContext();
  }

  // Basculer l'interface visuellement sur "Acquisition" -> "Fichier"
  $("#file-tab-button").classList.add("is-active");
  $("#mic-tab-button").classList.remove("is-active");
  $("#mic-panel").classList.add("is-hidden");
  $("#file-panel").classList.remove("is-hidden");

  tabManager.onTabClicked(1);

  // Lire le fichier
  const selectedFile = $("#file-input").files[0];
  pendingImportedFileName = selectedFile?.name ? selectedFile.name.replace(/\.[^/.]+$/, '') : null;
  fileReader.readAsArrayBuffer(selectedFile);
  
  // Mettre à jour l'UI
  $("#sample-panel").classList.add("is-hidden");
  $("#file-label").classList.add("is-hidden");
  $("#file-progress-bar").classList.remove("is-hidden");
});

fileReader.addEventListener("loadend", ()=>{
  // Réinitialisation de l'entrée
  $("#file-input").value = "";
	// Décodage du fichier audio
	audio.decode(fileReader.result, onAudioDecodeEnd, onAudioDecodeError);
});

function onAudioDecodeError(err) {
  console.error("Erreur de décodage audio:", err);
  $("#file-label").classList.remove("is-hidden");
  $("#file-progress-bar").classList.add("is-hidden");
  showToast("Impossible de lire ce fichier audio.", "is-danger");
}

const MAX_FILE_LOAD_DURATION = 60;

function sanitizeFileSelectionRange(rawStart, rawEnd, maxDuration, changedField = 'end') {
  const maxDur = Math.max(0, Number.isFinite(maxDuration) ? maxDuration : 0);
  const minGap = Math.min(0.001, maxDur);
  let start = Number.isFinite(rawStart) ? Math.max(0, Math.min(maxDur, rawStart)) : 0;
  let end = Number.isFinite(rawEnd) ? Math.max(0, Math.min(maxDur, rawEnd)) : Math.min(maxDur, MAX_FILE_LOAD_DURATION);

  if (changedField === 'start') {
    if (start >= end) {
      start = Math.max(0, end - minGap);
      if (end <= start) end = Math.min(maxDur, start + minGap);
    }
    if (end - start > MAX_FILE_LOAD_DURATION) {
      end = Math.min(maxDur, start + MAX_FILE_LOAD_DURATION);
    }
  } else {
    if (end <= start) {
      end = Math.min(maxDur, start + minGap);
      if (start >= end) start = Math.max(0, end - minGap);
    }
    if (end - start > MAX_FILE_LOAD_DURATION) {
      end = Math.min(maxDur, start + MAX_FILE_LOAD_DURATION);
    }
  }

  return { start, end };
}

function onAudioDecodeEnd(_rawData){
  $("#file-label").classList.remove("is-hidden");
  $("#file-progress-bar").classList.add("is-hidden");

  let length = _rawData.duration * baseSampleRate;
  let forceSelection = document.getElementById('force-file-selection-input') && document.getElementById('force-file-selection-input').checked;
  const isTooLong = _rawData.duration > MAX_FILE_LOAD_DURATION;
  if(isTooLong || forceSelection){
    // Adapter le titre et le message d'avertissement selon que le fichier dépasse 60 s ou non
    const modalTitle = $("#file-length-modal-title");
    const modalWarning = $("#file-length-modal-warning");
    if (modalTitle) {
      modalTitle.textContent = isTooLong ? "Fichier trop long" : "Sélectionner une portion de l'audio";
    }
    if (modalWarning) {
      modalWarning.classList.toggle("is-hidden", !isTooLong);
    }

    // Création de l'aperçu visuel sous-échantillonné
    let channelData = _rawData.getChannelData(0);
    let step = Math.ceil(channelData.length / 500); // 500 blocs = 1000 points
    let previewData = [];
    
    for (let i = 0; i < channelData.length; i += step) {
      let max = 0;
      let min = 0;
      
      // On cherche le point le plus haut et le plus bas dans ce bloc
      for (let j = 0; j < step && (i + j) < channelData.length; j++) {
        let s = channelData[i + j];
        if (s > max) max = s;
        if (s < min) min = s;
      }
      
      // On ajoute les deux points pour former l'enveloppe
      previewData.push(max < 0 ? max * 32768 : max * 32767);
      previewData.push(min < 0 ? min * 32768 : min * 32767);
    }

    // Mise à jour du graphique d'aperçu
    filePreviewChart.series[0].setData(previewData, false);
    filePreviewChart.series[0].update({
      pointInterval: _rawData.duration / previewData.length
    }, false);
    filePreviewChart.xAxis[0].setExtremes(0, _rawData.duration, false);
    filePreviewChart.redraw();
    
    // Initialise les valeurs à 0 et max
    let initialEnd = Math.min(_rawData.duration, 60);
    $("#start-length-input").value = 0;
    $("#end-length-input").value = initialEnd.toFixed(3);
    updatePreviewVisuals(0, initialEnd);

    common.modalManager.openModal($("#file-length-modal"));

    // Force le graphique à s'adapter correctement aux dimensions de la modale fraîchement ouverte
    setTimeout(() => { filePreviewChart.reflow(); }, 50);

    // Mémorisation des données dans un tampon
    onAudioDecodeEndedBuffer = _rawData;
  } else {
    drawDecodedAudio(_rawData, length);
  }
}

// Confirmation de l'import de fichier
$("#open-resized-file").addEventListener("click",()=>{
  if (!onAudioDecodeEndedBuffer) return;
  const maxDur = onAudioDecodeEndedBuffer.duration;
  const { start, end } = sanitizeFileSelectionRange(
    parseFloat($("#start-length-input").value),
    parseFloat($("#end-length-input").value),
    maxDur,
    'end'
  );
  $("#start-length-input").value = start.toFixed(3);
  $("#end-length-input").value = end.toFixed(3);

  let length = Math.round((end - start) * baseSampleRate);
  let startSample = Math.round(start * baseSampleRate);

  stopPreviewIfPlaying();

  drawDecodedAudio(onAudioDecodeEndedBuffer, length, startSample);

  common.modalManager.closeModal($("#file-length-modal"));
});

let previewAudioSource = null;
$("#play-file-preview-button").addEventListener("click", () => {
  if (!onAudioDecodeEndedBuffer) return;
  if (!audio.audioCtx) return;
  
  if (previewAudioSource) {
    stopPreviewIfPlaying();
    return;
  }

  const maxDur = onAudioDecodeEndedBuffer.duration;
  const { start, end } = sanitizeFileSelectionRange(
    parseFloat($("#start-length-input").value),
    parseFloat($("#end-length-input").value),
    maxDur,
    'end'
  );
  const duration = end - start;
  if (duration <= 0) return;

  $("#start-length-input").value = start.toFixed(3);
  $("#end-length-input").value = end.toFixed(3);
  
  if (audio.audioCtx.state === 'suspended') {
    audio.audioCtx.resume();
  }

  previewAudioSource = audio.audioCtx.createBufferSource();
  previewAudioSource.buffer = onAudioDecodeEndedBuffer;
  previewAudioSource.connect(audio.audioCtx.destination);
  previewAudioSource.start(0, start, duration);
  
  $("#play-file-preview-button").innerHTML = '<span class="icon"><i class="fas fa-stop"></i></span><span>Arrêter</span>';
  
  previewAudioSource.onended = () => {
    previewAudioSource = null;
    $("#play-file-preview-button").innerHTML = '<span class="icon"><i class="fas fa-play"></i></span><span>Écouter</span>';
  };
});

const stopPreviewIfPlaying = () => {
  if (previewAudioSource) {
    try { previewAudioSource.stop(); } catch (_) {}
    previewAudioSource = null;
    $("#play-file-preview-button").innerHTML = '<span class="icon"><i class="fas fa-play"></i></span><span>Écouter</span>';
  }
};
document.querySelectorAll("#file-length-modal .modal-close-button, #file-length-modal .modal-background").forEach(el => {
  el.addEventListener("click", stopPreviewIfPlaying);
});

// --- FONCTION DE MISE À JOUR VISUELLE ---
function updatePreviewVisuals(start, end) {
  stopPreviewIfPlaying();
  if (!filePreviewChart) return;
  filePreviewChart.xAxis[0].update({
    plotLines: [
      { value: start, color: '#3273dc', width: 4, zIndex: 5, id: 'start-line' },
      { value: end, color: '#3273dc', width: 4, zIndex: 5, id: 'end-line' }
    ],
    plotBands: [
      { from: start, to: end, color: '#ffffff', id: 'selected-zone', zIndex: 1 }
    ]
  }, true);
}

$("#start-length-input").addEventListener('change', () => {
  const maxDur = onAudioDecodeEndedBuffer ? onAudioDecodeEndedBuffer.duration : (filePreviewChart ? filePreviewChart.xAxis[0].max : MAX_FILE_LOAD_DURATION);
  const { start, end } = sanitizeFileSelectionRange(
    parseFloat($("#start-length-input").value),
    parseFloat($("#end-length-input").value),
    maxDur,
    'start'
  );
  $("#start-length-input").value = start.toFixed(3);
  $("#end-length-input").value = end.toFixed(3);
  updatePreviewVisuals(start, end);
});

$("#end-length-input").addEventListener('change', () => {
  const maxDur = onAudioDecodeEndedBuffer ? onAudioDecodeEndedBuffer.duration : (filePreviewChart ? filePreviewChart.xAxis[0].max : MAX_FILE_LOAD_DURATION);
  const { start, end } = sanitizeFileSelectionRange(
    parseFloat($("#start-length-input").value),
    parseFloat($("#end-length-input").value),
    maxDur,
    'end'
  );
  $("#start-length-input").value = start.toFixed(3);
  $("#end-length-input").value = end.toFixed(3);
  updatePreviewVisuals(start, end);
});

// --- LOGIQUE DE GLISSER-DÉPOSER (DRAG & DROP) ---
let isDraggingPreview = false;
let activePreviewHandle = null;
let dragZoneOffset = 0; // Décalage du point de clic par rapport au début de la zone
let dragZoneLength = 0; // Pour mémoriser la taille de la zone

$('#file-preview-graph-container').addEventListener('mousedown', function(e) {
  if (!filePreviewChart) return;
  
  // Traduire le clic en valeur temporelle sur l'axe X
  let eXY = filePreviewChart.pointer.normalize(e);
  let clickVal = filePreviewChart.xAxis[0].toValue(eXY.chartX);
  
  let startVal = parseFloat($("#start-length-input").value);
  let endVal = parseFloat($("#end-length-input").value);
  
  // Tolérance de clic pour les barres (5% de la largeur totale)
  let threshold = (filePreviewChart.xAxis[0].max - filePreviewChart.xAxis[0].min) * 0.02; 
  
  let distStart = Math.abs(clickVal - startVal);
  let distEnd = Math.abs(clickVal - endVal);
  
  // Déterminer ce qu'on est en train d'attraper
  if (distStart < threshold) {
    isDraggingPreview = true;
    activePreviewHandle = 'start';
  } else if (distEnd < threshold) {
    isDraggingPreview = true;
    activePreviewHandle = 'end';
  } else if (clickVal > startVal && clickVal < endVal) {
    // Si on clique au milieu de la zone blanche
    isDraggingPreview = true;
    activePreviewHandle = 'zone';
    dragZoneOffset = clickVal - startVal;
    dragZoneLength = endVal - startVal;
  }
});

window.addEventListener('mouseup', function() {
  isDraggingPreview = false;
  activePreviewHandle = null;
});

$('#file-preview-graph-container').addEventListener('mousemove', function(e) {
  if (!filePreviewChart) return;
  
  let eXY = filePreviewChart.pointer.normalize(e);
  let hoverVal = filePreviewChart.xAxis[0].toValue(eXY.chartX);
  
  let startVal = parseFloat($("#start-length-input").value);
  let endVal = parseFloat($("#end-length-input").value);
  
  // Gérer dynamiquement l'apparence du curseur
  let threshold = (filePreviewChart.xAxis[0].max - filePreviewChart.xAxis[0].min) * 0.02; 
  if (Math.abs(hoverVal - startVal) < threshold || Math.abs(hoverVal - endVal) < threshold) {
    this.style.cursor = 'ew-resize'; // Flèches de redimensionnement sur les bords
  } else if (hoverVal > startVal && hoverVal < endVal) {
    this.style.cursor = isDraggingPreview ? 'grabbing' : 'grab'; // Main qui attrape au milieu
  } else {
    this.style.cursor = 'default';
  }

  // Si on ne clique pas, on s'arrête là
  if (!isDraggingPreview) return;
  
  let maxLimit = filePreviewChart.xAxis[0].max;
  let val = Math.max(0, Math.min(maxLimit, hoverVal));
  
  if (activePreviewHandle === 'start') {
    if (val >= endVal) val = endVal - 0.001;
    if (endVal - val > 60) val = endVal - 60; // Limite stricte de 60s
    $("#start-length-input").value = val.toFixed(3);
    startVal = val;
  } else if (activePreviewHandle === 'end') {
    if (val <= startVal) val = startVal + 0.001; 
    if (val - startVal > 60) val = startVal + 60; // Limite stricte de 60s
    $("#end-length-input").value = val.toFixed(3);
    endVal = val;
  } else if (activePreviewHandle === 'zone') {
    // Calcul de la nouvelle position en gardant la même taille
    let newStart = hoverVal - dragZoneOffset;
    let newEnd = newStart + dragZoneLength;
    
    // Bloquer contre les bords
    if (newStart < 0) {
      newStart = 0;
      newEnd = dragZoneLength;
    } else if (newEnd > maxLimit) {
      newEnd = maxLimit;
      newStart = maxLimit - dragZoneLength;
    }
    
    $("#start-length-input").value = newStart.toFixed(3);
    $("#end-length-input").value = newEnd.toFixed(3);
    startVal = newStart;
    endVal = newEnd;
  }
  
  updatePreviewVisuals(startVal, endVal);
});


let drawDecodedAudio = (_rawData, _length, _start = 0)=>{
  // Mémorisation de la fréquence d'échantillonnage DUMMY
  recordedSampleRate = baseSampleRate;

  // Tracé des données
  recordGraphDraw(convertFloat32ToInt16(_rawData.getChannelData(0), _length, _start), pendingImportedFileName);
}

/*----------------------------------------------------------------------------------------------
--------------------------------------------DOWNLOAD--------------------------------------------
----------------------------------------------------------------------------------------------*/


function getActiveData() {
  if (tabManager.activeTab === 0) {
    if (!rtWaveData) return null;
    return {
      saveData: { linearData: rtWaveData, fLinearData: rtFourierData, displaySampleRateLvl: 1 },
      effectiveSampleRate: baseSampleRate,
      waveChart: rtWaveChart
    };
  } else if (tabManager.activeTab === 1) {
    if (!recWaveData) return null;
    return {
      saveData: { linearData: recWaveData, fLinearData: recFourierData, displaySampleRateLvl: baseSampleRate / recordedSampleRate },
      effectiveSampleRate: recordedSampleRate,
      waveChart: recWaveChart
    };
  } else {
    let s = saves[tabManager.activeTab - 2];
    return {
      saveData: s,
      effectiveSampleRate: baseSampleRate / s.displaySampleRateLvl,
      waveChart: savWaveChart
    };
  }
}

// SLIDER
noUiSlider.create($("#data-slider"), {
	start: [0, 10],
	connect: true,
	range: {
	  'min': 0,
	  'max': 10
	},
	margin: 0.001,
	behaviour: 'tap-drag',
	tooltips: false,
  format:{
    to: function(value){
      return value.toFixed(3);
    },
    from: function(value){
      return parseFloat(value);
    }
  }
});

$("#data-slider").noUiSlider.on('update', function (values, handle) {
  let value = values[handle];

  if (handle) {
    $("#end-size-input").value = value;
  } else {
    $("#start-size-input").value = value;
  }
});

$("#start-size-input").addEventListener('change', function () {
  $("#data-slider").noUiSlider.set([this.value, null]);
});
$("#end-size-input").addEventListener('change', function () {
  $("#data-slider").noUiSlider.set([null, this.value]);
});

// Download button
// Download button
$("#save-button").addEventListener("click", ()=>{
  const active = getActiveData();
  
  if(!active || !active.saveData.linearData){
    // Utilisation du Toast à la place de la modale bloquante
    showToast("Aucune donnée à sauvegarder. Veuillez d'abord enregistrer ou importer un signal.", "is-warning");
    return;
  }

  // Mettre en pause automatiquement si on est en Temps Réel
  if(tabManager.activeTab === 0 && !paused) {
     $("#pause-button").click();
  }

  // Slider reset
  $("#data-slider").noUiSlider.updateOptions({
    range:{
      'min': 0,
      'max': active.saveData.linearData.getDuration()
    }
  });
  $("#data-slider").noUiSlider.reset();

  // Affichage de la modale d'enregistrement
  common.modalManager.openModal($("#download-modal"));
});

// Sélection de la portion de données
$("#all-data-button").addEventListener("click", ()=>{
	$("#all-data-button").classList.add('is-link');
	$("#on-screen-button").classList.remove('is-link');
	$("#part-button").classList.remove('is-link');
	$("#data-size-panel").classList.add('is-hidden');
});
$("#on-screen-button").addEventListener("click", ()=>{
	$("#on-screen-button").classList.add('is-link');
	$("#part-button").classList.remove('is-link');
	$("#all-data-button").classList.remove('is-link');
	$("#data-size-panel").classList.add('is-hidden');
});
  $("#part-button").addEventListener("click", ()=>{
	$("#part-button").classList.add('is-link');
	$("#on-screen-button").classList.remove('is-link');
	$("#all-data-button").classList.remove('is-link');
	$("#data-size-panel").classList.remove('is-hidden');
});

// Format selection
$("#pw-button").addEventListener("click", ()=>{
  $("#wav-button").classList.remove('is-link');
  $("#pw-button").classList.add('is-link');
  $("#csv-button").classList.remove('is-link');
  $("#rw3-button").classList.remove('is-link');
  $("#csv-options")?.classList.add('is-hidden');
  $("#file-name-input").placeholder = "enregistrement";
  $("#file-extension-label").textContent = ".pw";
});
$("#wav-button").addEventListener("click", ()=>{
  $("#wav-button").classList.add('is-link');
  $("#pw-button").classList.remove('is-link');
  $("#csv-button").classList.remove('is-link');
  $("#rw3-button").classList.remove('is-link');
  $("#csv-options")?.classList.add('is-hidden');
  $("#file-name-input").placeholder = "enregistrement";
  $("#file-extension-label").textContent = ".wav";
});
$("#csv-button").addEventListener("click", ()=>{
  $("#csv-button").classList.add('is-link');
  $("#pw-button").classList.remove('is-link');
  $("#rw3-button").classList.remove('is-link');
  $("#wav-button").classList.remove('is-link');
  $("#csv-options")?.classList.remove('is-hidden');
  $("#file-name-input").placeholder = "enregistrement";
  $("#file-extension-label").textContent = ".csv";
});
$("#rw3-button").addEventListener("click", ()=>{
  $("#rw3-button").classList.add('is-link');
  $("#pw-button").classList.remove('is-link');
  $("#csv-button").classList.remove('is-link');
  $("#wav-button").classList.remove('is-link');
  $("#csv-options")?.classList.add('is-hidden');
  $("#file-name-input").placeholder = "enregistrement";
  $("#file-extension-label").textContent = ".rw3";
});

// Actual download
function prepareSeriesForDownload(saveData, startTime, endTime, effectiveSampleRate, format = 'csv'){
  const originalWaveData = saveData.linearData;
  const subsampledData = originalWaveData.getData(saveData.displaySampleRateLvl);
  const {
    startIndex: startSample,
    stopIndex: endSample,
    clampedStartTime,
    clampedEndTime
  } = clampSampleRange(startTime, endTime, effectiveSampleRate, subsampledData.length);

  const series = [];
  const slicedWaveArray = Array.from(subsampledData.slice(startSample, endSample));

	// Colonne Temps
  const timeSerie = new Serie('Temps', 's');
  const timeValues = Array.from({ length: slicedWaveArray.length }, (_, i) => clampedStartTime + (i / effectiveSampleRate));
  timeSerie.setData(timeValues);

  timeSerie.type = 'x'; // Indiquer que cette série est pour l'axe X
  series.push(timeSerie);

	// Colonne Amplitude
  const amplitudeSerie = new Serie('Amplitude', 'u.a.');
  amplitudeSerie.setData(slicedWaveArray);

  amplitudeSerie.type = 'y'; // Indiquer que cette série est pour l'axe Y
  series.push(amplitudeSerie);

  // Recalcule Fourier pour la portion sélectionnée et ajouter les séries
  // Uniquement si la durée est valide pour le calcul
  if (saveData.fLinearData && (clampedEndTime - clampedStartTime) > 0.001) {
    
    const fourierData = computeFourier(originalWaveData, effectiveSampleRate, [clampedStartTime, clampedEndTime]);

    if (fourierData && fourierData.data.length > 0) {
      // Colonne Fréquence
      const frequencySerie = new Serie('Fréquence', 'Hz');
      const frequencyValues = Array.from({ length: fourierData.data.length }, (_, i) => i * fourierData.step);
      frequencySerie.setData(frequencyValues);
      series.push(frequencySerie);

      // Colonne Amplitude Spectrale
      const title = (format === 'pw' || format === 'rw3') ? 'AmplitudeSpectrale' : 'Amplitude spectrale';
      const spectralAmplitudeSerie = new Serie(title, 'u.a.');
      spectralAmplitudeSerie.setData(Array.from(fourierData.data));
      series.push(spectralAmplitudeSerie);
    }
  }
	return series;
}

$("#download-file-button").addEventListener('click', () => {
  let filename = $("#file-name-input").value || 'enregistrement';
  
  const active = getActiveData();
  const saveData = active.saveData;
  const effectiveSampleRate = active.effectiveSampleRate;

  // Déterminer l'intervalle de temps sélectionné par l'utilisateur
  let startTime;
  let endTime;

  if ($("#on-screen-button").classList.contains('is-link')) {
    startTime = active.waveChart.xAxis[0].min;
    endTime = active.waveChart.xAxis[0].max;
  } else if ($("#part-button").classList.contains('is-link')) {
    startTime = parseFloat($("#start-size-input").value);
    endTime = parseFloat($("#end-size-input").value);
  }

  // Si on exporte en WAV, on traite directement le signal audio brut sans calculer la FFT
  if ($("#wav-button").classList.contains('is-link')) {
    const rawWaveArray = saveData.linearData.getData(saveData.displaySampleRateLvl);
    const totalLen = rawWaveArray ? rawWaveArray.length : 0;
    const { startIndex: startSample, stopIndex: endSample } = clampSampleRange(startTime, endTime, effectiveSampleRate, totalLen);

    const slicedWavData = rawWaveArray.slice(startSample, endSample);
    if (slicedWavData.length === 0) {
      showToast("Aucune donnée audio dans la plage sélectionnée.", "is-warning");
      return;
    }

    const file = audio.generateWavFile(slicedWavData, effectiveSampleRate);
    downloadFile(file, 'wav', filename);

    common.modalManager.closeAllModals();
    return;
  }

  let format = 'csv';
  if ($("#pw-button").classList.contains("is-link")) format = 'pw';
  if ($("#rw3-button").classList.contains("is-link")) format = 'rw3';
  const series = prepareSeriesForDownload(saveData, startTime, endTime, effectiveSampleRate, format);

  // Lancer le téléchargement pour PW, CSV ou RW3
  let file;
  let type;
  if($("#pw-button").classList.contains("is-link")){
    file = exportToPW(series, {rowMustBeComplete: false}, "Audio", "// Enregistrement PhyWeb Audio");
    type="pw";
  }
  if($("#csv-button").classList.contains("is-link")){
    const unitFormat = $("#csv-unit-format-select") ? $("#csv-unit-format-select").value : 'parentheses';
    file = exportToCSV(series, { rowMustBeComplete: false, unitFormat });
    type="csv";
  }
  if($("#rw3-button").classList.contains("is-link")){
    file = exportToRW3(series, false, "Enregistrement PhyWeb Audio");
    type="rw3";
  }
  downloadFile(file, type, filename)

  common.modalManager.closeAllModals();
});

/*----------------------------------------------------------------------------------------------
-----------------------------------------SEND TO GRAPHER----------------------------------------
----------------------------------------------------------------------------------------------*/
const stgAllDataButton = $('#stg-all-data-button');
const stgOnscreenDataButton = $('#stg-onscreen-data-button');
const stgPartButton = $('#stg-part-button');
const stgDataSizePanel = $('#stg-data-size-panel');
const stgDataSlider = $('#stg-data-slider');
const stgStartSizeInput = $('#stg-start-size-input');
const stgEndSizeInput = $('#stg-end-size-input');

// --- INITIALIZE SEND TO GRAPHER SLIDER ---
noUiSlider.create(stgDataSlider, {
  start: [0, 10],
  connect: true,
  range: { 'min': 0, 'max': 10 },
  margin: 0.001,
  behaviour: 'tap-drag',
  tooltips: false,
  format: {
    to: function (value) { return value.toFixed(3); },
    from: function (value) { return parseFloat(value); }
  }
});

// Link slider to input fields
stgDataSlider.noUiSlider.on('update', function (values, handle) {
  let value = values[handle];
  if (handle) {
    stgEndSizeInput.value = value;
  } else {
    stgStartSizeInput.value = value;
  }
});
stgStartSizeInput.addEventListener('change', function () {
  stgDataSlider.noUiSlider.set([this.value, null]);
});
stgEndSizeInput.addEventListener('change', function () {
  stgDataSlider.noUiSlider.set([null, this.value]);
});

// --- MODAL BUTTONS AND CLOSE LOGIC ---
stgAllDataButton.addEventListener('click', () => {
  stgAllDataButton.classList.add('is-link');
  stgOnscreenDataButton.classList.remove('is-link');
  stgPartButton.classList.remove('is-link');
  stgDataSizePanel.classList.add('is-hidden');
});
stgOnscreenDataButton.addEventListener('click', () => {
  stgOnscreenDataButton.classList.add('is-link');
  stgAllDataButton.classList.remove('is-link');
  stgPartButton.classList.remove('is-link');
  stgDataSizePanel.classList.add('is-hidden');
});
stgPartButton.addEventListener('click', () => {
  stgPartButton.classList.add('is-link');
  stgAllDataButton.classList.remove('is-link');
  stgOnscreenDataButton.classList.remove('is-link');
  stgDataSizePanel.classList.remove('is-hidden');
});

// send-to-grapher-button listener
$("#send-to-grapher-button").addEventListener('click', () => {
  const active = getActiveData();
  
  if(!active || !active.saveData.linearData){
    showToast("Aucune donnée à envoyer. Veuillez d'abord enregistrer ou importer un signal audio.", "is-warning");
    return;
  }

  // Mettre en pause automatiquement si on est en Temps Réel
  if(tabManager.activeTab === 0 && !paused) {
     $("#pause-button").click();
  }

  const duration = active.saveData.linearData.getDuration();

  // Configuration du curseur et affichage de la modale
  stgDataSlider.noUiSlider.updateOptions({
    range: { 'min': 0, 'max': duration }
  });
  stgDataSlider.noUiSlider.reset();
  common.modalManager.openModal($('#send-to-grapher-modal'));
});

// confirm-send-to-grapher-button listener
$('#confirm-send-to-grapher-button').addEventListener('click', async () => {
  const active = getActiveData();
  const saveData = active.saveData;
  const effectiveSampleRate = active.effectiveSampleRate;

  let startTime;
  let endTime;

  if (stgOnscreenDataButton.classList.contains('is-link')) {
    startTime = active.waveChart.xAxis[0].min;
    endTime = active.waveChart.xAxis[0].max;
  } else if (stgPartButton.classList.contains('is-link')) {
    startTime = parseFloat(stgStartSizeInput.value);
    endTime = parseFloat(stgEndSizeInput.value);
  }
  
  // ... Gardez tout le reste de la fonction intact ...
  
  const series = prepareSeriesForDownload(saveData, startTime, endTime, effectiveSampleRate, 'pw');
  const pw = exportToPW(series, {rowMustBeComplete : false}, "Audio", "// Enregistrement PhyWeb Audio");

  try {
    await ExchangeManager.sendToGrapher(pw);
    common.modalManager.closeModal($('#send-to-grapher-modal'));
  } catch(e) {
    console.error(e);
    showToast("Une erreur est survenue lors de l'envoi des données à Grapher.", "is-danger");
  }
});

/*----------------------------------------------------------------------------------------------
------------------------Format milliseconds to a displayable time layout------------------------
----------------------------------------------------------------------------------------------*/
function formatDate(_t) {
	return formatAudioDuration(_t);
}

/*----------------------------------------------------------------------------------------------
--------------------------------------LINEAR DATA Object----------------------------------------
----------------------------------------------------------------------------------------------*/
// LinearData est désormais défini et exporté depuis ./modules/audio.js (avec correction du sous-échantillonnage temporel)

/*----------------------------------------------------------------------------------------------
-----------------------------------------GRAPH SETTINGS-----------------------------------------
----------------------------------------------------------------------------------------------*/

Highcharts.setOptions({
	lang: {
			decimalPoint: ',',
			thousandsSep: ' ',
			numericSymbols: [],
			resetZoom: "Réinitialiser le zoom"
	}
});

function HighchartOptions(_title, _xTitle, _yTitle, _xMin, _xMax, _yMin, _yMax, _xDecimals = 0, _zoom = undefined, _animation = true, _mouseTracking = true){
  this.accessibility = {
    enabled : false
  };
  this.chart = {
		spacingLeft: 0,
		spacingBottom: 0,
		zoomType: _zoom,
		plotBorderWidth: 1,
		animation: _animation
	};
	this.plotOptions = {
		series: {
			states: {
				hover: {lineWidthPlus: 0}
			},
			lineWidth: 3,
			color: common.colors.linkRGB,
			enableMouseTracking: _mouseTracking
		},
	};
	this.title = {
    text: _title
	};
	this.legend = {
		enabled: false
	};
	this.xAxis = {
		title: {
      text: _xTitle
    },
		min: _xMin,
		softMax: _xMax
	};
	this.yAxis = {
		title: {
      text: _yTitle
		},
		min: _yMin,
		max: _yMax,
    endOnTick: false,
    startOnTick: false
	};
	this.credits = {
		enabled: false
	};
	this.tooltip = {
		formatter: function() {
			return _xTitle + ": <b>" + Highcharts.numberFormat(this.x, _xDecimals) + "</b><br>" + _yTitle + ": <b>" + Highcharts.numberFormat(this.y,0) + "</b>";
		}
	};
	this.series = [{animation:false}/*{
		animation: false,
		name: _seriesNames[0],
		states: {
			hover: {
				enabled: false
			}
		}
	}*/]
}

let rtWaveOptions = new HighchartOptions(null, "Temps (s)", "Amplitude", 0, 0.04, -32768, 32768, 0, undefined, false, false);
let rtFourierOptions = new HighchartOptions(null, "Fréquence (Hz)", "Amplitude", 0, 10000, 0, 32768, 0, undefined, false, false);

let recWaveOptions = new HighchartOptions(null, "Temps (s)", "Amplitude", 0, 0.05, -32768, 32768, 7, "xy");
let recFourierOptions = new HighchartOptions(null, "Fréquence (Hz)", "Amplitude", 0, 10000, 0, null, 2, "xy");

let savWaveOptions = new HighchartOptions(null, "Temps (s)", "Amplitude", 0, 0.05, -32768, 32768, 7, "xy");
let savFourierOptions = new HighchartOptions(null, "Fréquence (Hz)", "Amplitude", 0, 10000, 0, null, 2, "xy");
let savTemporalFourierOptions = {
  accessibility: {
    enabled : false
  },
	chart: {
		type: "heatmap",
		zoomType:"xy",
		spacingLeft: 0,
		spacingBottom: 0
	},
	title: {
    text: null
	},
	credits: {
		enabled: false
	},
	legend: {
		align: 'right',
		layout: 'vertical',
		margin: 0,
		verticalAlign: 'top',
		y: 25,
		symbolHeight: 280
	},
	yAxis: {
		title: {
      text: "Temps (s)"
    },
		min: 0,
		max: 2
	},
	xAxis: {
		title: {
      text: "Fréquence (Hz)"
		},
		minPadding: 0,
		maxPadding: 0,
		startOnTick: false,
		endOnTick: false,
		min: 0,
		max: 10000,
	},
	colorAxis: {
		minColor: "#e6ebf5",
		maxColor: "#003399",
		min: 0,
		max: 20000
		},
		tooltip: {
			formatter: function() {
				return "Fréquence : <b>" + Highcharts.numberFormat(this.point.x, 1) + " Hz</b><br>" +
				       "Temps : <b>" + Highcharts.numberFormat(this.point.y, 2) + " s</b><br>" +
				       "Amplitude : <b>" + Highcharts.numberFormat(this.point.value, 0) + "</b>";
			}
		},
	series: [{
		colsize: 10,
		rowsize: chunkLength
	}]
}

let filePreviewOptions = new HighchartOptions(null, "Temps (s)", "", 0, 1, null, null, 0, undefined, false, false);

// 1. Dimensions pour accueillir l'axe X
filePreviewOptions.chart.height = 130;
filePreviewOptions.chart.backgroundColor = 'transparent';
filePreviewOptions.chart.margin = [10, 15, 45, 15]; // Espace en bas pour l'axe
filePreviewOptions.chart.plotBorderWidth = 0;

// 2. Axe X visible et normal
filePreviewOptions.xAxis.visible = true; 
filePreviewOptions.xAxis.minPadding = 0; 
filePreviewOptions.xAxis.maxPadding = 0; 

// 3. Axe Y (toujours invisible pour maximiser la hauteur d'onde)
filePreviewOptions.yAxis.visible = false;
filePreviewOptions.yAxis.startOnTick = false;
filePreviewOptions.yAxis.endOnTick = false;

filePreviewOptions.plotOptions.series.lineWidth = 1;
filePreviewOptions.plotOptions.series.enableMouseTracking = false;
filePreviewOptions.series = [{ data: [], animation: false, color: common.colors.primaryRGB }];

savWaveOptions.chart.events = {selection: function(event){onSavWaveGraphSelection(event)}};
savFourierOptions.chart.events = {selection: function(event){onSavFourierGraphSelection(event)}};
savTemporalFourierOptions.chart.events = {selection: function(event){onSavTemporalFourierGraphSelection(event)}};

/*----------------------------------------------------------------------------------------------
---------------------------------------Create the graphs ---------------------------------------
----------------------------------------------------------------------------------------------*/
rtWaveChart = Highcharts.chart('rt-graph-container', rtWaveOptions);
rtFourierChart = Highcharts.chart('rt-fourier-container', rtFourierOptions);

recWaveChart = Highcharts.chart('rec-graph-container', recWaveOptions);
recFourierChart = Highcharts.chart('rec-fourier-container', recFourierOptions);

savWaveChart = Highcharts.chart('sav-graph-container', savWaveOptions);
savFourierChart = Highcharts.chart('sav-fourier-container', savFourierOptions);
savTemporalFourierChart = Highcharts.chart('sav-temporal-fourier-container', savTemporalFourierOptions);

filePreviewChart = Highcharts.chart('file-preview-graph-container', filePreviewOptions);

/*----------------------------------------------------------------------------------------------
-----------------------------------FOURIER SCALE (LIN / DB)-------------------------------------
----------------------------------------------------------------------------------------------*/
const DB_MIN = -80;
const DB_REF = 32768; // Pleine échelle Int16 (0 dB FS)

function formatFourierArrayForDisplay(_array) {
  if (!fourierDbScale) {
    return arrayCopy(_array);
  }
  let copy = new Array(_array.length);
  for (let i = 0; i < _array.length; i++) {
    let val = _array[i];
    if (val <= 0) {
      copy[i] = DB_MIN;
    } else {
      let db = 20 * Math.log10(val / DB_REF);
      copy[i] = Math.max(DB_MIN, db);
    }
  }
  return copy;
}

function formatTemporalFourierForDisplay(_temporalData) {
  if (!Array.isArray(_temporalData)) return [];
  if (!fourierDbScale) {
    return _temporalData;
  }
  return _temporalData.map(([x, y, val]) => {
    const db = val <= 0 ? DB_MIN : Math.max(DB_MIN, 20 * Math.log10(val / DB_REF));
    return [x, y, db];
  });
}

function updateTemporalFourierScaleOptions(maxAmp = 20000) {
  if (!savTemporalFourierChart) return;
  savTemporalFourierChart.update({
    colorAxis: {
      min: fourierDbScale ? DB_MIN : 0,
      max: fourierDbScale ? 0 : (maxAmp || 20000)
    },
    tooltip: {
      formatter: function() {
        const label = fourierDbScale ? "Niveau" : "Amplitude";
        const unit = fourierDbScale ? " dB" : "";
        const decimals = fourierDbScale ? 1 : 0;
        return "Fréquence : <b>" + Highcharts.numberFormat(this.point.x, 1) + " Hz</b><br>" +
               "Temps : <b>" + Highcharts.numberFormat(this.point.y, 2) + " s</b><br>" +
               label + " : <b>" + Highcharts.numberFormat(this.point.value, decimals) + unit + "</b>";
      }
    }
  }, false);
}

function updateFourierChartsAxisScale() {
  const yTitle = fourierDbScale ? "Niveau (dB)" : "Amplitude";
  const yMin = fourierDbScale ? DB_MIN : 0;
  const yThreshold = fourierDbScale ? DB_MIN : 0;

  [rtFourierChart, recFourierChart, savFourierChart].forEach((chart, idx) => {
    if (!chart) return;
    const isRt = (idx === 0);
    const yMax = fourierDbScale ? 0 : (isRt ? 32768 : null);
    chart.yAxis[0].update({
      title: { text: yTitle },
      min: yMin,
      max: yMax
    }, false);
    chart.series[0].update({
      threshold: yThreshold
    }, false);
    chart.update({
      tooltip: {
        formatter: function() {
          const unit = fourierDbScale ? " dB" : "";
          const decimals = fourierDbScale ? 1 : 0;
          return "Fréquence (Hz): <b>" + Highcharts.numberFormat(this.x, isRt ? 0 : 2) + "</b><br>" +
                 yTitle + ": <b>" + Highcharts.numberFormat(this.y, decimals) + unit + "</b>";
        }
      }
    }, false);
  });

  // Redessiner les graphiques actifs si des données existent
  if (!simpleMode) {
    if (rtFourierData && tabManager.activeTab === 0) {
      rtFourierChart.series[0].setData(formatFourierArrayForDisplay(rtFourierData.getData()), true);
    }
    if (recFourierData && tabManager.activeTab === 1) {
      recFourierChart.series[0].setData(formatFourierArrayForDisplay(recFourierData.getData()), true);
    }
    if (tabManager.activeTab >= 2) {
      // Réinitialiser le zoom Y uniquement pour les spectres classiques (en mode temporel Y représente le temps)
      saves.forEach(s => {
        if (s.fourierType === 0) {
          s.fourierRange.yRange = [undefined, undefined];
        }
      });
      saveDraw();
    }
  }
}

document.querySelectorAll(".fourier-scale-lin").forEach(btn => {
  btn.addEventListener("click", () => {
    if (!fourierDbScale) return;
    fourierDbScale = false;
    document.querySelectorAll(".fourier-scale-lin").forEach(el => el.classList.add("is-active"));
    document.querySelectorAll(".fourier-scale-db").forEach(el => el.classList.remove("is-active"));
    updateFourierChartsAxisScale();
  });
});

document.querySelectorAll(".fourier-scale-db").forEach(btn => {
  btn.addEventListener("click", () => {
    if (fourierDbScale) return;
    fourierDbScale = true;
    document.querySelectorAll(".fourier-scale-db").forEach(el => el.classList.add("is-active"));
    document.querySelectorAll(".fourier-scale-lin").forEach(el => el.classList.remove("is-active"));
    updateFourierChartsAxisScale();
  });
});

/*savWaveChart.xAxis[0].allowZoomOutside = true;
savWaveChart.yAxis[0].allowZoomOutside = true;
savFourierChart.xAxis[0].allowZoomOutside = true;
savFourierChart.yAxis[0].allowZoomOutside = true;
savTemporalFourierChart.xAxis[0].allowZoomOutside = true;
savTemporalFourierChart.yAxis[0].allowZoomOutside = true;*/

/*----------------------------------------------------------------------------------------------
-----------------------------------------DRAW FUNCTIONS-----------------------------------------
----------------------------------------------------------------------------------------------*/
function realtimeDraw() {
	if(paused == false){
		// 1. Récupération des données du signal temporel (60 Hz)
		rtWaveData = new LinearData(audio.getGraph(), 1 / baseSampleRate);

		// Initial Draw de l'onde temporelle
		if(rtInitialDraw && rtWaveData.data.length > 0){
			rtWaveChart.series[0].pointInterval = rtWaveData.step * 2;
			rtWaveChart.series[0].setData(arrayCopy(rtWaveData.getData(2, rtLength, true)));
		}

		// Mise à jour des données et rafraîchissement du signal temporel à 60 Hz
		rtWaveChart.series[0].setData(arrayCopy(rtWaveData.getData(2, rtLength, true)), false);
		rtWaveChart.series[0].redraw();

		// 2. Bridage de la FFT à ~30 Hz (toutes les 33.3 ms)
		const now = performance.now();
		if (now - lastFftDrawTime >= 33.3) {
			lastFftDrawTime = now;

			// Calcul de la transformée de Fourier (sur les rtBasebufferSize derniers échantillons pour garder 1 seul bloc FFT en temps réel)
			if(simpleMode == false){
				const rtFftInput = rtWaveData.data.length > rtBasebufferSize
					? new LinearData(rtWaveData.data.subarray(rtWaveData.data.length - rtBasebufferSize), rtWaveData.step)
					: rtWaveData;
				rtFourierData = computeFourier(rtFftInput, baseSampleRate, undefined, rtFourierData);

				// Initial Draw de la FFT
				if(rtInitialDraw && rtWaveData.data.length > 0){
					rtFourierChart.series[0].pointInterval = rtFourierData.step;
					rtFourierChart.series[0].setData(formatFourierArrayForDisplay(rtFourierData.getData()));
				}

				// Mise à jour des données et tracé du spectre
				rtFourierChart.series[0].setData(formatFourierArrayForDisplay(rtFourierData.getData()), false);
				rtFourierChart.series[0].redraw();
			} else {
				rtFourierData = null;
			}
		}

		// Une fois les deux graphiques initialisés, on passe rtInitialDraw à false
		if(rtInitialDraw && rtWaveData.data.length > 0){
			rtInitialDraw = false;
		}
	};
}

function recordDraw() {
	// Mise à jour de la barre de progression
	if($("#sample-progress-bar").classList.contains("is-hidden") === false){
		let elapsedTime = Date.now() - samplingStartTime;
		$("#sample-progress-bar").value = Math.min((elapsedTime) / (sampleLength * 10), 100);
	}

	// sample
	if(audio.isDataAvailable() == true){
		// Masquage de la barre de progression
		$("#sample-length-input-group").classList.remove("is-hidden");
		$("#sample-length-presets")?.classList.remove("is-hidden");
		$("#sample-progress-bar").classList.add("is-hidden");
		$("#sample-button").classList.remove("is-hidden");
		$("#stop-sample-button").classList.add("is-hidden");

		recordGraphDraw(audio.getRecord(), null);
	} else if (audio.consumeRecordingCancelled()) {
		// Arrêt anticipé avant capture de données : rétablir les contrôles d'acquisition
		$("#sample-length-input-group").classList.remove("is-hidden");
		$("#sample-length-presets")?.classList.remove("is-hidden");
		$("#sample-progress-bar").classList.add("is-hidden");
		$("#sample-button").classList.remove("is-hidden");
		$("#stop-sample-button").classList.add("is-hidden");
		showToast("Enregistrement trop court : aucune donnée capturée.", "is-warning");
	}
}

function recordGraphDraw(_data, _fileName = null){
  // Mémorisation et affichage éventuel du nom de fichier importé
  currentRecFileName = _fileName || null;
  const fileNameLabel = $("#rec-file-name-label");
  const fileNameText = $("#rec-file-name-text");
  if (fileNameLabel && fileNameText) {
    if (currentRecFileName) {
      fileNameText.textContent = currentRecFileName;
      fileNameLabel.classList.remove("is-hidden");
    } else {
      fileNameText.textContent = "";
      fileNameLabel.classList.add("is-hidden");
    }
  }
  // Création d'une nouvelle instance LinearData
  recWaveData = new LinearData(_data, 1 / baseSampleRate)
  // Affichage des commandes d'enregistrement et de lecture
  $("#sample-panel").classList.remove("is-hidden");
  // Affichage de la durée d'échantillonnage
  $("#rec-sample-length-label").innerHTML = "Durée : " + formatDate(recWaveData.getDuration() * 1000);
  // Calcul de la transformée de Fourier
  if(simpleMode == false){
    recFourierData = computeFourier(recWaveData, recordedSampleRate);
  } else{
    recFourierData = null;
  }
  // Tracé des graphiques
  recWaveChart.xAxis[0].setExtremes(0, recWaveData.getDuration(), false);
  recWaveChart.series[0].pointInterval = recWaveData.step * (baseSampleRate / recordedSampleRate);
  recWaveChart.series[0].setData(arrayCopy(recWaveData.getData(baseSampleRate / recordedSampleRate)));

  if(simpleMode == false){
    recFourierChart.series[0].pointInterval = recFourierData.step;
    recFourierChart.series[0].setData(formatFourierArrayForDisplay(recFourierData.getData()));
  }
}

function saveDraw() {
	stopActivePlayback();
	// Redimensionnement des graphiques à la taille du conteneur
	savWaveChart.reflow();
	savFourierChart.reflow();
	//savTemporalFourierChart.reflow();

	// Remplissage de la fréquence d'échantillonnage
	populateSampleRateSelect($("#save-samplerate-select"), saves[tabManager.activeTab-2].recordedSampleRateLvl, 32);
	
	// Sélection de l'option correspondante
	$("#save-samplerate-select").selectedIndex = Math.log2(saves[tabManager.activeTab-2].displaySampleRateLvl) - Math.log2(saves[tabManager.activeTab-2].recordedSampleRateLvl);

	// Affichage de la durée d'échantillonnage
	$("#save-sample-length-label").innerHTML = "Durée : " + formatDate(saves[tabManager.activeTab-2].linearData.getDuration() * 1000);

	// Mise à jour des données et application du zoom
	savWaveChart.series[0].pointInterval = saves[tabManager.activeTab-2].linearData.step * saves[tabManager.activeTab-2].displaySampleRateLvl;
	savWaveChart.series[0].setData(arrayCopy(saves[tabManager.activeTab-2].linearData.getData(saves[tabManager.activeTab-2].displaySampleRateLvl)), false);
	savWaveChart.zoom({xAxis:[{min:saves[tabManager.activeTab-2].range.xRange[0],max:saves[tabManager.activeTab-2].range.xRange[1], axis:savWaveChart.xAxis[0]}], yAxis:[{min:saves[tabManager.activeTab-2].range.yRange[0],max:saves[tabManager.activeTab-2].range.yRange[1], axis:savWaveChart.yAxis[0]}]});

	// Affichage du type de Fourier sélectionné et mise à jour des données
  if(simpleMode){return;};
	if(saves[tabManager.activeTab-2].fourierType == 0){
		$("#regular-fourier-button").classList.add("is-active");
		$("#temporal-fourier-button").classList.remove("is-active");
		$("#sav-fourier-container").classList.remove("is-hidden");
		$("#sav-temporal-fourier-container").classList.add("is-hidden");
		savFourierChart.reflow();
		savFourierChart.series[0].pointInterval = saves[tabManager.activeTab-2].fLinearData.step;
		savFourierChart.series[0].setData(formatFourierArrayForDisplay(saves[tabManager.activeTab-2].fLinearData.getData()), false);
		savFourierChart.zoom({xAxis:[{min:saves[tabManager.activeTab-2].fourierRange.xRange[0],max:saves[tabManager.activeTab-2].fourierRange.xRange[1], axis:savFourierChart.xAxis[0]}], yAxis:[{min:saves[tabManager.activeTab-2].fourierRange.yRange[0],max:saves[tabManager.activeTab-2].fourierRange.yRange[1], axis:savFourierChart.yAxis[0]}]});
	}
	if(saves[tabManager.activeTab-2].fourierType == 1){
		$("#regular-fourier-button").classList.remove("is-active");
		$("#temporal-fourier-button").classList.add("is-active");
		$("#sav-fourier-container").classList.add("is-hidden");
		$("#sav-temporal-fourier-container").classList.remove("is-hidden");
		savTemporalFourierChart.reflow();
		updateTemporalFourierScaleOptions(saves[tabManager.activeTab-2].fTemporalMaxAmp);
		savTemporalFourierChart.series[0].setData(formatTemporalFourierForDisplay(saves[tabManager.activeTab-2].fTemporalData));
		savTemporalFourierChart.zoom({xAxis:[{min:saves[tabManager.activeTab-2].fourierRange.xRange[0],max:saves[tabManager.activeTab-2].fourierRange.xRange[1], axis:savTemporalFourierChart.xAxis[0]}], yAxis:[{min:saves[tabManager.activeTab-2].fourierRange.yRange[0],max:saves[tabManager.activeTab-2].fourierRange.yRange[1], axis:savTemporalFourierChart.yAxis[0]}]});
	}
}

let drawLoopStarted = false;
function startDrawLoop() {
	if (drawLoopStarted) return;
	drawLoopStarted = true;
	draw();
}

function draw() {
	requestAnimationFrame(draw);

	// Reprise du contexte audio s'il est suspendu
	//audio.resumeContext(); TODO

	switch(tabManager.activeTab){
	case 0:
		realtimeDraw();
		break;
	case 1:
		recordDraw();
		break;
	}
};

/*----------------------------------------------------------------------------------------------
-----------------------------------AUDIO PLAYBACK FUNCTION--------------------------------------
----------------------------------------------------------------------------------------------*/
// TODO probablement passer ca dans audio.js avec tout ce qui touche au samplerate

let playbackState = {
	active: false,
	chart: null,
	cursorEl: null,
	startCtxTime: 0,
	startPerfTime: 0,
	duration: 0,
	rafId: null,
	onEnded: null
};

function clearPlaybackCursor() {
	if (playbackState.cursorEl) {
		playbackState.cursorEl.remove();
		playbackState.cursorEl = null;
	}
}

function ensurePlaybackCursor(chart) {
	if (!chart || !chart.container) return null;
	if (!playbackState.cursorEl) {
		const el = document.createElement('div');
		el.className = 'audio-playback-cursor';
		el.style.cssText = 'position:absolute;top:0;left:0;width:2px;background:#ff3860;pointer-events:none;z-index:10;will-change:transform;';
		chart.container.appendChild(el);
		playbackState.cursorEl = el;
	}
	return playbackState.cursorEl;
}

function updatePlaybackCursorFrame() {
	if (!playbackState.active || !playbackState.chart) return;

	const chart = playbackState.chart;
	const elapsed = (audio.audioCtx && typeof audio.audioCtx.currentTime === 'number')
		? (audio.audioCtx.currentTime - playbackState.startCtxTime)
		: ((performance.now() - playbackState.startPerfTime) / 1000);
	const clampedTime = Math.max(0, Math.min(playbackState.duration, elapsed));

	const axis = chart.xAxis && chart.xAxis[0];
	const cursorEl = ensurePlaybackCursor(chart);
	if (axis && cursorEl) {
		const px = axis.toPixels(clampedTime, false);
		const inPlot = Number.isFinite(px) && px >= chart.plotLeft && px <= chart.plotLeft + chart.plotWidth;
		if (inPlot) {
			cursorEl.style.visibility = 'visible';
			cursorEl.style.height = chart.plotHeight + 'px';
			cursorEl.style.transform = `translate3d(${px}px, ${chart.plotTop}px, 0)`;
		} else {
			cursorEl.style.visibility = 'hidden';
		}
	}

	if (elapsed < playbackState.duration) {
		playbackState.rafId = requestAnimationFrame(updatePlaybackCursorFrame);
	} else {
		playbackState.rafId = null;
	}
}

function stopActivePlayback() {
	if (playbackState.rafId !== null) {
		cancelAnimationFrame(playbackState.rafId);
		playbackState.rafId = null;
	}
	clearPlaybackCursor();
	playbackState.active = false;
	playbackState.chart = null;

	if (audio.playbackSource) {
		audio.playbackSource.onended = null;
	}
	audio.stop();

	const cb = playbackState.onEnded;
	playbackState.onEnded = null;
	if (typeof cb === "function") {
		cb();
	}
}

function audioPlayback(_data, _sr, _callback, _chart = null){
	if (!_data || _data.length === 0) {
		if (typeof _callback === "function") _callback();
		return;
	}

	// Rééchantillonnage des données si nécessaire
	if(_sr != baseSampleRate){
		let factor = baseSampleRate / _sr; 
		let prepData = resampleLinear(_data, factor);
		
		// Lecture du son enregistré
		audio.play(prepData);
	}
	else{
		// Lecture du son enregistré
		audio.play(_data);
	}

	playbackState.active = true;
	playbackState.chart = _chart;
	playbackState.duration = _data.length / _sr;
	playbackState.startCtxTime = (audio.audioCtx && typeof audio.audioCtx.currentTime === 'number') ? audio.audioCtx.currentTime : 0;
	playbackState.startPerfTime = performance.now();
	playbackState.onEnded = _callback;

	if (_chart) {
		updatePlaybackCursorFrame();
	}

	// Réinitialisation du gestionnaire de fin de lecture
	if (audio.playbackSource) {
		audio.playbackSource.onended = function(){
			if (playbackState.rafId !== null) {
				cancelAnimationFrame(playbackState.rafId);
				playbackState.rafId = null;
			}
			clearPlaybackCursor();
			playbackState.active = false;
			playbackState.chart = null;
			const cb = playbackState.onEnded;
			playbackState.onEnded = null;
			if (typeof cb === "function") cb();
		};
	}
}

/*----------------------------------------------------------------------------------------------
-------------------------------------HIHGCHART ZOOM EVENTS--------------------------------------
----------------------------------------------------------------------------------------------*/
function onSavWaveGraphSelection(event){
	if (event.xAxis != undefined){ // Sélection manuelle
		saves[tabManager.activeTab-2].range.xRange = [event.xAxis[0].min, event.xAxis[0].max];
		saves[tabManager.activeTab-2].range.yRange = [event.yAxis[0].min, event.yAxis[0].max];
	} else{ // Bouton de réinitialisation du zoom
		saves[tabManager.activeTab-2].range.xRange = [undefined, undefined];
		saves[tabManager.activeTab-2].range.yRange = [undefined, undefined];
	}
}

function onSavFourierGraphSelection(event){
	if (event.xAxis != undefined){ // Sélection manuelle
		saves[tabManager.activeTab-2].fourierRange.xRange = [event.xAxis[0].min, event.xAxis[0].max];
		saves[tabManager.activeTab-2].fourierRange.yRange = [event.yAxis[0].min, event.yAxis[0].max];
	} else{ // Bouton de réinitialisation du zoom
		saves[tabManager.activeTab-2].fourierRange.xRange = [undefined, undefined];
		saves[tabManager.activeTab-2].fourierRange.yRange = [undefined, undefined];
	}
}

function onSavTemporalFourierGraphSelection(event){
	if (event.xAxis != undefined){ // Sélection manuelle
		saves[tabManager.activeTab-2].fourierRange.xRange = [event.xAxis[0].min, event.xAxis[0].max];
		saves[tabManager.activeTab-2].fourierRange.yRange = [event.yAxis[0].min, event.yAxis[0].max];
	} else{ // Bouton de réinitialisation du zoom
		saves[tabManager.activeTab-2].fourierRange.xRange = [undefined, undefined];
		saves[tabManager.activeTab-2].fourierRange.yRange = [undefined, undefined];
	}
}

/*----------------------------------------------------------------------------------------------
-------------------------------------COPIE DE TABLEAU--------------------------------------------
----------------------------------------------------------------------------------------------*/
function arrayCopy(_array, _length = _array.length){
	let copy = [];
	for(let i = 0; i < _length; i++){
		copy[i] = _array[i];
	}
	return copy;
}

/*----------------------------------------------------------------------------------------------
---------------------------------------COMPUTE FOURIER------------------------------------------
----------------------------------------------------------------------------------------------*/
function computeFourier(_wave, _sampleRate, _range, _outBuffer = null){
	// Utilisation de subarray pour ne pas dupliquer la mémoire
	let waveData = _wave.getData(baseSampleRate / _sampleRate);
	let startIndex;
	let stopIndex;
	if(_range == undefined){
		startIndex = 0;
		stopIndex = waveData.length;
	}
	else{
		({ startIndex, stopIndex } = clampSampleRange(_range[0], _range[1], _sampleRate, waveData.length, 'floor'));
	}

	let slicedData = waveData.subarray ? waveData.subarray(startIndex, stopIndex) : waveData.slice(startIndex, stopIndex);
	
	// Taille du bloc FFT (4096)
	let chunkSize = fourier.nayuki.n; 

	// Si la sélection utilisateur est plus petite que 4096 points, on réduit la taille
	let actualChunkSize = chunkSize;
	if (slicedData.length < chunkSize) {
		actualChunkSize = slicedData.length > 0 ? Math.pow(2, Math.floor(Math.log2(slicedData.length))) : 256;
		if (actualChunkSize < 256) actualChunkSize = 256; // Minimum vital pour avoir un spectre
	}

	let maxIndex = actualChunkSize / 2;
	if(_sampleRate / 2 > 10000){
		maxIndex = Math.floor(actualChunkSize / _sampleRate * 10000) + 1;
	}
	
	let result = _outBuffer;
	if (!result || result.data.length !== maxIndex) {
		result = new LinearData(new Float32Array(maxIndex));
	}
	
	// Réinitialisation du tampon de résultat pour l'accumulation
	for (let i = 0; i < maxIndex; i++) result.data[i] = 0;

	// --- MÉTHODE DE WELCH ---
	if (slicedData.length >= actualChunkSize) {
		let stepSize = Math.floor(actualChunkSize / 2); // Chevauchement de 50%
		let numChunks = Math.floor((slicedData.length - actualChunkSize) / stepSize) + 1;
		
		let tempResult = new LinearData(new Float32Array(maxIndex));

		// Boucle ultra-rapide sur tous les blocs du signal
		for (let i = 0; i < numChunks; i++) {
			let chunkStart = i * stepSize;
			let chunkData = slicedData.subarray(chunkStart, chunkStart + actualChunkSize);
			let chunkInput = new LinearData(chunkData);
			
			// On calcule la FFT du bloc (temps d'exécution : ~0.3ms par bloc)
			fourier.computeNormalizedFft(chunkInput, tempResult, _sampleRate, false);
			
			// On accumule les puissances (méthode de Welch : moyenne quadratique RMS)
			for (let j = 0; j < maxIndex; j++) {
				result.data[j] += tempResult.data[j] * tempResult.data[j];
			}
		}
		
		// On calcule l'amplitude RMS moyenne
		for (let j = 0; j < maxIndex; j++) {
			result.data[j] = Math.sqrt(result.data[j] / numChunks);
		}
		result.step = tempResult.step;
	} 
	else {
		// Repli si la portion sélectionnée est inférieure à actualChunkSize (ex: < 256 points) :
		// fenêtrage Hann appliqué uniquement sur les échantillons utiles puis zero-padding à actualChunkSize
		if (slicedData.length > 0) {
			fourier.computeNormalizedFft(new LinearData(slicedData), result, _sampleRate, actualChunkSize);
		} else {
			result.step = _sampleRate / actualChunkSize;
		}
	}

	return result;
}

function computeTemporalFourier(_wave, _sampleRate, _range){
	let startIndex;
	let stopIndex;
	if(_range == undefined){
		startIndex = 0;
		stopIndex = _wave.data.length;
	}
	else{
		startIndex = Math.max(0, Math.floor((_range[0] || 0) * baseSampleRate));
		stopIndex = Math.min(_wave.data.length, Math.floor((_range[1] || _wave.getDuration()) * baseSampleRate));
	}

	// Sélection des données requises
	let data = new LinearData(_wave.getData().slice(startIndex, stopIndex), 1 / baseSampleRate);

	// Découpage des données en blocs et calcul de la transformée de Fourier
	let chunks = []
	for(let i = 0; (i+1) * chunkLength <= data.getDuration() + 1e-4; i++){
		chunks[i] = computeFourier(new LinearData(data.getData().slice(Math.floor(i * chunkLength * baseSampleRate), Math.floor((i+1) * chunkLength * baseSampleRate))), _sampleRate);
	}
	return chunks;
}

// Recalcul du spectre sauvegardé
$("#save-fourier-replot-button").addEventListener("click",()=>{onFourierReplotButtonClick()})

function onFourierReplotButtonClick() {
	// Mémorisation des plages
	saves[tabManager.activeTab-2].fourierPlottingRange = [savWaveChart.xAxis[0].min,savWaveChart.xAxis[0].max];

	if($("#regular-fourier-button").classList.contains("is-active")){
		// Affichage du spectre classique
		$("#sav-fourier-container").classList.remove("is-hidden");
		$("#sav-temporal-fourier-container").classList.add("is-hidden");
		savFourierChart.reflow();

		// Calcul de la transformée de Fourier
		saves[tabManager.activeTab-2].fLinearData = computeFourier(saves[tabManager.activeTab-2].linearData, baseSampleRate / saves[tabManager.activeTab-2].displaySampleRateLvl, saves[tabManager.activeTab-2].fourierPlottingRange);

		// Mise à jour et rafraîchissement
		savFourierChart.series[0].pointInterval = saves[tabManager.activeTab-2].fLinearData.step;
		savFourierChart.series[0].setData(formatFourierArrayForDisplay(saves[tabManager.activeTab-2].fLinearData.getData()));
		if(saves[tabManager.activeTab-2].fourierType != 0){
			// Réinitialisation du zoom lors du changement de type
			savFourierChart.zoom({xAxis:[{min:undefined,max:undefined, axis:savFourierChart.xAxis[0]}], yAxis:[{min:undefined,max:undefined, axis:savFourierChart.yAxis[0]}]});
		}
		// Mémorisation du type de transformée affiché
		saves[tabManager.activeTab-2].fourierType = 0;
	}
	else{
		// Vérification de la durée minimale d'échantillonnage
		if(saves[tabManager.activeTab-2].fourierPlottingRange[1] - saves[tabManager.activeTab-2].fourierPlottingRange[0] < 0.5){
      showToast("La durée de l'enregistrement doit être supérieure à 0,5s pour réaliser une analyse spectrale temporelle.", "is-warning");
			return false;
		}
		// Affichage du spectrogramme temporel
		$("#sav-fourier-container").classList.add("is-hidden");
		$("#sav-temporal-fourier-container").classList.remove("is-hidden");
		savTemporalFourierChart.reflow();

		const startTime = Math.max(0, saves[tabManager.activeTab-2].fourierPlottingRange[0] || 0);
		let chunks = computeTemporalFourier(saves[tabManager.activeTab-2].linearData, baseSampleRate / saves[tabManager.activeTab-2].displaySampleRateLvl, saves[tabManager.activeTab-2].fourierPlottingRange);
		if (chunks.length === 0) {
			showToast("Aucune donnée exploitable dans cette plage pour le spectrogramme.", "is-warning");
			return false;
		}
		// Formatage des données
		let highestAmplitude = 0;
		saves[tabManager.activeTab-2].fTemporalData = [];
		for(let i = 0; i < chunks.length; i++){
			for(let j = 0; j < chunks[i].data.length; j++){
				saves[tabManager.activeTab-2].fTemporalData[i * chunks[0].data.length + j] = [
					j * chunks[0].step,
					startTime + (i + 0.5) * chunkLength, // centré sur le bloc temporel
					chunks[i].data[j]
				];
				if(chunks[i].data[j] > highestAmplitude){ // Recherche de l'amplitude maximale
					highestAmplitude = chunks[i].data[j];
				}
			}
		}
		saves[tabManager.activeTab-2].fTemporalMaxAmp = highestAmplitude;
		// Mise à jour des bornes des axes et de l'échelle (Lin / dB)
		updateTemporalFourierScaleOptions(highestAmplitude);
		savTemporalFourierChart.update({
			yAxis: {
				min: startTime,
				max: startTime + chunks.length * chunkLength
			},
			series: [{
				colsize: chunks[0].step,
				rowsize: chunkLength
			}]
		}, false);

		// Tracé des nouvelles données
		savTemporalFourierChart.series[0].setData(formatTemporalFourierForDisplay(saves[tabManager.activeTab-2].fTemporalData));
		if(saves[tabManager.activeTab-2].fourierType != 1){
			// Réinitialisation du zoom lors du changement de type
			savTemporalFourierChart.zoom({xAxis:[{min:undefined,max:undefined, axis:savTemporalFourierChart.xAxis[0]}], yAxis:[{min:undefined,max:undefined, axis:savTemporalFourierChart.yAxis[0]}]});
		}
		// Mémorisation du type de transformée affiché
		saves[tabManager.activeTab-2].fourierType = 1;
	}
}

});
