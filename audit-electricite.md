# Audit provisoire — Applet Schémas électriques (`applets/electricite/`)

> Document de travail provisoire listant les points restants issus de l’audit (les points **1.1** — polarité des générateurs DC dans les modèles — et **1.2** — rendu de `generateur-ac` avec `showGbf` tourné — ont déjà été corrigés).

---

## 1. Logique métier, géométrie & symboles normalisés

- [ ] **Étiquettes sur composants asymétriques / tournés / retournés** (`applets/electricite/catalog.js` L163-L211)
  - `computeComponentLabelLayout` utilise `Math.abs(bb.x)` et `Math.abs(bb.y)` en supposant chaque BBox symétrique autour de `(0, 0)`.
  - Impact : décalage excessif ou chevauchement sur `potentiometre`, `thyristor`, `triac`, `wattmetre`, `transistor-bipolaire`, `masse`, `borne` (`vcc`), et mauvais comportement avec `flipX`/`flipY`.
  - Piste : calculer les bornes réelles `(minX, maxX, minY, maxY)` en coordonnées monde à partir des 4 coins de `getBBox`.

- [ ] **ALI triangle avec bornes d’alimentation (`showSupply: true`)** (`applets/electricite/catalog.js` L2131-L2134)
  - Les fils d’alimentation s’arrêtent à `y = ±22` alors que les côtés du triangle passent à `y = ±19.95` en `x = 0` → petit jour visible de ~2 px.

- [ ] **Bascule `RS` + option `showSetReset` & surlignage `Q̄`** (`applets/electricite/catalog.js` L2541, L2630)
  - Masquer `showSetReset` quand `kind === 'RS'` (`showIf: p => p.kind !== 'RS'`) pour éviter deux entrées `S` et deux entrées `R`.
  - Remplacer le caractère combinant `Q̄` (`U+0304`, souvent décalé sous Windows) par une barre SVG `<line>` au-dessus de `Q`.

- [ ] **Mode élève (`renderStudentBlankBox`) sur composants non-dipôles** (`applets/electricite/catalog.js` L288-L304)
  - Ne trace pas les fils vers les bornes (fils du circuit arrêtés à 6 px du cadre pointillé).
  - Centre le `?` en `(0, 0)` au lieu du centre réel de la BBox.

- [ ] **Croisements de fils en mode pont (`wireCrossings: 'bridge'`)** (`applets/electricite/geometry.js` L358-L407)
  - Si un composant `noeud` est posé sur une intersection en X de deux fils, ne pas tracer de pont de saut par-dessus le nœud.
  - Harmoniser le sens du demi-cercle (`A r,r 0 0,1`) afin qu’il ne dépende pas du sens dans lequel le fil a été tracé.

- [ ] **Nœud automatique sur une `borne` ouverte (`○`)** (`applets/electricite/geometry.js` L318-L324)
  - Exclure les bornes ouvertes ou éviter de superposer un point noir plein sous/sur le cercle creux lorsqu’une `borne` relie 2 fils ou est posée sur un fil passant.

- [ ] **Modèle `pont-diviseur` hors grille** (`applets/electricite/templates.js` L221-L227)
  - La borne `S` et son fil sont à `y = -10` (demi-pas hors grille `GRID_SIZE = 20`).

---

## 2. Bugs fonctionnels & interactions

- [ ] **Rognage (clipping) des étiquettes longues à l’export SVG / PNG / PDF** (`applets/electricite/export.js` L369-L388)
  - `computeSceneBounds` utilise une marge fixe (`fsMargin`) autour des composants et des fils avec courant au lieu de mesurer la largeur réelle des textes (`computeComponentLabelLayout` / `estimateMathLineWidth`), contrairement aux flèches de tension (`voltages`).

- [ ] **Poignées de fil aimantées sur elles-mêmes + segments dégénérés** (`applets/electricite/modules/interactions.js` L529-L539, `applets/electricite/geometry.js` L130-L176)
  - Ajouter un paramètre `excludeWireId` à `findNearestSnapTarget` pour éviter que le fil en cours de déplacement ne s’aimante sur ses propres extrémités/milieu.
  - Respecter `snapEnabled === false` (ou touche `Alt`) aussi pour les bornes et extrémités de fils.
  - Empêcher / supprimer les fils ou flèches de tension de longueur nulle lorsqu’une extrémité est relâchée sur l’autre.

- [ ] **Contournement du verrouillage (`locked`)** (`applets/electricite/modules/inspector.js` L278-L749, `applets/electricite/modules/interactions.js` L109-L152)
  - Désactiver tous les contrôles d’édition dans l’inspecteur lorsque l’élément est verrouillé (propriétés, couleurs, `btnVSwap`, `btnCurReverse`, sliders, texte de légende).
  - Bloquer ou masquer dans le menu contextuel « Miroir horizontal », « Flèche d’intensité », « Inverser le sens du courant » et « Supprimer » sur les éléments verrouillés.

- [ ] **Édition en ligne (`openInlineTextEditor`) & menu contextuel** (`applets/electricite/modules/interactions.js` L39-L95, L293-L354)
  - Ajouter `e.preventDefault()` + `requestAnimationFrame(...)` lors de la création de légende (`L`) ou tension (`U`) pour éviter un `blur` immédiat (comme dans `applets/schemas/modules/interactions.js` L508-L513).
  - Double-clic sur `oscilloscope` / `quadripole` : éditer `props.channel` / `props.innerText` plutôt que `props.label` (masqué par défaut).
  - Légendes multi-lignes : utiliser un `<textarea>` (ou préserver `\n`) dans l’éditeur inline au lieu d’un `<input type="text">` mono-ligne qui supprime les sauts de ligne.
  - Fermer le menu contextuel sur `document.pointerdown`, `window.blur` et `window.resize` (pas uniquement sur `svgEl.pointerdown`).
  - Gérer `pointercancel` dans `interactions.js` et `drawer.js` pour éviter un drag ou fantôme bloqué.

