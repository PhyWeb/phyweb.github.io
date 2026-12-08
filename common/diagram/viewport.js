// Contrôleur de caméra SVG (pan, zoom centré, ajustement automatique) et câblage de la modale Raccourcis

export function createViewportController(options) {
    const {
        editor,
        svgEl,
        viewportGroup,
        gridRect,
        zoomBadgeEl,
        getScene,
        hasSceneData,
        computeSceneBounds,
        initialZoom = 1,
        initialPanYRatio = 0.5,
        minZoom = 0.25,
        maxZoom = 3.5,
        fitPadding = 48,
        fitMinZoom = 0.3,
        fitMaxZoom = 2.0
    } = options;

    function clientToScene(clientX, clientY) {
        const rect = svgEl.getBoundingClientRect();
        return {
            x: (clientX - rect.left - editor.panX) / editor.zoom,
            y: (clientY - rect.top - editor.panY) / editor.zoom
        };
    }

    function getViewportCenterScene() {
        const rect = svgEl.getBoundingClientRect();
        return {
            x: (rect.width / 2 - editor.panX) / editor.zoom,
            y: (rect.height / 2 - editor.panY) / editor.zoom
        };
    }

    function applyViewportTransform() {
        viewportGroup.setAttribute(
            'transform',
            `translate(${editor.panX.toFixed(1)}, ${editor.panY.toFixed(1)}) scale(${editor.zoom.toFixed(4)})`
        );
        if (gridRect) gridRect.style.display = editor.showGrid ? 'block' : 'none';
        if (zoomBadgeEl) zoomBadgeEl.textContent = `${Math.round(editor.zoom * 100)}%`;
    }

    function centerInitialView() {
        const rect = svgEl.getBoundingClientRect();
        editor.zoom = initialZoom;
        editor.panX = rect.width / 2;
        editor.panY = rect.height * initialPanYRatio;
        applyViewportTransform();
    }

    function zoomAt(factor, clientX, clientY) {
        const rect = svgEl.getBoundingClientRect();
        const mx = clientX - rect.left;
        const my = clientY - rect.top;
        const newZoom = Math.max(minZoom, Math.min(maxZoom, editor.zoom * factor));
        const ratio = newZoom / editor.zoom;
        editor.panX = mx - (mx - editor.panX) * ratio;
        editor.panY = my - (my - editor.panY) * ratio;
        editor.zoom = newZoom;
        applyViewportTransform();
    }

    function fitViewToScene() {
        const rect = svgEl.getBoundingClientRect();
        if (!hasSceneData()) {
            centerInitialView();
            return;
        }
        const b = computeSceneBounds(getScene(), fitPadding);
        const scaleX = rect.width / Math.max(1, b.width);
        const scaleY = rect.height / Math.max(1, b.height);
        editor.zoom = Math.max(fitMinZoom, Math.min(fitMaxZoom, Math.min(scaleX, scaleY)));
        editor.panX = rect.width / 2 - (b.x + b.width / 2) * editor.zoom;
        editor.panY = rect.height / 2 - (b.y + b.height / 2) * editor.zoom;
        applyViewportTransform();
    }

    function bindZoomButtons({
        btnZoomIn = document.getElementById('btnZoomIn'),
        btnZoomOut = document.getElementById('btnZoomOut'),
        btnZoomFit = document.getElementById('btnZoomFit'),
        stepFactor = 1.2
    } = {}) {
        btnZoomIn?.addEventListener('click', () => {
            const r = svgEl.getBoundingClientRect();
            zoomAt(stepFactor, r.left + r.width / 2, r.top + r.height / 2);
        });
        btnZoomOut?.addEventListener('click', () => {
            const r = svgEl.getBoundingClientRect();
            zoomAt(1 / stepFactor, r.left + r.width / 2, r.top + r.height / 2);
        });
        btnZoomFit?.addEventListener('click', fitViewToScene);
    }

    return {
        clientToScene,
        getViewportCenterScene,
        applyViewportTransform,
        centerInitialView,
        zoomAt,
        fitViewToScene,
        bindZoomButtons
    };
}

/**
 * Câble la modale d'aide-mémoire des raccourcis clavier (#shortcuts-modal) en s'appuyant sur ModalManager.
 */
export function bindShortcutsModal(ctx, modalEl = document.getElementById('shortcuts-modal')) {
    const closeShortcutsModal = () => {
        if (!modalEl) return;
        if (ctx.modalManager) ctx.modalManager.closeModal(modalEl);
        else modalEl.classList.remove('is-active');
    };

    const openShortcutsModal = () => {
        if (!modalEl) return;
        ctx.closeOverlays?.();
        if (ctx.modalManager) ctx.modalManager.openModal(modalEl);
        else modalEl.classList.add('is-active');
    };

    if (modalEl) {
        document.getElementById('shortcuts-close-btn')?.addEventListener('click', closeShortcutsModal);
        if (!ctx.modalManager) {
            modalEl.querySelector('.modal-background')?.addEventListener('click', closeShortcutsModal);
            document.getElementById('shortcuts-close-x')?.addEventListener('click', closeShortcutsModal);
            window.addEventListener('keydown', (ev) => {
                if (ev.key === 'Escape' && modalEl.classList.contains('is-active')) {
                    ev.preventDefault();
                    closeShortcutsModal();
                }
            });
        }
    }

    return { openShortcutsModal, closeShortcutsModal };
}
