# Raccourcis clavier restants à implémenter

Suivi des raccourcis identifiés lors de l'audit global et pas encore implémentés.

*(Déjà traités : `Ctrl/Cmd+P` dans Grapher, `Alt+1/2/3` compatible AZERTY, `Ctrl/Cmd+,` pour Paramètres dans Grapher/Tracker, `F11` plein écran en mode Web, modale d'aide `?` / `F1` dans Grapher/Tracker/Audio.)*

---

## Audio (`audio/main.js`)
- [ ] **`Espace`** *(hors champ de saisie et hors modale)* :
  - Onglet *Temps Réel* : Pause / Reprise (`#pause-button`).
  - Onglet *Acquisition* et onglets d'enregistrements : Lecture / Arrêt (`#rec-play-button` / `#rec-stop-button`).
- [ ] **`R`** *(hors champ de saisie)* : Lancer / Arrêter l'acquisition micro (`#sample-button` / `#stop-sample-button`).
- [ ] **`Alt+1` / `Alt+2` / `Alt+3…`** : Basculer entre *Temps Réel*, *Acquisition* et les onglets sauvegardés (brancher `onTab1`/`onTab2` sur `setupGlobalShortcuts`).
- [ ] **`B`** *(ou `Ctrl+D`)* : « Copier dans un onglet » (`#rt-save-to-tab-button` / `#rec-save-to-tab-button`).
- [ ] Mettre à jour la liste dans `shortcutsModal` d'Audio une fois ajoutés.

## Grapher (`grapher/modules/ui.js`)
- [ ] **`+` / `-` et `0`** *(onglet Grapheur, hors champ de saisie)* : Zoom avant, zoom arrière et Zoom auto (cohérent avec Schémas).
- [ ] **`M`** *(onglet Grapheur, hors champ de saisie)* : Ouvrir / replier le panneau de modélisation (`#expand-modelisation-button`).
- [ ] Mettre à jour la liste dans `shortcutsModal` de Grapher une fois ajoutés.

## Tracker (`tracker/main.js`, `tracker/modules/player.js`)
- [ ] **`C`** *(hors champ de saisie)* : Afficher / masquer le panneau des coordonnées (`#toggle-coordinates-button`).
- [ ] **`Ctrl/Cmd+Shift+G`** *(ou équivalent)* : Envoyer les mesures vers Grapher (`#send-to-grapher-button`).
- [ ] Mettre à jour la liste dans `shortcutsModal` de Tracker une fois ajoutés.

## Applets
- [ ] **Optique** (`applets/optique/index.html`) :
  - `Ctrl/Cmd+S` : Télécharger le PNG (`downloadImage()`).
  - `Ctrl/Cmd+C` *(hors saisie et sans sélection de texte)* : Copier l'image HD (`copyToClipboard()`).
- [ ] **Chromatographie** (`applets/chromatographie/index.html`) :
  - `Ctrl/Cmd+S` : Télécharger le PNG (`downloadImage()`).
  - `Ctrl/Cmd+C` *(hors saisie et sans sélection de texte)* : Copier le chromatogramme HD (`copyToClipboard()`).
- [ ] **Spectres** (`applets/spectres/main.js`) :
  - `Ctrl/Cmd+S` : Télécharger le PNG (`#btnDownloadHD`).
  - `Ctrl/Cmd+C` *(hors saisie et sans sélection de texte)* : Copier l'image HD (`#btnCopyHD`).
  - `+` / `-` / `0` *(hors saisie)* : Zoom avant / arrière / réinitialiser le zoom $\lambda$.
- [ ] **Schémas** (`applets/schemas/modules/interactions.js`) :
  - `R` / `Maj+R` : Rotation rapide d'un élément sélectionné (ex. ±15° ou 90°).
- [ ] **Forces** (`applets/force/game.js`) & **Tableau périodique** (`applets/tableau/game.js`) :
  - Supporter `metaKey` (macOS) en plus de `ctrlKey` pour les raccourcis enseignant `Ctrl/Cmd + Flèches`.
