import {alertModal, showToast} from "../../common/common.js"
import * as MP4Box from "../../common/mp4box/mp4box.all.2.1.2.js";
import { WebDemuxer } from "../../common/web-demuxer/web-demuxer.js";

const $ = document.querySelector.bind(document);

const COMMON_VIDEO_CODECS = [
  { label: "H.264", codecs: ["avc1.42E01E", "avc1.64001F"] },
  { label: "H.265", codecs: ["hvc1.1.6.L93.B0", "hev1.1.6.L93.B0"] },
  { label: "VP9", codecs: ["vp09.00.10.08"] },
  { label: "AV1", codecs: ["av01.0.04M.08"] }
];

export async function getSupportedVideoCodecs(decoderClass = (typeof VideoDecoder !== "undefined" ? VideoDecoder : null)) {
  if (!decoderClass || typeof decoderClass.isConfigSupported !== "function") {
    return [];
  }
  const results = await Promise.all(
    COMMON_VIDEO_CODECS.map(async ({ label, codecs }) => {
      for (const codec of codecs) {
        try {
          const res = await decoderClass.isConfigSupported({ codec });
          if (res && res.supported) {
            return label;
          }
        } catch (_) {
          // Ignore unsupported / invalid codec probe errors
        }
      }
      return null;
    })
  );
  return results.filter(Boolean);
}

function isHevcCodec(codec) {
  return typeof codec === "string" && /^(hvc1|hev1|hevc|h265)/i.test(codec.trim());
}

export async function formatUnsupportedCodecMessage(
  codec,
  decoderClass,
  { isElectron = (typeof window !== "undefined" && Boolean(window.electronAPI)) } = {}
) {
  if (isHevcCodec(codec)) {
    if (isElectron) {
      return `Codec vidéo H.265 non supporté par cet appareil (${codec}). Convertissez la vidéo en H.264 (sur iPhone : Réglages > Appareil photo > Formats > Le plus compatible).`;
    }
    return `Codec vidéo H.265 non supporté par votre navigateur (${codec}). Utilisez Chrome, Edge, Safari ou l'application PhyWeb, ou convertissez la vidéo en H.264 (sur iPhone : Réglages > Appareil photo > Formats > Le plus compatible).`;
  }

  const supported = await getSupportedVideoCodecs(decoderClass);
  const prefix = codec
    ? `Codec vidéo non supporté par votre navigateur (${codec}).`
    : "Codec vidéo non supporté par votre navigateur.";
  if (supported.length > 0) {
    return `${prefix} Veuillez le convertir dans un codec supporté (${supported.join(", ")}).`;
  }
  return `${prefix} Veuillez le convertir en H.264 (format le plus compatible).`;
}

export default class EXTRACTOR {
  constructor() {
    this.checkSizeInfoReady = false;
    this.demuxerType = null;
    this.mp4boxfile = null;
    this.demuxer = null;
    this.height = null;
    this.width = null;
    this.nbSamples = null;
    this.duration = null;
    this.size = 0;
    this.sizeThreshold = 512;
    this._listenersAttached = false;
    this._finishTriggered = false;
    this.keyFrameFound = false;
    this._pendingBitmapsCount = 0;
    this._canvasPool = [];
    this._chunkQueue = [];
    this._isProcessingQueue = false;
    this._isCanceled = false;
    this._allSamplesReceived = false;
    this._receivedSamplesCount = 0;
    this._pendingDrainResolve = null;
    this.decodedVideo = {
      duration: null,
      width: null,
      height: null,
      frames: [],
      timestamps: []
    };
    this.decoder = null;
    this.modalManager = null;
  }

  setModalManager(modalManager) {
    this.modalManager = modalManager;
  }

  _openModal(selector) {
    const el = $(selector);
    if (!el) return;
    if (this.modalManager && typeof this.modalManager.openModal === "function") {
      this.modalManager.openModal(el);
    } else {
      el.classList?.add("is-active");
    }
  }

  _closeModal(selector) {
    const el = $(selector);
    if (!el) return;
    if (this.modalManager && typeof this.modalManager.closeModal === "function") {
      this.modalManager.closeModal(el);
    } else {
      el.classList?.remove("is-active");
    }
  }

  _closeDecoder() {
    if (this.decoder) {
      try {
        if (this.decoder.state !== "closed" && typeof this.decoder.close === "function") {
          this.decoder.close();
        }
      } catch (e) {
        console.warn("Erreur lors de la fermeture du VideoDecoder:", e);
      }
      this.decoder = null;
    }
  }

  _decrementPendingBitmaps() {
    this._pendingBitmapsCount = Math.max(0, this._pendingBitmapsCount - 1);
    if (this._pendingDrainResolve && this._pendingBitmapsCount <= 15) {
      const resolve = this._pendingDrainResolve;
      this._pendingDrainResolve = null;
      resolve();
    }
  }

