import {Serie, downloadFile, exportToPW, exportToCSV, exportToRW3, showToast, isNumber, alertModal} from "../../common/common.js"

const $ = document.querySelector.bind(document);

/**
 * Arrondit de manière sécurisée une valeur numérique à n décimales.
 * Ne pollue pas Number.prototype et protège contre NaN, Infinity, null, undefined et "".
 * @param {number|string} val - Valeur à arrondir.
 * @param {number} [n=0] - Nombre de décimales.
 * @param {string|number|null} [fallback=""] - Valeur renvoyée si val est invalide ou vide.
 * @returns {number|string} Valeur arrondie ou repli.
 */
export function round(val, n = 0, fallback = "") {
  if (val === "" || val === null || val === undefined) {
    return fallback;
  }
  let num;
  if (typeof val === "number") {
    num = val;
  } else if (typeof val === "string") {
    const s = val.trim().replace(",", ".");
    if (s === "") return fallback;
    num = Number(s);
  } else {
    num = Number(val);
  }
  if (!Number.isFinite(num)) {
    return fallback;
  }
  if (num === 0) return 0;
  const decimals = Number.isInteger(n) && n >= 0 ? n : 0;
  const d = Math.pow(10, decimals);
  const sign = num < 0 ? -1 : 1;
  return (sign * Math.round((Math.abs(num) + Number.EPSILON) * d)) / d;
}

/*----------------------------------------------------------------------------------------------
--------------------------------------------MEASUREMENT-----------------------------------------
----------------------------------------------------------------------------------------------*/
export default class MEASUREMENT {
  constructor() {
    this.tableHead = $("#table-head");
    this.tableBody = $("#table-body");
    this.series = [];
    this.player = null;

    this.originFrame = 0;
    this.aspectRatio = 1; // Stockage du ratio de la vidéo

    this.maxDigits = 4;

    this.scale = {
      _value : 1,

      get value(){
        return this._value;
      },

      get isCalibrated(){
        return Boolean(this.scaleSegment &&
          this.scaleSegment.x1 != null &&
          this.scaleSegment.y1 != null &&
          this.scaleSegment.x2 != null &&
          this.scaleSegment.y2 != null);
      },

      set value(v){
        if(Number.isFinite(v) && v > 0){
          this._value = v;
        }
      },

      scaleSegment : {
        x1 : null,
        y1 : null,
        x2 : null,
        y2 : null
      },

      origin : {
        type: "topright",
        x: 0,
        y: 1
      },

      getOrientedScaleX(){
        // "right" signifie que l'axe X est positif vers la droite
        const val = Number.isFinite(this.value) && this.value > 0 ? this.value : 1;
        let scale = this.origin.type.includes("right") ? val : 0 - val;
        return scale;
      },

      getOrientedScaleY(ratio){
        // "top" signifie que l'axe Y est positif vers le haut.
        // Comme le canvas augmente vers le bas, on inverse le signe.
        // On divise par le ratio pour compenser la normalisation (0 à 1) sur la hauteur.
        const safeRatio = Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
        const val = Number.isFinite(this.value) && this.value > 0 ? this.value : 1;
        let baseScale = this.origin.type.includes("top") ? 0 - val : val;
        return baseScale / safeRatio;
      },

      init(){
        this.value = 1;
        this.origin = {
          type: "topright",
          x: 0,
          y: 1
        }
        this.scaleSegment = {
          x1 : null,
          y1 : null,
          x2 : null,
          y2 : null
        }
      },

      update(ratio, d){
        if(this.scaleSegment.x1 == null || this.scaleSegment.x2 == null || this.scaleSegment.y1 == null || this.scaleSegment.y2 == null){
          this.value = 1;
          return;
        }

        const safeRatio = Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
        // Calcul de la distance réelle en tenant compte du ratio d'aspect
        // On divise la composante Y par le ratio pour ramener les unités à l'échelle de la largeur
        const dx = this.scaleSegment.x2 - this.scaleSegment.x1;
        const dy = (this.scaleSegment.y2 - this.scaleSegment.y1) / safeRatio;
        const dist = Math.hypot(dx, dy);

        // Seuil minimal pour éviter la division par zéro ou une distance quasi-nulle
        const MIN_DIST = 1e-5;
        if(dist <= MIN_DIST){
          // Segment nul ou quasi-nul : invalide, on réinitialise les coordonnées du segment
          this.scaleSegment.x1 = null;
          this.scaleSegment.y1 = null;
          this.scaleSegment.x2 = null;
          this.scaleSegment.y2 = null;
          this.value = 1;
          return;
        }

        const scaleInputElement = $("#scale-input");
        const rawScaleVal = d !== undefined ? d : (scaleInputElement ? scaleInputElement.value : "");
        const cleanScaleVal = typeof rawScaleVal === "string" ? rawScaleVal.trim().replace(",", ".") : rawScaleVal;
        if(isNumber(cleanScaleVal)){
          const scaleInput = typeof cleanScaleVal === "number" ? cleanScaleVal : parseFloat(cleanScaleVal);
          if(Number.isFinite(scaleInput) && scaleInput > 0){
            const calculatedValue = scaleInput / dist;
            if(Number.isFinite(calculatedValue) && calculatedValue > 0){
              this.value = calculatedValue;
            }
          }
        }

        if(!Number.isFinite(this.value) || this.value <= 0){
          this.value = 1;
        }
      }
    }
  }   

