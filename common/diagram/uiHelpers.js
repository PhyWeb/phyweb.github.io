// Helpers UI partagés entre les éditeurs de schémas PhyWeb (zone glisser-supprimer, inspecteur, palette de symboles)

/**
 * Gère la zone « Glisser ici pour supprimer » (tiroir inférieur s'il est visible, pilule flottante sinon).
 */
export function createDeleteZoneHelper({
    stageEl,
    drawerEl,
    stageDeleteZoneEl,
    stageDeleteZoneTextEl
}) {
    function isDrawerHidden() {
        return Boolean(drawerEl && drawerEl.classList.contains('is-hidden'));
    }

    function isOverDeleteZone(clientX, clientY) {
        if (!isDrawerHidden() && drawerEl) {
            const r = drawerEl.getBoundingClientRect();
            return r.height > 0 && clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
        }
        if (!stageDeleteZoneEl || !stageEl?.classList.contains('is-show-delete-pill')) return false;
        const r = stageDeleteZoneEl.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return false;
        const pad = 12;
        const stageBottom = stageEl.getBoundingClientRect().bottom;
        return (
            clientX >= r.left - pad &&
            clientX <= r.right + pad &&
            clientY >= r.top - pad &&
            clientY <= Math.max(r.bottom + pad, stageBottom)
        );
    }

    function updateDeleteZoneFeedback(clientX, clientY) {
        if (isDrawerHidden()) {
            drawerEl?.classList.remove('is-drop-delete');
            stageEl?.classList.add('is-show-delete-pill');
            const over = isOverDeleteZone(clientX, clientY);
            stageDeleteZoneEl?.classList.toggle('is-hot', over);
            if (stageDeleteZoneTextEl) {
                stageDeleteZoneTextEl.textContent = over
                    ? 'Relâcher ici pour supprimer'
                    : 'Glisser ici pour supprimer';
            }
            return over;
        }
        stageEl?.classList.remove('is-show-delete-pill');
        stageDeleteZoneEl?.classList.remove('is-hot');
        const over = isOverDeleteZone(clientX, clientY);
        drawerEl?.classList.toggle('is-drop-delete', over);
        return over;
    }

    function clearDeleteZoneFeedback() {
        drawerEl?.classList.remove('is-drop-delete');
        stageEl?.classList.remove('is-show-delete-pill');
        stageDeleteZoneEl?.classList.remove('is-hot');
        if (stageDeleteZoneTextEl) {
            stageDeleteZoneTextEl.textContent = 'Glisser ici pour supprimer';
        }
    }

    return {
        isDrawerHidden,
        isOverDeleteZone,
        updateDeleteZoneFeedback,
        clearDeleteZoneFeedback
    };
}

/**
 * Câble le bouton de repli du panneau Inspecteur.
 */
export function bindInspectorCollapse(
    inspectorPanelEl = document.getElementById('inspectorPanel'),
    btnToggleInspector = document.getElementById('btnToggleInspector')
) {
    function toggleInspectorCollapsed() {
        if (!inspectorPanelEl) return;
        const collapsed = inspectorPanelEl.classList.toggle('is-collapsed');
        btnToggleInspector?.setAttribute('aria-expanded', String(!collapsed));
    }
    btnToggleInspector?.addEventListener('click', toggleInspectorCollapsed);
    return toggleInspectorCollapsed;
}

/**
 * Câble une palette de boutons d'insertion de caractères spéciaux (indices, symboles grecs, unités)
 * au curseur d'un champ texte/textarea sans perdre le focus.
 */
export function bindSymbolPalette(container, getInputEl, options = {}) {
    const {
        buttonSelector = '.sym-btn',
        dataKey = 'sym',
        onInsert = null
    } = options;
    container.querySelectorAll(buttonSelector).forEach(btn => {
        btn.addEventListener('mousedown', (e) => e.preventDefault());
        btn.addEventListener('click', () => {
            if (btn.disabled) return;
            const inp = getInputEl();
            if (!inp || inp.disabled) return;
            const start = inp.selectionStart ?? inp.value.length;
            const end = inp.selectionEnd ?? inp.value.length;
            const ch = btn.dataset[dataKey] || '';
            if (typeof onInsert === 'function') {
                onInsert(inp, ch, start, end);
            } else {
                inp.value = inp.value.slice(0, start) + ch + inp.value.slice(end);
                inp.focus();
                inp.setSelectionRange(start + ch.length, start + ch.length);
                inp.dispatchEvent(new Event('input', { bubbles: true }));
            }
        });
    });
}

/**
 * Construit le HTML commun des actions & alignements pour une sélection multiple dans l'inspecteur.
 */
