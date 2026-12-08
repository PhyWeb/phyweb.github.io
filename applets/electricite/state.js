// Gestion de l'état d'un schéma électrique, historique (Undo/Redo), sélection multiple,
// groupes, presse-papier, découpe automatique de fils et sérialisation .pws (app: 'PhyWeb-Electricite').

import { getCatalogItem } from './catalog.js';
import { findWireSplitForComponent, snapToGrid, GRID_SIZE } from './geometry.js';
import { sanitizeFilename as sharedSanitizeFilename } from '../../common/diagram/utils.js';

export function sanitizeFilename(title, fallback = 'schema-electrique') {
    return sharedSanitizeFilename(title, fallback);
}

let idCounter = 1;
export function nextId(prefix = 'el') {
    return `${prefix}_${Date.now().toString(36)}_${(idCounter++).toString(36)}`;
}

export function createDefaultSettings() {
    return {
        theme: 'pedago',        // 'pedago' (couleurs U/I/maille) | 'bw' (noir & blanc DS/Bac)
        strokeWidth: 2,         // 1.5 | 2 | 2.8
        fontStyle: 'sans',      // 'sans' (épurée droite) | 'serif' (droite) | 'latex' (serif italique)
        fontSize: 18,           // Taille globale des étiquettes / grandeurs (px)
        resistorStyle: 'iec',   // 'iec' | 'zigzag'
        inductorStyle: 'loops', // 'loops' | 'iec'
        aliStyle: 'triangle',   // 'triangle' | 'european'
        wireCrossings: 'none'   // 'none' | 'bridge'
    };
}

export function createInitialScene() {
    return {
        version: 1,
        title: '',
        settings: createDefaultSettings(),
        components: [],
        wires: [],
        voltages: [],
        loops: [],
        labels: []
    };
}

export const ELEMENT_KINDS = ['component', 'wire', 'voltage', 'loop', 'label'];

export class CircuitStore {
    constructor() {
        this.scene = createInitialScene();
        this.undoStack = [];
        this.redoStack = [];
        this.maxHistory = 60;
        this.selected = []; // { kind: 'component'|'wire'|'voltage'|'loop'|'label', id: string }[]
        this.clipboard = null;
        this.pasteCount = 0;
    }

    _collectionFor(kind) {
        if (kind === 'component') return this.scene.components;
        if (kind === 'wire') return this.scene.wires;
        if (kind === 'voltage') return this.scene.voltages;
        if (kind === 'loop') return this.scene.loops;
        if (kind === 'label') return this.scene.labels;
        return null;
    }

    _findElement(kind, id) {
        const col = this._collectionFor(kind);
        return col ? (col.find(e => e.id === id) || null) : null;
    }

    get selection() {
        return this.selected.length > 0 ? this.selected[this.selected.length - 1] : null;
    }

    set selection(val) {
        this.selected = val ? [{ kind: val.kind, id: val.id }] : [];
    }

    isSelected(kind, id) {
        return this.selected.some(s => s.kind === kind && s.id === id);
    }

    setSelection(list) {
        const seen = new Set();
        this.selected = [];
        for (const s of list || []) {
            if (!s || !s.kind || !s.id) continue;
            const k = `${s.kind}:${s.id}`;
            if (seen.has(k)) continue;
            seen.add(k);
            this.selected.push({ kind: s.kind, id: s.id });
        }
    }

    toggleSelection(kind, id) {
        const idx = this.selected.findIndex(s => s.kind === kind && s.id === id);
        if (idx >= 0) this.selected.splice(idx, 1);
        else this.selected.push({ kind, id });
    }

    clearSelection() {
        this.selected = [];
    }

    selectAll() {
        this.selected = [];
        for (const kind of ELEMENT_KINDS) {
            for (const el of this._collectionFor(kind)) {
                if (!el.locked) this.selected.push({ kind, id: el.id });
            }
        }
    }

    ensureValidSelection() {
        this.selected = this.selected.filter(s => Boolean(this._findElement(s.kind, s.id)));
    }

