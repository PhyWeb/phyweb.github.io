// Socle partagé pour le menu contextuel et les raccourcis clavier des éditeurs de schémas PhyWeb
import { escHtml } from './utils.js';

/**
 * Gère un menu contextuel flottant borné au viewport, avec fermeture globale
 * (clic extérieur, perte de focus fenêtre, redimensionnement).
 */
export function createContextMenuHelper({ onBlur } = {}) {
    let contextMenuEl = null;

    function closeContextMenu() {
        if (contextMenuEl) {
            contextMenuEl.remove();
            contextMenuEl = null;
        }
    }

    document.addEventListener('pointerdown', (e) => {
        if (contextMenuEl && !contextMenuEl.contains(e.target)) {
            closeContextMenu();
        }
    });
    window.addEventListener('blur', () => {
        closeContextMenu();
        onBlur?.();
    });
    window.addEventListener('resize', closeContextMenu);

    function openContextMenu(clientX, clientY, actions) {
        closeContextMenu();
        const menu = document.createElement('div');
        menu.className = 'schemas-context-menu';
        menu.setAttribute?.('role', 'menu');

        for (const act of actions) {
            if (act.divider) {
                const div = document.createElement('div');
                div.className = 'context-menu-divider';
                menu.appendChild(div);
                continue;
            }
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `context-menu-item${act.danger ? ' is-danger' : ''}`;
            btn.disabled = Boolean(act.disabled);
            btn.innerHTML = `<i class="fas ${act.icon}"></i><span>${escHtml(act.label)}</span>${act.kbd ? `<span class="context-menu-kbd">${escHtml(act.kbd)}</span>` : ''}`;
            btn.addEventListener('click', () => {
                closeContextMenu();
                act.onClick?.();
            });
            menu.appendChild(btn);
        }

        document.body.appendChild(menu);
        const rect = menu.getBoundingClientRect?.() || {};
        const mw = rect.width || menu.offsetWidth || 210;
        const mh = rect.height || menu.offsetHeight || 200;
        menu.style.left = `${Math.min(window.innerWidth - mw - 8, Math.max(8, clientX))}px`;
        menu.style.top = `${Math.min(window.innerHeight - mh - 8, Math.max(8, clientY))}px`;
        contextMenuEl = menu;
    }

    return { openContextMenu, closeContextMenu };
}

/**
 * Câble la molette (zoom centré sur le curseur) et les raccourcis clavier standards
 * (Fichier, Undo/Redo, Copier/Couper/Coller/Dupliquer, Groupes, Verrouillage, Suppr,
 * Flèches, Zoom +/-/0, Espace pan, Aide F1/?).
 */