  _acquireCanvas(width, height) {
    if (!this._canvasPool) {
      this._canvasPool = [];
    }
    let item = this._canvasPool.pop();
    if (!item) {
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext("2d", { alpha: false });
      item = { canvas, ctx };
    }
    return item;
  }

  _releaseCanvas(item) {
    if (this._canvasPool && item) {
      this._canvasPool.push(item);
    }
  }

  _clearCanvasPool() {
    if (this._canvasPool) {
      this._canvasPool.length = 0;
    }
  }

  cancelPendingAnalysis() {
    this.abortFlag = true;
    this._closeDecoder();
    this._chunkQueue = [];
    if (this.demuxer) {
      try { this.demuxer.destroy(); } catch (e) {}
      this.demuxer = null;
    }
    if (this.mp4boxfile) {
      try { this.mp4boxfile.flush(); } catch (e) {}
      this.mp4boxfile = null;
    }
  }

  triggerFinish = async (wasCanceled = false) => {
    if (wasCanceled) {
      this._isCanceled = true;
    }
    if (this._finishTriggered) return;
    this._finishTriggered = true;

    if (this._pendingDrainResolve) {
      const resolve = this._pendingDrainResolve;
      this._pendingDrainResolve = null;
      resolve();
    }
    this._chunkQueue = [];

    if (wasCanceled) {
      this._closeDecoder();
    } else {
      try {
        if (this.decoder && this.decoder.state === "configured") {
          await this.decoder.flush();
        }
      } catch (e) {
        console.warn("Decoder flush warning:", e);
      }
      this._closeDecoder();
    }

    if (this.mp4boxfile) {
      try { this.mp4boxfile.flush(); } catch (e) {}
    }
    if (this.demuxer) {
      try { this.demuxer.destroy(); this.demuxer = null; } catch (e) {}
    }

    const checkAndFinish = () => {
      if (this._pendingBitmapsCount <= 0 || wasCanceled || this._isCanceled) {
        if ($('#extract-loading-modal')) $('#extract-loading-modal').remove();

        this._closeDecoder();

        if (wasCanceled || this._isCanceled) {
          this._clearCanvasPool();
          if (this.decodedVideo && this.decodedVideo.frames) {
            for (const frameImg of this.decodedVideo.frames) {
              if (frameImg && frameImg.src) {
                URL.revokeObjectURL(frameImg.src);
              }
            }
            this.decodedVideo.frames = [];
            this.decodedVideo.timestamps = [];
          }
          return;
        }

        this._clearCanvasPool();

        if (this.decodedVideo && this.decodedVideo.frames && this.decodedVideo.timestamps) {
          const { frames, timestamps } = this.decodedVideo;
          const maxLen = Math.max(frames.length, timestamps.length);
          if (maxLen > 0) {
            const pairs = [];
            for (let i = 0; i < maxLen; i++) {
              if (frames[i] != null && timestamps[i] !== undefined) {
                pairs.push({ frame: frames[i], timestamp: timestamps[i] });
              }
            }
            if (pairs.length > 0) {
              pairs.sort((a, b) => a.timestamp - b.timestamp);
              const firstTimestamp = pairs[0].timestamp;
              frames.length = pairs.length;
              timestamps.length = pairs.length;
              for (let i = 0; i < pairs.length; i++) {
                frames[i] = pairs[i].frame;
                timestamps[i] = pairs[i].timestamp - firstTimestamp;
              }
            } else {
              frames.length = 0;
              timestamps.length = 0;
            }
          }
        }

        if (this.decodedVideo && this.decodedVideo.timestamps) {
          const timestamps = this.decodedVideo.timestamps;
          if (timestamps.length > 1) {
            const last = timestamps.length - 1;
            let dt = timestamps[last] - timestamps[last - 1];
            if (dt <= 0) {
              dt = (timestamps[last] - timestamps[0]) / last;
            }
            if (dt <= 0 && this.fps) {
              dt = 1 / this.fps;
            }
            if (dt <= 0) {
              dt = 1 / 30;
            }
            this.decodedVideo.duration = (timestamps[last] + dt - timestamps[0]) * 1000;
          } else if (timestamps.length === 1 && (!this.decodedVideo.duration || this.decodedVideo.duration <= 0)) {
            this.decodedVideo.duration = 1000 / (this.fps || 30);
          }
        }

        if (this.decodedVideoCB) {
          this.decodedVideoCB(this.decodedVideo);
        }
      } else {
        setTimeout(checkAndFinish, 30);
      }
    };
    checkAndFinish();
  };