    getSelectedElement() {
        const sel = this.selection;
        return sel ? this._findElement(sel.kind, sel.id) : null;
    }

    getSelectedElements() {
        const out = [];
        for (const s of this.selected) {
            const el = this._findElement(s.kind, s.id);
            if (el) out.push({ kind: s.kind, id: s.id, el });
        }
        return out;
    }

    getGroupMembers(groupId) {
        if (!groupId) return [];
        const out = [];
        for (const kind of ELEMENT_KINDS) {
            for (const el of this._collectionFor(kind)) {
                if (el.groupId === groupId) out.push({ kind, id: el.id });
            }
        }
        return out;
    }

    selectWithGroup(kind, id) {
        const el = this._findElement(kind, id);
        if (!el) return;
        if (el.groupId) {
            const members = this.getGroupMembers(el.groupId);
            if (members.length > 0) {
                this.setSelection(members);
                return;
            }
        }
        this.selection = { kind, id };
    }

    toggleSelectionWithGroup(kind, id) {
        const el = this._findElement(kind, id);
        if (!el) return;
        if (el.groupId) {
            const members = this.getGroupMembers(el.groupId);
            const allSel = members.every(m => this.isSelected(m.kind, m.id));
            if (allSel) {
                const keys = new Set(members.map(m => `${m.kind}:${m.id}`));
                this.selected = this.selected.filter(s => !keys.has(`${s.kind}:${s.id}`));
            } else {
                this.setSelection([...this.selected, ...members]);
            }
            return;
        }
        this.toggleSelection(kind, id);
    }

    groupSelected() {
        const entries = this.getSelectedElements();
        if (entries.length < 2) return null;
        this.pushHistory();
        const gid = nextId('grp');
        for (const { el } of entries) el.groupId = gid;
        this._cleanupOrphanGroups();
        return gid;
    }

    ungroupSelected() {
        const entries = this.getSelectedElements();
        const grouped = entries.filter(e => Boolean(e.el.groupId));
        if (grouped.length === 0) return false;
        this.pushHistory();
        for (const { el } of grouped) delete el.groupId;
        this._cleanupOrphanGroups();
        return true;
    }

    hasGroupedSelection() {
        return this.getSelectedElements().some(e => Boolean(e.el.groupId));
    }

    isSingleGroupSelected() {
        const entries = this.getSelectedElements();
        if (entries.length < 2) return false;
        const gid = entries[0].el.groupId;
        return Boolean(gid) && entries.every(e => e.el.groupId === gid);
    }

    _cleanupOrphanGroups() {
        const counts = new Map();
        const all = ELEMENT_KINDS.flatMap(k => this._collectionFor(k));
        for (const el of all) {
            if (el.groupId) counts.set(el.groupId, (counts.get(el.groupId) || 0) + 1);
        }
        for (const el of all) {
            if (el.groupId && (counts.get(el.groupId) || 0) < 2) delete el.groupId;
        }
    }

    toggleLockSelected() {
        const entries = this.getSelectedElements();
        if (entries.length === 0) return null;
        const allLocked = entries.every(e => Boolean(e.el.locked));
        const nextLocked = !allLocked;
        this.pushHistory();
        for (const { el } of entries) el.locked = nextLocked;
        return nextLocked;
    }

    snapshot() {
        return JSON.stringify(this.scene);
    }

    pushHistory() {
        const snap = this.snapshot();
        if (this.undoStack.length > 0 && this.undoStack[this.undoStack.length - 1] === snap) {
            return;
        }
        this.undoStack.push(snap);
        if (this.undoStack.length > this.maxHistory) this.undoStack.shift();
        this.redoStack = [];
    }

    canUndo() { return this.undoStack.length > 0; }
    canRedo() { return this.redoStack.length > 0; }

    undo() {
        if (!this.canUndo()) return false;
        this.redoStack.push(this.snapshot());
        this.scene = JSON.parse(this.undoStack.pop());
        this.ensureValidSelection();
        return true;
    }

