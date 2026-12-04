export const TEXT_ANNOTATION_COLORS = Object.freeze([
  { value: '#1f2937', label: 'Noir' },
  { value: '#dc2626', label: 'Rouge' },
  { value: '#2563eb', label: 'Bleu' },
  { value: '#16a34a', label: 'Vert' },
  { value: '#d97706', label: 'Orange' },
  { value: '#7c3aed', label: 'Violet' }
]);

export const TEXT_ANNOTATION_SIZES = Object.freeze([
  { value: 11, label: 'S', title: 'Petit (11 px)' },
  { value: 13, label: 'M', title: 'Normal (13 px)' },
  { value: 16, label: 'L', title: 'Grand (16 px)' }
]);

export const TEXT_ANNOTATION_DEFAULT_STYLE = Object.freeze({
  color: '#1f2937',
  fontSize: 13,
  boxed: true
});

export function normalizeTextAnnotationStyle(style) {
  const src = style && typeof style === 'object' ? style : {};
  const color = typeof src.color === 'string' && src.color.trim()
    ? src.color.trim()
    : TEXT_ANNOTATION_DEFAULT_STYLE.color;
  const rawSize = Number(src.fontSize);
  const fontSize = Number.isFinite(rawSize)
    ? Math.max(9, Math.min(32, Math.round(rawSize)))
    : TEXT_ANNOTATION_DEFAULT_STYLE.fontSize;
  const boxed = typeof src.boxed === 'boolean'
    ? src.boxed
    : TEXT_ANNOTATION_DEFAULT_STYLE.boxed;
  return { color, fontSize, boxed };
}

const ANNOTATION_TYPE_LABELS = Object.freeze({
  point: 'Point',
  segment: 'Segment',
  tangent: 'Tangente',
  'tangent-method': 'Méthode des tangentes',
  text: 'Note texte'
});

/**
 * Gère les surcouches HTML interactives des annotations dans #chart-wrapper :
 * - Barre d'action flottante de sélection (suppression individuelle pour tous les types + édition pour texte)
 * - Éditeur flottant compact pour créer/modifier une annotation textuelle
 */
export default class AnnotationInteractionUI {
  constructor(grapher) {
    this.grapher = grapher;
    this.actionBarEl = null;
    this.editorEl = null;
    this.editorState = null;
    this._outsideClickHandler = null;
  }

  _getWrapper() {
    if (typeof document === 'undefined') return null;
    return document.getElementById('chart-wrapper') || this.grapher?.chart?.container?.parentElement || null;
  }

  _positionOverlay(el, wrapper, x, y, preferAbove = true) {
    if (!el || !wrapper) return;
    const wrapW = wrapper.clientWidth || 600;
    const wrapH = wrapper.clientHeight || 400;
    const elW = el.offsetWidth || 220;
    const elH = el.offsetHeight || 40;
    const margin = 8;

    let left = Math.round(x - elW / 2);
    left = Math.max(margin, Math.min(wrapW - elW - margin, left));

    let top = preferAbove ? Math.round(y - elH - 12) : Math.round(y + 12);
    if (top < margin) {
      top = Math.round(y + 12);
    }
    if (top + elH > wrapH - margin) {
      top = Math.max(margin, wrapH - elH - margin);
    }

    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  }

  /**
   * Calcule une position de référence (pixels dans le chart) pour une annotation donnée.
   */
  _getAnnotationAnchorPixels(annotation) {
    const chart = this.grapher?.chart;
    if (!chart || !annotation) return null;
    const xAxis = chart.xAxis?.[0];
    const yAxis = chart.yAxis?.[0];
    if (!xAxis || !yAxis) return null;

    if (annotation.type === 'text' || annotation.type === 'point') {
      if (!Number.isFinite(annotation.x) || !Number.isFinite(annotation.y)) return null;
      return { x: xAxis.toPixels(annotation.x), y: yAxis.toPixels(annotation.y) };
    }
    if (annotation.type === 'segment' && Array.isArray(annotation.points) && annotation.points.length === 2) {
      const [p1, p2] = annotation.points;
      const mx = (p1.x + p2.x) / 2;
      const my = (p1.y + p2.y) / 2;
      return { x: xAxis.toPixels(mx), y: yAxis.toPixels(my) };
    }
    if (annotation.type === 'tangent' && annotation.point) {
      return { x: xAxis.toPixels(annotation.point.x), y: yAxis.toPixels(annotation.point.y) };
    }
    if (annotation.type === 'tangent-method' && annotation.point1 && annotation.point2) {
      const mx = (annotation.point1.x + annotation.point2.x) / 2;
      const my = (annotation.point1.y + annotation.point2.y) / 2;
      return { x: xAxis.toPixels(mx), y: yAxis.toPixels(my) };
    }
    return null;
  }

