import '../helpers/setup.mjs';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import EXTRACTOR from '../../tracker/modules/extractor.js';

describe('Tracker - Robustesse de la détection de piste vidéo dans EXTRACTOR.onReady', () => {
  let mockElements;
  let originalQSOverride;
  let originalQSAllOverride;

  const createMockElement = (id = '') => {
    const classes = new Set();
    const listeners = {};
    return {
      id,
      value: '0',
      checked: false,
      style: {},
      innerHTML: '',
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        contains: (c) => classes.has(c)
      },
      addEventListener: (type, fn) => {
        if (!listeners[type]) listeners[type] = [];
        listeners[type].push(fn);
      },
      remove: function () {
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
    mockElements = {
      '#new-modal': createMockElement('new-modal'),
      '#checksize-loading-modal': createMockElement('checksize-loading-modal'),
      '#def-size-input': createMockElement('def-size-input'),
      '#fps-size-input': createMockElement('fps-size-input'),
      '#duration-size-input': createMockElement('duration-size-input'),
      '#duration-size-inputs': createMockElement('duration-size-inputs'),
      '#size-label': createMockElement('size-label'),
      '#open-resized-video': createMockElement('open-resized-video'),
      '#file-size-modal': createMockElement('file-size-modal'),
      '#def-size-label': createMockElement('def-size-label'),
      '#fps-size-label': createMockElement('fps-size-label'),
      '#duration-size-label': createMockElement('duration-size-label'),
      '#file-slider': createMockElement('file-slider'),
      '#start-size-input': createMockElement('start-size-input'),
      '#end-size-input': createMockElement('end-size-input')
    };

    originalQSOverride = global.__querySelectorOverride;
    originalQSAllOverride = global.__querySelectorAllOverride;

    global.__querySelectorOverride = (sel) => mockElements[sel] || createMockElement();
    global.__querySelectorAllOverride = () => [];
  });

  afterEach(() => {
    global.__querySelectorOverride = originalQSOverride;
    global.__querySelectorAllOverride = originalQSAllOverride;
  });

  it('ne doit pas crasher et doit interrompre l extraction si _info est null ou vide', () => {
    const extractor = new EXTRACTOR();
    extractor.abortFlag = false;
    mockElements['#new-modal'].classList.remove('is-active');

    assert.doesNotThrow(() => {
      extractor._onReadyMP4Box(null);
    });

    assert.equal(extractor.abortFlag, true, 'abortFlag doit être activé pour stopper readBlock');
    assert.equal(mockElements['#new-modal'].classList.contains('is-active'), true, '#new-modal doit être ouvert');
    assert.equal(mockElements['#checksize-loading-modal'].removed, true, 'le modal de chargement doit être supprimé');
  });

  it('ne doit pas crasher et doit interrompre l extraction si _info ne contient aucune piste vidéo (fichier audio ou conteneur vide)', () => {
    const extractor = new EXTRACTOR();
    extractor.abortFlag = false;
    mockElements['#new-modal'].classList.remove('is-active');

    assert.doesNotThrow(() => {
      extractor._onReadyMP4Box({ videoTracks: [] });
    });

    assert.equal(extractor.abortFlag, true, 'abortFlag doit être activé');
    assert.equal(mockElements['#new-modal'].classList.contains('is-active'), true);
  });

  it('ne doit pas crasher sur this.track.video.height si un conteneur altéré contient une piste sans objet video', () => {
    const extractor = new EXTRACTOR();
    extractor.abortFlag = false;
    mockElements['#new-modal'].classList.remove('is-active');

    // Cas typique de conteneur corrompu : track présente mais sans métadonnées vidéo valides
    const corruptedInfo = {
      videoTracks: [
        {
          id: 1,
          codec: 'avc1.4d401f',
          nb_samples: 100
          // video: undefined
        }
      ]
    };

    assert.doesNotThrow(() => {
      extractor._onReadyMP4Box(corruptedInfo);
    });

    assert.equal(extractor.abortFlag, true, 'abortFlag doit être positionné à true');
    assert.equal(mockElements['#new-modal'].classList.contains('is-active'), true, '#new-modal doit être ouvert');
  });

  it('ne doit pas crasher si video.height ou video.width vaut 0 ou est invalide', () => {
    const extractor = new EXTRACTOR();
    extractor.abortFlag = false;
    mockElements['#new-modal'].classList.remove('is-active');

    const invalidDimensionsInfo = {
      videoTracks: [
        {
          id: 1,
          video: { width: 0, height: 0 }
        }
      ]
    };

    assert.doesNotThrow(() => {
      extractor._onReadyMP4Box(invalidDimensionsInfo);
    });

    assert.equal(extractor.abortFlag, true, 'abortFlag doit être activé en cas de dimensions nulles');
    assert.equal(mockElements['#new-modal'].classList.contains('is-active'), true);
  });

  it('doit sécuriser getDescription et les calculs temporels si getTrackById renvoie null ou si timescale = 0', () => {
    const extractor = new EXTRACTOR();
    extractor.abortFlag = false;
    extractor.extract = () => {}; // Eviter l'extraction réelle dans ce test

    extractor.mp4boxfile = {
      getTrackById: () => null // getTrackById renvoie null
    };

    const validVideoCorruptedTimescale = {
      videoTracks: [
        {
          id: 1,
          codec: 'avc1',
          nb_samples: 50,
          movie_duration: 1000,
          movie_timescale: 0, // timescale nul !
          video: { width: 640, height: 480 }
        }
      ]
    };

    assert.doesNotThrow(() => {
      extractor._onReadyMP4Box(validVideoCorruptedTimescale);
    });

    assert.equal(extractor.height, 480);
    assert.equal(extractor.width, 640);
    assert.equal(Number.isFinite(extractor.duration), true, 'La durée doit rester un nombre fini');
    assert.equal(Number.isFinite(extractor.fps), true, 'Le fps doit rester un nombre fini');
    assert.equal(extractor.config.description, undefined, 'description doit être undefined sans exception');
  });

  it('doit initialiser correctement la piste vidéo dans le cas nominal', () => {
    const extractor = new EXTRACTOR();
    let extractCalled = false;
    extractor.extract = () => { extractCalled = true; };

    extractor.mp4boxfile = {
      getTrackById: () => ({
        mdia: {
          minf: {
            stbl: {
              stsd: {
                entries: []
              }
            }
          }
        }
      })
    };

    const nominalInfo = {
      videoTracks: [
        {
          id: 1,
          codec: 'avc1.42E01E',
          nb_samples: 60,
          movie_duration: 2000,
          movie_timescale: 1000,
          video: { width: 1920, height: 1080 }
        }
      ]
    };

    extractor._onReadyMP4Box(nominalInfo);

    assert.equal(extractor.height, 1080);
    assert.equal(extractor.width, 1920);
    assert.equal(extractor.duration, 2);
    assert.equal(extractor.fps, 30);
    assert.equal(extractor.config.codec, 'avc1.42E01E');
    assert.equal(extractor.config.codedHeight, 1080);
    assert.equal(extractor.config.codedWidth, 1920);
    assert.equal(extractCalled, true, 'extract doit être appelé si la taille est inférieure au seuil');
  });
  it('doit inverser width et height si la rotation est de 90', () => {
    const extractor = new EXTRACTOR();
    extractor.extract = () => {};
    extractor.mp4boxfile = { getTrackById: () => ({ mdia: { minf: { stbl: { stsd: { entries: [] } } } } }) };
    const info = {
      videoTracks: [{
        id: 1, codec: 'avc1', nb_samples: 60, movie_duration: 2000, movie_timescale: 1000,
        video: { width: 1920, height: 1080 },
        matrix: [0, 1, 0, 0, 0, 0, 0, 0, 0] // 90 degrees
      }]
    };
    extractor._onReadyMP4Box(info);
    assert.equal(extractor.rotation, 90);
    assert.equal(extractor.width, 1080);
    assert.equal(extractor.height, 1920);
  });

  it('doit inverser width et height si la rotation est de 270 avec une vidéo au format portrait à l origine', () => {
    const extractor = new EXTRACTOR();
    extractor.extract = () => {};
    extractor.mp4boxfile = { getTrackById: () => ({ mdia: { minf: { stbl: { stsd: { entries: [] } } } } }) };
    const info = {
      videoTracks: [{
        id: 1, codec: 'avc1', nb_samples: 60, movie_duration: 2000, movie_timescale: 1000,
        video: { width: 1080, height: 1920 }, // Portrait
        matrix: [0, -1, 0, 0, 0, 0, 0, 0, 0] // 270 degrees
      }]
    };
    extractor._onReadyMP4Box(info);
    assert.equal(extractor.rotation, 270);
    assert.equal(extractor.width, 1920, 'La largeur cible doit devenir 1920 (ancienne hauteur)');
    assert.equal(extractor.height, 1080, 'La hauteur cible doit devenir 1080 (ancienne largeur)');
  });

  it('WebDemuxer : doit inverser le signe de Display Matrix (ex. -90 anti-horaire => 90 horaire)', async () => {
    const origVideoDecoder = global.VideoDecoder;
    global.VideoDecoder = {
      isConfigSupported: async () => ({ supported: true })
    };
    try {
      const extractor = new EXTRACTOR();
      extractor._finalizeCheckSize = () => {};
      extractor.demuxer = {
        getMediaInfo: async () => ({
          duration: 2,
          streams: [{
            codec_type_string: 'video',
            width: 1920,
            height: 1080,
            nb_frames: '60',
            duration: 2,
            side_data_list: [{ side_data_type: 'Display Matrix', rotation: -90 }]
          }]
        }),
        getDecoderConfig: async () => ({ codec: 'avc1.42E01E', codedWidth: 1920, codedHeight: 1080 })
      };

      await extractor._onReadyWebDemuxer();

      assert.equal(extractor.rotation, 90);
      assert.equal(extractor.width, 1080);
      assert.equal(extractor.height, 1920);
    } finally {
      global.VideoDecoder = origVideoDecoder;
    }
  });

  it('WebDemuxer : doit conserver la convention horaire pour tags.rotate (90 => 90)', async () => {
    const origVideoDecoder = global.VideoDecoder;
    global.VideoDecoder = {
      isConfigSupported: async () => ({ supported: true })
    };
    try {
      const extractor = new EXTRACTOR();
      extractor._finalizeCheckSize = () => {};
      extractor.demuxer = {
        getMediaInfo: async () => ({
          duration: 2,
          streams: [{
            codec_type_string: 'video',
            width: 1920,
            height: 1080,
            nb_frames: '60',
            duration: 2,
            tags: { rotate: '90' }
          }]
        }),
        getDecoderConfig: async () => ({ codec: 'avc1.42E01E', codedWidth: 1920, codedHeight: 1080 })
      };

      await extractor._onReadyWebDemuxer();

      assert.equal(extractor.rotation, 90);
      assert.equal(extractor.width, 1080);
      assert.equal(extractor.height, 1920);
    } finally {
      global.VideoDecoder = origVideoDecoder;
    }
  });

  it('WebDemuxer : doit extraire le FPS depuis avg_frame_rate / r_frame_rate quand nb_frames est absent (WebM/MKV)', async () => {
    const origVideoDecoder = global.VideoDecoder;
    global.VideoDecoder = {
      isConfigSupported: async () => ({ supported: true })
    };
    try {
      const extractor = new EXTRACTOR();
      extractor._finalizeCheckSize = () => {};
      extractor.demuxer = {
        getMediaInfo: async () => ({
          duration: 4,
          streams: [{
            codec_type_string: 'video',
            width: 1280,
            height: 720,
            nb_frames: '0',
            avg_frame_rate: '60/1',
            r_frame_rate: '60/1',
            duration: 4
          }]
        }),
        getDecoderConfig: async () => ({ codec: 'vp09.00.10.08', codedWidth: 1280, codedHeight: 720 })
      };

      await extractor._onReadyWebDemuxer();

      assert.equal(extractor.nbSamples, 0);
      assert.equal(extractor.fps, 60);
    } finally {
      global.VideoDecoder = origVideoDecoder;
    }
  });

  it('extract() calcule une progression cohérente pour WebM sans nb_frames et avec fpsReduction', () => {
    const origVideoDecoder = global.VideoDecoder;
    const origOffscreenCanvas = global.OffscreenCanvas;
    let decoderOutput;
    const progressEl = { value: 0 };
    const prevOverride = global.__querySelectorOverride;

    mockElements['#extract-decode-progress'] = progressEl;
    global.__querySelectorOverride = (sel) => mockElements[sel] || createMockElement();

    global.OffscreenCanvas = class {
      getContext() {
        return { save: () => {}, restore: () => {}, drawImage: () => {}, translate: () => {}, rotate: () => {} };
      }
      convertToBlob() {
        return new Promise(() => {});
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
      // Cas 1 : WebM sans nb_frames (nbSamples = 0, duration = 2s) -> progression temporelle (pas 100% dès la 1re image)
      const extractorWebM = new EXTRACTOR();
      extractorWebM.width = 640;
      extractorWebM.height = 360;
      extractorWebM.fps = 30;
      extractorWebM.duration = 2;
      extractorWebM.nbSamples = 0;
      extractorWebM.config = { codec: 'vp09.00.10.08', codedWidth: 640, codedHeight: 360 };
      extractorWebM.checksizeCB = () => {};
      extractorWebM.decodedVideoCB = () => {};
      extractorWebM.mp4boxfile = { setExtractionOptions: () => {}, start: () => {}, flush: () => {} };

      extractorWebM.extract();
      decoderOutput({ timestamp: 0, duration: 100000, displayWidth: 640, displayHeight: 360, close: () => {} });
      assert.equal(progressEl.value, 5, 'La progression WebM à 0.1s/2s doit être 5% et non 100%');

      // Cas 2 : MP4 avec fpsReduction = true (nbSamples = 4) -> ne plafonne pas à 50%
      mockElements['#fps-size-input'].checked = true;
      const extractorFps = new EXTRACTOR();
      extractorFps.width = 640;
      extractorFps.height = 360;
      extractorFps.fps = 30;
      extractorFps.duration = 2;
      extractorFps.nbSamples = 4;
      extractorFps.config = { codec: 'avc1.42E01E', codedWidth: 640, codedHeight: 360 };
      extractorFps.checksizeCB = () => {};
      extractorFps.decodedVideoCB = () => {};
      extractorFps.mp4boxfile = { setExtractionOptions: () => {}, start: () => {}, flush: () => {} };

      extractorFps.extract();
      decoderOutput({ timestamp: 0, duration: 33333, displayWidth: 640, displayHeight: 360, close: () => {} });      // #1 gardée (25%)
      decoderOutput({ timestamp: 33333, duration: 33333, displayWidth: 640, displayHeight: 360, close: () => {} });  // #2 ignorée
      decoderOutput({ timestamp: 66666, duration: 33333, displayWidth: 640, displayHeight: 360, close: () => {} });  // #3 gardée (75%)
      assert.equal(progressEl.value, 75, 'Avec fpsReduction, la 3e image sur 4 doit afficher 75% (et non 50%)');
    } finally {
      global.VideoDecoder = origVideoDecoder;
      global.OffscreenCanvas = origOffscreenCanvas;
      global.__querySelectorOverride = prevOverride;
    }
  });
});