  get isCalibrated(){
    return Boolean(this.scale && this.scale.isCalibrated);
  }

  /**
   * Vérifie que la distance d'étalonnage (#scale-input) est valide.
   * Retourne toujours true si aucun segment d'étalonnage n'a été tracé.
   * @returns {boolean}
   */
  hasValidScaleInput(){
    if(!this.isCalibrated) return true;
    const scaleInputEl = $("#scale-input");
    if(!scaleInputEl) return true;
    const rawVal = scaleInputEl.value;
    const cleanVal = typeof rawVal === "string" ? rawVal.trim().replace(",", ".") : rawVal;
    const val = parseFloat(cleanVal);
    return isNumber(cleanVal) && Number.isFinite(val) && val > 0;
  }

  updateUnits(){
    const unit = this.isCalibrated ? "m" : "";
    for(let i = 1; i < this.series.length; i++){
      this.series[i].unit = unit;
    }
  }

  buildTableHead(){
    if(!this.tableHead) return;
    let ppf = (this.series.length - 1) / 2;
    this.tableHead.innerHTML = "";

    const unitSuffix = this.isCalibrated ? " (m)" : "";

    let titleRow = document.createElement('tr');
    let cell = document.createElement('th');
    cell.innerHTML = "n°";
    cell.classList.add("has-text-centered");
    titleRow.appendChild(cell);

    let cell2 = document.createElement('th');
    cell2.innerHTML = "t (s)";
    cell2.classList.add("has-text-centered");
    titleRow.appendChild(cell2);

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

    for(let i = 1; i < ppf + 1; i++){
      let cellx = document.createElement('th');
      cellx.classList.add("has-text-centered");
      cellx.innerHTML = ppf > 1 ? "x" + i + unitSuffix : "x" + unitSuffix;

      let celly = document.createElement('th');
      celly.classList.add("has-text-centered");
      celly.innerHTML = ppf > 1 ? "y" + i + unitSuffix : "y" + unitSuffix;

      if (ppf > 1) {
        const color = POINT_COLORS[(i - 1) % POINT_COLORS.length];
        cellx.style.color = color;
        celly.style.color = color;
      }

      titleRow.appendChild(cellx);
      titleRow.appendChild(celly);
    }

    this.tableHead.appendChild(titleRow);
  }

