// Constantes et calculs purs du drawer inférieur partagés entre les éditeurs de schémas PhyWeb

export const DRAWER_DEFAULT_HEIGHT = 172;
export const DRAWER_HIDE_THRESHOLD = 110;
export const DRAWER_MULTILINE_THRESHOLD = 216;
export const DRAWER_MIN_STAGE_HEIGHT = 180;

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

/**
 * Permet de faire défiler horizontalement un conteneur (tiroir sur 1 ligne, onglets)
 * avec la molette verticale classique, tout en conservant le défilement natif sinon.
 */
export function bindHorizontalWheelScroll(el, shouldIntercept = () => true) {
    if (!el) return;
    el.addEventListener('wheel', (e) => {
        if (!shouldIntercept()) return;
        if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
        if (el.scrollWidth <= el.clientWidth) return;
        e.preventDefault();
        el.scrollLeft += e.deltaY;
    }, { passive: false });
}