- [ ] **Bugs mineurs & nettoyage**
  - `splitWireForComponent` (`applets/electricite/state.js` L288-L310) : conserver `orig.groupId` sur les segments issus de la découpe et appeler `_cleanupOrphanGroups()`.
  - `createDrawerGhost` (`applets/electricite/modules/drawer.js` L201) : passer `resistorStyle`, `inductorStyle`, `aliStyle` au rendu du fantôme.
  - Alignement / distribution (`applets/electricite/main.js` L254-L298 & `inspector.js` L250-L267) : soit prendre en charge `wire` et `voltage`, soit masquer/désactiver les boutons quand moins de 2 éléments alignables sont sélectionnés.
  - Exports rapides (`applets/electricite/modules/io.js` L72-L108) : vérifier `hasSceneData()` avant Copier / PNG / SVG (comme `openExportModal`).
  - Typographie & `importJSON` (`applets/electricite/typography.js` L36-L86, `state.js` L681-L702) : supporter des exposants/indices négatifs suivis de lettres (ex. `e^-t`) ou clarifier la syntaxe, compléter `ROMAN_WORDS` (`J`, `S`, `N`), aligner `fontSize` par défaut à `18` / `settings.fontSize` et sanitiser `settings` dans `importJSON`.
  - Supprimer le code mort : `moveComponentZOrder` (`state.js` L545) et l’import inutilisé `COMPONENT_COLOR_PRESETS` (`inspector.js` L2).

---

## 3. Intégration dans PhyWeb & cohérence avec `applets/schemas/`

- [ ] **Redirection manquante dans `404.html`** (`404.html` L11-L23)
  - Ajouter `'/electricite': '/applets/electricite/'` (et éventuellement `'/elec': '/applets/electricite/'`).

- [ ] **Message d’erreur `.pws` côté cousin `schemas`** (`applets/schemas/modules/io.js` L207-L280)
  - `applets/schemas/state.js` (L634-L636) lève bien une erreur explicite si on ouvre un `.pws` électrique dans *Schémas de Chimie & Physique*, mais `schemas/modules/io.js` l’avale et affiche `"Erreur : fichier .pws invalide."`. Propager un code/message dédié comme dans `electricite/modules/io.js`.

- [ ] **Régression double molette dans `schemas`** (`applets/schemas/modules/drawer.js` L316-L328 vs L463-L464)
  - Supprimer l’ancien `enableHorizontalWheel` resté en doublon de `bindHorizontalWheelScroll` (issu de la factorisation `5c8492c`) qui double la vitesse de défilement horizontal.

- [ ] **Dropdowns navbar mutuellement exclusifs** (`applets/electricite/modules/io.js` L378-L381 & `applets/schemas/modules/io.js` L406-L409)
  - Fermer `#navbar-dropdown` lorsqu’on ouvre `#menu-dropdown-container` (symétrique de `common/common.js` L35).

- [ ] **Cohérence avec `ModalManager` (`common/common.js`)**
  - Harmoniser l’ouverture/fermeture de `#export-modal`, `#templates-modal` et `#shortcuts-modal` avec `common.modalManager` pour éviter les écouteurs `Escape`/clic en doublon.

- [ ] **Parité UX avec `applets/schemas/`**
  - **Tiroir (`drawer.js`)** : pose temps réel sur la grille pendant le drag depuis le tiroir, message « Aucun symbole trouvé » si recherche vide, classes `.is-will-hide` / `is-resizing-drawer`, `setPointerCapture`, mémorisation de la hauteur avant masquage, support clavier (`↑/↓/Entrée/Home/End`) sur `drawerResizeHandle`, et éventuellement zone « Glisser ici pour supprimer ».
  - **Raccourcis clavier** : ajouter `Ctrl+N` et `F1`, ajouter la garde `AltGraph` (AZERTY Windows), harmoniser le sens de `Maj + Flèches` (ou documenter clairement la différence) et compléter la modale Raccourcis (`B`, `I`, `Ctrl+A`, `Ctrl+Maj+G`, `Ctrl+Maj+L`, `?`, `Espace` main).
  - **Factorisation vers `common/diagram/`** : mutualiser le socle `modules/io.js` (navbar titre, indicateur non sauvegardé, menu, drag-and-drop `.pws`, session, `beforeunload`, Electron) et la gestion de redimensionnement/persistance du drawer.

---

## 4. Améliorations UX & tests

- [ ] **Fin de chaîne de fil (`W`)** : terminer la chaîne en cliquant aussi sur un fil existant (`wire-end` / `wire-mid`), pas uniquement sur une borne (`pin`).
- [ ] **Étendre la suite de tests (`tests/electricite/electricite.test.mjs`)** : `computeSceneBounds` avec étiquettes longues, `findNearestSnapTarget` avec `excludeWireId`, placement des labels sur composants asymétriques, protection des éléments verrouillés.
- [ ] **Passerelle entre les deux éditeurs `.pws`** : proposer un message homogène (voire un lien direct) lorsqu’un fichier `.pws` appartient à l’autre applet.
