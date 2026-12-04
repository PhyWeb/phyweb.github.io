# Pistes d'améliorations UI — PhyWeb Grapher

## 1. Barre de navigation (Navbar)
- [ ] **Nom du fichier + indicateur « non sauvegardé »** : afficher le nom de la session ouverte (ex. `titrage.pw` ou *Sans titre*) dans la navbar avec une pastille discrète `•` dès qu'il y a des modifications non enregistrées.

## 2. Onglet Grapheur
- [x] **Bandeau d'aide contextuelle pour les outils** (standardisé via `.tool-hint-banner` dans `common.css`, généralisé dans Grapher et aligné sur `#calibration-hint` dans Tracker).
- [ ] **Badge sur « Panneau modélisation »** : afficher un petit compteur (comme sur le bouton gomme) quand le panneau est replié mais que des modèles existent, et/ou une pastille si un recalcul est en attente.
- [ ] **Bouton « Nouvelle modélisation »** : remplacer le style `is-text` (aspect lien souligné) par un bouton plus lisible (`is-light` ou encadré discret en pointillés).

## 3. Onglet Calculs
- [ ] **Indicateur « calculs non appliqués »** : mettre en évidence le bouton **Appliquer les calculs** (ou afficher une pastille) dès que le contenu de l'éditeur a été modifié depuis la dernière exécution.

## 4. Onglet Tableur
- [x] **Hiérarchie des actions destructives** : différencier légèrement `Supprimer grandeur` et `Supprimer ligne` (ex. léger accent rouge au survol) pour éviter les clics accidentels.
