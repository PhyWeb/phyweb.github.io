import '../helpers/setup.mjs';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import EXTRACTOR from '../../tracker/modules/extractor.js';
import PLAYER from '../../tracker/modules/player.js';

describe('Tracker - Gestion des erreurs de chargement et décodage vidéo (1.4)', () => {
  let mockElements;
  let originalQSOverride;
  let originalFetch;
  let originalVideoDecoder;
  let originalFileReader;

  const createMockElement = (id = '') => {
    const classes = new Set();
    return {
      id,
      value: '0',
      checked: false,
      style: {},
      innerHTML: '',
      removed: false,
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        contains: (c) => classes.has(c)
      },
      addEventListener: () => {},
      removeEventListener: () => {},
      remove() {
        this.removed = true;
      },
      appendChild: () => {},
      noUiSlider: {
        updateOptions: () => {},
        set: () => {}
      }
    };
  };

  beforeEach(() => {
    originalQSOverride = global.__querySelectorOverride;
    originalFetch = global.fetch;
    originalVideoDecoder = global.VideoDecoder;
    originalFileReader = global.FileReader;

    mockElements = {
      '#new-modal': createMockElement('new-modal'),
      '#checksize-loading-modal': createMockElement('checksize-loading-modal'),
      '#extract-loading-modal': createMockElement('extract-loading-modal'),
      '#checksize-progress': createMockElement('checksize-progress'),
      '#def-size-input': createMockElement('def-size-input'),
      '#fps-size-input': createMockElement('fps-size-input'),
      '#duration-size-input': createMockElement('duration-size-input'),
      '#duration-size-inputs': createMockElement('duration-size-inputs'),
      '#start-size-input': createMockElement('start-size-input'),
      '#end-size-input': createMockElement('end-size-input'),
      '#size-label': createMockElement('size-label'),
      '#open-resized-video': createMockElement('open-resized-video'),
      '#file-size-modal': createMockElement('file-size-modal')
    };

    global.__querySelectorOverride = (sel) => mockElements[sel] || createMockElement();
  });

  afterEach(() => {
    global.__querySelectorOverride = originalQSOverride;
    global.fetch = originalFetch;
    global.VideoDecoder = originalVideoDecoder;
    global.FileReader = originalFileReader;
  });

  it('player.load(url) gère proprement une réponse HTTP 404 sans appeler checkSize', async () => {
    let checkSizeCalled = false;
    global.fetch = async () => ({
      ok: false,
      status: 404,
      statusText: 'Not Found',
      blob: async () => new Blob(['<html>404</html>'], { type: 'text/html' })
    });

    const canvasMock = {
      width: 640,
      height: 360,
      style: {},
      getContext: () => ({ clearRect: () => {} }),
      addEventListener: () => {},
      removeEventListener: () => {}
    };
    const player = new PLAYER({ offsetWidth: 640, offsetHeight: 360 }, canvasMock, null, {
      checkSize: () => { checkSizeCalled = true; }
    });

    player.load('assets/introuvable.mp4');
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(checkSizeCalled, false, 'checkSize ne doit pas être appelé sur une 404');
    assert.equal(mockElements['#new-modal'].classList.contains('is-active'), true, '#new-modal doit être rouvert');
  });

  it('player.load(url) gère proprement une erreur réseau (fetch rejeté)', async () => {
    let checkSizeCalled = false;
    global.fetch = async () => {
      throw new TypeError('Failed to fetch');
    };

    const canvasMock = {
      width: 640,
      height: 360,
      style: {},
      getContext: () => ({ clearRect: () => {} }),
      addEventListener: () => {},
      removeEventListener: () => {}
    };
    const player = new PLAYER({ offsetWidth: 640, offsetHeight: 360 }, canvasMock, null, {
      checkSize: () => { checkSizeCalled = true; }
    });

    player.load('assets/offline.mp4');
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(checkSizeCalled, false);
    assert.equal(mockElements['#new-modal'].classList.contains('is-active'), true);
  });

  it('_checkSizeMP4Box ferme la modale de chargement si un faux fichier .mp4 ne déclenche jamais onReady', async () => {
    global.FileReader = class MockFileReader {
      readAsArrayBuffer(blob) {
        blob.arrayBuffer().then((buf) => {
          if (this.onload) {
            this.onload({ target: { error: null, result: buf } });
          }
        });
      }
    };

    const extractor = new EXTRACTOR();
    const fakeMp4 = new Blob(['<html>Ce n est pas un MP4</html>'], { type: 'video/mp4' });
    extractor._checkSizeMP4Box(fakeMp4);

    await new Promise((r) => setTimeout(r, 40));

    assert.equal(extractor.abortFlag, true, 'abortFlag doit être activé');
    assert.equal(mockElements['#checksize-loading-modal'].removed, true, 'la modale de chargement doit être fermée');
    assert.equal(mockElements['#new-modal'].classList.contains('is-active'), true, '#new-modal doit être rouvert');
  });

  it('_onReadyMP4Box rejette un codec non supporté via VideoDecoder.isConfigSupported', async () => {
    global.VideoDecoder = class {
      static async isConfigSupported() {
        return { supported: false };
      }
    };

    const extractor = new EXTRACTOR();
    let finalizeCalled = false;
    extractor._finalizeCheckSize = () => { finalizeCalled = true; };
    extractor.mp4boxfile = { getTrackById: () => null };

    extractor._onReadyMP4Box({
      videoTracks: [{
        id: 1,
        codec: 'hev1.unsupported',
        nb_samples: 30,
        movie_duration: 1000,
        movie_timescale: 1000,
        video: { width: 1280, height: 720 }
      }]
    });

    await new Promise((r) => setTimeout(r, 20));

    assert.equal(finalizeCalled, false, '_finalizeCheckSize ne doit pas être appelé');
    assert.equal(extractor.abortFlag, true);
    assert.equal(mockElements['#new-modal'].classList.contains('is-active'), true);
  });

  it('extract() capture une erreur synchrone de VideoDecoder.configure() sans figer la modale', () => {
    let closed = false;
    global.VideoDecoder = class {
      constructor() {
        this.state = 'unconfigured';
      }
      configure() {
        const err = new Error('Unsupported codec');
        err.name = 'NotSupportedError';
        throw err;
      }
      close() {
        this.state = 'closed';
        closed = true;
      }
    };

    const extractor = new EXTRACTOR();
    extractor.width = 640;
    extractor.height = 360;
    extractor.fps = 30;
    extractor.duration = 2;
    extractor.config = { codec: 'bad.codec', codedWidth: 640, codedHeight: 360 };
    extractor.checksizeCB = () => {};
    extractor.decodedVideoCB = () => {};
    extractor.mp4boxfile = { setExtractionOptions: () => {}, start: () => {}, flush: () => {} };

    assert.doesNotThrow(() => {
      extractor.extract();
    });

    assert.equal(closed, true, 'le décodeur doit être fermé');
    assert.equal(extractor._isCanceled, true, 'triggerFinish(true) doit avoir annulé l extraction');
    assert.equal(mockElements['#extract-loading-modal'].removed, true, 'la modale de décodage doit être retirée');
    assert.equal(mockElements['#new-modal'].classList.contains('is-active'), true);
  });

  it('extract() en mode WebDemuxer capture une erreur asynchrone de reader.read() dans processStream', async () => {
    let destroyed = false;
    global.VideoDecoder = class {
      constructor() {
        this.state = 'unconfigured';
        this.decodeQueueSize = 0;
      }
      configure() {
        this.state = 'configured';
      }
      close() {
        this.state = 'closed';
      }
    };

    const extractor = new EXTRACTOR();
    extractor.demuxerType = 'web-demuxer';
    extractor.width = 640;
    extractor.height = 360;
    extractor.fps = 30;
    extractor.duration = 2;
    extractor.config = { codec: 'vp09.00.10.08', codedWidth: 640, codedHeight: 360 };
    extractor.checksizeCB = () => {};
    extractor.decodedVideoCB = () => {};
    extractor.demuxer = {
      read: () => ({
        getReader: () => ({
          read: async () => {
            throw new Error('Flux corrompu');
          }
        })
      }),
      destroy: () => {
        destroyed = true;
      }
    };

    extractor.extract();
    await new Promise((r) => setTimeout(r, 30));

    assert.equal(extractor._isCanceled, true, 'triggerFinish(true) doit être appelé');
    assert.equal(destroyed, true, 'le demuxer doit être détruit');
    assert.equal(mockElements['#extract-loading-modal'].removed, true, 'la modale doit être fermée');
    assert.equal(mockElements['#new-modal'].classList.contains('is-active'), true);
  });
});