export function bindDiagramKeyboardAndWheel({
    ctx,
    store,
    editor,
    svgEl,
    stageEl,
    notify,
    isEditableTarget,
    closeContextMenu,
    onWheelBefore,
    onEscape,
    onBeforeSpace,
    onTab,
    onArrowMove,
    onCustomKey,
    onSelectAll = () => { store.selectAll(); ctx.renderScene(); ctx.renderInspector(); },
    onCopy = () => { if (store.copySelected() > 0) { notify?.('Sélection copiée.'); return true; } return false; },
    onCut = () => { if (store.cutSelected() > 0) { ctx.renderScene(); ctx.renderInspector(); return true; } return false; },
    onPaste = () => { if (store.hasClipboard()) { store.pasteClipboard(); ctx.renderScene(); ctx.renderInspector(); return true; } return false; },
    onToggleLock = () => { store.toggleLockSelected(); ctx.renderScene(); ctx.renderInspector(); },
    onGroup = () => { store.groupSelected(); ctx.renderScene(); ctx.renderInspector(); },
    onUngroup = () => { store.ungroupSelected(); ctx.renderScene(); ctx.renderInspector(); }
}) {
    const defaultEditable = (el) => {
        const tag = el?.tagName;
        return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el?.isContentEditable);
    };
    const checkEditable = isEditableTarget || defaultEditable;

    svgEl.addEventListener('wheel', (e) => {
        e.preventDefault();
        onWheelBefore?.();
        const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
        ctx.zoomAt(factor, e.clientX, e.clientY);
    }, { passive: false });

    window.addEventListener('keydown', (e) => {
        if (document.querySelector('.modal.is-active')) return;

        const isAltGr = Boolean(e.getModifierState && e.getModifierState('AltGraph'));
        const ctrl = (e.ctrlKey || e.metaKey) && !isAltGr;
        const isAlt = e.altKey && !isAltGr;
        const key = e.key.toLowerCase();

        if (ctrl && !isAlt) {
            if (key === 'n') { e.preventDefault(); ctx.handleNewScene?.(); return; }
            if (key === 's') { e.preventDefault(); ctx.handleSaveJSON?.(); return; }
            if (key === 'o') { e.preventDefault(); ctx.triggerLoadJSON?.(); return; }
            if (key === 'p') { e.preventDefault(); ctx.openExportModal?.('print'); return; }
        }

        if (e.key === 'F1' && !ctrl && !isAlt && !e.shiftKey) {
            e.preventDefault();
            ctx.openShortcutsModal?.();
            return;
        }

        if (checkEditable(e.target) || checkEditable(document.activeElement)) return;

        if (ctrl && !isAlt) {
            if (key === 'z') {
                e.preventDefault();
                if (e.shiftKey) { if (store.redo()) { ctx.renderScene(); ctx.renderInspector(); } }
                else { if (store.undo()) { ctx.renderScene(); ctx.renderInspector(); } }
                return;
            }
            if (key === 'y') {
                e.preventDefault();
                if (store.redo()) { ctx.renderScene(); ctx.renderInspector(); }
                return;
            }
            if (key === 'c') {
                if (store.selected.length > 0 && onCopy()) e.preventDefault();
                return;
            }
            if (key === 'x') {
                if (store.selected.length > 0 && onCut()) e.preventDefault();
                return;
            }
            if (key === 'v') {
                if (store.hasClipboard() && onPaste()) e.preventDefault();
                return;
            }
            if (key === 'd') {
                e.preventDefault();
                if (store.duplicateSelected()) { ctx.renderScene(); ctx.renderInspector(); }
                return;
            }
            if (key === 'a') {
                e.preventDefault();
                onSelectAll();
                return;
            }
            if (key === 'g') {
                e.preventDefault();
                if (e.shiftKey) onUngroup();
                else onGroup();
                return;
            }
            if (e.shiftKey && key === 'l') {
                if (store.selected.length > 0) {
                    e.preventDefault();
                    onToggleLock();
                }
                return;
            }
        }

        if (e.key === 'Escape') {
            closeContextMenu?.();
            onEscape?.();
            return;
        }

        if (e.key === 'Tab' && onTab?.(e)) {
            return;
        }

        if (e.key === ' ' || e.code === 'Space') {
            if (onBeforeSpace?.(e)) return;
            e.preventDefault();
            editor.spaceDown = true;
            stageEl.classList.add('is-panning');
            return;
        }

        if (e.key === 'Delete' || e.key === 'Backspace') {
            if (store.deleteSelected()) {
                e.preventDefault();
                ctx.renderScene();
                ctx.renderInspector();
            }
            return;
        }

        if (!ctrl && !isAlt && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
            onArrowMove?.(e);
            return;
        }

        if (!isAlt) {
            if (e.key === '+' || e.key === '=') {
                e.preventDefault();
                const r = svgEl.getBoundingClientRect();
                ctx.zoomAt(1.2, r.left + r.width / 2, r.top + r.height / 2);
                return;
            }
            if (e.key === '-') {
                e.preventDefault();
                const r = svgEl.getBoundingClientRect();
                ctx.zoomAt(1 / 1.2, r.left + r.width / 2, r.top + r.height / 2);
                return;
            }
            if (e.key === '0') {
                e.preventDefault();
                ctx.fitViewToScene();
                return;
            }
        }

        if (ctrl || isAlt) return;

        if (e.key === '?') {
            e.preventDefault();
            ctx.openShortcutsModal?.();
            return;
        }

        onCustomKey?.(key, e);
    });

    window.addEventListener('keyup', (e) => {
        if (e.key === ' ' || e.code === 'Space') {
            editor.spaceDown = false;
            if (!editor.drag) stageEl.classList.remove('is-panning');
        }
    });
}
