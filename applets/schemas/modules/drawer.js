// Contrôleur du drawer inférieur (banque d'objets, recherche, redimensionnement, masquage, drag-and-drop vers le canvas)
import { CATALOG, CATEGORIES, getCatalogItem } from '../catalog.js';
import { computeObjectSnap } from '../snapping.js';

export const DRAWER_DEFAULT_HEIGHT = 172;
export const DRAWER_HIDE_THRESHOLD = 110;
export const DRAWER_MULTILINE_THRESHOLD = 216;
export const DRAWER_MIN_STAGE_HEIGHT = 180;
export const DRAWER_STORAGE_KEY = 'phyweb_schemas_drawer_v1';

export function computeDrawerHeightBounds(workspaceHeight) {
    const safeH = Number.isFinite(workspaceHeight) && workspaceHeight > 0 ? workspaceHeight : 720;
    const maxHeight = Math.max(DRAWER_DEFAULT_HEIGHT, Math.floor(safeH - DRAWER_MIN_STAGE_HEIGHT));
    const expandedDefault = Math.min(maxHeight, Math.max(300, Math.round(safeH * 0.45)));
    return {
        minHeight: DRAWER_DEFAULT_HEIGHT,
        maxHeight,
        expandedDefault
    };
}

export function clampDrawerHeight(rawHeight, workspaceHeight) {
    const { minHeight, maxHeight } = computeDrawerHeightBounds(workspaceHeight);
    if (!Number.isFinite(rawHeight)) return minHeight;
    return Math.round(Math.min(maxHeight, Math.max(minHeight, rawHeight)));
}

export function isDrawerMultiRow(height) {
    return Number.isFinite(height) && height >= DRAWER_MULTILINE_THRESHOLD;
}

export function shouldHideDrawerOnDrop(rawHeight) {
    return Number.isFinite(rawHeight) && rawHeight < DRAWER_HIDE_THRESHOLD;
}

