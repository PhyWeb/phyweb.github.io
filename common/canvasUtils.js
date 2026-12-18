/**
 * Utilitaires partagés pour les applets Canvas 2D avec export HD
 * (chromatographie, optique, spectres).
 */

export function drawLineOnContext(ctx, x1, y1, x2, y2, color = "black", width = 1, dash = []) {
  ctx.beginPath();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(dash);
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.setLineDash([]);
}

export function createDeferredTextRenderer(ctx, {
  defaultFont = "16px Arial",
  haloWidth = 4,
  haloColor = "rgba(255, 255, 255, 0.9)"
} = {}) {
  let pendingTexts = [];

  function drawText(text, x, y, color = "black", font = defaultFont, align = "center", baseline = "middle", withHalo = true) {
    pendingTexts.push({ text, x, y, color, font, align, baseline, withHalo });
  }

  function flushTexts() {
    for (const t of pendingTexts) {
      ctx.font = t.font;
      ctx.textAlign = t.align;
      ctx.textBaseline = t.baseline;
      if (t.withHalo) {
        ctx.lineJoin = "round";
        ctx.miterLimit = 2;
        ctx.lineWidth = haloWidth;
        ctx.strokeStyle = haloColor;
        ctx.strokeText(t.text, t.x, t.y);
      }
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
    }
    pendingTexts = [];
  }

  return { drawText, flushTexts };
}

export function createCanvasExporter({
  canvas,
  getScale,
  setScale,
  exportScale = 3,
  prepareRender,
  renderAfterEmpty,
  setEmptyGrid,
  setExportingHD,
  downloadFilename = "export_HD.png",
  emptyDownloadFilename = "grille_vierge_HD.png",
  copySuccessMsg = "Image HD copiée !",
  emptyCopySuccessMsg = "Grille vierge copiée !",
  notify = (msg, type) => window.showToast?.(msg, type)
}) {
  function withHDExport(exportAction) {
    setExportingHD?.(true);
    const savedScale = getScale();
    setScale(exportScale);
    prepareRender();
    try {
      exportAction();
    } finally {
      setScale(savedScale);
      setExportingHD?.(false);
      prepareRender();
    }
  }

  function copyToClipboard(successMsg = copySuccessMsg) {
    if (!navigator.clipboard || !navigator.clipboard.write || typeof ClipboardItem === "undefined") {
      notify("Presse-papier inaccessible dans ce contexte. Utilisez le bouton 'PNG'.", "is-warning");
      return;
    }

    let dataUrl;
    withHDExport(() => {
      dataUrl = canvas.toDataURL("image/png");
    });

    const blobPromise = fetch(dataUrl).then(res => res.blob());
    const item = new ClipboardItem({ "image/png": blobPromise });

    navigator.clipboard.write([item])
      .then(() => notify(successMsg, "is-success"))
      .catch(() => notify("Erreur lors de la copie. Utilisez le bouton 'PNG'.", "is-danger"));
  }

  function downloadDataUrl(filename) {
    withHDExport(() => {
      const link = document.createElement("a");
      link.download = filename;
      link.href = canvas.toDataURL("image/png");
      link.click();
    });
  }

  function copyEmptyGrid() {
    setEmptyGrid?.(true);
    try {
      copyToClipboard(emptyCopySuccessMsg);
    } finally {
      setEmptyGrid?.(false);
      renderAfterEmpty?.();
    }
  }

  function downloadImage() {
    downloadDataUrl(downloadFilename);
  }

  function downloadEmptyGrid() {
    setEmptyGrid?.(true);
    try {
      downloadDataUrl(emptyDownloadFilename);
    } finally {
      setEmptyGrid?.(false);
      renderAfterEmpty?.();
    }
  }

  return {
    withHDExport,
    copyToClipboard,
    copyEmptyGrid,
    downloadImage,
    downloadEmptyGrid
  };
}