  init(_decodedVideo, player){
    // Initialisation
    this.player = player;
    this.series = [];
    
    // Calcul et stockage du ratio d'aspect (Largeur / Hauteur)
    this.aspectRatio = _decodedVideo.width / _decodedVideo.height;

    this.scale.init();
    
    $("#ppf-input").value = 1;
    $("#scale-input").value = 1;
    $("#scale-input")?.classList?.remove("has-background-danger");
    if ($("#frame-step-input")) $("#frame-step-input").value = 1;

    const topright = $("#topright");
    if(topright && topright.classList){
      topright.classList.add("is-active");
      $("#topleft")?.classList.remove("is-active");
      $("#downright")?.classList.remove("is-active");
      $("#downleft")?.classList.remove("is-active");
    }

    const unit = this.isCalibrated ? "m" : "";
    this.series.push(new Serie("t","s"));
    this.series.push(new Serie("x", unit));
    this.series.push(new Serie("y", unit));

    _decodedVideo.frames.forEach((value,i)=>{
      this.series[0][i] = (_decodedVideo.timestamps && _decodedVideo.timestamps[i] !== undefined)
        ? _decodedVideo.timestamps[i]
        : (_decodedVideo.duration / _decodedVideo.frames.length) * i / 1000;
      this.series[1][i] = "";
      this.series[2][i] = "";
    });

    this.originFrame = 0;
    $("#origin-frame-input").max = this.series[0].length;
    $("#origin-frame-input").value = 1;

    this.buildTable(player);
  }

  buildTable(player){
    const activePlayer = player || this.player;
    let ppf = (this.series.length - 1) / 2;
    this.buildTableHead();
    this.tableBody.innerHTML="";

    // Mise en cache des libellés du tableau
    this.labelsCache = [];

    const fragment = document.createDocumentFragment();

    this.series[0].forEach((value,i) => {
      let row = document.createElement('tr');
      this.labelsCache[i] = { t: null, x: [], y: [] };

      // Colonne des numéros d'images
      let cell = document.createElement('td');
      let label = document.createElement('label');
      label.textContent = i + 1;
      cell.appendChild(label);
      row.appendChild(cell);

      // Colonne de temps
      let tcell = document.createElement('td');
      let tlabel = document.createElement('label');
      tlabel.id = "t" + i;
      tlabel.textContent = round(this.series[0][i], 3);
      this.labelsCache[i].t = tlabel;
      tcell.appendChild(tlabel);
      row.appendChild(tcell)

      // Colonnes des coordonnées x et y
      for(let j = 1; j < ppf + 1; j++){
        let xcell = document.createElement('td');
        let xlabel = document.createElement('label');
        xlabel.id = "x" + j + i;
        this.labelsCache[i].x[j] = xlabel;
        xcell.appendChild(xlabel);
        row.appendChild(xcell)

        let ycell = document.createElement('td');
        let ylabel = document.createElement('label');
        ylabel.id = "y" + j + i;
        this.labelsCache[i].y[j] = ylabel;
        ycell.appendChild(ylabel);
        row.appendChild(ycell);
      }

      row.id = "row" + i;
      row.onclick = (e) =>{
        const rowIndex = parseInt(e.currentTarget.id.replace("row",""));
        if (rowIndex < this.originFrame) return;

        this.selectRow(rowIndex);
        if(activePlayer){
          activePlayer.setFrame(rowIndex);
        }
      }

      fragment.appendChild(row);
    });
    this.tableBody.appendChild(fragment);
  }

  selectRow(index, scroll = true){
    const previouslySelectedRow = $("tr.is-selected");
    if (previouslySelectedRow) {
      previouslySelectedRow.classList.remove("is-selected");
    }

    const row = $("#row" + index);
    if (row) {
      row.classList.add("is-selected");
      if (scroll && typeof row.scrollIntoView === "function") {
        row.scrollIntoView({ block: "nearest" });
      }
    }
  }

  clearRow(index){
    for(let i = 1; i < this.series.length; i++){
      this.series[i][index] = "";
    }
    if(this.player && (this.player.currentFrame === undefined || this.player.currentFrame === index)){
      this.player.currentPoint = 0;
    }
    this.updateRow(index);
  }

