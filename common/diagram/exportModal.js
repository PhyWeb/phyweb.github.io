// Modale d'export avancé & impression / PDF partagée entre les éditeurs de schémas PhyWeb
import { downloadBlob, escHtml } from './utils.js';

function ensureExportModalDOM({
    titlePlaceholder = 'Ex : Montage à reflux',
    defaultPadding = 36,
    blankLabelTitle = 'Schéma à légender',
    blankLabelDesc = 'Remplace les textes par des pointillés (version élève)'
} = {}) {
    let modalEl = document.getElementById('export-modal');
    if (modalEl || !document.body?.insertAdjacentHTML) return modalEl;

    document.body.insertAdjacentHTML('beforeend', `
<div id="export-modal" class="modal">
    <div class="modal-background"></div>
    <div class="modal-card" style="width: 82vw; max-width: 1180px; height: 82vh; min-height: 580px;">
        <header class="modal-card-head">
            <p class="modal-card-title is-flex is-align-items-center" style="gap: 0.5rem;">
                <span class="icon is-small has-text-primary"><i class="fas fa-print"></i></span>
                <span>Exporter / Imprimer</span>
            </p>
            <button type="button" class="delete" id="export-close-x" aria-label="Fermer"></button>
        </header>

        <section class="modal-card-body pb-3 is-flex is-flex-direction-column" style="overflow: hidden;">
            <div class="columns is-flex-grow-1 mb-0" style="min-height: 0;">
                <div class="column is-4" style="overflow-y: auto;">
                    <div class="field">
                        <label class="label is-small" for="export-action-select">Action souhaitée</label>
                        <div class="control">
                            <div class="select is-small is-fullwidth">
                                <select id="export-action-select">
                                    <option value="image" selected>Image (PNG / JPEG / SVG)</option>
                                    <option value="print">Document (Impression / PDF)</option>
                                </select>
                            </div>
                        </div>
                    </div>

                    <div id="export-print-options" class="box p-3 mt-3">
                        <div class="field">
                            <label class="label is-small" for="export-title-input">Titre du document (optionnel)</label>
                            <div class="control">
                                <input class="input is-small" type="text" id="export-title-input" placeholder="${escHtml(titlePlaceholder)}">
                            </div>
                        </div>
                        <div class="field">
                            <label class="label is-small" for="export-orientation-select">Orientation (A4)</label>
                            <div class="control">
                                <div class="select is-small is-fullwidth">
                                    <select id="export-orientation-select" class="export-trigger">
                                        <option value="portrait" selected>Portrait</option>
                                        <option value="landscape">Paysage</option>
                                    </select>
                                </div>
                            </div>
                        </div>
                        <div class="field mb-0">
                            <label class="label is-small" for="export-margin-select">Marges de page</label>
                            <div class="control">
                                <div class="select is-small is-fullwidth">
                                    <select id="export-margin-select" class="export-trigger">
                                        <option value="1cm">Étroites (1 cm)</option>
                                        <option value="1.5cm" selected>Normales (1,5 cm)</option>
                                        <option value="2.5cm">Larges (2,5 cm)</option>
                                    </select>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div id="export-image-options" class="box p-3 mt-3 is-hidden">
                        <div class="field">
                            <label class="label is-small" for="export-image-format">Format</label>
                            <div class="control">
                                <div class="select is-small is-fullwidth">
                                    <select id="export-image-format" class="export-trigger">
                                        <option value="image/png" selected>PNG (sans perte)</option>
                                        <option value="image/jpeg">JPEG (fond blanc)</option>
                                        <option value="image/svg+xml">SVG (vectoriel)</option>
                                    </select>
                                </div>
                            </div>
                        </div>
                        <div class="field" id="export-scale-field">
                            <label class="label is-small" for="export-image-scale">Résolution</label>
                            <div class="control">
                                <div class="select is-small is-fullwidth">
                                    <select id="export-image-scale" class="export-trigger">
                                        <option value="1">×1 (Standard)</option>
                                        <option value="2">×2 (HD)</option>
                                        <option value="3" selected>×3 (Très HD)</option>
                                        <option value="4">×4 (Ultra HD)</option>
                                    </select>
                                </div>
                            </div>
                        </div>
                        <div class="field">
                            <label class="label is-small" for="export-padding-select">Marge autour du schéma</label>
                            <div class="control">
                                <div class="select is-small is-fullwidth">
                                    <select id="export-padding-select" class="export-trigger">
                                        <option value="0">Aucune (0 px)</option>
                                        <option value="16">Fine (16 px)</option>
                                        <option value="${defaultPadding}" selected>Normale (${defaultPadding} px)</option>
                                        <option value="64">Large (64 px)</option>
                                    </select>
                                </div>
                            </div>
                        </div>
                        <div class="field" id="export-transparent-field">
                            <label class="checkbox is-size-7 has-text-weight-semibold">
                                <input type="checkbox" id="export-transparent-check" class="export-trigger">
                                Fond transparent
                            </label>
                        </div>
                        <p class="is-size-7 has-text-grey mt-2" id="export-dims-info"></p>
                    </div>

                    <div class="box p-3 mt-3">
                        <label class="checkbox is-size-7 has-text-weight-semibold" style="display:flex; align-items:flex-start; gap:6px; line-height:1.35;">
                            <input type="checkbox" id="export-blank-labels-check" class="export-trigger" style="margin-top:2px;">
                            <span>${escHtml(blankLabelTitle)}<br><span class="has-text-weight-normal has-text-grey">${escHtml(blankLabelDesc)}</span></span>
                        </label>
                    </div>
                </div>

                <div class="column is-8 is-flex is-flex-direction-column" style="overflow: hidden; min-height: 0;">
                    <h3 class="title is-6 mb-2" id="export-preview-heading">Aperçu du document</h3>
                    <div class="box is-flex-grow-1 p-0 is-flex is-flex-direction-column" style="overflow: hidden; min-height: 0;">
                        <iframe id="export-preview-iframe" title="Aperçu de l'export" style="width: 100%; flex-grow: 1; border: none; height: 100%;"></iframe>
                    </div>
                </div>
            </div>
        </section>

        <footer class="modal-card-foot" style="padding: 12px 20px;">
            <div class="buttons">
                <button type="button" class="button" id="export-cancel-button">Annuler</button>
                <button type="button" class="button is-info is-hidden" id="export-copy-button">
                    <span class="icon is-small"><i class="fas fa-copy"></i></span>
                    <span>Copier l'image</span>
                </button>
                <button type="button" class="button is-primary" id="export-confirm-button">
                    <span class="icon is-small"><i class="fas fa-print"></i></span>
                    <span>Imprimer / Exporter en PDF</span>
                </button>
            </div>
        </footer>
    </div>
</div>`);
    return document.getElementById('export-modal');
}

