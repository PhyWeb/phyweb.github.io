# Checklist avant diffusion académique & formations — PhyWeb

Liste des points vérifiés et des dernières tâches recommandées avant de présenter et diffuser PhyWeb en formation académique.

---

## Déjà fait

- [x] **PWA hors-ligne complète au premier lancement** : génération automatique de `CORE_ASSETS` dans `sw.js` (`scripts/sync-sw-assets.js`, exécuté via `npm version` et `npm run sync:sw`), pré-cache par lots bornés, tests unitaires dédiés.
- [x] **Association de fichiers `.pw` / `.pws` en mode PWA** : `file_handlers` dans `manifest.webmanifest` + gestion `window.launchQueue` dans `ExchangeManager` (Grapher, Schémas Chimie/Physique et Schémas électriques).
- [x] **Fenêtre « À propos » dans toutes les applets** : descriptions dédiées des 7 applets, mentions légales/RGPD/licences/contact accessibles partout (`Menu` pour Schémas/Électricité, navbar pour les autres) et mention navigateur simplifiée.

---

## Priorité haute — Avant la première formation

- [ ] **Tester et adapter l'affichage petits écrans / vidéoprojecteurs (1280×720, 1366×768 et 1080p zoom 125–150 %)**
  - En priorité : `applets/spectres` et `applets/force`.
  - Vérification rapide : `grapher`, `tracker`, `audio` et les autres applets (aucun bouton coupé, scroll fluide).
- [ ] **Tester la PWA installée en conditions réelles**
  - Installer la PWA depuis `https://phyweb.fr` (Chrome / Edge), couper Internet immédiatement sans ouvrir les modules au préalable, puis vérifier l'ouverture hors-ligne de Grapher, Tracker (avec vidéos de démo), Audio et des applets.
  - Vérifier le double-clic sur un `.pw`, un `.pws` Chimie et un `.pws` Électricité après installation de la PWA.
  - Tester sur tablette (iPad / Android).
- [ ] **Tester le déploiement sur un poste Windows d'établissement (GPO / proxy / SmartScreen)**
  - Vérifier le comportement de `phyweb.fr` (PWA) et de l'exécutable portable `phyweb.exe` sur un poste élève/prof standard.
  - Tester le paquet `.flatpak` sur une distribution Linux courante (Ubuntu / Debian) et vérifier la présélection automatique de l'onglet Linux dans la modale de téléchargement.
- [ ] **Polir la modale « Télécharger » (`index.html`)**
  - Vérifier le lien Microsoft Store (`https://apps.microsoft.com/detail/9n7j35642kv5` vs protocole `ms-windows-store://` si le Store est bloqué par GPO).
  - Ajouter la commande d'installation sur l'onglet Linux (`flatpak install io.github.phyweb_stable_x86_64.flatpak`).
  - Mentionner dans l'onglet PWA la prise en charge directe des fichiers `.pw` / `.pws`.
- [ ] **Dérouler la checklist de tests manuels (`TESTS_MANUELS.md`)** en navigation privée + version Electron (notamment transferts *Tracker → Grapher* et *Audio → Grapher*).

---

## Finitions utiles — Confort en atelier & adoption

- [ ] **Notice imprimable pour Grapher** (1 page recto-verso sur le modèle de `assets/notices/tracker/index.html`) : import `.rw3`/`.csv`, grandeurs calculées, modélisation, tangentes, raccourcis ; accessible depuis *À propos* / le menu et pré-cachée hors-ligne.
- [ ] **Préparer un petit kit de fichiers de démonstration pour les formations** : 1 fichier `.rw3` Regressi, 1 session `.pw`, 1 enregistrement `.wav` (utile sur les postes sans micro), 1 vidéo MP4/H.264 et 1 schéma `.pws`.
- [ ] **Spinner de chargement à l'ouverture d'un gros `.pw` / `.rw3`** dans Grapher (confort sur les postes un peu lents).
- [ ] **Nom du fichier ouvert + indicateur « modifié » dans la navbar** (uniformisé sur toutes les apps — prévu pour plus tard).
- [ ] **Passe typographique** : retrait des tirets cadratins (`—`) si souhaité pour uniformiser les textes de l'interface.
- [ ] **Icône dédiée pour les fichiers `.pws`** (à distinguer visuellement des `.pw`).

---

## Points à garder en tête pour les questions en formation

- **Mode conseillé en salle informatique :** version Web / PWA (aucun droit admin, pas de blocage Store/SmartScreen, fonctionnement hors-ligne une fois installée).
- **RGPD / DPO :** traitement 100 % local, zéro compte, zéro cookie, zéro CDN tiers pour les bibliothèques/polices ; Cloudflare Web Analytics uniquement sur `phyweb.fr` (anonyme, sans cookie, absent hors-ligne) et hébergement GitHub Pages.
- **Licence :** `PolyForm Noncommercial 1.0.0` (gratuit et librement utilisable/modifiable en établissement scolaire ; cadre non commercial cohérent avec les licences gratuites non commerciales de Highcharts et Handsontable).
- **Matériel / formats :** micro Audio nécessite `https://` ou Electron ; privilégier MP4/H.264 pour les vidéos personnelles dans Tracker (certains smartphones filment en HEVC/H.265).
