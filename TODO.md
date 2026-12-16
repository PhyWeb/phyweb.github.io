# Common
    - afficher le nom du fichier / de la session ouverte + indicateur de modifications non sauvegardées dans la navbar (uniformisé sur toutes les apps)

    - l'icone rw3 est pas parfaitement comme celle de csv

# ELECTRON

# Home
    - package linux et macos

# Audio
    - ajout d'un générateur de fonction a l'image de celui généré pour le bac sti2d

# Tracker
    - Add vidéos
    - pan and zoom (au chargement ?)

    - remplacer les vidéos intégrés par des h264 (que une ancienne a supprimer de toute facon)

    - tester avec des videos iphone (devrait marcher la ou h265 passe)

# Grapher
    - possibilité d'avoir 2 axes y

    - le parametre fleche au bout des 0s est bizarrement placé.

    ajout d'un systeme de titre ? qui se remplit automatiquement quand on charge un fichier

# Applets
    
# Mendeleiev
# Optique
# Chromato
# Spectres
# Schemas
    ajouter une icone différente pour les pws
# électricité


# MISC
 - tester le flatpak puis flathub
 - tester sous linux la préselection automatique de l'onglet linux dans la modale de téléchargement

 - tester sur une tablette (pwa)

 - tester si les pwa marchent et sont associés aux .pw

 - tester si les pwa fonctionnent entièrement hors-ligne

 - tester sur petit ecran (et faire les adaptations nécessaires) <== notament spectres et forces
 - mettre à jour la notice tracker et creer des notices pour les autres apps
 - tester firefox et safari

 - ne pas commit directement sur main ou garder une ancienne version de backup ?

# Idées
    - salsaJ ?
    - animation titrage
    - animation RVB
    - exao spectrophotometre COM
    - appli calculs sur téléphone


# NOTES:


# CHECKLIST RELEASE
(La version dans `common.js` est lue automatiquement depuis `package.json`, et `appxmanifest.xml` est synchronisé par `scripts/sync-version.js`.)

1. Vérifier que le dépôt est propre (`git status`) et que les tests passent (`npm test`).
2. Incrémenter la version, synchroniser `appxmanifest.xml`, committer et créer le tag `vx.y.z` en une seule commande :
   - Correctif (0.3.16 -> 0.3.17) : `npm version patch`
   - Nouvelle fonctionnalité (0.3.16 -> 0.4.0) : `npm version minor`
   - Version majeure (0.3.16 -> 1.0.0) : `npm version major`
   - Version précise : `npm version 0.4.0`
3. Pousser le commit et le tag (déclenche la GitHub Action de build & release) :
   `git push --follow-tags`
4. Récupérer le `.appx` généré dans la release GitHub / artefacts CI et le soumettre sur le Microsoft Store :
   https://partner.microsoft.com/fr-fr/dashboard/home