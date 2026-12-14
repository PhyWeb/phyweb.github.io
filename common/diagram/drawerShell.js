// Socle partagé du tiroir inférieur extensible/masquable (persistance, redimensionnement souris & clavier, recherche, molette horizontale)
import {
    DRAWER_DEFAULT_HEIGHT,
    computeDrawerHeightBounds,
    clampDrawerHeight,
    isDrawerMultiRow,
    shouldHideDrawerOnDrop,
    bindHorizontalWheelScroll
} from './drawerMetrics.js';

export function createSharedDrawerShell(options) {
    const {
        storageKey,
        drawerEl,
        drawerTabsEl,
        drawerGridEl,
        drawerSearchEl,
        btnToggleDrawer = document.getElementById('btnToggleDrawer'),
        btnShowDrawer = document.getElementById('btnShowDrawer'),
        btnExpandDrawer = document.getElementById('btnExpandDrawer'),
        btnClearSearch = document.getElementById('btnClearSearch'),
        resizeHandleEl = document.getElementById('drawerResizeHandle'),
        expandTitleCollapsed = 'Agrandir la banque en grille',
        expandTitleExpanded = 'Réduire la banque sur une ligne',
        onSearchChange
    } = options;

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
            const raw = window.localStorage?.getItem(storageKey);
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
            window.localStorage?.setItem(storageKey, JSON.stringify({
                hidden: drawerState.hidden,
                height: drawerState.height,
                lastExpandedHeight: drawerState.lastExpandedHeight
            }));
        } catch (_) {}
    }

    function applyDrawerUI() {
        const wsH = getWorkspaceHeight();
        const bounds = computeDrawerHeightBounds(wsH);
        const effectiveHeight = clampDrawerHeight(drawerState.height, wsH);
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
            btnExpandDrawer.title = expanded ? expandTitleExpanded : expandTitleCollapsed;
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

    // Redimensionnement par glissement de la bordure supérieure + support clavier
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

    btnToggleDrawer?.addEventListener('click', () => setDrawerHidden(true));
    btnShowDrawer?.addEventListener('click', () => setDrawerHidden(false));
    btnExpandDrawer?.addEventListener('click', toggleDrawerExpanded);
    window.addEventListener('resize', applyDrawerUI);

    if (drawerSearchEl) {
        drawerSearchEl.addEventListener('input', () => {
            if (btnClearSearch) btnClearSearch.hidden = !drawerSearchEl.value;
            if (drawerState.hidden) {
                setDrawerHidden(false);
            }
            onSearchChange?.(drawerSearchEl.value);
        });
    }

    if (btnClearSearch && drawerSearchEl) {
        btnClearSearch.addEventListener('click', () => {
            drawerSearchEl.value = '';
            btnClearSearch.hidden = true;
            onSearchChange?.('');
            drawerSearchEl.focus();
        });
    }

    loadDrawerPrefs();
    applyDrawerUI();
    bindHorizontalWheelScroll(drawerGridEl, () => !drawerEl.classList.contains('is-expanded'));
    bindHorizontalWheelScroll(drawerTabsEl);

    return {
        applyDrawerUI,
        setDrawerHidden,
        toggleDrawerHidden,
        setDrawerHeight,
        toggleDrawerExpanded,
        isDrawerHidden
    };
}

