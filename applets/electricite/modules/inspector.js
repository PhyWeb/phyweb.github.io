// Panneau de propriétés à droite (Inspecteur : Scène, Multi-sélection, Composant, Fil, Tension, Maille, Légende)
import { getCatalogItem, COMPONENT_COLOR_PRESETS } from '../catalog.js';
import { ELEC_SYMBOLS } from '../typography.js';
import { normalizeAngle } from '../geometry.js';

const COLOR_SWATCHES = [
    { label: 'Par défaut (thème)', color: '' },
    { label: 'Noir encre', color: '#0f172a' },
    { label: 'Rouge (intensité)', color: '#dc2626' },
    { label: 'Bleu (tension)', color: '#2563eb' },
    { label: 'Vert (maille)', color: '#15803d' },
    { label: 'Orange', color: '#ea580c' },
    { label: 'Violet', color: '#7c3aed' }
];

function renderColorSwatches(currentVal, dataAttr, disabled = false) {
    const dis = disabled ? 'disabled' : '';
    return `<div class="color-swatches">${COLOR_SWATCHES.map(pr => {
        const isSel = (currentVal || '') === pr.color;
        const bg = pr.color || 'linear-gradient(135deg, #0f172a 50%, #e2e8f0 50%)';
        return `<button type="button" class="color-swatch ${isSel ? 'is-selected' : ''}" ${dataAttr}="${pr.color}" style="background:${bg}" title="${pr.label}" ${dis}></button>`;
    }).join('')}</div>`;
}

function renderSymbolPalette(targetSelector, disabled = false) {
    const dis = disabled ? 'disabled' : '';
    return `
      <div class="symbol-palette" data-symbol-target="${targetSelector}">
        ${ELEC_SYMBOLS.slice(0, 14).map(s => `<button type="button" class="sym-btn" data-sym="${s.ch}" title="${s.title}" ${dis}>${s.ch}</button>`).join('')}
      </div>
      <div class="prop-hint">Indices/exposants : tapez <code>U_AB</code>, <code>R_1</code>, <code>10^-3</code></div>
    `;
}

function bindSymbolPalette(container, getInputEl) {
    container.querySelectorAll('.sym-btn').forEach(btn => {
        btn.addEventListener('mousedown', (e) => e.preventDefault());
        btn.addEventListener('click', () => {
            if (btn.disabled) return;
            const inp = getInputEl();
            if (!inp || inp.disabled) return;
            const start = inp.selectionStart ?? inp.value.length;
            const end = inp.selectionEnd ?? inp.value.length;
            const ch = btn.dataset.sym;
            inp.value = inp.value.slice(0, start) + ch + inp.value.slice(end);
            inp.focus();
            inp.setSelectionRange(start + ch.length, start + ch.length);
            inp.dispatchEvent(new Event('input', { bubbles: true }));
        });
    });
}

