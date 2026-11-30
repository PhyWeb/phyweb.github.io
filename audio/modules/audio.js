class PhyAudio{
  constructor(_bufferSize){
    this.audioCtx;
    this.mediaStream;
    this.micNode;
    this.processorNode;
    this.analyserNode;

    this.data = [];
    this.recordedSamples = 0;

    this.recording = false;

    this.bufferSize = _bufferSize;

    this.gain = 1;
    this.playbackSource = null;

    this.isModuleLoaded = false;
  }

  /*----------------------------------------------------------------------------------------------
  --------------------------------------RT & REC FUNCTIONS----------------------------------------
  ----------------------------------------------------------------------------------------------*/
  stopMediaStream = () => {
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach(track => track.stop());
      this.mediaStream = null;
    }
  };

  ensureAudioContext = () => {
    this.stopMediaStream();
    this.analyserNode = null;
    this.processorNode = null;

    if (!this.audioCtx || this.audioCtx.state === 'closed') {
      this.audioCtx = new AudioContext();
    }

    if (this.audioCtx.state === 'suspended' && typeof this.audioCtx.resume === 'function') {
      this.audioCtx.resume();
    }

    return true;
  };

  startAudio = async (_mode) => {
    this.stopMediaStream();

    // Création du contexte audio
    if(this.audioCtx){
      this.audioCtx.close();
    }
    this.audioCtx = new AudioContext();

    // Chargement du module audio worklet pour l'enregistrement
    if (_mode === "REC") {
      await this.audioCtx.audioWorklet.addModule(new URL('./processor-node.js', import.meta.url));
    }
    
    let success = false;
    if(_mode === "RT"){
      success = await this.loadRT();
    }
    if(_mode === "REC"){
      success = await this.loadREC();
    }

    if(success){
      this.audioCtx.resume();
    }
    return success;
  };

  loadRT = async () => {
    try {
      this.mediaStream = await navigator.mediaDevices.getUserMedia({audio: true});
      this.micNode = this.audioCtx.createMediaStreamSource(this.mediaStream);
      this.gainNode = this.audioCtx.createGain();
      if (this.gain !== undefined && this.gainNode.gain && typeof this.gainNode.gain.setValueAtTime === 'function') {
        this.gainNode.gain.setValueAtTime(this.gain, this.audioCtx.currentTime || 0);
      }
      this.analyserNode = this.audioCtx.createAnalyser();
      this.analyserNode.fftSize = this.bufferSize * 2;

      this.micNode.connect(this.gainNode).connect(this.analyserNode);

      return true;  
    } catch (error) {
      console.error("Accès micro refusé (RT):", error);
      return false;
    }
  }

  loadREC = async () => {
    try {
      this.mediaStream = await navigator.mediaDevices.getUserMedia({audio: true});
      this.micNode = this.audioCtx.createMediaStreamSource(this.mediaStream);
      this.processorNode = new AudioWorkletNode(this.audioCtx, 'processor-node');

      this.processorNode.port.onmessage = (e) => {
        if (e.data.eventType === 'data') {
          if(this.recording){
            let bufferLength = e.data.audioBuffer.length;

            this.data.push(convertFloat32ToInt16(e.data.audioBuffer));
            this.recordedSamples += bufferLength;
            if(this.recordedSamples >= Math.round(this.recordLength * this.audioCtx.sampleRate)){
              this.availableData = true;
              this.recording = false;
            }
          }
        }
        if (e.data.eventType === 'stop') {
          if (this.recording) {
            this.recording = false;
            if (this.data.length > 0) {
              this.availableData = true;
            } else {
              this.availableData = false;
              this.recordingCancelled = true;
            }
          }
        }
      };

      this.micNode.connect(this.processorNode);
      return true;
    } catch (error) {
      console.error("Accès micro refusé (REC):", error);
      return false;
    }
  };

  isDataAvailable = () =>{
    if(this.availableData == true && this.data.length > 0){
      return true;
    }
    return false;
  }

  consumeRecordingCancelled = () => {
    if (this.recordingCancelled) {
      this.recordingCancelled = false;
      return true;
    }
    return false;
  }

  getRecord = () => {
    let totalLength = this.data.reduce((acc, chunk) => acc + chunk.length, 0);
    let a = new Int16Array(totalLength);
    let offset = 0;
    for (let i = 0; i < this.data.length; i++) {
      a.set(this.data[i], offset);
      offset += this.data[i].length;
    }
    this.availableData = false;
    this.delay = -1;
    return a.slice(0, Math.round(this.recordLength * this.audioCtx.sampleRate));
  }

  startRecording = (_length) =>{
    this.startTime = performance.now();
    this.data.length = 0;
    this.recordedSamples = 0;
    this.availableData = false;
    this.recordingCancelled = false;
    this.recording = true;
    this.recordLength = _length;
  }

  stopRecording = () => {
    this.recordLength = (performance.now() - this.startTime) / 1000;
    if (this.processorNode) {
      this.processorNode.port.postMessage({ eventType: 'flush' });
    } else if (this.recording) {
      this.recording = false;
      if (this.data.length > 0) {
        this.availableData = true;
      } else {
        this.availableData = false;
        this.recordingCancelled = true;
      }
    }
  }

  getSampleRate = () => {
    return this.audioCtx.sampleRate;
  }

  getGraph = () => {
    if(this.analyserNode){
      const sampleCount = this.analyserNode.fftSize || this.analyserNode.frequencyBinCount;
      let graphDataArray = new Float32Array(sampleCount);
      this.analyserNode.getFloatTimeDomainData(graphDataArray);
      return convertFloat32ToInt16(graphDataArray);
    } else {
      return [];
    }
  }

  setGain = (_gain) => {
    const parsedGain = parseFloat(_gain);
    this.gain = Number.isFinite(parsedGain) ? parsedGain : 1;
    if (this.gainNode && this.gainNode.gain && this.audioCtx) {
      this.gainNode.gain.setValueAtTime(this.gain, this.audioCtx.currentTime || 0);
    }
  }

  close = ()=>{
    this.stop();
    this.stopMediaStream();
    if(this.audioCtx){
      this.audioCtx.close();
    }
    this.isModuleLoaded = undefined;
  }

  /*----------------------------------------------------------------------------------------------
  --------------------------------------PLAYBACK FUNCTIONS----------------------------------------
  ----------------------------------------------------------------------------------------------*/
  play = (channelData) => {
    // Arrête proprement une éventuelle lecture précédente sans déclencher son callback onended
    if (this.playbackSource) {
      this.playbackSource.onended = null;
      this.stop();
    }

    let soundBuffer = this.arrayToAudioBuffer(channelData);

    this.playbackSource = this.audioCtx.createBufferSource();

    // Affectation du tampon audio à la source
    this.playbackSource.buffer = soundBuffer;

    // Connexion de la source vers la sortie audio
    this.playbackSource.connect(this.audioCtx.destination);

    // Démarrage de la lecture
    this.playbackSource.start();
  }

  stop = () =>{
    if (!this.playbackSource) return;
    const source = this.playbackSource;
    this.playbackSource = null;
    try {
      source.stop();
    } catch (_) {
      // Déjà arrêté ou non démarré
    }
  }

  /*----------------------------------------------------------------------------------------------
  ----------------------------------------DECODE FUNCTION-----------------------------------------
  ----------------------------------------------------------------------------------------------*/
  decode = (_data, _callback, _errorCallback) => {
    this.audioCtx.decodeAudioData(_data).then(function(decodedData) {
      _callback(decodedData);
    }).catch(function(err) {
      if (typeof _errorCallback === 'function') {
        _errorCallback(err);
      } else {
        console.error("Erreur de décodage audio:", err);
      }
    });
  }

  /*----------------------------------------------------------------------------------------------
  ---------------------------------------UTILITY FUNCTIONS----------------------------------------
  ----------------------------------------------------------------------------------------------*/
  // Conversion d'un tableau en AudioBuffer (mono-canal)
  arrayToAudioBuffer = (_array, _sr = this.audioCtx.sampleRate) => {
    // Création du tampon mono-canal
    let soundBuffer = this.audioCtx.createBuffer(1, _array.length, _sr);
    // Données du canal audio
    let channelBuffer = soundBuffer.getChannelData(0);

    for (let i = 0, l = _array.length; i < l; i++) {
      let s = Math.max(-32768, Math.min(32767, _array[i])); // Conversion Int16 vers Float32
      channelBuffer[i] = s < 0 ? s / 32768 : s / 32767;
    }
    return soundBuffer;
  }

  // Génération d'un fichier WAV (PCM 16 bits mono) directement depuis les échantillons Int16
  // Sans passer par AudioContext.createBuffer (évite les limites de sampleRate du navigateur et la double conversion)
  generateWavFile = (_data, _sr) => {
    const len = _data ? _data.length : 0;
    const sampleRate = Math.max(1, Math.round(_sr || (this.audioCtx ? this.audioCtx.sampleRate : 44100)));
    const numOfChan = 1;
    const dataLength = len * numOfChan * 2;
    const length = dataLength + 44;
    const buffer = new ArrayBuffer(length);
    const view = new DataView(buffer);
    let pos = 0;

    function setUint16(data) {
      view.setUint16(pos, data, true);
      pos += 2;
    }

    function setUint32(data) {
      view.setUint32(pos, data, true);
      pos += 4;
    }

    // Écriture de l'en-tête WAVE
    setUint32(0x46464952);                         // "RIFF"
    setUint32(length - 8);                         // Longueur du fichier - 8
    setUint32(0x45564157);                         // "WAVE"

    setUint32(0x20746d66);                         // "fmt " chunk
    setUint32(16);                                 // length = 16
    setUint16(1);                                  // PCM (uncompressed)
    setUint16(numOfChan);
    setUint32(sampleRate);
    setUint32(sampleRate * 2 * numOfChan);         // avg. bytes/sec
    setUint16(numOfChan * 2);                      // block-align
    setUint16(16);                                 // Échantillons 16 bits

    setUint32(0x61746164);                         // "data" - chunk
    setUint32(dataLength);                         // chunk length

    for (let i = 0; i < len; i++) {
      const s = Math.round(Math.max(-32768, Math.min(32767, _data[i] || 0)));
      view.setInt16(pos, s, true);
      pos += 2;
    }

    return buffer;
  }

  // Encodage au format WAVE (en-tête et données PCM) depuis un AudioBuffer Float32
  bufferToWave = (abuffer, len) => {
    let numOfChan = abuffer.numberOfChannels,
    length = len * numOfChan * 2 + 44,
    buffer = new ArrayBuffer(length),
    view = new DataView(buffer),
    channels = [], i, sample,
    offset = 0,
    pos = 0;

    // Écriture de l'en-tête WAVE
    setUint32(0x46464952);                         // "RIFF"
    setUint32(length - 8);                         // Longueur du fichier - 8
    setUint32(0x45564157);                         // "WAVE"

    setUint32(0x20746d66);                         // "fmt " chunk
    setUint32(16);                                 // length = 16
    setUint16(1);                                  // PCM (uncompressed)
    setUint16(numOfChan);
    setUint32(abuffer.sampleRate);
    setUint32(abuffer.sampleRate * 2 * numOfChan); // avg. bytes/sec
    setUint16(numOfChan * 2);                      // block-align
    setUint16(16);                                 // Échantillons 16 bits

    setUint32(0x61746164);                         // "data" - chunk
    setUint32(length - pos - 4);                   // chunk length

    // Écriture des données entrelacées
    for(i = 0; i < abuffer.numberOfChannels; i++)
      channels.push(abuffer.getChannelData(i));

    while(pos < length) {
      for(i = 0; i < numOfChan; i++) {             // Entrelacement des canaux
        sample = Math.max(-1, Math.min(1, channels[i][offset])); // Saturation dans [-1, 1]
        sample = Math.round(sample < 0 ? sample * 32768 : sample * 32767); // Conversion vers entier 16 bits signé
        view.setInt16(pos, sample, true);          // Écriture de l'échantillon 16 bits
        pos += 2;
      }
      offset++                                     // Échantillon suivant
    }

    // Renvoi du tampon binaire
    return buffer;

    function setUint16(data) {
      view.setUint16(pos, data, true);
      pos += 2;
    }

    function setUint32(data) {
      view.setUint32(pos, data, true);
      pos += 4;
    }
  }
}

