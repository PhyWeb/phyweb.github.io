# Patterns UI/UX transposables aux autres apps PhyWeb

Récapitulatif des améliorations réalisées dans **Grapher** (et amorcées dans `common/` et **Tracker**) qui peuvent être réutilisées pour unifier l'expérience sur **Audio**, **Tracker** et les **Applets**.

---

## 1. Bandeau d'aide contextuelle partagé (`.tool-hint-banner`)
- **Référence** : `common/common.css` (`.tool-hint-banner` + variante `.is-dark` + `<kbd>`), utilisé dans `grapher/` (`#grapher-tool-banner`) et `tracker/` (`#calibration-hint`).
- **Principe** : pilule discrète centrée en haut de la zone de travail lorsqu'un outil/mode temporaire est actif, indiquant le geste attendu + `<kbd>Échap</kbd>` pour quitter (et un bouton `×` optionnel). Masquée en mode par défaut.
- **Apps cibles** : **Audio** (modes sélection/mesure/zoom), **Schemas** (modes fil/tuyau/légende), **Optique**, **Spectres**.

## 2. Barre de modes segmentée (mode par défaut explicite)
- **Référence** : `grapher/index.html` (`.grapher-mode-group`), `grapher/lib/grapher.css`, `grapher/modules/ui/grapherControlsUI.js` (`updateModeGroupUI`).
- **Principe** : regrouper les modes de pointeur exclusifs dans un bloc segmenté unique où **un seul mode est toujours actif** (avec un bouton explicite pour le mode par défaut *Naviguer / Sélectionner*, retour en 1 clic ou `Échap`, et sous-menus déroulants pour les variantes d'un même outil).
- **Apps cibles** : **Audio** (navigation, réticule, zoom), **Tracker** (pointage, pan & zoom), **Optique**, **Schemas**.

## 3. Compaction responsive des barres d'outils par `@container`
- **Référence** : `grapher/lib/grapher.css` (`@container grapher-toolbar`, `@container calc-toolbar`).
- **Principe** : utiliser `container-type: inline-size` sur la barre d'outils pour adapter l'affichage à sa **largeur réelle** (y compris quand un panneau latéral est ouvert) :
  1. raccourcissement des libellés longs (ex. *Zoom auto* → *Auto*, *Insérer une fonction* → *Fonctions*),
  2. passage en icônes seules avec `title` explicite et marges d'icônes recentrées.
- **Apps cibles** : **Audio**, **Tracker**, **Spectres**, **Forces** et tout écran compact.

## 4. Bouton d'effacement compact avec badge compteur
- **Référence** : `#clear-annotations-button` + `.clear-annotations-count` dans `grapher/index.html`, `grapher/lib/grapher.css` et `grapher/modules/ui/grapherControlsUI.js`.
- **Principe** : remplacer un long bouton « Effacer les … » par une icône gomme compacte accompagnée d'un petit badge indiquant le nombre d'éléments actifs et d'une infobulle dynamique (*« Effacer les N … »*).
- **Apps cibles** : **Tracker** (effacer les points), **Audio** (effacer les marqueurs/mesures), **Optique**, **Schemas**.

## 5. Sélection & suppression individuelle + barre d'action flottante
- **Référence** : `grapher/modules/grapher/annotationInteractionUI.js` (`.annotation-action-bar`) et `grapher/modules/grapher/annotationsRenderer.js`.
- **Principe** : en mode normal, un clic sur un objet (avec zone de clic élargie pour les traits fins) le sélectionne visuellement et affiche une petite barre flottante contextuelle (*Modifier* / *Supprimer*), complétée par la touche `Suppr` / `Retour arrière` et `Échap` pour désélectionner.
- **Apps cibles** : **Audio** (annotations/mesures sur signal ou spectre), **Optique**, **Tracker**.

## 6. Hiérarchie visuelle des actions destructives au survol *(appliqué)*
- **Référence** : `.button.is-danger-hover` dans `common/common.css`, appliqué dans **Grapher** (`#delete-curve-button`, `#delete-line-button`, `#clear-annotations-button`), **Tracker** (`#clear-row`, `#clear-table-button`), **Force** (`resetSessionProgress`) et déjà présent dans **Schemas** (`#btnClearScene`).
- **Principe** : garder les boutons de suppression neutres au repos (barre calme) et leur appliquer un accent rouge Bulma doux (`#feecf0` / `#f14668` / `#cc0f35`) au survol, focus clavier et clic pour limiter les erreurs.

## 7. Bouton d'ajout secondaire en encadré pointillé
- **Référence** : `#add-model-button` dans `grapher/lib/grapher.css`.
- **Principe** : dans un panneau latéral contenant une liste de cartes, préférer un bouton pleine largeur en encadré discret pointillé (`#f8fafc` / `#cbd5e1`) qui prend la teinte primaire (`--bulma-primary`) au survol plutôt qu'un bouton `is-text` souligné.
- **Apps cibles** : panneaux latéraux avec ajout d'éléments (**Optique**, **Audio**, **Spectres**).

## 8. Annotations textuelles avec flèche optionnelle
- **Référence** : `grapher/modules/grapher/annotationInteractionUI.js` (`.text-annotation-editor`) et `grapher/modules/grapher/annotationsRenderer.js`.
- **Principe** : clic simple pour poser une note libre, clic-glisser pour poser une note avec flèche, éditeur flottant compact (texte multi-lignes, palette de couleurs, taille `S`/`M`/`L`, encadré on/off), déplacement par glisser-déposer et rendu vectoriel compatible export.
- **Apps cibles** : **Audio** (annoter un signal temporel ou un pic spectral FFT), **Tracker** (annoter une chronophotographie / trajectoire).