export function createInspectorController(ctx) {
    const { store, editor, dom, escHtml } = ctx;
    const { inspectorTitleEl, inspectorBodyEl, btnToggleSnap, btnToggleGrid } = dom;
    const inspectorPanelEl = document.getElementById('inspectorPanel');
    const btnToggleInspector = document.getElementById('btnToggleInspector');

    function toggleInspectorCollapsed() {
        if (!inspectorPanelEl) return;
        const collapsed = inspectorPanelEl.classList.toggle('is-collapsed');
        btnToggleInspector?.setAttribute('aria-expanded', String(!collapsed));
    }
    btnToggleInspector?.addEventListener('click', toggleInspectorCollapsed);

    function renderInspector() {
        const entries = store.getSelectedElements();
        if (entries.length === 0) {
            renderSceneInspector();
            return;
        }
        if (entries.length > 1) {
            renderMultiInspector(entries);
            return;
        }
        const { kind, el } = entries[0];
        if (kind === 'component') renderComponentInspector(el);
        else if (kind === 'wire') renderWireInspector(el);
        else if (kind === 'voltage') renderVoltageInspector(el);
        else if (kind === 'loop') renderLoopInspector(el);
        else if (kind === 'label') renderLabelInspector(el);
    }

    function renderSceneInspector() {
        const s = store.scene.settings;
        inspectorTitleEl.innerHTML = '<i class="fas fa-sliders mr-1"></i> Schéma';
        inspectorBodyEl.innerHTML = `
          <div class="prop-section">
            <div class="prop-section-title">Rendu & Style</div>
            <div class="prop-row">
              <label for="selTheme">Couleurs</label>
              <select class="prop-select" id="selTheme">
                <option value="pedago" ${s.theme === 'pedago' ? 'selected' : ''}>Pédagogique (U bleu, I rouge)</option>
                <option value="bw" ${s.theme === 'bw' ? 'selected' : ''}>Noir & Blanc (DS / Bac)</option>
              </select>
            </div>
            <div class="prop-row">
              <label for="selStroke">Épaisseur trait</label>
              <select class="prop-select" id="selStroke">
                <option value="1.5" ${Number(s.strokeWidth) === 1.5 ? 'selected' : ''}>Fin (1,5 px)</option>
                <option value="2" ${Number(s.strokeWidth) === 2 ? 'selected' : ''}>Normal (2 px)</option>
                <option value="2.8" ${Number(s.strokeWidth) === 2.8 ? 'selected' : ''}>Épais (tableau / proj.)</option>
              </select>
            </div>
            <div class="prop-row">
              <label for="selFont">Typographie</label>
              <select class="prop-select" id="selFont">
                <option value="sans" ${s.fontStyle === 'sans' ? 'selected' : ''}>Sans-serif (épurée)</option>
                <option value="serif" ${s.fontStyle === 'serif' ? 'selected' : ''}>Serif (droite)</option>
                <option value="latex" ${s.fontStyle === 'latex' ? 'selected' : ''}>Serif italique (math)</option>
              </select>
            </div>
            <div class="prop-row">
              <label for="rngFontSize">Taille police</label>
              <div class="prop-range-wrap">
                <input type="range" id="rngFontSize" min="12" max="26" step="1" value="${Math.round(Number(s.fontSize) || 18)}">
                <span class="prop-val" id="valFontSize">${Math.round(Number(s.fontSize) || 18)} px</span>
              </div>
            </div>
            <div class="prop-row">
              <label for="selCrossings">Croisements</label>
              <select class="prop-select" id="selCrossings">
                <option value="none" ${s.wireCrossings === 'none' ? 'selected' : ''}>Directs (norme CEI)</option>
                <option value="bridge" ${s.wireCrossings === 'bridge' ? 'selected' : ''}>Avec pont de saut</option>
              </select>
            </div>
          </div>

          <div class="prop-section">
            <div class="prop-section-title">Conventions symboles</div>
            <div class="prop-row">
              <label for="selResStyle">Résistor</label>
              <select class="prop-select" id="selResStyle">
                <option value="iec" ${s.resistorStyle === 'iec' ? 'selected' : ''}>Rectangle (CEI)</option>
                <option value="zigzag" ${s.resistorStyle === 'zigzag' ? 'selected' : ''}>Zigzag (ANSI)</option>
              </select>
            </div>
            <div class="prop-row">
              <label for="selIndStyle">Bobine</label>
              <select class="prop-select" id="selIndStyle">
                <option value="loops" ${s.inductorStyle === 'loops' ? 'selected' : ''}>Boucles</option>
                <option value="iec" ${s.inductorStyle === 'iec' ? 'selected' : ''}>Rectangle plein (CEI)</option>
              </select>
            </div>
            <div class="prop-row">
              <label for="selAliStyle">ALI / AO</label>
              <select class="prop-select" id="selAliStyle">
                <option value="triangle" ${s.aliStyle === 'triangle' ? 'selected' : ''}>Triangle</option>
                <option value="european" ${s.aliStyle === 'european' ? 'selected' : ''}>Rectangle CEI (∞)</option>
              </select>
            </div>
          </div>

          <div class="prop-section">
            <div class="prop-section-title">Tracé & Grille</div>
            <div class="prop-row">
              <label for="selWireMode">Routage des fils</label>
              <select class="prop-select" id="selWireMode">
                <option value="ortho" ${editor.wireMode === 'ortho' ? 'selected' : ''}>Orthogonal (90°)</option>
                <option value="diag45" ${editor.wireMode === 'diag45' ? 'selected' : ''}>Octogonal (45° / 90°)</option>
                <option value="straight" ${editor.wireMode === 'straight' ? 'selected' : ''}>Ligne directe libre</option>
              </select>
            </div>
            <div class="prop-row">
              <label for="chkSnap">Aimantation grille</label>
              <input type="checkbox" id="chkSnap" ${editor.snapEnabled ? 'checked' : ''}>
            </div>
            <div class="prop-row">
              <label for="chkGrid">Afficher la grille</label>
              <input type="checkbox" id="chkGrid" ${editor.showGrid ? 'checked' : ''}>
            </div>
            <div class="prop-row">
              <label for="chkTransparent">Fond transparent (export)</label>
              <input type="checkbox" id="chkTransparent" ${editor.transparentExport ? 'checked' : ''}>
            </div>
          </div>

          <div class="prop-section">
            <div class="prop-section-title">Raccourcis utiles</div>
            <div class="shortcuts-list">
              <div><kbd>V</kbd> Sélect · <kbd>W</kbd> Fil · <kbd>U</kbd> Tension · <kbd>C</kbd> Courant · <kbd>O</kbd> Maille · <kbd>L</kbd> Texte</div>
              <div><kbd>R</kbd> Pivoter ±90° · <kbd>E</kbd> Pivoter ±45° (pont diodes) · <kbd>F</kbd> Symétrie</div>
              <div><kbd>Tab</kbd> Inverser coude du fil · <kbd>A</kbd> Mode fil 90°/45°/libre</div>
              <div><kbd>Ctrl+Z/Y</kbd> Annuler/Rétablir · <kbd>Suppr</kbd> Effacer</div>
            </div>
          </div>
        `;

        const bindSetting = (id, key, transform = v => v) => {
            inspectorBodyEl.querySelector(id)?.addEventListener('change', (ev) => {
                store.pushHistory();
                store.scene.settings[key] = transform(ev.target.value);
                ctx.renderScene();
                ctx.refreshDrawer?.();
            });
        };
        bindSetting('#selTheme', 'theme');
        bindSetting('#selStroke', 'strokeWidth', Number);
        bindSetting('#selFont', 'fontStyle');
        let fontSizeHist = false;
        inspectorBodyEl.querySelector('#rngFontSize')?.addEventListener('input', (ev) => {
            if (!fontSizeHist) {
                store.pushHistory();
                fontSizeHist = true;
            }
            const val = Number(ev.target.value);
            store.scene.settings.fontSize = val;
            const out = inspectorBodyEl.querySelector('#valFontSize');
            if (out) out.textContent = `${val} px`;
            ctx.renderScene();
        });
        inspectorBodyEl.querySelector('#rngFontSize')?.addEventListener('change', () => { fontSizeHist = false; });
        bindSetting('#selCrossings', 'wireCrossings');
        bindSetting('#selResStyle', 'resistorStyle');
        bindSetting('#selIndStyle', 'inductorStyle');
        bindSetting('#selAliStyle', 'aliStyle');

        inspectorBodyEl.querySelector('#selWireMode')?.addEventListener('change', (ev) => {
            ctx.setWireMode(ev.target.value);
        });
        inspectorBodyEl.querySelector('#chkSnap')?.addEventListener('change', (ev) => {
            editor.snapEnabled = ev.target.checked;
            btnToggleSnap?.classList.toggle('is-toggled', editor.snapEnabled);
        });
        inspectorBodyEl.querySelector('#chkGrid')?.addEventListener('change', (ev) => {
            editor.showGrid = ev.target.checked;
            btnToggleGrid?.classList.toggle('is-toggled', editor.showGrid);
            ctx.applyViewportTransform();
        });
        inspectorBodyEl.querySelector('#chkTransparent')?.addEventListener('change', (ev) => {
            editor.transparentExport = ev.target.checked;
        });
    }

    function renderMultiInspector(entries) {
        const allLocked = entries.every(e => Boolean(e.el.locked));
        const isSingleGroup = store.isSingleGroupSelected();
        const hasGrouped = store.hasGroupedSelection();
        const alignableCount = entries.filter(e => !e.el.locked && (e.kind === 'component' || e.kind === 'loop' || e.kind === 'label')).length;
        const alignDis = alignableCount < 2 ? 'disabled' : '';
        const distDis = alignableCount < 3 ? 'disabled' : '';
        inspectorTitleEl.innerHTML = `<i class="fas fa-object-group mr-1"></i> ${isSingleGroup ? 'Groupe' : 'Sélection'} (${entries.length})`;
        inspectorBodyEl.innerHTML = `
          <div class="prop-section">
            <div class="prop-section-title">Actions</div>
            <div class="btn-row">
              <button class="mini-btn" id="btnDupMulti"><i class="fas fa-clone"></i> Dupliquer</button>
              <button class="mini-btn ${allLocked ? 'is-warning' : ''}" id="btnLockMulti"><i class="fas ${allLocked ? 'fa-lock-open' : 'fa-lock'}"></i> ${allLocked ? 'Déverr.' : 'Verr.'}</button>
              <button class="mini-btn is-danger" id="btnDelMulti" ${allLocked ? 'disabled' : ''}><i class="fas fa-trash"></i></button>
            </div>
            <div class="btn-row">
              ${!isSingleGroup ? `<button class="mini-btn" id="btnGroupMulti"><i class="fas fa-object-group"></i> Grouper</button>` : ''}
              ${hasGrouped ? `<button class="mini-btn" id="btnUngroupMulti"><i class="fas fa-object-ungroup"></i> Dégrouper</button>` : ''}
            </div>
          </div>
          <div class="prop-section">
            <div class="prop-section-title">Alignement</div>
            <div class="btn-row">
              <button class="mini-btn" data-align="left" title="Aligner à gauche" ${alignDis}><i class="fas fa-align-left"></i></button>
              <button class="mini-btn" data-align="centerX" title="Centrer H" ${alignDis}><i class="fas fa-align-center"></i></button>
              <button class="mini-btn" data-align="right" title="Aligner à droite" ${alignDis}><i class="fas fa-align-right"></i></button>
            </div>
            <div class="btn-row">
              <button class="mini-btn" data-align="top" ${alignDis}>Haut</button>
              <button class="mini-btn" data-align="centerY" ${alignDis}>Milieu</button>
              <button class="mini-btn" data-align="bottom" ${alignDis}>Bas</button>
            </div>
            ${entries.length >= 3 ? `
            <div class="btn-row">
              <button class="mini-btn" data-distribute="horizontal" ${distDis}><i class="fas fa-arrows-left-right"></i> Espacer H</button>
              <button class="mini-btn" data-distribute="vertical" ${distDis}><i class="fas fa-arrows-up-down"></i> Espacer V</button>
            </div>` : ''}
          </div>
        `;
        inspectorBodyEl.querySelector('#btnDupMulti')?.addEventListener('click', () => { store.duplicateSelected(); ctx.renderScene(); renderInspector(); });
        inspectorBodyEl.querySelector('#btnLockMulti')?.addEventListener('click', () => { store.toggleLockSelected(); ctx.renderScene(); renderInspector(); });
        inspectorBodyEl.querySelector('#btnDelMulti')?.addEventListener('click', () => { store.deleteSelected(); ctx.renderScene(); renderInspector(); });
        inspectorBodyEl.querySelector('#btnGroupMulti')?.addEventListener('click', () => { if (store.groupSelected()) { ctx.renderScene(); renderInspector(); } });
        inspectorBodyEl.querySelector('#btnUngroupMulti')?.addEventListener('click', () => { if (store.ungroupSelected()) { ctx.renderScene(); renderInspector(); } });
        inspectorBodyEl.querySelectorAll('[data-align]').forEach(b => b.addEventListener('click', () => ctx.alignSelectedElements(b.dataset.align)));
        inspectorBodyEl.querySelectorAll('[data-distribute]').forEach(b => b.addEventListener('click', () => ctx.distributeSelectedElements(b.dataset.distribute)));
    }

    function renderComponentInspector(comp) {
        const def = getCatalogItem(comp.type);
        if (!def) return;
        const isLocked = Boolean(comp.locked);
        const dis = isLocked ? 'disabled' : '';
        inspectorTitleEl.innerHTML = `<i class="fas fa-bolt mr-1"></i> ${escHtml(def.name)}`;

        let specificHtml = '';
        const schema = def.propSchema || [];
        let hasTextField = false;
        if (schema.length > 0) {
            specificHtml = `<div class="prop-section"><div class="prop-section-title">Propriétés</div>`;
            for (const field of schema) {
                if (field.showIf && !field.showIf(comp.props || {})) continue;
                const val = comp.props?.[field.key];
                if (field.type === 'select') {
                    const opts = field.options.map(o => `<option value="${escHtml(o.value)}" ${String(val) === String(o.value) ? 'selected' : ''}>${escHtml(o.label)}</option>`).join('');
                    specificHtml += `<div class="prop-row"><label>${escHtml(field.label)}</label><select class="prop-select" data-prop="${field.key}" ${dis}>${opts}</select></div>`;
                } else if (field.type === 'toggle') {
                    specificHtml += `<div class="prop-row"><label>${escHtml(field.label)}</label><input type="checkbox" data-prop="${field.key}" ${val ? 'checked' : ''} ${dis}></div>`;
                } else if (field.type === 'text') {
                    hasTextField = true;
                    specificHtml += `<div class="prop-row"><label>${escHtml(field.label)}</label><input type="text" class="prop-input" style="max-width:128px" data-prop="${field.key}" value="${escHtml(val ?? '')}" placeholder="${escHtml(field.placeholder || '')}" ${dis}></div>`;
                }
            }
            if (hasTextField) {
                specificHtml += renderSymbolPalette('active-text', isLocked);
            }
            specificHtml += `</div>`;
        }

        const rot = normalizeAngle(comp.rotation ?? 0);
        inspectorBodyEl.innerHTML = `
          <div class="prop-section">
            <div class="btn-row">
              <button class="mini-btn" id="btnDupEl" title="Dupliquer (Ctrl+D)"><i class="fas fa-clone"></i> Dupliquer</button>
              <button class="mini-btn ${isLocked ? 'is-warning' : ''}" id="btnLockEl"><i class="fas ${isLocked ? 'fa-lock-open' : 'fa-lock'}"></i> ${isLocked ? 'Déverr.' : 'Verr.'}</button>
              <button class="mini-btn is-danger" id="btnDelEl" ${dis}><i class="fas fa-trash"></i></button>
            </div>
          </div>

          ${specificHtml}

          <div class="prop-section">
            <div class="prop-section-title">Orientation (90° & 45°)</div>
            <div class="btn-row">
              <button class="mini-btn" data-rot="-90" title="Pivoter −90° (Maj+R)" ${dis}>−90°</button>
              <button class="mini-btn" data-rot="-45" title="Pivoter −45° (Maj+E)" ${dis}>−45°</button>
              <button class="mini-btn" data-rot="0" title="Remettre à 0°" ${dis}>0°</button>
              <button class="mini-btn" data-rot="45" title="Pivoter +45° (E)" ${dis}>+45°</button>
              <button class="mini-btn" data-rot="90" title="Pivoter +90° (R)" ${dis}>+90°</button>
            </div>
            <div class="prop-row" style="margin-top:4px">
              <label>Angle actuel</label>
              <span class="prop-val">${rot}°</span>
            </div>
            <div class="btn-row">
              <button class="mini-btn ${comp.flipX ? 'is-active' : ''}" id="btnFlipX" title="Symétrie horizontale (F)" ${dis}><i class="fas fa-left-right"></i> Miroir H</button>
              <button class="mini-btn ${comp.flipY ? 'is-active' : ''}" id="btnFlipY" title="Symétrie verticale" ${dis}><i class="fas fa-up-down"></i> Miroir V</button>
            </div>
          </div>

          <div class="prop-section">
            <div class="prop-section-title">Couleur du symbole</div>
            ${renderColorSwatches(comp.color, 'data-comp-color', isLocked)}
          </div>
        `;

        let lastFocusedText = inspectorBodyEl.querySelector('input[type="text"][data-prop]');
        inspectorBodyEl.querySelectorAll('input[type="text"][data-prop]').forEach(inp => {
            inp.addEventListener('focus', () => { lastFocusedText = inp; });
        });
        bindSymbolPalette(inspectorBodyEl, () => lastFocusedText);

        inspectorBodyEl.querySelector('#btnDupEl')?.addEventListener('click', () => { store.duplicateSelected(); ctx.renderScene(); renderInspector(); });
        inspectorBodyEl.querySelector('#btnLockEl')?.addEventListener('click', () => { store.toggleLockSelected(); ctx.renderScene(); renderInspector(); });
        inspectorBodyEl.querySelector('#btnDelEl')?.addEventListener('click', () => { store.deleteSelected(); ctx.renderScene(); renderInspector(); });

        let historyForInput = null;
        inspectorBodyEl.querySelectorAll('[data-prop]').forEach(ctrl => {
            const key = ctrl.dataset.prop;
            if (ctrl.type === 'checkbox') {
                ctrl.addEventListener('change', () => {
                    if (comp.locked) return;
                    store.pushHistory();
                    comp.props[key] = ctrl.checked;
                    ctx.renderScene();
                    renderInspector();
                });
            } else if (ctrl.tagName === 'SELECT') {
                ctrl.addEventListener('change', () => {
                    if (comp.locked) return;
                    store.pushHistory();
                    comp.props[key] = ctrl.value;
                    ctx.renderScene();
                    renderInspector();
                });
            } else {
                ctrl.addEventListener('input', () => {
                    if (comp.locked) return;
                    if (historyForInput !== key) {
                        store.pushHistory();
                        historyForInput = key;
                    }
                    comp.props[key] = ctrl.value;
                    ctx.renderScene();
                });
                ctrl.addEventListener('blur', () => { historyForInput = null; });
            }
        });

        inspectorBodyEl.querySelectorAll('[data-rot]').forEach(btn => {
            btn.addEventListener('click', () => {
                if (comp.locked) return;
                const delta = Number(btn.dataset.rot);
                ctx.rotateSelectedBy(delta);
            });
        });

        inspectorBodyEl.querySelector('#btnFlipX')?.addEventListener('click', () => {
            if (comp.locked) return;
            ctx.flipSelected('x');
        });
        inspectorBodyEl.querySelector('#btnFlipY')?.addEventListener('click', () => {
            if (comp.locked) return;
            ctx.flipSelected('y');
        });
        inspectorBodyEl.querySelectorAll('[data-comp-color]').forEach(sw => {
            sw.addEventListener('click', () => {
                if (comp.locked) return;
                store.pushHistory();
                comp.color = sw.dataset.compColor;
                ctx.renderScene();
                renderInspector();
            });
        });
    }

    function renderWireInspector(wire) {
        const isLocked = Boolean(wire.locked);
        const dis = isLocked ? 'disabled' : '';
        const ca = wire.currentArrow || { enabled: false, label: 'I', reverse: false, side: 'top', pos: 0.5, color: '', electronMode: false };
        inspectorTitleEl.innerHTML = '<i class="fas fa-minus mr-1"></i> Fil électrique';
        inspectorBodyEl.innerHTML = `
          <div class="prop-section">
            <div class="btn-row">
              <button class="mini-btn" id="btnDupEl"><i class="fas fa-clone"></i> Dupliquer</button>
              <button class="mini-btn ${isLocked ? 'is-warning' : ''}" id="btnLockEl"><i class="fas ${isLocked ? 'fa-lock-open' : 'fa-lock'}"></i> ${isLocked ? 'Déverr.' : 'Verr.'}</button>
              <button class="mini-btn is-danger" id="btnDelEl" ${dis}><i class="fas fa-trash"></i></button>
            </div>
          </div>

          <div class="prop-section">
            <div class="prop-section-title">Flèche d'intensité / Courant</div>
            <div class="prop-row">
              <label for="chkCurEnabled">Afficher sur ce fil</label>
              <input type="checkbox" id="chkCurEnabled" ${ca.enabled ? 'checked' : ''} ${dis}>
            </div>
            ${ca.enabled ? `
            <div class="prop-row">
              <label for="inpCurLabel">Nom</label>
              <input type="text" class="prop-input" id="inpCurLabel" style="max-width:128px" value="${escHtml(ca.label ?? 'I')}" placeholder="I, i_1, i(t)…" ${dis}>
            </div>
            <div class="prop-row">
              <label for="chkCurElectron">Sens des électrons (e⁻)</label>
              <input type="checkbox" id="chkCurElectron" ${ca.electronMode ? 'checked' : ''} ${dis}>
            </div>
            <div class="btn-row">
              <button class="mini-btn" id="btnCurReverse" ${dis}><i class="fas fa-arrows-left-right"></i> Inverser sens</button>
              <button class="mini-btn" id="btnCurSide" ${dis}><i class="fas fa-up-down"></i> Côté texte</button>
            </div>
            <div class="prop-row">
              <label for="rngCurPos">Position</label>
              <div class="prop-range-wrap">
                <input type="range" id="rngCurPos" min="20" max="80" step="5" value="${Math.round((ca.pos ?? 0.5) * 100)}" ${dis}>
                <span class="prop-val">${Math.round((ca.pos ?? 0.5) * 100)}%</span>
              </div>
            </div>
            ${renderColorSwatches(ca.color, 'data-cur-color', isLocked)}
            ` : ''}
          </div>

          <div class="prop-section">
            <div class="prop-section-title">Style du fil</div>
            <div class="prop-row">
              <label for="chkWireDashed">Pointillés</label>
              <input type="checkbox" id="chkWireDashed" ${wire.dashed ? 'checked' : ''} ${dis}>
            </div>
            ${renderColorSwatches(wire.color, 'data-wire-color', isLocked)}
          </div>
        `;

        inspectorBodyEl.querySelector('#btnDupEl')?.addEventListener('click', () => { store.duplicateSelected(); ctx.renderScene(); renderInspector(); });
        inspectorBodyEl.querySelector('#btnLockEl')?.addEventListener('click', () => { store.toggleLockSelected(); ctx.renderScene(); renderInspector(); });
        inspectorBodyEl.querySelector('#btnDelEl')?.addEventListener('click', () => { store.deleteSelected(); ctx.renderScene(); renderInspector(); });

        inspectorBodyEl.querySelector('#chkCurEnabled')?.addEventListener('change', (ev) => {
            if (wire.locked) return;
            store.pushHistory();
            if (!wire.currentArrow) wire.currentArrow = { enabled: false, label: 'I', reverse: false, side: 'top', pos: 0.5, color: '', electronMode: false };
            wire.currentArrow.enabled = ev.target.checked;
            ctx.renderScene();
            renderInspector();
        });
        let labelHist = false;
        inspectorBodyEl.querySelector('#inpCurLabel')?.addEventListener('input', (ev) => {
            if (wire.locked) return;
            if (!labelHist) { store.pushHistory(); labelHist = true; }
            wire.currentArrow.label = ev.target.value;
            ctx.renderScene();
        });
        inspectorBodyEl.querySelector('#chkCurElectron')?.addEventListener('change', (ev) => {
            if (wire.locked) return;
            store.pushHistory();
            wire.currentArrow.electronMode = ev.target.checked;
            if (ev.target.checked && (wire.currentArrow.label === 'I' || wire.currentArrow.label === 'i')) {
                wire.currentArrow.label = 'e^-';
            } else if (!ev.target.checked && wire.currentArrow.label === 'e^-') {
                wire.currentArrow.label = 'I';
            }
            ctx.renderScene();
            renderInspector();
        });
        inspectorBodyEl.querySelector('#btnCurReverse')?.addEventListener('click', () => {
            if (wire.locked) return;
            store.pushHistory();
            wire.currentArrow.reverse = !wire.currentArrow.reverse;
            ctx.renderScene();
        });
        inspectorBodyEl.querySelector('#btnCurSide')?.addEventListener('click', () => {
            if (wire.locked) return;
            store.pushHistory();
            wire.currentArrow.side = wire.currentArrow.side === 'bottom' ? 'top' : 'bottom';
            ctx.renderScene();
        });
        let posHist = false;
        inspectorBodyEl.querySelector('#rngCurPos')?.addEventListener('input', (ev) => {
            if (wire.locked) return;
            if (!posHist) { store.pushHistory(); posHist = true; }
            wire.currentArrow.pos = Number(ev.target.value) / 100;
            ev.target.nextElementSibling.textContent = `${ev.target.value}%`;
            ctx.renderScene();
        });
        inspectorBodyEl.querySelector('#rngCurPos')?.addEventListener('change', () => { posHist = false; });

        inspectorBodyEl.querySelectorAll('[data-cur-color]').forEach(sw => {
            sw.addEventListener('click', () => {
                if (wire.locked) return;
                store.pushHistory();
                wire.currentArrow.color = sw.dataset.curColor;
                ctx.renderScene();
                renderInspector();
            });
        });
        inspectorBodyEl.querySelector('#chkWireDashed')?.addEventListener('change', (ev) => {
            if (wire.locked) return;
            store.pushHistory();
            wire.dashed = ev.target.checked;
            ctx.renderScene();
        });
        inspectorBodyEl.querySelectorAll('[data-wire-color]').forEach(sw => {
            sw.addEventListener('click', () => {
                if (wire.locked) return;
                store.pushHistory();
                wire.color = sw.dataset.wireColor;
                ctx.renderScene();
                renderInspector();
            });
        });
    }

    function renderVoltageInspector(v) {
        const isLocked = Boolean(v.locked);
        const dis = isLocked ? 'disabled' : '';
        inspectorTitleEl.innerHTML = '<i class="fas fa-arrow-up-long mr-1"></i> Flèche de tension';
        inspectorBodyEl.innerHTML = `
          <div class="prop-section">
            <div class="btn-row">
              <button class="mini-btn" id="btnDupEl"><i class="fas fa-clone"></i> Dupliquer</button>
              <button class="mini-btn ${isLocked ? 'is-warning' : ''}" id="btnLockEl"><i class="fas ${isLocked ? 'fa-lock-open' : 'fa-lock'}"></i> ${isLocked ? 'Déverr.' : 'Verr.'}</button>
              <button class="mini-btn is-danger" id="btnDelEl" ${dis}><i class="fas fa-trash"></i></button>
            </div>
          </div>
          <div class="prop-section">
            <div class="prop-section-title">Propriétés de la tension</div>
            <div class="prop-row">
              <label for="inpVLabel">Nom</label>
              <input type="text" class="prop-input" id="inpVLabel" style="max-width:128px" value="${escHtml(v.label ?? '')}" placeholder="U_AB, u_s(t)…" ${dis}>
            </div>
            ${renderSymbolPalette('#inpVLabel', isLocked)}
            <div class="btn-row" style="margin-top:6px">
              <button class="mini-btn" id="btnVSwap" ${dis}><i class="fas fa-arrows-up-down"></i> Inverser flèche</button>
              <button class="mini-btn" id="btnVSide" ${dis}><i class="fas fa-left-right"></i> Côté nom</button>
            </div>
            <div class="prop-row">
              <label for="rngVCurve">Courbure</label>
              <div class="prop-range-wrap">
                <input type="range" id="rngVCurve" min="-50" max="50" step="5" value="${Math.round(v.curve || 0)}" ${dis}>
                <span class="prop-val">${Math.round(v.curve || 0)}</span>
              </div>
            </div>
            ${renderColorSwatches(v.color, 'data-v-color', isLocked)}
          </div>
        `;
        bindSymbolPalette(inspectorBodyEl, () => inspectorBodyEl.querySelector('#inpVLabel'));
        inspectorBodyEl.querySelector('#btnDupEl')?.addEventListener('click', () => { store.duplicateSelected(); ctx.renderScene(); renderInspector(); });
        inspectorBodyEl.querySelector('#btnLockEl')?.addEventListener('click', () => { store.toggleLockSelected(); ctx.renderScene(); renderInspector(); });
        inspectorBodyEl.querySelector('#btnDelEl')?.addEventListener('click', () => { store.deleteSelected(); ctx.renderScene(); renderInspector(); });

        let lHist = false;
        inspectorBodyEl.querySelector('#inpVLabel')?.addEventListener('input', (ev) => {
            if (v.locked) return;
            if (!lHist) { store.pushHistory(); lHist = true; }
            v.label = ev.target.value;
            ctx.renderScene();
        });
        inspectorBodyEl.querySelector('#btnVSwap')?.addEventListener('click', () => {
            if (v.locked) return;
            store.pushHistory();
            const tx = v.x1, ty = v.y1;
            v.x1 = v.x2; v.y1 = v.y2;
            v.x2 = tx; v.y2 = ty;
            v.curve = -(v.curve || 0);
            ctx.renderScene();
        });
        inspectorBodyEl.querySelector('#btnVSide')?.addEventListener('click', () => {
            if (v.locked) return;
            store.pushHistory();
            v.labelSide = v.labelSide === 'left' ? 'right' : 'left';
            ctx.renderScene();
        });
        let cHist = false;
        inspectorBodyEl.querySelector('#rngVCurve')?.addEventListener('input', (ev) => {
            if (v.locked) return;
            if (!cHist) { store.pushHistory(); cHist = true; }
            v.curve = Number(ev.target.value);
            ev.target.nextElementSibling.textContent = ev.target.value;
            ctx.renderScene();
        });
        inspectorBodyEl.querySelector('#rngVCurve')?.addEventListener('change', () => { cHist = false; });
        inspectorBodyEl.querySelectorAll('[data-v-color]').forEach(sw => {
            sw.addEventListener('click', () => {
                if (v.locked) return;
                store.pushHistory();
                v.color = sw.dataset.vColor;
                ctx.renderScene();
                renderInspector();
            });
        });
    }

    function renderLoopInspector(loop) {
        const isLocked = Boolean(loop.locked);
        const dis = isLocked ? 'disabled' : '';
        inspectorTitleEl.innerHTML = '<i class="fas fa-rotate-right mr-1"></i> Flèche de maille';
        inspectorBodyEl.innerHTML = `
          <div class="prop-section">
            <div class="btn-row">
              <button class="mini-btn" id="btnDupEl"><i class="fas fa-clone"></i> Dupliquer</button>
              <button class="mini-btn ${isLocked ? 'is-warning' : ''}" id="btnLockEl"><i class="fas ${isLocked ? 'fa-lock-open' : 'fa-lock'}"></i> ${isLocked ? 'Déverr.' : 'Verr.'}</button>
              <button class="mini-btn is-danger" id="btnDelEl" ${dis}><i class="fas fa-trash"></i></button>
            </div>
          </div>
          <div class="prop-section">
            <div class="prop-section-title">Maille</div>
            <div class="prop-row">
              <label for="inpLoopLbl">Étiquette</label>
              <input type="text" class="prop-input" id="inpLoopLbl" style="max-width:128px" value="${escHtml(loop.label ?? '+')}" placeholder="+, M_1, (I)…" ${dis}>
            </div>
            <div class="btn-row">
              <button class="mini-btn" id="btnLoopDir" ${dis}><i class="fas ${loop.clockwise !== false ? 'fa-rotate-right' : 'fa-rotate-left'}"></i> ${loop.clockwise !== false ? 'Sens horaire' : 'Sens anti-horaire'}</button>
            </div>
            <div class="prop-row">
              <label for="rngLoopR">Rayon</label>
              <div class="prop-range-wrap">
                <input type="range" id="rngLoopR" min="14" max="54" step="2" value="${Math.round(loop.radius || 22)}" ${dis}>
                <span class="prop-val">${Math.round(loop.radius || 22)} px</span>
              </div>
            </div>
            ${renderColorSwatches(loop.color, 'data-loop-color', isLocked)}
          </div>
        `;
        inspectorBodyEl.querySelector('#btnDupEl')?.addEventListener('click', () => { store.duplicateSelected(); ctx.renderScene(); renderInspector(); });
        inspectorBodyEl.querySelector('#btnLockEl')?.addEventListener('click', () => { store.toggleLockSelected(); ctx.renderScene(); renderInspector(); });
        inspectorBodyEl.querySelector('#btnDelEl')?.addEventListener('click', () => { store.deleteSelected(); ctx.renderScene(); renderInspector(); });

        let lHist = false;
        inspectorBodyEl.querySelector('#inpLoopLbl')?.addEventListener('input', (ev) => {
            if (loop.locked) return;
            if (!lHist) { store.pushHistory(); lHist = true; }
            loop.label = ev.target.value;
            ctx.renderScene();
        });
        inspectorBodyEl.querySelector('#btnLoopDir')?.addEventListener('click', () => {
            if (loop.locked) return;
            store.pushHistory();
            loop.clockwise = loop.clockwise === false;
            ctx.renderScene();
            renderInspector();
        });
        let rHist = false;
        inspectorBodyEl.querySelector('#rngLoopR')?.addEventListener('input', (ev) => {
            if (loop.locked) return;
            if (!rHist) { store.pushHistory(); rHist = true; }
            loop.radius = Number(ev.target.value);
            ev.target.nextElementSibling.textContent = `${ev.target.value} px`;
            ctx.renderScene();
        });
        inspectorBodyEl.querySelector('#rngLoopR')?.addEventListener('change', () => { rHist = false; });
        inspectorBodyEl.querySelectorAll('[data-loop-color]').forEach(sw => {
            sw.addEventListener('click', () => {
                if (loop.locked) return;
                store.pushHistory();
                loop.color = sw.dataset.loopColor;
                ctx.renderScene();
                renderInspector();
            });
        });
    }

    function renderLabelInspector(lbl) {
        const isLocked = Boolean(lbl.locked);
        const dis = isLocked ? 'disabled' : '';
        inspectorTitleEl.innerHTML = '<i class="fas fa-font mr-1"></i> Légende';
        inspectorBodyEl.innerHTML = `
          <div class="prop-section">
            <div class="btn-row">
              <button class="mini-btn" id="btnDupEl"><i class="fas fa-clone"></i> Dupliquer</button>
              <button class="mini-btn ${isLocked ? 'is-warning' : ''}" id="btnLockEl"><i class="fas ${isLocked ? 'fa-lock-open' : 'fa-lock'}"></i> ${isLocked ? 'Déverr.' : 'Verr.'}</button>
              <button class="mini-btn is-danger" id="btnDelEl" ${dis}><i class="fas fa-trash"></i></button>
            </div>
          </div>
          <div class="prop-section">
            <div class="prop-section-title">Texte</div>
            <textarea class="prop-textarea" id="txtLabel" rows="2" ${dis}>${escHtml(lbl.text || '')}</textarea>
            ${renderSymbolPalette('#txtLabel', isLocked)}
            <div class="prop-row" style="margin-top:6px">
              <label for="rngLblSize">Taille</label>
              <div class="prop-range-wrap">
                <input type="range" id="rngLblSize" min="11" max="32" step="1" value="${lbl.fontSize || 16}" ${dis}>
                <span class="prop-val">${lbl.fontSize || 16} px</span>
              </div>
            </div>
            <div class="btn-row">
              <button class="mini-btn ${lbl.bold ? 'is-active' : ''}" id="btnLblBold" ${dis}><b>G</b></button>
              <button class="mini-btn ${lbl.italic ? 'is-active' : ''}" id="btnLblItalic" ${dis}><i>I</i></button>
              <button class="mini-btn ${lbl.align === 'left' ? 'is-active' : ''}" data-lbl-align="left" ${dis}><i class="fas fa-align-left"></i></button>
              <button class="mini-btn ${lbl.align === 'center' ? 'is-active' : ''}" data-lbl-align="center" ${dis}><i class="fas fa-align-center"></i></button>
              <button class="mini-btn ${lbl.align === 'right' ? 'is-active' : ''}" data-lbl-align="right" ${dis}><i class="fas fa-align-right"></i></button>
            </div>
            <div class="prop-row">
              <label for="chkLblLeader">Flèche de rappel</label>
              <input type="checkbox" id="chkLblLeader" ${lbl.showLeader ? 'checked' : ''} ${dis}>
            </div>
            <div class="prop-row">
              <label for="chkLblBorder">Cadre</label>
              <input type="checkbox" id="chkLblBorder" ${lbl.borderEnabled ? 'checked' : ''} ${dis}>
            </div>
            <div class="prop-row">
              <label for="chkLblBg">Fond blanc</label>
              <input type="checkbox" id="chkLblBg" ${lbl.bgEnabled ? 'checked' : ''} ${dis}>
            </div>
            ${renderColorSwatches(lbl.color, 'data-lbl-color', isLocked)}
          </div>
        `;
        bindSymbolPalette(inspectorBodyEl, () => inspectorBodyEl.querySelector('#txtLabel'));
        inspectorBodyEl.querySelector('#btnDupEl')?.addEventListener('click', () => { store.duplicateSelected(); ctx.renderScene(); renderInspector(); });
        inspectorBodyEl.querySelector('#btnLockEl')?.addEventListener('click', () => { store.toggleLockSelected(); ctx.renderScene(); renderInspector(); });
        inspectorBodyEl.querySelector('#btnDelEl')?.addEventListener('click', () => { store.deleteSelected(); ctx.renderScene(); renderInspector(); });

        let tHist = false;
        inspectorBodyEl.querySelector('#txtLabel')?.addEventListener('input', (ev) => {
            if (lbl.locked) return;
            if (!tHist) { store.pushHistory(); tHist = true; }
            lbl.text = ev.target.value;
            ctx.renderScene();
        });
        let sHist = false;
        inspectorBodyEl.querySelector('#rngLblSize')?.addEventListener('input', (ev) => {
            if (lbl.locked) return;
            if (!sHist) { store.pushHistory(); sHist = true; }
            lbl.fontSize = Number(ev.target.value);
            ev.target.nextElementSibling.textContent = `${ev.target.value} px`;
            ctx.renderScene();
        });
        inspectorBodyEl.querySelector('#rngLblSize')?.addEventListener('change', () => { sHist = false; });
        inspectorBodyEl.querySelector('#btnLblBold')?.addEventListener('click', () => { if (lbl.locked) return; store.pushHistory(); lbl.bold = !lbl.bold; ctx.renderScene(); renderInspector(); });
        inspectorBodyEl.querySelector('#btnLblItalic')?.addEventListener('click', () => { if (lbl.locked) return; store.pushHistory(); lbl.italic = !lbl.italic; ctx.renderScene(); renderInspector(); });
        inspectorBodyEl.querySelectorAll('[data-lbl-align]').forEach(b => {
            b.addEventListener('click', () => { if (lbl.locked) return; store.pushHistory(); lbl.align = b.dataset.lblAlign; ctx.renderScene(); renderInspector(); });
        });
        inspectorBodyEl.querySelector('#chkLblLeader')?.addEventListener('change', (ev) => { if (lbl.locked) return; store.pushHistory(); lbl.showLeader = ev.target.checked; ctx.renderScene(); renderInspector(); });
        inspectorBodyEl.querySelector('#chkLblBorder')?.addEventListener('change', (ev) => { if (lbl.locked) return; store.pushHistory(); lbl.borderEnabled = ev.target.checked; ctx.renderScene(); });
        inspectorBodyEl.querySelector('#chkLblBg')?.addEventListener('change', (ev) => { if (lbl.locked) return; store.pushHistory(); lbl.bgEnabled = ev.target.checked; ctx.renderScene(); });
        inspectorBodyEl.querySelectorAll('[data-lbl-color]').forEach(sw => {
            sw.addEventListener('click', () => { if (lbl.locked) return; store.pushHistory(); lbl.color = sw.dataset.lblColor; ctx.renderScene(); renderInspector(); });
        });
    }

    return {
        renderInspector,
        toggleInspectorCollapsed
    };
}