export function createDrawerController(ctx) {
    const { store, editor, dom, escHtml } = ctx;
    const { stageEl, drawerEl, drawerTabsEl, drawerGridEl, drawerSearchEl } = dom;
    const btnToggleDrawer = document.getElementById('btnToggleDrawer');
    const btnShowDrawer = document.getElementById('btnShowDrawer');
    const btnExpandDrawer = document.getElementById('btnExpandDrawer');
    const resizeHandleEl = document.getElementById('drawerResizeHandle');

    let drawerDrag = null;
    let suppressDrawerClick = false;

    const drawerState = {
        hidden: false,
        height: DRAWER_DEFAULT_HEIGHT,
        lastExpandedHeight: null
    };

    function getWorkspaceHeight() {
        return drawerEl.parentElement?.getBoundingClientRect().height || window.innerHeight || 720;
    }

    function loadDrawerPrefs() {
        try {
            const raw = window.localStorage?.getItem(DRAWER_STORAGE_KEY);
            if (!raw) return;
            const parsed = JSON.parse(raw);
            if (typeof parsed?.hidden === 'boolean') drawerState.hidden = parsed.hidden;
            if (Number.isFinite(parsed?.height)) {
                drawerState.height = Math.max(DRAWER_DEFAULT_HEIGHT, Math.round(parsed.height));
            }
            if (Number.isFinite(parsed?.lastExpandedHeight) && isDrawerMultiRow(parsed.lastExpandedHeight)) {
                drawerState.lastExpandedHeight = Math.round(parsed.lastExpandedHeight);
            }
        } catch (_) {}
    }

    function saveDrawerPrefs() {
        try {
            window.localStorage?.setItem(DRAWER_STORAGE_KEY, JSON.stringify({
                hidden: drawerState.hidden,
                height: drawerState.height,
                lastExpandedHeight: drawerState.lastExpandedHeight
            }));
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
        if (btnToggleDrawer) {
            btnToggleDrawer.setAttribute('aria-expanded', String(!drawerState.hidden));
        }
        if (btnExpandDrawer) {
            btnExpandDrawer.classList.toggle('is-active', expanded);
            btnExpandDrawer.setAttribute('aria-pressed', String(expanded));
            btnExpandDrawer.title = expanded
                ? 'Réduire la banque d\'objets sur une ligne'
                : 'Agrandir la banque d\'objets en grille';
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

    function setDrawerHeight(rawHeight, { persist = true } = {}) {
        const clamped = clampDrawerHeight(rawHeight, getWorkspaceHeight());
        drawerState.height = clamped;
        if (isDrawerMultiRow(clamped)) {
            drawerState.lastExpandedHeight = clamped;
        }
        drawerState.hidden = false;
        applyDrawerUI();
        if (persist) saveDrawerPrefs();
    }

    function toggleDrawerExpanded() {
        const wsH = getWorkspaceHeight();
        const bounds = computeDrawerHeightBounds(wsH);
        const current = clampDrawerHeight(drawerState.height, wsH);
        if (!drawerState.hidden && isDrawerMultiRow(current)) {
            setDrawerHeight(DRAWER_DEFAULT_HEIGHT);
        } else {
            const target = (drawerState.lastExpandedHeight && isDrawerMultiRow(drawerState.lastExpandedHeight))
                ? drawerState.lastExpandedHeight
                : bounds.expandedDefault;
            setDrawerHeight(target);
        }
    }

    function isDrawerHidden() {
        return drawerState.hidden;
    }

    function isOverStage(clientX, clientY) {
        const r = stageEl.getBoundingClientRect();
        return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
    }

    function buildDrawerTabs() {
        drawerTabsEl.innerHTML = CATEGORIES.map(cat => `
          <button class="drawer-tab ${editor.activeCategory === cat.id ? 'is-active' : ''}" data-cat="${cat.id}">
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

    function startDrawerDragListeners(btn, typeId, e) {
        const def = getCatalogItem(typeId);
        if (!def) return;
        const bb = def.getBBox(def.defaultProps || {});
        const centerOffsetX = bb.x + bb.width / 2;
        const centerOffsetY = bb.y + bb.height / 2;

        drawerDrag = {
            typeId,
            startClientX: e.clientX,
            startClientY: e.clientY,
            active: false,
            item: null,
            ghostEl: null,
            centerOffsetX,
            centerOffsetY
        };

        const onMove = (ev) => {
            if (!drawerDrag) return;
            const dist = Math.hypot(ev.clientX - drawerDrag.startClientX, ev.clientY - drawerDrag.startClientY);
            if (!drawerDrag.active) {
                if (dist < 6) return;
                drawerDrag.active = true;
                suppressDrawerClick = true;
                document.body.classList.add('is-dragging-from-drawer');
                const ghost = document.createElement('div');
                ghost.className = 'drawer-drag-ghost';
                ghost.innerHTML = btn.innerHTML;
                document.body.appendChild(ghost);
                drawerDrag.ghostEl = ghost;
            }

            const overStage = isOverStage(ev.clientX, ev.clientY);
            if (overStage) {
                if (drawerDrag.ghostEl) drawerDrag.ghostEl.style.display = 'none';
                const pt = ctx.clientToScene(ev.clientX, ev.clientY);
                const rawX = pt.x - drawerDrag.centerOffsetX;
                const rawY = pt.y - drawerDrag.centerOffsetY;

                if (!drawerDrag.item) {
                    drawerDrag.item = store.addItem(drawerDrag.typeId, rawX, rawY);
                    ctx.setTool('select');
                }
                if (drawerDrag.item) {
                    const snap = computeObjectSnap(drawerDrag.item, rawX, rawY, store.scene.items, {
                        snapEnabled: editor.snapEnabled && !ev.altKey,
                        gridSize: editor.gridSize,
                        snapToGrid: editor.showGrid,
                        baseRotation: 0
                    });
                    drawerDrag.item.x = Math.round(snap.x);
                    drawerDrag.item.y = Math.round(snap.y);
                    drawerDrag.item.rotation = snap.rotation;
                    editor.activeGuides = snap.guides;
                    editor.snappedPort = snap.snappedPort;
                    ctx.renderScene();
                }
            } else {
                if (drawerDrag.ghostEl) {
                    drawerDrag.ghostEl.style.display = 'flex';
                    drawerDrag.ghostEl.style.left = `${ev.clientX}px`;
                    drawerDrag.ghostEl.style.top = `${ev.clientY}px`;
                }
                editor.activeGuides = [];
                editor.snappedPort = null;
                if (drawerDrag.item) {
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
            if (!drag) return;

            if (drag.ghostEl) drag.ghostEl.remove();
            editor.activeGuides = [];
            editor.snappedPort = null;

            if (drag.active) {
                const droppedOnStage = ev.type !== 'pointercancel' && isOverStage(ev.clientX, ev.clientY);
                if (drag.item && !droppedOnStage) {
                    // Annuler proprement l'ajout si l'objet est relâché hors de la zone de dessin
                    store.undo();
                    store.redoStack = [];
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
        const q = editor.searchQuery.trim().toLowerCase();
        const list = CATALOG.filter(item => {
            const catOk = editor.activeCategory === 'all' || item.category === editor.activeCategory;
            if (!catOk) return false;
            if (!q) return true;
            return item.name.toLowerCase().includes(q) || (item.keywords || '').toLowerCase().includes(q);
        });

        if (list.length === 0) {
            drawerGridEl.innerHTML = `<span class="has-text-grey is-size-7 ml-2">Aucun objet trouvé pour « ${escHtml(editor.searchQuery)} ».</span>`;
            return;
        }

        drawerGridEl.innerHTML = list.map(def => {
            const bb = def.getBBox(def.defaultProps || {});
            const pad = 10;
            const vb = `${bb.x - pad} ${bb.y - pad} ${bb.width + pad * 2} ${bb.height + pad * 2}`;
            const thumbSvg = `<svg viewBox="${vb}" xmlns="http://www.w3.org/2000/svg">${def.render(def.defaultProps || {}, 'thumb_' + def.id)}</svg>`;
            return `
              <button class="drawer-card" data-add-type="${def.id}" title="Cliquer ou glisser sur le schéma : ${def.name}">
                <div class="drawer-card-thumb">${thumbSvg}</div>
                <div class="drawer-card-name">${def.name}</div>
              </button>
            `;
        }).join('');

        drawerGridEl.querySelectorAll('[data-add-type]').forEach(btn => {
            btn.addEventListener('pointerdown', (e) => {
                if (e.button !== 0) return;
                startDrawerDragListeners(btn, btn.dataset.addType, e);
            });
            btn.addEventListener('click', () => {
                if (suppressDrawerClick) return;
                const typeId = btn.dataset.addType;
                const center = ctx.getViewportCenterScene();
                // Léger décalage aligné sur la grille si plusieurs objets sont ajoutés au même endroit
                const g = editor.gridSize || 10;
                const jitter = ((store.scene.items.length % 5) - 2) * g * 2;
                const sx = Math.round((center.x + jitter) / g) * g;
                const sy = Math.round((center.y + 40) / g) * g;
                store.addItem(typeId, sx, sy);
                ctx.setTool('select');
                ctx.renderScene();
                ctx.renderInspector();
            });
        });
    }

    // Convertir la molette verticale en défilement horizontal sur les onglets et sur la grille (uniquement en mode 1 ligne)
    const enableHorizontalWheel = (el, isVerticalMode = () => false) => {
        if (!el) return;
        el.addEventListener('wheel', (e) => {
            if (isVerticalMode()) return;
            if (el.scrollWidth <= el.clientWidth) return;
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                e.preventDefault();
                el.scrollLeft += e.deltaY;
            }
        }, { passive: false });
    };
    enableHorizontalWheel(drawerGridEl, () => drawerEl.classList.contains('is-expanded'));
    enableHorizontalWheel(drawerTabsEl);

    // Redimensionnement par glissement de la bordure supérieure du tiroir
    if (resizeHandleEl) {
        resizeHandleEl.addEventListener('pointerdown', (e) => {
            if (e.button !== 0 || drawerState.hidden) return;
            e.preventDefault();

            const startY = e.clientY;
            const startHeight = drawerEl.getBoundingClientRect().height || clampDrawerHeight(drawerState.height, getWorkspaceHeight());
            let currentRawHeight = startHeight;
            let moved = false;

            drawerEl.classList.add('is-resizing');
            document.body.classList.add('is-resizing-drawer');
            try { resizeHandleEl.setPointerCapture(e.pointerId); } catch (_) {}

            const onMove = (ev) => {
                const dy = startY - ev.clientY;
                if (!moved && Math.abs(dy) < 3) return;
                moved = true;
                currentRawHeight = startHeight + dy;
                const wsH = getWorkspaceHeight();
                if (shouldHideDrawerOnDrop(currentRawHeight)) {
                    const previewH = Math.max(44, Math.round(currentRawHeight));
                    drawerEl.style.setProperty('--drawer-height', `${previewH}px`);
                    drawerEl.classList.add('is-will-hide');
                    drawerEl.classList.remove('is-expanded');
                } else {
                    const h = clampDrawerHeight(currentRawHeight, wsH);
                    drawerEl.style.setProperty('--drawer-height', `${h}px`);
                    drawerEl.classList.remove('is-will-hide');
                    drawerEl.classList.toggle('is-expanded', isDrawerMultiRow(h));
                }
            };

            const onEnd = (ev) => {
                window.removeEventListener('pointermove', onMove);
                window.removeEventListener('pointerup', onEnd);
                window.removeEventListener('pointercancel', onEnd);
                drawerEl.classList.remove('is-resizing', 'is-will-hide');
                document.body.classList.remove('is-resizing-drawer');
                try { resizeHandleEl.releasePointerCapture(ev.pointerId); } catch (_) {}

                if (!moved || ev.type === 'pointercancel') {
                    applyDrawerUI();
                    return;
                }
                if (shouldHideDrawerOnDrop(currentRawHeight)) {
                    // Conserver la hauteur précédente afin de la restaurer à la réouverture
                    drawerState.height = clampDrawerHeight(startHeight, getWorkspaceHeight());
                    setDrawerHidden(true);
                } else {
                    setDrawerHeight(currentRawHeight);
                }
            };

            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onEnd);
            window.addEventListener('pointercancel', onEnd);
        });

        resizeHandleEl.addEventListener('dblclick', (e) => {
            e.preventDefault();
            toggleDrawerExpanded();
        });

        resizeHandleEl.addEventListener('keydown', (e) => {
            if (drawerState.hidden) return;
            const wsH = getWorkspaceHeight();
            const bounds = computeDrawerHeightBounds(wsH);
            const current = clampDrawerHeight(drawerState.height, wsH);
            if (e.key === 'ArrowUp') {
                e.preventDefault();
                setDrawerHeight(current + 48);
            } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (current <= bounds.minHeight) {
                    setDrawerHidden(true);
                } else {
                    setDrawerHeight(current - 48);
                }
            } else if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                toggleDrawerExpanded();
            } else if (e.key === 'Home') {
                e.preventDefault();
                setDrawerHeight(bounds.minHeight);
            } else if (e.key === 'End') {
                e.preventDefault();
                setDrawerHeight(bounds.maxHeight);
            }
        });
    }

    // Boutons masquer / réafficher / agrandir & recherche
    btnToggleDrawer?.addEventListener('click', () => setDrawerHidden(true));
    btnShowDrawer?.addEventListener('click', () => setDrawerHidden(false));
    btnExpandDrawer?.addEventListener('click', toggleDrawerExpanded);
    window.addEventListener('resize', applyDrawerUI);

    const btnClearSearch = document.getElementById('btnClearSearch');
    drawerSearchEl.addEventListener('input', () => {
        editor.searchQuery = drawerSearchEl.value;
        if (btnClearSearch) btnClearSearch.hidden = !drawerSearchEl.value;
        if (drawerState.hidden) {
            setDrawerHidden(false);
        }
        buildDrawerGrid();
    });

    if (btnClearSearch) {
        btnClearSearch.addEventListener('click', () => {
            drawerSearchEl.value = '';
            editor.searchQuery = '';
            btnClearSearch.hidden = true;
            buildDrawerGrid();
            drawerSearchEl.focus();
        });
    }

    document.getElementById('btnOpenShapes')?.addEventListener('click', () => {
        editor.activeCategory = 'formes';
        if (editor.searchQuery) {
            drawerSearchEl.value = '';
            editor.searchQuery = '';
            if (btnClearSearch) btnClearSearch.hidden = true;
        }
        setDrawerHidden(false);
        buildDrawerTabs();
        buildDrawerGrid();
    });

    loadDrawerPrefs();
    applyDrawerUI();

    return {
        buildDrawerTabs,
        buildDrawerGrid,
        setDrawerHidden,
        toggleDrawerHidden,
        setDrawerHeight,
        toggleDrawerExpanded,
        isDrawerHidden
    };
}
