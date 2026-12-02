import '../helpers/setup.mjs';
import { describe, it, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { downloadFile } from '../../common/common.js';
import VIDEOLIST from '../../tracker/modules/videolist.js';
import MEASUREMENT from '../../tracker/modules/measurement.js';
import { computeColumnWidth, applyResize } from '../../tracker/modules/layoutResizer.js';

describe('Corrections techniques - Vérification unitaire', () => {

  describe('1. layoutResizer (computeColumnWidth & applyResize)', () => {
    it('computeColumnWidth calcule et borne la largeur de colonne correctement', () => {
      // wrapper = 1000, clientX = 400, handleOffset = 26 => 1000 - 400 - 26 = 574px.
      // maxAllowed = 1000 - 520 = 480px => borne max à 480px
      const width1 = computeColumnWidth(1000, 400);
      assert.equal(width1, '480px');

      // wrapper = 1000, clientX = 800, handleOffset = 26 => 1000 - 800 - 26 = 174px => borne min à 285px
      const width2 = computeColumnWidth(1000, 800);
      assert.equal(width2, '285px');

      // Valeur intermédiaire valide
      // wrapper = 1000, clientX = 600, handleOffset = 26 => 1000 - 600 - 26 = 374px
      const width3 = computeColumnWidth(1000, 600);
      assert.equal(width3, '374px');
    });

    it('applyResize met à jour le premier enfant de right-column et appelle player.resize()', () => {
      const mockRightColumn = {
        children: [{ style: { width: '200px', flexGrow: 1 } }]
      };
      let resizeCalled = false;
      const mockPlayer = {
        resize: () => { resizeCalled = true; }
      };

      applyResize(mockRightColumn, '350px', mockPlayer);

      assert.equal(mockRightColumn.children[0].style.width, '350px');
      assert.equal(mockRightColumn.children[0].style.flexGrow, 0);
      assert.equal(resizeCalled, true);
    });
  });

  describe('2. measurement.updateTable (optimisation scaleX / scaleY)', () => {
    it('getOrientedScaleX et getOrientedScaleY ne sont appelés qu\'une seule fois lors de updateTable', () => {
      const measurement = new MEASUREMENT();
      
      // Simuler une table avec plusieurs lignes
      const rowCount = 20;
      measurement.tableBody = {
        children: Array.from({ length: rowCount }, () => ({}))
      };
      measurement.labelsCache = Array.from({ length: rowCount }, () => ({
        t: { textContent: '' },
        x: { 1: { textContent: '' } },
        y: { 1: { textContent: '' } }
      }));
      measurement.series = [
        Array.from({ length: rowCount }, (_, i) => i * 0.04), // t
        Object.assign(Array.from({ length: rowCount }, () => 10), { get: () => 1 }), // x1
        Object.assign(Array.from({ length: rowCount }, () => 20), { get: () => 2 })  // y1
      ];
      measurement.series[0].title = 't';
      measurement.series[1].title = 'x1';
      measurement.series[2].title = 'y1';
      measurement.originFrame = 0;

      let countScaleX = 0;
      let countScaleY = 0;
      measurement.scale = {
        update: () => {},
        origin: { x: 0, y: 0 },
        getOrientedScaleX: () => {
          countScaleX++;
          return 1;
        },
        getOrientedScaleY: () => {
          countScaleY++;
          return 1;
        }
      };

      measurement.updateTable();

      // scaleX et scaleY doivent être calculés 1 seule fois avant la boucle et non 20 fois
      assert.equal(countScaleX, 1, 'getOrientedScaleX doit être appelé exactement 1 fois');
      assert.equal(countScaleY, 1, 'getOrientedScaleY doit être appelé exactement 1 fois');
    });
  });

  describe('3. downloadFile (révocation de URL.createObjectURL)', () => {
    it('révoque l\'URL Blob via URL.revokeObjectURL avec setTimeout', async () => {
      const originalCreateObjectURL = URL.createObjectURL;
      const originalRevokeObjectURL = URL.revokeObjectURL;
      const originalCreateElementOverride = global.__createElementOverride;
      const originalSetTimeout = global.setTimeout;

      let createdUrl = null;
      let revokedUrl = null;
      let clickCalled = false;
      let scheduledCallback = null;
      let scheduledDelay = null;

      URL.createObjectURL = () => {
        createdUrl = 'blob:http://localhost/mock-uuid';
        return createdUrl;
      };

      URL.revokeObjectURL = (url) => {
        revokedUrl = url;
      };

      global.__createElementOverride = () => ({
        href: '',
        download: '',
        click: () => { clickCalled = true; }
      });

      global.setTimeout = (cb, delay) => {
        scheduledCallback = cb;
        scheduledDelay = delay;
        return { unref: () => {} };
      };

      try {
        await downloadFile('col1,col2\n1,2', 'csv', 'export_test');
        assert.equal(clickCalled, true);
        assert.equal(createdUrl, 'blob:http://localhost/mock-uuid');
        // Avant l'expiration du délai, l'URL n'est pas encore révoquée
        assert.equal(revokedUrl, null);
        assert.equal(scheduledDelay, 60000);
        assert.equal(typeof scheduledCallback, 'function');

        // Simulation de l'expiration du timeout
        scheduledCallback();

        assert.equal(revokedUrl, 'blob:http://localhost/mock-uuid');
      } finally {
        URL.createObjectURL = originalCreateObjectURL;
        URL.revokeObjectURL = originalRevokeObjectURL;
        global.__createElementOverride = originalCreateElementOverride;
        global.setTimeout = originalSetTimeout;
      }
    });

    it('ne duplique pas l\'extension si l\'utilisateur l\'a déjà saisie (ex: chute.pw)', async () => {
      const originalCreateObjectURL = URL.createObjectURL;
      const originalRevokeObjectURL = URL.revokeObjectURL;
      const originalCreateElementOverride = global.__createElementOverride;
      const downloadedNames = [];

      URL.createObjectURL = () => 'blob:mock';
      URL.revokeObjectURL = () => {};
      global.__createElementOverride = () => ({
        href: '',
        download: '',
        click() {
          downloadedNames.push(this.download);
        }
      });

      try {
        await downloadFile('data', 'pw', 'chute.pw');
        await downloadFile('data', 'pw', 'chute.PW');
        await downloadFile('data', 'csv', 'mesures.v1');
        assert.deepEqual(downloadedNames, ['chute.pw', 'chute.pw', 'mesures.v1.csv']);
      } finally {
        URL.createObjectURL = originalCreateObjectURL;
        URL.revokeObjectURL = originalRevokeObjectURL;
        global.__createElementOverride = originalCreateElementOverride;
      }
    });
  });

  describe('4. videolist.js (sécurisation JSON.parse et xhr.onerror)', () => {
    it('loadXHR enregistre un gestionnaire xhr.onerror qui logge l\'erreur sans crasher', () => {
      const videolist = new VIDEOLIST();
      let registeredOnError = null;

      const originalXHR = global.XMLHttpRequest;
      global.XMLHttpRequest = class {
        constructor() {
          this.onload = null;
          this.onerror = null;
          this.responseType = '';
        }
        open() {}
        send() {
          registeredOnError = this.onerror;
        }
      };

      let loggedError = false;
      const originalConsoleError = console.error;
      console.error = (...args) => {
        loggedError = true;
      };

      try {
        videolist.loadXHR('assets/list.json', 'text', () => {});
        assert.equal(typeof registeredOnError, 'function', 'loadXHR doit définir xhr.onerror');

        // Déclencher une erreur réseau
        assert.doesNotThrow(() => {
          registeredOnError(new Error('Network error'));
        });
        assert.equal(loggedError, true, 'xhr.onerror doit logger l\'erreur');
      } finally {
        global.XMLHttpRequest = originalXHR;
        console.error = originalConsoleError;
      }
    });

    it('init() capture une erreur de JSON.parse sans faire planter l\'application', () => {
      const videolist = new VIDEOLIST();

      const originalXHR = global.XMLHttpRequest;
      global.XMLHttpRequest = class {
        constructor() {
          this.onload = null;
          this.onerror = null;
          this.response = 'invalid json {[';
        }
        open() {}
        send() {
          if (this.onload) this.onload();
        }
      };

      let loggedError = false;
      const originalConsoleError = console.error;
      console.error = (...args) => {
        loggedError = true;
      };

      try {
        assert.doesNotThrow(() => {
          videolist.init('assets/corrupted.json');
        }, 'init ne doit pas lever d exception sur un JSON corrompu');
        assert.equal(loggedError, true, 'L\'erreur de parsing doit être loggée');
      } finally {
        global.XMLHttpRequest = originalXHR;
        console.error = originalConsoleError;
      }
    });

    it('loadXHR rejette une réponse HTTP 404 et déclenche le callback d\'erreur', () => {
      const videolist = new VIDEOLIST();
      const originalXHR = global.XMLHttpRequest;
      const originalConsoleError = console.error;
      let callbackCalled = false;
      let errorCalled = false;

      console.error = () => {};
      global.XMLHttpRequest = class {
        constructor() {
          this.status = 404;
          this.response = '<html>Not Found</html>';
        }
        open() {}
        send() {
          if (this.onload) this.onload();
        }
      };

      try {
        videolist.loadXHR('assets/missing.json', 'text', () => { callbackCalled = true; }, () => { errorCalled = true; });
        assert.equal(callbackCalled, false, 'Le callback de succès ne doit pas être appelé sur HTTP 404');
        assert.equal(errorCalled, true, 'Le callback d\'erreur doit être appelé sur HTTP 404');
      } finally {
        global.XMLHttpRequest = originalXHR;
        console.error = originalConsoleError;
      }
    });

    it('createIconText n\'ajoute pas .video-item ni dataset.path sur les dossiers', () => {
      const videolist = new VIDEOLIST();
      const originalCreateElementOverride = global.__createElementOverride;
      const createdAnchors = [];

      global.__createElementOverride = (tag) => {
        const classes = new Set();
        const el = {
          tagName: tag,
          dataset: {},
          classList: {
            add: (c) => classes.add(c),
            remove: (c) => classes.delete(c),
            contains: (c) => classes.has(c)
          },
          addEventListener: () => {},
          appendChild: () => {},
          append: () => {}
        };
        if (tag === 'a') createdAnchors.push(el);
        return el;
      };

      try {
        videolist.createIconText({ type: 'folder', title: 'Chutes' });
        videolist.createIconText({ type: 'video', title: 'Golf', path: 'chutes/chute-balle-golf.mp4', thumb: 'chutes/chute-balle-golf.jpg', description: 'desc' });

        const [folderAnchor, videoAnchor] = createdAnchors;
        assert.equal(folderAnchor.classList.contains('video-item'), false, 'Un dossier ne doit pas porter .video-item');
        assert.equal(folderAnchor.dataset.path, undefined, 'Un dossier ne doit pas recevoir dataset.path');
        assert.equal(videoAnchor.classList.contains('video-item'), true, 'Une vidéo doit porter .video-item');
        assert.equal(videoAnchor.dataset.path, 'chutes/chute-balle-golf.mp4');
      } finally {
        global.__createElementOverride = originalCreateElementOverride;
      }
    });
  });

});
