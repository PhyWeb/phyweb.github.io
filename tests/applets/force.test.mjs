import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const FORCE_DIR = path.join(ROOT, 'applets', 'force');

function loadForceData() {
  const src = fs.readFileSync(path.join(FORCE_DIR, 'data.js'), 'utf8');
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(
    `${src}\nthis.__exported = { SCENE_SVGS, BLEU_DATA, VERT_DATA, JAUNE_DATA, ORANGE_DATA };`,
    ctx
  );
  return ctx.__exported;
}

describe('Activité élève : Actions et Forces (applets/force)', () => {
  const html = fs.readFileSync(path.join(FORCE_DIR, 'index.html'), 'utf8');
  const gameSrc = fs.readFileSync(path.join(FORCE_DIR, 'game.js'), 'utf8');
  const data = loadForceData();

  describe('1. Structure HTML et intégration PhyWeb', () => {
    it('possède la structure attendue (#app, #navbar-container, .app-content, barre des ceintures)', () => {
      assert.match(html, /id="app"/);
      assert.match(html, /id="navbar-container"/);
      assert.match(html, /class="app-content"/);
      assert.match(html, /id="belt-tracker"/);
      assert.match(html, /id="global-controls"/);
      assert.match(html, /id="global-message-box"/);
    });

    it('charge data.js avant game.js et initialise la barre PhyWeb', () => {
      const dataIdx = html.indexOf('src="data.js"');
      const gameIdx = html.indexOf('src="game.js"');
      assert.ok(dataIdx > -1 && gameIdx > -1 && dataIdx < gameIdx);
      assert.match(html, /initApplets/);
    });
  });

  describe('2. Intégrité pédagogique des données (data.js)', () => {
    it('tous les identifiants SVG référencés dans les 5 ceintures existent dans SCENE_SVGS', () => {
      const checkSvg = (key, label) => {
        if (!key) return;
        assert.ok(
          Object.prototype.hasOwnProperty.call(data.SCENE_SVGS, key),
          `SVG manquant "${key}" pour ${label}`
        );
      };

      data.BLEU_DATA.forEach((step) => checkSvg(step.svg, `BLEU:${step.id}`));
      data.VERT_DATA.forEach((step) => checkSvg(step.svg, `VERT:${step.id}`));
      data.JAUNE_DATA.forEach((step) => checkSvg(step.svg, `JAUNE:${step.id}`));
      data.ORANGE_DATA.forEach((step) => checkSvg(step.svg, `ORANGE:${step.id}`));
    });

    it('Niveau Bleu : comporte les étapes guidées + évaluation (b_4..b_6) et chaque candidat valide a un type et une préposition', () => {
      assert.equal(data.BLEU_DATA.length, 6);
      const evalSteps = data.BLEU_DATA.filter((s) => s.evalMode);
      assert.equal(evalSteps.length, 3);
      for (const step of data.BLEU_DATA) {
        const valids = step.candidates.filter((c) => c.valid);
        assert.ok(valids.length >= 1, `${step.id} doit avoir au moins un acteur valide`);
        for (const c of valids) {
          assert.ok(c.type === 'contact' || c.type === 'distance', `type invalide pour ${step.id}/${c.id}`);
          assert.ok(c.prep && c.prep.length > 0, `préposition manquante pour ${step.id}/${c.id}`);
        }
      }
    });

    it('Niveau Jaune (D.O.I) : toutes les interactions attendues appartiennent au pool d’acteurs', () => {
      assert.ok(data.JAUNE_DATA.length >= 7);
      for (const step of data.JAUNE_DATA) {
        const poolIds = new Set(step.pool);
        for (const [actorId, type] of Object.entries(step.expected)) {
          assert.ok(poolIds.has(actorId), `Acteur attendu "${actorId}" absent du pool de ${step.id}`);
          assert.ok(type === 'contact' || type === 'distance', `Type D.O.I invalide (${type}) dans ${step.id}`);
        }
      }
    });

    it('Niveau Orange (Vecteurs) : ancres, points, directions, sens et angles atteignables au pas de 15°', () => {
      assert.equal(data.ORANGE_DATA.length, 7);
      for (const step of data.ORANGE_DATA) {
        const anchorIds = new Set(step.anchors.map((a) => a.id));
        const forceIds = new Set(step.forces.map((f) => f.id));

        for (const f of step.forces) {
          assert.ok(anchorIds.has(f.expectedAnchor), `Ancre ${f.expectedAnchor} absente dans ${step.id}/${f.id}`);
          assert.ok(f.pointOptions.includes(f.expectedPoint), `Point ${f.expectedPoint} absent des options dans ${step.id}/${f.id}`);
          assert.ok(typeof f.expectedDirection === 'string' && f.expectedDirection.length > 0);
          assert.ok(typeof f.expectedSens === 'string' && f.expectedSens.length > 0);

          // Vérifier qu'au moins un multiple de 15° est dans la tolérance angulaire
          const tol = f.angleTolerance ?? 18;
          let reachable = false;
          for (let deg = -180; deg <= 180; deg += 15) {
            let diff = Math.abs(deg - f.expectedAngle);
            if (diff > 180) diff = 360 - diff;
            if (diff <= tol) {
              reachable = true;
              break;
            }
          }
          assert.ok(reachable, `Angle ${f.expectedAngle}° inatteignable avec snap 15° (tol=${tol}°) dans ${step.id}/${f.id}`);
        }

        if (step.equalLengthPair) {
          step.equalLengthPair.forEach((fid) => {
            assert.ok(forceIds.has(fid), `equalLengthPair référence ${fid} inconnu dans ${step.id}`);
          });
        }
      }
    });

    it('Niveau Rouge : valeurs physiques cohérentes pour P = m × g (g = 9,81 N/kg)', () => {
      assert.match(gameSrc, /const ROUGE_STEPS = \[/);
      // Skieur 60,0 kg -> 588,6 N (~589 N) ; Cerf-volant 200 g = 0,200 kg -> 1,96 N
      assert.match(gameSrc, /588\.6/);
      assert.match(gameSrc, /1\.96/);
      assert.match(gameSrc, /1962/); // Détection du piège grammes -> kg
    });
  });

  describe('3. Qualité linguistique, UI Bulma et non-régression parcours élève', () => {
    it('n’affiche jamais "de le ballon" dans le menu déroulant Bleu (contracte en "du ballon")', () => {
      assert.doesNotMatch(gameSrc, /<option value="de \$\{item\.receveur\}">de \$\{item\.receveur\}<\/option>/);
      assert.match(gameSrc, /item\.receveur\.startsWith\('le '\)/);
    });

    it('utilise les classes Bulma valides (is-align-items-center / is-justify-content-center)', () => {
      assert.doesNotMatch(gameSrc, /flex-direction-column align-items-center justify-content-center/);
      assert.match(gameSrc, /is-align-items-center is-justify-content-center/);
    });

    it('préserve l’état de la case de confirmation papier si l’élève reclique sur Valider', () => {
      assert.match(gameSrc, /const prevChk = document\.getElementById\('paper-confirm-chk'\)/);
      assert.match(gameSrc, /const alreadyChecked = Boolean\(prevChk && prevChk\.checked\)/);
    });

    it('gère le branchement adaptatif Bleu -> Jaune (réussite 1er essai) ou Bleu -> Vert (remédiation)', () => {
      assert.match(gameSrc, /bleuEvalFirstTrySuccess/);
      assert.match(gameSrc, /nextOverride:\s*\{\s*part:\s*'jaune'/);
      assert.match(gameSrc, /nextOverride:\s*\{\s*part:\s*'vert'/);
    });
  });
});
