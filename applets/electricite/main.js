// Contrôleur principal de l'applet Schémas électriques (PhyWeb)
import { initApplets, showToast } from '../../common/common.js';
import { SVG_CIRCUIT_STYLES, getCatalogItem } from './catalog.js';
import {
    GRID_SIZE,
    localToWorld,
    normalizeAngle,
    getWorldPins,
    buildWirePreviewPoints,
    computeAutoJunctions,
    computeWireCrossings,
    buildWirePathD,
    computeDistributionDeltas
} from './geometry.js';
import { CircuitStore } from './state.js';
import {
    resolveThemeContext,
    renderComponentSVG,
    renderWireSVG,
    renderVoltageArrowSVG,
    renderLoopArrowSVG,
    renderLabelSVG,
    getLabelMetrics,
    computeVoltageArrowGeometry,
    computeSceneBounds
} from './export.js';
import { createIOController } from './modules/io.js';
import { createDrawerController } from './modules/drawer.js';
import { createInspectorController } from './modules/inspector.js';
import { createInteractionsController } from './modules/interactions.js';
import { createExportModalController } from './modules/exportModal.js';
import { createTemplatesModalController } from './modules/templatesModal.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function escHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

const notify = (msg) => {
    if (typeof showToast === 'function') showToast(msg);
    else console.log(msg);
};

// =========================================================================
// ÉTAT DU STORE & DE L'ÉDITEUR
// =========================================================================
const store = new CircuitStore();

const editor = {
    tool: 'select',          // 'select' | 'pan' | 'wire' | 'voltage' | 'current' | 'loop' | 'label'
    wireMode: 'ortho',       // 'ortho' (90°) | 'diag45' (45°/90°) | 'straight' (libre)
    snapEnabled: true,
    showGrid: true,
    transparentExport: false,
    zoom: 1.1,
    panX: 0,
    panY: 0,
    activeCategory: 'all',
    searchQuery: '',
    drag: null,
    pendingWire: null,
    pendingVoltage: null,
    hoverSnap: null,
    spaceDown: false,
    wireDefaults: { color: '', width: 0, dashed: false }
};

const dom = {
    stageEl: document.getElementById('stageContainer'),
    svgEl: document.getElementById('sceneSvg'),
    viewportGroup: document.getElementById('viewportGroup'),
    gridRect: document.getElementById('gridRect'),
    layerWires: document.getElementById('layerWires'),
    layerJunctions: document.getElementById('layerJunctions'),
    layerComponents: document.getElementById('layerComponents'),
    layerVoltages: document.getElementById('layerVoltages'),
    layerLoops: document.getElementById('layerLoops'),
    layerLabels: document.getElementById('layerLabels'),
    layerOverlay: document.getElementById('layerOverlay'),
    toolHintEl: document.getElementById('toolHint'),
    wireModeBadgeEl: document.getElementById('wireModeBadge'),
    zoomBadgeEl: document.getElementById('zoomBadge'),
    inspectorTitleEl: document.getElementById('inspectorTitle'),
    inspectorBodyEl: document.getElementById('inspectorBody'),
    drawerEl: document.getElementById('objectDrawer'),
    stageDeleteZoneEl: document.getElementById('stageDeleteZone'),
    stageDeleteZoneTextEl: document.getElementById('stageDeleteZoneText'),
    drawerTabsEl: document.getElementById('drawerTabs'),
    drawerGridEl: document.getElementById('drawerGrid'),
    drawerSearchEl: document.getElementById('drawerSearchInput'),
    btnUndo: document.getElementById('btnUndo'),
    btnRedo: document.getElementById('btnRedo'),
    btnToggleSnap: document.getElementById('btnToggleSnap'),
    btnToggleGrid: document.getElementById('btnToggleGrid'),
    btnWireMode: document.getElementById('btnWireMode')
};

const {
    stageEl, svgEl, viewportGroup, gridRect,
    layerWires, layerJunctions, layerComponents, layerVoltages, layerLoops, layerLabels, layerOverlay,
    toolHintEl, wireModeBadgeEl, zoomBadgeEl,
    btnUndo, btnRedo, btnToggleSnap, btnToggleGrid, btnWireMode
} = dom;

// Injecter les styles SVG partagés dans le SVG principal et les miniatures du drawer
const styleEl = document.createElementNS(SVG_NS, 'style');
styleEl.textContent = SVG_CIRCUIT_STYLES;
svgEl.insertBefore(styleEl, svgEl.firstChild);

