# PhyWeb

**PhyWeb** est une suite gratuite à code source ouvert d'applications web et hors-ligne dédiée à l'enseignement de la physique-chimie (usage éducatif et non commercial).

🌐 **Accéder directement à l'application :** [https://phyweb.fr](https://phyweb.fr)

---

## Pourquoi PhyWeb en classe ?

* **Prêt à l'emploi** : fonctionne directement dans le navigateur, sans installation ni création de compte.
* **Utilisable hors-ligne** : installable en application web (PWA) ou en version bureautique (Windows / Linux) pour les salles sans connexion.
* **Respectueux du RGPD** : aucune donnée personnelle collectée, aucun cookie, tous les fichiers et calculs restent 100 % locaux sur le poste.
* **Interopérable** : import/export aux formats **CSV** et **Regressi (`.rw3`)**, sauvegarde de sessions complètes (`.pw` / `.pws`) et transfert direct des données entre applications (Tracker / Audio → Grapher).

---

## Applications incluses

### Outils scientifiques principaux
* **Grapher** *(tableur-grapheur & modélisation)* : saisie ou import de mesures (CSV, `.txt` tabulaire, Regressi `.rw3`, collage depuis un tableur), création de grandeurs calculées et dérivées, tracé de courbes, modélisations mathématiques (prédéfinies ou personnalisées), méthode des tangentes, annotations, export image / document A4 et sauvegarde de session (`.pw`).
* **Tracker** *(pointage vidéo & cinématique)* : analyse vidéo image par image (bibliothèque de vidéos intégrée ou vidéos personnelles), loupe de pointage, choix du repère et de l'étalonnage, export des coordonnées (`.pw`, `.csv`, `.rw3`, presse-papiers) et envoi en un clic vers Grapher. Une notice d'utilisation imprimable est intégrée.
* **Audio** *(oscilloscope & analyse spectrale)* : acquisition sonore en temps réel au microphone ou depuis un fichier audio, visualisation temporelle, spectre de Fourier (FFT), mesures de période/fréquence, export (`.wav`, `.pw`, `.csv`, `.rw3`) et envoi vers Grapher.

### Activités thématiques (élèves)
* **Classification périodique** *(Seconde)* : activité interactive de découverte du tableau périodique.
* **Actions et Forces** *(Seconde)* : découverte des actions mécaniques et de la modélisation par des forces.

### Outils de création pour l'enseignant
* **Schémas de Chimie & Physique** : création rapide de montages expérimentaux (verrerie, matériel, pictogrammes SGH) avec export image et sauvegarde (`.pws`).
* **Schémas électriques** : éditeur de circuits électriques normalisés.
* **Optique géométrique** : schémas de lentilles, objets, images et tracés de rayons.
* **Chromatographie** : génération de chromatogrammes pour sujets et cours.
* **Spectres d'émission et d'absorption** : création de spectres lumineux personnalisés.

---

## Formats de fichiers et compatibilité Regressi (`.rw3`)

* **Sessions PhyWeb (`.pw` / `.pws`)** : formats natifs recommandés pour conserver l'intégralité du travail (données, formules, modèles, annotations, réglages et schémas).
* **Import Regressi (`.rw3`) dans Grapher** : prend en charge les tableaux de mesures, les unités et symboles grecs (`θ`, `σ`, `Ω`, `µ`, `°`…), les constantes, les grandeurs calculées et dérivées usuelles, le mode degrés/radians (`TRIGO`) ainsi que les fichiers multi-pages (avec choix de la page à l'ouverture). Les modélisations et scripts Python Regressi ne sont pas importés automatiquement et sont signalés à l'ouverture.
* **Export Regressi (`.rw3`)** *(Tracker, Audio et Grapher)* : génère un fichier compatible Regressi Windows contenant les données numériques du tableur et le graphique affiché (sans formules ni modèles).
* **Tableur (`.csv`, `.txt`) et presse-papiers** : import tolérant dans Grapher (détection automatique UTF-8 / Windows-1252, séparateurs `;` / `,` / tabulations / espaces, préambules d'appareils EXAO ou oscilloscopes et collage direct depuis un tableur) ; export CSV dans Grapher, Tracker et Audio avec profil au choix **Excel / Calc FR** (`;`, virgule décimale, BOM UTF-8) ou **Python / Standard** (`,`, point décimal, sans BOM).

---

## Déploiement et installation en établissement

* **En ligne / Application Web (PWA — recommandé en salle informatique)** : ouvrir [https://phyweb.fr](https://phyweb.fr) dans un navigateur récent (Chrome/Edge 94+, Firefox 130+, Safari). Aucune installation ni droits administrateur requis ; l'application peut être installée en PWA pour fonctionner hors-ligne sur Windows, macOS, Linux, Chromebook et tablettes (iPad / Android).
* **Windows (hors-ligne)** : disponible sur le [Microsoft Store](https://apps.microsoft.com/detail/9n7j35642kv5) ou sous forme d'exécutable portable sans installation (`phyweb.exe`) dans les [Releases GitHub](https://github.com/PhyWeb/phyweb.github.io/releases).
* **Linux (hors-ligne)** : disponible au format Flatpak (`.flatpak`) dans les [Releases GitHub](https://github.com/PhyWeb/phyweb.github.io/releases).

---

## Confidentialité & RGPD

* **Aucune donnée personnelle collectée**, aucune création de compte, aucun cookie.
* **Traitement 100 % local** : les fichiers (`.pw`, `.pws`, CSV, `.rw3`), vidéos, signaux audio et préférences restent exclusivement sur l'appareil de l'utilisateur et ne sont jamais envoyés vers un serveur.
* **Zéro CDN tiers** : toutes les polices et bibliothèques sont auto-hébergées.
* **Mesure d'audience** : sur `phyweb.fr` uniquement, un comptage de visites agrégé, anonyme et sans cookie est assuré par Cloudflare Web Analytics (désactivé dans les versions hors-ligne Windows / Linux).

---

## Développement et tests

```bash
npm install
npm start   # Lance l'application Electron en local
npm test    # Exécute la suite de tests unitaires (node --test)
```

---

## Droits d'auteur, licence et contact

**Copyright (c) Gaétan Walter — PhyWeb**

PhyWeb est une suite gratuite à code source ouvert distribuée sous licence **[PolyForm Noncommercial License 1.0.0](LICENSE)** (`PolyForm-Noncommercial-1.0.0`).

* **Autorisé gratuitement** : utilisation, copie, modification et redistribution pour tout usage **strictement non commercial** (usage personnel, enseignement, élèves, établissements scolaires, recherche publique, organismes à but non lucratif), à condition de conserver la mention de copyright et la licence.
* **Interdit sans autorisation écrite** : toute utilisation ou exploitation commerciale.
* **Composants tiers** : les bibliothèques tierces embarquées restent soumises à leurs licences respectives (voir [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md)).

📩 **Contact, retours et suggestions** : `pro.wal@protonmail.com` ou via les [Issues GitHub](https://github.com/PhyWeb/phyweb.github.io/issues).