  // Méthode pour ne mettre à jour qu'une seule ligne
  updateRow(i) {
    let ppf = (this.series.length - 1) / 2;
    const scaleX = this.scale.getOrientedScaleX();
    const scaleY = this.scale.getOrientedScaleY(this.aspectRatio);

    if(!this.labelsCache || !this.labelsCache[i]) return;

    if(i < this.originFrame){
      this.labelsCache[i].t.textContent = "";
      for(let j = 1; j < ppf + 1; j++){
        this.labelsCache[i].x[j].textContent = "";
        this.labelsCache[i].y[j].textContent = "";
      } 
    } else{
      this.labelsCache[i].t.textContent = round(this.series[0][i] - this.series[0][this.originFrame], 3);
      for(let j = 1; j < ppf + 1; j++){
        this.labelsCache[i].x[j].textContent = round(this.series[((j - 1) * 2) + 1][i] === "" ? "" : this.series[((j - 1) * 2) + 1].get(i, this.scale.origin.x, scaleX), this.maxDigits);
        this.labelsCache[i].y[j].textContent = round(this.series[((j - 1) * 2) + 2][i] === "" ? "" : this.series[((j - 1) * 2) + 2].get(i, this.scale.origin.y, scaleY), this.maxDigits);
      }
    }
  }

  clearTable(){
    // 1. On efface les données en mémoire (boucle très rapide)
    for(let i = 0; i < this.series[0].length; i++){
      for(let j = 1; j < this.series.length; j++){
        this.series[j][i] = "";
      }
    }
    if(this.player){
      this.player.currentPoint = 0;
    }
    
    // 2. On met à jour le tableau HTML une seule fois
    this.updateTable();
  }

  setPointPerFrame(ppf, player){
    if(player){
      this.player = player;
    }
    if(!this.series || this.series.length === 0){
      return;
    }
    let currentPpf = (this.series.length - 1) / 2;
    if(ppf === currentPpf){
      return;
    }

    if(this.player){
      this.player.currentPoint = 0;
    }

    // Création de nouvelles séries si le nombre de points augmente
    if(ppf > currentPpf){
      const unit = this.isCalibrated ? "m" : "";
      for(let i = currentPpf; i < ppf; i++){
        let xSerie = new Serie("x", unit);
        let ySerie = new Serie("y", unit);
        xSerie.init(this.series[0].length, "");
        ySerie.init(this.series[0].length, "");
        this.series.push(xSerie);
        this.series.push(ySerie);
      }
    }
    const applyPpfChange = () => {
      if(ppf < currentPpf){
        this.series.splice(ppf * 2 + 1);
      }
      
      // Renommage des séries
      for(let i = 1; i < ppf + 1; i++){
        this.series[(i-1)*2+1].title = this.series.length > 3 ? "x" + i : "x";
        this.series[(i-1)*2+2].title = this.series.length > 3 ? "y" + i: "y";
      }

      if(this.player){
        this.player.currentPoint = 0;
      }

      // Mise à jour du tableau
      this.buildTable(this.player);
      this.updateTable();

      if(this.player){
        if(typeof this.player.currentFrame === "number"){
          this.selectRow(this.player.currentFrame, false);
        }
        if(typeof this.player.drawFrame === "function"){
          this.player.drawFrame(this.player.currentFrame);
        }
      }
    };

    // Réduction des séries si le nombre de points diminue
    if(ppf < currentPpf){
      let hasData = false;
      for(let i = ppf * 2 + 1; i < this.series.length; i++){
        for(let j = 0; j < this.series[i].length; j++){
          const val = this.series[i][j];
          if(val !== "" && val !== null && val !== undefined){
            hasData = true;
            break;
          }
        }
        if(hasData) break;
      }

      if(hasData){
        alertModal({
          type: "danger",
          title: "Réduction des points",
          body: "Vous allez réduire le nombre de points par image, ce qui effacera définitivement les données des objets excédentaires. Voulez-vous continuer ?",
          confirm: {
            label: "Continuer",
            type: "danger",
            cb: applyPpfChange
          },
          cancel: {
            label: "Annuler",
            cb: () => {
              const ppfInput = document.querySelector("#ppf-input");
              if(ppfInput){
                ppfInput.value = currentPpf;
              }
            }
          }
        });
        return;
      }
    }

    applyPpfChange();
  }

  setMaxDigits(_digits){
    if(isNumber(_digits) && _digits >= 0){
      this.maxDigits = parseInt(_digits);
      this.updateTable();
    } else {
      console.error("Invalid max digits value:", _digits);
      showToast("Valeur invalide pour le nombre de décimales.", "is-warning");
    }
  }