  async checkSize(_file, _checksizeCB, _decodedVideoCB, _forceFilesize = false) {
    this._closeDecoder();
    this.checksizeCB = _checksizeCB;
    this.decodedVideoCB = _decodedVideoCB;
    this.forceFileSize = _forceFilesize;

    this.keyFrameFound = false;
    this.abortFlag = false;

    this.decodedVideo = {
      duration: null,
      width: null,
      height: null,
      frames: [],
      timestamps: []
    }

    let fileToLoad = _file;
    if (!fileToLoad.name) {
      fileToLoad = new File([_file], "video.mp4", { type: _file.type || "video/mp4" });
    }

    if (fileToLoad.name.match(/\.(mp4|m4v)$/i) || fileToLoad.type === 'video/mp4' || fileToLoad.type === 'video/x-m4v') {
      this.demuxerType = 'mp4box';
    } else {
      this.demuxerType = 'web-demuxer';
    }
    
    console.log("[PhyWeb] Demuxer utilisé :", this.demuxerType);

    this._closeModal("#open-modal");
    this._closeModal("#new-modal");
    
    alertModal({
      title: "Analyse de la vidéo",
      body: `<progress class="progress is-primary" id="checksize-progress" value="0" max="100"></progress>`,
      width: "42rem",
      cancel: {
        type: "danger",
        label: "Annuler",
        cb: () => {
          this.cancelPendingAnalysis();
        }
      },
      backgroundNotClickable: true,
      id:"checksize-loading-modal"
    });

    if (this.demuxerType === 'mp4box') {
      this._checkSizeMP4Box(fileToLoad);
    } else {
      this._checkSizeWebDemuxer(fileToLoad);
    }
  }

  _checkSizeMP4Box(_file) {
    let chunksize = 1024 * 1024;
    let fileSize = _file.size;
    let offset = 0;
    let isReady = false;
    this._chunkQueue = [];

    if(this.mp4boxfile) this.mp4boxfile.flush();
    this.mp4boxfile = MP4Box.createFile(true);
    this.mp4boxfile.onError = (e) => {
      console.error("MP4Box error: ", e);
      this._abortWithError("Erreur de lecture du fichier vidéo.");
    };
    this.mp4boxfile.onReady = (info) => {
      isReady = true;
      this._onReadyMP4Box(info);
    }
    this.mp4boxfile.onSamples = (track_id, ref, samples) => this.onSamples(samples);

    const handleReadError = () => {
      this._abortWithError("Erreur lors de la lecture du fichier.");
    };

    var onBlockRead = async (evt) => {
      if(this.abortFlag) return;
      if (offset >= fileSize) {
        this.mp4boxfile.flush();
        if (!isReady && !this.abortFlag) {
          this._abortWithError("Fichier vidéo invalide ou non reconnu.");
        }
        return;
      }
      if (evt.target.error == null) {
        let progressEl = $("#checksize-progress");
        if(progressEl && fileSize > 0) progressEl.value = Math.ceil(100*offset/fileSize);
        let buffer = evt.target.result;
        buffer.fileStart = offset;
        this.mp4boxfile.appendBuffer(buffer);
        offset += evt.target.result.byteLength;
      } else {
        handleReadError();
        return;
      }

      while (this._chunkQueue && this._chunkQueue.length > 1000) {
        await new Promise(r => setTimeout(r, 50));
        if (this.abortFlag) return;
      }

      readBlock(offset, chunksize, _file);
    }

    var readBlock = function(_offset, _length, _f) {
      var r = new FileReader();
      var blob = _f.slice(_offset, _length + _offset);
      r.onload = onBlockRead;
      r.onerror = handleReadError;
      r.readAsArrayBuffer(blob);
    }
    readBlock(offset, chunksize, _file);
  }