    redo() {
        if (!this.canRedo()) return false;
        this.undoStack.push(this.snapshot());
        this.scene = JSON.parse(this.redoStack.pop());
        this.ensureValidSelection();
        return true;
    }

    // ---------------------------------------------------------------------
    // CRÉATION D'ÉLÉMENTS
    // ---------------------------------------------------------------------
    addComponent(typeId, x, y, opts = {}) {
        const def = getCatalogItem(typeId);
        if (!def) return null;
        if (!opts.skipHistory) this.pushHistory();
        const comp = {
            id: nextId('cmp'),
            type: typeId,
            x: Math.round(x),
            y: Math.round(y),
            rotation: opts.rotation ?? 0,
            scale: opts.scale ?? 1,
            flipX: Boolean(opts.flipX),
            flipY: Boolean(opts.flipY),
            color: opts.color || '',
            props: { ...JSON.parse(JSON.stringify(def.defaultProps || {})), ...(opts.props || {}) }
        };
        this.scene.components.push(comp);
        if (opts.autoSplitWire !== false) {
            this.splitWireForComponent(comp, { skipHistory: true });
        }
        this.selection = { kind: 'component', id: comp.id };
        return comp;
    }

    /**
     * Si un composant à 2 bornes repose exactement sur un fil existant, découpe ce fil
     * de part et d'autre du composant pour l'insérer proprement.
     */
    splitWireForComponent(comp, { skipHistory = false } = {}) {
        const split = findWireSplitForComponent(comp, this.scene.wires, getCatalogItem);
        if (!split) return false;
        if (!skipHistory) this.pushHistory();
        const idx = this.scene.wires.findIndex(w => w.id === split.wireId);
        if (idx === -1) return false;
        const orig = this.scene.wires[idx];
        const replacements = split.segments.map((seg, i) => ({
            id: nextId('wir'),
            x1: seg.x1,
            y1: seg.y1,
            x2: seg.x2,
            y2: seg.y2,
            color: orig.color || '',
            width: orig.width || 0,
            dashed: Boolean(orig.dashed),
            ...(orig.groupId ? { groupId: orig.groupId } : {}),
            currentArrow: i === 0 && orig.currentArrow?.enabled
                ? JSON.parse(JSON.stringify(orig.currentArrow))
                : { enabled: false, label: 'I', reverse: false, side: 'top', pos: 0.5, color: '', electronMode: false }
        }));
        this.scene.wires.splice(idx, 1, ...replacements);
        this._cleanupOrphanGroups();
        return true;
    }

    addWireSegment(x1, y1, x2, y2, defaults = {}, { skipHistory = false } = {}) {
        if (Math.hypot(x2 - x1, y2 - y1) < 1) return null;
        if (!skipHistory) this.pushHistory();
        const wire = {
            id: nextId('wir'),
            x1: Math.round(x1),
            y1: Math.round(y1),
            x2: Math.round(x2),
            y2: Math.round(y2),
            color: defaults.color || '',
            width: Number(defaults.width) || 0, // 0 = hérite de scene.settings.strokeWidth
            dashed: Boolean(defaults.dashed),
            currentArrow: defaults.currentArrow
                ? JSON.parse(JSON.stringify(defaults.currentArrow))
                : { enabled: false, label: 'I', reverse: false, side: 'top', pos: 0.5, color: '', electronMode: false }
        };
        this.scene.wires.push(wire);
        return wire;
    }

    addWirePolyline(points, defaults = {}) {
        if (!Array.isArray(points) || points.length < 2) return [];
        const validPairs = [];
        for (let i = 0; i < points.length - 1; i++) {
            const a = points[i];
            const b = points[i + 1];
            if (Math.hypot(b.x - a.x, b.y - a.y) >= 1) {
                validPairs.push([a, b]);
            }
        }
        if (validPairs.length === 0) return [];
        this.pushHistory();
        const created = [];
        for (const [a, b] of validPairs) {
            const w = this.addWireSegment(a.x, a.y, b.x, b.y, defaults, { skipHistory: true });
            if (w) created.push(w);
        }
        if (created.length > 0) {
            this.selection = { kind: 'wire', id: created[created.length - 1].id };
        }
        return created;
    }