/*----------------------------------------------------------------------------------------------
-------------------------------------TYPED ARRAY CONVERTERS-------------------------------------
----------------------------------------------------------------------------------------------*/
function convertFloat32ToInt16(buffer, l, _start = 0) {
  if (!buffer || buffer.length === 0) {
    return new Int16Array(0);
  }
  const startOffset = Math.max(0, _start);
  const targetLen = (l !== undefined) ? Math.max(0, l) : Math.max(0, buffer.length - startOffset);
  if (targetLen <= 0) {
    return new Int16Array(0);
  }

  const buf = new Int16Array(targetLen);
  const count = Math.min(targetLen, Math.max(0, buffer.length - startOffset));
  let s;

  for (let i = 0; i < count; i++) {
    s = Math.max(-1, Math.min(1, buffer[i + startOffset]));
    buf[i] = s < 0 ? s * 32768 : s * 32767;
  }
  return buf;
}

function convertInt16ToFloat32(buffer) {
  if (!buffer || buffer.length === 0) {
    return new Float32Array(0);
  }
  let l = buffer.length;
  const buf = new Float32Array(l);
  let s;

  while (l--) {
    s = Math.max(-32768, Math.min(32767, buffer[l]));
    buf[l] = s < 0 ? s / 32768 : s / 32767;
  }
  return buf;
}

