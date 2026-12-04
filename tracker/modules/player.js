import { showToast, isNumber } from "../../common/common.js";

const $ = document.querySelector.bind(document);

/*----------------------------------------------------------------------------------------------
----------------------------------------------PLAYER--------------------------------------------
----------------------------------------------------------------------------------------------*/
export default class PLAYER {
  constructor(_videoContainer, _canvas, _measurement, _extractor) {
    this.videoContainer = _videoContainer;
    this.videoCanvas = _canvas;

    this.ctx = this.videoCanvas.getContext("2d"); 
    this.extractor = _extractor;

    this.decodedVideo;

    this.measurement = _measurement;
    if(this.measurement){
      this.measurement.player = this;
    }

    this.segment = {
      x1: null,
      y1: null,
      x2: null,
      y2: null
    };

    this.pauseFlag = true;
    this.originFlag = "none";
    this.isScaleMode = false;

    this.point = { x: 0, y: 0 };
    this.distPoint = { x: 0, y: 0 };

    this.currentFrame = 0;
    this.currentPoint = 0;
    this.frameStep = 1;

    this.magnifier = false;
    this.isMouseOverCanvas = true;
    this.dpr = 1;

    this.videoCanvas.addEventListener("mousemove", this.onMouseMove);
    this.videoCanvas.addEventListener("mouseleave", this.onMouseLeave);
    this.videoCanvas.addEventListener("click", this.onClick);

    this.playbackStartTime = 0;
    this.playbackStartFrameTime = 0;
    this.dateOrigin = 0;
    this.animationFrameRequest = null;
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

  get isCalibrating() {
    return this.originFlag !== "none" || this.isScaleMode || Boolean(this.segment && this.segment.x1 != null);
  }

  reset() {
    this.pause();

    if (this.originFlag !== "none") {
      this.exitOriginMode();
    }
    if (this.isScaleMode || (this.segment && this.segment.x1 != null)) {
      this.exitScaleMode();
    }

    if (this.decodedVideo) {
      if (Array.isArray(this.decodedVideo.frames)) {
        this.decodedVideo.frames.forEach((e) => {
          if (e && e.src && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
            URL.revokeObjectURL(e.src);
          }
        });
        this.decodedVideo.frames = [];
      }
      if (this.decodedVideo.timestamps) {
        this.decodedVideo.timestamps = [];
      }
      this.decodedVideo = null;
    }

    this.currentFrame = 0;
    this.currentPoint = 0;
    this.frameStep = 1;
    this.magnifier = false;

    if (this.ctx && this.videoCanvas) {
      this.ctx.clearRect(0, 0, this.videoCanvas.width, this.videoCanvas.height);
    }

    if (this.measurement) {
      this.measurement.series = [];
      this.measurement.originFrame = 0;
      this.measurement.labelsCache = [];
      this.measurement.scale?.init?.();
      if (this.measurement.tableHead) this.measurement.tableHead.innerHTML = "";
      if (this.measurement.tableBody) this.measurement.tableBody.innerHTML = "";
    }

    $("#magnifier-button")?.classList?.remove("is-active");
    $("#magnifier-button")?.classList?.add("is-hidden");
    $("#video-controls")?.classList?.add("is-hidden");
    $("#handler-wrapper")?.classList?.add("is-hidden");
    const handler = $(".handler");
    if (handler?.style) handler.style.display = "none";
    if (this.videoCanvas?.style) this.videoCanvas.style.display = "none";
    const frameLabel = $("#frame-label");
    if (frameLabel) frameLabel.innerHTML = "";
    this._setCalibrationHint(null);
    this.updateScrubber();
    $("#empty-state-container")?.classList?.remove("is-hidden");
  }

  _setCalibrationHint(text) {
    const hint = $("#calibration-hint");
    if (!hint) return;
    if (text) {
      if (typeof hint.innerHTML === "string") {
        const escaped = String(text)
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;");
        hint.innerHTML = escaped.replace(/Échap/g, "<kbd>Échap</kbd>");
      } else {
        hint.textContent = text;
      }
      hint.classList?.remove("is-hidden");
    } else {
      if (typeof hint.innerHTML === "string") {
        hint.innerHTML = "";
      } else {
        hint.textContent = "";
      }
      hint.classList?.add("is-hidden");
    }
  }

  updateScrubber() {
    const scrubber = $("#frame-scrubber");
    const originMarker = $("#frame-scrubber-origin-marker");
    const totalFrames = this.decodedVideo?.frames?.length || 0;
    const maxIndex = Math.max(0, totalFrames - 1);
    const origin = Math.min(maxIndex, Math.max(0, this.measurement?.originFrame ?? 0));
    const current = Math.min(maxIndex, Math.max(0, this.currentFrame ?? 0));

    if (scrubber) {
      scrubber.min = 0;
      scrubber.max = maxIndex;
      scrubber.value = current;

      const progressPct = maxIndex > 0 ? (current / maxIndex) * 100 : 0;
      const originPct = maxIndex > 0 ? (origin / maxIndex) * 100 : 0;
      scrubber.style?.setProperty?.("--scrubber-progress", `${progressPct}%`);
      scrubber.style?.setProperty?.("--scrubber-origin", `${originPct}%`);
    }

    if (originMarker) {
      if (origin > 0 && maxIndex > 0) {
        const originPct = (origin / maxIndex) * 100;
        if (originMarker.style) {
          originMarker.style.left = `calc(${originPct}% + ${7 - 0.14 * originPct}px)`;
        }
        originMarker.classList?.remove("is-hidden");
      } else {
        originMarker.classList?.add("is-hidden");
      }
    }
  }

  load(_file, _forceFilesize = false){
    this.frameStep = 1;
    // Pause de la vidéo si la lecture est en cours
    this.pause();

    // Quitter un éventuel mode d'étalonnage actif avant de charger une nouvelle vidéo
    if (this.originFlag !== "none") {
      this.exitOriginMode();
    }
    if (this.isScaleMode || (this.segment && this.segment.x1 != null)) {
      this.exitScaleMode();
    }
    
    // Arrêt de la boucle de lecture
    if (typeof cancelAnimationFrame === "function" && this.animationFrameRequest) {
      cancelAnimationFrame(this.animationFrameRequest);
      this.animationFrameRequest = null;
    }

    // Rappel de vérification de taille : libère la mémoire et remet l'UI à l'état initial
    // avant de décoder la nouvelle vidéo (évite le pic RAM x2 et les états corrompus si annulé/échec)
    let checksizeCB = () => {
      this.reset();
    }

    // Rappel après décodage de la vidéo
    let decodedVideoCB = (_decodedVideo) => {
      console.log("Video decoded", _decodedVideo);
      if (!_decodedVideo || !_decodedVideo.frames || _decodedVideo.frames.length === 0) {
        console.warn("Aucune image extraite de la vidéo");
        showToast("Aucune image n'a pu être extraite de la vidéo.", "is-danger");
        this._openModal("#new-modal");
        return;
      }
      this.decodedVideo = _decodedVideo;
      this.currentFrame = 0;
      this.currentPoint = 0;
      this.frameStep = 1;

      // Affichage de l'interface
      $("#empty-state-container").classList.add("is-hidden");
      $("#video-controls").classList.remove("is-hidden");
      $("#magnifier-button").classList.remove("is-hidden");
      $("#settings-button").classList.remove("is-hidden");
      $("#handler-wrapper").classList.remove("is-hidden");
      $(".handler").style.display= "block";
      this.videoCanvas.style.display= "block";

      this._closeModal("#open-modal");
      this._closeModal("#new-modal");

      this.measurement.init(this.decodedVideo, this);

      $("#etalonnage-button").click();

      this.resize();

      this.setFrame(this.currentFrame);

      // On passe a un rendu par frame plutot qu'un rendu continu pour eviter les ralentissements
      //this.animationFrameRequest = requestAnimationFrame(this.loop);
    }
    
    // Vérification du fichier et démarrage de l'extraction
    if(typeof _file === "string"){
      fetch(_file)
      .then(res => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} ${res.statusText || ""}`.trim());
        }
        return res.blob();
      })
      .then(blob => {
        this.extractor.checkSize(blob, checksizeCB, decodedVideoCB, _forceFilesize);
      })
      .catch(err => {
        console.error("Erreur lors du chargement de la vidéo :", err);
        showToast("Impossible de charger la vidéo demandée.", "is-danger");
        this._openModal("#new-modal");
      });
    } else {
      this.extractor.checkSize(_file, checksizeCB, decodedVideoCB, _forceFilesize);
    }
  }

  drawFrame(_frameID){
    this.ctx.clearRect(0, 0, this.videoCanvas.width, this.videoCanvas.height);
    if (this.decodedVideo && this.decodedVideo.frames && this.decodedVideo.frames[_frameID]) {
      this.ctx.drawImage(this.decodedVideo.frames[_frameID]/*e.target*/, 0, 0 ,this.videoCanvas.width, this.videoCanvas.height);
    }
    
    // Tracé de l'origine
    this.drawOrigin();

    if($("#etalonnage-button").classList.contains("is-active")){
      // Tracé du segment d'étalonnage
      if(this.measurement.scale.scaleSegment.x1 != null || this.segment.x1 != null){
        this.drawSegment();
      }
    }

    // Tracé des points pointés
    this.drawCrosses();

    // Tracé de la loupe (uniquement si le pointeur est sur le canvas)
    if(this.magnifier === true && this.isMouseOverCanvas){
      this.drawMagnifier(_frameID);
    }

    // Mise à jour de l'étiquette de l'image
    if (this.decodedVideo && this.decodedVideo.frames) {
      const maxPoints = (this.measurement.series.length - 1) / 2;
      const totalFrames = this.decodedVideo.frames.length;
      const maxDigits = totalFrames.toString().length;
      const fractionWidth = maxDigits * 2 + 1;
      const fractionStr = `<span style="display: inline-block; width: ${fractionWidth}ch; text-align: left;">${this.currentFrame + 1}/${totalFrames}</span>`;

      if (maxPoints > 1) {
        const POINT_COLORS = [
          "#f14668", // Rouge
          "#3e8ed0", // Bleu
          "#48c774", // Vert
          "#e6b800", // Jaune
          "#b86bff", // Violet
          "#ff8c00", // Orange
          "#ff69b4", // Rose
          "#00ced1", // Cyan
          "#8b4513", // Marron
          "#99cc00"  // Vert clair
        ];
        const color = POINT_COLORS[this.currentPoint % POINT_COLORS.length];
        $("#frame-label").innerHTML = `Image n° ${fractionStr}<span class="tag is-normal" style="background-color: ${color}; color: white; font-weight: bold; margin-left: 0.5rem; vertical-align: middle; min-width: 4.5rem; justify-content: center;">Point ${this.currentPoint + 1}</span>`;
      } else {
        $("#frame-label").innerHTML = `Image n° ${fractionStr}`;
      }
    }
  }

  drawCrosses(scale = 1) {
    if (!this.measurement || !this.measurement.series || !this.measurement.series[0]) {
      return;
    }

    const dpr = this.dpr || 1;
    const scaleFactor = Math.sqrt(scale) / dpr;

    this.ctx.save();
    this.ctx.lineCap = "round";

    const CROSS_COLORS = [
      "#ff4d4d",
      "#4da6ff",
      "#4dff88",
      "#ffd94d",
      "#c44dff",
      "#ff944d",
      "#ff66b3",
      "#33ffff",
      "#d28c46",
      "#a6ff4d"
    ];
    const maxPoints = (this.measurement.series.length - 1) / 2;
    const originFrame = this.measurement.originFrame ?? 0;
    const currentFrame = this.currentFrame ?? 0;

    for (let i = 0; i < maxPoints; i++) {
      const seriesX = this.measurement.series[(i * 2) + 1];
      const seriesY = this.measurement.series[(i * 2) + 2];
      if (!seriesX || !seriesY) {
        continue;
      }

      // 1. Détermine quel indice d'image highlightFrame doit être mis en évidence :
      // - Si l'image courante possède des coordonnées valides (xCoord !== "" && yCoord !== "")
      //   pour cette série i, alors highlightFrame = currentFrame.
      // - Sinon, cherche en reculant à partir de currentFrame - 1 jusqu'à originFrame
      //   la première image f qui possède des coordonnées valides pour cette série i,
      //   et définis highlightFrame = f (ou -1 si aucun point n'existe encore).
      let highlightFrame = -1;
      const currentX = seriesX[currentFrame];
      const currentY = seriesY[currentFrame];

      if (currentX !== "" && currentY !== "" && currentX != null && currentY != null) {
        highlightFrame = currentFrame;
      } else {
        const startF = Math.min(currentFrame - 1, this.measurement.series[0].length - 1);
        for (let f = startF; f >= originFrame; f--) {
          const x = seriesX[f];
          const y = seriesY[f];
          if (x !== "" && y !== "" && x != null && y != null) {
            highlightFrame = f;
            break;
          }
        }
      }

      // Passe 1 : Les croix normales (j !== highlightFrame)
      this.ctx.globalAlpha = 0.9;
      const normalSize = 5 / scaleFactor;
      this.ctx.beginPath();
      let hasNormalCrosses = false;

      for (let j = originFrame; j < this.measurement.series[0].length; j++) {
        if (j === highlightFrame) {
          continue;
        }
        const xCoord = seriesX[j];
        const yCoord = seriesY[j];

        if (xCoord !== "" && yCoord !== "" && xCoord != null && yCoord != null) {
          const x = Math.round(this.videoCanvas.width * xCoord) + 0.5;
          const y = Math.round(this.videoCanvas.height * yCoord) + 0.5;

          this.ctx.moveTo(x - normalSize, y);
          this.ctx.lineTo(x + normalSize, y);
          this.ctx.moveTo(x, y - normalSize);
          this.ctx.lineTo(x, y + normalSize);
          hasNormalCrosses = true;
        }
      }

      if (hasNormalCrosses) {
        // Contour noir
        this.ctx.strokeStyle = "rgba(0, 0, 0, 0.9)";
        this.ctx.lineWidth = 3.5 / scaleFactor;
        this.ctx.stroke();

        // Cœur de la couleur de la série
        this.ctx.strokeStyle = (maxPoints === 1) ? "#ffffff" : CROSS_COLORS[i % CROSS_COLORS.length];
        this.ctx.lineWidth = 1.75 / scaleFactor;
        this.ctx.stroke();
      }
      this.ctx.closePath();

      // Passe 2 : La croix mise en évidence (j === highlightFrame, si highlightFrame !== -1)
      if (highlightFrame !== -1) {
        const hxCoord = seriesX[highlightFrame];
        const hyCoord = seriesY[highlightFrame];

        if (hxCoord !== "" && hyCoord !== "" && hxCoord != null && hyCoord != null) {
          this.ctx.globalAlpha = 1.0;
          const activeSize = 7 / scaleFactor;
          const gap = 2 / scaleFactor;
          const x = Math.round(this.videoCanvas.width * hxCoord) + 0.5;
          const y = Math.round(this.videoCanvas.height * hyCoord) + 0.5;

          this.ctx.beginPath();
          // 4 segments laissant le centre exact dégagé
          this.ctx.moveTo(x - activeSize, y);
          this.ctx.lineTo(x - gap, y);
          this.ctx.moveTo(x + gap, y);
          this.ctx.lineTo(x + activeSize, y);
          this.ctx.moveTo(x, y - activeSize);
          this.ctx.lineTo(x, y - gap);
          this.ctx.moveTo(x, y + gap);
          this.ctx.lineTo(x, y + activeSize);

          // Contour noir plus franc
          this.ctx.strokeStyle = "rgba(0, 0, 0, 0.95)";
          this.ctx.lineWidth = 4 / scaleFactor;
          this.ctx.stroke();

          // Cœur coloré
          this.ctx.strokeStyle = (maxPoints === 1) ? "#00ffcc" : CROSS_COLORS[i % CROSS_COLORS.length];
          this.ctx.lineWidth = 2 / scaleFactor;
          this.ctx.stroke();

          this.ctx.closePath();
        }
      }
    }

    this.ctx.restore();
  }

  drawMagnifier(_frameID) {
    if (!this.videoCanvas || this.videoCanvas.width <= 0 || this.videoCanvas.height <= 0) {
      return;
    }

    let magnifierPower = 2;

    this.ctx.save();

    this.ctx.beginPath();
    this.ctx.arc(this.point.x, this.point.y, this.videoCanvas.height * 0.15, 0, Math.PI * 2, true);

    this.ctx.shadowColor = "black";
    this.ctx.shadowBlur = 5; 
    this.ctx.shadowOffsetX = 0;
    this.ctx.shadowOffsetY = 0;

    this.ctx.strokeStyle = "black";
    this.ctx.lineWidth = 1.5 * (this.dpr || 1);
    this.ctx.stroke();
    this.ctx.closePath();

    this.ctx.shadowBlur = 0;

    this.ctx.clip();

    const tx = -this.videoCanvas.width * (magnifierPower - 1) / 2 + (this.videoCanvas.width - this.videoCanvas.width * magnifierPower) * this.distPoint.x;
    const ty = -this.videoCanvas.height * (magnifierPower - 1) / 2 + (this.videoCanvas.height - this.videoCanvas.height * magnifierPower) * this.distPoint.y;
    this.ctx.translate(tx, ty);
    this.ctx.scale(magnifierPower, magnifierPower);

    if (this.decodedVideo && this.decodedVideo.frames && this.decodedVideo.frames[_frameID]) {
      this.ctx.drawImage(this.decodedVideo.frames[_frameID], 0, 0, this.videoCanvas.width, this.videoCanvas.height);
    }

    this.drawOrigin();

    if ($("#etalonnage-button")?.classList.contains("is-active") && (this.measurement?.scale?.scaleSegment?.x1 != null || this.segment?.x1 != null)) {
      this.drawSegment();
    }

    this.drawCrosses(magnifierPower);

    this.ctx.restore();
  }

  drawOrigin() {
    if (!this.measurement?.scale?.origin) {
      return;
    }

    const dpr = this.dpr || 1;
    function canvasArrow(context, fromx, fromy, tox, toy) {
      const headlen = 10 * dpr; // Longueur de la pointe de flèche en pixels
      const dx = tox - fromx;
      const dy = toy - fromy;
      const angle = Math.atan2(dy, dx);
      context.lineWidth = 2 * dpr;
      context.moveTo(fromx, fromy);
      context.lineTo(tox, toy);
      context.lineTo(tox - headlen * Math.cos(angle - Math.PI / 6), toy - headlen * Math.sin(angle - Math.PI / 6));
      context.moveTo(tox, toy);
      context.lineTo(tox - headlen * Math.cos(angle + Math.PI / 6), toy - headlen * Math.sin(angle + Math.PI / 6));
    }

    this.ctx.save();

    this.ctx.globalAlpha = $("#etalonnage-button")?.classList.contains("is-active") ? 1.0 : 0.65;

    // Configuration de l'ombre (le halo noir)
    this.ctx.shadowColor = "black";
    this.ctx.shadowBlur = 2;
    this.ctx.shadowOffsetX = 0;
    this.ctx.shadowOffsetY = 0;

    this.ctx.beginPath();
    const x = this.videoCanvas.width * this.measurement.scale.origin.x;
    const y = this.videoCanvas.height * this.measurement.scale.origin.y;

    // Flèche horizontale
    if (this.measurement.scale.origin.type == "topright" || this.measurement.scale.origin.type == "downright") {
      canvasArrow(this.ctx, 0, y, this.videoCanvas.width, y);
    } else {
      canvasArrow(this.ctx, this.videoCanvas.width, y, 0, y);
    }

    // Flèche verticale
    if (this.measurement.scale.origin.type == "topright" || this.measurement.scale.origin.type == "topleft") {
      canvasArrow(this.ctx, x, this.videoCanvas.height, x, 0);
    } else {
      canvasArrow(this.ctx, x, 0, x, this.videoCanvas.height);
    }

    this.ctx.strokeStyle = "white";
    this.ctx.stroke();
    this.ctx.closePath();

    this.ctx.restore();
  }

  drawSegment() {
    if (!this.measurement?.scale?.scaleSegment && this.segment.x1 == null) {
      return;
    }
    let x1 = this.videoCanvas.width * this.measurement?.scale?.scaleSegment?.x1;
    let y1 = this.videoCanvas.height * this.measurement?.scale?.scaleSegment?.y1;
    let x2 = this.videoCanvas.width * this.measurement?.scale?.scaleSegment?.x2;
    let y2 = this.videoCanvas.height * this.measurement?.scale?.scaleSegment?.y2;

    if (this.segment.x1 != null) {
      // Dessiner vers la souris à la place
      x1 = this.segment.x1 * this.videoCanvas.width;
      y1 = this.segment.y1 * this.videoCanvas.height;
      x2 = this.videoCanvas.width * (this.distPoint.x + 0.5);
      y2 = this.videoCanvas.height * (this.distPoint.y + 0.5);
    }

    const dpr = this.dpr || 1;
    const isDrawing = this.segment.x1 != null;

    this.ctx.save();

    // Configuration du halo noir (ombre portée)
    this.ctx.shadowColor = "black";
    this.ctx.shadowBlur = 2 * dpr; // Intensité du halo
    this.ctx.shadowOffsetX = 0;
    this.ctx.shadowOffsetY = 0;

    this.ctx.beginPath();
    this.ctx.moveTo(x1, y1);
    this.ctx.lineTo(x2, y2);

    // Petits repères perpendiculaires aux deux extrémités du segment
    const dx = x2 - x1;
    const dy = y2 - y1;
    const segLen = Math.hypot(dx, dy);
    if (segLen > 1) {
      const capLen = 7 * dpr;
      const nx = (-dy / segLen) * capLen;
      const ny = (dx / segLen) * capLen;
      this.ctx.moveTo(x1 - nx, y1 - ny);
      this.ctx.lineTo(x1 + nx, y1 + ny);
      this.ctx.moveTo(x2 - nx, y2 - ny);
      this.ctx.lineTo(x2 + nx, y2 + ny);
    }

    this.ctx.strokeStyle = "white";
    this.ctx.lineWidth = 2 * dpr;
    this.ctx.stroke();
    this.ctx.closePath();

    // Légende de la distance réelle au milieu du segment (une fois posé)
    if (!isDrawing && segLen >= 30 * dpr && typeof this.ctx.fillText === "function") {
      const rawScaleVal = $("#scale-input")?.value;
      const cleanVal = typeof rawScaleVal === "string" ? rawScaleVal.trim().replace(",", ".") : rawScaleVal;
      const numVal = parseFloat(cleanVal);
      if (isNumber(cleanVal) && Number.isFinite(numVal) && numVal > 0) {
        const labelText = `${String(rawScaleVal).trim()} m`;
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        let nx = -dy / segLen;
        let ny = dx / segLen;
        // Orienter le décalage vers le haut pour éviter de chevaucher le segment par dessous
        if (ny > 0) {
          nx = -nx;
          ny = -ny;
        }
        const offset = 12 * dpr;
        this.ctx.font = `600 ${Math.round(13 * dpr)}px Inter, sans-serif`;
        this.ctx.textAlign = "center";
        this.ctx.textBaseline = "middle";
        this.ctx.shadowBlur = 4 * dpr;
        this.ctx.fillStyle = "white";
        this.ctx.fillText(labelText, mx + nx * offset, my + ny * offset);
      }
    }

    this.ctx.restore();
  }

  toggleMagnifier(){
    if(this.magnifier){
      $("#magnifier-button").classList.remove("is-active");
      this.magnifier = false;
    } else {
      $("#magnifier-button").classList.add("is-active");
      this.magnifier = true;
    }

    this.drawFrame(this.currentFrame);
  }

  firstFrame(){
    this.setFrame(this.measurement.originFrame);
  }

  previousFrame(){
    const origin = this.measurement?.originFrame ?? 0;
    if(this.currentFrame > origin){this.setFrame(this.currentFrame - 1);}
  }

  nextFrame(){
    if(this.currentFrame < this.decodedVideo.frames.length - 1){this.setFrame(this.currentFrame + 1);}
  }

  lastFrame(){
    this.setFrame(this.decodedVideo.frames.length - 1);
  }

  setFrame(id, _pause = true){
    if (id < this.measurement.originFrame){
      id = this.measurement.originFrame;
    }
    if(_pause){
      this.pause();
    }
    this.currentFrame = id;
    this.currentPoint = 0;

    // Mise à jour du tableau
    this.measurement.selectRow(this.currentFrame, _pause);

    this.updateScrubber();
    this.drawFrame(this.currentFrame);
  }

  resetCurrentPoint(){
    this.currentPoint = 0;
  }

  clearRow(index = this.currentFrame){
    this.measurement.clearRow(index);
    if(index === this.currentFrame){
      this.currentPoint = 0;
    }
    this.drawFrame(this.currentFrame);
  }

  undoLastPoint() {
    if (!this.measurement || !this.measurement.series || this.measurement.series.length < 3) return;

    const origin = (typeof this.measurement.originFrame === 'number')
      ? this.measurement.originFrame
      : 0;
    const maxPoints = (this.measurement.series.length - 1) / 2;

    // Vérifie si l'image courante possède au moins un point saisi
    let lastPointIndex = -1;
    for (let p = maxPoints - 1; p >= 0; p--) {
      const val = this.measurement.series[(p * 2) + 1]?.[this.currentFrame];
      if (val !== "" && val !== null && val !== undefined) {
        lastPointIndex = p;
        break;
      }
    }

    if (lastPointIndex >= 0) {
      if (lastPointIndex === 0) {
        this.clearRow(this.currentFrame);
      } else {
        this.measurement.series[(lastPointIndex * 2) + 1][this.currentFrame] = "";
        this.measurement.series[(lastPointIndex * 2) + 2][this.currentFrame] = "";
        this.measurement.updateRow(this.currentFrame);
        this.currentPoint = lastPointIndex;
        this.drawFrame(this.currentFrame);
      }
      return;
    }

    // Si l'image courante n'a aucun point saisi, cherche en reculant
    for (let f = this.currentFrame - 1; f >= origin; f--) {
      let lastP = -1;
      for (let p = maxPoints - 1; p >= 0; p--) {
        const val = this.measurement.series[(p * 2) + 1]?.[f];
        if (val !== "" && val !== null && val !== undefined) {
          lastP = p;
          break;
        }
      }

      if (lastP >= 0) {
        this.setFrame(f);
        if (lastP === 0) {
          this.clearRow(f);
        } else {
          this.measurement.series[(lastP * 2) + 1][f] = "";
          this.measurement.series[(lastP * 2) + 2][f] = "";
          this.measurement.updateRow(f);
          this.currentPoint = lastP;
          this.drawFrame(f);
        }
        break;
      }
    }
  }

  getFrameTime(index) {
    if (!this.decodedVideo) return 0;
    if (this.decodedVideo.timestamps && this.decodedVideo.timestamps.length > index && typeof this.decodedVideo.timestamps[index] === "number") {
      return this.decodedVideo.timestamps[index] * 1000;
    }
    const frameCount = (this.decodedVideo.frames && this.decodedVideo.frames.length) ? this.decodedVideo.frames.length : 0;
    if (frameCount > 0 && typeof this.decodedVideo.duration === "number" && this.decodedVideo.duration > 0) {
      return index * (this.decodedVideo.duration / frameCount);
    }
    return index * (1000 / 30);
  }

  getFrameInterval(index) {
    return Math.max(0, this.getFrameTime(index + 1) - this.getFrameTime(index));
  }

  play(){
    if (!this.decodedVideo || !this.decodedVideo.frames || this.decodedVideo.frames.length === 0) {
      return;
    }

    if (this.currentFrame >= this.decodedVideo.frames.length - 1) {
      const startFrame = (this.measurement && typeof this.measurement.originFrame === "number")
        ? this.measurement.originFrame
        : 0;
      this.setFrame(startFrame, false);
    }

    $("#play-button").classList.add("is-hidden");
    $("#pause-button").classList.remove("is-hidden");

    this.pauseFlag = false;
    this.playbackStartTime = performance.now();
    this.playbackStartFrameTime = this.getFrameTime(this.currentFrame);
    this.dateOrigin = this.playbackStartTime;

    if (this.animationFrameRequest) {
      cancelAnimationFrame(this.animationFrameRequest);
    }
    this.animationFrameRequest = requestAnimationFrame(this.playing);
  }

  pause(){
    $("#pause-button").classList.add("is-hidden");
    $("#play-button").classList.remove("is-hidden");

    this.pauseFlag = true;
    if (this.animationFrameRequest) {
      cancelAnimationFrame(this.animationFrameRequest);
      this.animationFrameRequest = null;
    }
  }

  playing = () => {
    if (!this.decodedVideo || !this.decodedVideo.frames || this.decodedVideo.frames.length === 0) {
      this.pause();
      return;
    }

    if (this.currentFrame < this.decodedVideo.frames.length - 1 && this.pauseFlag === false) {
      const now = performance.now();
      const elapsed = now - this.playbackStartTime;
      const targetVideoTime = this.playbackStartFrameTime + elapsed;

      let targetFrame = this.currentFrame;
      while (
        targetFrame < this.decodedVideo.frames.length - 1 &&
        this.getFrameTime(targetFrame + 1) <= targetVideoTime
      ) {
        targetFrame++;
      }

      if (targetFrame !== this.currentFrame) {
        this.setFrame(targetFrame, false);
      }

      if (this.currentFrame >= this.decodedVideo.frames.length - 1) {
        this.pause();
      } else {
        this.animationFrameRequest = requestAnimationFrame(this.playing);
      }
    } else {
      this.pause();
    }
  }

  resize(){
    const containerW = this.videoContainer.offsetWidth;
    const containerH = this.videoContainer.offsetHeight;
    if (!containerW || !containerH) return;

    let videoContainerRatio = containerH / containerW;

    if(this.decodedVideo != null){
      let videoRatio = this.decodedVideo.height / this.decodedVideo.width;
      const dpr = (typeof window !== "undefined" && Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0)
        ? Math.min(window.devicePixelRatio, 3)
        : 1;
      this.dpr = dpr;

      let cssWidth, cssHeight;
      if (videoContainerRatio < videoRatio) {
        // Ajustement en hauteur
        cssWidth = containerH / videoRatio;
        cssHeight = containerH;

        // Alignement horizontal
        let left = (containerW - cssWidth) / 2;
        this.videoCanvas.style.left = left.toString() + "px";
        this.videoCanvas.style.top = "0px";
      } else {
        // Ajustement en largeur
        cssWidth = containerW;
        cssHeight = containerW * videoRatio;
        // Alignement vertical
        let top = (containerH - cssHeight) / 2;
        this.videoCanvas.style.top = top.toString() + "px";
        this.videoCanvas.style.left = "0px";
      }

      this.videoCanvas.style.width = `${cssWidth}px`;
      this.videoCanvas.style.height = `${cssHeight}px`;
      this.videoCanvas.width = Math.max(1, Math.round(cssWidth * dpr));
      this.videoCanvas.height = Math.max(1, Math.round(cssHeight * dpr));

      this.drawFrame(this.currentFrame);
    }
  }

  getCanvasCoordinates(ev) {
    const rect = this.videoCanvas.getBoundingClientRect();
    const rectWidth = (rect && rect.width > 0) ? rect.width : (this.videoCanvas.width || 1);
    const rectHeight = (rect && rect.height > 0) ? rect.height : (this.videoCanvas.height || 1);
    const left = (rect && typeof rect.left === "number") ? rect.left : 0;
    const top = (rect && typeof rect.top === "number") ? rect.top : 0;
    const clientX = (ev && typeof ev.clientX === "number") ? ev.clientX : 0;
    const clientY = (ev && typeof ev.clientY === "number") ? ev.clientY : 0;

    const normX = (clientX - left) / rectWidth;
    const normY = (clientY - top) / rectHeight;

    const point = {
      x: normX * this.videoCanvas.width,
      y: normY * this.videoCanvas.height
    };

    const distPoint = {
      x: normX - 0.5,
      y: normY - 0.5
    };

    return { point, distPoint };
  }

  onMouseMove = (ev) => {
    this.isMouseOverCanvas = true;
    const { point, distPoint } = this.getCanvasCoordinates(ev);
    this.point = point;
    this.distPoint = distPoint;

    // Mise à jour de l'affichage des coordonnées
    const scaleX = this.measurement.scale.getOrientedScaleX();
    const scaleY = this.measurement.scale.getOrientedScaleY(this.measurement.aspectRatio);
    
    const digits = this.measurement.maxDigits;
    const x = (((this.distPoint.x + 0.5) - this.measurement.scale.origin.x) * scaleX).toFixed(digits);
    const y = (((this.distPoint.y + 0.5) - this.measurement.scale.origin.y) * scaleY).toFixed(digits);

    if(this.measurement.scale.isCalibrated){
      // Une échelle a été définie
      $("#x-coord-label").innerHTML = "X : " + x + " m";
      $("#y-coord-label").innerHTML = "Y : " + y + " m";
    } else{
      $("#x-coord-label").innerHTML = "X : " + x;
      $("#y-coord-label").innerHTML = "Y : " + y;
    }

    // On redessine uniquement si la loupe est active ou si on est en train de tracer l'échelle (pour voir le trait en direct)
    if (this.magnifier === true || this.segment.x1 != null) {
      this.drawFrame(this.currentFrame);
    }
  }

  onMouseLeave = () => {
    this.isMouseOverCanvas = false;
    if (this.magnifier === true) {
      this.drawFrame(this.currentFrame);
    }
  }

  onClick = (ev) => {
    // Ne pas autoriser le pointage pendant la lecture
    if (this.pauseFlag === false) {
      return;
    }

    if ($("#etalonnage-button")?.classList.contains("is-active")) {
      showToast("Passez dans l'onglet « Mesures » pour pointer les positions.", "is-info", 2500);
      return;
    }

    const maxPoints = (this.measurement.series.length - 1) / 2;
    if (this.currentPoint >= maxPoints) {
      this.currentPoint = 0;
    }

    const { distPoint } = this.getCanvasCoordinates(ev);

    this.measurement.changeValue(this.currentFrame, this.currentPoint, distPoint.x + 0.5, distPoint.y + 0.5);
    this.videoCanvas.style.cursor = "crosshair";


    if(this.currentPoint < ((this.measurement.series.length - 1) / 2) - 1){
      this.currentPoint++;
      this.drawFrame(this.currentFrame);
    } else {
      const step = this.frameStep || 1;
      const nextTarget = this.currentFrame + step;
      if (nextTarget < this.decodedVideo.frames.length) {
        this.setFrame(nextTarget);
      } else {
        this.currentPoint = 0;
        this.drawFrame(this.currentFrame);
        const isLastFrame = this.currentFrame >= this.decodedVideo.frames.length - 1;
        const msg = isLastFrame
          ? "Dernière image atteinte : pointage terminé."
          : `Fin de la vidéo atteinte (pas de ${step} images).`;
        showToast(msg, "is-info", 2500);
      }
    }

  }

  handleKeydown = (e) => {
    if (!e) return;

    // Ne rien faire si aucune vidéo n'est chargée
    if (!this.decodedVideo || !this.decodedVideo.frames || this.decodedVideo.frames.length === 0) {
      return;
    }

    // Ne rien faire si l'utilisateur est en train d'écrire dans un champ
    const activeElement = document.activeElement;
    const activeTagName = activeElement ? activeElement.tagName.toLowerCase() : '';
    const isTyping = activeTagName === 'input' || 
                     activeTagName === 'textarea' || 
                     activeTagName === 'select' || 
                     (activeElement && activeElement.isContentEditable);
    if (isTyping) return;

    // Ne rien faire si une modale est actuellement ouverte
    if (document.querySelector && document.querySelector('.modal.is-active')) return;

    // Ignorer si un mode de sélection d'origine ou d'étalonnage est en cours
    if (this.isCalibrating) return;

    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      this.undoLastPoint();
      return;
    }

    // Ignorer les combinaisons avec Ctrl, Alt ou Meta
    if (e.ctrlKey || e.altKey || e.metaKey) return;

    switch (e.key) {
      case 'Delete':
      case 'Backspace':
        e.preventDefault();
        this.clearRow(this.currentFrame);
        break;

      case 'ArrowRight':
      case 'ArrowDown':
        e.preventDefault();
        if (e.shiftKey) {
          const target = Math.min(this.decodedVideo.frames.length - 1, this.currentFrame + 10);
          this.setFrame(target);
        } else {
          this.nextFrame();
        }
        break;

      case 'ArrowLeft':
      case 'ArrowUp':
        e.preventDefault();
        if (e.shiftKey) {
          const origin = (this.measurement && typeof this.measurement.originFrame === 'number')
            ? this.measurement.originFrame
            : 0;
          const target = Math.max(origin, this.currentFrame - 10);
          this.setFrame(target);
        } else {
          this.previousFrame();
        }
        break;

      case 'PageDown':
        e.preventDefault();
        this.setFrame(Math.min(this.decodedVideo.frames.length - 1, this.currentFrame + 10));
        break;

      case 'PageUp': {
        e.preventDefault();
        const origin = (this.measurement && typeof this.measurement.originFrame === 'number')
          ? this.measurement.originFrame
          : 0;
        this.setFrame(Math.max(origin, this.currentFrame - 10));
        break;
      }

      case 'Home':
        e.preventDefault();
        this.firstFrame();
        break;

      case 'End':
        e.preventDefault();
        this.lastFrame();
        break;

      case 'l':
      case 'L':
      case 'm':
      case 'M':
        e.preventDefault();
        this.toggleMagnifier();
        break;

      case ' ': // Espace (Lecture / Pause)
        e.preventDefault();
        if (this.pauseFlag) {
          this.play();
        } else {
          this.pause();
        }
        break;
    }
  }

  // Annulation du mode origine via Échap
  originModeKeyboardShortcut = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      this.exitOriginMode();
    }
  }

  enterOriginMode(_type){
    if (this.isScaleMode) {
      this.exitScaleMode();
    }
    this.originFlag = _type;
    $("#canvas-shadow").style.display= "block";
    this.videoCanvas.style.zIndex = "100";
    this._setCalibrationHint("Cliquez sur la vidéo pour placer l'origine des axes — Échap pour annuler");

    $("#canvas-shadow").addEventListener("click", this.exitOriginMode);
    this.videoCanvas.removeEventListener("click", this.onClick);
    this.videoCanvas.addEventListener("click", this.onOriginClick);

    // Raccourci clavier Échap
    document.addEventListener("keydown", this.originModeKeyboardShortcut);
  }

  exitOriginMode = () => {
    $("#canvas-shadow").style.display= "none";
    $("#canvas-shadow").removeEventListener("click", this.exitOriginMode);

    this.videoCanvas.addEventListener("click", this.onClick);
    this.videoCanvas.removeEventListener("click", this.onOriginClick);

    this.videoCanvas.style.zIndex = "auto";

    this.videoCanvas.style.cursor = "crosshair";
    this.originFlag = "none";
    this._setCalibrationHint(null);

    // Suppression du raccourci clavier
    document.removeEventListener("keydown", this.originModeKeyboardShortcut);
    this.drawFrame(this.currentFrame);
  }

  onOriginClick = (ev) => {
    const { distPoint } = this.getCanvasCoordinates(ev);

    console.log(this.measurement.scale.origin.type, this.originFlag);
    this.measurement.scale.origin.type = this.originFlag;
    console.log(this.measurement.scale.origin.type, this.originFlag);

    this.measurement.scale.origin.x = distPoint.x + 0.5;
    this.measurement.scale.origin.y = distPoint.y + 0.5;

    $("#topright").classList.remove("is-active");
    $("#topleft").classList.remove("is-active");
    $("#downright").classList.remove("is-active");
    $("#downleft").classList.remove("is-active");

    $("#"+this.originFlag).classList.add("is-active");

    this.measurement.updateTable();

    this.drawFrame(this.currentFrame);
    this.exitOriginMode();
  }

  // Annulation du mode étalonnage via Échap
  scaleModeKeyboardShortcut = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      this.exitScaleMode();
    }
  }

  enterScalenMode(_type){
    if (this.originFlag !== "none") {
      this.exitOriginMode();
    }
    this.isScaleMode = true;
    $("#canvas-shadow").style.display= "block";
    this.videoCanvas.style.zIndex = "100";
    this._setCalibrationHint("Cliquez le 1er point du segment d'étalonnage — Échap pour annuler");

    $("#segment-button").classList.add("is-active");

    $("#canvas-shadow").addEventListener("click", this.exitScaleMode);
    this.videoCanvas.removeEventListener("click", this.onClick);
    this.videoCanvas.addEventListener("click", this.onScaleClick);

    // Raccourci clavier Échap
    document.addEventListener("keydown", this.scaleModeKeyboardShortcut);
  }

  exitScaleMode = () => {
    this.isScaleMode = false;
    $("#canvas-shadow").style.display= "none";
    $("#canvas-shadow").removeEventListener("click", this.exitScaleMode);

    $("#segment-button").classList.remove("is-active");

    this.videoCanvas.addEventListener("click", this.onClick);
    this.videoCanvas.removeEventListener("click", this.onScaleClick);

    this.videoCanvas.style.zIndex = "auto";

    this.segment.x1 = null;
    this.segment.x2 = null;
    this.segment.y1 = null;
    this.segment.y2 = null;
    this._setCalibrationHint(null);

    // Suppression du raccourci clavier
    document.removeEventListener("keydown", this.scaleModeKeyboardShortcut);
    this.drawFrame(this.currentFrame);
  }

  onScaleClick = (ev) => {
    const { distPoint } = this.getCanvasCoordinates(ev);

    if(this.segment.x1 == null){
      this.segment.x1 = distPoint.x + 0.5;
      this.segment.y1 = distPoint.y + 0.5;
      this._setCalibrationHint("Cliquez le 2e point du segment d'étalonnage — Échap pour annuler");
    } else{
      const x2 = distPoint.x + 0.5;
      const y2 = distPoint.y + 0.5;

      const safeRatio = Number.isFinite(this.measurement.aspectRatio) && this.measurement.aspectRatio > 0 ? this.measurement.aspectRatio : 1;
      const dx = x2 - this.segment.x1;
      const dy = (y2 - this.segment.y1) / safeRatio;
      const dist = Math.hypot(dx, dy);

      // Si l'utilisateur clique deux fois au même endroit ou très près
      if (dist <= 1e-4) {
        showToast("Le segment d'étalonnage est trop court.", "is-warning");
        return;
      }

      this.segment.x2 = x2;
      this.segment.y2 = y2;

      this.measurement.scale.scaleSegment.x1 = this.segment.x1;
      this.measurement.scale.scaleSegment.y1 = this.segment.y1;
      this.measurement.scale.scaleSegment.x2 = this.segment.x2;
      this.measurement.scale.scaleSegment.y2 = this.segment.y2;

      this.measurement.updateTable();

      this.drawFrame(this.currentFrame);
      this.exitScaleMode();

      const scaleInput = $("#scale-input");
      if (scaleInput && typeof scaleInput.focus === "function") {
        scaleInput.focus();
        try {
          scaleInput.select();
        } catch (e) {}
      }
    }
  }

  setOriginFrame(id) {
    if(isNumber(id) == true){
      if(id >=0 && id < this.measurement.series[0].length){
        //this.measurement.originFrame = id
        this.measurement.setOriginFrame(id);
        this.setFrame(this.currentFrame); // Recalage de l'image courante
        console.log("originframe : " , id)
      } 
    }
  }

}
