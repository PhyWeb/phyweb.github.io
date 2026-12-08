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
import { createSharedDrawerShell } from '../../../common/diagram/drawerShell.js';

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
    const { store, editor, dom, escHtml } = ctx;
    const { stageEl, drawerEl, drawerTabsEl, drawerGridEl, drawerSearchEl } = dom;

    let drawerDrag = null;
    let suppressDrawerClick = false;

    const shell = createSharedDrawerShell({
        storageKey: DRAWER_STORAGE_KEY,
        drawerEl,
        drawerTabsEl,
        drawerGridEl,
        drawerSearchEl,
        expandTitleCollapsed: 'Agrandir la banque de symboles en grille',
        expandTitleExpanded: 'Réduire la banque de symboles sur une ligne',
        onSearchChange: (q) => {
            editor.searchQuery = q;
            buildDrawerGrid();
        }
    });

    function buildDrawerTabs() {
        drawerTabsEl.innerHTML = CATEGORIES.map(cat => `
          <button type="button" class="drawer-tab ${editor.activeCategory === cat.id ? 'is-active' : ''}" data-cat="${cat.id}">
            <i class="fas ${cat.icon}"></i>
            <span>${cat.label}</span>
          </button>
        `).join('');

        drawerTabsEl.querySelectorAll('.drawer-tab').forEach(btn => {
            btn.addEventListener('click', () => {
                editor.activeCategory = btn.dataset.cat;
                buildDrawerTabs();
                buildDrawerGrid();
            });
        });
    }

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

    function createDrawerGhost(typeId) {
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
    }

    function isPointOverStage(clientX, clientY) {
        const r = stageEl.getBoundingClientRect();
        return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
    }

    function startDrawerDragListeners(typeId, e) {
        drawerDrag = {
            typeId,
            startClientX: e.clientX,
            startClientY: e.clientY,
            started: false,
            comp: null,
            ghost: null
        };

        const onMove = (ev) => {
            if (!drawerDrag) return;
            const moved = Math.hypot(ev.clientX - drawerDrag.startClientX, ev.clientY - drawerDrag.startClientY);
            if (!drawerDrag.started) {
                if (moved <= 6) return;
                drawerDrag.started = true;
                suppressDrawerClick = true;
                document.body.classList.add('is-dragging-from-drawer');
                drawerDrag.ghost = createDrawerGhost(drawerDrag.typeId);
            }

            const overStage = isPointOverStage(ev.clientX, ev.clientY);
            if (overStage) {
                if (drawerDrag.ghost) drawerDrag.ghost.style.display = 'none';
                const raw = ctx.clientToScene(ev.clientX, ev.clientY);
                const useSnap = editor.snapEnabled && !ev.altKey;
                const pt = useSnap ? snapPointToGrid(raw.x, raw.y, GRID_SIZE) : { x: Math.round(raw.x), y: Math.round(raw.y) };

                if (!drawerDrag.comp) {
                    drawerDrag.comp = store.addComponent(drawerDrag.typeId, pt.x, pt.y, { autoSplitWire: false });
                    if (drawerDrag.comp) {
                        editor.drawerDragCompId = drawerDrag.comp.id;
                        ctx.setTool('select');
                    }
                }
                if (drawerDrag.comp) {
                    editor.drawerDragCompId = drawerDrag.comp.id;
                    drawerDrag.comp.x = pt.x;
                    drawerDrag.comp.y = pt.y;
                    ctx.renderScene();
                }
            } else {
                if (drawerDrag.ghost) {
                    drawerDrag.ghost.style.display = 'flex';
                    drawerDrag.ghost.style.left = `${ev.clientX}px`;
                    drawerDrag.ghost.style.top = `${ev.clientY}px`;
                    drawerDrag.ghost.classList.remove('is-valid');
                }
                if (drawerDrag.comp && editor.drawerDragCompId) {
                    editor.drawerDragCompId = null;
                    ctx.renderOverlay();
                }
            }
        };

        const onEnd = (ev) => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onEnd);
            window.removeEventListener('pointercancel', onEnd);
            document.body.classList.remove('is-dragging-from-drawer');

            const drag = drawerDrag;
            drawerDrag = null;
            editor.drawerDragCompId = null;
            if (!drag) return;
            if (drag.ghost) drag.ghost.remove();

            if (drag.started) {
                const droppedOnStage = ev.type !== 'pointercancel' && isPointOverStage(ev.clientX, ev.clientY);
                if (drag.comp && !droppedOnStage) {
                    // Annuler proprement l'ajout si le symbole est relâché hors du canvas
                    store.undo();
                    store.redoStack = [];
                } else if (drag.comp && droppedOnStage) {
                    // Découpe automatique d'un fil si le dipôle a été posé directement dessus
                    store.splitWireForComponent(drag.comp, { skipHistory: true });
                }
                ctx.renderScene();
                ctx.renderInspector();
                setTimeout(() => { suppressDrawerClick = false; }, 0);
            }
        };

        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onEnd);
        window.addEventListener('pointercancel', onEnd);
    }

    function buildDrawerGrid() {
        const q = editor.searchQuery.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const list = CATALOG.filter(item => {
            const catOk = editor.activeCategory === 'all' || item.category === editor.activeCategory;
            if (!catOk) return false;
            if (!q) return true;
            const hay = `${item.name} ${item.keywords || ''}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            return hay.includes(q);
        });

        if (list.length === 0) {
            drawerGridEl.innerHTML = `<span class="has-text-grey is-size-7 ml-2">Aucun symbole trouvé pour « ${escHtml(editor.searchQuery)} ».</span>`;
            return;
        }

        const previewCtx = createPreviewCtx();
        drawerGridEl.innerHTML = list.map(item => {
            const bb = item.getBBox(item.defaultProps || {}, 0);
            const pad = Math.max(8, Math.max(bb.width, bb.height) * 0.14);
            const vb = `${(bb.x - pad).toFixed(1)} ${(bb.y - pad).toFixed(1)} ${(bb.width + pad * 2).toFixed(1)} ${(bb.height + pad * 2).toFixed(1)}`;
            return `
              <button type="button" class="drawer-card" data-type="${item.id}" title="Cliquer ou glisser sur le schéma : ${escHtml(item.name)}">
                <div class="drawer-card-thumb">
                  <svg viewBox="${vb}" stroke="#0f172a" color="#0f172a">
                    ${item.render(item.defaultProps || {}, `thumb_${item.id}`, previewCtx)}
                  </svg>
                </div>
                <span class="drawer-card-name">${escHtml(item.name)}</span>
              </button>
            `;
        }).join('');

        drawerGridEl.querySelectorAll('.drawer-card').forEach(card => {
            card.addEventListener('click', () => {
                if (suppressDrawerClick) {
                    suppressDrawerClick = false;
                    return;
                }
                const center = ctx.getViewportCenterScene();
                const jitter = ((store.scene.components.length % 5) - 2) * GRID_SIZE;
                const pt = snapPointToGrid(center.x + jitter, center.y, GRID_SIZE);
                store.addComponent(card.dataset.type, pt.x, pt.y);
                ctx.setTool('select');
                ctx.renderScene();
                ctx.renderInspector();
            });
            card.addEventListener('pointerdown', (e) => {
                if (e.button !== 0) return;
                startDrawerDragListeners(card.dataset.type, e);
            });
        });
    }

    return {
        buildDrawerTabs,
        buildDrawerGrid,
        setDrawerHidden: shell.setDrawerHidden,
        toggleDrawerHidden: shell.toggleDrawerHidden,
        setDrawerHeight: shell.setDrawerHeight,
        toggleDrawerExpanded: shell.toggleDrawerExpanded,
        isDrawerHidden: shell.isDrawerHidden
    };
}
