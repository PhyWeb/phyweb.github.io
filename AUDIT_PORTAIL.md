# Audit Portail PhyWeb — Reste à corriger

Liste des points restants issus de l'audit du portail, du socle `common/` et de l'enveloppe Electron.

---

## Sécurité

- [x] **2.5. Remplacer `innerHTML` par `textContent` sur les chaînes dynamiques**
  - **Fichier :** `common/common.js` (`showToast`, `TabManager.createTabButton`, `TabManager.deleteTab`, `initApplets`)
  - **Problème :** Des chaînes potentiellement dynamiques (messages de toast, noms d'onglets, titres) sont injectées via `innerHTML`, ce qui peut casser le DOM ou injecter du HTML si elles contiennent `<` ou `>`.
  - **Correction :** Utiliser `textContent` pour insérer le texte brut (et construire les éléments DOM proprement).

---

## Logique & robustesse

- [x] **3.2. Ajouter des garde-fous null dans `electronSetup()`**
  - **Fichier :** `common/common.js` (`electronSetup`)
  - **Problème :** Les accès à `$("#window-maximize-button").parentNode`, `$("#window-restore-button").parentNode` et `$("#window-minimize-button").addEventListener(...)` lèvent une `TypeError` si l'un des éléments est absent du DOM.
  - **Note :** `#window-close-button` dans `NavigationManager` est déjà protégé.

- [ ] **3.3. Bloquer les raccourcis globaux lorsqu'une modale est ouverte**
  - **Fichier :** `common/common.js` (`setupGlobalShortcuts`)
  - **Problème :** `setupGlobalShortcuts` vérifie la présence d'une modale active uniquement pour `Escape` (et `onHelp`), pas pour `Ctrl+S`, `Ctrl+O`, `Ctrl+N`, `Ctrl+P`, `Ctrl+,` ni `Alt+1/2/3`.
  - **Correction :** Ignorer ces raccourcis si une `.modal.is-active` est ouverte.

- [ ] **3.4. Durcir `main.js` (fenêtres & ouverture de fichiers `.pw` / `.pws`)**
  - **Fichier :** `main.js`
  - **À faire :**
    - Utiliser `win.unmaximize()` (au lieu de `win.restore()`) dans le handler IPC `restore` pour un comportement portable Windows/Linux/macOS.
    - Vérifier la position restaurée contre `display.workArea` (au lieu de `display.bounds`) et valider `width`/`height` avant de créer la fenêtre.
    - Vérifier `fs.existsSync(filePath)` sur l'argument CLI `.pw`/`.pws`, gérer `app.requestSingleInstanceLock()` (`second-instance`) et `app.on('open-file', ...)` (macOS), et informer l'utilisateur en cas d'échec de lecture du fichier.
    - Supprimer l'import inutilisé `globalShortcut`.

- [x] **3.5. Compléter et fiabiliser `404.html`**
  - **Fichier :** `404.html`
  - **Problème :** Manque `<meta charset="utf-8">`, `<meta name="viewport">`, `<title>` et un lien de retour vers `/`. Les comparaisons d'URL sont sensibles à la casse et il manque les raccourcis `/force` (`/forces`) et `/schemas` (`/schema`).

- [x] **3.6. Ne plus coder la version en dur dans `common/common.js`**
  - **Fichiers :** `main.js`, `preload.js`, `common/common.js`
  - **Problème :** `version = "v0.3.16"` dans `aboutModal()` doit être mis à jour manuellement à chaque release.
  - **Correction :** Exposer `app.getVersion()` via IPC dans `preload.js` afin que `package.json` soit la source unique de vérité côté Electron.

---

## UX, Accessibilité & Hygiène du code

- [ ] **4.1. Accessibilité HTML du portail**
  - **Fichier :** `index.html`
  - **À faire :**
    - Ajouter `lang="fr"` sur `<html>`.
    - Corriger `<title>Phyweb</title>` en `PhyWeb`.
    - Remplacer les `<a class="button">` sans `href` (`#about-button`, `#window-minimize-button`, `#window-restore-button`, `#window-maximize-button`, `#window-close-button`) par des `<button type="button" aria-label="...">` pour les rendre atteignables au clavier (`Tab`) et lisibles par les lecteurs d'écran.

- [ ] **4.2. Finitions de la modale « À propos »**
  - **Fichier :** `common/common.js` (`aboutModal`)
  - **À faire :**
    - Corriger `"A propos de PhyWeb"` en `"À propos de PhyWeb"`.
    - Ajouter `cursor: pointer;` sur `#licence-header`.
    - Ajouter `rel="noopener noreferrer"` sur les liens `target="_blank"`.
    - Vérifier `if (!res.ok) throw new Error(...)` après `fetch(licensesUrl)`.

- [ ] **4.3. Nettoyage CSS du portail**
  - **Fichier :** `home.css`
  - **À faire :**
    - Supprimer le `box-shadow` dupliqué sur `.app-tile`.
    - Remplacer `height: 510px` fixe sur `#download-modal-card` par un `min-height` ou une hauteur automatique.
    - Scoper `.mt-6` dans `@media (max-height: 780px)` en `.app-content .mt-6` pour ne pas écraser la classe utilitaire Bulma globalement.

- [ ] **4.4. Améliorer `downloadFile()`**
  - **Fichier :** `common/common.js` (`downloadFile`)
  - **À faire :**
    - Ajouter les types MIME manquants (`pws`, `svg`, `png`, `jpg`, `json`, avec fallback `application/octet-stream`).
    - Augmenter le délai avant `URL.revokeObjectURL(url)` (ex. `60000 ms` au lieu de `1000 ms`).

- [ ] **4.5. Hygiène du dépôt**
  - **Fichiers :** `home.js`, `test/`, `scratch/`
  - **À faire :**
    - Supprimer l'import `alertModal` et la constante `$` inutilisés dans `home.js`.
    - Décider si les anciens fichiers `test/` et `scratch/test_electron.cjs` doivent être supprimés ou déplacés hors du suivi Git.
