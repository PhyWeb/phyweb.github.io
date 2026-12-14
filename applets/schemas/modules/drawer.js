// Contrôleur du drawer inférieur (banque d'objets, recherche, redimensionnement, masquage, drag-and-drop vers le canvas)
import { CATALOG, CATEGORIES, getCatalogItem } from '../catalog.js';
import { computeObjectSnap } from '../snapping.js';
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
export const DRAWER_STORAGE_KEY = 'phyweb_schemas_drawer_v1';

export function createDrawerController(ctx) {
    const { store, editor, dom } = ctx;
    const { drawerSearchEl } = dom;
    const btnClearSearch = document.getElementById('btnClearSearch');

    const drawer = createSharedCatalogDrawer(ctx, {
        storageKey: DRAWER_STORAGE_KEY,
        catalog: CATALOG,
        categories: CATEGORIES,
        expandTitleCollapsed: "Agrandir la banque d'objets en grille",
        expandTitleExpanded: "Réduire la banque d'objets sur une ligne",
        emptyLabel: 'Aucun objet trouvé',
        cardAttr: 'data-add-type',
        renderCardThumb: (def) => {
            const bb = def.getBBox(def.defaultProps || {});
            const pad = 10;
            const vb = `${bb.x - pad} ${bb.y - pad} ${bb.width + pad * 2} ${bb.height + pad * 2}`;
            return `<svg viewBox="${vb}" xmlns="http://www.w3.org/2000/svg">${def.render(def.defaultProps || {}, 'thumb_' + def.id)}</svg>`;
        },
        initDragMeta: (typeId) => {
            const def = getCatalogItem(typeId);
            if (!def) return null;
            const bb = def.getBBox(def.defaultProps || {});
            return {
                centerOffsetX: bb.x + bb.width / 2,
                centerOffsetY: bb.y + bb.height / 2
            };
        },
        createGhost: (_typeId, cardEl) => {
            const ghost = document.createElement('div');
            ghost.className = 'drawer-drag-ghost';
            ghost.innerHTML = cardEl.innerHTML;
            document.body.appendChild(ghost);
            return ghost;
        },
        onClickAdd: (typeId) => {
            const center = ctx.getViewportCenterScene();
            const g = editor.gridSize || 10;
            const jitter = ((store.scene.items.length % 5) - 2) * g * 2;
            const sx = Math.round((center.x + jitter) / g) * g;
            const sy = Math.round((center.y + 40) / g) * g;
            store.addItem(typeId, sx, sy);
        },
        onDragOverStage: (drag, rawPt, ev) => {
            const rawX = rawPt.x - drag.meta.centerOffsetX;
            const rawY = rawPt.y - drag.meta.centerOffsetY;
            if (!drag.el) {
                drag.el = store.addItem(drag.typeId, rawX, rawY);
                ctx.setTool('select');
            }
            if (drag.el) {
                const snap = computeObjectSnap(drag.el, rawX, rawY, store.scene.items, {
                    snapEnabled: editor.snapEnabled && !ev.altKey,
                    gridSize: editor.gridSize,
                    snapToGrid: editor.showGrid,
                    baseRotation: 0
                });
                drag.el.x = Math.round(snap.x);
                drag.el.y = Math.round(snap.y);
                drag.el.rotation = snap.rotation;
                editor.activeGuides = snap.guides;
                editor.snappedPort = snap.snappedPort;
                ctx.renderScene();
            }
        },
        onDragLeaveStage: (drag) => {
            editor.activeGuides = [];
            editor.snappedPort = null;
            if (drag.el) {
                ctx.renderOverlay();
            }
        },
        onDragCleanup: () => {
            editor.activeGuides = [];
            editor.snappedPort = null;
        }
    });

    document.getElementById('btnOpenShapes')?.addEventListener('click', () => {
        editor.activeCategory = 'formes';
        if (editor.searchQuery) {
            drawerSearchEl.value = '';
            editor.searchQuery = '';
            if (btnClearSearch) btnClearSearch.hidden = true;
        }
        drawer.setDrawerHidden(false);
        drawer.buildDrawerTabs();
        drawer.buildDrawerGrid();
    });

    return drawer;
}