  _onReadyMP4Box(_info){
    this.info = _info;
    if($("#checksize-loading-modal")) $("#checksize-loading-modal").remove();

    const firstTrack = _info?.videoTracks?.[0];
    if (!_info || !_info.videoTracks || _info.videoTracks.length === 0 || !firstTrack || !firstTrack.video || !firstTrack.video.height || !firstTrack.video.width) {
      this._abortWithError("Aucune piste vidéo trouvée dans ce fichier.");
      return;
    }

    this.track = firstTrack;

    this.rotation = 0;
    if (this.track.matrix) {
      let angle = Math.round(Math.atan2(this.track.matrix[1], this.track.matrix[0]) * (180 / Math.PI));
      if (angle < 0) angle += 360;
      if (angle === 90 || angle === 180 || angle === 270) {
        this.rotation = angle;
      }
    }

    if (this.rotation === 90 || this.rotation === 270) {
      this.width = this.track.video.height;
      this.height = this.track.video.width;
    } else {
      this.width = this.track.video.width;
      this.height = this.track.video.height;
    }

    this.nbSamples = this.track.nb_samples || 0;
    const movieTimescale = this.track.movie_timescale || 1;
    this.duration = (this.track.movie_duration && movieTimescale > 0) ? (this.track.movie_duration / movieTimescale) : 0;
    this.fps = (this.duration > 0 && this.nbSamples > 0) ? (this.nbSamples / this.duration) : 30;

    let getDescription = (track) => {
      if (!track || !track.mdia?.minf?.stbl?.stsd?.entries) return undefined;
      for (const entry of track.mdia.minf.stbl.stsd.entries) {
        if (entry.avcC || entry.hvcC || entry.av1C || entry.vpcC) {
          const stream = new MP4Box.DataStream(undefined, 0, true);
          if (entry.avcC) entry.avcC.write(stream);
          if (entry.hvcC) entry.hvcC.write(stream);
          if (entry.av1C) entry.av1C.write(stream);
          if (entry.vpcC) entry.vpcC.write(stream);
          return new Uint8Array(stream.buffer, 8);
        }
      }
      return undefined;
    }

    const trackObj = (this.mp4boxfile && typeof this.mp4boxfile.getTrackById === "function")
      ? this.mp4boxfile.getTrackById(this.track.id)
      : null;

    this.config = {
      codec: this.track.codec,
      codedHeight: this.track.video.height,
      codedWidth: this.track.video.width,
      description: getDescription(trackObj),
    };

    if (typeof VideoDecoder !== "undefined" && typeof VideoDecoder.isConfigSupported === "function") {
      VideoDecoder.isConfigSupported(this.config)
        .then(async (support) => {
          if (this.abortFlag) return;
          if (!support || !support.supported) {
            const msg = await formatUnsupportedCodecMessage(this.config.codec);
            if (this.abortFlag) return;
            this._abortWithError(msg);
            return;
          }
          this._finalizeCheckSize();
        })
        .catch(async (err) => {
          console.warn("VideoDecoder.isConfigSupported error:", err);
          if (this.abortFlag) return;
          const msg = await formatUnsupportedCodecMessage(this.config.codec);
          if (this.abortFlag) return;
          this._abortWithError(msg);
        });
      return;
    }

    this._finalizeCheckSize();
  }

  async _checkSizeWebDemuxer(_file) {
    if(this.demuxer){
      this.demuxer.destroy();
      this.demuxer = null;
    }

    let progressInterval = setInterval(() => {
        let progressEl = $("#checksize-progress");
        if (progressEl && progressEl.value < 90) progressEl.value += 5;
    }, 100);

    try {
      this.demuxer = new WebDemuxer({
        wasmFilePath: new URL("../../common/web-demuxer/wasm-files/web-demuxer.wasm", import.meta.url).href
      });
      await this.demuxer.load(_file);
      clearInterval(progressInterval);
      if(this.abortFlag) return;
      let progressEl = $("#checksize-progress");
      if (progressEl) progressEl.value = 100;
      await this._onReadyWebDemuxer();
    } catch(e) {
      clearInterval(progressInterval);
      if (this.demuxer) { this.demuxer.destroy(); this.demuxer = null; }
      console.error("WebDemuxer error: ", e);
      this._abortWithError("Erreur de lecture du fichier vidéo.", { setAbort: false });
    }
  }

  _abortWithError(message, { setAbort = true } = {}) {
    if (setAbort) this.abortFlag = true;
    this._closeDecoder();
    if ($("#checksize-loading-modal")) $("#checksize-loading-modal").remove();
    showToast(message, "is-danger");
    this._openModal("#new-modal");
  }

  async _onReadyWebDemuxer(){
    if($("#checksize-loading-modal")) $("#checksize-loading-modal").remove();
    try {
      const info = await this.demuxer.getMediaInfo();
      const videoStream = info.streams.find(s => s.codec_type_string === 'video');

      if (!videoStream) {
        throw new Error("Aucune piste vidéo valide trouvée");
      }

      this.rotation = 0;
      if (videoStream.tags) {
        const rotateKey = Object.keys(videoStream.tags).find(k => k.toLowerCase() === 'rotate');
        if (rotateKey) {
          this.rotation = parseInt(videoStream.tags[rotateKey], 10) || 0;
        }
      }
      if (!this.rotation && videoStream.side_data_list) {
        const displayMatrix = videoStream.side_data_list.find(sd => sd.side_data_type === 'Display Matrix');
        if (displayMatrix && displayMatrix.rotation) {
          // FFmpeg/libavformat exprime Display Matrix en sens anti-horaire (opposé au sens horaire de Canvas2D / tags.rotate)
          this.rotation = -(parseInt(displayMatrix.rotation, 10) || 0);
        }
      }
      this.rotation = (this.rotation % 360 + 360) % 360;

      if (this.rotation === 90 || this.rotation === 270) {
        this.width = videoStream.height;
        this.height = videoStream.width;
      } else {
        this.width = videoStream.width;
        this.height = videoStream.height;
      }

      const parseFrameRate = (rate) => {
        if (typeof rate === "number") return Number.isFinite(rate) && rate > 0 ? rate : 0;
        if (typeof rate !== "string") return 0;
        const trimmed = rate.trim();
        if (!trimmed) return 0;
        if (trimmed.includes("/")) {
          const [num, den] = trimmed.split("/").map(Number);
          if (Number.isFinite(num) && Number.isFinite(den) && num > 0 && den > 0) {
            return num / den;
          }
          return 0;
        }
        const parsed = parseFloat(trimmed);
        return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
      };

      this.nbSamples = parseInt(videoStream.nb_frames) || 0;
      this.duration = videoStream.duration > 0 ? videoStream.duration : info.duration;
      const streamFps = parseFrameRate(videoStream.avg_frame_rate) || parseFrameRate(videoStream.r_frame_rate);
      this.fps = (this.duration > 0 && this.nbSamples > 0)
        ? (this.nbSamples / this.duration)
        : (streamFps > 0 ? streamFps : 30);
      this.config = await this.demuxer.getDecoderConfig("video");

      const support = await VideoDecoder.isConfigSupported(this.config);
      if (!support || !support.supported) {
        const msg = await formatUnsupportedCodecMessage(this.config.codec);
        const err = new Error(msg);
        err.isUnsupportedCodec = true;
        throw err;
      }

      this._finalizeCheckSize();
    } catch(e) {
      this.abortFlag = true;
      this._closeDecoder();
      console.warn("WebDemuxer check error:", e);
      if (e && (e.isUnsupportedCodec || (e.message && e.message.includes("Codec vidéo non supporté")))) {
        showToast(e.message, "is-danger");
      } else {
        showToast("Aucune piste vidéo trouvée dans ce fichier.", "is-danger");
      }
      this._openModal("#new-modal");
    }
  }

