import '../helpers/setup.mjs';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import EXTRACTOR, { getSupportedVideoCodecs, formatUnsupportedCodecMessage } from '../../tracker/modules/extractor.js';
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

  it('cancelPendingAnalysis() stoppe la lecture en cours et libère demuxer, mp4boxfile et decoder', () => {
    const extractor = new EXTRACTOR();
    let demuxerDestroyed = false;
    let mp4Flushed = false;
    let decoderClosed = false;

    extractor.abortFlag = false;
    extractor._chunkQueue = [{}, {}];
    extractor.demuxer = { destroy: () => { demuxerDestroyed = true; } };
    extractor.mp4boxfile = { flush: () => { mp4Flushed = true; } };
    extractor.decoder = { state: 'configured', close: () => { decoderClosed = true; } };

    extractor.cancelPendingAnalysis();

    assert.equal(extractor.abortFlag, true);
    assert.equal(extractor._chunkQueue.length, 0);
    assert.equal(demuxerDestroyed, true);
    assert.equal(extractor.demuxer, null);
    assert.equal(mp4Flushed, true);
    assert.equal(extractor.mp4boxfile, null);
    assert.equal(decoderClosed, true);
    assert.equal(extractor.decoder, null);
  });

  it('révoque blobUrl et n\'écrit pas dans decodedVideo.frames si annulé pendant img.decode()', async () => {
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    const origImage = global.Image;
    const origOffscreenCanvas = global.OffscreenCanvas;

    const revoked = [];
    let resolveDecode;
    let decoderOutput;

    URL.createObjectURL = () => 'blob:pending-frame';
    URL.revokeObjectURL = (url) => { revoked.push(url); };
    global.Image = class {
      decode() {
        return new Promise((r) => { resolveDecode = r; });
      }
    };
    global.OffscreenCanvas = class {
      getContext() {
        return { save: () => {}, restore: () => {}, drawImage: () => {}, translate: () => {}, rotate: () => {} };
      }
      convertToBlob() {
        return Promise.resolve(new Blob(['img']));
      }
    };
    global.VideoDecoder = class {
      constructor({ output }) {
        decoderOutput = output;
        this.state = 'unconfigured';
      }
      configure() { this.state = 'configured'; }
      close() { this.state = 'closed'; }
    };

    try {
      const extractor = new EXTRACTOR();
      extractor.width = 640;
      extractor.height = 360;
      extractor.fps = 30;
      extractor.duration = 1;
      extractor.nbSamples = 2;
      extractor.config = { codec: 'avc1.42E01E', codedWidth: 640, codedHeight: 360 };
      extractor.checksizeCB = () => {};
      extractor.decodedVideoCB = () => {};
      extractor.mp4boxfile = { setExtractionOptions: () => {}, start: () => {}, flush: () => {} };

      extractor.extract();
      decoderOutput({
        timestamp: 0,
        duration: 33333,
        displayWidth: 640,
        displayHeight: 360,
        close: () => {}
      });

      // Attend que convertToBlob résolve et que img.decode() soit en attente
      await new Promise((r) => setTimeout(r, 15));

      // Annulation pendant img.decode()
      await extractor.triggerFinish(true);
      resolveDecode();
      await new Promise((r) => setTimeout(r, 15));

      assert.ok(revoked.includes('blob:pending-frame'), 'le blobUrl créé avant annulation doit être révoqué');
      assert.equal(extractor.decodedVideo.frames.length, 0, 'aucune frame ne doit être écrite après annulation');
    } finally {
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
      global.Image = origImage;
      global.OffscreenCanvas = origOffscreenCanvas;
    }
  });

  it('triggerFinish() compacte frames et timestamps sans trou undefined si une frame a échoué dans convertToBlob()', async () => {
    const extractor = new EXTRACTOR();
    let result = null;
    extractor.decodedVideoCB = (v) => { result = v; };
    extractor.decodedVideo = {
      duration: 1000,
      width: 640,
      height: 360,
      frames: [{ id: 1 }, undefined, { id: 3 }],
      timestamps: [0.1, 0.2, 0.3]
    };
    extractor._pendingBitmapsCount = 0;

    await extractor.triggerFinish(false);

    assert.ok(result);
    assert.equal(result.frames.length, 2);
    assert.equal(result.timestamps.length, 2);
    assert.deepEqual(result.frames.map((f) => f.id), [1, 3]);
    assert.ok(Math.abs(result.timestamps[0] - 0) < 1e-9);
    assert.ok(Math.abs(result.timestamps[1] - 0.2) < 1e-9);
  });

  it('formatUnsupportedCodecMessage affiche un conseil dédié H.265 / iPhone sur navigateur web', async () => {
    const firefoxLikeDecoder = {
      async isConfigSupported({ codec }) {
        return { supported: !codec.startsWith('hvc1') && !codec.startsWith('hev1') };
      }
    };

    const supported = await getSupportedVideoCodecs(firefoxLikeDecoder);
    assert.deepEqual(supported, ['H.264', 'VP9', 'AV1']);

    const msg = await formatUnsupportedCodecMessage('hvc1.1.6.L93.B0', firefoxLikeDecoder, { isElectron: false });
    assert.match(msg, /Codec vidéo H\.265 non supporté par votre navigateur \(hvc1\.1\.6\.L93\.B0\)/);
    assert.match(msg, /Chrome, Edge, Safari ou l'application PhyWeb/);
    assert.match(msg, /H\.264/);
    assert.match(msg, /iPhone/);
  });

  it('formatUnsupportedCodecMessage adapte le message H.265 dans Electron (sans renvoyer vers l\'application PhyWeb)', async () => {
    const msg = await formatUnsupportedCodecMessage('hev1.1.6.L93.B0', null, { isElectron: true });
    assert.match(msg, /Codec vidéo H\.265 non supporté par cet appareil \(hev1\.1\.6\.L93\.B0\)/);
    assert.match(msg, /H\.264/);
    assert.match(msg, /iPhone/);
    assert.ok(!msg.includes("l'application PhyWeb"));
  });

  it('formatUnsupportedCodecMessage adapte dynamiquement la liste des codecs supportés pour les autres codecs', async () => {
    const firefoxLikeDecoder = {
      async isConfigSupported({ codec }) {
        return { supported: !codec.startsWith('hvc1') && !codec.startsWith('hev1') };
      }
    };
    const msgFirefox = await formatUnsupportedCodecMessage('mp4v.20.9', firefoxLikeDecoder);
    assert.match(msgFirefox, /mp4v\.20\.9/);
    assert.match(msgFirefox, /H\.264, VP9, AV1/);
    assert.ok(!msgFirefox.includes('H.265'));

    const safariLikeDecoder = {
      async isConfigSupported({ codec }) {
        return { supported: codec.startsWith('avc1') || codec.startsWith('hvc1') };
      }
    };
    const msgSafari = await formatUnsupportedCodecMessage('vp09.00.10.08', safariLikeDecoder);
    assert.match(msgSafari, /vp09\.00\.10\.08/);
    assert.match(msgSafari, /H\.264, H\.265/);
    assert.ok(!msgSafari.includes('VP9'));
    assert.ok(!msgSafari.includes('AV1'));
  });

  it('formatUnsupportedCodecMessage propose H.264 par défaut si aucun probe ne répond', async () => {
    const msg = await formatUnsupportedCodecMessage('bad.codec', null);
    assert.match(msg, /bad\.codec/);
    assert.match(msg, /H\.264/);
  });

  it('_onReadyMP4Box transmet le message dédié H.265 à _abortWithError quand H.265 est rejeté', async () => {
    global.VideoDecoder = class {
      static async isConfigSupported({ codec }) {
        return { supported: codec.startsWith('avc1') || codec.startsWith('vp09') || codec.startsWith('av01') };
      }
    };

    const extractor = new EXTRACTOR();
    let abortMessage = null;
    extractor._abortWithError = (msg) => { abortMessage = msg; };
    extractor.mp4boxfile = { getTrackById: () => null };

    extractor._onReadyMP4Box({
      videoTracks: [{
        id: 1,
        codec: 'hvc1.1.6.L93.B0',
        nb_samples: 30,
        movie_duration: 1000,
        movie_timescale: 1000,
        video: { width: 1280, height: 720 }
      }]
    });

    await new Promise((r) => setTimeout(r, 30));

    assert.ok(abortMessage, '_abortWithError doit être appelé');
    assert.match(abortMessage, /Codec vidéo H\.265 non supporté/);
    assert.match(abortMessage, /iPhone/);
  });
});