export function renderMultiSelectionHTML({
    allLocked,
    isSingleGroup,
    hasGrouped,
    summaryHtml = '',
    showGroupHint = false,
    showAlignSection = true,
    alignDisabled = false,
    showDistribute = false,
    distributeDisabled = false,
    extraHtml = ''
}) {
    const alignDis = alignDisabled ? 'disabled' : '';
    const distDis = distributeDisabled ? 'disabled' : '';
    return `
      <div class="prop-section">
        <div class="prop-section-title">${isSingleGroup ? 'Groupe' : 'Actions'}</div>
        ${summaryHtml}
        <div class="btn-row">
          <button class="mini-btn" id="btnDupMulti" title="Dupliquer la sélection (Ctrl+D)"><i class="fas fa-clone"></i> Dupliquer</button>
          <button class="mini-btn ${allLocked ? 'is-warning' : ''}" id="btnLockMulti" title="${allLocked ? 'Déverrouiller (Ctrl+Maj+L)' : 'Verrouiller (Ctrl+Maj+L)'}"><i class="fas ${allLocked ? 'fa-lock-open' : 'fa-lock'}"></i> ${allLocked ? 'Déverr.' : 'Verr.'}</button>
          <button class="mini-btn is-danger" id="btnDelMulti" title="Supprimer la sélection (Suppr)" ${allLocked ? 'disabled' : ''}><i class="fas fa-trash"></i></button>
        </div>
        <div class="btn-row">
          ${!isSingleGroup ? '<button class="mini-btn" id="btnGroupMulti" title="Grouper la sélection (Ctrl+G)"><i class="fas fa-object-group"></i> Grouper</button>' : ''}
          ${hasGrouped ? '<button class="mini-btn" id="btnUngroupMulti" title="Dégrouper (Ctrl+Maj+G)"><i class="fas fa-object-ungroup"></i> Dégrouper</button>' : ''}
        </div>
        ${showGroupHint && isSingleGroup ? '<div style="font-size:0.72rem; color:var(--schemas-muted)">Astuce : <kbd>Alt+clic</kbd> sélectionne un élément isolé du groupe.</div>' : ''}
      </div>
      ${showAlignSection ? `
      <div class="prop-section">
        <div class="prop-section-title">Alignement</div>
        <div class="btn-row">
          <button class="mini-btn" data-align="left" title="Aligner à gauche" ${alignDis}><i class="fas fa-align-left"></i></button>
          <button class="mini-btn" data-align="centerX" title="Centrer horizontalement" ${alignDis}><i class="fas fa-align-center"></i></button>
          <button class="mini-btn" data-align="right" title="Aligner à droite" ${alignDis}><i class="fas fa-align-right"></i></button>
        </div>
        <div class="btn-row">
          <button class="mini-btn" data-align="top" title="Aligner en haut" ${alignDis}>Haut</button>
          <button class="mini-btn" data-align="centerY" title="Centrer verticalement" ${alignDis}>Milieu</button>
          <button class="mini-btn" data-align="bottom" title="Aligner en bas" ${alignDis}>Bas</button>
        </div>
        ${showDistribute ? `
        <div class="btn-row" style="margin-top:2px">
          <button class="mini-btn" data-distribute="horizontal" title="Espacer régulièrement horizontalement" ${distDis}><i class="fas fa-arrows-left-right"></i> Espacer H</button>
          <button class="mini-btn" data-distribute="vertical" title="Espacer régulièrement verticalement" ${distDis}><i class="fas fa-arrows-up-down"></i> Espacer V</button>
        </div>` : ''}
      </div>` : ''}
      ${extraHtml}
    `;
}

/**
 * Câble les événements standards des boutons multi-sélection générés par `renderMultiSelectionHTML`.
 */
export function bindMultiSelectionControls(container, { store, ctx, renderInspector }) {
    container.querySelector('#btnDupMulti')?.addEventListener('click', () => {
        store.duplicateSelected();
        ctx.renderScene();
        renderInspector();
    });
    container.querySelector('#btnLockMulti')?.addEventListener('click', () => {
        store.toggleLockSelected();
        ctx.renderScene();
        renderInspector();
    });
    container.querySelector('#btnDelMulti')?.addEventListener('click', () => {
        store.deleteSelected();
        ctx.renderScene();
        renderInspector();
    });
    container.querySelector('#btnGroupMulti')?.addEventListener('click', () => {
        if (store.groupSelected()) {
            ctx.renderScene();
            renderInspector();
        }
    });
    container.querySelector('#btnUngroupMulti')?.addEventListener('click', () => {
        if (store.ungroupSelected()) {
            ctx.renderScene();
            renderInspector();
        }
    });
    container.querySelectorAll('[data-align]').forEach(btn => {
        btn.addEventListener('click', () => ctx.alignSelectedElements(btn.dataset.align));
    });
    container.querySelectorAll('[data-distribute]').forEach(btn => {
        btn.addEventListener('click', () => ctx.distributeSelectedElements(btn.dataset.distribute));
    });
}

/**
 * Génère la rangée de boutons standards (Dupliquer / Verrouiller / Supprimer) d'un élément sélectionné.
 */
export function renderSingleSelectionActionsHTML(isLocked) {
    return `
        <button class="mini-btn" id="btnDupEl" title="Dupliquer (Ctrl+D)"><i class="fas fa-clone"></i> Dupliquer</button>
        <button class="mini-btn ${isLocked ? 'is-warning' : ''}" id="btnLockEl" title="${isLocked ? 'Déverrouiller (Ctrl+Maj+L)' : 'Verrouiller (Ctrl+Maj+L)'}"><i class="fas ${isLocked ? 'fa-lock-open' : 'fa-lock'}"></i> ${isLocked ? 'Déverr.' : 'Verr.'}</button>
        <button class="mini-btn is-danger" id="btnDelEl" title="Supprimer (Suppr)" ${isLocked ? 'disabled' : ''}><i class="fas fa-trash"></i></button>
    `;
}

/**
 * Câble les événements standards des boutons générés par `renderSingleSelectionActionsHTML`.
 */
export function bindSingleSelectionActions(container, { store, ctx, renderInspector }) {
    container.querySelector('#btnDupEl')?.addEventListener('click', () => {
        store.duplicateSelected();
        ctx.renderScene();
        renderInspector();
    });
    container.querySelector('#btnLockEl')?.addEventListener('click', () => {
        store.toggleLockSelected();
        ctx.renderScene();
        renderInspector();
    });
    container.querySelector('#btnDelEl')?.addEventListener('click', () => {
        store.deleteSelected();
        ctx.renderScene();
        renderInspector();
    });
}