  _finalizeCheckSize() {
    $("#def-size-input").checked = false;
    $("#fps-size-input").checked = false;
    $("#duration-size-input").checked = false;
    $("#duration-size-inputs").classList.add("is-hidden");

    this.updateSize();

    if(this.size < this.sizeThreshold && !this.forceFileSize) {
      this.extract();
    } else{
      this._openModal("#file-size-modal");
      $("#def-size-label").innerHTML = `&nbsp;(${this.width} / ${this.height} => ${Math.round(this.width / 2)} / ${Math.round(this.height / 2)})`;
      $("#fps-size-label").innerHTML = `&nbsp;(${parseFloat(this.fps.toFixed(2))} => ${parseFloat((this.fps / 2).toFixed(2))}&nbsp;img/s)`;
      const sliderMax = (this.duration && this.duration > 0) ? this.duration : 0.001;
      $("#duration-size-label").innerHTML = (this.duration || 0).toFixed(2);
      $("#file-slider").noUiSlider.updateOptions({
        range: { 'min': 0, 'max': sliderMax },
        start: [0, sliderMax],
        margin: null
      });
      $("#file-slider").noUiSlider.set([0, sliderMax]);

      this.updateSize();
      if (!this._listenersAttached) {
        this._listenersAttached = true;
        $("#def-size-input").addEventListener("change", () => this.updateSize());
        $("#fps-size-input").addEventListener("change", () => this.updateSize());
        $("#duration-size-input").addEventListener("change", () => {
          if ($("#duration-size-input").checked) $("#duration-size-inputs").classList.remove("is-hidden");
          else $("#duration-size-inputs").classList.add("is-hidden");
          this.updateSize();
        });
        $("#start-size-input").addEventListener("change", () => this.updateSize());
        $("#end-size-input").addEventListener("change", () => this.updateSize());
      }
    }
  }

  updateSize(){
    let h = $("#def-size-input").checked ? Math.max(1, Math.round(this.height / 2)) : this.height;
    let w = $("#def-size-input").checked ? Math.max(1, Math.round(this.width / 2)) : this.width;
    let fps = $("#fps-size-input").checked ? this.fps / 2 : this.fps;
    let duration = this.duration || 0;
    if ($("#duration-size-input").checked) {
      const rawStart = parseFloat($("#start-size-input").value);
      const rawEnd = parseFloat($("#end-size-input").value);
      const s = isNaN(rawStart) ? 0 : rawStart;
      const e = isNaN(rawEnd) ? (this.duration || 0) : rawEnd;
      const start = Math.min(s, e);
      const end = Math.max(s, e);
      duration = Math.max(0, end - start);
    }
    let nb = Math.max(1, duration * fps);
    let estimatedBytesPerPixel = 0.5;
    this.size = Math.ceil(h * w * estimatedBytesPerPixel * nb / (1024*1024));
    const warningEl = $("#file-size-warning");
    if(this.size < this.sizeThreshold) {
      $("#size-label").className = "has-text-success";
      $("#open-resized-video").className = "button is-success";
      $("#open-resized-video").innerHTML = "Ouvrir la vidéo";
      if (warningEl) warningEl.classList.add("is-hidden");
    } else {
      $("#size-label").className = "has-text-danger";
      $("#open-resized-video").className = "button is-danger";
      $("#open-resized-video").innerHTML = "Ouvrir la vidéo malgré sa taille";
      if (warningEl) warningEl.classList.remove("is-hidden");
    }
    $("#size-label").innerHTML = this.size + " Mio";
  }

