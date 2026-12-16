# Checklist des tests manuels — Refactorisations (Lots 1 à 4)

Checklist ciblée sur les parties modifiées lors des refactorisations.  
*(Les applets `force` et `tableau` n'ont pas été modifiées.)*

---

## 1. Chromatographie (`applets/chromatographie/`)
- [ ] Ouverture de la page sans erreur dans la console développeur (`F12`).
- [ ] Modification des curseurs (hauteur éluant, Rf, taille des taches) et apparence des sliders.
- [ ] Bouton **Copier** (chromatogramme HD dans le presse-papiers + toast de confirmation).
- [ ] Bouton **PNG** (téléchargement `chromatogramme_HD.png`).
- [ ] Boutons **Copier plaque vierge** et **PNG plaque vierge** (puis retour normal de l'affichage).
- [ ] Bouton **Réinitialiser**.

## 2. Optique (`applets/optique/`)
- [ ] Ouverture sans erreur console.
- [ ] Changement de taille de canevas, déplacement de l'objet et des lentilles, activation de `L2`.
- [ ] Boutons **Copier**, **PNG** et **Grille vierge** (puis retour normal de l'affichage).
- [ ] Bouton **Réinitialiser** (retour à l'état initial complet).

## 3. Spectres (`applets/spectres/`)
- [ ] Ouverture sans erreur console et apparence correcte du panneau de contrôle / sliders.
- [ ] Changement de présélection (méga-dropdown) et zoom.
- [ ] Boutons **Copier**, **PNG**, **Cadre vierge** (copie & PNG) et **Réinitialiser**.

## 4. Schémas électriques (`applets/electricite/`) & Schémas Chimie/Physique (`applets/schemas/`)
- [ ] **Tiroir catalogue** : changement d'onglets, recherche avec et sans accents, clic pour ajouter un élément.
- [ ] **Glisser-déposer depuis le tiroir** :
  - [ ] Déposer un élément sur le canvas → ajout correct (et découpe automatique de fil dans Électricité).
  - [ ] Glisser un élément sur le canvas puis le relâcher **hors** du canvas → annulation propre sans laisser d'entrée dans l'historique.
- [ ] **Inspecteur** : boutons **Dupliquer**, **Verrouiller/Déverrouiller**, **Supprimer** sur différents types d'éléments (composant/objet, fil/connecteur, légende).
- [ ] **Alignement & distribution** : sélectionner 2+ éléments puis tester Aligner ; 3+ éléments puis tester Espacer H/V.
- [ ] **Menu contextuel (clic droit)** : sur un élément, sur une sélection multiple, et sur le fond vide ; fermeture par clic extérieur ou `Échap`.
- [ ] **Raccourcis clavier** : `Ctrl+Z`, `Ctrl+Y`/`Ctrl+Maj+Z`, `Ctrl+C/X/V`, `Ctrl+D`, `Ctrl+A`, `Ctrl+G`/`Ctrl+Maj+G`, `Ctrl+Maj+L`, `Suppr`, `Espace` (pan), `+`/`-`/`0`, `F1` / `?`.
- [ ] **Modales injectées** :
  - [ ] Ouvrir **Exporter / Imprimer** (tester aperçu Image PNG/SVG et Document PDF, option *Version élève / à légender*).
  - [ ] Ouvrir **Modèles** et charger un modèle préconstruit.
- [ ] **Toolbar & Fichier** : Annuler/Rétablir, Aimantation, Grille, Exports rapides (Copier/PNG/SVG), Effacer tout, Sauvegarder/Ouvrir `.pws`.

## 5. Grapher (`grapher/`)
- [ ] Ouverture du menu **Fichier** (`#menu-dropdown-toggle`) et fermeture mutuelle avec le menu de navigation (`#navbar-dropdown`) + clic extérieur.
- [ ] Fenêtre **À propos** (affichage complet + ouverture des licences).
- [ ] Saisie/import de données (`.csv` UTF-8 / Windows-1252, `.txt` tabulaire, `.rw3`, collage presse-papiers), tracé de courbe, et **modélisation** (tester au moins : Linéaire/Affine, Exponentielle, Sinus, et Modèle personnalisé).
- [ ] **Export / Sauvegarde** : téléchargement `.csv` (profil **Excel / Calc FR** avec accents corrects dans Excel et profil **Python / Standard** lisible par `np.loadtxt`/`pandas.read_csv`), `.pw` (puis réouverture), `.rw3`, et aperçu **Imprimer / Exporter image**.
- [ ] Raccourcis clavier de l'onglet Grapheur (vérifier qu'ils ne se déclenchent pas pendant la saisie dans le tableur ou l'éditeur de calculs).

## 6. Tracker (`tracker/`)
- [ ] Menu **Fichier** et fenêtre **À propos**.
- [ ] Chargement d'une vidéo de démo et d'une vidéo locale (bouton + glisser-déposer).
- [ ] **Étalonnage** : placer l'origine (et annuler avec `Échap` / clic hors vidéo), tracer le segment d'échelle (et annuler avec `Échap`).
- [ ] **Pointage** : pointer plusieurs points (tester avec 2 points par image pour vérifier les couleurs `POINT_COLORS`), annuler avec `Ctrl+Z` (sur l'image courante puis en remontant sur l'image précédente).
- [ ] **Navigation clavier** : Flèches, `Maj+Flèches` (±10 images), `PageUp`/`PageDown`, `Début`/`Fin`, `C` (coordonnées).
- [ ] Export `.pw` / `.csv` (profils Excel FR et Python) / `.rw3`, copie presse-papiers et **Envoyer vers Grapher**.

## 7. Audio (`audio/`)
- [ ] Menu **Fichier** et fenêtre **À propos**.
- [ ] **Import fichier** : tester via le bouton Fichier **et** via glisser-déposer sur la fenêtre ; ajuster les bornes début/fin de l'aperçu (champs numériques + poignées).
- [ ] **Acquisition micro** (Temps réel + Enregistrement) : vérifier pause, enregistrement, lecture, analyse de Fourier (linéaire/dB) et spectrogramme.
- [ ] **Modale Sauvegarder** :
  - [ ] Basculer *Tout / À l'écran / Portion* (bouger le slider et modifier les champs début/fin).
  - [ ] Changer de format (`.pw`, `.wav`, `.csv` avec options Format + Unités CSV visibles, `.rw3`) et télécharger un `.wav` (vérifier la lecture du fichier généré).
- [ ] **Modale Envoyer vers Grapher** : basculer *Tout / À l'écran / Portion*, envoyer et vérifier l'ouverture dans Grapher.
- [ ] **Zoom Highcharts** sur un enregistrement (onde, Fourier, spectrogramme) + réinitialisation du zoom.

## 8. Application Desktop Electron (`npm start`)
- [ ] Boutons de barre de titre : **Réduire**, **Agrandir / Restaurer**, **Plein écran (`F11`)**, **Fermer** (avec garde de confirmation si données non sauvegardées).
- [ ] Boîte **Enregistrer sous…** lors d'un téléchargement (`.pw`, `.pws`, `.csv`, `.wav`, `.png`) : filtres d'extensions corrects.
- [ ] Transfert **Tracker → Grapher** et **Audio → Grapher** via fenêtre Electron.
