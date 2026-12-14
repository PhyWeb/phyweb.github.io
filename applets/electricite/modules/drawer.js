// Contrôleur du drawer inférieur (banque de symboles normalisés, recherche, redimensionnement, drag-and-drop temps réel)
import { CATALOG, CATEGORIES, getCatalogItem } from '../catalog.js';
import { snapPointToGrid, GRID_SIZE } from '../geometry.js';
import {
    DRAWER_DEFAULT_HEIGHT,
    DRAWER_HIDE_THRESHOLD,
    DRAWER_MULTILINE_THRESHOLD,
    DRAWER_MIN_STAGE_HEIGHT,
    computeDrawerHeightBounds,
    clampDrawerHeight,
    isDrawerMultiRow,
    shouldHideDrawerOnDrop
} from '../../../common/diagram/drawerMetrics.js';
import { createSharedCatalogDrawer } from '../../../common/diagram/drawerShell.js';

export {
    DRAWER_DEFAULT_HEIGHT,
    DRAWER_HIDE_THRESHOLD,
    DRAWER_MULTILINE_THRESHOLD,
    DRAWER_MIN_STAGE_HEIGHT,
    computeDrawerHeightBounds,
    clampDrawerHeight,
    isDrawerMultiRow,
    shouldHideDrawerOnDrop
};
export const DRAWER_STORAGE_KEY = 'phyweb_electricite_drawer_v1';

export function createDrawerController(ctx) {
    const { store, editor } = ctx;

    function createPreviewCtx() {
        const settings = store.scene.settings || {};
        return {
            strokeColor: '#0f172a',
            strokeWidth: 2,
            fontStyle: settings.fontStyle || 'sans',
            resistorStyle: settings.resistorStyle || 'iec',
            inductorStyle: settings.inductorStyle || 'loops',
            aliStyle: settings.aliStyle || 'triangle',
            rotation: 0,
            flipX: false,
            flipY: false
        };
    }

    return createSharedCatalogDrawer(ctx, {
        storageKey: DRAWER_STORAGE_KEY,
        catalog: CATALOG,
        categories: CATEGORIES,
        expandTitleCollapsed: 'Agrandir la banque de symboles en grille',
        expandTitleExpanded: 'Réduire la banque de symboles sur une ligne',
        emptyLabel: 'Aucun symbole trouvé',
        cardAttr: 'data-type',
        createPreviewCtx,
        renderCardThumb: (item, previewCtx) => {
            const bb = item.getBBox(item.defaultProps || {}, 0);
            const pad = Math.max(8, Math.max(bb.width, bb.height) * 0.14);
            const vb = `${(bb.x - pad).toFixed(1)} ${(bb.y - pad).toFixed(1)} ${(bb.width + pad * 2).toFixed(1)} ${(bb.height + pad * 2).toFixed(1)}`;
            return `<svg viewBox="${vb}" stroke="#0f172a" color="#0f172a">${item.render(item.defaultProps || {}, `thumb_${item.id}`, previewCtx)}</svg>`;
        },
        createGhost: (typeId) => {
            const def = getCatalogItem(typeId);
            if (!def) return null;
            const bb = def.getBBox(def.defaultProps || {}, 0);
            const pad = 10;
            const w = Math.max(48, Math.min(130, (bb.width + pad * 2) * editor.zoom));
            const h = Math.max(40, Math.min(110, (bb.height + pad * 2) * editor.zoom));
            const el = document.createElement('div');
            el.className = 'drawer-drag-ghost';
            el.innerHTML = `<svg width="${w.toFixed(0)}" height="${h.toFixed(0)}" viewBox="${bb.x - pad} ${bb.y - pad} ${bb.width + pad * 2} ${bb.height + pad * 2}" stroke="#0f172a" color="#0f172a">${def.render(def.defaultProps || {}, 'ghost', createPreviewCtx())}</svg>`;
            document.body.appendChild(el);
            return el;
        },
        onClickAdd: (typeId) => {
            const center = ctx.getViewportCenterScene();
            const jitter = ((store.scene.components.length % 5) - 2) * GRID_SIZE;
            const pt = snapPointToGrid(center.x + jitter, center.y, GRID_SIZE);
            store.addComponent(typeId, pt.x, pt.y);
        },
        onDragOverStage: (drag, rawPt, ev) => {
            const useSnap = editor.snapEnabled && !ev.altKey;
            const pt = useSnap ? snapPointToGrid(rawPt.x, rawPt.y, GRID_SIZE) : { x: Math.round(rawPt.x), y: Math.round(rawPt.y) };
            if (!drag.el) {
                drag.el = store.addComponent(drag.typeId, pt.x, pt.y, { autoSplitWire: false });
                if (drag.el) {
                    editor.drawerDragCompId = drag.el.id;
                    ctx.setTool('select');
                }
            }
            if (drag.el) {
                editor.drawerDragCompId = drag.el.id;
                drag.el.x = pt.x;
                drag.el.y = pt.y;
                ctx.renderScene();
            }
        },
        onDragLeaveStage: (drag) => {
            if (drag.el && editor.drawerDragCompId) {
                editor.drawerDragCompId = null;
                ctx.renderOverlay();
            }
        },
        onDragDropOnStage: (drag) => {
            store.splitWireForComponent(drag.el, { skipHistory: true });
        },
        onDragCleanup: () => {
            editor.drawerDragCompId = null;
        }
    });
}
