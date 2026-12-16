import '../helpers/setup.mjs';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExchangeManager from '../../common/modules/ExchangeManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');

describe('ExchangeManager - Mode Web (pop-ups et fermeture IndexedDB)', () => {
  let originalOpen;
  let originalElectronAPI;
  let originalGetDB;
  let dbClosed;
  let storedPayload;

  beforeEach(() => {
    originalOpen = global.window.open;
    originalElectronAPI = global.window.electronAPI;
    originalGetDB = ExchangeManager._getDB;
    global.window.electronAPI = undefined;
    dbClosed = false;
    storedPayload = null;

    ExchangeManager._getDB = async () => ({
      transaction: () => {
        const tx = {
          objectStore: () => ({
            put: (payload) => {
              const req = {};
              queueMicrotask(() => {
                storedPayload = payload;
                req.onsuccess?.();
                tx.oncomplete?.();
              });
              return req;
            }
          })
        };
        return tx;
      },
      close: () => {
        dbClosed = true;
      }
    });
  });

  afterEach(() => {
    global.window.open = originalOpen;
    global.window.electronAPI = originalElectronAPI;
    ExchangeManager._getDB = originalGetDB;
  });

  it('ouvre l\'onglet de manière synchrone avant l\'écriture IndexedDB, le redirige après et ferme la connexion DB', async () => {
    const events = [];
    const fakeTab = {
      closed: false,
      location: { href: '' },
      close: () => { fakeTab.closed = true; }
    };

    global.window.open = (url, target) => {
      events.push(`open:${url}:${target}`);
      return fakeTab;
    };

    const origGetDB = ExchangeManager._getDB;
    ExchangeManager._getDB = async () => {
      events.push('getDB');
      return origGetDB();
    };

    await ExchangeManager.sendToGrapher('{"version":"3.0"}', '../grapher/index.html');

    assert.equal(events[0], 'open::_blank', 'window.open doit être appelé de façon synchrone avant _getDB');
    assert.equal(events[1], 'getDB');
    assert.equal(storedPayload, '{"version":"3.0"}');
    assert.equal(fakeTab.location.href, '../grapher/index.html');
    assert.equal(dbClosed, true, 'la connexion IndexedDB doit être fermée');
  });

  it('ferme l\'onglet vierge ouvert et la DB si l\'écriture IndexedDB échoue', async () => {
    let tabClosed = false;
    const fakeTab = {
      closed: false,
      location: { href: '' },
      close: () => {
        tabClosed = true;
        fakeTab.closed = true;
      }
    };
    global.window.open = () => fakeTab;
    ExchangeManager._getDB = async () => ({
      transaction: () => ({
        objectStore: () => ({
          put: () => {
            const req = {};
            queueMicrotask(() => req.onerror?.(new Error('QuotaExceededError')));
            return req;
          }
        })
      }),
      close: () => { dbClosed = true; }
    });

    await ExchangeManager.sendToGrapher('{"version":"3.0"}');

    assert.equal(tabClosed, true, 'l\'onglet vierge doit être fermé en cas d\'erreur IDB');
    assert.equal(dbClosed, true, 'la connexion DB doit être fermée même en cas d\'erreur');
  });

  it('gère proprement un blocage de pop-up (window.open renvoie null) sans lever d\'exception', async () => {
    let openCalls = 0;
    global.window.open = () => {
      openCalls++;
      return null;
    };

    await assert.doesNotReject(async () => {
      await ExchangeManager.sendToGrapher('{"version":"3.0"}');
    });

    assert.equal(openCalls, 2);
    assert.equal(dbClosed, true);
  });

  it('attend tx.oncomplete (et pas seulement request.onsuccess) avant de rediriger l\'onglet', async () => {
    let triggerComplete;
    const fakeTab = {
      closed: false,
      location: { href: '' },
      close: () => { fakeTab.closed = true; }
    };
    global.window.open = () => fakeTab;

    ExchangeManager._getDB = async () => ({
      transaction: () => {
        const tx = {
          objectStore: () => ({
            put: (payload) => {
              const req = {};
              queueMicrotask(() => {
                storedPayload = payload;
                req.onsuccess?.();
                triggerComplete = () => tx.oncomplete?.();
              });
              return req;
            }
          })
        };
        return tx;
      },
      close: () => { dbClosed = true; }
    });

    const sendPromise = ExchangeManager.sendToGrapher('{"version":"3.0"}', '../grapher/index.html');
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(fakeTab.location.href, '', 'ne doit pas rediriger avant tx.oncomplete');
    assert.equal(dbClosed, false, 'ne doit pas fermer la DB avant tx.oncomplete');

    triggerComplete();
    await sendPromise;

    assert.equal(fakeTab.location.href, '../grapher/index.html');
    assert.equal(dbClosed, true);
  });

  it('attend tx.oncomplete dans checkStartupData après store.delete avant d\'invoquer le callback', async () => {
    let triggerComplete;
    let deletedKey = null;
    let receivedData = null;

    ExchangeManager._getDB = async () => ({
      transaction: () => {
        const tx = {
          objectStore: () => ({
            get: () => {
              const req = { result: '{"version":"3.0"}' };
              queueMicrotask(() => {
                req.onsuccess?.();
                triggerComplete = () => tx.oncomplete?.();
              });
              return req;
            },
            delete: (key) => {
              deletedKey = key;
              return {};
            }
          })
        };
        return tx;
      },
      close: () => { dbClosed = true; }
    });

    const checkPromise = ExchangeManager.checkStartupData((data) => {
      receivedData = data;
    });
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(deletedKey, ExchangeManager.STORAGE_KEY);
    assert.equal(receivedData, null, 'ne doit pas appeler le callback avant tx.oncomplete');

    triggerComplete();
    await checkPromise;

    assert.equal(receivedData, '{"version":"3.0"}');
    assert.equal(dbClosed, true);
  });
});

