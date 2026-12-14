// Socle commun de gestion d'état pour les éditeurs de schémas PhyWeb
// (sélection multiple, groupes, verrouillage, historique Undo/Redo)

let globalIdCounter = 1;

export function nextDiagramId(prefix = 'el') {
    return `${prefix}_${Date.now().toString(36)}_${(globalIdCounter++).toString(36)}`;
}

export class BaseDiagramStore {
    constructor({
        createInitialScene,
        collectionMap,
        nextId = nextDiagramId,
        maxHistory = 60,
        appName = '',
        preserveOnClear = ['title']
    }) {
        this._createInitialScene = createInitialScene;
        this._collectionMap = collectionMap;
        this._elementKinds = Object.keys(collectionMap);
        this._nextId = nextId;
        this._appName = appName;
        this._preserveOnClear = preserveOnClear;
        this.scene = createInitialScene();
        this.undoStack = [];
        this.redoStack = [];
        this.maxHistory = maxHistory;
        this.selected = [];
        this.clipboard = null;
        this.pasteCount = 0;
    }

    _collectionFor(kind) {
        const key = this._collectionMap[kind];
        return key ? (this.scene[key] || null) : null;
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
        for (const kind of this._elementKinds) {
            const col = this._collectionFor(kind) || [];
            for (const el of col) {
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
        for (const kind of this._elementKinds) {
            const col = this._collectionFor(kind) || [];
            for (const el of col) {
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
        const gid = this._nextId('grp');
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
        const all = this._elementKinds.flatMap(k => this._collectionFor(k) || []);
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

    _createGroupRemapper() {
        const groupIdMap = new Map();
        return (gid) => {
            if (!gid) return undefined;
            if (!groupIdMap.has(gid)) groupIdMap.set(gid, this._nextId('grp'));
            return groupIdMap.get(gid);
        };
    }

    _parseDiagramJSON(jsonString) {
        const cleanStr = typeof jsonString === 'string' && jsonString.charCodeAt(0) === 0xFEFF
            ? jsonString.slice(1)
            : jsonString;
        return typeof cleanStr === 'string' ? JSON.parse(cleanStr) : cleanStr;
    }

    deleteSelected(skipHistory = false, { beforeDelete } = {}) {
        if (this.selected.length === 0) return false;
        const deletable = this.getSelectedElements().filter(e => !e.el.locked);
        if (deletable.length === 0) return false;
        if (!skipHistory) this.pushHistory();

        if (typeof beforeDelete === 'function') {
            beforeDelete(deletable);
        }

        for (const kind of this._elementKinds) {
            const ids = new Set(deletable.filter(s => s.kind === kind).map(s => s.id));
            if (ids.size === 0) continue;
            const colKey = this._collectionMap[kind];
            if (colKey && Array.isArray(this.scene[colKey])) {
                this.scene[colKey] = this.scene[colKey].filter(el => !ids.has(el.id));
            }
        }
        this._cleanupOrphanGroups();
        this.ensureValidSelection();
        return true;
    }

    clearAll() {
        const hasAny = this._elementKinds.some(k => (this._collectionFor(k)?.length || 0) > 0);
        if (!hasAny) return false;
        this.pushHistory();
        const preserved = {};
        for (const key of this._preserveOnClear) {
            if (key === 'title') {
                preserved.title = this.scene.title || '';
            } else if (this.scene[key] && typeof this.scene[key] === 'object') {
                preserved[key] = { ...this.scene[key] };
            } else if (this.scene[key] !== undefined) {
                preserved[key] = this.scene[key];
            }
        }
        this.scene = this._createInitialScene();
        Object.assign(this.scene, preserved);
        this.selected = [];
        return true;
    }

    resetNew() {
        this.scene = this._createInitialScene();
        this.undoStack = [];
        this.redoStack = [];
        this.selected = [];
        return true;
    }

    exportJSON() {
        return JSON.stringify({
            ...(this._appName ? { app: this._appName } : {}),
            version: 1,
            ...this.scene
        }, null, 2);
    }

    redo() {
        if (!this.canRedo()) return false;
        this.undoStack.push(this.snapshot());
        this.scene = JSON.parse(this.redoStack.pop());
        this.ensureValidSelection();
        return true;
    }
}
