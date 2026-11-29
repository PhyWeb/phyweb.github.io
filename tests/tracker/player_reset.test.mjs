import '../helpers/setup.mjs';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import PLAYER from '../../tracker/modules/player.js';

describe('Tracker - Réinitialisation propre du lecteur (player.reset / checksizeCB)', () => {
  let player;
  let elements;
  let revokedUrls;
  let clearedCanvas;
  const originalQSOverride = global.__querySelectorOverride;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  const createMockElement = (initialClasses = []) => {
    const classes = new Set(initialClasses);
    return {
      innerHTML: '',
      textContent: '',
      style: { display: 'block' },
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        contains: (c) => classes.has(c)
      },
      addEventListener: () => {},
      removeEventListener: () => {}
    };
  };

  beforeEach(() => {
    revokedUrls = [];
    clearedCanvas = false;

    URL.revokeObjectURL = (url) => {
      revokedUrls.push(url);
    };

    elements = {
      '#empty-state-container': createMockElement(['is-hidden']),
      '#handler-wrapper': createMockElement([]),
      '#video-controls': createMockElement([]),
      '#magnifier-button': createMockElement(['is-active']),
      '#pause-button': createMockElement([]),
      '#play-button': createMockElement(['is-hidden']),
      '#frame-label': createMockElement([]),
      '.handler': createMockElement([]),
      '#canvas-shadow': createMockElement([]),
      '#segment-button': createMockElement([])
    };

    global.__querySelectorOverride = (sel) => elements[sel] || createMockElement();

    const mockCtx = {
      clearRect: () => { clearedCanvas = true; },
      drawImage: () => {},
      save: () => {},
      restore: () => {},
      beginPath: () => {},
      closePath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      stroke: () => {}
    };

    const canvasMock = {
      width: 640,
      height: 360,
      style: { display: 'block' },
      getContext: () => mockCtx,
      addEventListener: () => {},
      removeEventListener: () => {}
    };

    const mockMeasurement = {
      series: [[0, 0.04], [0.5, 0.6], [0.2, 0.3]],
      originFrame: 2,
      labelsCache: [{ t: {}, x: [], y: [] }],
      tableHead: { innerHTML: '<tr></tr>' },
      tableBody: { innerHTML: '<tr></tr>' },
      scale: {
        initCalled: false,
        init() { this.initCalled = true; },
        origin: { x: 0, y: 1, type: 'topright' },
        scaleSegment: { x1: 0.1, y1: 0.1, x2: 0.5, y2: 0.1 }
      }
    };

    player = new PLAYER({ offsetWidth: 800, offsetHeight: 600 }, canvasMock, mockMeasurement, {});
    player.decodedVideo = {
      width: 640,
      height: 360,
      duration: 1000,
      frames: [{ src: 'blob:frame-1' }, { src: 'blob:frame-2' }],
      timestamps: [0, 0.04]
    };
    player.currentFrame = 1;
    player.currentPoint = 2;
    player.frameStep = 3;
    player.magnifier = true;
  });

  afterEach(() => {
    URL.revokeObjectURL = originalRevokeObjectURL;
    global.__querySelectorOverride = originalQSOverride;
  });

  it('reset() libère les Blob URLs, remet decodedVideo à null, vide les mesures et réaffiche l\'écran d\'accueil', () => {
    player.reset();

    assert.deepEqual(revokedUrls, ['blob:frame-1', 'blob:frame-2']);
    assert.equal(player.decodedVideo, null);
    assert.equal(player.currentFrame, 0);
    assert.equal(player.currentPoint, 0);
    assert.equal(player.frameStep, 1);
    assert.equal(player.magnifier, false);
    assert.equal(clearedCanvas, true);

    assert.deepEqual(player.measurement.series, []);
    assert.equal(player.measurement.originFrame, 0);
    assert.equal(player.measurement.scale.initCalled, true);
    assert.equal(player.measurement.tableHead.innerHTML, '');
    assert.equal(player.measurement.tableBody.innerHTML, '');

    assert.equal(elements['#empty-state-container'].classList.contains('is-hidden'), false);
    assert.equal(elements['#handler-wrapper'].classList.contains('is-hidden'), true);
    assert.equal(elements['#video-controls'].classList.contains('is-hidden'), true);
    assert.equal(elements['#magnifier-button'].classList.contains('is-hidden'), true);
    assert.equal(elements['#magnifier-button'].classList.contains('is-active'), false);
    assert.equal(elements['.handler'].style.display, 'none');
    assert.equal(player.videoCanvas.style.display, 'none');
  });

  it('checksizeCB passé à extractor.checkSize déclenche player.reset() avant le décodage', () => {
    let capturedCheckSizeCB = null;
    player.extractor = {
      checkSize: (_file, checksizeCB) => {
        capturedCheckSizeCB = checksizeCB;
      }
    };

    player.load(new Blob(['video'], { type: 'video/mp4' }));
    assert.equal(typeof capturedCheckSizeCB, 'function');

    // Avant checksizeCB (ex: pendant la modale #file-size-modal), l'ancienne vidéo est encore intacte
    assert.notEqual(player.decodedVideo, null);

    // Au démarrage de extract(), checksizeCB libère et remet l'UI proprement à l'état initial
    capturedCheckSizeCB();
    assert.equal(player.decodedVideo, null);
    assert.deepEqual(revokedUrls, ['blob:frame-1', 'blob:frame-2']);
    assert.equal(elements['#empty-state-container'].classList.contains('is-hidden'), false);
  });

  it('updateScrubber() synchronise le slider (#frame-scrubber) et le marqueur originFrame', () => {
    const cssVars = {};
    const scrubber = {
      min: 0,
      max: 0,
      value: 0,
      style: {
        setProperty: (k, v) => { cssVars[k] = v; }
      }
    };
    const originMarker = createMockElement(['is-hidden']);
    elements['#frame-scrubber'] = scrubber;
    elements['#frame-scrubber-origin-marker'] = originMarker;

    player.decodedVideo = {
      width: 640,
      height: 360,
      duration: 1000,
      frames: [{}, {}, {}, {}, {}], // 5 frames -> max = 4
      timestamps: [0, 0.04, 0.08, 0.12, 0.16]
    };
    player.measurement.originFrame = 1;
    player.measurement.selectRow = () => {};
    player.drawFrame = () => {};

    player.setFrame(3);

    assert.equal(scrubber.min, 0);
    assert.equal(scrubber.max, 4);
    assert.equal(scrubber.value, 3);
    assert.equal(cssVars['--scrubber-progress'], '75%');
    assert.equal(cssVars['--scrubber-origin'], '25%');
    assert.equal(originMarker.classList.contains('is-hidden'), false, 'Le marqueur originFrame doit être visible quand originFrame > 0');

    // Si originFrame vaut 0, le marqueur est masqué
    player.measurement.originFrame = 0;
    player.setFrame(2);
    assert.equal(originMarker.classList.contains('is-hidden'), true);
    assert.equal(cssVars['--scrubber-origin'], '0%');
    assert.equal(cssVars['--scrubber-progress'], '50%');
  });
});