    addVoltage(x1, y1, x2, y2, defaults = {}) {
        if (Math.hypot(x2 - x1, y2 - y1) < 4) return null;
        this.pushHistory();
        const v = {
            id: nextId('vlt'),
            x1: Math.round(x1),
            y1: Math.round(y1),
            x2: Math.round(x2),
            y2: Math.round(y2),
            label: defaults.label ?? 'u',
            curve: Number(defaults.curve) || 0,
            labelSide: defaults.labelSide === 'left' ? 'left' : 'right',
            color: defaults.color || ''
        };
        this.scene.voltages.push(v);
        this.selection = { kind: 'voltage', id: v.id };
        return v;
    }

    addLoop(x, y, defaults = {}) {
        this.pushHistory();
        const loop = {
            id: nextId('lop'),
            x: Math.round(x),
            y: Math.round(y),
            radius: Number(defaults.radius) || 22,
            clockwise: defaults.clockwise !== false,
            label: defaults.label ?? '+',
            color: defaults.color || ''
        };
        this.scene.loops.push(loop);
        this.selection = { kind: 'loop', id: loop.id };
        return loop;
    }

    addLabel(x, y, text = 'U = 6 V', targetX = null, targetY = null, defaults = {}) {
        this.pushHistory();
        const lbl = {
            id: nextId('lbl'),
            text,
            x: Math.round(x),
            y: Math.round(y),
            fontSize: Number(defaults.fontSize) || Number(this.scene.settings?.fontSize) || 18,
            color: defaults.color || '',
            bold: Boolean(defaults.bold),
            italic: Boolean(defaults.italic),
            align: defaults.align === 'center' || defaults.align === 'right' ? defaults.align : 'left',
            bgEnabled: Boolean(defaults.bgEnabled),
            bgColor: defaults.bgColor || '#ffffff',
            borderEnabled: Boolean(defaults.borderEnabled),
            showLeader: targetX !== null && targetY !== null,
            targetX: targetX !== null ? Math.round(targetX) : Math.round(x - 40),
            targetY: targetY !== null ? Math.round(targetY) : Math.round(y + 24),
            arrowHead: defaults.arrowHead !== undefined ? Boolean(defaults.arrowHead) : true
        };
        this.scene.labels.push(lbl);
        this.selection = { kind: 'label', id: lbl.id };
        return lbl;
    }

    // ---------------------------------------------------------------------
    // SUPPRESSION, DUPLICATION, COPIER/COLLER, Z-ORDER
    // ---------------------------------------------------------------------
    deleteSelected(skipHistory = false) {
        if (this.selected.length === 0) return false;
        const deletable = this.getSelectedElements().filter(e => !e.el.locked);
        if (deletable.length === 0) return false;
        if (!skipHistory) this.pushHistory();

        for (const kind of ELEMENT_KINDS) {
            const ids = new Set(deletable.filter(s => s.kind === kind).map(s => s.id));
            if (ids.size === 0) continue;
            const col = this._collectionFor(kind);
            const filtered = col.filter(el => !ids.has(el.id));
            if (kind === 'component') this.scene.components = filtered;
            else if (kind === 'wire') this.scene.wires = filtered;
            else if (kind === 'voltage') this.scene.voltages = filtered;
            else if (kind === 'loop') this.scene.loops = filtered;
            else if (kind === 'label') this.scene.labels = filtered;
        }
        this._cleanupOrphanGroups();
        this.ensureValidSelection();
        return true;
    }

