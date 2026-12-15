# PhyWeb

**PhyWeb** est une suite gratuite à code source ouvert d'applications web et hors-ligne dédiée à l'enseignement de la physique-chimie (usage éducatif et non commercial).

🌐 **Application en ligne :** [https://phyweb.fr](https://phyweb.fr)

---

## Applications incluses

### Outils scientifiques principaux
* **Audio** : acquisition et visualisation de signaux sonores, analyse spectrale (FFT) en temps réel.
* **Tracker** : pointage vidéo image par image et étude cinématique.
* **Grapher** : tableur-grapheur scientifique et modélisation mathématique de données expérimentales.

### Activités thématiques
* **Classification périodique** : activité interactive de découverte du tableau périodique.
* **Actions et Forces** : découverte des actions mécaniques et de la modélisation par des forces.

### Outils pour l'enseignant
* **Schémas de Chimie & Physique** : éditeur de schémas de verrerie et montages expérimentaux.
* **Schémas électriques** : éditeur de circuits électriques normalisés.
* **Optique géométrique** : création de schémas de lentilles et rayons lumineux.
* **Chromatographie** : génération de chromatogrammes.
* **Spectres d'émission et d'absorption** : création de spectres lumineux.

---

## Utilisation et installation

* **En ligne / PWA** : directement sur [phyweb.fr](https://phyweb.fr) (installable hors-ligne depuis Chrome, Edge ou Safari).
* **Windows** : disponible sur le Microsoft Store ou en exécutable portable (`.exe`) dans les [Releases GitHub](https://github.com/PhyWeb/phyweb.github.io/releases).
* **Linux** : disponible au format Flatpak (`.flatpak`) dans les [Releases GitHub](https://github.com/PhyWeb/phyweb.github.io/releases).

---

## Développement et tests

```bash
npm install
npm start   # Lance l'application Electron en local
npm test    # Exécute la suite de tests unitaires (node --test)
```

---

## Confidentialité & RGPD

* **Aucune donnée personnelle collectée**, aucune création de compte, aucun cookie.
* **Traitement 100 % local** : les fichiers (`.pw`, `.pws`, CSV, `.rw3`), vidéos, signaux audio et préférences restent sur le poste de l'utilisateur.
* **Zéro CDN tiers** : toutes les polices et bibliothèques sont auto-hébergées.
* **Mesure d'audience** : sur `phyweb.fr` uniquement, comptage de visites anonyme et sans cookie via Cloudflare Web Analytics (désactivé dans les versions hors-ligne Windows / Linux).

---

## Droits d'auteur et licence

**Copyright (c) Gaétan Walter — PhyWeb**

PhyWeb est un logiciel gratuit à code source ouvert distribué sous licence **[PolyForm Noncommercial License 1.0.0](LICENSE)** (`PolyForm-Noncommercial-1.0.0`).

* **Autorisé gratuitement** : utilisation, copie, modification et redistribution pour tout usage **strictement non commercial** (usage personnel, enseignement, élèves, établissements scolaires, recherche publique, organismes à but non lucratif), à condition de conserver la mention de copyright et la licence.
* **Interdit sans autorisation écrite** : toute utilisation ou exploitation commerciale.
* **Composants tiers** : les bibliothèques tierces embarquées restent soumises à leurs licences respectives (voir [THIRD-PARTY-LICENSES.md](THIRD-PARTY-LICENSES.md)).

Contact : `pro.wal@protonmail.com`
