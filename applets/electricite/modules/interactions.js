// Contrôleur des interactions souris, clavier, molette, menu contextuel et édition en ligne
import { getCatalogItem } from '../catalog.js';
import {
    GRID_SIZE,
    snapToGrid,
    snapPointToGrid,
    findNearestSnapTarget,
    buildWirePreviewPoints
} from '../geometry.js';

export function resolveComponentInlineProp(el) {
    if (!el || !el.type) return { prop: 'label', dy: -26 };
    if (el.type === 'oscilloscope') return { prop: 'channel', dy: -30 };
    if (el.type === 'quadripole') return { prop: 'innerText', dy: 0 };
    if (el.type === 'dipole-generique' && !String(el.props?.label || '').trim()) {
        return { prop: 'innerText', dy: 0 };
    }
    return { prop: 'label', dy: -26 };
}

export function createInteractionsController(ctx) {
    const { store, editor, dom, escHtml, notify } = ctx;
    const { stageEl, svgEl, drawerEl, stageDeleteZoneEl, stageDeleteZoneTextEl } = dom;

    let contextMenuEl = null;
    let inlineEditorEl = null;
    let rightClickStart = null;

    function isEditableTarget(target) {
        if (!target) return false;
        const tag = target.tagName;
        return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    }

    function isDrawerHidden() {
        return Boolean(drawerEl && drawerEl.classList.contains('is-hidden'));
    }

    function isOverDeleteZone(clientX, clientY) {
        if (!isDrawerHidden() && drawerEl) {
            const dr = drawerEl.getBoundingClientRect();
            return clientX >= dr.left && clientX <= dr.right && clientY >= dr.top && clientY <= dr.bottom;
        }
        if (stageDeleteZoneEl) {
            const pr = stageDeleteZoneEl.getBoundingClientRect();
            return clientX >= pr.left && clientX <= pr.right && clientY >= pr.top && clientY <= pr.bottom;
        }
        return false;
    }

    function updateDeleteZoneFeedback(clientX, clientY) {
        const over = isOverDeleteZone(clientX, clientY);
        if (!isDrawerHidden()) {
            drawerEl?.classList.toggle('is-drop-delete', over);
            stageEl.classList.remove('is-show-delete-pill');
            stageDeleteZoneEl?.classList.remove('is-hot');
        } else {
            drawerEl?.classList.remove('is-drop-delete');
            stageEl.classList.add('is-show-delete-pill');
            stageDeleteZoneEl?.classList.toggle('is-hot', over);
            if (stageDeleteZoneTextEl) {
                stageDeleteZoneTextEl.textContent = over
                    ? 'Relâcher ici pour supprimer'
                    : 'Glisser ici pour supprimer';
            }
        }
    }

    function clearDeleteZoneFeedback() {
        drawerEl?.classList.remove('is-drop-delete');
        stageEl.classList.remove('is-show-delete-pill');
        stageDeleteZoneEl?.classList.remove('is-hot');
        if (stageDeleteZoneTextEl) {
            stageDeleteZoneTextEl.textContent = 'Glisser ici pour supprimer';
        }
    }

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
        editor.spaceDown = false;
        stageEl.classList.remove('is-panning');
    });
    window.addEventListener('resize', closeContextMenu);

    function closeInlineEditor() {
        if (inlineEditorEl) {
            inlineEditorEl.remove();
            inlineEditorEl = null;
        }
    }

    function openInlineTextEditor(kind, el) {
        closeInlineEditor();
        if (!el || el.locked) return;
        const rect = svgEl.getBoundingClientRect();
        let sx = 0, sy = 0, currentText = '';
        let compInlineProp = 'label';
        if (kind === 'label') {
            sx = el.x; sy = el.y; currentText = el.text || '';
        } else if (kind === 'component') {
            const target = resolveComponentInlineProp(el);
            compInlineProp = target.prop;
            sx = el.x;
            sy = el.y + target.dy;
            currentText = el.props?.[compInlineProp] ?? '';
        } else if (kind === 'voltage') {
            sx = (el.x1 + el.x2) / 2; sy = (el.y1 + el.y2) / 2; currentText = el.label || '';
        } else if (kind === 'wire') {
            sx = (el.x1 + el.x2) / 2; sy = (el.y1 + el.y2) / 2; currentText = el.currentArrow?.label || 'I';
        } else {
            return;
        }

        const clientX = rect.left + editor.panX + sx * editor.zoom;
        const clientY = rect.top + editor.panY + sy * editor.zoom;

        const isMultiline = kind === 'label';
        const inp = document.createElement(isMultiline ? 'textarea' : 'input');
        if (!isMultiline) {
            inp.type = 'text';
        } else {
            const lineCount = String(currentText).split('\n').length;
            inp.rows = Math.max(1, Math.min(5, lineCount));
        }
        inp.className = 'inline-text-editor';
        inp.value = currentText;
        inp.style.left = `${Math.max(12, Math.min(window.innerWidth - 180, clientX - 60))}px`;
        inp.style.top = `${Math.max(12, Math.min(window.innerHeight - (isMultiline ? 76 : 48), clientY - 16))}px`;
        document.body.appendChild(inp);
        inlineEditorEl = inp;
        inp.focus();
        inp.select();

        let committed = false;
        const commit = () => {
            if (committed) return;
            committed = true;
            const val = inp.value;
            closeInlineEditor();
            if (val !== currentText) {
                store.pushHistory();
                if (kind === 'label') el.text = val;
                else if (kind === 'component') {
                    el.props[compInlineProp] = val;
                    if (compInlineProp === 'label' && val.trim() && el.props.labelPos === 'none') {
                        el.props.labelPos = 'auto';
                    }
                }
                else if (kind === 'voltage') el.label = val;
                else if (kind === 'wire') {
                    if (!el.currentArrow) el.currentArrow = { enabled: true, label: val, reverse: false, side: 'top', pos: 0.5, color: '', electronMode: false };
                    else { el.currentArrow.enabled = true; el.currentArrow.label = val; }
                }
                ctx.renderScene();
                ctx.renderInspector();
            }
        };

        inp.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter' && (!isMultiline || !ev.shiftKey)) {
                ev.preventDefault();
                commit();
            } else if (ev.key === 'Escape') {
                committed = true;
                closeInlineEditor();
            }
        });
        inp.addEventListener('blur', commit);
    }

    function openContextMenu(clientX, clientY, scenePt, hit) {
        closeContextMenu();
        if (hit && !store.isSelected(hit.kind, hit.id)) {
            store.selectWithGroup(hit.kind, hit.id);
            ctx.renderScene();
            ctx.renderInspector();
        }
        const entries = store.getSelectedElements();
        const menu = document.createElement('div');
        menu.className = 'schemas-context-menu';
        const items = [];

        if (entries.length === 1 && entries[0].kind === 'component' && !entries[0].el.locked) {
            items.push({ label: 'Pivoter +90° (R)', icon: 'fa-rotate-right', fn: () => ctx.rotateSelectedBy(90) });
            items.push({ label: 'Pivoter +45° (E)', icon: 'fa-compass-drafting', fn: () => ctx.rotateSelectedBy(45) });
            items.push({ label: 'Pivoter −45° (Maj+E)', icon: 'fa-rotate-left', fn: () => ctx.rotateSelectedBy(-45) });
            items.push({ label: 'Miroir horizontal (F)', icon: 'fa-left-right', fn: () => ctx.flipSelected('x') });
            items.push({ divider: true });
        }
        if (entries.length === 1 && entries[0].kind === 'wire' && !entries[0].el.locked) {
            const wire = entries[0].el;
            const hasCur = Boolean(wire.currentArrow?.enabled);
            items.push({
                label: hasCur ? "Masquer la flèche d'intensité" : "Ajouter une flèche d'intensité (I)",
                icon: 'fa-arrow-right',
                fn: () => {
                    if (wire.locked) return;
                    store.pushHistory();
                    if (!wire.currentArrow) wire.currentArrow = { enabled: true, label: 'I', reverse: false, side: 'top', pos: 0.5, color: '', electronMode: false };
                    else wire.currentArrow.enabled = !wire.currentArrow.enabled;
                    ctx.renderScene();
                    ctx.renderInspector();
                }
            });
            if (hasCur) {
                items.push({
                    label: "Inverser le sens du courant",
                    icon: 'fa-arrows-left-right',
                    fn: () => {
                        if (wire.locked) return;
                        store.pushHistory();
                        wire.currentArrow.reverse = !wire.currentArrow.reverse;
                        ctx.renderScene();
                    }
                });
            }
            items.push({ divider: true });
        }
        if (entries.length > 0) {
            const allLocked = entries.every(e => Boolean(e.el.locked));
            const hasUnlocked = entries.some(e => !e.el.locked);
            items.push({ label: 'Copier (Ctrl+C)', icon: 'fa-copy', fn: () => { store.copySelected(); notify('Copié !'); } });
            items.push({ label: 'Dupliquer (Ctrl+D)', icon: 'fa-clone', fn: () => { store.duplicateSelected(); ctx.renderScene(); ctx.renderInspector(); } });
            items.push({
                label: allLocked ? 'Déverrouiller (Ctrl+Maj+L)' : 'Verrouiller (Ctrl+Maj+L)',
                icon: allLocked ? 'fa-lock-open' : 'fa-lock',
                fn: () => { store.toggleLockSelected(); ctx.renderScene(); ctx.renderInspector(); }
            });
            if (entries.length >= 2 && !store.isSingleGroupSelected()) {
                items.push({ label: 'Grouper (Ctrl+G)', icon: 'fa-object-group', fn: () => { store.groupSelected(); ctx.renderScene(); ctx.renderInspector(); } });
            }
            if (store.hasGroupedSelection()) {
                items.push({ label: 'Dégrouper (Ctrl+Maj+G)', icon: 'fa-object-ungroup', fn: () => { store.ungroupSelected(); ctx.renderScene(); ctx.renderInspector(); } });
            }
            if (hasUnlocked) {
                items.push({ label: 'Supprimer (Suppr)', icon: 'fa-trash', danger: true, fn: () => { store.deleteSelected(); ctx.renderScene(); ctx.renderInspector(); } });
            }
        } else {
            if (store.hasClipboard()) {
                items.push({ label: 'Coller ici (Ctrl+V)', icon: 'fa-paste', fn: () => { store.pasteClipboard({ atPoint: scenePt }); ctx.renderScene(); ctx.renderInspector(); } });
            }
            items.push({ label: 'Tracer un fil (W)', icon: 'fa-minus', fn: () => ctx.setTool('wire') });
            items.push({ label: 'Flèche de tension (U)', icon: 'fa-arrow-up-long', fn: () => ctx.setTool('voltage') });
            items.push({ label: 'Flèche de maille (O)', icon: 'fa-rotate-right', fn: () => ctx.setTool('loop') });
            items.push({ label: 'Ajouter une légende (L)', icon: 'fa-font', fn: () => { const lbl = store.addLabel(scenePt.x, scenePt.y, 'Texte'); ctx.renderScene(); ctx.renderInspector(); requestAnimationFrame(() => openInlineTextEditor('label', lbl)); } });
            items.push({ divider: true });
            items.push({ label: 'Adapter la vue (0)', icon: 'fa-expand', fn: () => ctx.fitViewToScene() });
        }

        menu.innerHTML = items.map((it, i) => it.divider
            ? '<div class="context-menu-divider"></div>'
            : `<button type="button" class="context-menu-item ${it.danger ? 'is-danger' : ''}" data-idx="${i}"><i class="fas ${it.icon}"></i><span>${escHtml(it.label)}</span></button>`
        ).join('');

        document.body.appendChild(menu);
        const mw = menu.offsetWidth || 210;
        const mh = menu.offsetHeight || 200;
        menu.style.left = `${Math.min(window.innerWidth - mw - 8, Math.max(8, clientX))}px`;
        menu.style.top = `${Math.min(window.innerHeight - mh - 8, Math.max(8, clientY))}px`;
        contextMenuEl = menu;

        menu.querySelectorAll('.context-menu-item').forEach(btn => {
            btn.addEventListener('click', () => {
                const it = items[Number(btn.dataset.idx)];
                closeContextMenu();
                it?.fn?.();
            });
        });
    }

    function getHitFromEvent(e) {
        const handleEl = e.target.closest?.('[data-handle]');
        if (handleEl) return { handle: handleEl.dataset.handle, elNode: handleEl };
        const node = e.target.closest?.('[data-kind][data-id]');
        if (node) return { kind: node.dataset.kind, id: node.dataset.id };
        return null;
    }

    function moveElementToDelta(kind, el, snapOrigin, dx, dy) {
        if (kind === 'component' || kind === 'loop') {
            el.x = Math.round(snapOrigin.x + dx);
            el.y = Math.round(snapOrigin.y + dy);
        } else if (kind === 'wire' || kind === 'voltage') {
            el.x1 = Math.round(snapOrigin.x1 + dx);
            el.y1 = Math.round(snapOrigin.y1 + dy);
            el.x2 = Math.round(snapOrigin.x2 + dx);
            el.y2 = Math.round(snapOrigin.y2 + dy);
        } else if (kind === 'label') {
            el.x = Math.round(snapOrigin.x + dx);
            el.y = Math.round(snapOrigin.y + dy);
            el.targetX = Math.round(snapOrigin.targetX + dx);
            el.targetY = Math.round(snapOrigin.targetY + dy);
        }
    }

    // ---------------------------------------------------------------------
    // POINTER DOWN
    // ---------------------------------------------------------------------
    svgEl.addEventListener('pointerdown', (e) => {
        closeContextMenu();
        closeInlineEditor();

        // Clic droit -> pan si glissé, menu contextuel si clic court (ou annule fil en cours)
        if (e.button === 2) {
            e.preventDefault();
            if (editor.pendingWire || editor.pendingVoltage) {
                editor.pendingWire = null;
                editor.pendingVoltage = null;
                ctx.renderOverlay();
                return;
            }
            rightClickStart = {
                clientX: e.clientX,
                clientY: e.clientY,
                panX: editor.panX,
                panY: editor.panY,
                moved: false,
                hit: getHitFromEvent(e)
            };
            return;
        }

        // Molette enfoncée ou outil Main ou Espace -> Pan
        if (e.button === 1 || editor.tool === 'pan' || editor.spaceDown) {
            e.preventDefault();
            editor.drag = {
                kind: 'pan',
                startClientX: e.clientX,
                startClientY: e.clientY,
                startPanX: editor.panX,
                startPanY: editor.panY
            };
            stageEl.classList.add('is-panning');
            return;
        }

        if (e.button !== 0) return;

        const pt = ctx.clientToScene(e.clientX, e.clientY);
        const hit = getHitFromEvent(e);

        // OUTIL FIL ÉLECTRIQUE (W)
        if (editor.tool === 'wire') {
            const snapped = findNearestSnapTarget(pt.x, pt.y, store.scene, getCatalogItem, {
                snapEnabled: editor.snapEnabled && !e.altKey
            });
            if (!editor.pendingWire) {
                // Évite qu'un double-clic juste après une fin de chaîne ne redémarre un fil orphelin
                if (e.detail >= 2) return;
                editor.pendingWire = {
                    start: { x: snapped.x, y: snapped.y },
                    cursor: { x: snapped.x, y: snapped.y },
                    flipBend: false
                };
                ctx.renderOverlay();
            } else {
                const start = editor.pendingWire.start;
                // Double-clic fluide : termine la chaîne sans ajouter de segment parasite
                if (e.detail >= 2 && Math.hypot(pt.x - start.x, pt.y - start.y) <= 12) {
                    editor.pendingWire = null;
                    ctx.renderOverlay();
                    return;
                }
                const pts = buildWirePreviewPoints(start, { x: snapped.x, y: snapped.y }, editor.wireMode, editor.pendingWire.flipBend);
                if (pts.length >= 2) {
                    store.addWirePolyline(pts, editor.wireDefaults);
                    ctx.renderScene();
                    ctx.renderInspector();
                }
                // Terminer automatiquement la chaîne sur une borne, un fil existant (extrémité ou dérivation en T), ou clic sur place
                const endsChain = (
                    snapped.kind === 'pin' ||
                    snapped.kind === 'wire-end' ||
                    snapped.kind === 'wire-mid' ||
                    Math.hypot(snapped.x - start.x, snapped.y - start.y) < 1
                );
                if (endsChain) {
                    editor.pendingWire = null;
                } else {
                    editor.pendingWire = {
                        start: { x: snapped.x, y: snapped.y },
                        cursor: { x: snapped.x, y: snapped.y },
                        flipBend: editor.pendingWire.flipBend
                    };
                }
                ctx.renderOverlay();
            }
            return;
        }

        // OUTIL FLÈCHE DE TENSION LIBRE (U)
        if (editor.tool === 'voltage') {
            e.preventDefault();
            const p = editor.snapEnabled && !e.altKey ? snapPointToGrid(pt.x, pt.y, GRID_SIZE) : { x: Math.round(pt.x), y: Math.round(pt.y) };
            if (!editor.pendingVoltage) {
                editor.pendingVoltage = { start: p, cursor: p };
                ctx.renderOverlay();
            } else {
                const v = store.addVoltage(editor.pendingVoltage.start.x, editor.pendingVoltage.start.y, p.x, p.y, { label: 'u' });
                editor.pendingVoltage = null;
                if (v) {
                    ctx.setTool('select');
                    ctx.renderScene();
                    ctx.renderInspector();
                    requestAnimationFrame(() => openInlineTextEditor('voltage', v));
                } else {
                    ctx.renderOverlay();
                }
            }
            return;
        }

        // OUTIL FLÈCHE D'INTENSITÉ SUR FIL (C)
        if (editor.tool === 'current') {
            if (hit && hit.kind === 'wire') {
                const wire = store._findElement('wire', hit.id);
                if (wire && !wire.locked) {
                    store.pushHistory();
                    if (!wire.currentArrow) {
                        wire.currentArrow = { enabled: true, label: 'I', reverse: false, side: 'top', pos: 0.5, color: '', electronMode: false };
                    } else if (!wire.currentArrow.enabled) {
                        wire.currentArrow.enabled = true;
                    } else {
                        wire.currentArrow.reverse = !wire.currentArrow.reverse;
                    }
                    store.selection = { kind: 'wire', id: wire.id };
                    ctx.renderScene();
                    ctx.renderInspector();
                }
            } else {
                notify('Cliquez directement sur un fil pour poser ou inverser une flèche de courant.');
            }
            return;
        }

        // OUTIL FLÈCHE DE MAILLE (O)
        if (editor.tool === 'loop') {
            const p = editor.snapEnabled && !e.altKey ? snapPointToGrid(pt.x, pt.y, GRID_SIZE) : { x: Math.round(pt.x), y: Math.round(pt.y) };
            store.addLoop(p.x, p.y);
            ctx.setTool('select');
            ctx.renderScene();
            ctx.renderInspector();
            return;
        }

        // OUTIL LÉGENDE (L)
        if (editor.tool === 'label') {
            e.preventDefault();
            const lbl = store.addLabel(pt.x, pt.y, 'U = 6 V');
            ctx.setTool('select');
            ctx.renderScene();
            ctx.renderInspector();
            requestAnimationFrame(() => openInlineTextEditor('label', lbl));
            return;
        }

        // OUTIL SÉLECTION (V)
        // 1. Poignées d'extrémité (fil, tension, légende)
        if (hit?.handle) {
            const sel = store.selection;
            const el = sel ? store._findElement(sel.kind, sel.id) : null;
            if (!el || el.locked) return;
            editor.drag = {
                kind: 'handle',
                handle: hit.handle,
                elKind: sel.kind,
                el,
                pushed: false
            };
            return;
        }

        // 2. Clic sur un élément existant
        if (hit && hit.kind && hit.id) {
            if (e.shiftKey) {
                if (e.altKey) store.toggleSelection(hit.kind, hit.id);
                else store.toggleSelectionWithGroup(hit.kind, hit.id);
                ctx.renderScene();
                ctx.renderInspector();
                return;
            }
            if (!store.isSelected(hit.kind, hit.id)) {
                if (e.altKey) store.selection = { kind: hit.kind, id: hit.id };
                else store.selectWithGroup(hit.kind, hit.id);
                ctx.renderScene();
                ctx.renderInspector();
            }

            const movable = store.getSelectedElements().filter(en => !en.el.locked);
            if (movable.length > 0) {
                editor.drag = {
                    kind: 'move',
                    startX: pt.x,
                    startY: pt.y,
                    moved: false,
                    pushed: false,
                    items: movable.map(({ kind, id, el }) => ({
                        kind,
                        id,
                        el,
                        orig: JSON.parse(JSON.stringify(el))
                    }))
                };
            }
            return;
        }

        // 3. Clic dans le vide -> cadre de sélection (marquee)
        if (!e.shiftKey) {
            store.clearSelection();
            ctx.renderScene();
            ctx.renderInspector();
        }
        editor.drag = {
            kind: 'marquee',
            startX: pt.x,
            startY: pt.y,
            currX: pt.x,
            currY: pt.y,
            additive: e.shiftKey
        };
    });

    // ---------------------------------------------------------------------
    // DOUBLE-CLIC : actions rapides (interrupteur, inverseur, légende, fil)
    // ---------------------------------------------------------------------
    svgEl.addEventListener('dblclick', (e) => {
        if (editor.tool === 'wire' && editor.pendingWire) {
            editor.pendingWire = null;
            ctx.renderOverlay();
            return;
        }
        if (editor.tool !== 'select') return;
        const hit = getHitFromEvent(e);
        if (!hit || !hit.kind || !hit.id) return;
        const el = store._findElement(hit.kind, hit.id);
        if (!el || el.locked) return;

        if (hit.kind === 'component') {
            if (el.type === 'interrupteur' || el.type === 'bouton-poussoir' || el.type === 'relais') {
                store.pushHistory();
                el.props.closed = !el.props.closed;
                ctx.renderScene();
                ctx.renderInspector();
                return;
            }
            if (el.type === 'inverseur') {
                store.pushHistory();
                el.props.position = el.props.position === '1' ? '2' : '1';
                ctx.renderScene();
                ctx.renderInspector();
                return;
            }
            openInlineTextEditor('component', el);
        } else if (hit.kind === 'label') {
            openInlineTextEditor('label', el);
        } else if (hit.kind === 'voltage') {
            openInlineTextEditor('voltage', el);
        } else if (hit.kind === 'wire') {
            store.pushHistory();
            if (!el.currentArrow) {
                el.currentArrow = { enabled: true, label: 'I', reverse: false, side: 'top', pos: 0.5, color: '', electronMode: false };
            } else {
                el.currentArrow.enabled = !el.currentArrow.enabled;
            }
            ctx.renderScene();
            ctx.renderInspector();
        }
    });

    // ---------------------------------------------------------------------
    // POINTER MOVE
    // ---------------------------------------------------------------------
    window.addEventListener('pointermove', (e) => {
        if (rightClickStart) {
            const dist = Math.hypot(e.clientX - rightClickStart.clientX, e.clientY - rightClickStart.clientY);
            if (dist > 5) {
                rightClickStart.moved = true;
                stageEl.classList.add('is-panning');
            }
            if (rightClickStart.moved) {
                editor.panX = rightClickStart.panX + (e.clientX - rightClickStart.clientX);
                editor.panY = rightClickStart.panY + (e.clientY - rightClickStart.clientY);
                ctx.applyViewportTransform();
            }
            return;
        }

        const pt = ctx.clientToScene(e.clientX, e.clientY);

        if (editor.tool === 'wire') {
            const snapped = findNearestSnapTarget(pt.x, pt.y, store.scene, getCatalogItem, {
                snapEnabled: editor.snapEnabled && !e.altKey
            });
            editor.hoverSnap = snapped;
            if (editor.pendingWire) {
                editor.pendingWire.cursor = { x: snapped.x, y: snapped.y };
            }
            ctx.renderOverlay();
            return;
        }

        if (editor.tool === 'voltage' && editor.pendingVoltage) {
            const p = editor.snapEnabled && !e.altKey ? snapPointToGrid(pt.x, pt.y, GRID_SIZE) : { x: Math.round(pt.x), y: Math.round(pt.y) };
            editor.pendingVoltage.cursor = p;
            ctx.renderOverlay();
            return;
        }

        if (!editor.drag) return;

        if (editor.drag.kind === 'pan') {
            editor.panX = editor.drag.startPanX + (e.clientX - editor.drag.startClientX);
            editor.panY = editor.drag.startPanY + (e.clientY - editor.drag.startClientY);
            ctx.applyViewportTransform();
            return;
        }

        if (editor.drag.kind === 'marquee') {
            editor.drag.currX = pt.x;
            editor.drag.currY = pt.y;
            ctx.renderOverlay();
            return;
        }

        if (editor.drag.kind === 'handle') {
            const d = editor.drag;
            if (!d.pushed) { store.pushHistory(); d.pushed = true; }
            const useSnap = editor.snapEnabled && !e.altKey;
            const snapped = (d.elKind === 'wire')
                ? findNearestSnapTarget(pt.x, pt.y, store.scene, getCatalogItem, {
                    snapEnabled: useSnap,
                    excludeWireId: d.el.id
                })
                : (useSnap ? snapPointToGrid(pt.x, pt.y, GRID_SIZE) : { x: Math.round(pt.x), y: Math.round(pt.y) });

            if (d.handle === 'wire-p1' || d.handle === 'vlt-p1') {
                d.el.x1 = snapped.x; d.el.y1 = snapped.y;
            } else if (d.handle === 'wire-p2' || d.handle === 'vlt-p2') {
                d.el.x2 = snapped.x; d.el.y2 = snapped.y;
            } else if (d.handle === 'lbl-target') {
                d.el.targetX = Math.round(pt.x); d.el.targetY = Math.round(pt.y);
            }
            ctx.renderScene();
            return;
        }

        if (editor.drag.kind === 'move') {
            const d = editor.drag;
            let dx = pt.x - d.startX;
            let dy = pt.y - d.startY;
            if (!d.moved && Math.hypot(dx, dy) < 2) return;
            d.moved = true;
            if (!d.pushed) { store.pushHistory(); d.pushed = true; }

            if (editor.snapEnabled && !e.altKey) {
                // Aligner le premier élément sur la grille
                const ref = d.items[0];
                if (ref.kind === 'wire' || ref.kind === 'voltage') {
                    const nx = snapToGrid(ref.orig.x1 + dx, GRID_SIZE);
                    const ny = snapToGrid(ref.orig.y1 + dy, GRID_SIZE);
                    dx = nx - ref.orig.x1;
                    dy = ny - ref.orig.y1;
                } else {
                    const nx = snapToGrid(ref.orig.x + dx, GRID_SIZE);
                    const ny = snapToGrid(ref.orig.y + dy, GRID_SIZE);
                    dx = nx - ref.orig.x;
                    dy = ny - ref.orig.y;
                }
            }

            for (const entry of d.items) {
                moveElementToDelta(entry.kind, entry.el, entry.orig, dx, dy);
            }
            ctx.renderScene();
            updateDeleteZoneFeedback(e.clientX, e.clientY);
        }
    });

    // ---------------------------------------------------------------------
    // POINTER UP
    // ---------------------------------------------------------------------
    window.addEventListener('pointerup', (e) => {
        if (rightClickStart) {
            const rc = rightClickStart;
            rightClickStart = null;
            stageEl.classList.remove('is-panning');
            if (!rc.moved) {
                const pt = ctx.clientToScene(e.clientX, e.clientY);
                openContextMenu(e.clientX, e.clientY, pt, rc.hit);
            }
            return;
        }

        if (!editor.drag) return;
        const d = editor.drag;
        editor.drag = null;
        stageEl.classList.remove('is-panning');

        if (d.kind === 'marquee') {
            const found = ctx.findElementsInRect(d.startX, d.startY, d.currX, d.currY);
            if (d.additive) store.setSelection([...store.selected, ...found]);
            else store.setSelection(found);
            ctx.renderScene();
            ctx.renderInspector();
            return;
        }

        if (d.kind === 'handle' && d.pushed && (d.elKind === 'wire' || d.elKind === 'voltage')) {
            if (store.pruneDegenerateElement(d.elKind, d.el.id)) {
                ctx.renderScene();
                ctx.renderInspector();
            }
            return;
        }

        if (d.kind === 'move') {
            const shouldDelete = d.moved && d.pushed && isOverDeleteZone(e.clientX, e.clientY);
            clearDeleteZoneFeedback();
            if (shouldDelete) {
                const delCount = d.items.length;
                if (store.deleteSelected(true)) {
                    ctx.renderScene();
                    ctx.renderInspector();
                    notify(delCount > 1 ? `${delCount} éléments supprimés.` : 'Élément supprimé.');
                }
                return;
            }
            if (d.moved && d.items.length === 1 && d.items[0].kind === 'component') {
                // Si on vient de déposer un dipôle exactement sur un fil, on le coupe automatiquement !
                if (store.splitWireForComponent(d.items[0].el, { skipHistory: true })) {
                    ctx.renderScene();
                }
            }
        }
    });

    window.addEventListener('pointercancel', () => {
        clearDeleteZoneFeedback();
        if (rightClickStart) {
            rightClickStart = null;
            stageEl.classList.remove('is-panning');
        }
        if (editor.drag) {
            const d = editor.drag;
            editor.drag = null;
            stageEl.classList.remove('is-panning');
            if (d.kind === 'handle' && d.pushed && (d.elKind === 'wire' || d.elKind === 'voltage')) {
                if (store.pruneDegenerateElement(d.elKind, d.el.id)) {
                    ctx.renderScene();
                    ctx.renderInspector();
                    return;
                }
            }
            ctx.renderOverlay();
        }
    });

    svgEl.addEventListener('contextmenu', (e) => e.preventDefault());

    // Molette -> Zoom centré sur le curseur
    svgEl.addEventListener('wheel', (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
        ctx.zoomAt(factor, e.clientX, e.clientY);
    }, { passive: false });

    // ---------------------------------------------------------------------
    // RACCOURCIS CLAVIER
    // ---------------------------------------------------------------------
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

        if (isEditableTarget(e.target) || isEditableTarget(document.activeElement)) return;

        if (ctrl && !isAlt && key === 'z') {
            e.preventDefault();
            if (e.shiftKey) { if (store.redo()) { ctx.renderScene(); ctx.renderInspector(); } }
            else { if (store.undo()) { ctx.renderScene(); ctx.renderInspector(); } }
            return;
        }
        if (ctrl && !isAlt && key === 'y') {
            e.preventDefault();
            if (store.redo()) { ctx.renderScene(); ctx.renderInspector(); }
            return;
        }
        if (ctrl && !isAlt && key === 'c') {
            if (store.copySelected() > 0) { e.preventDefault(); notify('Sélection copiée.'); }
            return;
        }
        if (ctrl && !isAlt && key === 'x') {
            if (store.cutSelected() > 0) { e.preventDefault(); ctx.renderScene(); ctx.renderInspector(); }
            return;
        }
        if (ctrl && !isAlt && key === 'v') {
            if (store.hasClipboard()) { e.preventDefault(); store.pasteClipboard(); ctx.renderScene(); ctx.renderInspector(); }
            return;
        }
        if (ctrl && !isAlt && key === 'd') {
            e.preventDefault();
            if (store.duplicateSelected()) { ctx.renderScene(); ctx.renderInspector(); }
            return;
        }
        if (ctrl && !isAlt && key === 'a') {
            e.preventDefault();
            store.selectAll();
            ctx.renderScene();
            ctx.renderInspector();
            return;
        }
        if (ctrl && !isAlt && key === 'g') {
            e.preventDefault();
            if (e.shiftKey) store.ungroupSelected();
            else store.groupSelected();
            ctx.renderScene();
            ctx.renderInspector();
            return;
        }
        if (ctrl && !isAlt && e.shiftKey && key === 'l') {
            e.preventDefault();
            store.toggleLockSelected();
            ctx.renderScene();
            ctx.renderInspector();
            return;
        }

        if (e.key === 'Escape') {
            closeContextMenu();
            closeInlineEditor();
            if (editor.pendingWire || editor.pendingVoltage) {
                editor.pendingWire = null;
                editor.pendingVoltage = null;
                ctx.renderOverlay();
                return;
            }
            if (editor.tool !== 'select') {
                ctx.setTool('select');
                return;
            }
            store.clearSelection();
            ctx.renderScene();
            ctx.renderInspector();
            return;
        }

        if (e.key === 'Tab' && editor.tool === 'wire' && editor.pendingWire) {
            e.preventDefault();
            editor.pendingWire.flipBend = !editor.pendingWire.flipBend;
            ctx.renderOverlay();
            return;
        }

        if (e.key === ' ') {
            if (editor.tool === 'wire' && editor.pendingWire) {
                e.preventDefault();
                editor.pendingWire.flipBend = !editor.pendingWire.flipBend;
                ctx.renderOverlay();
                return;
            }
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
            const entries = store.getSelectedElements().filter(en => !en.el.locked);
            if (entries.length > 0) {
                e.preventDefault();
                const step = e.shiftKey ? GRID_SIZE : 5;
                const dx = e.key === 'ArrowRight' ? step : (e.key === 'ArrowLeft' ? -step : 0);
                const dy = e.key === 'ArrowDown' ? step : (e.key === 'ArrowUp' ? -step : 0);
                store.pushHistory();
                for (const { kind, el } of entries) {
                    moveElementToDelta(kind, el, el, dx, dy);
                }
                ctx.renderScene();
            }
            return;
        }

        if (ctrl || isAlt) return;

        if (key === 'v') ctx.setTool('select');
        else if (key === 'h') ctx.setTool('pan');
        else if (key === 'w') ctx.setTool('wire');
        else if (key === 'u') ctx.setTool('voltage');
        else if (key === 'c') ctx.setTool('current');
        else if (key === 'o') ctx.setTool('loop');
        else if (key === 'l') ctx.setTool('label');
        else if (key === 'a') ctx.cycleWireMode();
        else if (key === 'r') ctx.rotateSelectedBy(e.shiftKey ? -90 : 90);
        else if (key === 'e') ctx.rotateSelectedBy(e.shiftKey ? -45 : 45);
        else if (key === 'f') ctx.flipSelected(e.shiftKey ? 'y' : 'x');
        else if (key === 'm') {
            editor.snapEnabled = !editor.snapEnabled;
            dom.btnToggleSnap?.classList.toggle('is-toggled', editor.snapEnabled);
            if (!store.selection) ctx.renderInspector();
        } else if (key === 'g') {
            editor.showGrid = !editor.showGrid;
            dom.btnToggleGrid?.classList.toggle('is-toggled', editor.showGrid);
            ctx.applyViewportTransform();
            if (!store.selection) ctx.renderInspector();
        } else if (key === 'b') ctx.toggleDrawerHidden?.();
        else if (key === 'i') ctx.toggleInspectorCollapsed?.();
        else if (e.key === '+' || e.key === '=') {
            const r = svgEl.getBoundingClientRect();
            ctx.zoomAt(1.2, r.left + r.width / 2, r.top + r.height / 2);
        } else if (e.key === '-') {
            const r = svgEl.getBoundingClientRect();
            ctx.zoomAt(1 / 1.2, r.left + r.width / 2, r.top + r.height / 2);
        } else if (e.key === '0') ctx.fitViewToScene();
        else if (e.key === '?') ctx.openShortcutsModal?.();
    });

    window.addEventListener('keyup', (e) => {
        if (e.key === ' ') {
            editor.spaceDown = false;
            stageEl.classList.remove('is-panning');
        }
    });

    return {
        closeContextMenu,
        closeInlineEditor
    };
}