describe('ExchangeManager & manifest.webmanifest — Association de fichiers PWA (.pw / .pws)', () => {
  let originalElectronAPI;
  let originalLaunchQueue;
  let originalGetDB;
  let originalLocation;
  let storeMap;

  beforeEach(() => {
    originalElectronAPI = global.window.electronAPI;
    originalLaunchQueue = global.window.launchQueue;
    originalGetDB = ExchangeManager._getDB;
    originalLocation = global.window.location;
    global.window.electronAPI = undefined;
    global.window.launchQueue = undefined;
    storeMap = new Map();

    ExchangeManager._getDB = async () => ({
      transaction: () => {
        const tx = {
          objectStore: () => ({
            put: (payload, key) => {
              const req = {};
              queueMicrotask(() => {
                storeMap.set(key, payload);
                req.onsuccess?.();
                tx.oncomplete?.();
              });
              return req;
            },
            get: (key) => {
              const req = { result: storeMap.get(key) };
              queueMicrotask(() => {
                req.onsuccess?.();
                tx.oncomplete?.();
              });
              return req;
            },
            delete: (key) => {
              storeMap.delete(key);
              return {};
            }
          })
        };
        return tx;
      },
      close: () => {}
    });
  });

  afterEach(() => {
    global.window.electronAPI = originalElectronAPI;
    global.window.launchQueue = originalLaunchQueue;
    global.window.location = originalLocation;
    ExchangeManager._getDB = originalGetDB;
  });

  it('manifest.webmanifest déclare file_handlers pour .pw et .pws', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'manifest.webmanifest'), 'utf-8'));
    assert.ok(Array.isArray(manifest.file_handlers), 'file_handlers doit être un tableau');
    const pwHandler = manifest.file_handlers.find((h) =>
      Object.values(h.accept || {}).some((exts) => exts.includes('.pw'))
    );
    const pwsHandler = manifest.file_handlers.find((h) =>
      Object.values(h.accept || {}).some((exts) => exts.includes('.pws'))
    );
    assert.ok(pwHandler, 'file_handler pour .pw manquant');
    assert.equal(pwHandler.action, './grapher/');
    assert.ok(pwsHandler, 'file_handler pour .pws manquant');
    assert.equal(pwsHandler.action, './');
  });

  it('resolvePhyWebTarget oriente .pw vers Grapher et .pws vers Chimie ou Électricité', () => {
    assert.equal(ExchangeManager.resolvePhyWebTarget('mesures.pw', '{}'), './grapher/index.html');
    assert.equal(ExchangeManager.resolvePhyWebTarget('montage.pws', '{"app":"PhyWeb-Schemas"}'), './applets/schemas/index.html');
    assert.equal(ExchangeManager.resolvePhyWebTarget('circuit.pws', '{"app":"PhyWeb-Electricite"}'), './applets/electricite/index.html');
    assert.equal(ExchangeManager.resolvePhyWebTarget('corrompu.pws', '{invalid'), './applets/schemas/index.html');
  });

  it('checkStartupData lit un fichier .pw transmis via window.launchQueue (en retirant le BOM)', async () => {
    let consumer = null;
    global.window.launchQueue = {
      setConsumer: (fn) => { consumer = fn; }
    };

    let received = null;
    await ExchangeManager.checkStartupData((data, options) => {
      received = { data, options };
    });

    assert.equal(typeof consumer, 'function');
    await consumer({
      files: [{
        getFile: async () => ({
          name: 'chute.pw',
          text: async () => '\uFEFF{"version":"3.0"}'
        })
      }]
    });

    assert.deepEqual(received, {
      data: '{"version":"3.0"}',
      options: { markAsSaved: true, fileName: 'chute.pw' }
    });
  });

  it('routeLaunchedFile stocke un .pws Électricité dans IndexedDB et redirige vers applets/electricite/', async () => {
    let redirectedTo = null;
    global.window.location = {
      protocol: 'https:',
      origin: 'https://phyweb.fr',
      href: 'https://phyweb.fr/',
      replace: (url) => { redirectedTo = url; }
    };

    const ok = await ExchangeManager.routeLaunchedFile({
      files: [{
        getFile: async () => ({
          name: 'circuit.pws',
          text: async () => '\uFEFF{"app":"PhyWeb-Electricite","nodes":[]}'
        })
      }]
    });

    assert.equal(ok, true);
    assert.equal(redirectedTo, './applets/electricite/');
    assert.deepEqual(storeMap.get(ExchangeManager.DIAGRAM_STORAGE_KEY), {
      data: '{"app":"PhyWeb-Electricite","nodes":[]}',
      fileName: 'circuit.pws',
      markAsSaved: true
    });
  });

  it('checkDiagramStartupData consomme et supprime le schéma stocké dans IndexedDB', async () => {
    storeMap.set(ExchangeManager.DIAGRAM_STORAGE_KEY, {
      data: '{"app":"PhyWeb-Schemas"}',
      fileName: 'distillation.pws',
      markAsSaved: true
    });

    let received = null;
    await ExchangeManager.checkDiagramStartupData((payload) => {
      received = payload;
    });

    assert.deepEqual(received, {
      data: '{"app":"PhyWeb-Schemas"}',
      fileName: 'distillation.pws',
      markAsSaved: true
    });
    assert.equal(storeMap.has(ExchangeManager.DIAGRAM_STORAGE_KEY), false);
  });
});