  extract(){
    this._closeDecoder();
    this.checksizeCB()

    const durationReduction = $("#duration-size-input").checked;
    const fpsReduction = $("#fps-size-input").checked;
    const defReduction = $("#def-size-input").checked;

    const rawStart = durationReduction ? parseFloat($("#start-size-input").value) : 0;
    const rawEnd = durationReduction ? parseFloat($("#end-size-input").value) : Infinity;
    const s = isNaN(rawStart) ? 0 : rawStart;
    const e = isNaN(rawEnd) ? (this.duration || 0) : (this.duration ? Math.min(rawEnd, this.duration) : rawEnd);
    const startTime = Math.min(s, e);
    const endTime = Math.max(s, e);
    this._activeExtractTrim = { durationReduction, endTime };

    const defaultDuration = (this.duration || 0) * 1000;
    if (this.demuxerType === 'mp4box' && this.track?.movie_duration && this.track?.movie_timescale) {
      this.decodedVideo.duration = durationReduction
        ? Math.max(0, endTime - startTime) * 1000
        : (this.track.movie_duration * 1000 / this.track.movie_timescale); 
    } else {
      this.decodedVideo.duration = durationReduction
        ? Math.max(0, endTime - startTime) * 1000
        : defaultDuration; 
    }

    this.decodedVideo.width = defReduction ? Math.max(1, Math.round(this.width / 2)) : this.width;
    this.decodedVideo.height = defReduction ? Math.max(1, Math.round(this.height / 2)) : this.height;
    this.decodedVideo.frames = [];
    this.decodedVideo.timestamps = [];

    let candidateFrameCount = 0;
    let savedFrameCount = 0;
    let decodedFrameCount = 0;
    let canceled = false;
    this._finishTriggered = false;
    this.keyFrameFound = false;
    this._pendingBitmapsCount = 0;
    this._clearCanvasPool();
    this._chunkQueue = [];
    this._isProcessingQueue = false;
    this._isCanceled = false;
    this._allSamplesReceived = false;
    this._receivedSamplesCount = 0;
    this._pendingDrainResolve = null;

    alertModal({
      title: "Ouverture de la vidéo",
      body: `<p>Décodage de la vidéo:</p><progress class="progress is-primary" id="extract-decode-progress" value="0" max="100"></progress>`,
      width: "42rem",
      cancel: {
        type: "danger",
        label: "Arrêter",
        cb: () => {
          canceled = true;
          this.triggerFinish(true);
        }
      },
      id: "extract-loading-modal"
    });

    let firstFrameTimestamp = null;
    let isOver = false;
    const decodeProgressEl = $("#extract-decode-progress");

    this.decoder = new VideoDecoder({
      output: (frame) => {
        if (isOver || canceled) {
          if (canceled && !isOver) {
            isOver = true;
            this.triggerFinish(true);
          }
          frame.close();
          return;
        }

        decodedFrameCount++;
        const frameTimeSec = frame.timestamp / 1e6;
        const isLastVideoSample = this.nbSamples && (decodedFrameCount >= this.nbSamples);

        if (durationReduction && frameTimeSec < startTime && !(isLastVideoSample && savedFrameCount === 0)) {
          frame.close();
          return;
        }

        if (durationReduction && frameTimeSec > endTime && savedFrameCount > 0) {
          isOver = true;
          this.triggerFinish(false);
          frame.close();
          return;
        }

        if (fpsReduction && candidateFrameCount % 2 === 1) {
          candidateFrameCount++;
          frame.close();
          return;
        }
        candidateFrameCount++;

        if (firstFrameTimestamp === null) {
          firstFrameTimestamp = frame.timestamp;
        }

        let progress;
        if (!durationReduction && this.nbSamples > 0) {
          progress = Math.min(100, Math.max(0, (decodedFrameCount / this.nbSamples) * 100));
        } else if (this.decodedVideo.duration > 0) {
          progress = Math.min(100, Math.max(0, ((frame.timestamp - firstFrameTimestamp) / 1e3 + ((frame.duration || 0) / 1e3)) / this.decodedVideo.duration * 100));
        } else {
          progress = 100;
        }

        if (decodeProgressEl) decodeProgressEl.value = Math.ceil(progress);

        if (this.nbSamples && !durationReduction && !fpsReduction) {
          if (savedFrameCount + 1 >= this.nbSamples) {
            isOver = true;
            this.triggerFinish(false);
          }
        }

        let currentIndex = savedFrameCount;
        savedFrameCount++;

        this.decodedVideo.timestamps[currentIndex] = (frame.timestamp - firstFrameTimestamp) / 1e6;

        this._pendingBitmapsCount++;

        const canvasItem = this._acquireCanvas(this.decodedVideo.width, this.decodedVideo.height);
        
        let actualRotation = this.rotation;
        
        // Vérifie si le décodeur a déjà appliqué la rotation de 90° ou 270°
        if (actualRotation === 90 || actualRotation === 270) {
            let canvasIsPortrait = this.decodedVideo.width < this.decodedVideo.height;
            let frameIsPortrait = frame.displayWidth < frame.displayHeight;
            if (canvasIsPortrait === frameIsPortrait) {
                actualRotation = 0; // Évite une double rotation
            }
        }

        canvasItem.ctx.save();
        if (actualRotation === 90) {
            canvasItem.ctx.translate(this.decodedVideo.width, 0);
            canvasItem.ctx.rotate(Math.PI / 2);
        } else if (actualRotation === 180) {
            canvasItem.ctx.translate(this.decodedVideo.width, this.decodedVideo.height);
            canvasItem.ctx.rotate(Math.PI);
        } else if (actualRotation === 270) {
            canvasItem.ctx.translate(0, this.decodedVideo.height);
            canvasItem.ctx.rotate(3 * Math.PI / 2);
        }

        const isRotated = (actualRotation === 90 || actualRotation === 270);
        
        // Dimensions natives d'affichage de l'image
        let fw = frame.displayWidth;
        let fh = frame.displayHeight;
        
        // Facteur d'échelle conservant le ratio d'aspect
        let scale = Math.min(
            this.decodedVideo.width / (isRotated ? fh : fw),
            this.decodedVideo.height / (isRotated ? fw : fh)
        );

        let drawW = fw * scale;
        let drawH = fh * scale;
        
        // Centrage de l'image dans le canevas
        let dx = (isRotated ? this.decodedVideo.height - drawW : this.decodedVideo.width - drawW) / 2;
        let dy = (isRotated ? this.decodedVideo.width - drawH : this.decodedVideo.height - drawH) / 2;

        canvasItem.ctx.drawImage(frame, dx, dy, drawW, drawH);
        canvasItem.ctx.restore();
        
        frame.close();

        canvasItem.canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 })
        .then(async (blob) => {
          this._releaseCanvas(canvasItem);

          if (canceled || this._isCanceled) {
            this._decrementPendingBitmaps();
            return;
          }

          const blobUrl = URL.createObjectURL(blob);
          const img = new Image();
          img.src = blobUrl;
          if (img.decode) {
            try { await img.decode(); } catch (_) {}
          }
          if (canceled || this._isCanceled) {
            URL.revokeObjectURL(blobUrl);
            this._decrementPendingBitmaps();
            return;
          }
          this.decodedVideo.frames[currentIndex] = img; 
          this._decrementPendingBitmaps();
        }).catch((e) => {
          this._releaseCanvas(canvasItem);
          this._decrementPendingBitmaps();
        });
      },
      error: (e) => {
        console.error("VideoDecoder error:", e);
        this._closeDecoder();
        if ($("#extract-loading-modal")) $("#extract-loading-modal").remove();
        if (e && e.name === "NotSupportedError") {
          formatUnsupportedCodecMessage(this.config?.codec).then((msg) => showToast(msg, "is-danger"));
        } else {
          showToast("Erreur lors du décodage de la vidéo.", "is-danger");
        }
        this._openModal("#new-modal");
        this.triggerFinish(true);
      },
    });

    try {
      this.decoder.configure(this.config);
    } catch (e) {
      console.error("VideoDecoder configure error:", e);
      this._closeDecoder();
      if ($("#extract-loading-modal")) $("#extract-loading-modal").remove();
      if (e && e.name === "NotSupportedError") {
        formatUnsupportedCodecMessage(this.config?.codec).then((msg) => showToast(msg, "is-danger"));
      } else {
        showToast("Erreur lors de l'initialisation du décodeur vidéo.", "is-danger");
      }
      this._openModal("#new-modal");
      this.triggerFinish(true);
      return;
    }

    if (this.demuxerType === 'mp4box' || (this.mp4boxfile && !this.demuxer)) {
      const trackId = this.track?.id ?? this.info?.videoTracks?.[0]?.id;
      if (trackId !== undefined && this.mp4boxfile?.setExtractionOptions) {
        this.mp4boxfile.setExtractionOptions(trackId);
      }
      if (durationReduction && startTime > 0) {
        this.mp4boxfile.seek(startTime, true);
      }
      this.mp4boxfile.start();
    } else if (this.demuxer) {
      try {
        const startS = durationReduction && startTime > 0 ? startTime : 0;
        const reader = this.demuxer.read("video", startS, undefined, 1).getReader();

        const processStream = async () => {
          try {
            while (!canceled && !this._finishTriggered && !this._isCanceled) {
              if (this._pendingBitmapsCount > 15 || (this.decoder && this.decoder.decodeQueueSize > 60)) {
                await new Promise((resolve) => setTimeout(resolve, 50));
                continue;
              }
              
              const { done, value: chunk } = await reader.read();
              
              if (done) {
                 this._allSamplesReceived = true;
                 if (this.decoder && this.decoder.decodeQueueSize === 0 && !this._finishTriggered) {
                    this.triggerFinish(false);
                 } else if (!this._finishTriggered) {
                    const finishCheck = setInterval(() => {
                      if (!this.decoder || this.decoder.decodeQueueSize === 0 || this._finishTriggered) {
                        clearInterval(finishCheck);
                        this.triggerFinish(false);
                      }
                    }, 50);
                 }
                 break;
              }
              
              if (chunk) {
                try {
                  if (this.decoder && this.decoder.state === "configured") {
                    this.decoder.decode(chunk);
                  }
                } catch (e) {
                  if (e.name === "DataError" || (e.message && e.message.includes("key frame"))) {
                    const buffer = new ArrayBuffer(chunk.byteLength);
                    chunk.copyTo(buffer);
                    const chunkToDecode = new EncodedVideoChunk({
                      type: "key",
                      timestamp: chunk.timestamp,
                      duration: chunk.duration,
                      data: buffer
                    });
                    try {
                      if (this.decoder && this.decoder.state === "configured") {
                        this.decoder.decode(chunkToDecode);
                      }
                    } catch (e2) {
                      // Ignore l'erreur secondaire
                    }
                  } else {
                    console.error("Decoder decode error:", e);
                  }
                }
              }
            }
          } catch (e) {
            console.error("Erreur de lecture du flux WebDemuxer :", e);
            if (!canceled && !this._isCanceled) {
              showToast("Erreur lors de la lecture du flux vidéo.", "is-danger");
              this._openModal("#new-modal");
            }
            this.triggerFinish(true);
          }
        };

        processStream();
      } catch (e) {
        console.error("Erreur de flux WebDemuxer", e);
        this.triggerFinish(true);
      }
    }
  }

  // Fonctions de rappel MP4Box
  onSamples(samples){
    if (this._finishTriggered) return;

    for (let i = 0; i < samples.length; i++) {
      if (this._finishTriggered) break;
      const sample = samples[i];
      this._receivedSamplesCount = (this._receivedSamplesCount || 0) + 1;
      if (this.nbSamples && ((sample.number !== undefined && sample.number + 1 >= this.nbSamples) || (this._receivedSamplesCount >= this.nbSamples))) {
        this._allSamplesReceived = true;
      }
      this.onChunk(new EncodedVideoChunk({
        type: sample.is_sync ? "key" : "delta",
        timestamp: 1e6 * sample.cts / sample.timescale,
        duration: 1e6 * sample.duration / sample.timescale,
        data: sample.data
      }));
    }
    this._processChunkQueue();
  }

  onChunk(chunk){
    let durationReduction;
    let endTime;
    if (this._activeExtractTrim) {
      ({ durationReduction, endTime } = this._activeExtractTrim);
    } else {
      durationReduction = Boolean($("#duration-size-input")?.checked);
      if (durationReduction) {
        const rawEnd = parseFloat($("#end-size-input").value);
        const rawStart = parseFloat($("#start-size-input").value);
        endTime = Math.max(isNaN(rawStart) ? 0 : rawStart, isNaN(rawEnd) ? Infinity : rawEnd);
      }
    }

    if (durationReduction) {
      if ((chunk.timestamp - chunk.duration) / 1e6 > endTime + 0.2) {
        return;
      }
      if (!this.keyFrameFound) {
        if (chunk.type !== "key") return;
        this.keyFrameFound = true;
      }
    }

    this._chunkQueue.push(chunk);
    this._processChunkQueue();
  }

  async _processChunkQueue() {
    if (this._isProcessingQueue) return;
    this._isProcessingQueue = true;

    while (this._chunkQueue.length > 0) {
      if (this._finishTriggered) {
        this._chunkQueue = [];
        break;
      }

      if (this._pendingBitmapsCount > 15 || (this.decoder && this.decoder.decodeQueueSize > 60)) {
        await new Promise((resolve) => {
          const timer = setTimeout(() => {
            if (this._pendingDrainResolve === onDrain) {
              this._pendingDrainResolve = null;
            }
            resolve();
          }, 50);
          const onDrain = () => {
            clearTimeout(timer);
            resolve();
          };
          this._pendingDrainResolve = onDrain;
        });
        continue;
      }

      const chunk = this._chunkQueue.shift();
      try {
        if (this.decoder && this.decoder.state === "configured") {
          this.decoder.decode(chunk);
        }
      } catch (e) {
        console.error("Decoder decode error:", e);
      }
    }

    this._isProcessingQueue = false;

    if (this._chunkQueue.length > 0 && !this._finishTriggered) {
      this._processChunkQueue();
      return;
    }

    if (this._allSamplesReceived && this._chunkQueue.length === 0 && !this._finishTriggered) {
      this.triggerFinish(false);
    }
  }
}
