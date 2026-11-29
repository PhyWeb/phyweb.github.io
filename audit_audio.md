# Audit complet de l'application `/audio` (PhyWeb)

**Date :** 29 novembre 2026  
**Périmètre analysé :**
- Application `/audio` : `audio/index.html`, `audio/main.js`, `audio/modules/audio.js`, `audio/modules/fourier.js`, `audio/modules/processor-node.js`, `audio/lib/audio.css`, ressources `audio/lib/`.
- Intégration PhyWeb : `common/common.js`, `common/modules/ExchangeManager.js`, `common/licenses.json`, `main.js`, `preload.js`, `index.html`, `grapher/`, `tracker/`.
- Tests existants : `tests/audio/*.test.mjs` (**116/116 tests passent**, mais ne couvrent pas le flux UI/orchestration de `audio/main.js`).

---

## Synthèse globale

L'application `/audio` remplit bien son rôle pédagogique (oscilloscope temps réel, acquisition micro/fichier, analyse spectrale FFT + spectrogramme, export vers Grapher/WAV/CSV/Regressi) et dispose déjà d'une base de tests unitaires solide sur les briques bas niveau (conversions PCM, rééchantillonnage, FFT de base, Worklet).

Cependant, l'audit complet fait ressortir **plusieurs bugs critiques**, des **erreurs de logique métier / traitement du signal**, ainsi que des **points de friction importants dans l'intégration au reste de PhyWeb** (notamment l'impossibilité d'ouvrir un fichier audio sans microphone, l'écrasement en direct des spectres sauvegardés, des crashes à l'export WAV ou lors de zooms, et des désynchronisations d'UI).

---

## 1. Bugs critiques (blocages, crashes ou corruption de données)

### 1.1. Impossible d'importer un fichier audio sans microphone
- **Fichiers :** `audio/main.js` (L199-209, L524-533)
- **Cause :** Lors d'un glisser-déposer (`audioDropManager`) ou d'un import via `#file-input` depuis l'écran d'accueil, l'application appelle `await audioInit()`, qui exécute `safeStartAudio("RT")` → `navigator.mediaDevices.getUserMedia({ audio: true })`. Si l'ordinateur n'a pas de microphone (très fréquent sur les PC fixes en salle de TP) ou si l'accès micro est refusé, `audioInit()` retourne `false` et **interrompt complètement le chargement du fichier**. Même une fois démarré, tout import suivant rappelle `await safeStartAudio("REC")` qui redemande le micro.
- **Impact :** Fonctionnalité d'analyse de fichiers audio inutilisable sans micro, alors que `AudioContext` + `decodeAudioData` ne nécessitent aucune permission micro.
- **Piste de correction :** Séparer l'initialisation du contexte audio (`new AudioContext()` sans `getUserMedia`) de l'initialisation du microphone. Ne demander le micro que sur les modes/actions qui en ont besoin (Temps Réel et onglet Micro).

### 1.2. Écrasement en mémoire du spectre d'un onglet sauvegardé depuis le Temps Réel
- **Fichiers :** `audio/main.js` (L366-378, L1581, L1818-1824)
- **Cause :** Lors d'une sauvegarde d'onglet depuis le Temps Réel (`tabManager.activeTab == 0`), `saves.push(...)` stocke `fLinearData: rtFourierData` **par référence**. Or, dans `realtimeDraw()` (L1581), `computeFourier(rtWaveData, baseSampleRate, undefined, rtFourierData)` réutilise et **écrase in-place** le `Float32Array` de `rtFourierData`.
- **Scénario :** Mettre en pause le Temps Réel → « Copier dans un onglet » → revenir sur Temps Réel et reprendre la lecture → revenir sur l'onglet sauvegardé : le spectre a été remplacé par les dernières données du micro.
- **Piste de correction :** Cloner les `LinearData` (`new LinearData(new Int16Array(rtWaveData.data), rtWaveData.step)` et idem pour `rtFourierData`) lors de la création d'un onglet dans `saves.push(...)`.

### 1.3. Export WAV : crash sur basses fréquences d'échantillonnage / tranches vides et distorsion PCM
- **Fichiers :** `audio/main.js` (L1077-1099), `audio/modules/audio.js` (L210-228, L264)
- **Causes :**
  1. `generateWavFile()` passe par `audioCtx.createBuffer(1, len, _sr)`. Si l'utilisateur a sous-échantillonné un onglet sauvegardé à `/16` ou `/32` (ex. `48000 / 32 = 1500 Hz`), `createBuffer` lève une **`NotSupportedError`** (les navigateurs imposent un `sampleRate` ≥ 3000 Hz voire ≥ 8000 Hz) et l'export échoue sans message. Idem si la tranche sélectionnée est vide (`len === 0`).
  2. Dans `bufferToWave()` (`audio/modules/audio.js:264`) :
     ```js
     sample = (0.5 + sample < 0 ? sample * 32768 : sample * 32767)|0;
     ```
     En raison de la précédence des opérateurs, `0.5 + sample < 0` signifie `sample < -0.5` au lieu de `sample < 0`, introduisant une asymétrie de conversion et une troncature après double conversion `Int16 → Float32 → Int16`.
  3. Dans `#download-file-button` (`audio/main.js:1077`), `prepareSeriesForDownload()` est appelé **avant** de vérifier si le format choisi est WAV : toute la FFT est recalculée inutilement puis jetée.
- **Piste de correction :** Écrire directement les `Int16` dans le `DataView` WAVE sans passer par `AudioContext.createBuffer()`, vérifier `slicedWavData.length > 0`, et court-circuiter `prepareSeriesForDownload()` en mode WAV.

### 1.4. Index négatif sur `subarray` / `slice` lors d'un zoom ou export « La partie à l'écran »
- **Fichiers :** `audio/main.js` (L1009-1015, L1081-1086, L1794-1801)
- **Cause :** Lorsque Highcharts retourne `xAxis[0].min < 0` (cas fréquent avec le padding ou un zoom proche de 0), `startIndex = Math.floor(_range[0] * _sampleRate)` (et `startSample` dans `prepareSeriesForDownload` / WAV) devient **négatif**. Or `TypedArray.subarray(neg, pos)` et `Array.slice(neg, pos)` interprètent un index négatif à partir de la **fin du tableau**, ce qui retourne un tableau **vide** (`length === 0`) ou une tranche erronée.
- **Impact :** Spectre entièrement nul, export CSV/PW/WAV vide.
- **Piste de correction :** Borner systématiquement `startIndex = Math.max(0, Math.min(len, ...))` et `stopIndex = Math.max(startIndex, Math.min(len, ...))`.

### 1.5. Double validation dans les modales `#save-modal` et `#download-modal` (touche Entrée)
- **Fichiers :** `audio/index.html` (L498, L616), `audio/main.js` (L349-354, L937-942), `common/common.js` (L373-412)
- **Cause :** Les boutons `#confirm-save-button` et `#download-file-button` portent `data-modal-confirm`, donc `ModalManager` (dans `common.js`) déclenche déjà leur `.click()` sur `keydown("Enter")`. En parallèle, `audio/main.js` ajoute un listener `keyup("Enter")` sur `#save-name-input` et `#file-name-input` qui rappelle `.click()`.
- **Impact :** Risque de création d'un second onglet « Enreg » vide ou de double téléchargement sur appui de la touche Entrée.
- **Piste de correction :** Supprimer les deux listeners `keyup` manuels dans `audio/main.js` et laisser `ModalManager` gérer `Enter`.

### 1.6. Superposition de `#save-panel` et `#rec-panel` lors d'un import fichier depuis un onglet sauvegardé
- **Fichiers :** `audio/main.js` (L213-223, L536-545)
- **Cause :** Le glisser-déposer et `#file-input` manipulent manuellement `tabManager.activeTab = 1` et les classes de `#rt-panel`/`#rec-panel` au lieu de passer par `tabManager.onTabClicked(1)`. Ils oublient donc de masquer `#save-panel` et de retirer `is-active` des onglets dans `#save-tabs`.
- **Impact :** Si l'utilisateur importe un fichier alors qu'il consulte un onglet sauvegardé, les deux panneaux (`#rec-panel` et `#save-panel`) s'affichent simultanément à l'écran.
- **Piste de correction :** Utiliser `tabManager.onTabClicked(1)` (en évitant de relancer `getUserMedia` inutilement si le mode fichier n'a pas besoin du micro).

### 1.7. Blocage définitif de l'UI d'acquisition si on clique très vite sur Stop
- **Fichiers :** `audio/modules/audio.js` (L91-96, L134-139)
- **Cause :** Si l'utilisateur clique sur Stop avant que le moindre échantillon n'ait été reçu (`this.data.length === 0`), l'événement `'stop'` reçu du Worklet tombe sur `if (this.recording && this.data.length > 0)` (faux). `this.recording` reste `true`, `this.availableData` reste `false`, et `recordDraw()` ne rétablit jamais le bouton d'enregistrement ni l'input de durée.
- **Piste de correction :** Gérer le cas `this.data.length === 0` dans l'événement `'stop'` (remettre `this.recording = false` et notifier l'UI pour réafficher les contrôles avec un toast).

---

## 2. Erreurs de logique métier et de traitement du signal (DSP)

### 2.1. Normalisation FFT incorrecte pour la composante continue (0 Hz) et Nyquist
- **Fichiers :** `audio/modules/fourier.js` (L366-387)
- **Cause :** Le facteur unilatéral `2 * windowCompensation / N` est appliqué uniformément à tous les bins, y compris `i = 0` (composante continue DC) et `i = N/2` (fréquence de Nyquist). Pour un signal réel, ces deux bins n'ont pas de symétrique négatif et ne doivent pas être multipliés par 2.
- **Impact :** Un signal avec offset continu a une raie à 0 Hz affichée au double de son amplitude réelle.

### 2.2. Fenêtrage et normalisation faussés pour les sélections courtes (`< 256` échantillons)
- **Fichiers :** `audio/main.js` (L1808-1811, L1854-1859)
- **Cause :** Quand la portion sélectionnée contient moins de 256 échantillons, elle est complétée par des zéros jusqu'à `actualChunkSize = 256` avant d'appeler `fourier.computeNormalizedFft(...)`. Or `fourier.js` applique ensuite la fenêtre de Hann sur les 256 points (dont la majorité sont des zéros, ce qui écrase la fin du signal utile) et divise par `256` au lieu de `slicedData.length`.
- **Impact :** Amplitude spectrale fortement sous-estimée et spectre déformé sur les zooms très courts.

### 2.3. Méthode de Welch : moyenne arithmétique au lieu de quadratique (RMS)
- **Fichiers :** `audio/main.js` (L1826-1852)
- **Cause :** `computeFourier()` moyenne les magnitudes `|X_k|` au lieu des puissances `|X_k|^2` (puis racine carrée). Pour un bruit ou des signaux non stationnaires, cela biaise l'estimation spectrale par rapport à la méthode de Welch standard.

### 2.4. Échelle Décibels (dB) inopérante sur le spectrogramme temporel
- **Fichiers :** `audio/index.html` (L434-440), `audio/main.js` (L1484-1527, L1924-1955)
- **Cause :** Dans l'onglet sauvegardé, le sélecteur « Échelle : Linéaire / Décibels (dB) » reste visible en mode « Temporelle », mais ni `updateFourierChartsAxisScale()` ni `onFourierReplotButtonClick()` ne convertissent `savTemporalFourierChart` (ni sa `colorAxis` ni son tooltip) en dB.

### 2.5. Changement de fréquence d'échantillonnage sans mise à jour ni avertissement sur le spectre
- **Fichiers :** `audio/main.js` (L498-501)
- **Cause :** Changer `#save-samplerate-select` met à jour uniquement le signal temporel (`saveDraw()`), tout en laissant affiché l'ancien spectre calculé à la fréquence précédente. D'un point de vue pédagogique (étude du repliement de spectre / Nyquist-Shannon), cela peut induire l'élève en erreur tant qu'il ne clique pas sur « Recalculer ».
- **Piste de correction :** Recalculer automatiquement le spectre (au moins en mode Normale) ou afficher un indicateur visuel clair sur le bouton « Recalculer ».

### 2.6. Troncature de l'affichage Temps Réel aux fréquences matérielles ≥ 96 kHz
- **Fichiers :** `audio/main.js` (L52-53, L1562-1572), `audio/modules/audio.js` (L62, L145-153)
- **Cause :** `analyserNode.fftSize = this.bufferSize * 2` (8192), mais `getGraph()` n'alloue que `analyserNode.frequencyBinCount` (= 4096) échantillons au lieu de `analyserNode.fftSize` (8192) que supporte `getFloatTimeDomainData()`. À 96 kHz, 4096 échantillons ne représentent que 42,6 ms ; après `stabilize()` (qui cherche dans la première moitié), il ne reste parfois que ~21 ms alors que la fenêtre temps réel attend `rtLength = 40 ms`.
- **Piste de correction :** Lire `analyserNode.fftSize` échantillons dans `getGraph()` (ou dimensionner `bufferSize` en fonction de `baseSampleRate`).

### 2.7. Incohérences dans la modale « Fichier trop long » (`#file-length-modal`)
- **Fichiers :** `audio/index.html` (L686, L692), `audio/main.js` (L576, L607, L644-722)
- **Bugs constatés :**
  1. **Seuil incohérent :** Le texte annonce une limite de **60 s**, `initialEnd` plafonne à **60 s**, mais la modale se déclenche dès **30 s** (`_rawData.duration > 30`).
  2. **Limite de 60 s non vérifiée en saisie manuelle :** Le glisser-déposer sur l'aperçu bloque `end - start <= 60`, mais taper manuellement `0` et `300` dans `#start-length-input` / `#end-length-input` contourne la limite et peut faire geler Highcharts.
  3. **Borne négative possible :** Si `end = 0`, `#start-length-input` se corrige à `-0.001`.
  4. **Pré-écoute non arrêtée sur « Annuler » ou `Échap` :** `stopPreviewIfPlaying` n'est attaché qu'à `.delete` et `.modal-background` (L682-683), pas au bouton « Annuler » (`.modal-close-button`) ni à la fermeture via `ModalManager` (`Escape`).
  5. **Crash possible sur `previewAudioSource.start()` (L665) :** Si `start`/`end` sont `NaN`, négatifs ou `end <= start`, une `RangeError` non interceptée est levée.
  6. **Débordement CSS :** `style="height: 80px; width: 100%;"` (attribut collé sans espace après `class="mb-4"`) entre en conflit avec `filePreviewOptions.chart.height = 130` (L1423).

### 2.8. Autres erreurs de logique et cas limites
- **`PhyAudio.stop()` sans garde (`audio/modules/audio.js:186-189`) :** Lève une erreur si `this.playbackSource` est indéfini ou déjà arrêté.
- **Double lecture audio simultanée (`audio/modules/audio.js:171-184`) :** Lancer `play()` sans arrêter un éventuel `playbackSource` en cours superpose les deux sons et corrompt l'état des boutons Play/Stop.
- **Désynchronisation du gain en Temps Réel (`audio/modules/audio.js:60, 155-158`) :** Revenir sur Temps Réel après Acquisition recrée un `gainNode` à `1.0` sans réappliquer la valeur du slider `#amplification-slider`. De plus, `setGain()` ne vérifie pas si `this.gainNode` existe.
- **Condition de fin d'enregistrement imprécise (`audio/modules/audio.js:85`) :** `this.data.length * bufferLength > ...` suppose que tous les chunks ont la même taille ; il faudrait cumuler un compteur `this.totalSamples` et utiliser `>=`.
- **Crash potentiel dans `ProcessorNode.process()` (`audio/modules/processor-node.js:67`) :** `outputs[0][0].set(inputs[0][0])` suppose que `outputs[0]?.[0]` existe alors que `processorNode` n'est connecté à aucune destination.
- **Crash potentiel dans `onFourierReplotButtonClick()` (`audio/main.js:1949`) :** Si `chunks.length === 0`, `chunks[0].step` lève une `TypeError`.
- **Crash potentiel en mode Temps Réel → Sauvegarde avant la 1re FFT (`audio/main.js:366-378, 1681`) :** Si l'utilisateur clique sur Pause puis sauvegarde avant le 1er calcul FFT, `rtFourierData` est `undefined` et `saveDraw()` plante sur `fLinearData.step`.
- **Temps Réel exporté ≠ affiché :** En Temps Réel, `rtWaveData` contient ~85 ms brutes alors que le graphe affiche 40 ms stabilisées ; l'export « Tout » ou « La partie à l'écran » ne correspond pas exactement à la courbe figée à l'écran.
- **Double boucle `requestAnimationFrame(draw)` (`audio/main.js:237-288`) :** Un double-clic rapide sur « Mode simple » / « Mode complet » pendant l'attente de `await audioInit()` peut lancer deux boucles `draw()` concurrentes.
- **Bug d'arrondi dans `formatDate()` (`audio/main.js:1241-1269`) :** Pour `_t = 59996 ms` retourne `"60,00 s"` au lieu de `"01:00"` ; pour `_t = 119996 ms` retourne `"01:60"` au lieu de `"02:00"`.
- **Variable globale inexistante dans `LinearData.getData()` (`audio/modules/audio.js:424`) :** Référence `typeof baseSampleRate !== 'undefined'` alors que `baseSampleRate` est une variable locale de `audio/main.js` (jamais globale en ES Module).

---

## 3. Performance, UI et accessibilité

- **Reflow Highcharts à 60 FPS en onglet Acquisition (`audio/main.js:1604-1607`) :** `recordDraw()` appelle `recWaveChart.reflow()` et `recFourierChart.reflow()` à chaque frame de `requestAnimationFrame` (60 fois/seconde), générant une charge CPU inutile et des recalculs de layout permanents. Le `reflow()` ne devrait être appelé qu'à l'ouverture de l'onglet ou au `resize` de la fenêtre.
- **Micro maintenu ouvert en permanence :** Sur l'onglet Acquisition → Fichier, sur les onglets sauvegardés, ou même à l'arrêt, le `MediaStream` micro reste actif (voyant micro allumé + `AudioWorklet` en cours d'exécution). `audio.close()` n'est jamais appelé sur `pagehide`/`beforeunload`.
- **Boutons onglets `Normale` / `Temporelle` désynchronisés (`audio/main.js:1655-1692`) :** `saveDraw()` ne synchronise pas la classe `is-active` entre `#regular-fourier-button` et `#temporal-fourier-button` quand on change d'onglet sauvegardé.
- **Champs numériques sans `step="any"` (`audio/index.html:541, 552, 652, 655, 699, 710`) :** Les inputs de bornes temporelles reçoivent des valeurs `.toFixed(3)` mais n'ont pas d'attribut `step`, les rendant invalides au sens HTML5.
- **Balises `<header class="button">` (`audio/index.html:254, 262`) :** `#pause-button` et `#rt-save-to-tab-button` devraient être des `<button type="button">` pour la navigation clavier et l'accessibilité.
- **Textes / libellés confusants ou fautes :**
  - Bouton d'import fichier libellé **« Télécharger »** (`audio/index.html:334`) au lieu de **« Importer »** / **« Ouvrir un fichier »**.
  - **« Fréquence d'échantillonage »** (manque un `n`, `audio/index.html:298, 416`).
  - **« Ecouter »** sans accent dans `audio/main.js` (L635, 651, 671, 679) vs **« Écouter »** dans le HTML.
  - `<title>Phyweb Audio</title>` vs `PhyWeb Tracker` (casse du `W`).
  - Code mort : `remainingTime` avec unités mélangées (`audio/main.js:1614`), `TODO` non résolu sur `noUiSlider` pips (`L879`), `audio/lib/audio-icon.svg` et `audio/lib/favicon/audio-icon.svg` inutilisés.

---

## 4. Intégration dans PhyWeb

### 4.1. Duplication d'une ancienne version de Highcharts (`audio/lib/highcharts_old/`)
- `grapher/` utilise la version centralisée `../common/Highcharts/` (qui contient également `modules/heatmap.js` et `modules/boost.js`).
- `audio/index.html` (L18-20) charge sa propre ancienne copie dans `audio/lib/highcharts_old/`.
- **Recommandation :** Migrer `/audio` vers `../common/Highcharts/` (en vérifiant la compatibilité des appels `chart.zoom(...)` et du module `heatmap`) afin de supprimer `audio/lib/highcharts_old/` et réduire le poids de l'application.

### 4.2. Détection de données non sauvegardées (`NavigationManager`)
- **Fichier :** `audio/main.js` (L152) : `const hasAudioData = () => tabManager.tabs.length > 2;`
- **Problème :** Un enregistrement présent dans l'onglet **Acquisition** (`recWaveData`), mais pas encore copié dans un onglet sauvegardé, n'est **pas protégé** contre une perte accidentelle lors d'un clic sur Accueil / Grapher / Tracker / Nouvelle session ou la fermeture Electron.
- **Recommandation :** Inclure `Boolean(recWaveData)` dans `hasAudioData()`.

### 4.3. Transfert vers Grapher (`ExchangeManager` & `.pw`)
- Le transfert (`ExchangeManager.sendToGrapher`, `exportToPW`, `restorePWState`) fonctionne bien dans l'ensemble : les symboles `Temps`, `Amplitude`, `Fréquence` et `AmplitudeSpectrale` passent `SymbolValidator` dans Grapher, et `Temps`/`Amplitude` sont bien configurés en X/Y.
- **Point critique de volume :** Un signal de 10 s à 48 kHz génère **480 000 points** (et jusqu'à 2,88 M points pour 60 s), soit plusieurs dizaines de Mo de JSON `.pw`. L'ouverture dans Grapher (Handsontable + Highcharts) peut geler ou faire crasher l'onglet.
- **Recommandation :** Afficher dans les modales « Envoyer vers Grapher » et « Télécharger » le nombre de points qui seront exportés, et avertir (ou proposer un sous-échantillonnage) au-delà d'un seuil raisonnable (ex. 20 000–50 000 points).
- **Détail CSV :** Le libellé de `#csv-unit-format-select` mentionne `ex: t (s), A (u.a.)` alors que les colonnes exportées sont `Temps (s)` et `Amplitude (u.a.)`.

### 4.4. Raccourcis clavier (`setupGlobalShortcuts`) et cohérence avec `common.js`
- `onEscape` dans `audio/main.js` (L25-32) est du code mort car `common/common.js:242-245` intercepte déjà `Escape` quand une modale est active (via `ModalManager`).
- Les raccourcis `Alt+1` / `Alt+2` (navigation entre onglets, supportés par `setupGlobalShortcuts`) et `Espace` (Pause/Play) gagneraient à être branchés pour la cohérence avec les autres applications.

### 4.5. Intégration Electron et licences
- **Electron (`main.js`, `preload.js`) :** Les boutons de fenêtre, `is-electron`, l'IPC `openGrapherWindow` et le filtre `will-download` pour `.wav` sont bien intégrés. Pour le futur packaging macOS/Linux (noté dans `TODO.md`), prévoir la gestion explicite des permissions micro côté Electron (`setPermissionRequestHandler` / `askForMediaAccess('microphone')` sur macOS) et appeler `audio.close()` sur `pagehide`.
- **Licences (`common/licenses.json`) :** La bibliothèque FFT **Project Nayuki** (MIT, dans `audio/modules/fourier.js`) n'est pas listée dans `common/licenses.json`.

---

## 5. Plan de correction priorisé

| Priorité | Action | Fichiers concernés |
|---|---|---|
| **P0** | Permettre l'import de fichiers audio sans accès microphone | `audio/main.js`, `audio/modules/audio.js` |
| **P0** | Cloner `rtWaveData` / `rtFourierData` lors de la sauvegarde d'un onglet | `audio/main.js` |
| **P0** | Corriger l'export WAV (écriture directe Int16 sans `createBuffer`, formule PCM, éviter calcul FFT inutile) | `audio/main.js`, `audio/modules/audio.js` |
| **P0** | Borner `startIndex`/`stopIndex` (`>= 0`) dans `computeFourier` et les exports | `audio/main.js` |
| **P1** | Corriger le switch d'onglet sur import fichier (`tabManager.onTabClicked(1)`), supprimer le double `Enter` des modales, corriger l'arrêt rapide (`data.length === 0`) et la pré-écoute sur Annuler/Échap | `audio/main.js`, `audio/modules/audio.js` |
| **P1** | Supprimer le `reflow()` à 60 FPS dans `recordDraw()` et libérer le micro quand inutilisé | `audio/main.js`, `audio/modules/audio.js` |
| **P1** | Corriger `hasAudioData()` pour protéger aussi `recWaveData`, et avertir sur les gros exports vers Grapher | `audio/main.js` |
| **P2** | Corriger les bugs DSP (DC/Nyquist, fenêtrage `< 256` points, échelle dB sur spectrogramme, lecture `fftSize` à 96 kHz, `formatDate`) | `audio/modules/fourier.js`, `audio/main.js`, `audio/modules/audio.js` |
| **P2** | Aligner `#file-length-modal` (seuil 60 s + validation saisie manuelle + hauteur conteneur), corriger les libellés/HTML (`step="any"`, `<button>`, « Importer ») | `audio/index.html`, `audio/main.js` |
| **P3** | Migrer `audio/lib/highcharts_old/` vers `common/Highcharts/`, supprimer les SVG orphelins, ajouter Project Nayuki dans `common/licenses.json` | `audio/index.html`, `audio/lib/`, `common/licenses.json` |
