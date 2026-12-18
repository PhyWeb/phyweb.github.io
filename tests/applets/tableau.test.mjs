import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const TABLEAU_DIR = path.join(ROOT, 'applets', 'tableau');

function loadTableauData() {
  const src = fs.readFileSync(path.join(TABLEAU_DIR, 'data.js'), 'utf8');
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(
    `${src}\nthis.__exported = { elementsData, ORDRE_MASSE, FAMILLES };`,
    ctx
  );
  return ctx.__exported;
}

describe('Activité élève : Classification périodique (applets/tableau)', () => {
  const data = loadTableauData();
  const gameSrc = fs.readFileSync(path.join(TABLEAU_DIR, 'game.js'), 'utf8');
  const cartesHtml = fs.readFileSync(path.join(TABLEAU_DIR, 'cartes.html'), 'utf8');

  describe('1. Intégrité scientifique et structurelle des données (data.js)', () => {
    it('contient les 19 cartes de départ (H + 18 éléments) toutes présentes dans ORDRE_MASSE', () => {
      const initialCards = data.elementsData.filter((e) => e.pos !== undefined);
      assert.equal(initialCards.length, 19);
      assert.equal(data.ORDRE_MASSE.length, 19);
      const ids = new Set(initialCards.map((e) => e.id));
      for (const id of data.ORDRE_MASSE) {
        assert.ok(ids.has(id), `Élément "${id}" de ORDRE_MASSE absent des cartes initiales`);
      }
    });

    it('ORDRE_MASSE trie strictement les éléments par masse atomique croissante', () => {
      const byId = new Map(data.elementsData.map((e) => [e.id, e]));
      let prev = -Infinity;
      for (const id of data.ORDRE_MASSE) {
        const mass = parseFloat(byId.get(id).masse.replace(',', '.'));
        assert.ok(Number.isFinite(mass), `Masse invalide pour ${id}`);
        assert.ok(mass > prev, `Masse non strictement croissante à ${id} (${mass} <= ${prev})`);
        prev = mass;
      }
    });

    it('FAMILLES partitionne exactement les 18 éléments hors Hydrogène et correspond aux positions pos % 8', () => {
      const grouped = Object.values(data.FAMILLES).flat();
      assert.equal(grouped.length, 18);
      assert.equal(new Set(grouped).size, 18);
      assert.ok(!grouped.includes('H'), 'H ne doit pas être dans FAMILLES de départ');

      const usedPos = new Set();
      for (const el of data.elementsData.filter((e) => e.pos !== undefined)) {
        assert.ok(!usedPos.has(el.pos), `Position dupliquée ${el.pos} pour ${el.id}`);
        usedPos.add(el.pos);
        assert.equal(
          el.pos % 8,
          Number(el.famille) - 1,
          `Colonne incohérente pour ${el.id} (pos=${el.pos}, famille=${el.famille})`
        );
      }
    });

    it('exactitude chimique : le difluor F2 (M = 38 g/mol) est indiqué plus dense que l’air', () => {
      const fluor = data.elementsData.find((e) => e.id === 'F');
      assert.ok(fluor);
      assert.match(fluor.propPhy, /plus dense que l'air/i);
      assert.doesNotMatch(fluor.propPhy, /moins dense/i);
      assert.match(cartesHtml, /id:\s*"F"[\s\S]*?plus dense que l'air/i);
    });
  });

  describe('2. Ressources imprimables et visuelles (enseignant & élève)', () => {
    it('tous les assets référencés par l’activité (portrait, tableau, PDF cartes & tableau simplifié) existent', () => {
      const requiredAssets = [
        'assets/portrait.jpg',
        'assets/tableau.png',
        'assets/cartes.pdf',
        'assets/tableau_simplifie.pdf'
      ];
      for (const rel of requiredAssets) {
        const full = path.join(TABLEAU_DIR, rel);
        assert.ok(fs.existsSync(full), `Asset manquant : applets/tableau/${rel}`);
      }
    });
  });

  describe('3. Logique de validation du parcours élève (game.js)', () => {
    it('cleanConf normalise les configurations électroniques saisies par les élèves', () => {
      // Extraire la fonction cleanConf directement depuis game.js
      const match = gameSrc.match(/const cleanConf = \(val\) => [^;]+;/);
      assert.ok(match, 'cleanConf doit être défini dans game.js');
      const ctx = {};
      vm.createContext(ctx);
      vm.runInContext(`${match[0]}\nthis.cleanConf = cleanConf;`, ctx);

      assert.equal(ctx.cleanConf('1s2 2s2 2p5'), '1s22s22p5');
      assert.equal(ctx.cleanConf('1s² 2s² 2p⁵'), '1s22s22p5');
      assert.equal(ctx.cleanConf('1S^2, 2S^2, 2P^6, 3S^1'), '1s22s22p63s1');
      assert.equal(ctx.cleanConf(' 1s¹ '), '1s1');
    });

    it('l’archivage d’une famille complète intermédiaire utilise un feedback informatif (is-info) et non une erreur rouge', () => {
      assert.match(gameSrc, /info:\s*true,\s*msg:\s*`Excellente déduction/);
      assert.match(gameSrc, /res\.info \? "notification is-info is-light/);
    });

    it('ne contient plus les fautes d’orthographe identifiées', () => {
      assert.doesNotMatch(gameSrc, /décidemment/);
      assert.doesNotMatch(gameSrc, /c'est à dire/);
      assert.doesNotMatch(gameSrc, /REFLECHISSEZ/);
    });

    it('propose le mode tactile/clic « sélectionner puis placer » (moveCardToZone, selectCard, click sur showInfo et zones)', () => {
      const cssSrc = fs.readFileSync(path.join(TABLEAU_DIR, 'style.css'), 'utf8');
      assert.match(gameSrc, /function selectCard\(card\)/);
      assert.match(gameSrc, /function moveCardToZone\(draggedCard, targetZone\)/);
      assert.match(gameSrc, /zone\.addEventListener\('click'/);
      assert.match(gameSrc, /div\.addEventListener\('click',\s*\(ev\) => \{\s*showInfo\(elementData\.id\)/);
      assert.match(cssSrc, /\.element-card\.is-selected/);
    });

    it('persiste la progression dans sessionStorage (save/load/reset) avec badges de chapitres terminés', () => {
      const cssSrc = fs.readFileSync(path.join(TABLEAU_DIR, 'style.css'), 'utf8');
      assert.match(gameSrc, /const TABLEAU_SESSION_KEY = 'phyweb_tableau_progress'/);
      assert.match(gameSrc, /function saveTableauProgress\(\)/);
      assert.match(gameSrc, /function loadTableauProgress\(\)/);
      assert.match(gameSrc, /window\.resetTableauProgress = function\(\)/);
      assert.match(gameSrc, /if \(loadTableauProgress\(\)\) \{\s*renderStep\(\);/);
      assert.match(cssSrc, /\.tp-chapter-card\.is-completed/);

      // Exécuter moveCardToZone & save/loadTableauProgress dans un contexte isolé
      const helpersMatch = gameSrc.match(
        /const TABLEAU_SESSION_KEY =[\s\S]*?function moveCardToZone\(draggedCard, targetZone\) \{[\s\S]*?\n\}/
      );
      assert.ok(helpersMatch, 'Les helpers de persistance et de placement doivent être présents');

      const store = {};
      const ctx = {
        currentPart: '',
        currentStepIndex: 0,
        STRUCTURE_TP: { partie1: [{}, {}, {}], partie2: [{}, {}], partie3: [{}] },
        window: {},
        renderHome: () => {},
        document: {
          querySelectorAll: () => [],
          getElementById: () => null
        },
        sessionStorage: {
          getItem: (k) => (k in store ? store[k] : null),
          setItem: (k, v) => { store[k] = String(v); },
          removeItem: (k) => { delete store[k]; }
        }
      };
      vm.createContext(ctx);
      vm.runInContext(
        `${helpersMatch[0]}\nthis.saveTableauProgress = saveTableauProgress;\nthis.loadTableauProgress = loadTableauProgress;\nthis.completedParts = completedParts;\nthis.moveCardToZone = moveCardToZone;`,
        ctx
      );

      // Test sauvegarde et restauration valide
      ctx.currentPart = 'partie2';
      ctx.currentStepIndex = 1;
      ctx.completedParts.add('partie1');
      ctx.saveTableauProgress();

      ctx.currentPart = '';
      ctx.currentStepIndex = 0;
      ctx.completedParts.clear();
      assert.equal(ctx.loadTableauProgress(), true);
      assert.equal(ctx.currentPart, 'partie2');
      assert.equal(ctx.currentStepIndex, 1);
      assert.equal(vm.runInContext('completedParts.has("partie1")', ctx), true);

      // Test résilience face à un JSON corrompu
      store['phyweb_tableau_progress'] = '{corrompu';
      assert.equal(ctx.loadTableauProgress(), false);

      // Test moveCardToZone (déplacement + renvoi vers pool si slot occupé + protection carte verrouillée)
      const pool = { id: 'pool', classList: { contains: () => false }, children: [], appendChild(c) { this.children.push(c); } };
      const slot = { id: 'slot-1', classList: { contains: () => false }, children: [], appendChild(c) { this.children.push(c); } };
      const cardA = { id: 'Li', draggable: true, className: 'element-card is-selected', classList: { contains: () => false } };
      const cardB = { id: 'Na', draggable: true, className: 'element-card', classList: { contains: () => false } };
      const lockedCard = { id: 'F', draggable: false, className: 'element-card locked', classList: { contains: (c) => c === 'locked' } };

      ctx.document.getElementById = (id) => (id === 'pool' ? pool : null);
      assert.equal(ctx.moveCardToZone(cardA, slot), true);
      assert.deepEqual(slot.children, [cardA]);
      assert.equal(ctx.moveCardToZone(cardB, slot), true);
      assert.deepEqual(pool.children, [cardA], 'La carte précédente doit être renvoyée dans le pool');
      assert.equal(ctx.moveCardToZone(lockedCard, slot), false, 'Une carte verrouillée ne doit pas bouger');
    });
  });
});
