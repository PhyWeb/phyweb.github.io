import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

describe('Portail PhyWeb & Parcours de découverte (index.html, home.js, activites, 404)', () => {
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const homeJs = fs.readFileSync(path.join(ROOT, 'home.js'), 'utf8');
  const activitesHtml = fs.readFileSync(path.join(ROOT, 'activites', 'index.html'), 'utf8');
  const notFoundHtml = fs.readFileSync(path.join(ROOT, '404.html'), 'utf8');

  it('référence toutes les applications scientifiques, outils enseignant et activités élèves dans index.html', () => {
    const expectedLinks = [
      './grapher/index.html',
      './tracker/index.html',
      './audio/index.html',
      './applets/schemas/index.html',
      './applets/electricite/index.html',
      './applets/optique/index.html',
      './applets/chromatographie/index.html',
      './applets/spectres/index.html',
      './applets/tableau/index.html',
      './applets/force/index.html'
    ];
    for (const rel of expectedLinks) {
      assert.ok(indexHtml.includes(rel), `Lien manquant dans index.html : ${rel}`);
      const fullPath = path.join(ROOT, rel.replace('./', ''));
      assert.ok(fs.existsSync(fullPath), `Cible de lien introuvable : ${rel}`);
    }
  });

  it('home.js sélectionne l’onglet PWA pour Android, iOS/iPadOS et ChromeOS dans la modale de téléchargement', () => {
    assert.match(homeJs, /const isChromeOS = userAgent\.includes\('cros'\)/);
    assert.match(homeJs, /if \(isAndroid \|\| isIOS \|\| isChromeOS\)/);
    assert.match(homeJs, /data-target="pwa-content"/);
    assert.match(homeJs, /data-target="linux-content"/);
    assert.match(homeJs, /data-target="macos-content"/);
    assert.match(homeJs, /data-target="windows-content"/);
  });

  it('activites/index.html redirige vers #activites si sessionStorage est indisponible', () => {
    assert.match(activitesHtml, /fallbackHash = '#activites'/);
    assert.match(activitesHtml, /window\.location\.replace\('\.\.\/' \+ window\.location\.search \+ fallbackHash\)/);
  });

  it('404.html redirige les raccourcis usuels vers les bonnes applications', () => {
    const shortcuts = ['/grapher', '/tracker', '/audio', '/schemas', '/electricite', '/optique', '/chromatographie', '/spectres', '/activites'];
    for (const sc of shortcuts) {
      assert.ok(notFoundHtml.includes(sc), `Raccourci ${sc} manquant dans 404.html`);
    }
  });
});

describe('Non-régression des parcours Outils Enseignant & Audio/Tracker', () => {
  it('applets/spectres/main.js échappe les attributs HTML (track.name, line.label) et masque le survol en export HD', () => {
    const spectresSrc = fs.readFileSync(path.join(ROOT, 'applets', 'spectres', 'main.js'), 'utf8');
    assert.match(spectresSrc, /const isHovered = !isExportingHD &&/);
    assert.match(spectresSrc, /String\(line\.label \|\| ''\)\.replace\(/);
    assert.match(spectresSrc, /String\(track\.name \|\| ''\)\.replace\(/);
  });

  it('audio/main.js protège les exports PW/CSV/RW3 et Envoyer vers Grapher contre une plage vide ou absente', () => {
    const audioSrc = fs.readFileSync(path.join(ROOT, 'audio', 'main.js'), 'utf8');
    assert.match(audioSrc, /if \(!active \|\| !active\.saveData\)/);
    const emptyRangeGuards = audioSrc.match(/if \(!series \|\| !series\[0\] \|\| !series\[0\]\.data \|\| series\[0\]\.data\.length === 0\)/g) || [];
    assert.equal(emptyRangeGuards.length, 2, 'Les deux flux (Sauvegarder et Envoyer vers Grapher) doivent bloquer les plages vides');
  });

  it('tracker/main.js réinitialise lastSavedHash au chargement d’une vidéo et sécurise #origin-frame-input', () => {
    const trackerSrc = fs.readFileSync(path.join(ROOT, 'tracker', 'main.js'), 'utf8');
    assert.match(trackerSrc, /lastSavedHash = null;\s*\n\s*player\.load\(/);
    assert.match(trackerSrc, /const maxFrames = measurement\.series\[0\]\?\.length \|\| 1;/);
  });
});
