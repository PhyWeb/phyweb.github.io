// Contrôleur du drawer inférieur (banque de symboles normalisés, recherche, redimensionnement, drag-and-drop)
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
    shouldHideDrawerOnDrop,
    bindHorizontalWheelScroll
} from '../../../common/diagram/drawerMetrics.js';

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
    const btnToggleDrawer = document.getElementById('btnToggleDrawer');
    const btnShowDrawer = document.getElementById('btnShowDrawer');
    const btnExpandDrawer = document.getElementById('btnExpandDrawer');
    const resizeHandleEl = document.getElementById('drawerResizeHandle');

    let drawerDrag = null;
    let suppressDrawerClick = false;
    const drawerState = { hidden: false, height: DRAWER_DEFAULT_HEIGHT, lastExpandedHeight: null };

    function getWorkspaceHeight() {
        return drawerEl.parentElement?.getBoundingClientRect().height || window.innerHeight || 720;
    }

    function loadDrawerPrefs() {
        try {
            const raw = window.localStorage?.getItem(DRAWER_STORAGE_KEY);
            if (!raw) return;
            const parsed = JSON.parse(raw);
            if (typeof parsed?.hidden === 'boolean') drawerState.hidden = parsed.hidden;
            if (Number.isFinite(parsed?.height)) drawerState.height = Math.max(DRAWER_DEFAULT_HEIGHT, Math.round(parsed.height));
            if (Number.isFinite(parsed?.lastExpandedHeight) && isDrawerMultiRow(parsed.lastExpandedHeight)) {
                drawerState.lastExpandedHeight = Math.round(parsed.lastExpandedHeight);
            }
        } catch (_) {}
    }

    function saveDrawerPrefs() {
        try {
            window.localStorage?.setItem(DRAWER_STORAGE_KEY, JSON.stringify(drawerState));
        } catch (_) {}
    }

    function applyDrawerUI() {
        const bounds = computeDrawerHeightBounds(getWorkspaceHeight());
        const effectiveHeight = clampDrawerHeight(drawerState.height, getWorkspaceHeight());
        const expanded = !drawerState.hidden && isDrawerMultiRow(effectiveHeight);
        drawerEl.style.setProperty('--drawer-height', `${effectiveHeight}px`);
        drawerEl.classList.toggle('is-hidden', drawerState.hidden);
        drawerEl.classList.toggle('is-expanded', expanded);
        if (btnShowDrawer) btnShowDrawer.hidden = !drawerState.hidden;
        if (btnToggleDrawer) btnToggleDrawer.setAttribute('aria-expanded', String(!drawerState.hidden));
        if (btnExpandDrawer) {
            btnExpandDrawer.classList.toggle('is-active', expanded);
            btnExpandDrawer.setAttribute('aria-pressed', String(expanded));
            btnExpandDrawer.title = expanded ? 'Réduire la banque sur une ligne' : 'Agrandir la banque en grille';
        }
        if (resizeHandleEl) {
            resizeHandleEl.setAttribute('aria-valuemin', String(bounds.minHeight));
            resizeHandleEl.setAttribute('aria-valuemax', String(bounds.maxHeight));
            resizeHandleEl.setAttribute('aria-valuenow', String(drawerState.hidden ? 0 : effectiveHeight));
        }
    }

    function setDrawerHidden(hidden, { persist = true } = {}) {
        drawerState.hidden = Boolean(hidden);
        applyDrawerUI();
        if (persist) saveDrawerPrefs();
    }

    function toggleDrawerHidden() {
        setDrawerHidden(!drawerState.hidden);
    }

    function toggleDrawerExpanded() {
        const bounds = computeDrawerHeightBounds(getWorkspaceHeight());
        if (drawerState.hidden) {
            drawerState.hidden = false;
            drawerState.height = clampDrawerHeight(drawerState.lastExpandedHeight || bounds.expandedDefault, getWorkspaceHeight());
        } else if (isDrawerMultiRow(drawerState.height)) {
            drawerState.lastExpandedHeight = drawerState.height;
            drawerState.height = DRAWER_DEFAULT_HEIGHT;
        } else {
            drawerState.height = clampDrawerHeight(drawerState.lastExpandedHeight || bounds.expandedDefault, getWorkspaceHeight());
        }
        applyDrawerUI();
        saveDrawerPrefs();
    }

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

    function buildDrawerGrid() {
        const q = editor.searchQuery.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const list = CATALOG.filter(item => {
            const catOk = editor.activeCategory === 'all' || item.category === editor.activeCategory;
            if (!catOk) return false;
            if (!q) return true;
            const hay = `${item.name} ${item.keywords || ''}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            return hay.includes(q);
        });

        const settings = store.scene.settings || {};
        const previewCtx = {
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
                drawerDrag = {
                    typeId: card.dataset.type,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    started: false,
                    ghost: null
                };
            });
        });
    }

    function createDrawerGhost(typeId) {
        const def = getCatalogItem(typeId);
        if (!def) return null;
        const bb = def.getBBox(def.defaultProps || {}, 0);
        const pad = 10;
        const w = Math.max(48, Math.min(130, (bb.width + pad * 2) * editor.zoom));
        const h = Math.max(40, Math.min(110, (bb.height + pad * 2) * editor.zoom));
        const settings = store.scene.settings || {};
        const ghostCtx = {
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
        const el = document.createElement('div');
        el.className = 'drawer-drag-ghost';
        el.innerHTML = `<svg width="${w.toFixed(0)}" height="${h.toFixed(0)}" viewBox="${bb.x - pad} ${bb.y - pad} ${bb.width + pad * 2} ${bb.height + pad * 2}" stroke="#0f172a" color="#0f172a">${def.render(def.defaultProps || {}, 'ghost', ghostCtx)}</svg>`;
        document.body.appendChild(el);
        return el;
    }

    function isPointOverStage(clientX, clientY) {
        const r = stageEl.getBoundingClientRect();
        return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
    }

    window.addEventListener('pointermove', (e) => {
        if (!drawerDrag) return;
        const moved = Math.hypot(e.clientX - drawerDrag.startClientX, e.clientY - drawerDrag.startClientY);
        if (!drawerDrag.started && moved > 6) {
            drawerDrag.started = true;
            drawerDrag.ghost = createDrawerGhost(drawerDrag.typeId);
        }
        if (drawerDrag.started && drawerDrag.ghost) {
            drawerDrag.ghost.style.left = `${e.clientX}px`;
            drawerDrag.ghost.style.top = `${e.clientY}px`;
            drawerDrag.ghost.classList.toggle('is-valid', isPointOverStage(e.clientX, e.clientY));
        }
    });

    function cancelDrawerDrag() {
        if (!drawerDrag) return;
        const drag = drawerDrag;
        drawerDrag = null;
        if (drag.ghost) drag.ghost.remove();
        if (drag.started) {
            suppressDrawerClick = true;
            setTimeout(() => { suppressDrawerClick = false; }, 0);
        }
    }

    window.addEventListener('pointerup', (e) => {
        if (!drawerDrag) return;
        const drag = drawerDrag;
        drawerDrag = null;
        if (drag.ghost) drag.ghost.remove();
        if (!drag.started) return;
        suppressDrawerClick = true;
        setTimeout(() => { suppressDrawerClick = false; }, 0);
        if (isPointOverStage(e.clientX, e.clientY)) {
            const raw = ctx.clientToScene(e.clientX, e.clientY);
            const pt = editor.snapEnabled ? snapPointToGrid(raw.x, raw.y, GRID_SIZE) : { x: Math.round(raw.x), y: Math.round(raw.y) };
            store.addComponent(drag.typeId, pt.x, pt.y);
            ctx.setTool('select');
            ctx.renderScene();
            ctx.renderInspector();
        }
    });

    window.addEventListener('pointercancel', cancelDrawerDrag);

    const btnClearSearch = document.getElementById('btnClearSearch');
    const syncClearBtn = () => {
        if (btnClearSearch) btnClearSearch.hidden = !drawerSearchEl.value;
    };
    drawerSearchEl.addEventListener('input', () => {
        editor.searchQuery = drawerSearchEl.value;
        syncClearBtn();
        buildDrawerGrid();
    });
    if (btnClearSearch) {
        btnClearSearch.addEventListener('click', () => {
            drawerSearchEl.value = '';
            editor.searchQuery = '';
            syncClearBtn();
            buildDrawerGrid();
            drawerSearchEl.focus();
        });
    }

    btnToggleDrawer?.addEventListener('click', () => setDrawerHidden(true));
    btnShowDrawer?.addEventListener('click', () => setDrawerHidden(false));
    btnExpandDrawer?.addEventListener('click', toggleDrawerExpanded);

    if (resizeHandleEl) {
        let resizeDrag = null;
        resizeHandleEl.addEventListener('pointerdown', (e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            resizeDrag = { startY: e.clientY, startHeight: drawerEl.getBoundingClientRect().height || drawerState.height };
            drawerEl.classList.add('is-resizing');
        });
        window.addEventListener('pointermove', (e) => {
            if (!resizeDrag) return;
            const rawH = resizeDrag.startHeight + (resizeDrag.startY - e.clientY);
            if (shouldHideDrawerOnDrop(rawH)) {
                drawerEl.style.setProperty('--drawer-height', `${Math.max(48, Math.round(rawH))}px`);
                return;
            }
            const clamped = clampDrawerHeight(rawH, getWorkspaceHeight());
            drawerState.height = clamped;
            if (isDrawerMultiRow(clamped)) drawerState.lastExpandedHeight = clamped;
            applyDrawerUI();
        });
        window.addEventListener('pointerup', (e) => {
            if (!resizeDrag) return;
            const rawH = resizeDrag.startHeight + (resizeDrag.startY - e.clientY);
            resizeDrag = null;
            drawerEl.classList.remove('is-resizing');
            if (shouldHideDrawerOnDrop(rawH)) {
                drawerState.height = DRAWER_DEFAULT_HEIGHT;
                setDrawerHidden(true);
            } else {
                saveDrawerPrefs();
            }
        });
        window.addEventListener('pointercancel', () => {
            if (!resizeDrag) return;
            resizeDrag = null;
            drawerEl.classList.remove('is-resizing');
            applyDrawerUI();
        });
        resizeHandleEl.addEventListener('dblclick', toggleDrawerExpanded);
    }

    loadDrawerPrefs();
    applyDrawerUI();
    bindHorizontalWheelScroll(drawerGridEl, () => !drawerEl.classList.contains('is-expanded'));
    bindHorizontalWheelScroll(drawerTabsEl);
    window.addEventListener('resize', () => applyDrawerUI());

    return {
        buildDrawerTabs,
        buildDrawerGrid,
        setDrawerHidden,
        toggleDrawerHidden,
        isDrawerHidden: () => drawerState.hidden
    };
}