  changeValue(frameIndex, pointIndex, x, y){
    const xIndex = (pointIndex * 2) + 1;
    const yIndex = (pointIndex * 2) + 2;
    if(!this.series || !this.series[xIndex] || !this.series[yIndex]){
      console.warn(`changeValue: index de point ${pointIndex} hors limites pour series.length = ${this.series ? this.series.length : 0}`);
      return;
    }
    this.series[xIndex][frameIndex] = x;
    this.series[yIndex][frameIndex] = y;
    this.updateRow(frameIndex);
  }

  setOriginFrame(_id){
    this.originFrame = _id;
    this.updateTable();
  }

  updateTable(){
    let ppf = (this.series.length - 1) / 2;
    this.scale.update(this.aspectRatio); // Mise à jour avec le ratio
    this.updateUnits();
    this.buildTableHead();

    if(!this.tableBody || !this.tableBody.children || !this.labelsCache) return;

    const scaleX = this.scale.getOrientedScaleX();
    const scaleY = this.scale.getOrientedScaleY(this.aspectRatio);

    for(let i = 0; i < this.tableBody.children.length; i++){
      if(!this.labelsCache[i]) continue;
      const row = this.tableBody.children[i];
      if (row?.classList) {
        if (i < this.originFrame) row.classList.add("is-before-origin");
        else row.classList.remove("is-before-origin");
      }
      
      // Mise à jour des valeurs de temps
      if(i < this.originFrame){
        this.labelsCache[i].t.textContent = "";
      } else{
        this.labelsCache[i].t.textContent = round(this.series[0][i] - this.series[0][this.originFrame], 3);
      }

      // Mise à jour des valeurs x et y



      if(i < this.originFrame){
        for(let j = 1; j < ppf + 1; j++){
          this.labelsCache[i].x[j].textContent = "";
          this.labelsCache[i].y[j].textContent = "";
        } 
      } else{
        for(let j = 1; j < ppf + 1; j++){
          this.labelsCache[i].x[j].textContent = round(this.series[((j - 1) * 2) + 1][i] === "" ? "" : this.series[((j - 1) * 2) + 1].get(i, this.scale.origin.x, scaleX), this.maxDigits);
          this.labelsCache[i].y[j].textContent = round(this.series[((j - 1) * 2) + 2][i] === "" ? "" : this.series[((j - 1) * 2) + 2].get(i, this.scale.origin.y, scaleY), this.maxDigits);
        }
      }
    }
  }

  prepareDownloadData(){
    if(!this.series || this.series.length === 0 || !this.series[0]){
      return [];
    }

    this.scale.update(this.aspectRatio);
    this.updateUnits();

    let series = structuredClone(this.series);

    const scaleX = this.scale.getOrientedScaleX();
    const scaleY = this.scale.getOrientedScaleY(this.aspectRatio);

    // Définit les types pour afficher le bon graphique une fois les données importées dans Grapher
    series[0].type = "x";
    for(let j = 1; j < this.series.length; j++){
      series[j].type = "y";
    }
    
    for(let i = 0; i < this.series[0].length; i++){
      const isBeforeOrigin = i < this.originFrame;

      // Valeurs de temps
      if(isBeforeOrigin){
        series[0][i] = "";
      } else{
        series[0][i] = this.series[0][i] - this.series[0][this.originFrame];
      }

      // Valeurs x et y
      for(let j = 1; j < (this.series.length - 1) / 2 + 1; j++){
        const xIndex = ((j - 1) * 2) + 1;
        const yIndex = ((j - 1) * 2) + 2;
        
        const xVal = this.series[xIndex][i];
        const yVal = this.series[yIndex][i];

        series[xIndex][i] = (isBeforeOrigin || xVal === "" || xVal === undefined || xVal === null) 
          ? "" 
          : this.series[xIndex].get(i, this.scale.origin.x, scaleX);
          
        series[yIndex][i] = (isBeforeOrigin || yVal === "" || yVal === undefined || yVal === null) 
          ? "" 
          : this.series[yIndex].get(i, this.scale.origin.y, scaleY);
      }
    }

    return series;
  }

