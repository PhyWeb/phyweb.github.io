// Modale de sélection de modèles préconstruits (Templates) partagée entre les éditeurs de schémas PhyWeb
import { alertModal } from '../common.js';
import { escHtml } from './utils.js';

export function createSharedTemplatesModalController(ctx, adapters) {
    const { store, notify } = ctx;
    const {
        templates,
        buildTemplateScene,
        buildStandaloneSVG,
        previewPadding = 24,
        modalTitle = 'Charger un modèle'
    } = adapters;

    const modalEl = document.getElementById('templates-modal');
    const gridEl = document.getElementById('templatesGrid');
    const closeXBtn = document.getElementById('templates-close-x');
    const cancelBtn = document.getElementById('templates-cancel-button');
    const backdropEl = modalEl?.querySelector('.modal-background');

    if (!modalEl || !gridEl) {
        return { openTemplatesModal: () => {}, closeTemplatesModal: () => {} };
    }

    let rendered = false;

    function closeTemplatesModal() {
        if (ctx.modalManager) ctx.modalManager.closeModal(modalEl);
        else modalEl.classList.remove('is-active');
    }

    function applyTemplate(tpl) {
        const scene = buildTemplateScene(tpl.id, `tpl_${Date.now().toString(36)}`);
        if (!scene) return;
        store.importJSON(scene);
        ctx.setTool('select');
        ctx.renderScene();
        ctx.renderInspector();
        ctx.fitViewToScene();
        closeTemplatesModal();
        notify(`Modèle « ${tpl.name} » chargé !`);
    }

    function handleSelectTemplate(tpl) {
        if (!ctx.hasUnsavedChanges?.()) {
            applyTemplate(tpl);
            return;
        }
        closeTemplatesModal();
        alertModal({
            id: 'load-template-modal',
            type: 'warning',
            title: modalTitle,
            delete: true,
            body: `<p>Charger le modèle <strong>${escHtml(tpl.name)}</strong> remplacera le schéma actuel.</p><p class="has-text-grey is-size-7 mt-2">Les modifications non sauvegardées seront remplacées (annulable avec Ctrl+Z).</p>`,
            confirm: {
                label: 'Charger le modèle',
                type: 'warning',
                cb: () => applyTemplate(tpl)
            },
            cancel: 'Annuler',
            width: '32rem'
        });
    }

    function renderCards() {
        if (rendered) return;
        rendered = true;
        gridEl.innerHTML = '';

        for (const tpl of templates) {
            const previewScene = tpl.build(`preview_${tpl.id}`);
            const svgMarkup = buildStandaloneSVG(previewScene, { transparent: false, padding: previewPadding });

            const card = document.createElement('button');
            card.type = 'button';
            card.className = 'template-card';
            card.innerHTML = `
              <div class="template-card-preview">${svgMarkup}</div>
              <div class="template-card-info">
                <div class="template-card-head">
                  <span class="template-card-title">${escHtml(tpl.name)}</span>
                  <span class="template-card-tag">${escHtml(tpl.category)}</span>
                </div>
                <p class="template-card-desc">${escHtml(tpl.description)}</p>
              </div>
            `;
            card.addEventListener('click', () => handleSelectTemplate(tpl));
            gridEl.appendChild(card);
        }
    }

    function openTemplatesModal() {
        ctx.closeOverlays?.();
        renderCards();
        if (ctx.modalManager) ctx.modalManager.openModal(modalEl);
        else modalEl.classList.add('is-active');
    }

    cancelBtn?.addEventListener('click', closeTemplatesModal);
    document.getElementById('btnOpenTemplates')?.addEventListener('click', openTemplatesModal);

    if (!ctx.modalManager) {
        closeXBtn?.addEventListener('click', closeTemplatesModal);
        backdropEl?.addEventListener('click', closeTemplatesModal);
        window.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && modalEl.classList.contains('is-active')) {
                e.preventDefault();
                closeTemplatesModal();
            }
        });
    }

    return {
        openTemplatesModal,
        closeTemplatesModal
    };
}
