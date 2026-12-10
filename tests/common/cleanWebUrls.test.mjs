import '../helpers/setup.mjs';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  isWebEnvironment,
  normalizeWebUrl,
  cleanCurrentWebUrl,
  normalizeInternalLinks,
  initWebAnalytics,
  NavigationManager
} from '../../common/common.js';
import ExchangeManager from '../../common/modules/ExchangeManager.js';

describe('URLs propres sans index.html en mode Web (compatibilité Electron préservée)', () => {
  let originalLocation;
  let originalElectronAPI;
  let originalHistory;
  let originalOpen;
  let originalGetDB;

  beforeEach(() => {
    originalLocation = global.window.location;
    originalElectronAPI = global.window.electronAPI;
    originalHistory = global.window.history;
    originalOpen = global.window.open;
    originalGetDB = ExchangeManager._getDB;
    delete global.window.electronAPI;
  });

  afterEach(() => {
    global.window.location = originalLocation;
    global.window.electronAPI = originalElectronAPI;
    global.window.history = originalHistory;
    global.window.open = originalOpen;
    ExchangeManager._getDB = originalGetDB;
  });

  it('détecte correctement le mode Web vs Electron / file://', () => {
    global.window.location = { protocol: 'https:', origin: 'https://phyweb.fr', href: 'https://phyweb.fr/grapher/' };
    assert.strictEqual(isWebEnvironment(), true);

    global.window.location = { protocol: 'http:', origin: 'http://localhost:8080', href: 'http://localhost:8080/' };
    assert.strictEqual(isWebEnvironment(), true);

    global.window.location = { protocol: 'file:', origin: 'null', href: 'file:///C:/app/index.html' };
    assert.strictEqual(isWebEnvironment(), false);

    global.window.location = { protocol: 'https:', origin: 'https://phyweb.fr', href: 'https://phyweb.fr/' };
    global.window.electronAPI = {};
    assert.strictEqual(isWebEnvironment(), false);
  });

  it('normalise les chemins internes vers index.html en mode Web et laisse le reste intact', () => {
    global.window.location = {
      protocol: 'https:',
      origin: 'https://phyweb.fr',
      href: 'https://phyweb.fr/grapher/'
    };

    assert.strictEqual(normalizeWebUrl('./grapher/index.html'), './grapher/');
    assert.strictEqual(normalizeWebUrl('../grapher/index.html'), '../grapher/');
    assert.strictEqual(normalizeWebUrl('../index.html'), '../');
    assert.strictEqual(normalizeWebUrl('../../index.html'), '../../');
    assert.strictEqual(normalizeWebUrl('./index.html'), './');
    assert.strictEqual(normalizeWebUrl('index.html'), './');
    assert.strictEqual(normalizeWebUrl('./grapher/index.html?demo=1#top'), './grapher/?demo=1#top');
    assert.strictEqual(normalizeWebUrl('/grapher/index.html'), '/grapher/');
    assert.strictEqual(normalizeWebUrl('https://phyweb.fr/grapher/index.html'), 'https://phyweb.fr/grapher/');

    // URLs externes, ancres et protocoles spéciaux intacts
    assert.strictEqual(normalizeWebUrl('https://example.com/app/index.html'), 'https://example.com/app/index.html');
    assert.strictEqual(normalizeWebUrl('ms-windows-store://pdp/?ProductId=123'), 'ms-windows-store://pdp/?ProductId=123');
    assert.strictEqual(normalizeWebUrl('#section'), '#section');
  });

  it('ne modifie pas les URLs sous Electron ou en protocole file://', () => {
    global.window.location = { protocol: 'file:', origin: 'null', href: 'file:///app/index.html' };
    assert.strictEqual(normalizeWebUrl('./grapher/index.html'), './grapher/index.html');
    assert.strictEqual(normalizeWebUrl('../index.html'), '../index.html');

    global.window.location = { protocol: 'https:', origin: 'https://phyweb.fr', href: 'https://phyweb.fr/' };
    global.window.electronAPI = {};
    assert.strictEqual(normalizeWebUrl('./grapher/index.html'), './grapher/index.html');
  });

  it('nettoie l URL courante via history.replaceState si elle se termine par /index.html', () => {
    const calls = [];
    global.window.history = {
      state: { from: 'test' },
      replaceState: (state, title, url) => calls.push({ state, title, url })
    };
    global.window.location = {
      protocol: 'https:',
      origin: 'https://phyweb.fr',
      pathname: '/grapher/index.html',
      search: '?a=1',
      hash: '#plot',
      href: 'https://phyweb.fr/grapher/index.html?a=1#plot'
    };

    cleanCurrentWebUrl();

    assert.strictEqual(calls.length, 1);
    assert.deepStrictEqual(calls[0], { state: { from: 'test' }, title: '', url: '/grapher/?a=1#plot' });
  });

  it('ne touche pas à history.replaceState si l URL est déjà propre ou sous Electron', () => {
    const calls = [];
    global.window.history = {
      state: null,
      replaceState: (...args) => calls.push(args)
    };
    global.window.location = {
      protocol: 'https:',
      origin: 'https://phyweb.fr',
      pathname: '/grapher/',
      search: '',
      hash: '',
      href: 'https://phyweb.fr/grapher/'
    };

    cleanCurrentWebUrl();
    assert.strictEqual(calls.length, 0);

    global.window.location.pathname = '/grapher/index.html';
    global.window.electronAPI = {};
    cleanCurrentWebUrl();
    assert.strictEqual(calls.length, 0);
  });

  it('réécrit les liens internes <a href> dans le DOM en mode Web uniquement', () => {
    const makeLink = (initialHref) => {
      let href = initialHref;
      return {
        getAttribute: (name) => (name === 'href' ? href : null),
        setAttribute: (name, val) => { if (name === 'href') href = val; },
        get href() { return href; }
      };
    };

    const internalLink = makeLink('./grapher/index.html');
    const homeLink = makeLink('../index.html');
    const externalLink = makeLink('https://github.com/PhyWeb/index.html');
    const mockRoot = {
      querySelectorAll: () => [internalLink, homeLink, externalLink]
    };

    global.window.location = {
      protocol: 'https:',
      origin: 'https://phyweb.fr',
      href: 'https://phyweb.fr/'
    };

    normalizeInternalLinks(mockRoot);

    assert.strictEqual(internalLink.href, './grapher/');
    assert.strictEqual(homeLink.href, '../');
    assert.strictEqual(externalLink.href, 'https://github.com/PhyWeb/index.html');
  });

  it('normalise la destination dans NavigationManager.confirmAndNavigate en mode Web', () => {
    const originalAddEventListener = global.window.addEventListener;
    global.window.addEventListener = () => {};
    global.window.location = {
      protocol: 'https:',
      hostname: 'phyweb.fr',
      origin: 'https://phyweb.fr',
      href: 'https://phyweb.fr/tracker/'
    };

    try {
      const nav = new NavigationManager(() => false);
      nav.confirmAndNavigate('../grapher/index.html');

      assert.strictEqual(global.window.location.href, '../grapher/');
    } finally {
      global.window.addEventListener = originalAddEventListener;
    }
  });

  it('laisse Ctrl+clic / Cmd+clic ouvrir un lien <a href> dans un nouvel onglet sans bloquer dans NavigationManager.addLink', () => {
    const originalAddEventListener = global.window.addEventListener;
    global.window.addEventListener = () => {};
    global.window.location = {
      protocol: 'https:',
      hostname: 'phyweb.fr',
      origin: 'https://phyweb.fr',
      href: 'https://phyweb.fr/grapher/'
    };

    try {
      let clickHandler = null;
      const fakeLink = {
        hasAttribute: (name) => name === 'href',
        addEventListener: (type, fn) => { if (type === 'click') clickHandler = fn; }
      };
      const nav = new NavigationManager(() => true);
      let modalOpened = false;
      nav.alertModal = () => { modalOpened = true; };
      nav.addLink(fakeLink, '../tracker/index.html');

      let prevented = false;
      clickHandler({
        ctrlKey: true,
        button: 0,
        preventDefault: () => { prevented = true; }
      });

      assert.strictEqual(prevented, false, 'Ctrl+clic ne doit pas appeler preventDefault');
      assert.strictEqual(modalOpened, false, 'Ctrl+clic ne doit pas afficher la modale de sortie');
    } finally {
      global.window.addEventListener = originalAddEventListener;
    }
  });

  it('ouvre ../grapher/ (sans index.html) dans ExchangeManager.sendToGrapher en mode Web', async () => {
    global.window.location = {
      protocol: 'https:',
      origin: 'https://phyweb.fr',
      href: 'https://phyweb.fr/tracker/'
    };

    const fakeTab = { closed: false, location: { href: '' }, close: () => {} };
    global.window.open = () => fakeTab;
    ExchangeManager._getDB = async () => ({
      transaction: () => {
        const tx = {
          objectStore: () => ({
            put: () => {
              const req = {};
              queueMicrotask(() => {
                req.onsuccess?.();
                tx.oncomplete?.();
              });
              return req;
            }
          })
        };
        return tx;
      },
      close: () => {}
    });

    await ExchangeManager.sendToGrapher('{"version":"3.0"}', '../grapher/index.html');
    assert.strictEqual(fakeTab.location.href, '../grapher/');
  });

  it('injecte Cloudflare Web Analytics uniquement sur phyweb.fr (une seule fois, jamais en localhost ni Electron)', () => {
    const createMockDoc = () => {
      const appended = [];
      return {
        appended,
        head: { appendChild: (el) => appended.push(el) },
        querySelector: (sel) => (sel === 'script[data-cf-beacon]' ? appended.find((el) => el.attrs['data-cf-beacon']) || null : null),
        createElement: (tag) => {
          const el = {
            tagName: tag.toUpperCase(),
            type: '',
            src: '',
            attrs: {},
            setAttribute(k, v) { this.attrs[k] = v; }
          };
          return el;
        }
      };
    };

    // 1. Production phyweb.fr -> injecte exactement une fois
    const prodDoc = createMockDoc();
    global.window.location = { protocol: 'https:', hostname: 'phyweb.fr', origin: 'https://phyweb.fr', href: 'https://phyweb.fr/grapher/' };
    assert.strictEqual(initWebAnalytics(prodDoc), true);
    assert.strictEqual(initWebAnalytics(prodDoc), false, 'ne doit pas injecter le script en double');
    assert.strictEqual(prodDoc.appended.length, 1);
    assert.strictEqual(prodDoc.appended[0].type, 'module');
    assert.strictEqual(prodDoc.appended[0].src, 'https://static.cloudflareinsights.com/beacon.min.js');
    assert.deepStrictEqual(JSON.parse(prodDoc.appended[0].attrs['data-cf-beacon']), { token: '76492ba8e4944cb2910e24449e9b0a0a' });

    // 2. Localhost -> ignoré
    const localDoc = createMockDoc();
    global.window.location = { protocol: 'http:', hostname: 'localhost', origin: 'http://localhost:8080', href: 'http://localhost:8080/' };
    assert.strictEqual(initWebAnalytics(localDoc), false);
    assert.strictEqual(localDoc.appended.length, 0);

    // 3. Electron -> ignoré
    const electronDoc = createMockDoc();
    global.window.location = { protocol: 'https:', hostname: 'phyweb.fr', origin: 'https://phyweb.fr', href: 'https://phyweb.fr/' };
    global.window.electronAPI = {};
    assert.strictEqual(initWebAnalytics(electronDoc), false);
    assert.strictEqual(electronDoc.appended.length, 0);
  });
});