  getExportSeries(){
    const series = this.prepareDownloadData();
    if(!series || series.length === 0 || !series[0]){
      return series;
    }

    // On conserve les images à partir de originFrame où au moins un objet a été pointé
    const indicesToKeep = [];
    const numFrames = series[0].length;

    for(let i = 0; i < numFrames; i++){
      if(i < this.originFrame) continue;

      let hasAtLeastOnePoint = false;
      for(let j = 1; j < series.length; j++){
        const val = series[j][i];
        if(val !== "" && val !== undefined && val !== null){
          hasAtLeastOnePoint = true;
          break;
        }
      }

      if(hasAtLeastOnePoint){
        indicesToKeep.push(i);
      }
    }

    const filteredSeries = series.map(s => {
      const newS = structuredClone(s);
      newS.length = 0;
      indicesToKeep.forEach(idx => newS.push(s[idx]));
      return newS;
    });

    return filteredSeries;
  }

  downloadData(_type, _name, _options = {}){
    if(!this.hasValidScaleInput()){
      showToast("La distance d'étalonnage (d) est invalide. Veuillez saisir une valeur strictement positive.", "is-warning");
      return false;
    }

    let series = this.getExportSeries();
    if(!series || series.length === 0 || (series[0] && series[0].length === 0)){
      showToast("Aucune donnée à télécharger.", "is-warning");
      return false;
    }

    let file;
    if(_type === "pw"){
      file = exportToPW(series, {rowMustBeComplete : false}, "Tracker", "// Pointage PhyWeb Tracker");
    }
    if(_type === "csv"){
      const unitFormatSelect = typeof document !== 'undefined' ? document.querySelector("#csv-unit-format-select") : null;
      const unitFormat = _options.unitFormat || (unitFormatSelect ? unitFormatSelect.value : 'parentheses');
      file = exportToCSV(series, { rowMustBeComplete: false, unitFormat });
    }
    if(_type === "rw3"){
      file = exportToRW3(series, false, "Pointage PhyWeb Tracker");
    }
    downloadFile(file, _type, _name);
    return true;
  }

  exportToClipboard() {
    if(!this.hasValidScaleInput()){
      showToast("La distance d'étalonnage (d) est invalide. Veuillez saisir une valeur strictement positive.", "is-warning");
      return;
    }

    const series = this.getExportSeries();
    if(!series || series.length === 0 || (series[0] && series[0].length === 0)){
      showToast("Aucune donnée à copier.", "is-warning");
      return;
    }

    const csv = exportToCSV(series, { rowMustBeComplete: false, unitFormat: 'row', includeBOM: false });
    const cleanCsv = csv.replace(/^\uFEFF/, '');
    const tsvContent = cleanCsv.replace(/;/g, '\t');

    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(tsvContent).then(() => {
        showToast("Données copiées dans le presse-papiers !", "is-success");
      }).catch(err => {
        console.error("Erreur lors de la copie : ", err);
        showToast("Erreur lors de la copie.", "is-danger");
      });
    }

    // Repli pour les contextes HTTP non sécurisés (ex: intranet d'établissement)
    try {
      if (typeof document !== 'undefined' && document.body && typeof document.execCommand === 'function') {
        const textarea = document.createElement('textarea');
        textarea.value = tsvContent;
        textarea.setAttribute?.('readonly', '');
        if (textarea.style) {
          textarea.style.position = 'fixed';
          textarea.style.opacity = '0';
          textarea.style.pointerEvents = 'none';
        }
        document.body.appendChild(textarea);
        textarea.select?.();
        const copied = document.execCommand('copy');
        textarea.remove?.();
        if (copied) {
          showToast("Données copiées dans le presse-papiers !", "is-success");
          return Promise.resolve();
        }
      }
    } catch (err) {
      console.error("Erreur lors de la copie (repli) : ", err);
    }

    showToast("Impossible de copier dans le presse-papiers dans ce contexte navigateur.", "is-danger");
    return Promise.resolve();
  }
}