export function createSharedExportModalController(ctx, adapters) {
    const { store, editor, notify } = ctx;
    const {
        sanitizeFilename,
        buildStandaloneSVG,
        renderSceneToImageBlob,
        computeSceneBounds,
        buildPrintDocumentHTML,
        buildImagePreviewHTML,
        defaultDocTitle = 'Schéma PhyWeb',
        blankSuffix = '-a-legender',
        titlePlaceholder,
        defaultPadding,
        blankLabelTitle,
        blankLabelDesc
    } = adapters;

    const modalEl = ensureExportModalDOM({
        titlePlaceholder,
        defaultPadding,
        blankLabelTitle,
        blankLabelDesc
    });
    if (!modalEl) {
        return { openExportModal: () => {}, closeExportModal: () => {} };
    }

    const actionSelect = document.getElementById('export-action-select');
    const printOptions = document.getElementById('export-print-options');
    const imageOptions = document.getElementById('export-image-options');
    const titleInput = document.getElementById('export-title-input');
    const orientationSelect = document.getElementById('export-orientation-select');
    const marginSelect = document.getElementById('export-margin-select');
    const formatSelect = document.getElementById('export-image-format');
    const scaleField = document.getElementById('export-scale-field');
    const scaleSelect = document.getElementById('export-image-scale');
    const paddingSelect = document.getElementById('export-padding-select');
    const transparentField = document.getElementById('export-transparent-field');
    const transparentCheck = document.getElementById('export-transparent-check');
    const blankLabelsCheck = document.getElementById('export-blank-labels-check');
    const dimsInfo = document.getElementById('export-dims-info');
    const previewHeading = document.getElementById('export-preview-heading');
    const iframe = document.getElementById('export-preview-iframe');
    const confirmBtn = document.getElementById('export-confirm-button');
    const copyBtn = document.getElementById('export-copy-button');
    const cancelBtn = document.getElementById('export-cancel-button');
    const closeXBtn = document.getElementById('export-close-x');
    const backdropEl = modalEl.querySelector('.modal-background');

    function closeExportModal() {
        if (ctx.modalManager) ctx.modalManager.closeModal(modalEl);
        else modalEl.classList.remove('is-active');
    }

    function updatePreview() {
        const action = actionSelect.value;
        const blankLabels = Boolean(blankLabelsCheck?.checked);

        if (action === 'image') {
            printOptions.classList.add('is-hidden');
            imageOptions.classList.remove('is-hidden');
            copyBtn.classList.remove('is-hidden');
            previewHeading.textContent = "Aperçu de l'image";
            confirmBtn.innerHTML = '<span class="icon is-small"><i class="fas fa-download"></i></span><span>Télécharger l\'image</span>';

            const format = formatSelect.value;
            const isSvg = format === 'image/svg+xml';
            const isJpeg = format === 'image/jpeg';
            const scale = parseInt(scaleSelect.value, 10) || 3;
            const padding = parseInt(paddingSelect.value, 10) || 0;
            const transparent = !isJpeg && transparentCheck.checked;

            scaleField.classList.toggle('is-hidden', isSvg);
            transparentField.classList.toggle('is-hidden', isJpeg);

            const bounds = computeSceneBounds(store.scene, padding, { blankLabels });
            dimsInfo.textContent = isSvg
                ? `Dimensions vectorielles : ${bounds.width} × ${bounds.height} px`
                : `Dimensions export : ${Math.round(bounds.width * scale)} × ${Math.round(bounds.height * scale)} px`;

            iframe.srcdoc = buildImagePreviewHTML(store.scene, { transparent, padding, blankLabels });
        } else {
            printOptions.classList.remove('is-hidden');
            imageOptions.classList.add('is-hidden');
            copyBtn.classList.add('is-hidden');
            previewHeading.textContent = 'Aperçu du document A4';
            confirmBtn.innerHTML = '<span class="icon is-small"><i class="fas fa-print"></i></span><span>Imprimer / Exporter en PDF</span>';

            iframe.srcdoc = buildPrintDocumentHTML(store.scene, {
                title: titleInput.value.trim(),
                orientation: orientationSelect.value,
                margin: marginSelect.value,
                padding: 24,
                blankLabels
            });
        }
    }

    function openExportModal(initialAction = 'image') {
        if (!ctx.hasSceneData()) {
            notify("Ajoutez au moins un élément avant d'exporter ou d'imprimer.");
            return;
        }
        ctx.closeOverlays?.();
        actionSelect.value = initialAction === 'print' ? 'print' : 'image';
        titleInput.value = (store.scene.title || '').trim();
        transparentCheck.checked = Boolean(editor.transparentExport);
        updatePreview();
        if (ctx.modalManager) ctx.modalManager.openModal(modalEl);
        else modalEl.classList.add('is-active');
    }

    actionSelect.addEventListener('change', updatePreview);
    modalEl.querySelectorAll('.export-trigger').forEach(el => el.addEventListener('change', updatePreview));

    titleInput.addEventListener('input', () => {
        const newTitle = titleInput.value.trim();
        const iframeDoc = iframe.contentDocument || iframe.contentWindow?.document;
        if (iframeDoc) iframeDoc.title = newTitle || defaultDocTitle;
        const titleEl = iframeDoc?.getElementById('preview-title');
        if (titleEl) {
            titleEl.textContent = newTitle;
            titleEl.style.display = newTitle ? 'block' : 'none';
        }
    });

    confirmBtn.addEventListener('click', async () => {
        if (actionSelect.value === 'print') {
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
            return;
        }

        const format = formatSelect.value;
        const scale = parseInt(scaleSelect.value, 10) || 3;
        const padding = parseInt(paddingSelect.value, 10) || 0;
        const transparent = format !== 'image/jpeg' && transparentCheck.checked;
        const blankLabels = Boolean(blankLabelsCheck?.checked);
        const baseName = sanitizeFilename(store.scene.title) + (blankLabels ? blankSuffix : '');

        if (format !== 'image/jpeg') {
            editor.transparentExport = transparent;
            if (!store.selection) ctx.renderInspector?.();
        }

        try {
            if (format === 'image/svg+xml') {
                const svg = buildStandaloneSVG(store.scene, { transparent, padding, blankLabels });
                const filename = `${baseName}.svg`;
                downloadBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), filename);
                notify(`Fichier SVG téléchargé (${filename}) !`);
            } else {
                const ext = format === 'image/jpeg' ? 'jpg' : 'png';
                const blob = await renderSceneToImageBlob(store.scene, { format, scale, transparent, padding, blankLabels });
                const filename = `${baseName}.${ext}`;
                downloadBlob(blob, filename);
                notify(`Image ${ext.toUpperCase()} téléchargée (${filename}) !`);
            }
            closeExportModal();
        } catch (err) {
            console.error(err);
            notify("Erreur lors de l'export de l'image.");
        }
    });

    copyBtn.addEventListener('click', async () => {
        const scale = parseInt(scaleSelect.value, 10) || 3;
        const padding = parseInt(paddingSelect.value, 10) || 0;
        const transparent = formatSelect.value !== 'image/jpeg' && transparentCheck.checked;
        const blankLabels = Boolean(blankLabelsCheck?.checked);
        try {
            const blob = await renderSceneToImageBlob(store.scene, { format: 'image/png', scale, transparent, padding, blankLabels });
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
            notify('Image copiée dans le presse-papier !');
            closeExportModal();
        } catch (err) {
            console.error(err);
            notify('Impossible de copier automatiquement : utilisez le bouton Télécharger.');
        }
    });

    cancelBtn?.addEventListener('click', closeExportModal);
    if (!ctx.modalManager) {
        closeXBtn?.addEventListener('click', closeExportModal);
        backdropEl?.addEventListener('click', closeExportModal);
        window.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && modalEl.classList.contains('is-active')) {
                e.preventDefault();
                closeExportModal();
            }
        });
    }

    return {
        openExportModal,
        closeExportModal
    };
}
