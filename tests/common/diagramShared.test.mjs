import '../helpers/setup.mjs';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
    normalizeAngle,
    localToWorld,
    rectsIntersect,
    computeAlignmentDeltas
} from '../../common/diagram/utils.js';
import { createViewportController } from '../../common/diagram/viewport.js';
import { createDeleteZoneHelper, bindSymbolPalette } from '../../common/diagram/uiHelpers.js';
import { BaseDiagramStore } from '../../common/diagram/BaseDiagramStore.js';

describe('common/diagram — Utilitaires partagés, Viewport, UI & BaseDiagramStore', () => {
    it('calcule correctement normalizeAngle, localToWorld, rectsIntersect et computeAlignmentDeltas', () => {
        assert.equal(normalizeAngle(0), 0);
        assert.equal(normalizeAngle(270), -90);
        assert.equal(normalizeAngle(-180), 180);
        assert.equal(normalizeAngle(540), 180);

        const pRaw = localToWorld({ x: 100, y: 50, rotation: 90, scale: 1, flipX: false, flipY: false }, 40, 0);
        assert.ok(Math.abs(pRaw.x - 100) < 1e-9 && Math.abs(pRaw.y - 90) < 1e-9);
        const pClean = localToWorld({ x: 100, y: 50, rotation: 90, flipY: true }, 0, 20, { round: true });
        assert.deepEqual(pClean, { x: 120, y: 50 });

        assert.equal(rectsIntersect({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, { minX: 10, minY: 5, maxX: 20, maxY: 15 }), true);
        assert.equal(rectsIntersect({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, { minX: 11, minY: 0, maxX: 20, maxY: 10 }), false);

        const items = [
            { id: 'a', b: { minX: 10, minY: 20, maxX: 30, maxY: 40 } },
            { id: 'b', b: { minX: 50, minY: 100, maxX: 90, maxY: 140 } }
        ];
        const left = computeAlignmentDeltas(items, 'left');
        assert.deepEqual(left.get('a'), { dx: 0, dy: 0 });
        assert.deepEqual(left.get('b'), { dx: -40, dy: 0 });

        const centerY = computeAlignmentDeltas(items, 'centerY');
        // midY = (20 + 140) / 2 = 80 ; a midY = 30 (+50), b midY = 120 (-40)
        assert.deepEqual(centerY.get('a'), { dx: 0, dy: 50 });
        assert.deepEqual(centerY.get('b'), { dx: 0, dy: -40 });
    });

    it('pilote la caméra SVG (clientToScene, zoomAt centré, fitViewToScene) via createViewportController', () => {
        const editor = { zoom: 1, panX: 0, panY: 0, showGrid: true };
        const attrs = new Map();
        const svgEl = { getBoundingClientRect: () => ({ left: 100, top: 50, width: 800, height: 600 }) };
        const viewportGroup = { setAttribute: (k, v) => attrs.set(k, v) };
        const gridRect = { style: { display: '' } };
        const zoomBadgeEl = { textContent: '' };

        let hasData = false;
        const vp = createViewportController({
            editor,
            svgEl,
            viewportGroup,
            gridRect,
            zoomBadgeEl,
            getScene: () => ({}),
            hasSceneData: () => hasData,
            computeSceneBounds: () => ({ x: 0, y: 0, width: 400, height: 300 }),
            initialZoom: 1,
            initialPanYRatio: 0.5,
            minZoom: 0.25,
            maxZoom: 4,
            fitMinZoom: 0.3,
            fitMaxZoom: 2
        });

        vp.centerInitialView();
        assert.equal(editor.panX, 400);
        assert.equal(editor.panY, 300);
        assert.equal(zoomBadgeEl.textContent, '100%');

        // Point scène sous le curseur invariant pendant zoomAt
        const before = vp.clientToScene(300, 200);
        vp.zoomAt(2, 300, 200);
        const after = vp.clientToScene(300, 200);
        assert.equal(editor.zoom, 2);
        assert.ok(Math.abs(before.x - after.x) < 1e-6 && Math.abs(before.y - after.y) < 1e-6);

        hasData = true;
        vp.fitViewToScene();
        assert.equal(editor.zoom, 2);
        assert.equal(zoomBadgeEl.textContent, '200%');
        assert.ok(attrs.get('transform').includes('scale(2.0000)'));
    });

    it('gère la zone glisser-supprimer (tiroir ouvert ou pilule flottante) et bindSymbolPalette', () => {
        const makeClassList = () => ({
            set: new Set(),
            add(c) { this.set.add(c); },
            remove(c) { this.set.delete(c); },
            toggle(c, f) { if (f) this.set.add(c); else this.set.delete(c); return Boolean(f); },
            contains(c) { return this.set.has(c); }
        });

        const stageEl = { classList: makeClassList(), getBoundingClientRect: () => ({ left: 0, top: 0, right: 1000, bottom: 700, width: 1000, height: 700 }) };
        const drawerEl = { classList: makeClassList(), getBoundingClientRect: () => ({ left: 0, top: 550, right: 1000, bottom: 700, width: 1000, height: 150 }) };
        const pillEl = { classList: makeClassList(), getBoundingClientRect: () => ({ left: 400, top: 650, right: 600, bottom: 690, width: 200, height: 40 }) };
        const pillText = { textContent: '' };

        const dz = createDeleteZoneHelper({ stageEl, drawerEl, stageDeleteZoneEl: pillEl, stageDeleteZoneTextEl: pillText });

        // Tiroir visible
        assert.equal(dz.updateDeleteZoneFeedback(500, 600), true);
        assert.equal(drawerEl.classList.contains('is-drop-delete'), true);
        dz.clearDeleteZoneFeedback();
        assert.equal(drawerEl.classList.contains('is-drop-delete'), false);

        // Tiroir masqué -> pilule flottante avec tolérance pad=12
        drawerEl.classList.add('is-hidden');
        assert.equal(dz.updateDeleteZoneFeedback(395, 670), true);
        assert.equal(stageEl.classList.contains('is-show-delete-pill'), true);
        assert.equal(pillEl.classList.contains('is-hot'), true);
        assert.equal(pillText.textContent, 'Relâcher ici pour supprimer');
        dz.clearDeleteZoneFeedback();
        assert.equal(stageEl.classList.contains('is-show-delete-pill'), false);

        // bindSymbolPalette insère au curseur
        const listeners = new Map();
        const btn = {
            disabled: false,
            dataset: { sym: 'Ω' },
            addEventListener(t, fn) { listeners.set(t, fn); }
        };
        const inp = {
            disabled: false,
            value: 'R = 10 k',
            selectionStart: 8,
            selectionEnd: 8,
            focused: false,
            dispatched: false,
            focus() { this.focused = true; },
            setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; },
            dispatchEvent() { this.dispatched = true; }
        };
        bindSymbolPalette({ querySelectorAll: () => [btn] }, () => inp);
        listeners.get('click')();
        assert.equal(inp.value, 'R = 10 kΩ');
        assert.equal(inp.selectionStart, 9);
        assert.equal(inp.focused, true);
        assert.equal(inp.dispatched, true);
    });

    it('fournit sélection, groupes, verrouillage et Undo/Redo via BaseDiagramStore', () => {
        const store = new BaseDiagramStore({
            createInitialScene: () => ({ nodes: [], edges: [] }),
            collectionMap: { node: 'nodes', edge: 'edges' }
        });

        store.pushHistory();
        store.scene.nodes.push({ id: 'n1' }, { id: 'n2' });
        store.scene.edges.push({ id: 'e1' });

        store.selectAll();
        assert.equal(store.selected.length, 3);

        const gid = store.groupSelected();
        assert.ok(gid);
        assert.equal(store.isSingleGroupSelected(), true);
        assert.equal(store.hasGroupedSelection(), true);

        store.clearSelection();
        assert.equal(store.selected.length, 0);

        store.selectWithGroup('node', 'n1');
        assert.equal(store.selected.length, 3);

        assert.equal(store.toggleLockSelected(), true);
        assert.equal(store.scene.nodes[0].locked, true);

        assert.equal(store.undo(), true);
        assert.equal(Boolean(store.scene.nodes[0].locked), false);
        assert.equal(store.redo(), true);
        assert.equal(store.scene.nodes[0].locked, true);
    });

    it('setupElectronStartupImport demande confirmation avant d’écraser un schéma .pws non sauvegardé (PWA launchQueue / Electron)', async () => {
        const { createSharedIOController } = await import('../../common/diagram/io.js');
        const ExchangeManager = (await import('../../common/modules/ExchangeManager.js')).default;

        const origCheck = ExchangeManager.checkDiagramStartupData;
        let capturedCallback = null;
        ExchangeManager.checkDiagramStartupData = (cb) => { capturedCallback = cb; };

        let importedPayload = null;
        const notifications = [];
        let scene = { title: '', items: [] };
        const store = {
            get scene() { return scene; },
            snapshot() { return JSON.stringify(scene); },
            importJSON(text, fallbackTitle) {
                importedPayload = { text, fallbackTitle };
                scene = { title: fallbackTitle || 'Importé', items: [{ id: 'imported' }] };
            }
        };

        const ctx = {
            store,
            editor: {},
            notify: (msg) => notifications.push(msg),
            renderScene() {},
            renderInspector() {},
            fitViewToScene() {}
        };

        // Intercepter la modale créée par alertModal() dans document.body
        const origAppend = document.body.appendChild;
        const origWinAddEvent = window.addEventListener;
        const origCreateEl = global.__createElementOverride;
        const modals = [];
        const createdButtons = [];
        global.__createElementOverride = (tag) => {
            const listeners = {};
            const el = {
                tagName: String(tag || 'div').toUpperCase(),
                value: '',
                textContent: '',
                innerHTML: '',
                style: {},
                children: [],
                parentElement: null,
                classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
                addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
                removeEventListener() {},
                dispatch(type) { (listeners[type] || []).forEach((fn) => fn()); },
                setAttribute() {},
                removeAttribute() {},
                appendChild(child) {
                    if (child && typeof child === 'object') {
                        child.parentElement = el;
                        el.children.push(child);
                    }
                    return child;
                },
                remove() { el.parentElement = null; }
            };
            if (el.tagName === 'BUTTON') createdButtons.push(el);
            return el;
        };
        document.body.appendChild = (el) => {
            modals.push(el);
            return origAppend ? origAppend.call(document.body, el) : el;
        };
        if (typeof window.addEventListener !== 'function') {
            window.addEventListener = () => {};
        }

        try {
            const io = createSharedIOController(ctx, {
                sessionStorageKey: 'test-pws-session',
                hasSceneData: (s) => s.items.length > 0
            });
            io.setupElectronStartupImport();
            modals.length = 0;
            createdButtons.length = 0;
            assert.equal(typeof capturedCallback, 'function');

            // 1. Scène vide (aucune modification non sauvegardée) -> chargement direct sans modale
            capturedCallback({ data: '{"items":[]}', fileName: 'circuit1.pws', markAsSaved: true });
            assert.equal(importedPayload?.fallbackTitle, 'circuit1');
            assert.equal(modals.length, 0);

            // 2. L'utilisateur modifie la scène (non sauvegardée) puis double-clique un autre .pws
            importedPayload = null;
            scene.items.push({ id: 'modif-non-sauvee' });
            capturedCallback({ data: '{"items":[{"id":"new"}]}', fileName: 'montage_2.pws', markAsSaved: true });

            assert.equal(importedPayload, null, 'Le schéma en cours ne doit pas être écrasé sans confirmation');
            assert.equal(modals.length, 1, 'Une modale de confirmation doit être affichée');

            const collectHtml = (node) => {
                if (!node) return '';
                return [node.innerHTML || '', node.textContent || '', ...(node.children || []).map(collectHtml)].join(' ');
            };
            assert.match(collectHtml(modals[0]), /montage_2\.pws/);

            // 3. L'utilisateur clique sur "Ouvrir" dans la modale
            const confirmBtn = createdButtons.find((b) => (b.textContent || b.innerHTML || '').includes('Ouvrir'));
            assert.ok(confirmBtn, 'Le bouton de confirmation Ouvrir doit être présent');
            confirmBtn.dispatch('click');
            assert.equal(importedPayload?.fallbackTitle, 'montage_2');
        } finally {
            ExchangeManager.checkDiagramStartupData = origCheck;
            document.body.appendChild = origAppend;
            window.addEventListener = origWinAddEvent;
            global.__createElementOverride = origCreateEl;
        }
    });
});
