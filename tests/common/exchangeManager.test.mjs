import '../helpers/setup.mjs';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import ExchangeManager from '../../common/modules/ExchangeManager.js';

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
