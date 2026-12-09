# Common
    - tester sur petit ecran (et faire les adaptations nécessaires) <== notament spectres et forces
    - afficher le nom du fichier / de la session ouverte + indicateur de modifications non sauvegardées dans la navbar (uniformisé sur toutes les apps)

    quand on ouvre un .pw, mettre un spinner (sur desktop ca va. tester sur un ordi faible)

    Si tu veux quand même tout aligner au pixel près lors d'une prochaine release Store/Electron, il suffira de remplacer #00d1b2 par #0fbda3 dans assets/icons/phyweb2.svg et de réexporter tes .ico / .png.

# ELECTRON

# Home
    - package linux et macos

# Audio
    - ajout d'un générateur de fonction a l'image de celui généré pour le bac sti2d

# Tracker
    - Add vidéos
    - pan and zoom

# Grapher
    - possibilité d'avoir 2 axes y

    une option pour que le premier et le dernier point soient a la limite du graphique et pas à 5% du bord

    une option pour avoir les fleches au bout des lignes foncées 0/0

    ajout d'un systeme de titre ? qui se remplit automatiquement quand on charge un fichier

# Applets
    ajouter des a propos ?
    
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

 - Possibilité de pwa offline pour ceux qui ont pas acces au store ?

 - tester sur une tablette (apk ?)


# Idées
    - salsaJ ?
    - animation titrage
    - animation RVB
    - exao spectrophotometre COM
    - appli calculs sur téléphone


# NOTES:
## HANDSONTABLE:
- replace #37bc6c with #00d1b2
- replace --ht-header-active-background-color with #00d1b2
- replace --ht-header-row-active-background-color with #00d1b2
- replace --ht-header-active-border-color: with #00d1b2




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