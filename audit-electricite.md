# Audit provisoire — Applet Schémas électriques (`applets/electricite/`)

> Document de travail provisoire listant les points restants issus de l’audit (les sections **1** et **2** ont été entièrement corrigées).

---

## 1. Logique métier, géométrie & symboles normalisés *(terminé)*

- [x] **Étiquettes sur composants asymétriques / tournés / retournés** (`applets/electricite/catalog.js`)
- [x] **ALI triangle avec bornes d’alimentation (`showSupply: true`)** (`applets/electricite/catalog.js`)
- [x] **Bascule `RS` + option `showSetReset` & surlignage `Q̄`** (`applets/electricite/catalog.js`)
- [x] **Mode élève (`renderStudentBlankBox`) sur composants non-dipôles** (`applets/electricite/catalog.js`)
- [x] **Croisements de fils en mode pont (`wireCrossings: 'bridge'`)** (`applets/electricite/geometry.js`, `export.js`, `main.js`)
- [x] **Nœud automatique sur une `borne` ouverte (`○`)** (`applets/electricite/geometry.js`)
- [x] **Modèle `pont-diviseur` hors grille** (`applets/electricite/templates.js`)

---

## 2. Bugs fonctionnels & interactions *(terminé)*

- [x] **Rognage (clipping) des étiquettes longues à l’export SVG / PNG / PDF** (`applets/electricite/catalog.js`, `applets/electricite/export.js`)

- [x] **Poignées de fil aimantées sur elles-mêmes + segments dégénérés** (`applets/electricite/geometry.js`, `state.js`, `modules/interactions.js`)

- [x] **Contournement du verrouillage (`locked`)** (`applets/electricite/modules/inspector.js`, `interactions.js`, `common/diagram/editor.css`)

- [x] **Édition en ligne (`openInlineTextEditor`), menu contextuel & `pointercancel`** (`applets/electricite/modules/interactions.js`, `drawer.js`, `style.css`)

- [x] **Bugs mineurs & nettoyage** (`state.js`, `typography.js`, `drawer.js`, `main.js`, `inspector.js`, `io.js`)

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
