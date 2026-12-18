// Contrôleur d'entrées/sorties partagé entre les éditeurs de schémas PhyWeb
// (session, navbar + titre + menu, sauvegarde/chargement .pws, glisser-déposer, Electron, exports rapides PNG/SVG)
import { aboutModal, alertModal, FileDropManager, normalizeWebUrl } from '../common.js';
import ExchangeManager from '../modules/ExchangeManager.js';
import { downloadBlob, escHtml } from './utils.js';

export function createSharedIOController(ctx, adapters) {
    const { store, editor, notify } = ctx;
    const {
        sessionStorageKey,
        pendingImportKey = '',
        defaultTitle = 'Schéma PhyWeb',
        defaultFilename = 'schema-phyweb',
        templatesMenuLabel = 'Modèles…',
        loadModalTitle = 'Charger un schéma',
        hasSceneData: hasSceneDataFn,
        sanitizeFilename,
        buildStandaloneSVG,
        renderSceneToPNGBlob,
        validateDroppedJSON,
        getLoadErrorMessage,
        wrongAppBridge = null
    } = adapters;

    let savedSnapshot = store.snapshot();
    let schemaTitleInputEl = null;
    let unsavedDotEl = null;
    let persistSessionTimer = null;

    function hasSceneData() {
        return Boolean(hasSceneDataFn(store.scene));
    }

    function hasUnsavedChanges() {
        return hasSceneData() && store.snapshot() !== savedSnapshot;
    }

    function updateDocumentStatus() {
        const dirty = hasUnsavedChanges();
        const title = (store.scene.title || '').trim();
        if (schemaTitleInputEl && document.activeElement !== schemaTitleInputEl) {
            schemaTitleInputEl.value = store.scene.title || '';
        }
        if (unsavedDotEl) {
            unsavedDotEl.hidden = !dirty;
        }
        const baseTitle = title || defaultTitle;
        document.title = `${dirty ? '● ' : ''}${baseTitle} - PhyWeb`;
    }

    function markAsSaved() {
        savedSnapshot = store.snapshot();
        updateDocumentStatus();
    }

    function persistSessionImmediate() {
        if (persistSessionTimer !== null) {
            clearTimeout(persistSessionTimer);
            persistSessionTimer = null;
        }
        try {
            if (!hasSceneData()) {
                sessionStorage.removeItem(sessionStorageKey);
            } else {
                sessionStorage.setItem(sessionStorageKey, store.exportJSON());
            }
        } catch (_) {
            // Ignorer si sessionStorage est indisponible ou plein
        }
    }

    function persistSession() {
        if (persistSessionTimer !== null) clearTimeout(persistSessionTimer);
        persistSessionTimer = setTimeout(persistSessionImmediate, 250);
    }

    function restorePendingHandoff() {
        if (!pendingImportKey) return false;
        try {
            const raw = window.localStorage?.getItem(pendingImportKey);
            if (!raw) return false;
            window.localStorage.removeItem(pendingImportKey);
            const payload = JSON.parse(raw);
            if (!payload || typeof payload.text !== 'string') return false;
            if (Number.isFinite(payload.ts) && Date.now() - payload.ts > 60000) return false;
            const fallbackName = String(payload.fileName || '').replace(/\.(pws|json)$/i, '');
            const fallbackTitle = fallbackName.toLowerCase() === defaultFilename ? '' : fallbackName;
            store.importJSON(payload.text, fallbackTitle);
            store.undoStack = [];
            store.redoStack = [];
            store.selection = null;
            markAsSaved();
            return hasSceneData();
        } catch (_) {
            return false;
        }
    }

    function restoreSession() {
        if (restorePendingHandoff()) return true;
        try {
            const raw = sessionStorage.getItem(sessionStorageKey);
            if (!raw) return false;
            store.importJSON(raw);
            store.undoStack = [];
            store.redoStack = [];
            store.selection = null;
            return hasSceneData();
        } catch (_) {
            return false;
        }
    }

    function openTargetEditorWithHandoff(rawText = '', fileName = '') {
        if (!wrongAppBridge) return;
        persistSessionImmediate();
        if (rawText && wrongAppBridge.targetPendingImportKey) {
            try {
                window.localStorage?.setItem(wrongAppBridge.targetPendingImportKey, JSON.stringify({
                    text: rawText,
                    fileName: String(fileName || ''),
                    ts: Date.now()
                }));
            } catch (_) {}
        }
        if (window.electronAPI) {
            window.location.href = wrongAppBridge.targetUrl;
            return;
        }
        const targetUrl = normalizeWebUrl(wrongAppBridge.targetUrl);
        const opened = typeof window.open === 'function'
            ? window.open(targetUrl, '_blank')
            : null;
        if (!opened && window.location) {
            window.location.href = targetUrl;
        }
    }

    function notifyLoadError(err, rawText = '', fileName = '') {
        if (wrongAppBridge && err?.code === wrongAppBridge.errorCode) {
            const msg = `Ce fichier .pws appartient à « ${wrongAppBridge.targetAppName} » : ouvrez-le dans l'éditeur correspondant.`;
            if (typeof document !== 'undefined' && document.body && typeof alertModal === 'function') {
                const detail = rawText
                    ? 'Cliquez ci-dessous pour ouvrir directement l’éditeur correspondant avec ce fichier chargé.'
                    : 'Cliquez ci-dessous pour ouvrir directement l’éditeur correspondant.';
                alertModal({
                    id: 'wrong-app-pws-modal',
                    type: 'info',
                    title: 'Fichier d’un autre éditeur',
                    delete: true,
                    body: `<p>Ce fichier <code>.pws</code> appartient à l'éditeur <strong>${escHtml(wrongAppBridge.targetAppName)}</strong>.</p><p class="has-text-grey is-size-7 mt-2">${detail}</p>`,
                    confirm: {
                        label: `Ouvrir ${wrongAppBridge.targetAppName}`,
                        type: 'primary',
                        cb: () => openTargetEditorWithHandoff(rawText, fileName)
                    },
                    cancel: 'Fermer',
                    width: '34rem'
                });
            } else {
                notify(msg);
            }
            return msg;
        }
        const msg = typeof getLoadErrorMessage === 'function'
            ? getLoadErrorMessage(err)
            : 'Erreur : fichier .pws invalide.';
        notify(msg);
        return msg;
    }

    async function handleCopyPNG() {
        if (!hasSceneData()) {
            notify("Ajoutez au moins un élément avant d'exporter.");
            return;
        }
        try {
            const blob = await renderSceneToPNGBlob(store.scene, { scale: 3, transparent: editor.transparentExport });
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
            notify('Schéma HD copié dans le presse-papier !');
        } catch (err) {
            console.error(err);
            notify('Impossible de copier automatiquement : utilisez le bouton PNG.');
        }
    }

    async function handleExportPNG() {
        if (!hasSceneData()) {
            notify("Ajoutez au moins un élément avant d'exporter.");
            return;
        }
        try {
            const blob = await renderSceneToPNGBlob(store.scene, { scale: 3, transparent: editor.transparentExport });
            const filename = `${sanitizeFilename(store.scene.title)}.png`;
            downloadBlob(blob, filename);
            notify(`Image PNG HD téléchargée (${filename}) !`);
        } catch (err) {
            console.error(err);
            notify("Erreur lors de l'export PNG.");
        }
    }

    function handleExportSVG() {
        if (!hasSceneData()) {
            notify("Ajoutez au moins un élément avant d'exporter.");
            return;
        }
        const svg = buildStandaloneSVG(store.scene, { transparent: editor.transparentExport });
        const filename = `${sanitizeFilename(store.scene.title)}.svg`;
        downloadBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), filename);
        notify(`Fichier SVG téléchargé (${filename}) !`);
    }

    function handleSaveJSON() {
        const json = store.exportJSON();
        const filename = `${sanitizeFilename(store.scene.title)}.pws`;
        downloadBlob(new Blob([json], { type: 'application/json;charset=utf-8' }), filename);
        markAsSaved();
        notify(`Schéma sauvegardé (${filename}) !`);
    }

    function resetToNewScene() {
        ctx.closeOverlays?.();
        store.resetNew();
        ctx.setTool('select');
        markAsSaved();
        ctx.renderScene();
        ctx.renderInspector();
        ctx.centerInitialView();
        notify('Nouveau schéma créé.');
    }

    function handleNewScene() {
        if (!hasUnsavedChanges()) {
            if (!hasSceneData() && !(store.scene.title || '').trim()) return;
            resetToNewScene();
            return;
        }
        alertModal({
            id: 'new-scene-modal',
            type: 'warning',
            title: 'Nouveau schéma',
            delete: true,
            body: '<p>Créer un nouveau schéma effacera le document actuel.</p><p class="has-text-grey is-size-7 mt-2">Les modifications non sauvegardées seront perdues.</p>',
            confirm: { label: 'Créer un nouveau schéma', type: 'warning', cb: () => resetToNewScene() },
            cancel: 'Annuler',
            width: '32rem'
        });
    }

    const jsonFileInput = document.getElementById('jsonFileInput');
    function triggerLoadJSON() {
        if (!jsonFileInput) return;
        if (!hasUnsavedChanges()) {
            jsonFileInput.click();
            return;
        }
        alertModal({
            id: 'load-scene-modal',
            type: 'warning',
            title: loadModalTitle,
            delete: true,
            body: '<p>Charger un autre fichier remplacera le schéma actuel.</p><p class="has-text-grey is-size-7 mt-2">Les modifications non sauvegardées seront perdues (annulable avec Ctrl+Z).</p>',
            confirm: { label: 'Choisir un fichier', type: 'warning', cb: () => jsonFileInput.click() },
            cancel: 'Annuler',
            width: '32rem'
        });
    }

    function loadFromContent(text, fileName = '', { markSaved = true } = {}) {
        const fallbackName = String(fileName || '').replace(/\.(pws|json)$/i, '');
        const fallbackTitle = fallbackName.toLowerCase() === defaultFilename ? '' : fallbackName;
        store.importJSON(text, fallbackTitle);
        if (markSaved) markAsSaved();
        ctx.renderScene();
        ctx.renderInspector();
        ctx.fitViewToScene();
    }

    function setupElectronStartupImport() {
        ExchangeManager.checkDiagramStartupData(({ data, fileName, markAsSaved: isSaved }) => {
            const applyLoad = () => {
                try {
                    loadFromContent(data, fileName, { markSaved: Boolean(isSaved) });
                    notify('Schéma chargé avec succès !');
                } catch (err) {
                    console.error('Erreur import .pws au démarrage :', err);
                    notifyLoadError(err, typeof data === 'string' ? data : '', fileName);
                }
            };

            if (!hasUnsavedChanges()) {
                applyLoad();
                return;
            }

            const label = fileName ? `<strong>${escHtml(fileName)}</strong>` : 'ce schéma';
            alertModal({
                id: 'startup-scene-modal',
                type: 'warning',
                title: loadModalTitle,
                delete: true,
                body: `<p>Ouvrir ${label} remplacera le schéma actuel.</p><p class="has-text-grey is-size-7 mt-2">Les modifications non sauvegardées seront perdues (annulable avec Ctrl+Z).</p>`,
                confirm: { label: 'Ouvrir', type: 'warning', cb: applyLoad },
                cancel: 'Annuler',
                width: '32rem'
            });
        });
    }

    async function handleDroppedFile(file) {
        if (!file) return;
        const lower = String(file.name || '').toLowerCase();
        if (!lower.endsWith('.pws') && !lower.endsWith('.json')) {
            notify('Format non pris en charge : déposez un fichier .pws (ou .json).');
            return;
        }
        let text = '';
        try {
            text = await file.text();
            const clean = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
            const parsed = JSON.parse(clean);
            if (!parsed || typeof parsed !== 'object') throw new Error('Format invalide');
            validateDroppedJSON?.(parsed);
        } catch (err) {
            notifyLoadError(err, text, file.name);
            return;
        }

        const applyLoad = () => {
            try {
                loadFromContent(text, file.name, { markSaved: true });
                notify('Schéma chargé avec succès !');
            } catch (err) {
                notifyLoadError(err, text, file.name);
            }
        };

        if (!hasUnsavedChanges()) {
            applyLoad();
            return;
        }

        alertModal({
            id: 'drop-scene-modal',
            type: 'warning',
            title: 'Ouvrir le schéma déposé',
            delete: true,
            body: `<p>Ouvrir <strong>${escHtml(file.name)}</strong> remplacera le schéma actuel.</p><p class="has-text-grey is-size-7 mt-2">Les modifications non sauvegardées seront perdues (annulable avec Ctrl+Z).</p>`,
            confirm: { label: 'Ouvrir le fichier', type: 'warning', cb: applyLoad },
            cancel: 'Annuler',
            width: '32rem'
        });
    }

    if (typeof document !== 'undefined' && document.body) {
        new FileDropManager(document.body, handleDroppedFile);
    }

    if (jsonFileInput) {
        jsonFileInput.addEventListener('change', async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            let text = '';
            try {
                text = await file.text();
                loadFromContent(text, file.name, { markSaved: true });
                notify('Schéma chargé avec succès !');
            } catch (err) {
                notifyLoadError(err, text, file.name);
            }
            jsonFileInput.value = '';
        });
    }

    function handleClearScene() {
        if (!hasSceneData()) return;
        alertModal({
            id: 'clear-scene-modal',
            type: 'danger',
            title: 'Effacer le schéma',
            delete: true,
            body: '<p>Êtes-vous sûr de vouloir effacer tout le schéma ?</p><p class="has-text-grey is-size-7 mt-2">Vous pourrez toujours annuler cette action avec Ctrl+Z.</p>',
            confirm: {
                label: 'Effacer',
                type: 'danger',
                cb: () => {
                    if (store.clearAll()) {
                        ctx.renderScene();
                        ctx.renderInspector();
                        notify('Schéma effacé.');
                    }
                }
            },
            cancel: 'Annuler',
            width: '32rem'
        });
    }

    function setupNavbarMenu({ appTitle = defaultTitle } = {}) {
        const navbarStart = document.querySelector('#navbar-container .navbar-start');
        if (navbarStart && !document.getElementById('schemaTitleWrap')) {
            const titleItem = document.createElement('div');
            titleItem.className = 'navbar-item';
            titleItem.style.height = '100%';
            titleItem.innerHTML = `
              <div class="schema-title-wrap" id="schemaTitleWrap" title="Nom du schéma (utilisé pour les exports)">
                <i class="fa-solid fa-pen" aria-hidden="true"></i>
                <input type="text" id="schemaTitleInput" class="schema-title-input" placeholder="Sans titre" maxlength="80" autocomplete="off" aria-label="Nom du schéma">
                <span class="unsaved-dot" id="unsavedIndicator" title="Modifications non sauvegardées" hidden></span>
              </div>
            `;
            navbarStart.appendChild(titleItem);
            schemaTitleInputEl = titleItem.querySelector('#schemaTitleInput');
            unsavedDotEl = titleItem.querySelector('#unsavedIndicator');

            let titleHistoryPushed = false;
            schemaTitleInputEl.addEventListener('input', () => {
                if (!titleHistoryPushed) {
                    store.pushHistory();
                    titleHistoryPushed = true;
                    ctx.updateHistoryButtons?.();
                }
                store.scene.title = schemaTitleInputEl.value;
                updateDocumentStatus();
                persistSession();
            });
            schemaTitleInputEl.addEventListener('change', () => { titleHistoryPushed = false; });
            schemaTitleInputEl.addEventListener('blur', () => { titleHistoryPushed = false; });
            schemaTitleInputEl.addEventListener('keydown', (ev) => {
                if (ev.key === 'Enter' || ev.key === 'Escape') schemaTitleInputEl.blur();
            });
        }

        const navbarEnd = document.querySelector('#navbar-container .navbar-end');
        if (!navbarEnd || document.getElementById('menu-dropdown-container')) return;

        const menuEl = document.createElement('div');
        menuEl.className = 'navbar-item has-dropdown';
        menuEl.id = 'menu-dropdown-container';
        menuEl.style.height = '100%';
        menuEl.innerHTML = `
          <a class="navbar-link" id="menu-dropdown-toggle" style="height: 100%;">Menu</a>
          <div class="navbar-dropdown is-right is-size-6" id="menu-dropdown-content">
            <a class="navbar-item" id="menuNewScene">
              <span class="icon"><i class="fa-solid fa-file-circle-plus"></i></span>
              <span>Nouveau schéma</span>
            </a>
            <a class="navbar-item" id="menuTemplates">
              <span class="icon"><i class="fa-solid fa-wand-magic-sparkles"></i></span>
              <span>${escHtml(templatesMenuLabel)}</span>
            </a>
            <a class="navbar-item" id="menuSaveJSON">
              <span class="icon"><i class="fa-solid fa-floppy-disk"></i></span>
              <span>Sauvegarder (.pws)</span>
            </a>
            <a class="navbar-item" id="menuLoadJSON">
              <span class="icon"><i class="fa-solid fa-folder-open"></i></span>
              <span>Charger (.pws)</span>
            </a>
            <hr class="navbar-divider">
            <a class="navbar-item" id="menuCopyPNG">
              <span class="icon"><i class="fa-solid fa-copy"></i></span>
              <span>Copier l'image HD</span>
            </a>
            <a class="navbar-item" id="menuExportPNG">
              <span class="icon"><i class="fa-solid fa-image"></i></span>
              <span>Exporter en PNG HD</span>
            </a>
            <a class="navbar-item" id="menuExportSVG">
              <span class="icon"><i class="fa-solid fa-bezier-curve"></i></span>
              <span>Exporter en SVG</span>
            </a>
            <hr class="navbar-divider">
            <a class="navbar-item" id="menuExportAdvanced">
              <span class="icon"><i class="fa-solid fa-print"></i></span>
              <span>Exporter / Imprimer (PDF)…</span>
            </a>
            <hr class="navbar-divider">
            <a class="navbar-item" id="menuShortcuts">
              <span class="icon"><i class="fa-solid fa-keyboard"></i></span>
              <span>Raccourcis & astuces</span>
            </a>
            <a class="navbar-item" id="about-button">
              <span class="icon"><i class="fas fa-circle-info"></i></span>
              <span>À propos</span>
            </a>
          </div>
        `;

        const divider = navbarEnd.querySelector('.vertical-divider.window-control');
        if (divider) navbarEnd.insertBefore(menuEl, divider);
        else navbarEnd.appendChild(menuEl);

        const toggle = menuEl.querySelector('#menu-dropdown-toggle');
        toggle.addEventListener('click', (ev) => {
            ev.stopPropagation();
            document.getElementById('navbar-dropdown')?.classList.remove('is-active');
            menuEl.classList.toggle('is-active');
        });
        document.addEventListener('click', () => menuEl.classList.remove('is-active'));
        menuEl.querySelectorAll('.navbar-dropdown .navbar-item').forEach(item => {
            item.addEventListener('click', () => menuEl.classList.remove('is-active'));
        });

        menuEl.querySelector('#menuNewScene').addEventListener('click', () => handleNewScene());
        menuEl.querySelector('#menuTemplates').addEventListener('click', () => ctx.openTemplatesModal?.());
        menuEl.querySelector('#menuSaveJSON').addEventListener('click', () => handleSaveJSON());
        menuEl.querySelector('#menuLoadJSON').addEventListener('click', () => triggerLoadJSON());
        menuEl.querySelector('#menuCopyPNG').addEventListener('click', () => handleCopyPNG());
        menuEl.querySelector('#menuExportPNG').addEventListener('click', () => handleExportPNG());
        menuEl.querySelector('#menuExportSVG').addEventListener('click', () => handleExportSVG());
        menuEl.querySelector('#menuExportAdvanced').addEventListener('click', () => ctx.openExportModal?.('image'));
        menuEl.querySelector('#menuShortcuts').addEventListener('click', () => ctx.openShortcutsModal?.());
        menuEl.querySelector('#about-button').addEventListener('click', () => aboutModal(appTitle));
    }

    // Persiste la session en cours avant déchargement ; la confirmation de sortie (modale, beforeunload hors localhost, Electron)
    // est gérée de manière centralisée par NavigationManager dans common/common.js pour éviter toute double boîte de dialogue.
    window.addEventListener('pagehide', persistSessionImmediate);
    window.addEventListener('beforeunload', persistSessionImmediate);

    return {
        hasSceneData,
        hasUnsavedChanges,
        markAsSaved,
        updateDocumentStatus,
        persistSession,
        persistSessionImmediate,
        restoreSession,
        setupNavbarMenu,
        setupElectronStartupImport,
        handleCopyPNG,
        handleExportPNG,
        handleExportSVG,
        handleSaveJSON,
        handleNewScene,
        handleClearScene,
        triggerLoadJSON,
        handleLoadError: notifyLoadError
    };
}