    /**
     * Supprime un fil (< 1 px) ou une flèche de tension (< 4 px) devenu(e) dégénéré(e)
     * après le déplacement d'une poignée d'extrémité sur l'autre.
     */
    pruneDegenerateElement(kind, id) {
        if (kind !== 'wire' && kind !== 'voltage') return false;
        const el = this._findElement(kind, id);
        if (!el) return false;
        const minLen = kind === 'wire' ? 1 : 4;
        if (Math.hypot(el.x2 - el.x1, el.y2 - el.y1) >= minLen) return false;
        if (kind === 'wire') {
            this.scene.wires = this.scene.wires.filter(w => w.id !== id);
        } else {
            this.scene.voltages = this.scene.voltages.filter(v => v.id !== id);
        }
        this._cleanupOrphanGroups();
        this.ensureValidSelection();
        return true;
    }

    _cloneWithOffset(entries, dx, dy) {
        const newSelection = [];
        const groupIdMap = new Map();
        const remapGroup = (gid) => {
            if (!gid) return undefined;
            if (!groupIdMap.has(gid)) groupIdMap.set(gid, nextId('grp'));
            return groupIdMap.get(gid);
        };
        const created = [];

        for (const { kind, el } of entries) {
            const copy = JSON.parse(JSON.stringify(el));
            const pref = kind.slice(0, 3);
            copy.id = nextId(pref);
            copy.locked = false;
            if (copy.groupId) copy.groupId = remapGroup(copy.groupId);

            if (kind === 'component' || kind === 'loop') {
                copy.x = Math.round(copy.x + dx);
                copy.y = Math.round(copy.y + dy);
            } else if (kind === 'wire' || kind === 'voltage') {
                copy.x1 = Math.round(copy.x1 + dx);
                copy.y1 = Math.round(copy.y1 + dy);
                copy.x2 = Math.round(copy.x2 + dx);
                copy.y2 = Math.round(copy.y2 + dy);
            } else if (kind === 'label') {
                copy.x = Math.round(copy.x + dx);
                copy.y = Math.round(copy.y + dy);
                copy.targetX = Math.round(copy.targetX + dx);
                copy.targetY = Math.round(copy.targetY + dy);
            }

            this._collectionFor(kind).push(copy);
            newSelection.push({ kind, id: copy.id });
            created.push(copy);
        }

        this._cleanupOrphanGroups();
        this.selected = newSelection;
        return created;
    }

    duplicateSelected() {
        const entries = this.getSelectedElements();
        if (entries.length === 0) return null;
        this.pushHistory();
        const created = this._cloneWithOffset(entries, GRID_SIZE, GRID_SIZE);
        return created.length === 1 ? created[0] : created;
    }

    hasClipboard() {
        return Array.isArray(this.clipboard) && this.clipboard.length > 0;
    }

    copySelected() {
        const entries = this.getSelectedElements();
        if (entries.length === 0) return 0;
        this.clipboard = entries.map(e => ({ kind: e.kind, el: JSON.parse(JSON.stringify(e.el)) }));
        this.pasteCount = 0;
        return entries.length;
    }

    cutSelected() {
        const cuttable = this.getSelectedElements().filter(e => !e.el.locked);
        if (cuttable.length === 0) return 0;
        this.clipboard = cuttable.map(e => ({ kind: e.kind, el: JSON.parse(JSON.stringify(e.el)) }));
        this.pasteCount = 0;
        this.deleteSelected();
        return cuttable.length;
    }

    pasteClipboard(options = {}) {
        if (!this.hasClipboard()) return null;
        this.pushHistory();
        let dx = GRID_SIZE;
        let dy = GRID_SIZE;

        if (options.atPoint && Number.isFinite(options.atPoint.x) && Number.isFinite(options.atPoint.y)) {
            const xs = [];
            const ys = [];
            for (const { kind, el } of this.clipboard) {
                if (kind === 'wire' || kind === 'voltage') {
                    xs.push(el.x1, el.x2);
                    ys.push(el.y1, el.y2);
                } else {
                    xs.push(el.x);
                    ys.push(el.y);
                }
            }
            if (xs.length > 0) {
                const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
                const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
                dx = snapToGrid(options.atPoint.x - cx, GRID_SIZE);
                dy = snapToGrid(options.atPoint.y - cy, GRID_SIZE);
            }
            this.pasteCount = 0;
        } else {
            this.pasteCount += 1;
            dx = GRID_SIZE * this.pasteCount;
            dy = GRID_SIZE * this.pasteCount;
        }

        return this._cloneWithOffset(this.clipboard, dx, dy);
    }