if (!document.getElementById('elec-drawer-svg-styles')) {
    const thumbStyleEl = document.createElement('style');
    thumbStyleEl.id = 'elec-drawer-svg-styles';
    thumbStyleEl.textContent = SVG_CIRCUIT_STYLES.replace(/(^|\n)\s*(\.[\w-]+)/g, '$1.drawer-card-thumb $2, .drawer-drag-ghost $2');
    document.head.appendChild(thumbStyleEl);
}

// =========================================================================
// VIEWPORT & COORDONNÉES
// =========================================================================
function clientToScene(clientX, clientY) {
    const rect = svgEl.getBoundingClientRect();
    return {
        x: (clientX - rect.left - editor.panX) / editor.zoom,
        y: (clientY - rect.top - editor.panY) / editor.zoom
    };
}

function getViewportCenterScene() {
    const rect = svgEl.getBoundingClientRect();
    return {
        x: (rect.width / 2 - editor.panX) / editor.zoom,
        y: (rect.height / 2 - editor.panY) / editor.zoom
    };
}

function applyViewportTransform() {
    viewportGroup.setAttribute('transform', `translate(${editor.panX.toFixed(1)}, ${editor.panY.toFixed(1)}) scale(${editor.zoom.toFixed(4)})`);
    gridRect.style.display = editor.showGrid ? 'block' : 'none';
    zoomBadgeEl.textContent = `${Math.round(editor.zoom * 100)}%`;
}

function centerInitialView() {
    const rect = svgEl.getBoundingClientRect();
    editor.zoom = 1.15;
    editor.panX = rect.width / 2;
    editor.panY = rect.height / 2;
    applyViewportTransform();
}

function zoomAt(factor, clientX, clientY) {
    const rect = svgEl.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const newZoom = Math.max(0.3, Math.min(4, editor.zoom * factor));
    const ratio = newZoom / editor.zoom;
    editor.panX = mx - (mx - editor.panX) * ratio;
    editor.panY = my - (my - editor.panY) * ratio;
    editor.zoom = newZoom;
    applyViewportTransform();
}

function fitViewToScene() {
    const rect = svgEl.getBoundingClientRect();
    if (!io.hasSceneData()) {
        centerInitialView();
        return;
    }
    const b = computeSceneBounds(store.scene, 48);
    const scaleX = rect.width / Math.max(1, b.width);
    const scaleY = rect.height / Math.max(1, b.height);
    editor.zoom = Math.max(0.35, Math.min(2.0, Math.min(scaleX, scaleY)));
    editor.panX = rect.width / 2 - (b.x + b.width / 2) * editor.zoom;
    editor.panY = rect.height / 2 - (b.y + b.height / 2) * editor.zoom;
    applyViewportTransform();
}

// =========================================================================
// BOÎTES ENGLOBANTES, SÉLECTION PAR CADRE, ALIGNEMENT & ROTATIONS
// =========================================================================
function getElementWorldBounds(kind, el) {
    if (kind === 'component') {
        const def = getCatalogItem(el.type);
        if (!def) return null;
        const bb = def.getBBox(el.props || {}, el.rotation ?? 0);
        const corners = [
            localToWorld(el, bb.x, bb.y),
            localToWorld(el, bb.x + bb.width, bb.y),
            localToWorld(el, bb.x, bb.y + bb.height),
            localToWorld(el, bb.x + bb.width, bb.y + bb.height)
        ];
        return {
            minX: Math.min(...corners.map(c => c.x)),
            minY: Math.min(...corners.map(c => c.y)),
            maxX: Math.max(...corners.map(c => c.x)),
            maxY: Math.max(...corners.map(c => c.y))
        };
    }
    if (kind === 'wire') {
        return {
            minX: Math.min(el.x1, el.x2) - 5,
            minY: Math.min(el.y1, el.y2) - 5,
            maxX: Math.max(el.x1, el.x2) + 5,
            maxY: Math.max(el.y1, el.y2) + 5
        };
    }
    if (kind === 'voltage') {
        const g = computeVoltageArrowGeometry(el);
        return {
            minX: Math.min(el.x1, el.x2, g.cx) - 8,
            minY: Math.min(el.y1, el.y2, g.cy) - 8,
            maxX: Math.max(el.x1, el.x2, g.cx) + 8,
            maxY: Math.max(el.y1, el.y2, g.cy) + 8
        };
    }
    if (kind === 'loop') {
        const r = Number(el.radius) || 22;
        return { minX: el.x - r, minY: el.y - r, maxX: el.x + r, maxY: el.y + r };
    }
    if (kind === 'label') {
        const m = getLabelMetrics(el);
        return { minX: m.boxX - 4, minY: m.boxY - 4, maxX: m.boxX + m.boxW + 4, maxY: m.boxY + m.boxH + 4 };
    }
    return null;
}