function normalizeSearchText(str) {
    return String(str || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * Contrôleur complet de tiroir catalogue partagé (onglets, recherche, grille de cartes,
 * insertion au clic et machine à états drag-from-drawer avec rollback si relâché hors scène).
 */
export function createSharedCatalogDrawer(ctx, adapters) {
    const { store, editor, dom, escHtml } = ctx;
    const { stageEl, drawerEl, drawerTabsEl, drawerGridEl, drawerSearchEl } = dom;
    const {
        storageKey,
        catalog,
        categories,
        expandTitleCollapsed,
        expandTitleExpanded,
        emptyLabel = 'Aucun élément trouvé',
        cardAttr = 'data-type',
        createPreviewCtx,
        renderCardThumb,
        onClickAdd,
        createGhost,
        initDragMeta,
        onDragOverStage,
        onDragLeaveStage,
        onDragDropOnStage,
        onDragCleanup
    } = adapters;

    let drawerDrag = null;
    let suppressDrawerClick = false;

    const shell = createSharedDrawerShell({
        storageKey,
        drawerEl,
        drawerTabsEl,
        drawerGridEl,
        drawerSearchEl,
        expandTitleCollapsed,
        expandTitleExpanded,
        onSearchChange: (q) => {
            editor.searchQuery = q;
            buildDrawerGrid();
        }
    });

    function isPointOverStage(clientX, clientY) {
        const r = stageEl.getBoundingClientRect();
        return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
    }

    function buildDrawerTabs() {
        drawerTabsEl.innerHTML = categories.map(cat => `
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

    function startDrawerDragListeners(cardEl, typeId, e) {
        const meta = initDragMeta ? initDragMeta(typeId) : {};
        if (meta === null) return;

        drawerDrag = {
            typeId,
            startClientX: e.clientX,
            startClientY: e.clientY,
            started: false,
            el: null,
            ghost: null,
            meta
        };

        const onMove = (ev) => {
            if (!drawerDrag) return;
            const moved = Math.hypot(ev.clientX - drawerDrag.startClientX, ev.clientY - drawerDrag.startClientY);
            if (!drawerDrag.started) {
                if (moved <= 6) return;
                drawerDrag.started = true;
                suppressDrawerClick = true;
                document.body.classList.add('is-dragging-from-drawer');
                drawerDrag.ghost = createGhost(drawerDrag.typeId, cardEl);
            }

            if (isPointOverStage(ev.clientX, ev.clientY)) {
                if (drawerDrag.ghost) drawerDrag.ghost.style.display = 'none';
                const rawPt = ctx.clientToScene(ev.clientX, ev.clientY);
                onDragOverStage(drawerDrag, rawPt, ev);
            } else {
                if (drawerDrag.ghost) {
                    drawerDrag.ghost.style.display = 'flex';
                    drawerDrag.ghost.style.left = `${ev.clientX}px`;
                    drawerDrag.ghost.style.top = `${ev.clientY}px`;
                    drawerDrag.ghost.classList.remove('is-valid');
                }
                onDragLeaveStage?.(drawerDrag);
            }
        };

        const onEnd = (ev) => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onEnd);
            window.removeEventListener('pointercancel', onEnd);
            document.body.classList.remove('is-dragging-from-drawer');

            const drag = drawerDrag;
            drawerDrag = null;
            onDragCleanup?.(drag);
            if (!drag) return;
            if (drag.ghost) drag.ghost.remove();

            if (drag.started) {
                const droppedOnStage = ev.type !== 'pointercancel' && isPointOverStage(ev.clientX, ev.clientY);
                if (drag.el && !droppedOnStage) {
                    store.undo();
                    store.redoStack = [];
                } else if (drag.el && droppedOnStage) {
                    onDragDropOnStage?.(drag);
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
        const q = normalizeSearchText(editor.searchQuery);
        const list = catalog.filter(item => {
            const catOk = editor.activeCategory === 'all' || item.category === editor.activeCategory;
            if (!catOk) return false;
            if (!q) return true;
            const hay = normalizeSearchText(`${item.name} ${item.keywords || ''}`);
            return hay.includes(q);
        });

        if (list.length === 0) {
            drawerGridEl.innerHTML = `<span class="has-text-grey is-size-7 ml-2">${emptyLabel} pour « ${escHtml(editor.searchQuery)} ».</span>`;
            return;
        }

        const previewCtx = createPreviewCtx ? createPreviewCtx() : undefined;
        drawerGridEl.innerHTML = list.map(item => `
          <button type="button" class="drawer-card" ${cardAttr}="${item.id}" title="Cliquer ou glisser sur le schéma : ${escHtml(item.name)}">
            <div class="drawer-card-thumb">${renderCardThumb(item, previewCtx)}</div>
            <span class="drawer-card-name">${escHtml(item.name)}</span>
          </button>
        `).join('');

        drawerGridEl.querySelectorAll('.drawer-card').forEach(card => {
            const typeId = card.getAttribute(cardAttr);
            card.addEventListener('click', () => {
                if (suppressDrawerClick) {
                    suppressDrawerClick = false;
                    return;
                }
                onClickAdd(typeId);
                ctx.setTool('select');
                ctx.renderScene();
                ctx.renderInspector();
            });
            card.addEventListener('pointerdown', (e) => {
                if (e.button !== 0) return;
                startDrawerDragListeners(card, typeId, e);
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