    clearAll() {
        const hasAny = ELEMENT_KINDS.some(k => this._collectionFor(k).length > 0);
        if (!hasAny) return false;
        this.pushHistory();
        const prevTitle = this.scene.title || '';
        const prevSettings = { ...this.scene.settings };
        this.scene = createInitialScene();
        this.scene.title = prevTitle;
        this.scene.settings = prevSettings;
        this.selected = [];
        return true;
    }

    resetNew() {
        this.scene = createInitialScene();
        this.undoStack = [];
        this.redoStack = [];
        this.selected = [];
        return true;
    }

    // ---------------------------------------------------------------------
    // SÉRIALISATION .pws (app: 'PhyWeb-Electricite')
    // ---------------------------------------------------------------------
    exportJSON() {
        return JSON.stringify({
            app: 'PhyWeb-Electricite',
            version: 1,
            ...this.scene
        }, null, 2);
    }

    importJSON(jsonString, fallbackTitle = '') {
        const cleanStr = typeof jsonString === 'string' && jsonString.charCodeAt(0) === 0xFEFF
            ? jsonString.slice(1)
            : jsonString;
        const parsed = typeof cleanStr === 'string' ? JSON.parse(cleanStr) : cleanStr;

        if (!parsed || typeof parsed !== 'object') {
            throw new Error('Format de fichier .pws / JSON invalide.');
        }
        if (parsed.app === 'PhyWeb-Schemas' || (!Array.isArray(parsed.components) && Array.isArray(parsed.items))) {
            const err = new Error('Ce fichier .pws appartient à « Schémas de Chimie & Physique ».');
            err.code = 'WRONG_APP_SCHEMAS';
            throw err;
        }
        if (!Array.isArray(parsed.components)) {
            throw new Error('Format de fichier .pws électrique invalide.');
        }

        const num = (v, def = 0) => (Number.isFinite(Number(v)) ? Number(v) : def);

        const components = parsed.components
            .filter(c => c && typeof c === 'object' && typeof c.type === 'string')
            .map(c => ({
                ...c,
                id: typeof c.id === 'string' && c.id ? c.id : nextId('cmp'),
                x: num(c.x, 0),
                y: num(c.y, 0),
                rotation: num(c.rotation, 0),
                scale: num(c.scale, 1) > 0 ? num(c.scale, 1) : 1,
                flipX: Boolean(c.flipX),
                flipY: Boolean(c.flipY),
                color: typeof c.color === 'string' ? c.color : '',
                props: c.props && typeof c.props === 'object' ? c.props : {}
            }));

        const wires = (Array.isArray(parsed.wires) ? parsed.wires : [])
            .filter(w => w && typeof w === 'object')
            .map(w => ({
                ...w,
                id: typeof w.id === 'string' && w.id ? w.id : nextId('wir'),
                x1: num(w.x1, 0),
                y1: num(w.y1, 0),
                x2: num(w.x2, 0),
                y2: num(w.y2, 0),
                color: typeof w.color === 'string' ? w.color : '',
                width: num(w.width, 0),
                dashed: Boolean(w.dashed),
                currentArrow: w.currentArrow && typeof w.currentArrow === 'object'
                    ? {
                        enabled: Boolean(w.currentArrow.enabled),
                        label: String(w.currentArrow.label ?? 'I'),
                        reverse: Boolean(w.currentArrow.reverse),
                        side: w.currentArrow.side === 'bottom' ? 'bottom' : 'top',
                        pos: Math.max(0.15, Math.min(0.85, num(w.currentArrow.pos, 0.5))),
                        color: typeof w.currentArrow.color === 'string' ? w.currentArrow.color : '',
                        electronMode: Boolean(w.currentArrow.electronMode)
                    }
                    : { enabled: false, label: 'I', reverse: false, side: 'top', pos: 0.5, color: '', electronMode: false }
            }));

        const voltages = (Array.isArray(parsed.voltages) ? parsed.voltages : [])
            .filter(v => v && typeof v === 'object')
            .map(v => ({
                ...v,
                id: typeof v.id === 'string' && v.id ? v.id : nextId('vlt'),
                x1: num(v.x1, 0),
                y1: num(v.y1, 0),
                x2: num(v.x2, 0),
                y2: num(v.y2, 0),
                label: String(v.label ?? 'u'),
                curve: num(v.curve, 0),
                labelSide: v.labelSide === 'left' ? 'left' : 'right',
                color: typeof v.color === 'string' ? v.color : ''
            }));

        const loops = (Array.isArray(parsed.loops) ? parsed.loops : [])
            .filter(l => l && typeof l === 'object')
            .map(l => ({
                ...l,
                id: typeof l.id === 'string' && l.id ? l.id : nextId('lop'),
                x: num(l.x, 0),
                y: num(l.y, 0),
                radius: Math.max(12, Math.min(80, num(l.radius, 22))),
                clockwise: l.clockwise !== false,
                label: String(l.label ?? '+'),
                color: typeof l.color === 'string' ? l.color : ''
            }));

        const rawSettings = parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {};
        const defSettings = createDefaultSettings();
        const settings = {
            theme: rawSettings.theme === 'bw' ? 'bw' : 'pedago',
            strokeWidth: Math.max(0.5, Math.min(6, num(rawSettings.strokeWidth, defSettings.strokeWidth))),
            fontStyle: ['sans', 'serif', 'latex'].includes(rawSettings.fontStyle) ? rawSettings.fontStyle : defSettings.fontStyle,
            fontSize: Math.max(10, Math.min(32, num(rawSettings.fontSize, defSettings.fontSize))),
            resistorStyle: rawSettings.resistorStyle === 'zigzag' ? 'zigzag' : 'iec',
            inductorStyle: rawSettings.inductorStyle === 'iec' ? 'iec' : 'loops',
            aliStyle: rawSettings.aliStyle === 'european' ? 'european' : 'triangle',
            wireCrossings: rawSettings.wireCrossings === 'bridge' ? 'bridge' : 'none'
        };

        const labels = (Array.isArray(parsed.labels) ? parsed.labels : [])
            .filter(l => l && typeof l === 'object')
            .map(l => {
                const lx = num(l.x, 0);
                const ly = num(l.y, 0);
                return {
                    ...l,
                    id: typeof l.id === 'string' && l.id ? l.id : nextId('lbl'),
                    text: String(l.text ?? ''),
                    x: lx,
                    y: ly,
                    fontSize: Math.max(8, Math.min(64, num(l.fontSize, settings.fontSize))),
                    color: typeof l.color === 'string' ? l.color : '',
                    bold: Boolean(l.bold),
                    italic: Boolean(l.italic),
                    align: l.align === 'center' || l.align === 'right' ? l.align : 'left',
                    bgEnabled: Boolean(l.bgEnabled),
                    bgColor: typeof l.bgColor === 'string' && l.bgColor ? l.bgColor : '#ffffff',
                    borderEnabled: Boolean(l.borderEnabled),
                    showLeader: Boolean(l.showLeader),
                    targetX: num(l.targetX, lx - 40),
                    targetY: num(l.targetY, ly + 24),
                    arrowHead: l.arrowHead !== false
                };
            });

        this.pushHistory();
        this.scene = {
            version: 1,
            title: typeof parsed.title === 'string' && parsed.title.trim()
                ? parsed.title.trim()
                : String(fallbackTitle || '').trim(),
            settings,
            components,
            wires,
            voltages,
            loops,
            labels
        };
        this.selected = [];
        return true;
    }
}