/*----------------------------------------------------------------------------------------------
-------------------------------------AUDIO RESAMPLING-------------------------------------------
----------------------------------------------------------------------------------------------*/
/**
 * Rééchantillonne des données audio par interpolation linéaire (upsampling / sous-échantillonnage de lecture).
 * Utilisé pour adapter la fréquence d'échantillonnage d'un enregistrement ou d'une sauvegarde
 * à la fréquence native (baseSampleRate) de l'AudioContext.
 *
 * @param {ArrayLike<number>} data - Données audio sources
 * @param {number} factor - Facteur de sur-échantillonnage (baseSampleRate / targetSampleRate)
 * @returns {Float32Array|ArrayLike<number>} Données rééchantillonnées
 */
function resampleLinear(data, factor) {
  if (!data || data.length === 0) {
    return new Float32Array(0);
  }
  if (!factor || factor <= 1) {
    return data;
  }

  const len = data.length;
  const isInt = Math.abs(factor - Math.round(factor)) < 1e-6;

  if (isInt) {
    const f = Math.round(factor);
    const prepData = new Float32Array(len * f);
    for (let i = 0; i < len; i++) {
      const current = data[i];
      const next = (i + 1 < len) ? data[i + 1] : current;
      const step = (next - current) / f;
      const baseIdx = i * f;
      prepData[baseIdx] = current;
      for (let j = 1; j < f; j++) {
        prepData[baseIdx + j] = current + step * j;
      }
    }
    return prepData;
  } else {
    const targetLength = Math.round(len * factor);
    const prepData = new Float32Array(targetLength);
    for (let k = 0; k < targetLength; k++) {
      const t = k / factor;
      const i = Math.floor(t);
      const alpha = t - i;
      if (i + 1 < len) {
        prepData[k] = data[i] + (data[i + 1] - data[i]) * alpha;
      } else {
        prepData[k] = data[Math.min(i, len - 1)];
      }
    }
    return prepData;
  }
}