  showActionBar(annotation, anchorPixels = null) {
    this.hideActionBar();
    const wrapper = this._getWrapper();
    if (!wrapper || !annotation || typeof document?.createElement !== 'function') return;

    const bar = document.createElement('div');
    bar.id = 'annotation-action-bar';
    bar.className = 'annotation-action-bar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', "Actions sur l'annotation sélectionnée");

    bar.addEventListener('mousedown', (e) => e.stopPropagation());
    bar.addEventListener('click', (e) => e.stopPropagation());

    const labelSpan = document.createElement('span');
    labelSpan.className = 'annotation-action-label';
    labelSpan.textContent = ANNOTATION_TYPE_LABELS[annotation.type] || 'Annotation';
    bar.appendChild(labelSpan);

    if (annotation.type === 'text') {
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'button is-small is-white annotation-action-btn';
      editBtn.title = 'Modifier le texte (double-clic)';
      editBtn.setAttribute('aria-label', "Modifier l'annotation texte");
      editBtn.innerHTML = '<span class="icon is-small"><i class="fa-solid fa-pen"></i></span><span>Modifier</span>';
      editBtn.addEventListener('click', () => {
        const pos = this._getAnnotationAnchorPixels(annotation) || anchorPixels;
        this.hideActionBar();
        this.openTextEditor({ annotation, pixelX: pos?.x, pixelY: pos?.y });
      });
      bar.appendChild(editBtn);
    }

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'button is-small is-danger is-light annotation-action-btn';
    deleteBtn.title = 'Supprimer cette annotation (Suppr)';
    deleteBtn.setAttribute('aria-label', 'Supprimer cette annotation');
    deleteBtn.innerHTML = '<span class="icon is-small"><i class="fa-solid fa-trash-can"></i></span><span>Supprimer</span>';
    deleteBtn.addEventListener('click', () => {
      this.grapher.removeAnnotation(annotation.id);
    });
    bar.appendChild(deleteBtn);

    wrapper.appendChild(bar);
    this.actionBarEl = bar;

