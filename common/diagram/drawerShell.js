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