/**
 * Objet / conteneur de données linéaires (séries temporelles audio ou spectrales).
 * Permet l'extraction sous-échantillonnée, la mesure de durée et la stabilisation du signal.
 */
class LinearData {
  constructor(_data, _step = 1) {
    this.data = _data;
    this.step = _step;
  }

  /**
   * Retourne les données éventuellement sous-échantillonnées et stabilisées.
   *
   * @param {number} _downSampling - Facteur de sous-échantillonnage temporel (défaut: 1)
   * @param {number|undefined} _length - Durée temporelle en secondes à extraire (optionnel)
   * @param {boolean} stabilize - Si true, aligne les données sur le premier pic maximal
   * @param {number|undefined} _sampleRate - Fréquence d'échantillonnage de référence pour _length (optionnel)
   * @returns {TypedArray|Array} Données sous-échantillonnées
   */
  getData(_downSampling = 1, _length = undefined, stabilize = false, _sampleRate = undefined) {
    let data;
    if (stabilize === true) {
      data = this.stabilize();
    } else {
      data = this.data;
    }
    if (!data || data.length === 0) {
      return data;
    }

    if (_length === undefined) {
      if (_downSampling <= 1) {
        return data;
      }
      const targetLength = Math.floor(data.length / _downSampling);
      const ArrayConstructor = (data.constructor && typeof data.constructor === 'function' && data.constructor !== Array)
        ? data.constructor
        : (Array.isArray(data) ? Array : Int16Array);

      const data2 = new ArrayConstructor(targetLength);
      for (let i = 0; i < targetLength; i++) {
        data2[i] = data[Math.floor(i * _downSampling)];
      }
      return data2;
    } else {
      const effectiveSampleRate = _sampleRate || (this.step && this.step !== 1 ? (1 / this.step) : 1);
      const totalSamples = Math.min(Math.round(_length * effectiveSampleRate), data.length);
      const effectiveDownSampling = _downSampling > 0 ? _downSampling : 1;
      const targetLength = Math.floor(totalSamples / effectiveDownSampling);

      const ArrayConstructor = (data.constructor && typeof data.constructor === 'function' && data.constructor !== Array)
        ? data.constructor
        : (Array.isArray(data) ? Array : Int16Array);

      const data2 = new ArrayConstructor(targetLength);
      for (let i = 0; i < targetLength; i++) {
        data2[i] = data[Math.floor(i * effectiveDownSampling)];
      }
      return data2;
    }
  }