function rectsIntersect(a, b) {
    return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

function findElementsInRect(x1, y1, x2, y2) {
    const rect = {
        minX: Math.min(x1, x2), minY: Math.min(y1, y2),
        maxX: Math.max(x1, x2), maxY: Math.max(y1, y2)
    };
    const found = [];
    const scan = (kind, arr) => {
        for (const el of arr) {
            if (el.locked) continue;
            const b = getElementWorldBounds(kind, el);
            if (b && rectsIntersect(rect, b)) found.push({ kind, id: el.id });
        }
    };
    scan('component', store.scene.components);
    scan('wire', store.scene.wires);
    scan('voltage', store.scene.voltages);
    scan('loop', store.scene.loops);
    scan('label', store.scene.labels);
    return found;
}

function alignSelectedElements(mode) {
    const entries = store.getSelectedElements().filter(e => !e.el.locked);
    if (entries.length < 2) return;
    const withBounds = entries.map(e => ({ ...e, b: getElementWorldBounds(e.kind, e.el) })).filter(e => e.b);
    if (withBounds.length < 2) return;
    store.pushHistory();
    const minX = Math.min(...withBounds.map(e => e.b.minX));
    const maxX = Math.max(...withBounds.map(e => e.b.maxX));
    const minY = Math.min(...withBounds.map(e => e.b.minY));
    const maxY = Math.max(...withBounds.map(e => e.b.maxY));
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;

    for (const { kind, el, b } of withBounds) {
        let dx = 0, dy = 0;
        if (mode === 'left') dx = minX - b.minX;
        else if (mode === 'centerX') dx = midX - (b.minX + b.maxX) / 2;
        else if (mode === 'right') dx = maxX - b.maxX;
        else if (mode === 'top') dy = minY - b.minY;
        else if (mode === 'centerY') dy = midY - (b.minY + b.maxY) / 2;
        else if (mode === 'bottom') dy = maxY - b.maxY;
        if (kind === 'wire' || kind === 'voltage') {
            el.x1 = Math.round(el.x1 + dx);
            el.y1 = Math.round(el.y1 + dy);
            el.x2 = Math.round(el.x2 + dx);
            el.y2 = Math.round(el.y2 + dy);
        } else {
            el.x = Math.round(el.x + dx);
            el.y = Math.round(el.y + dy);
            if (kind === 'label') { el.targetX = Math.round(el.targetX + dx); el.targetY = Math.round(el.targetY + dy); }
        }
    }
    renderScene();
}

function distributeSelectedElements(axis) {
    const entries = store.getSelectedElements().filter(e => !e.el.locked);
    if (entries.length < 3) return;
    const withBounds = entries.map(e => ({ ...e, b: getElementWorldBounds(e.kind, e.el) })).filter(e => e.b);
    if (withBounds.length < 3) return;
    const deltas = computeDistributionDeltas(withBounds, axis);
    if (deltas.size === 0) return;
    store.pushHistory();
    for (const { id, kind, el } of withBounds) {
        const d = deltas.get(id);
        if (!d) continue;
        if (kind === 'wire' || kind === 'voltage') {
            el.x1 = Math.round(el.x1 + d.dx);
            el.y1 = Math.round(el.y1 + d.dy);
            el.x2 = Math.round(el.x2 + d.dx);
            el.y2 = Math.round(el.y2 + d.dy);
        } else {
            el.x = Math.round(el.x + d.dx);
            el.y = Math.round(el.y + d.dy);
            if (kind === 'label') { el.targetX = Math.round(el.targetX + d.dx); el.targetY = Math.round(el.targetY + d.dy); }
        }
    }
    renderScene();
}

function rotateSelectedBy(deltaDeg) {
    const comps = store.getSelectedElements().filter(e => e.kind === 'component' && !e.el.locked);
    if (comps.length === 0) return;
    store.pushHistory();
    for (const { el } of comps) {
        el.rotation = deltaDeg === 0 ? 0 : normalizeAngle((el.rotation || 0) + deltaDeg);
    }
    renderScene();
    inspector.renderInspector();
}

function flipSelected(axis = 'x') {
    const comps = store.getSelectedElements().filter(e => e.kind === 'component' && !e.el.locked);
    if (comps.length === 0) return;
    store.pushHistory();
    for (const { el } of comps) {
        if (axis === 'y') el.flipY = !el.flipY;
        else el.flipX = !el.flipX;
    }
    renderScene();
    inspector.renderInspector();
}

// =========================================================================
// RENDU DE LA SCÈNE & OVERLAY
// =========================================================================
function updateHistoryButtons() {
    btnUndo.disabled = !store.canUndo();
    btnRedo.disabled = !store.canRedo();
}

function renderScene() {
    const theme = resolveThemeContext(store.scene);
    const crossingsMap = theme.wireCrossings === 'bridge'
        ? computeWireCrossings(store.scene.wires, store.scene.components)
        : new Map();

    layerWires.innerHTML = store.scene.wires.map(w => {
        const crossings = crossingsMap.get(w.id) || [];
        const d = buildWirePathD(w, crossings);
        const hit = `<path d="${d}" fill="none" stroke="transparent" stroke-width="14" />`;
        return `<g class="scene-wire${w.locked ? ' is-locked' : ''}" data-kind="wire" data-id="${escHtml(w.id)}">${hit}${renderWireSVG(w, store.scene, crossings)}</g>`;
    }).join('');

    const junctions = computeAutoJunctions(store.scene, getCatalogItem);
    const jRadius = Math.max(3.2, theme.strokeWidth * 1.7).toFixed(1);
    layerJunctions.innerHTML = junctions
        .map(j => `<circle cx="${j.x}" cy="${j.y}" r="${jRadius}" fill="${escHtml(theme.wireColor)}" pointer-events="none" />`)
        .join('');

    layerComponents.innerHTML = store.scene.components.map(c =>
        `<g class="scene-comp${c.locked ? ' is-locked' : ''}" data-kind="component" data-id="${escHtml(c.id)}">${renderComponentSVG(c, store.scene)}</g>`
    ).join('');

    layerVoltages.innerHTML = store.scene.voltages.map(v => {
        const g = computeVoltageArrowGeometry(v);
        const hit = `<path d="${g.d}" fill="none" stroke="transparent" stroke-width="16" />`;
        return `<g class="scene-voltage${v.locked ? ' is-locked' : ''}" data-kind="voltage" data-id="${escHtml(v.id)}">${hit}${renderVoltageArrowSVG(v, store.scene)}</g>`;
    }).join('');

    layerLoops.innerHTML = store.scene.loops.map(l => {
        const r = Number(l.radius) || 22;
        const hit = `<circle cx="${l.x}" cy="${l.y}" r="${r + 6}" fill="transparent" />`;
        return `<g class="scene-loop${l.locked ? ' is-locked' : ''}" data-kind="loop" data-id="${escHtml(l.id)}">${hit}${renderLoopArrowSVG(l, store.scene)}</g>`;
    }).join('');

    layerLabels.innerHTML = store.scene.labels.map(l =>
        `<g class="scene-label${l.locked ? ' is-locked' : ''}" data-kind="label" data-id="${escHtml(l.id)}">${renderLabelSVG(l, store.scene, { interactive: true })}</g>`
    ).join('');

    renderOverlay();
    updateHistoryButtons();
    io.updateDocumentStatus();
    io.persistSession();
}

function renderOverlay() {
    let html = '';

    // Afficher les bornes de composants lorsqu'on trace des fils ou qu'on pose un symbole depuis le tiroir
    if (editor.tool === 'wire' || editor.drawerDragCompId) {
        for (const c of store.scene.components) {
            for (const pin of getWorldPins(c, getCatalogItem)) {
                const isDraggedPin = editor.drawerDragCompId && c.id === editor.drawerDragCompId;
                const isHot = isDraggedPin || (editor.hoverSnap?.kind === 'pin' && editor.hoverSnap.itemId === c.id && editor.hoverSnap.pinId === pin.id);
                html += `<circle class="pin-dot ${isHot ? 'is-hot' : ''}" cx="${pin.wx}" cy="${pin.wy}" r="${isHot ? 5.2 : 3.6}" />`;
            }
        }
        if (editor.tool === 'wire' && editor.hoverSnap) {
            html += `<circle class="snap-cursor-halo" cx="${editor.hoverSnap.x}" cy="${editor.hoverSnap.y}" r="7" />`;
        }
        if (editor.tool === 'wire' && editor.pendingWire) {
            const pts = buildWirePreviewPoints(editor.pendingWire.start, editor.pendingWire.cursor, editor.wireMode, editor.pendingWire.flipBend);
            if (pts.length >= 2) {
                const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x},${p.y}`).join(' ');
                html += `<path d="${d}" fill="none" stroke="#00b89c" stroke-width="2.4" stroke-dasharray="6 4" pointer-events="none" />`;
            }
            html += `<circle cx="${editor.pendingWire.start.x}" cy="${editor.pendingWire.start.y}" r="4.5" fill="#00b89c" pointer-events="none" />`;
        }
    }

    // Aperçu d'une flèche de tension en cours de tracé
    if (editor.tool === 'voltage' && editor.pendingVoltage) {
        const s = editor.pendingVoltage.start;
        const c = editor.pendingVoltage.cursor;
        html += `<line x1="${s.x}" y1="${s.y}" x2="${c.x}" y2="${c.y}" stroke="#2563eb" stroke-width="2" stroke-dasharray="5 4" pointer-events="none" />`;
        html += `<circle cx="${s.x}" cy="${s.y}" r="4" fill="#2563eb" pointer-events="none" />`;
    }

    // Boîtes & poignées de sélection
    const entries = store.getSelectedElements();
    const sw = (1.5 / editor.zoom).toFixed(2);
    for (const { kind, el } of entries) {
        const lockedCls = el.locked ? 'is-locked' : '';
        if (kind === 'component' || kind === 'loop' || kind === 'label') {
            const b = getElementWorldBounds(kind, el);
            if (b) {
                const pad = 4;
                html += `<rect class="selection-box ${lockedCls}" x="${(b.minX - pad).toFixed(1)}" y="${(b.minY - pad).toFixed(1)}" width="${(b.maxX - b.minX + pad * 2).toFixed(1)}" height="${(b.maxY - b.minY + pad * 2).toFixed(1)}" rx="4" style="stroke-width:${sw}" />`;
            }
            if (entries.length === 1 && kind === 'label' && el.showLeader && !el.locked) {
                html += `<circle class="handle-dot" data-handle="lbl-target" cx="${el.targetX}" cy="${el.targetY}" r="${(5.5 / editor.zoom).toFixed(1)}" />`;
            }
        } else if (kind === 'wire') {
            html += `<line x1="${el.x1}" y1="${el.y1}" x2="${el.x2}" y2="${el.y2}" stroke="${el.locked ? '#d97706' : '#00b89c'}" stroke-width="${(6 / editor.zoom).toFixed(1)}" opacity="0.28" stroke-linecap="round" pointer-events="none" />`;
            if (entries.length === 1 && !el.locked) {
                const r = (5.5 / editor.zoom).toFixed(1);
                html += `<circle class="handle-dot" data-handle="wire-p1" cx="${el.x1}" cy="${el.y1}" r="${r}" />`;
                html += `<circle class="handle-dot" data-handle="wire-p2" cx="${el.x2}" cy="${el.y2}" r="${r}" />`;
            }
        } else if (kind === 'voltage') {
            const g = computeVoltageArrowGeometry(el);
            html += `<path d="${g.d}" fill="none" stroke="#00b89c" stroke-width="${(6 / editor.zoom).toFixed(1)}" opacity="0.26" pointer-events="none" />`;
            if (entries.length === 1 && !el.locked) {
                const r = (5.5 / editor.zoom).toFixed(1);
                html += `<circle class="handle-dot" data-handle="vlt-p1" cx="${el.x1}" cy="${el.y1}" r="${r}" />`;
                html += `<circle class="handle-dot" data-handle="vlt-p2" cx="${el.x2}" cy="${el.y2}" r="${r}" />`;
            }
        }
    }

    if (editor.drag?.kind === 'marquee') {
        const m = editor.drag;
        const rx = Math.min(m.startX, m.currX);
        const ry = Math.min(m.startY, m.currY);
        const rw = Math.abs(m.currX - m.startX);
        const rh = Math.abs(m.currY - m.startY);
        html += `<rect class="marquee-box" x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" style="stroke-width:${sw}" />`;
    }

    layerOverlay.innerHTML = html;
}

// =========================================================================
// OUTILS & MODES DE ROUTAGE (90° / 45° / DIRECT)
// =========================================================================
const TOOL_HINTS = {
    select: 'Sélection · R: ±90° · E: ±45° (pont diodes) · Double-clic pour éditer/basculer',
    pan: 'Main · Glissez pour déplacer la vue (molette pour zoomer, V pour sélection)',
    wire: 'Fil électrique · Cliquez pour tracer en chaîne (double-clic ou Échap pour terminer) · Tab/Espace: inverser coude · A: mode 90°/45°/libre',
    voltage: 'Flèche de tension · Cliquez le départ puis la pointe de la flèche (ex: u_e, u_s)',
    current: 'Flèche d\'intensité · Cliquez sur un fil pour poser ou inverser une flèche I',
    loop: 'Flèche de maille · Cliquez au centre d\'une maille pour la placer',
    label: 'Légende · Cliquez pour placer un texte (syntaxe U_AB, R_1, 10^-3)'
};

const WIRE_MODE_META = {
    ortho: { label: 'Fil 90°', title: 'Routage orthogonal 90° (A pour changer)' },
    diag45: { label: 'Fil 45°', title: 'Routage octogonal 45° / 90° — idéal ponts de diodes (A pour changer)' },
    straight: { label: 'Fil libre', title: 'Ligne directe libre entre deux points (A pour changer)' }
};

function setWireMode(mode) {
    editor.wireMode = WIRE_MODE_META[mode] ? mode : 'ortho';
    const meta = WIRE_MODE_META[editor.wireMode];
    if (wireModeBadgeEl) {
        wireModeBadgeEl.textContent = meta.label;
        wireModeBadgeEl.title = meta.title;
    }
    if (btnWireMode) {
        btnWireMode.title = meta.title;
        btnWireMode.classList.toggle('is-toggled', editor.wireMode !== 'ortho');
    }
    renderOverlay();
    if (!store.selection) inspector.renderInspector();
}

function cycleWireMode() {
    const order = ['ortho', 'diag45', 'straight'];
    const next = order[(order.indexOf(editor.wireMode) + 1) % order.length];
    setWireMode(next);
    notify(`Mode de fil : ${WIRE_MODE_META[next].label}`);
}

function setTool(tool) {
    editor.tool = tool;
    editor.pendingWire = null;
    editor.pendingVoltage = null;
    editor.hoverSnap = null;
    stageEl.classList.remove('tool-select', 'tool-pan', 'tool-wire', 'tool-voltage', 'tool-current', 'tool-loop', 'tool-label');
    stageEl.classList.add(`tool-${tool}`);
    document.querySelectorAll('.tool-btn[data-tool]').forEach(btn => {
        btn.classList.toggle('is-active', btn.dataset.tool === tool);
    });
    toolHintEl.textContent = TOOL_HINTS[tool] || '';
    renderOverlay();
}

// =========================================================================
// INITIALISATION DES MODULES & NAVBAR PHYWEB
// =========================================================================
const ctx = {
    store,
    editor,
    dom,
    escHtml,
    notify,
    clientToScene,
    getViewportCenterScene,
    applyViewportTransform,
    centerInitialView,
    zoomAt,
    fitViewToScene,
    findElementsInRect,
    alignSelectedElements,
    distributeSelectedElements,
    rotateSelectedBy,
    flipSelected,
    renderScene,
    renderOverlay,
    updateHistoryButtons,
    setTool,
    setWireMode,
    cycleWireMode
};

const io = createIOController(ctx);
ctx.hasSceneData = io.hasSceneData;
ctx.hasUnsavedChanges = io.hasUnsavedChanges;
ctx.handleNewScene = io.handleNewScene;
ctx.handleSaveJSON = io.handleSaveJSON;
ctx.triggerLoadJSON = io.triggerLoadJSON;

let commonApp = null;
try {
    commonApp = initApplets('Schémas électriques', '../..', () => io.hasUnsavedChanges());
} catch (e) {
    console.warn('initApplets ignoré:', e);
}
ctx.modalManager = commonApp?.modalManager || null;
if (ctx.modalManager) {
    ctx.modalManager.onModalOpen = () => ctx.closeOverlays?.();
}
io.setupNavbarMenu();

const inspector = createInspectorController(ctx);
ctx.renderInspector = inspector.renderInspector;
ctx.toggleInspectorCollapsed = inspector.toggleInspectorCollapsed;

const drawer = createDrawerController(ctx);
ctx.toggleDrawerHidden = drawer.toggleDrawerHidden;
ctx.refreshDrawer = drawer.buildDrawerGrid;

const exportModal = createExportModalController(ctx);
ctx.openExportModal = exportModal.openExportModal;

const templatesModal = createTemplatesModalController(ctx);
ctx.openTemplatesModal = templatesModal.openTemplatesModal;

// Modale Raccourcis & astuces (?)
const shortcutsModalEl = document.getElementById('shortcuts-modal');
const closeShortcutsModal = () => {
    if (!shortcutsModalEl) return;
    if (ctx.modalManager) ctx.modalManager.closeModal(shortcutsModalEl);
    else shortcutsModalEl.classList.remove('is-active');
};
const openShortcutsModal = () => {
    if (!shortcutsModalEl) return;
    ctx.closeOverlays?.();
    if (ctx.modalManager) ctx.modalManager.openModal(shortcutsModalEl);
    else shortcutsModalEl.classList.add('is-active');
};
ctx.openShortcutsModal = openShortcutsModal;
if (shortcutsModalEl) {
    document.getElementById('shortcuts-close-btn')?.addEventListener('click', closeShortcutsModal);
    if (!ctx.modalManager) {
        shortcutsModalEl.querySelector('.modal-background')?.addEventListener('click', closeShortcutsModal);
        document.getElementById('shortcuts-close-x')?.addEventListener('click', closeShortcutsModal);
        window.addEventListener('keydown', (ev) => {
            if (ev.key === 'Escape' && shortcutsModalEl.classList.contains('is-active')) {
                ev.preventDefault();
                closeShortcutsModal();
            }
        });
    }
}

const interactions = createInteractionsController(ctx);
ctx.closeOverlays = () => {
    interactions.closeContextMenu();
    interactions.closeInlineEditor();
};

// =========================================================================
// CÂBLAGE BARRE D'OUTILS & EXPORTS RAPIDES
// =========================================================================
document.querySelectorAll('.tool-btn[data-tool]').forEach(btn => {
    btn.addEventListener('click', () => setTool(btn.dataset.tool));
});
btnWireMode?.addEventListener('click', cycleWireMode);
wireModeBadgeEl?.addEventListener('click', cycleWireMode);

btnUndo.addEventListener('click', () => { if (store.undo()) { renderScene(); inspector.renderInspector(); } });
btnRedo.addEventListener('click', () => { if (store.redo()) { renderScene(); inspector.renderInspector(); } });

btnToggleSnap.addEventListener('click', () => {
    editor.snapEnabled = !editor.snapEnabled;
    btnToggleSnap.classList.toggle('is-toggled', editor.snapEnabled);
    if (!store.selection) inspector.renderInspector();
});

btnToggleGrid.addEventListener('click', () => {
    editor.showGrid = !editor.showGrid;
    btnToggleGrid.classList.toggle('is-toggled', editor.showGrid);
    applyViewportTransform();
    if (!store.selection) inspector.renderInspector();
});

document.getElementById('btnZoomIn').addEventListener('click', () => {
    const r = svgEl.getBoundingClientRect();
    zoomAt(1.2, r.left + r.width / 2, r.top + r.height / 2);
});
document.getElementById('btnZoomOut').addEventListener('click', () => {
    const r = svgEl.getBoundingClientRect();
    zoomAt(1 / 1.2, r.left + r.width / 2, r.top + r.height / 2);
});
document.getElementById('btnZoomFit').addEventListener('click', fitViewToScene);

document.getElementById('btnQuickCopy').addEventListener('click', io.handleCopyPNG);
document.getElementById('btnQuickPNG').addEventListener('click', io.handleExportPNG);
document.getElementById('btnQuickSVG').addEventListener('click', io.handleExportSVG);
document.getElementById('btnClearScene').addEventListener('click', io.handleClearScene);

// =========================================================================
// DÉMARRAGE
// =========================================================================
const restored = io.restoreSession();
io.setupElectronStartupImport();
drawer.buildDrawerTabs();
drawer.buildDrawerGrid();
setWireMode('ortho');
setTool('select');
renderScene();
inspector.renderInspector();
if (restored) fitViewToScene();
else centerInitialView();