    const pos = anchorPixels || this._getAnnotationAnchorPixels(annotation);
    if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
      this._positionOverlay(bar, wrapper, pos.x, pos.y, true);
    }
  }

  hideActionBar() {
    if (this.actionBarEl) {
      this.actionBarEl.remove?.();
      this.actionBarEl = null;
    }
  }

  refreshActionBarPosition() {
    const selectedId = this.grapher?.selectedAnnotationId;
    if (!selectedId || !this.actionBarEl) return;
    const annotation = this.grapher.data?.annotations?.find(a => a.id === selectedId);
    if (!annotation) {
      this.hideActionBar();
      return;
    }
    const wrapper = this._getWrapper();
    const pos = this._getAnnotationAnchorPixels(annotation);
    if (!wrapper || !pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) {
      this.hideActionBar();
      return;
    }
    this._positionOverlay(this.actionBarEl, wrapper, pos.x, pos.y, true);
  }

  isTextEditorOpen() {
    return Boolean(this.editorEl);
  }

  /**
   * Ouvre l'éditeur flottant pour créer ou modifier une annotation textuelle.
   * @param {object} options
   * @param {object|null} [options.annotation] Annotation existante à modifier (null pour création)
   * @param {number} [options.x] Coordonnée X en unités de données (création)
   * @param {number} [options.y] Coordonnée Y en unités de données (création)
   * @param {{x: number, y: number}|null} [options.anchor] Pointe de flèche optionnelle (création)
   * @param {number} [options.pixelX] Position X en pixels pour placer l'éditeur
   * @param {number} [options.pixelY] Position Y en pixels pour placer l'éditeur
   */
  openTextEditor(options = {}) {
    this.closeTextEditor(false);
    this.hideActionBar();

    const wrapper = this._getWrapper();
    if (!wrapper || typeof document?.createElement !== 'function') return;

    const existing = options.annotation || null;
    const style = normalizeTextAnnotationStyle(existing?.style);
    const state = {
      existing,
      x: existing ? existing.x : options.x,
      y: existing ? existing.y : options.y,
      anchor: existing ? (existing.anchor ?? null) : (options.anchor ?? null),
      style: { ...style }
    };
    this.editorState = state;

    const card = document.createElement('div');
    card.id = 'text-annotation-editor';
    card.className = 'text-annotation-editor';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', existing ? "Modifier l'annotation texte" : 'Nouvelle annotation texte');

    card.addEventListener('mousedown', (e) => e.stopPropagation());
    card.addEventListener('click', (e) => e.stopPropagation());

    // Zone de saisie multi-lignes
    const textarea = document.createElement('textarea');
    textarea.className = 'textarea is-small text-annotation-textarea';
    textarea.rows = 2;
    textarea.placeholder = 'Saisir une note… (Maj+Entrée : nouvelle ligne)';
    textarea.value = existing?.text || '';
    card.appendChild(textarea);

    // Barre d'options de style (couleurs, taille, encadré)
    const styleRow = document.createElement('div');
    styleRow.className = 'text-annotation-style-row';

    // Couleurs
    const colorsGroup = document.createElement('div');
    colorsGroup.className = 'text-annotation-colors';
    const swatchButtons = [];
    TEXT_ANNOTATION_COLORS.forEach(({ value, label }) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'text-annotation-swatch' + (state.style.color === value ? ' is-selected' : '');
      btn.style.backgroundColor = value;
      btn.title = label;
      btn.setAttribute('aria-label', `Couleur ${label}`);
      btn.addEventListener('click', () => {
        state.style.color = value;
        swatchButtons.forEach(b => b.classList.toggle('is-selected', b === btn));
        textarea.focus();
      });
      swatchButtons.push(btn);
      colorsGroup.appendChild(btn);
    });
    styleRow.appendChild(colorsGroup);

    // Taille de police (S / M / L)
    const sizeGroup = document.createElement('div');
    sizeGroup.className = 'text-annotation-sizes';
    const sizeButtons = [];
    TEXT_ANNOTATION_SIZES.forEach(({ value, label, title }) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'button is-small text-annotation-size-btn' + (state.style.fontSize === value ? ' is-info is-light is-selected' : ' is-white');
      btn.textContent = label;
      btn.title = title;
      btn.addEventListener('click', () => {
        state.style.fontSize = value;
        sizeButtons.forEach(({ button, sizeVal }) => {
          const active = sizeVal === value;
          button.classList.toggle('is-info', active);
          button.classList.toggle('is-light', active);
          button.classList.toggle('is-selected', active);
          button.classList.toggle('is-white', !active);
        });
        textarea.focus();
      });
      sizeButtons.push({ button: btn, sizeVal: value });
      sizeGroup.appendChild(btn);
    });
    styleRow.appendChild(sizeGroup);

    // Toggle encadré
    const boxToggle = document.createElement('button');
    boxToggle.type = 'button';
    const updateBoxToggleUI = () => {
      const active = state.style.boxed;
      boxToggle.className = 'button is-small text-annotation-box-btn' + (active ? ' is-info is-light' : ' is-white');
      boxToggle.setAttribute('aria-pressed', String(active));
      boxToggle.title = active ? 'Cadre activé (cliquer pour texte libre)' : 'Texte libre (cliquer pour encadrer)';
    };
    boxToggle.innerHTML = '<span class="icon is-small"><i class="fa-regular fa-square"></i></span>';
    updateBoxToggleUI();
    boxToggle.addEventListener('click', () => {
      state.style.boxed = !state.style.boxed;
      updateBoxToggleUI();
      textarea.focus();
    });
    styleRow.appendChild(boxToggle);

    card.appendChild(styleRow);

    // Pied de l'éditeur (Supprimer / Annuler / Valider)
    const footer = document.createElement('div');
    footer.className = 'text-annotation-footer';

    if (existing) {
      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'button is-small is-danger is-light';
      deleteBtn.title = 'Supprimer cette annotation';
      deleteBtn.innerHTML = '<span class="icon is-small"><i class="fa-solid fa-trash-can"></i></span>';
      deleteBtn.addEventListener('click', () => {
        this.closeTextEditor(false);
        this.grapher.removeAnnotation(existing.id);
      });
      footer.appendChild(deleteBtn);
    }

    const actionsRight = document.createElement('div');
    actionsRight.className = 'text-annotation-footer-right';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'button is-small is-light';
    cancelBtn.textContent = 'Annuler';
    cancelBtn.addEventListener('click', () => this.closeTextEditor(false));
    actionsRight.appendChild(cancelBtn);

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'button is-small is-primary';
    confirmBtn.textContent = 'Valider';
    confirmBtn.addEventListener('click', () => this.closeTextEditor(true));
    actionsRight.appendChild(confirmBtn);

    footer.appendChild(actionsRight);
    card.appendChild(footer);

    textarea.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.closeTextEditor(false);
      } else if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        this.closeTextEditor(true);
      }
    });

    wrapper.appendChild(card);
    this.editorEl = card;

    const px = Number.isFinite(options.pixelX)
      ? options.pixelX
      : (this.grapher?.chart?.xAxis?.[0]?.toPixels?.(state.x) ?? 120);
    const py = Number.isFinite(options.pixelY)
      ? options.pixelY
      : (this.grapher?.chart?.yAxis?.[0]?.toPixels?.(state.y) ?? 120);
    this._positionOverlay(card, wrapper, px, py, false);

    // Focus différé pour éviter que le mouseup en cours ne vole le focus
    setTimeout(() => {
      if (this.editorEl === card) {
        textarea.focus();
        if (existing) textarea.select();
      }
    }, 0);

    // Fermer (et valider si non vide) au clic extérieur
    this._outsideClickHandler = (e) => {
      if (!this.editorEl) return;
      if (this.editorEl.contains(e.target)) return;
      const rawText = textarea.value.trim();
      this.closeTextEditor(rawText.length > 0);
    };
    setTimeout(() => {
      if (this._outsideClickHandler && typeof document?.addEventListener === 'function') {
        document.addEventListener('mousedown', this._outsideClickHandler);
      }
    }, 0);
  }

  /**
   * Ferme l'éditeur flottant, en validant ou en annulant.
   * @param {boolean} commit
   */
  closeTextEditor(commit = false) {
    if (this._outsideClickHandler && typeof document?.removeEventListener === 'function') {
      document.removeEventListener('mousedown', this._outsideClickHandler);
    }
    this._outsideClickHandler = null;

    if (!this.editorEl || !this.editorState) {
      this.editorEl = null;
      this.editorState = null;
      return;
    }

    const textarea = this.editorEl.querySelector('textarea');
    const rawText = textarea ? textarea.value : '';
    const trimmed = rawText.trim();
    const state = this.editorState;

    this.editorEl.remove?.();
    this.editorEl = null;
    this.editorState = null;

    if (!commit) return;

    const g = this.grapher;
    if (!g?.data) return;

    if (state.existing) {
      if (!trimmed) {
        g.removeAnnotation(state.existing.id);
        return;
      }
      state.existing.text = trimmed;
      state.existing.style = normalizeTextAnnotationStyle(state.style);
      g.chart?.redraw?.();
    } else {
      if (!trimmed) return;
      if (!Number.isFinite(state.x) || !Number.isFinite(state.y)) return;
      const newAnn = {
        id: typeof Highcharts !== 'undefined' && typeof Highcharts.uniqueKey === 'function'
          ? Highcharts.uniqueKey()
          : `text-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'text',
        x: state.x,
        y: state.y,
        anchor: state.anchor && Number.isFinite(state.anchor.x) && Number.isFinite(state.anchor.y)
          ? { x: state.anchor.x, y: state.anchor.y }
          : null,
        text: trimmed,
        style: normalizeTextAnnotationStyle(state.style),
        xCurve: g.currentXCurve
      };
      g.data.annotations.push(newAnn);
      g.uiManager?.updateClearAnnotationsButtonVisibility?.();
      g.chart?.redraw?.();
    }
  }
}
