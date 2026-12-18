// Helpers d'initialisation, d'alignement/distribution et de câblage toolbar partagés
// entre les éditeurs de schémas PhyWeb (electricite & schemas).
import { initApplets, showToast } from '../common.js';
import { computeAlignmentDeltas, computeDistributionDeltas } from './utils.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

export function createDiagramNotify() {
    return (msg, type = 'is-info') => {
        if (typeof showToast === 'function') showToast(msg, type);
        else console.log(msg);
    };
}

/**
 * Injecte la feuille de styles SVG dans le SVG principal et crée la version
 * scopée pour les miniatures du tiroir.
 */
export function injectDiagramSvgStyles(svgEl, cssText, { thumbStyleId, thumbSelectorPrefix = '.drawer-card-thumb' }) {
    const styleEl = document.createElementNS(SVG_NS, 'style');
    styleEl.textContent = cssText;
    svgEl.insertBefore(styleEl, svgEl.firstChild);

    if (thumbStyleId && !document.getElementById(thumbStyleId)) {
        const thumbStyleEl = document.createElement('style');
        thumbStyleEl.id = thumbStyleId;
        const prefixes = Array.isArray(thumbSelectorPrefix) ? thumbSelectorPrefix : [thumbSelectorPrefix];
        thumbStyleEl.textContent = cssText.replace(
            /(^|\n)\s*(\.[\w-]+)/g,
            (_m, nl, cls) => `${nl}${prefixes.map(p => `${p} ${cls}`).join(', ')}`
        );
        document.head.appendChild(thumbStyleEl);
    }
}

/**
 * Crée les actions `alignSelectedElements(mode)` et `distributeSelectedElements(axis)`.
 */
export function createAlignDistributeHelpers({
    store,
    getElementWorldBounds,
    filterEntry = () => true,
    moveElementByDelta,
    renderScene
}) {
    function applyDeltas(withBounds, deltas) {
        if (deltas.size === 0) return;
        store.pushHistory();
        for (const { id, kind, el } of withBounds) {
            const d = deltas.get(id);
            if (d) moveElementByDelta(kind, el, d.dx, d.dy);
        }
        renderScene();
    }

    function alignSelectedElements(mode) {
        const entries = store.getSelectedElements().filter(e => !e.el.locked && filterEntry(e));
        if (entries.length < 2) return;
        const withBounds = entries.map(e => ({ ...e, b: getElementWorldBounds(e.kind, e.el) })).filter(e => e.b);
        applyDeltas(withBounds, computeAlignmentDeltas(withBounds, mode));
    }

    function distributeSelectedElements(axis) {
        const entries = store.getSelectedElements().filter(e => !e.el.locked && filterEntry(e));
        if (entries.length < 3) return;
        const withBounds = entries.map(e => ({ ...e, b: getElementWorldBounds(e.kind, e.el) })).filter(e => e.b);
        if (withBounds.length < 3) return;
        applyDeltas(withBounds, computeDistributionDeltas(withBounds, axis));
    }

    return { alignSelectedElements, distributeSelectedElements };
}

/**
 * Initialise la navbar PhyWeb (`initApplets`), relie `modalManager` et installe le menu Fichier.
 */
export function initDiagramAppNavbar({ title, ctx, io }) {
    ctx.hasSceneData = io.hasSceneData;
    ctx.hasUnsavedChanges = io.hasUnsavedChanges;
    ctx.handleNewScene = io.handleNewScene;
    ctx.handleSaveJSON = io.handleSaveJSON;
    ctx.triggerLoadJSON = io.triggerLoadJSON;

    let commonApp = null;
    try {
        commonApp = initApplets(title, '../..', () => io.hasUnsavedChanges(), { showAboutButton: false, flush: true });
    } catch (e) {
        console.warn('initApplets ignoré:', e);
    }
    ctx.modalManager = commonApp?.modalManager || null;
    if (ctx.modalManager) {
        ctx.modalManager.onModalOpen = () => ctx.closeOverlays?.();
    }
    io.setupNavbarMenu({ appTitle: title });
    return commonApp;
}

/**
 * Câble les boutons standards de la barre d'outils (outils, undo/redo, aimantation,
 * grille, zoom, exports rapides et effacement).
 */
export function bindCommonDiagramToolbar({
    store,
    editor,
    dom,
    io,
    viewport,
    inspector,
    setTool,
    renderScene,
    applyViewportTransform
}) {
    const { btnUndo, btnRedo, btnToggleSnap, btnToggleGrid } = dom;

    document.querySelectorAll('.tool-btn[data-tool]').forEach(btn => {
        btn.addEventListener('click', () => setTool(btn.dataset.tool));
    });

    btnUndo.addEventListener('click', () => {
        if (store.undo()) {
            renderScene();
            inspector.renderInspector();
        }
    });
    btnRedo.addEventListener('click', () => {
        if (store.redo()) {
            renderScene();
            inspector.renderInspector();
        }
    });

    btnToggleSnap.addEventListener('click', () => {
        editor.snapEnabled = !editor.snapEnabled;
        btnToggleSnap.classList.toggle('is-toggled', editor.snapEnabled);
        if (!store.selection) inspector.renderInspector();
    });

    btnToggleGrid.addEventListener('click', () => {
        editor.showGrid = !editor.showGrid;
        btnToggleGrid.classList.toggle('is-toggled', editor.showGrid);
        applyViewportTransform();
        if (!store.selection) inspector.renderInspector();
    });

    viewport.bindZoomButtons();

    document.getElementById('btnQuickCopy')?.addEventListener('click', io.handleCopyPNG);
    document.getElementById('btnQuickPNG')?.addEventListener('click', io.handleExportPNG);
    document.getElementById('btnQuickSVG')?.addEventListener('click', io.handleExportSVG);
    document.getElementById('btnClearScene')?.addEventListener('click', io.handleClearScene);
}