  /**
   * Retourne une copie indépendante (deep copy du buffer) de cette instance LinearData.
   * @returns {LinearData}
   */
  clone() {
    if (!this.data) {
      return new LinearData(this.data, this.step);
    }
    const clonedData = typeof this.data.slice === 'function'
      ? this.data.slice()
      : Array.from(this.data);
    return new LinearData(clonedData, this.step);
  }

  /**
   * Retourne la durée totale du signal en secondes.
   * @returns {number}
   */
  getDuration() {
    return this.data ? this.data.length * this.step : 0;
  }

  /**
   * Stabilise le signal par déclenchement type oscilloscope (Trigger à front montant avec hystérésis / Schmitt trigger).
   * Aligne la tranche sur le premier passage par zéro montant après armement sous un seuil négatif.
   * @returns {TypedArray|Array}
   */
  stabilize() {
    if (!this.data || this.data.length === 0) {
      return this.data;
    }

    const searchLimit = Math.floor(this.data.length / 2);
    let maxAmp = 0;
    let maxIndex = 0;

    for (let i = 0; i < searchLimit; i++) {
      if (this.data[i] > maxAmp) {
        maxAmp = this.data[i];
        maxIndex = i;
      }
    }

    // En dessous d'un seuil minimal (silence / bruit de fond), pas de trigger
    if (maxAmp < 150) {
      return this.data;
    }

    // Seuil d'hystérésis négatif (15% de l'amplitude max) pour éviter les faux déclenchements sur le bruit ou les harmoniques hautes
    const armThreshold = -Math.max(100, maxAmp * 0.15);
    let armed = false;

    for (let i = 1; i < searchLimit; i++) {
      if (!armed) {
        if (this.data[i] < armThreshold) {
          armed = true;
        }
      } else {
        // Déclenchement au passage par zéro sur front montant
        if (this.data[i - 1] <= 0 && this.data[i] > 0) {
          return this.data.subarray ? this.data.subarray(i) : this.data.slice(i);
        }
      }
    }

    // Repli sur le pic maximal en l'absence de passage par zéro franc
    return this.data.subarray ? this.data.subarray(maxIndex) : this.data.slice(maxIndex);
  }
}

/**
 * Convertit un intervalle temporel [startTime, endTime] en indices d'échantillons
 * strictement bornés dans [0, totalLength], évitant les indices négatifs sur slice/subarray.
 *
 * @param {number|undefined} startTime - Début en secondes
 * @param {number|undefined} endTime - Fin en secondes
 * @param {number} sampleRate - Fréquence d'échantillonnage (Hz)
 * @param {number} totalLength - Nombre total d'échantillons disponibles
 * @param {'round'|'floor'} [rounding='round'] - Mode d'arrondi
 * @returns {{ startIndex: number, stopIndex: number, clampedStartTime: number, clampedEndTime: number }}
 */
function clampSampleRange(startTime, endTime, sampleRate, totalLength, rounding = 'round') {
  const len = Math.max(0, totalLength || 0);
  if (len === 0 || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    return { startIndex: 0, stopIndex: 0, clampedStartTime: 0, clampedEndTime: 0 };
  }
  const roundFn = rounding === 'floor' ? Math.floor : Math.round;
  const safeStart = Number.isFinite(startTime) ? Math.max(0, startTime) : 0;
  const safeEnd = Number.isFinite(endTime) ? Math.max(safeStart, endTime) : len / sampleRate;

  const startIndex = Math.max(0, Math.min(len, roundFn(safeStart * sampleRate)));
  const stopIndex = Math.max(startIndex, Math.min(len, roundFn(safeEnd * sampleRate)));

  return {
    startIndex,
    stopIndex,
    clampedStartTime: startIndex / sampleRate,
    clampedEndTime: stopIndex / sampleRate
  };
}

/**
 * Formate une durée en millisecondes pour l'affichage ("SS,CC s" sous 1 min, "MM:SS" à partir d'1 min).
 * @param {number} _t - Durée en millisecondes
 * @returns {string}
 */
function formatAudioDuration(_t) {
  const safeMs = Number.isFinite(_t) ? Math.max(0, _t) : 0;
  const totalCsec = Math.round(safeMs / 10);
  const min = Math.floor(totalCsec / 6000);
  const sec = Math.floor((totalCsec % 6000) / 100);
  const csec = totalCsec % 100;

  const pad = (n) => (n < 10 ? "0" + n : String(n));

  if (totalCsec < 6000) {
    return `${pad(sec)},${pad(csec)} s`;
  }
  return `${pad(min)}:${pad(sec)}`;
}

export { PhyAudio, convertFloat32ToInt16, convertInt16ToFloat32, resampleLinear, LinearData, clampSampleRange, formatAudioDuration };
