import '../helpers/setup.mjs';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { aboutModal } from '../../common/common.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');

describe('À propos (aboutModal & initApplets) — Applets', () => {
  const APPLET_TITLES = [
    'Schémas de Chimie & Physique',
    'Schémas électriques',
    "Générateur de Schémas d'Optique",
    'Générateur de Chromatogrammes',
    'Générateur de Spectres',
    'La Classification Périodique',
    'Actions Mécaniques et Forces',
  ];

  let originalCreateElement;
  let originalQuerySelector;
  let originalBodyAppendChild;
  let capturedChunks;
  let originalElectronAPI;

  const getCapturedHtml = () => capturedChunks.join('\n');

  beforeEach(() => {
    capturedChunks = [];
    originalElectronAPI = global.window.electronAPI;
    global.window.electronAPI = undefined;

    originalCreateElement = global.document.createElement;
    originalQuerySelector = global.document.querySelector;
    originalBodyAppendChild = global.document.body.appendChild;

    global.document.createElement = (tag) => {
      const el = {
        tagName: String(tag || '').toUpperCase(),
        id: '',
        className: '',
        classList: {
          add() {},
          remove() {},
          toggle() {},
          contains() { return false; }
        },
        style: {},
        setAttribute() {},
        appendChild() {},
        addEventListener() {},
        querySelector() { return null; },
        querySelectorAll() { return []; },
        remove() {},
        get innerHTML() { return this._html || ''; },
        set innerHTML(val) {
          this._html = String(val || '');
          capturedChunks.push(this._html);
        },
        get textContent() { return this._text || ''; },
        set textContent(val) {
          this._text = String(val || '');
          capturedChunks.push(this._text);
        }
      };
      return el;
    };

    global.document.body.appendChild = (el) => el;

    global.document.querySelector = () => ({
      addEventListener() {},
      classList: { toggle() {}, contains() { return true; } },
      innerHTML: ''
    });
  });

  afterEach(() => {
    global.window.electronAPI = originalElectronAPI;
    global.document.createElement = originalCreateElement;
    global.document.querySelector = originalQuerySelector;
    global.document.body.appendChild = originalBodyAppendChild;
  });

  it('initApplets injecte le bouton #about-button par défaut et les éditeurs de schémas le placent dans le Menu', () => {
    const commonSrc = fs.readFileSync(path.join(rootDir, 'common/common.js'), 'utf-8');
    const initSection = commonSrc.slice(commonSrc.indexOf('function initApplets('));
    assert.match(initSection, /id="about-button"/, 'initApplets doit injecter #about-button');
    assert.match(initSection, /showAboutButton/, 'initApplets doit supporter options.showAboutButton');
    assert.match(initSection, /new Common\(title\)/, 'initApplets doit transmettre title à Common');

    const bootstrapSrc = fs.readFileSync(path.join(rootDir, 'common/diagram/editorBootstrap.js'), 'utf-8');
    assert.match(bootstrapSrc, /showAboutButton:\s*false/, 'initDiagramAppNavbar doit masquer le bouton navbar');
    assert.match(bootstrapSrc, /setupNavbarMenu\(\{\s*appTitle:\s*title\s*\}\)/, 'initDiagramAppNavbar doit transmettre appTitle au Menu');

    const ioSrc = fs.readFileSync(path.join(rootDir, 'common/diagram/io.js'), 'utf-8');
    assert.match(ioSrc, /id="about-button"[\s\S]*À propos/, 'Le menu déroulant des schémas doit contenir À propos');
    assert.match(ioSrc, /aboutModal\(appTitle\)/, 'Le clic sur À propos dans le menu doit ouvrir aboutModal(appTitle)');
  });

  for (const title of APPLET_TITLES) {
    it(`aboutModal génère un contenu dédié, RGPD et Safari pour « ${title} »`, async () => {
      await aboutModal(title);
      const html = getCapturedHtml();
      assert.ok(html.includes(`À propos de PhyWeb : ${title}`), `Titre manquant pour ${title}`);
      assert.ok(html.includes('Apple Safari'), 'Safari doit être mentionné dans les navigateurs compatibles');
      assert.ok(html.includes('Mentions légales &amp; Confidentialité (RGPD)'), 'Section RGPD manquante');
      assert.ok(html.includes('PolyForm Noncommercial'), 'Licence manquante');
      assert.ok(!html.includes('Outil interactif de la suite'), `Description générique utilisée à la place d'une description dédiée pour ${title}`);
    });
  }

  it('aboutModal fournit une description générique propre pour une future applet inconnue', async () => {
    await aboutModal('Nouvelle Applet');
    const html = getCapturedHtml();
    assert.ok(html.includes('À propos de PhyWeb : Nouvelle Applet'));
    assert.ok(html.includes('Outil interactif de la suite'));
  });
});
