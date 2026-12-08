import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { CATALOG, CATEGORIES, getCatalogItem, renderComponentLabelSVG, renderStudentBlankBox } from '../../applets/electricite/catalog.js';
import {
    GRID_SIZE,
    getDipoleHalfSpan,
    isDiagonal45,
    localToWorld,
    getWorldPins,
    buildWirePreviewPoints,
    computeAutoJunctions,
    computeWireCrossings,
    buildWirePathD,
    findNearestSnapTarget,
    findWireSplitForComponent,
    computeSmartLabelPlacement
} from '../../applets/electricite/geometry.js';
import { parseMathTokens, renderMathLineTspans, stripMathMarkup } from '../../applets/electricite/typography.js';
import { CircuitStore, sanitizeFilename } from '../../applets/electricite/state.js';
import {
    buildStandaloneSVG,
    computeSceneBounds,
    buildPrintDocumentHTML,
    buildImagePreviewHTML
} from '../../applets/electricite/export.js';
import { TEMPLATES, buildTemplateScene } from '../../applets/electricite/templates.js';
import { createInspectorController } from '../../applets/electricite/modules/inspector.js';
import { createInteractionsController, resolveComponentInlineProp } from '../../applets/electricite/modules/interactions.js';

describe('Applet Schémas électriques — Catalogue & Symboles normalisés', () => {
    it('valide tous les symboles du catalogue, leurs catégories, bornes sur grille et rendus SVG', () => {
        assert.ok(CATALOG.length >= 45, `Attendu >= 45 symboles, obtenu ${CATALOG.length}`);
        const validCats = new Set(CATEGORIES.map(c => c.id));
        const seen = new Set();

        for (const def of CATALOG) {
            assert.ok(def.id && !seen.has(def.id), `ID invalide ou dupliqué : ${def.id}`);
            seen.add(def.id);
            assert.ok(validCats.has(def.category), `Catégorie invalide pour ${def.id}`);
            assert.equal(typeof def.render, 'function');
            assert.equal(typeof def.getBBox, 'function');
            assert.equal(typeof def.getPins, 'function');

            const bb = def.getBBox(def.defaultProps || {}, 0);
            assert.ok(bb.width > 0 && bb.height > 0, `BBox invalide pour ${def.id}`);

            const pins = def.getPins(def.defaultProps || {}, 0);
            assert.ok(pins.length >= 1, `${def.id} doit avoir au moins une borne`);
            for (const pin of pins) {
                assert.equal(Math.abs(pin.x % GRID_SIZE), 0, `Borne ${def.id}.${pin.id} x=${pin.x} hors grille ${GRID_SIZE}`);
                assert.equal(Math.abs(pin.y % GRID_SIZE), 0, `Borne ${def.id}.${pin.id} y=${pin.y} hors grille ${GRID_SIZE}`);
            }

            const svg = def.render(def.defaultProps || {}, `test_${def.id}`, { strokeWidth: 2, strokeColor: '#0f172a', rotation: 0 });
            assert.ok(typeof svg === 'string' && svg.trim().length > 0, `Rendu SVG vide pour ${def.id}`);
            const textTags = svg.match(/<text\b[^>]*>/g) || [];
            for (const tag of textTags) {
                assert.ok(tag.includes('stroke="none"'), `Texte sans stroke="none" dans ${def.id} : ${tag}`);
                assert.ok(tag.includes('font-weight="400"'), `Texte en gras non voulu dans ${def.id} : ${tag}`);
            }
        }
    });

    it('valide les variantes avancées (Trigger de Schmitt, Bascules, CAN/CNA, Relais, Puissance, Moteur/Disjoncteur)', () => {
        const cases = [
            ['trigger-schmitt', { mode: 'buffer', style: 'triangle' }, 2],
            ['trigger-schmitt', { mode: 'inv', style: 'iec' }, 2],
            ['trigger-schmitt', { mode: 'comp', style: 'triangle', invertInputs: true }, 3],
            ['trigger-schmitt', { mode: 'comp', style: 'iec', invertInputs: false }, 3],
            ['bascule', { kind: 'D', fallingEdge: true, showSetReset: false }, 4],
            ['bascule', { kind: 'JK', fallingEdge: false, showSetReset: true }, 7],
            ['bascule', { kind: 'RS', showSetReset: false }, 4],
            ['bascule', { kind: 'T', fallingEdge: true, showSetReset: true }, 6],
            ['convertisseur-can-cna', { kind: 'CAN', notation: 'AN', showClock: false }, 2],
            ['convertisseur-can-cna', { kind: 'CNA', notation: 'sym', showClock: true }, 3],
            ['sommateur', { layout: 'boucle', sign2: '−', showSigma: true }, 3],
            ['sommateur', { layout: 'parallele', sign2: '+', showSigma: false }, 3],
            ['multiplieur', { style: 'cercle' }, 3],
            ['multiplieur', { style: 'bloc' }, 3],
            ['relais', { closed: false }, 4],
            ['relais', { closed: true }, 4],
            ['moteur', { kind: 'MDC' }, 2],
            ['moteur', { kind: 'MAC' }, 2],
            ['moteur', { kind: 'M3' }, 2],
            ['haut-parleur', { variant: 'sonnerie' }, 2],
            ['interrupteur', { variant: 'disjoncteur', closed: false }, 2],
            ['cellule-pv', { showPolarity: true }, 2],
            ['microphone', { variant: 'iec' }, 2],
            ['microphone', { variant: 'ondes' }, 2],
            ['microphone', { variant: 'studio' }, 2],
            ['microphone', { variant: 'electret' }, 2],
            ['antenne', {}, 1],
            ['quartz', {}, 2],
            ['diode-schottky', { filled: true }, 2],
            ['thyristor', { filled: false }, 3],
            ['triac', { filled: true }, 3],
            ['igbt', { showCircle: true }, 3],
            ['optocoupleur', {}, 4]
        ];

        for (const [id, props, expectedPins] of cases) {
            const def = getCatalogItem(id);
            assert.ok(def, `Symbole manquant dans le catalogue : ${id}`);
            const pins = def.getPins(props, 0);
            assert.equal(pins.length, expectedPins, `Nombre de bornes inattendu pour ${id}`);
            for (const pin of pins) {
                assert.equal(Math.abs(pin.x % GRID_SIZE), 0, `Borne ${id}.${pin.id} x=${pin.x} hors grille`);
                assert.equal(Math.abs(pin.y % GRID_SIZE), 0, `Borne ${id}.${pin.id} y=${pin.y} hors grille`);
            }
            const svg = def.render(props, `var_${id}`, { strokeWidth: 2, strokeColor: '#0f172a', rotation: 0 });
            assert.ok(svg.trim().length > 0, `SVG vide pour ${id}`);
            const textTags = svg.match(/<text\b[^>]*>/g) || [];
            for (const tag of textTags) {
                assert.ok(tag.includes('stroke="none"'), `Texte sans stroke="none" dans ${id}`);
                assert.ok(tag.includes('font-weight="400"'), `Texte en gras non voulu dans ${id}`);
            }
        }

        const mic = getCatalogItem('microphone');
        const micIec = mic.render({ variant: 'iec' }, 'm1', { strokeWidth: 2 });
        assert.ok(micIec.includes('cx="2" cy="0" r="14"') && micIec.includes('x1="16" y1="-16" x2="16" y2="16"'), 'La barre CEI du microphone doit être tangente au cercle (x=16)');
        const micOndes = mic.render({ variant: 'ondes' }, 'm2', { strokeWidth: 2 });
        assert.ok(micOndes.includes('A 9,9') && micOndes.includes('A 14,14'), 'La variante ondes doit tracer les arcs acoustiques');
        const micStudio = mic.render({ variant: 'studio' }, 'm3', { strokeWidth: 2 });
        assert.ok(micStudio.includes('<polygon') && micStudio.includes('cx="10" cy="0" r="10"'), 'La variante studio doit tracer le manche et la capsule');
    });

    it('gère les transformateurs (noyaux fer/ferrite/air, points homologues et prise médiane)', () => {
        const transfo = getCatalogItem('transformateur');
        assert.ok(transfo, 'Le transformateur doit exister dans le catalogue');

        const pins4 = transfo.getPins({ centerTap: false });
        assert.equal(pins4.length, 4);
        const pins5 = transfo.getPins({ centerTap: true });
        assert.equal(pins5.length, 5);
        assert.ok(pins5.some(p => p.id === 'sm' && p.x === 40 && p.y === 0));

        const svgFer = transfo.render({ core: 'fer', showDots: true, centerTap: false }, 't1', { strokeWidth: 2 });
        const svgFerrite = transfo.render({ core: 'ferrite', showDots: false, centerTap: true }, 't2', { strokeWidth: 2 });
        const svgAir = transfo.render({ core: 'air', showDots: false, centerTap: false }, 't3', { strokeWidth: 2 });

        assert.ok(svgFer.includes('<circle') && svgFer.includes('x1="-3.5"'));
        assert.ok(svgFerrite.includes('stroke-dasharray') && !svgFerrite.includes('<circle'));
        assert.ok(!svgAir.includes('x1="-3.5"'));
    });

    it('aligne exactement les bornes des dipôles à ±45° sur la grille (pont de diodes de Graetz)', () => {
        assert.equal(isDiagonal45(45), true);
        assert.equal(isDiagonal45(-45), true);
        assert.equal(isDiagonal45(135), true);
        assert.equal(isDiagonal45(90), false);
        assert.ok(Math.abs(getDipoleHalfSpan(45) - 40 * Math.SQRT2) < 1e-6);

        // Pont de 4 diodes sur le losange de sommets (80,-80), (160,0), (80,80), (0,0)
        const d1 = { id: 'd1', type: 'diode', x: 120, y: -40, rotation: 45, props: {} };
        const d2 = { id: 'd2', type: 'diode', x: 120, y: 40, rotation: -45, props: {} };
        const d3 = { id: 'd3', type: 'diode', x: 40, y: -40, rotation: -45, props: {} };
        const d4 = { id: 'd4', type: 'diode', x: 40, y: 40, rotation: 45, props: {} };

        const p1 = getWorldPins(d1, getCatalogItem);
        const p2 = getWorldPins(d2, getCatalogItem);
        const p3 = getWorldPins(d3, getCatalogItem);
        const p4 = getWorldPins(d4, getCatalogItem);

        // Sommet Haut (80, -80) : d1.left et d3.right
        assert.deepEqual({ x: p1[0].wx, y: p1[0].wy }, { x: 80, y: -80 });
        assert.deepEqual({ x: p3[1].wx, y: p3[1].wy }, { x: 80, y: -80 });
        // Sommet Droite (160, 0) : d1.right et d2.right
        assert.deepEqual({ x: p1[1].wx, y: p1[1].wy }, { x: 160, y: 0 });
        assert.deepEqual({ x: p2[1].wx, y: p2[1].wy }, { x: 160, y: 0 });
        // Sommet Bas (80, 80) : d2.left et d4.right
        assert.deepEqual({ x: p2[0].wx, y: p2[0].wy }, { x: 80, y: 80 });
        assert.deepEqual({ x: p4[1].wx, y: p4[1].wy }, { x: 80, y: 80 });
        // Sommet Gauche (0, 0) : d3.left et d4.left
        assert.deepEqual({ x: p3[0].wx, y: p3[0].wy }, { x: 0, y: 0 });
        assert.deepEqual({ x: p4[0].wx, y: p4[0].wy }, { x: 0, y: 0 });
    });
});

describe('Applet Schémas électriques — Géométrie, fils 90°/45°, nœuds & découpe', () => {
    it('calcule correctement les tracés orthogonaux (90°), octogonaux (45°) et directs', () => {
        const orthoHV = buildWirePreviewPoints({ x: 0, y: 0 }, { x: 100, y: 60 }, 'ortho', false);
        assert.deepEqual(orthoHV, [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 60 }]);

        const orthoVH = buildWirePreviewPoints({ x: 0, y: 0 }, { x: 100, y: 60 }, 'ortho', true);
        assert.deepEqual(orthoVH, [{ x: 0, y: 0 }, { x: 0, y: 60 }, { x: 100, y: 60 }]);

        // Diagonale pure à 45° -> 1 seul segment
        const pure45 = buildWirePreviewPoints({ x: 0, y: 0 }, { x: 80, y: 80 }, 'diag45', false);
        assert.deepEqual(pure45, [{ x: 0, y: 0 }, { x: 80, y: 80 }]);

        // Coude octogonal (droit + 45°)
        const octo = buildWirePreviewPoints({ x: 0, y: 0 }, { x: 100, y: 40 }, 'diag45', false);
        assert.deepEqual(octo, [{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 100, y: 40 }]);

        const direct = buildWirePreviewPoints({ x: 0, y: 0 }, { x: 100, y: 40 }, 'straight', false);
        assert.deepEqual(direct, [{ x: 0, y: 0 }, { x: 100, y: 40 }]);
    });

    it('détecte les nœuds en T et ignore les simples croisements en X', () => {
        const sceneT = {
            components: [],
            wires: [
                { id: 'w1', x1: 0, y1: 0, x2: 120, y2: 0 },
                { id: 'w2', x1: 60, y1: 0, x2: 60, y2: 80 }
            ]
        };
        const jT = computeAutoJunctions(sceneT, getCatalogItem);
        assert.equal(jT.length, 1);
        assert.deepEqual(jT[0], { x: 60, y: 0 });

        const sceneX = {
            components: [],
            wires: [
                { id: 'w1', x1: 0, y1: 40, x2: 120, y2: 40 },
                { id: 'w2', x1: 60, y1: 0, x2: 60, y2: 80 }
            ]
        };
        const jX = computeAutoJunctions(sceneX, getCatalogItem);
        assert.equal(jX.length, 0, 'Un croisement en X sans arrêt ne doit pas créer de nœud');

        const crossings = computeWireCrossings(sceneX.wires);
        assert.equal(crossings.get('w2')?.length, 1);
        const bridgedD = buildWirePathD(sceneX.wires[1], crossings.get('w2'));
        assert.ok(bridgedD.includes(' A 6,6 '), 'Le mode pont de saut doit tracer un arc au croisement');
    });

    it('découpe automatiquement un fil horizontal ou diagonal (45°) lors de la pose d’un dipôle', () => {
        const store = new CircuitStore();
        store.addWireSegment(0, 0, 200, 0);
        assert.equal(store.scene.wires.length, 1);

        store.addComponent('resistor', 100, 0);
        assert.equal(store.scene.wires.length, 2, 'Le fil horizontal doit être découpé en 2 segments');
        assert.deepEqual(
            store.scene.wires.map(w => [w.x1, w.y1, w.x2, w.y2]),
            [[0, 0, 60, 0], [140, 0, 200, 0]]
        );

        // Test sur fil diagonal à 45° !
        const store45 = new CircuitStore();
        store45.addWireSegment(0, 0, 160, 160);
        store45.addComponent('diode', 80, 80, { rotation: 45 });
        assert.equal(store45.scene.wires.length, 2, 'Le fil à 45° doit être découpé de part et d’autre de la diode');
        assert.deepEqual(
            store45.scene.wires.map(w => [w.x1, w.y1, w.x2, w.y2]),
            [[0, 0, 40, 40], [120, 120, 160, 160]]
        );
    });

    it('exclut le fil en cours dans findNearestSnapTarget, respecte snapEnabled=false et supprime les fils/tensions dégénérés', () => {
        const store = new CircuitStore();
        store.addComponent('resistor', 0, 0); // pins à (-40, 0) et (40, 0)
        const w1 = store.addWireSegment(0, 40, 120, 40);
        const w2 = store.addWireSegment(120, 40, 120, 100);

        // Sans exclusion : (11, 42) s'aimante sur l'extrémité (0, 40) de w1
        const snapSelf = findNearestSnapTarget(11, 42, store.scene, getCatalogItem);
        assert.equal(snapSelf.kind, 'wire-end');
        assert.equal(snapSelf.wireId, w1.id);

        // Avec excludeWireId = w1.id : ne s'aimante ni sur son extrémité ni sur son propre milieu
        const snapExclEnd = findNearestSnapTarget(11, 42, store.scene, getCatalogItem, { excludeWireId: w1.id });
        assert.equal(snapExclEnd.kind, 'grid');
        assert.deepEqual({ x: snapExclEnd.x, y: snapExclEnd.y }, { x: 20, y: 40 });

        const snapExclMid = findNearestSnapTarget(60, 41, store.scene, getCatalogItem, { excludeWireId: w1.id });
        assert.equal(snapExclMid.kind, 'grid');

        // Mais continue de s'aimanter sur un autre fil (w2)
        const snapOther = findNearestSnapTarget(118, 98, store.scene, getCatalogItem, { excludeWireId: w1.id });
        assert.equal(snapOther.kind, 'wire-end');
        assert.equal(snapOther.wireId, w2.id);

        // snapEnabled: false -> aucun aimantage (ni borne, ni fil, ni grille)
        const snapFree = findNearestSnapTarget(-38, 2, store.scene, getCatalogItem, { snapEnabled: false });
        assert.deepEqual(snapFree, { x: -38, y: 2, kind: 'free' });

        // Suppression des fils et tensions dégénérés (longueur nulle / < seuil)
        w1.x1 = w1.x2;
        w1.y1 = w1.y2;
        assert.equal(store.pruneDegenerateElement('wire', w1.id), true);
        assert.equal(store.scene.wires.some(w => w.id === w1.id), false);
        assert.equal(store.pruneDegenerateElement('wire', w2.id), false);

        const v = store.addVoltage(0, 0, 80, 0, 'u');
        v.x2 = v.x1 + 2;
        assert.equal(store.pruneDegenerateElement('voltage', v.id), true);
        assert.equal(store.scene.voltages.length, 0);
    });
});

describe('Applet Schémas électriques — Typographie mathématique & Store .pws', () => {
    it('parse correctement les indices et exposants (U_AB, R_1, 10^-3, u_{C}(t))', () => {
        const tokens = parseMathTokens('u_C(t)');
        assert.deepEqual(tokens, [
            { text: 'u', kind: 'normal' },
            { text: 'C', kind: 'sub' },
            { text: '(t)', kind: 'normal' }
        ]);
        assert.equal(stripMathMarkup('U_{AB} = 10^{-3} V'), 'UAB = 10-3 V');
        const svg = renderMathLineTspans('R_1 = 10^3 Ω', 15, { fontStyle: 'latex' });
        assert.ok(svg.includes('<tspan font-style="italic">R</tspan>'));
        assert.ok(svg.includes('dy="'));
    });

    it('gère Undo/Redo, groupes, presse-papier et sérialisation .pws (avec garde inter-app)', () => {
        const store = new CircuitStore();
        store.scene.title = 'Pont de diodes';
        const c1 = store.addComponent('transformateur', 0, 0);
        store.addWireSegment(-40, -40, -100, -40);
        store.addVoltage(80, 40, 80, -40, 'u_s(t)');
        store.addLoop(0, 80, { label: '+' });
        store.addLabel(0, -100, 'Primaire');

        assert.equal(store.scene.components.length, 1);
        assert.equal(store.undo(), true);
        assert.equal(store.scene.labels.length, 0);
        assert.equal(store.redo(), true);
        assert.equal(store.scene.labels.length, 1);

        const json = store.exportJSON();
        const parsed = JSON.parse(json);
        assert.equal(parsed.app, 'PhyWeb-Electricite');

        const store2 = new CircuitStore();
        store2.importJSON(json);
        assert.equal(store2.scene.title, 'Pont de diodes');
        assert.equal(store2.scene.components[0].type, c1.type);
        assert.equal(store2.scene.wires.length, 1);
        assert.equal(store2.scene.voltages.length, 1);
        assert.equal(store2.scene.loops.length, 1);
        assert.equal(store2.scene.labels.length, 1);

        // Garde contre l'import d'un .pws de chimie
        assert.throws(
            () => store2.importJSON(JSON.stringify({ app: 'PhyWeb-Schemas', version: 1, items: [] })),
            (err) => err?.code === 'WRONG_APP_SCHEMAS'
        );

        assert.equal(sanitizeFilename('Circuit RC (charge)'), 'Circuit-RC-(charge)');
    });

    it('préserve groupId à la découpe de fil, sanitise settings/labels dans importJSON et gère e^-t + unités SI', () => {
        // 1. splitWireForComponent conserve groupId et nettoie les groupes orphelins
        const store = new CircuitStore();
        const w = store.addWireSegment(0, 0, 200, 0);
        const l = store.addLoop(100, 80);
        store.setSelection([{ kind: 'wire', id: w.id }, { kind: 'loop', id: l.id }]);
        const gid = store.groupSelected();
        assert.ok(gid);
        store.addComponent('resistor', 100, 0);
        assert.equal(store.scene.wires.length, 2);
        assert.equal(store.scene.wires[0].groupId, gid);
        assert.equal(store.scene.wires[1].groupId, gid);

        // Si le dipôle remplace toute la longueur du fil (0 segment), le groupe orphelin de l est nettoyé
        const storeExact = new CircuitStore();
        const wExact = storeExact.addWireSegment(0, 0, 80, 0);
        const lExact = storeExact.addLoop(40, 60);
        storeExact.setSelection([{ kind: 'wire', id: wExact.id }, { kind: 'loop', id: lExact.id }]);
        storeExact.groupSelected();
        storeExact.addComponent('resistor', 40, 0);
        assert.equal(storeExact.scene.wires.length, 0);
        assert.equal(lExact.groupId, undefined);

        // 2. Typographie : e^-t et unités SI romaines (J, N, Pa)
        assert.deepEqual(parseMathTokens('e^-t'), [
            { text: 'e', kind: 'normal' },
            { text: '-t', kind: 'sup' }
        ]);
        const latexUnits = renderMathLineTspans('E = 10 J + 5 N', 16, { fontStyle: 'latex' });
        assert.ok(latexUnits.includes('<tspan font-style="italic">E</tspan>'));
        assert.ok(!latexUnits.includes('<tspan font-style="italic">J</tspan>'));
        assert.ok(!latexUnits.includes('<tspan font-style="italic">N</tspan>'));

        // 3. importJSON sanitise settings et aligne fontSize des labels sur settings.fontSize
        const storeImp = new CircuitStore();
        storeImp.importJSON(JSON.stringify({
            app: 'PhyWeb-Electricite',
            version: 1,
            settings: { theme: 'invalide', strokeWidth: -5, fontSize: 200, fontStyle: 'bad', resistorStyle: 'zigzag' },
            components: [],
            wires: [],
            labels: [{ text: 'Test', x: 10, y: 20 }]
        }));
        assert.equal(storeImp.scene.settings.theme, 'pedago');
        assert.equal(storeImp.scene.settings.strokeWidth, 0.5);
        assert.equal(storeImp.scene.settings.fontSize, 32);
        assert.equal(storeImp.scene.settings.fontStyle, 'sans');
        assert.equal(storeImp.scene.settings.resistorStyle, 'zigzag');
        assert.equal(storeImp.scene.labels[0].fontSize, 32);
        assert.equal(storeImp.scene.labels[0].align, 'left');
    });
});

describe('Applet Schémas électriques — Modèles & Exports SVG/PDF', () => {
    it('construit et exporte tous les modèles (incluant Transfo + Pont de diodes 45°) sans erreur', () => {
        assert.ok(TEMPLATES.length >= 9);
        for (const tpl of TEMPLATES) {
            const scene = buildTemplateScene(tpl.id);
            assert.ok(scene && scene.components.length > 0, `Modèle vide : ${tpl.id}`);
            const bounds = computeSceneBounds(scene);
            assert.ok(bounds.width > 50 && bounds.height > 50);

            const svg = buildStandaloneSVG(scene, { transparent: false });
            assert.ok(svg.startsWith('<svg ') && svg.endsWith('</svg>'));
            const textTags = svg.match(/<text\b[^>]*>/g) || [];
            for (const tag of textTags) {
                assert.ok(tag.includes('stroke="none"'), `Texte sans stroke="none" dans ${tpl.id} : ${tag}`);
                assert.ok(tag.includes('font-weight="400"'), `Texte en gras non voulu dans ${tpl.id} : ${tag}`);
            }
            const svgBlank = buildStandaloneSVG(scene, { blankLabels: true });
            assert.ok(svgBlank.includes('viewBox='));
        }

        const graetz = buildTemplateScene('pont-diodes-transfo');
        assert.ok(graetz.components.some(c => c.type === 'transformateur'));
        assert.equal(graetz.components.filter(c => c.type === 'diode' && isDiagonal45(c.rotation)).length, 4);

        const printHtml = buildPrintDocumentHTML(graetz, { title: 'Redressement', orientation: 'landscape' });
        assert.ok(printHtml.includes('A4 landscape') && printHtml.includes('Redressement'));
        const prevHtml = buildImagePreviewHTML(graetz, { transparent: true });
        assert.ok(prevHtml.includes('<svg '));

        // Ancrage intelligent des étiquettes sur flèches verticales (évite tout chevauchement avec la flèche)
        assert.equal(computeSmartLabelPlacement(-1, 0, 18).anchor, 'end');
        assert.equal(computeSmartLabelPlacement(1, 0, 18).anchor, 'start');
        assert.equal(computeSmartLabelPlacement(0, -1, 18).anchor, 'middle');
        const rcSvg = buildStandaloneSVG(buildTemplateScene('circuit-rc'));
        assert.ok(rcSvg.includes('text-anchor="end"'), 'u_C(t) à gauche de la flèche verticale doit être ancré à droite (end)');

        // Flèche de tension du même côté que le label -> décalage automatique vers l'extérieur (pas de superposition)
        const sOverlap = new CircuitStore();
        sOverlap.addComponent('resistor', 0, 0, {
            props: { label: 'R', labelPos: 'top', showVoltage: true, voltageLabel: 'u_R(t)', voltageSide: 'top' }
        });
        const svgSame = buildStandaloneSVG(sOverlap.scene);
        const sOpp = new CircuitStore();
        sOpp.addComponent('resistor', 0, 0, {
            props: { label: 'R', labelPos: 'bottom', showVoltage: true, voltageLabel: 'u_R(t)', voltageSide: 'top' }
        });
        const svgOpp = buildStandaloneSVG(sOpp.scene);
        const extractArrowY = (s) => {
            const m = s.match(/class="attached-voltage"[^>]*>\s*<line[^>]*y1="(-?\d+(?:\.\d+)?)"/);
            return m ? Number(m[1]) : 0;
        };
        assert.ok(Math.abs(extractArrowY(svgSame)) > Math.abs(extractArrowY(svgOpp)) + 15, 'La flèche de tension doit s’écarter automatiquement du label quand ils sont du même côté');
    });

    it('oriente correctement la polarité (+ en haut) des générateurs DC dans les modèles et empile GBF sous la sinusoïde à toute rotation', () => {
        // Vérification physique des 4 modèles DC : la borne + (pin left, x = -hs) doit être en haut (wy < comp.y)
        for (const tplId of ['circuit-serie', 'circuit-derivation', 'mesure-u-i', 'circuit-rc']) {
            const scene = buildTemplateScene(tplId);
            const gen = scene.components.find(c => c.type === 'pile' || c.type === 'generateur-dc');
            assert.ok(gen, `Générateur manquant dans ${tplId}`);
            const pins = getWorldPins(gen, getCatalogItem);
            const plusPin = pins.find(p => p.id === 'left');
            const minusPin = pins.find(p => p.id === 'right');
            assert.ok(plusPin.wy < minusPin.wy, `${tplId} : la borne + doit être en haut (y=${plusPin.wy} < ${minusPin.wy})`);
        }

        // Vérification GBF tourné à -90° / 90° / 180° : sinusoïde et texte GBF dans le même groupe contre-tourné
        const gbfDef = getCatalogItem('generateur-ac');
        for (const rot of [-90, 90, 180]) {
            const svg = gbfDef.render({ showGbf: true }, `gbf_${rot}`, { strokeWidth: 2, strokeColor: '#0f172a', rotation: rot });
            const counterGroup = `<g transform="scale(1, 1) rotate(${(-rot).toFixed(1)})">`;
            const idxGroup = svg.indexOf(counterGroup);
            const idxWave = svg.indexOf('translate(0, -4)');
            const idxGbf = svg.indexOf('>GBF</text>');
            assert.ok(idxGroup !== -1 && idxWave > idxGroup && idxGbf > idxWave, `generateur-ac à ${rot}° doit empiler sinusoïde et GBF dans le groupe contre-tourné`);
        }
    });

    it('valide les corrections géométriques 1.3 (étiquettes asymétriques, ALI, bascule RS/Q̄, mode élève, ponts, bornes et pont-diviseur)', () => {
        // 1. Étiquettes sur composants asymétriques & symétrie
        const pot = { id: 'p1', type: 'potentiometre', x: 0, y: 0, rotation: 0, props: { label: 'P', labelPos: 'bottom' } };
        const potLabelSvg = renderComponentLabelSVG(pot, getCatalogItem('potentiometre'), { fontSize: 18 });
        const potY = Number(potLabelSvg.match(/y="(-?\d+(?:\.\d+)?)"/)[1]);
        assert.ok(potY > 20 && potY < 38, `Label bas du potentiomètre attendu près de y=+14, obtenu y=${potY}`);

        const thy = { id: 't1', type: 'thyristor', x: 0, y: 0, rotation: 0, props: { label: 'Th', labelPos: 'bottom' } };
        const thyLabelSvg = renderComponentLabelSVG(thy, getCatalogItem('thyristor'), { fontSize: 18 });
        const thyY = Number(thyLabelSvg.match(/y="(-?\d+(?:\.\d+)?)"/)[1]);
        assert.ok(thyY >= 52, `Label bas du thyristor doit dégager la borne gâchette (y=40), obtenu y=${thyY}`);

        const bjt = { id: 'b1', type: 'transistor-bipolaire', x: 0, y: 0, rotation: 0, flipX: false, props: { label: 'T', labelPos: 'right' } };
        const bjtFlipped = { ...bjt, flipX: true };
        const bjtX = Number(renderComponentLabelSVG(bjt, getCatalogItem('transistor-bipolaire'), { fontSize: 18 }).match(/x="(-?\d+(?:\.\d+)?)"/)[1]);
        const bjtFlipX = Number(renderComponentLabelSVG(bjtFlipped, getCatalogItem('transistor-bipolaire'), { fontSize: 18 }).match(/x="(-?\d+(?:\.\d+)?)"/)[1]);
        assert.equal(bjtX, 38);
        assert.equal(bjtFlipX, 50);

        // 2. ALI triangle avec alimentation : pas de jour (y1 = ±19.5)
        const aliSvg = getCatalogItem('ali').render({ style: 'triangle', showSupply: true }, 'ali1', { strokeWidth: 2 });
        assert.ok(aliSvg.includes('y1="-19.5"') && aliSvg.includes('y1="19.5"'));

        // 3. Bascule RS ignore showSetReset et utilise un trait SVG pour Q barre
        const basculeDef = getCatalogItem('bascule');
        assert.equal(basculeDef.getPins({ kind: 'RS', showSetReset: true }).length, 4);
        const bascSvg = basculeDef.render({ kind: 'D', showSetReset: false }, 'basc1', { strokeWidth: 2, strokeColor: '#0f172a', rotation: 0 });
        assert.ok(!bascSvg.includes('Q̄'), 'Q barre doit être rendu avec une ligne SVG et non U+0304');
        assert.ok(bascSvg.includes('y1="-6.8"'), 'La barre SVG au-dessus de Q doit être présente');

        // 4. Mode élève sur non-dipôle : trace les fils vers les bornes et centre le ?
        const blankPotSvg = renderStudentBlankBox(pot, getCatalogItem('potentiometre'), { strokeWidth: 2, strokeColor: '#0f172a', rotation: 0 });
        assert.equal((blankPotSvg.match(/<line /g) || []).length, 3, 'Le potentiomètre masqué doit conserver ses 3 fils de connexion');
        assert.ok(!blankPotSvg.includes('translate(0.0, 0.0)'), 'Le ? du potentiomètre masqué doit être centré dans sa BBox');

        // 5. Croisements en pont : ignoré s'il y a un nœud, et arc normalisé quel que soit le sens du fil
        const wiresX = [
            { id: 'w1', x1: 0, y1: 40, x2: 120, y2: 40 },
            { id: 'w2', x1: 60, y1: 0, x2: 60, y2: 80 }
        ];
        const withNode = computeWireCrossings(wiresX, [{ id: 'n1', type: 'noeud', x: 60, y: 40 }]);
        assert.equal(withNode.size, 0, 'Un croisement relié par un composant noeud ne doit pas tracer de pont');

        const dLR = buildWirePathD({ x1: 0, y1: 40, x2: 120, y2: 40 }, [{ x: 60, y: 40, t: 0.5 }]);
        const dRL = buildWirePathD({ x1: 120, y1: 40, x2: 0, y2: 40 }, [{ x: 60, y: 40, t: 0.5 }]);
        assert.ok(dLR.includes('A 6,6 0 0,1 ') && dRL.includes('A 6,6 0 0,0 '), 'Le pont horizontal doit toujours bomber vers le haut');

        // 6. Auto-nœud : pas de point noir sur une borne ouverte (○), mais conservé sur vcc
        const sceneOpenBorne = {
            components: [{ id: 'b1', type: 'borne', x: 60, y: 0, props: { style: 'open' } }],
            wires: [{ id: 'w1', x1: 0, y1: 0, x2: 120, y2: 0 }]
        };
        assert.equal(computeAutoJunctions(sceneOpenBorne, getCatalogItem).length, 0);

        const sceneVccBorne = {
            components: [{ id: 'b2', type: 'borne', x: 60, y: 0, props: { style: 'vcc' } }],
            wires: [{ id: 'w1', x1: 0, y1: 0, x2: 120, y2: 0 }]
        };
        assert.equal(computeAutoJunctions(sceneVccBorne, getCatalogItem).length, 1);

        // 7. Modèle pont-diviseur intégralement aligné sur la grille 20 px
        const div = buildTemplateScene('pont-diviseur');
        for (const c of div.components) {
            assert.equal(Math.abs(c.x % GRID_SIZE), 0, `Composant ${c.type} x=${c.x} hors grille`);
            assert.equal(Math.abs(c.y % GRID_SIZE), 0, `Composant ${c.type} y=${c.y} hors grille`);
        }
        for (const w of div.wires) {
            assert.equal(Math.abs(w.x1 % GRID_SIZE), 0, `Fil x1=${w.x1} hors grille`);
            assert.equal(Math.abs(w.y1 % GRID_SIZE), 0, `Fil y1=${w.y1} hors grille`);
            assert.equal(Math.abs(w.x2 % GRID_SIZE), 0, `Fil x2=${w.x2} hors grille`);
            assert.equal(Math.abs(w.y2 % GRID_SIZE), 0, `Fil y2=${w.y2} hors grille`);
        }
    });

    it('élargit computeSceneBounds pour ne jamais rogner les étiquettes longues (composants, tensions attachées, intensités)', () => {
        // 1. Étiquette longue sur un composant à droite
        const sShort = new CircuitStore();
        sShort.addComponent('resistor', 0, 0, { rotation: 90, props: { label: 'R', labelPos: 'right' } });
        const sLong = new CircuitStore();
        sLong.addComponent('resistor', 0, 0, { rotation: 90, props: { label: 'R_1 = 10 kΩ (précision 1%)', labelPos: 'right' } });
        const bShort = computeSceneBounds(sShort.scene, 0);
        const bLong = computeSceneBounds(sLong.scene, 0);
        assert.ok(bLong.x + bLong.width > bShort.x + bShort.width + 120, `Le bord droit doit s’étendre pour le texte long (${bLong.x + bLong.width} vs ${bShort.x + bShort.width})`);

        // 2. Flèche de tension attachée avec un long libellé à gauche d’un dipôle vertical
        const sVoltShort = new CircuitStore();
        sVoltShort.addComponent('resistor', 0, 0, { rotation: 90, props: { label: '', labelPos: 'none', showVoltage: true, voltageLabel: 'u', voltageSide: 'bottom' } });
        const sVoltLong = new CircuitStore();
        sVoltLong.addComponent('resistor', 0, 0, { rotation: 90, props: { label: '', labelPos: 'none', showVoltage: true, voltageLabel: 'u_{AB}(t) = 12,0 V', voltageSide: 'bottom' } });
        const bVoltShort = computeSceneBounds(sVoltShort.scene, 0);
        const bVoltLong = computeSceneBounds(sVoltLong.scene, 0);
        assert.ok(bVoltLong.x < bVoltShort.x - 80, `Le bord gauche doit s’étendre pour la tension longue (${bVoltLong.x} vs ${bVoltShort.x})`);

        // 3. Flèche d'intensité avec un long libellé sur un fil vertical
        const sWireShort = new CircuitStore();
        sWireShort.addWireSegment(0, -60, 0, 60, { currentArrow: { enabled: true, label: 'I', side: 'bottom', pos: 0.5 } });
        const sWireLong = new CircuitStore();
        sWireLong.addWireSegment(0, -60, 0, 60, { currentArrow: { enabled: true, label: 'i_1(t) = 20 mA', side: 'bottom', pos: 0.5 } });
        const bWireShort = computeSceneBounds(sWireShort.scene, 0);
        const bWireLong = computeSceneBounds(sWireLong.scene, 0);
        assert.ok(bWireLong.x + bWireLong.width > bWireShort.x + bWireShort.width + 60, `Le bord droit doit s’étendre pour l’intensité longue (${bWireLong.x + bWireLong.width} vs ${bWireShort.x + bWireShort.width})`);
    });

    it('désactive tous les contrôles d’édition de l’inspecteur sur un élément verrouillé (composant, fil, tension, maille, légende)', () => {
        const origDoc = global.document;
        const noopEl = () => ({ innerHTML: '', classList: { toggle: () => false }, addEventListener: () => {}, setAttribute: () => {}, querySelector: () => null, querySelectorAll: () => [] });
        global.document = { getElementById: () => noopEl() };
        try {
            const store = new CircuitStore();
            const titleEl = noopEl();
            const bodyEl = noopEl();
            const inspector = createInspectorController({
                store,
                editor: { wireMode: 'ortho', snapEnabled: true, showGrid: true, transparentExport: false },
                dom: { inspectorTitleEl: titleEl, inspectorBodyEl: bodyEl, btnToggleSnap: noopEl(), btnToggleGrid: noopEl() },
                escHtml: (s) => String(s ?? ''),
                renderScene: () => {},
                rotateSelectedBy: () => {},
                flipSelected: () => {},
                alignSelectedElements: () => {},
                distributeSelectedElements: () => {},
                applyViewportTransform: () => {},
                setWireMode: () => {}
            });

            const comp = store.addComponent('resistor', 0, 0);
            const wire = store.addWireSegment(0, 40, 120, 40, { currentArrow: { enabled: true, label: 'I', reverse: false, side: 'top', pos: 0.5, color: '', electronMode: false } });
            const volt = store.addVoltage(0, 0, 0, -80, 'u_R');
            const loop = store.addLoop(40, 40);
            const lbl = store.addLabel(0, 80, 'Texte');

            const checkAllEditableControlsDisabled = (kind, el) => {
                el.locked = true;
                store.selection = { kind, id: el.id };
                inspector.renderInspector();
                const html = bodyEl.innerHTML;
                const controlTags = html.match(/<(?:input|select|textarea|button)\b[^>]*>/g) || [];
                assert.ok(controlTags.length >= 5, `Contrôles attendus pour ${kind}`);
                for (const tag of controlTags) {
                    const isAllowed = tag.includes('id="btnDupEl"') || tag.includes('id="btnLockEl"');
                    if (isAllowed) {
                        assert.ok(!tag.includes('disabled'), `${kind} : Dupliquer/Déverrouiller doit rester actif : ${tag}`);
                    } else {
                        assert.ok(tag.includes('disabled'), `${kind} verrouillé : contrôle encore actif : ${tag}`);
                    }
                }
            };

            checkAllEditableControlsDisabled('component', comp);
            checkAllEditableControlsDisabled('wire', wire);
            checkAllEditableControlsDisabled('voltage', volt);
            checkAllEditableControlsDisabled('loop', loop);
            checkAllEditableControlsDisabled('label', lbl);
        } finally {
            global.document = origDoc;
        }
    });

    it('gère l’édition inline (multi-lignes, oscilloscope/quadripôle), la fermeture globale du menu contextuel et pointercancel', () => {
        // 1. Propriété ciblée par double-clic selon le type de composant
        assert.equal(resolveComponentInlineProp({ type: 'oscilloscope', props: { channel: 'Y_1', label: '' } }).prop, 'channel');
        assert.equal(resolveComponentInlineProp({ type: 'quadripole', props: { innerText: 'Filtre', label: '' } }).prop, 'innerText');
        assert.equal(resolveComponentInlineProp({ type: 'dipole-generique', props: { innerText: 'D', label: '' } }).prop, 'innerText');
        assert.equal(resolveComponentInlineProp({ type: 'dipole-generique', props: { innerText: 'D', label: 'Z_1' } }).prop, 'label');
        assert.equal(resolveComponentInlineProp({ type: 'resistor', props: { label: 'R' } }).prop, 'label');

        // 2. Test comportemental avec DOM minimal (textarea multi-lignes, dblclick oscilloscope, fermeture menu, pointercancel)
        const origDoc = global.document;
        const origWin = global.window;
        const docListeners = new Map();
        const winListeners = new Map();
        const createdEls = [];

        const makeEl = (tag = 'div') => {
            const listeners = new Map();
            const el = {
                tagName: tag.toUpperCase(),
                style: {},
                className: '',
                value: '',
                removed: false,
                offsetWidth: 160,
                offsetHeight: 120,
                classList: {
                    set: new Set(),
                    add(c) { this.set.add(c); },
                    remove(c) { this.set.delete(c); },
                    contains(c) { return this.set.has(c); }
                },
                addEventListener(type, fn) {
                    if (!listeners.has(type)) listeners.set(type, []);
                    listeners.get(type).push(fn);
                },
                dispatch(type, ev = {}) {
                    for (const fn of listeners.get(type) || []) fn(ev);
                },
                getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
                querySelectorAll: () => [],
                contains: (t) => t === el,
                focus: () => {},
                select: () => {},
                appendChild: (c) => c,
                remove() { this.removed = true; }
            };
            return el;
        };

        const svgEl = makeEl('svg');
        const stageEl = makeEl('main');
        const bodyEl = makeEl('body');

        global.document = {
            body: bodyEl,
            createElement(tag) {
                const el = makeEl(tag);
                createdEls.push(el);
                return el;
            },
            querySelector: () => null,
            addEventListener(type, fn) {
                if (!docListeners.has(type)) docListeners.set(type, []);
                docListeners.get(type).push(fn);
            }
        };
        global.window = {
            innerWidth: 1200,
            innerHeight: 800,
            addEventListener(type, fn) {
                if (!winListeners.has(type)) winListeners.set(type, []);
                winListeners.get(type).push(fn);
            }
        };

        try {
            const store = new CircuitStore();
            const editor = { tool: 'select', snapEnabled: true, zoom: 1, panX: 0, panY: 0, drag: null, spaceDown: false };
            createInteractionsController({
                store,
                editor,
                dom: { stageEl, svgEl },
                escHtml: (s) => String(s ?? ''),
                notify: () => {},
                clientToScene: (x, y) => ({ x, y }),
                renderScene: () => {},
                renderOverlay: () => {},
                renderInspector: () => {},
                setTool: () => {},
                fitViewToScene: () => {},
                rotateSelectedBy: () => {},
                flipSelected: () => {}
            });

            // Double-clic sur légende multi-lignes -> ouvre un TEXTAREA et préserve \n
            const lbl = store.addLabel(100, 100, 'Ligne 1\nLigne 2');
            svgEl.dispatch('dblclick', {
                target: { closest: (sel) => (sel === '[data-kind][data-id]' ? { dataset: { kind: 'label', id: lbl.id } } : null) }
            });
            const editorEl = createdEls[createdEls.length - 1];
            assert.equal(editorEl.tagName, 'TEXTAREA');
            assert.equal(editorEl.value, 'Ligne 1\nLigne 2');
            editorEl.value = 'Ligne 1\nLigne 2\nLigne 3';
            editorEl.dispatch('keydown', { key: 'Enter', shiftKey: false, preventDefault: () => {} });
            assert.equal(lbl.text, 'Ligne 1\nLigne 2\nLigne 3');

            // Double-clic sur oscilloscope -> édite props.channel (et non props.label)
            const osc = store.addComponent('oscilloscope', 200, 100);
            svgEl.dispatch('dblclick', {
                target: { closest: (sel) => (sel === '[data-kind][data-id]' ? { dataset: { kind: 'component', id: osc.id } } : null) }
            });
            const oscInput = createdEls[createdEls.length - 1];
            assert.equal(oscInput.tagName, 'INPUT');
            assert.equal(oscInput.value, 'Y_1');
            oscInput.value = 'CH2';
            oscInput.dispatch('keydown', { key: 'Enter', preventDefault: () => {} });
            assert.equal(osc.props.channel, 'CH2');
            assert.equal(osc.props.label, '');

            // Fermeture du menu contextuel lors d'un clic hors menu (document.pointerdown)
            svgEl.dispatch('pointerdown', { button: 2, clientX: 50, clientY: 50, preventDefault: () => {}, target: { closest: () => null } });
            for (const fn of winListeners.get('pointerup') || []) fn({ clientX: 50, clientY: 50 });
            const menuEl = createdEls.find(el => el.className === 'schemas-context-menu');
            assert.ok(menuEl && !menuEl.removed, 'Le menu contextuel doit être ouvert');
            for (const fn of docListeners.get('pointerdown') || []) fn({ target: stageEl });
            assert.equal(menuEl.removed, true, 'Un clic hors du menu doit fermer le menu contextuel');

            // pointercancel remet editor.drag à null
            editor.drag = { kind: 'pan', startClientX: 0, startClientY: 0, startPanX: 0, startPanY: 0 };
            for (const fn of winListeners.get('pointercancel') || []) fn({});
            assert.equal(editor.drag, null, 'pointercancel doit réinitialiser editor.drag');
        } finally {
            global.document = origDoc;
            global.window = origWin;
        }
    });

    it('gère les raccourcis clavier (Ctrl+N, F1, AltGraph, Maj+Flèches), le glisser-supprimer et le tiroir partagé', async () => {
        const { createInteractionsController } = await import('../../applets/electricite/modules/interactions.js');
        const { createDrawerController } = await import('../../applets/electricite/modules/drawer.js');

        const origDoc = global.document;
        const origWin = global.window;

        const winListeners = new Map();
        const docListeners = new Map();
        const makeEl = (tag, rect = { left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 }) => {
            const listeners = new Map();
            const attrs = new Map();
            const styles = new Map();
            const el = {
                tagName: tag.toUpperCase(),
                value: '',
                hidden: false,
                innerHTML: '',
                textContent: '',
                title: '',
                style: {
                    setProperty: (k, v) => styles.set(k, v),
                    getPropertyValue: (k) => styles.get(k) || ''
                },
                classList: {
                    set: new Set(),
                    add(...cs) { cs.forEach(c => this.set.add(c)); },
                    remove(...cs) { cs.forEach(c => this.set.delete(c)); },
                    toggle(c, force) {
                        if (force === undefined) {
                            if (this.set.has(c)) { this.set.delete(c); return false; }
                            this.set.add(c); return true;
                        }
                        if (force) this.set.add(c); else this.set.delete(c);
                        return Boolean(force);
                    },
                    contains(c) { return this.set.has(c); }
                },
                setAttribute: (k, v) => attrs.set(k, String(v)),
                getAttribute: (k) => attrs.get(k) ?? null,
                addEventListener(type, fn) {
                    if (!listeners.has(type)) listeners.set(type, []);
                    listeners.get(type).push(fn);
                },
                dispatch(type, ev = {}) {
                    for (const fn of listeners.get(type) || []) fn(ev);
                },
                getBoundingClientRect: () => rect,
                querySelectorAll: () => [],
                contains: (t) => t === el,
                focus: () => {},
                select: () => {},
                appendChild: (c) => c,
                remove() {}
            };
            return el;
        };

        const svgEl = makeEl('svg');
        const stageEl = makeEl('main');
        const bodyEl = makeEl('body');
        const drawerEl = makeEl('aside', { left: 0, top: 620, right: 1200, bottom: 800, width: 1200, height: 180 });
        drawerEl.parentElement = makeEl('div', { left: 0, top: 0, right: 1200, bottom: 800, width: 1200, height: 800 });
        const drawerTabsEl = makeEl('div');
        const drawerGridEl = makeEl('div');
        const drawerSearchEl = makeEl('input');
        const resizeHandleEl = makeEl('div');
        const stageDeleteZoneEl = makeEl('div', { left: 400, top: 740, right: 800, bottom: 780, width: 400, height: 40 });
        const stageDeleteZoneTextEl = makeEl('span');

        const byId = {
            drawerResizeHandle: resizeHandleEl,
            btnToggleDrawer: makeEl('button'),
            btnShowDrawer: makeEl('button'),
            btnExpandDrawer: makeEl('button'),
            btnClearSearch: makeEl('button')
        };

        const storage = new Map();
        global.document = {
            body: bodyEl,
            activeElement: bodyEl,
            getElementById: (id) => byId[id] || null,
            createElement: (tag) => makeEl(tag),
            querySelector: () => null,
            addEventListener(type, fn) {
                if (!docListeners.has(type)) docListeners.set(type, []);
                docListeners.get(type).push(fn);
            }
        };
        global.window = {
            innerWidth: 1200,
            innerHeight: 800,
            localStorage: {
                getItem: (k) => storage.get(k) ?? null,
                setItem: (k, v) => storage.set(k, String(v))
            },
            addEventListener(type, fn) {
                if (!winListeners.has(type)) winListeners.set(type, []);
                winListeners.get(type).push(fn);
            },
            removeEventListener(type, fn) {
                const list = winListeners.get(type);
                if (list) winListeners.set(type, list.filter(f => f !== fn));
            }
        };

        try {
            const store = new CircuitStore();
            const editor = {
                tool: 'select',
                activeCategory: 'all',
                searchQuery: '',
                snapEnabled: true,
                zoom: 1,
                panX: 0,
                panY: 0,
                drag: null,
                spaceDown: false
            };
            let newCalls = 0;
            let saveCalls = 0;
            let helpCalls = 0;

            createInteractionsController({
                store,
                editor,
                dom: { stageEl, svgEl, drawerEl, stageDeleteZoneEl, stageDeleteZoneTextEl },
                escHtml: (s) => String(s ?? ''),
                notify: () => {},
                clientToScene: (x, y) => ({ x, y }),
                renderScene: () => {},
                renderOverlay: () => {},
                renderInspector: () => {},
                setTool: () => {},
                fitViewToScene: () => {},
                rotateSelectedBy: () => {},
                flipSelected: () => {},
                handleNewScene: () => { newCalls++; },
                handleSaveJSON: () => { saveCalls++; },
                openShortcutsModal: () => { helpCalls++; }
            });

            const fireKey = (ev) => {
                let prevented = false;
                const event = {
                    target: bodyEl,
                    ctrlKey: false,
                    metaKey: false,
                    altKey: false,
                    shiftKey: false,
                    getModifierState: () => false,
                    preventDefault: () => { prevented = true; },
                    ...ev
                };
                for (const fn of winListeners.get('keydown') || []) fn(event);
                return prevented;
            };

            // Ctrl+N et F1
            assert.equal(fireKey({ key: 'n', ctrlKey: true }), true);
            assert.equal(newCalls, 1, 'Ctrl+N doit déclencher handleNewScene');
            assert.equal(fireKey({ key: 'F1' }), true);
            assert.equal(helpCalls, 1, 'F1 doit ouvrir la modale des raccourcis');

            // Garde AltGraph (AZERTY Windows : ctrlKey+altKey simultanés)
            fireKey({ key: 'n', ctrlKey: true, altKey: true, getModifierState: (k) => k === 'AltGraph' });
            fireKey({ key: 's', ctrlKey: true, altKey: true, getModifierState: (k) => k === 'AltGraph' });
            assert.equal(newCalls, 1, 'AltGraph ne doit pas déclencher Ctrl+N');
            assert.equal(saveCalls, 0, 'AltGraph ne doit pas déclencher Ctrl+S');

            // Flèches : 5 px normal, 20 px (GRID_SIZE) avec Maj
            const r = store.addComponent('resistor', 100, 100);
            fireKey({ key: 'ArrowRight' });
            assert.equal(r.x, 105, 'Flèche droite seule déplace de 5 px');
            fireKey({ key: 'ArrowRight', shiftKey: true });
            assert.equal(r.x, 125, 'Maj+Flèche droite déplace de GRID_SIZE (20 px)');

            // Glisser un composant sur le tiroir inférieur -> suppression + Undo restaure sa position initiale
            editor.drag = {
                kind: 'move',
                startX: 125,
                startY: 100,
                moved: false,
                pushed: false,
                items: [{ kind: 'component', el: r, orig: { x: 125, y: 100 } }]
            };
            for (const fn of winListeners.get('pointermove') || []) fn({ clientX: 200, clientY: 700, altKey: false });
            assert.equal(drawerEl.classList.contains('is-drop-delete'), true, 'Le survol du tiroir doit activer .is-drop-delete');
            for (const fn of winListeners.get('pointerup') || []) fn({ clientX: 200, clientY: 700 });
            assert.equal(drawerEl.classList.contains('is-drop-delete'), false, 'Le relâchement doit nettoyer .is-drop-delete');
            assert.equal(store.scene.components.length, 0, 'Relâcher sur le tiroir doit supprimer le composant');
            assert.equal(store.undo(), true, 'Undo doit restaurer le composant supprimé par glisser-déposer');
            assert.equal(store.scene.components.length, 1);
            assert.equal(store.scene.components[0].x, 125, 'Undo doit restaurer la position d’avant le drag');

            // Tiroir partagé : message recherche vide + redimensionnement clavier sur drawerResizeHandle
            const drawerCtrl = createDrawerController({
                store,
                editor,
                dom: { stageEl, drawerEl, drawerTabsEl, drawerGridEl, drawerSearchEl },
                escHtml: (s) => String(s ?? ''),
                clientToScene: (x, y) => ({ x, y }),
                getViewportCenterScene: () => ({ x: 100, y: 100 }),
                setTool: () => {},
                renderScene: () => {},
                renderOverlay: () => {},
                renderInspector: () => {}
            });
            editor.searchQuery = 'xyz_introuvable';
            drawerCtrl.buildDrawerGrid();
            assert.match(drawerGridEl.innerHTML, /Aucun symbole trouvé pour « xyz_introuvable »\./);

            // Clavier sur la poignée : End agrandit en grille, Home réduit, ArrowDown au minimum masque
            resizeHandleEl.dispatch('keydown', { key: 'End', preventDefault: () => {} });
            assert.equal(drawerEl.classList.contains('is-expanded'), true, 'End doit passer le tiroir en grille multi-lignes');
            resizeHandleEl.dispatch('keydown', { key: 'Home', preventDefault: () => {} });
            assert.equal(drawerEl.classList.contains('is-expanded'), false, 'Home doit ramener le tiroir à la hauteur minimale');
            resizeHandleEl.dispatch('keydown', { key: 'ArrowDown', preventDefault: () => {} });
            assert.equal(drawerCtrl.isDrawerHidden(), true, 'ArrowDown à hauteur minimale doit masquer le tiroir');
        } finally {
            global.document = origDoc;
            global.window = origWin;
        }
    });

    it('vérifie la cohérence physique (+/− vs sens de I et conventions) de tous les modèles', () => {
        for (const tpl of TEMPLATES) {
            const scene = buildTemplateScene(tpl.id);
            const gen = scene.components.find(c => c.type === 'pile' || c.type === 'generateur-dc');
            const currentWires = scene.wires.filter(w => w.currentArrow?.enabled);

            if (gen && currentWires.length > 0) {
                const pins = getWorldPins(gen, getCatalogItem);
                const plusPin = pins.find(p => p.id === 'left');
                const minusPin = pins.find(p => p.id === 'right');
                assert.ok(plusPin && minusPin && plusPin.wy < minusPin.wy, `${tpl.id} : borne + doit être au-dessus de −`);

                // Le fil principal de la branche haute part du côté + vers la droite (sens conventionnel)
                const topBranchWire = currentWires.find(w => Math.abs(w.y1 - w.y2) < 1 && w.y1 < gen.y);
                assert.ok(topBranchWire, `${tpl.id} : une flèche de courant doit figurer sur la branche supérieure`);
                const dirX = (topBranchWire.x2 - topBranchWire.x1) * (topBranchWire.currentArrow.reverse ? -1 : 1);
                assert.ok(dirX > 0, `${tpl.id} : le courant I sur la branche haute doit sortir de la borne + vers la droite (dirX=${dirX})`);
            }
        }

        // Mesure U/I : bornes A et V du côté + (gauche/haut), COM du côté − (droite/bas)
        const mesure = buildTemplateScene('mesure-u-i');
        const amp = mesure.components.find(c => c.type === 'amperemetre');
        const volt = mesure.components.find(c => c.type === 'voltmetre');
        const ampPins = getWorldPins(amp, getCatalogItem);
        const voltPins = getWorldPins(volt, getCatalogItem);
        assert.ok(ampPins.find(p => p.id === 'left').wx < ampPins.find(p => p.id === 'right').wx, 'Ampèremètre : borne A à gauche (côté +)');
        assert.ok(voltPins.find(p => p.id === 'left').wy < voltPins.find(p => p.id === 'right').wy, 'Voltmètre : borne V en haut (côté +)');

        // Convention récepteur dans RC et RLC (u opposé au sens de i(t))
        for (const tplId of ['circuit-rc', 'circuit-rlc']) {
            const scene = buildTemplateScene(tplId);
            const receptors = scene.components.filter(c => c.props?.showVoltage);
            assert.ok(receptors.length >= 2, `${tplId} doit afficher les tensions récepteur`);
            for (const r of receptors) {
                assert.equal(r.props.voltageReverse, true, `${tplId} : ${r.type} doit être orienté en convention récepteur`);
            }
        }

        // Pont de diodes de Graetz : i_s sort du nœud cathodes (160, 0) vers la droite et u_s(t) pointe vers le haut
        const graetz = buildTemplateScene('pont-diodes-transfo');
        const isWire = graetz.wires.find(w => w.currentArrow?.enabled);
        assert.ok(isWire && isWire.x1 === 160 && isWire.x2 > isWire.x1 && !isWire.currentArrow.reverse);
        const usVolt = graetz.voltages.find(v => v.label === 'u_s(t)');
        assert.ok(usVolt && usVolt.y2 < usVolt.y1, 'u_s(t) doit pointer vers la borne positive (haut)');
    });

    it('termine proprement la chaîne de fil (W) sur borne, extrémité/milieu de fil et double-clic, et protège les éléments verrouillés', async () => {
        const { createInteractionsController } = await import('../../applets/electricite/modules/interactions.js');

        const origDoc = global.document;
        const origWin = global.window;

        const winListeners = new Map();
        const docListeners = new Map();
        const createdEls = [];
        const makeEl = (tag) => {
            const listeners = new Map();
            return {
                tagName: tag.toUpperCase(),
                style: {},
                classList: {
                    set: new Set(),
                    add(c) { this.set.add(c); },
                    remove(c) { this.set.delete(c); },
                    toggle(c, f) { if (f) this.set.add(c); else this.set.delete(c); return Boolean(f); },
                    contains(c) { return this.set.has(c); }
                },
                addEventListener(type, fn) {
                    if (!listeners.has(type)) listeners.set(type, []);
                    listeners.get(type).push(fn);
                },
                dispatch(type, ev = {}) {
                    for (const fn of listeners.get(type) || []) fn(ev);
                },
                getBoundingClientRect: () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 }),
                querySelectorAll: () => [],
                contains: () => false,
                appendChild: (c) => c,
                remove() {}
            };
        };

        const svgEl = makeEl('svg');
        const stageEl = makeEl('main');
        const bodyEl = makeEl('body');
        global.document = {
            body: bodyEl,
            activeElement: bodyEl,
            createElement(tag) {
                const el = makeEl(tag);
                createdEls.push(el);
                return el;
            },
            querySelector: () => null,
            addEventListener(type, fn) {
                if (!docListeners.has(type)) docListeners.set(type, []);
                docListeners.get(type).push(fn);
            }
        };
        global.window = {
            innerWidth: 1200,
            innerHeight: 800,
            addEventListener(type, fn) {
                if (!winListeners.has(type)) winListeners.set(type, []);
                winListeners.get(type).push(fn);
            }
        };

        try {
            const store = new CircuitStore();
            const editor = {
                tool: 'wire',
                wireMode: 'straight',
                wireDefaults: {},
                snapEnabled: true,
                zoom: 1,
                panX: 0,
                panY: 0,
                drag: null,
                pendingWire: null,
                spaceDown: false
            };

            createInteractionsController({
                store,
                editor,
                dom: { stageEl, svgEl },
                escHtml: (s) => String(s ?? ''),
                notify: () => {},
                clientToScene: (x, y) => ({ x, y }),
                renderScene: () => {},
                renderOverlay: () => {},
                renderInspector: () => {},
                setTool: (t) => { editor.tool = t; },
                fitViewToScene: () => {},
                rotateSelectedBy: () => {},
                flipSelected: () => {}
            });

            const clickWire = (x, y, detail = 1) => {
                svgEl.dispatch('pointerdown', {
                    button: 0,
                    detail,
                    clientX: x,
                    clientY: y,
                    altKey: false,
                    shiftKey: false,
                    preventDefault: () => {},
                    target: { closest: () => null }
                });
            };

            // 1. Fil de référence horizontal de (0, 100) à (200, 100)
            store.addWireSegment(0, 100, 200, 100);

            // 2. Tracer en chaîne vers le milieu du fil existant (wire-mid) -> termine la chaîne
            clickWire(100, 20);
            assert.ok(editor.pendingWire, 'Premier clic sur grille démarre la chaîne');
            clickWire(100, 100); // wire-mid sur (0,100)-(200,100)
            assert.equal(editor.pendingWire, null, 'Cliquer sur le milieu d’un fil existant (wire-mid) doit terminer la chaîne');
            assert.equal(store.scene.wires.length, 2);

            // 3. Double-clic juste après fin de chaîne ne redémarre pas une chaîne orpheline
            clickWire(100, 100, 2);
            assert.equal(editor.pendingWire, null, 'Le 2e clic d’un double-clic ne doit pas démarrer un nouveau fil');

            // 4. Tracer vers une extrémité de fil existant (wire-end) -> termine la chaîne
            clickWire(200, 20);
            assert.ok(editor.pendingWire);
            clickWire(200, 100); // wire-end
            assert.equal(editor.pendingWire, null, 'Cliquer sur une extrémité de fil existant (wire-end) doit terminer la chaîne');
            assert.equal(store.scene.wires.length, 3);

            // 5. Tracer sur grille libre continue la chaîne, puis double-clic fluide (avec léger jitter 4 px) termine sans segment parasite
            clickWire(300, 20);
            clickWire(360, 20);
            assert.ok(editor.pendingWire, 'Un clic sur grille libre doit poursuivre la chaîne');
            const wiresBeforeDbl = store.scene.wires.length;
            clickWire(364, 22, 2);
            assert.equal(editor.pendingWire, null, 'Un double-clic fluide doit terminer la chaîne');
            assert.equal(store.scene.wires.length, wiresBeforeDbl, 'Le double-clic ne doit ajouter aucun segment parasite');

            // 6. Protection des éléments verrouillés côté interactions & store
            editor.tool = 'select';
            const sw = store.addComponent('interrupteur', 400, 100, { props: { closed: false } });
            const wLock = store.addWireSegment(400, 200, 500, 200);
            const lblLock = store.addLabel(400, 260, 'Figé');
            sw.locked = true;
            wLock.locked = true;
            lblLock.locked = true;

            store.setSelection([
                { kind: 'component', id: sw.id },
                { kind: 'wire', id: wLock.id },
                { kind: 'label', id: lblLock.id }
            ]);
            assert.equal(store.deleteSelected(), false, 'deleteSelected ne doit rien supprimer si tout est verrouillé');
            assert.equal(store.cutSelected(), 0, 'cutSelected ne doit rien couper si tout est verrouillé');

            // Flèches clavier ignorées sur éléments verrouillés
            for (const fn of winListeners.get('keydown') || []) {
                fn({
                    key: 'ArrowRight',
                    target: bodyEl,
                    ctrlKey: false,
                    metaKey: false,
                    altKey: false,
                    shiftKey: false,
                    getModifierState: () => false,
                    preventDefault: () => {}
                });
            }
            assert.equal(sw.x, 400, 'Flèche droite ne doit pas déplacer un composant verrouillé');
            assert.equal(wLock.x1, 400, 'Flèche droite ne doit pas déplacer un fil verrouillé');

            // Double-clic bloqué sur interrupteur, fil et légende verrouillés
            const createdBefore = createdEls.length;
            svgEl.dispatch('dblclick', { target: { closest: (sel) => (sel === '[data-kind][data-id]' ? { dataset: { kind: 'component', id: sw.id } } : null) } });
            svgEl.dispatch('dblclick', { target: { closest: (sel) => (sel === '[data-kind][data-id]' ? { dataset: { kind: 'wire', id: wLock.id } } : null) } });
            svgEl.dispatch('dblclick', { target: { closest: (sel) => (sel === '[data-kind][data-id]' ? { dataset: { kind: 'label', id: lblLock.id } } : null) } });
            assert.equal(sw.props.closed, false, 'Double-clic ne doit pas basculer un interrupteur verrouillé');
            assert.equal(wLock.currentArrow.enabled, false, 'Double-clic ne doit pas modifier un fil verrouillé');
            assert.equal(createdEls.length, createdBefore, 'Double-clic ne doit pas ouvrir d’éditeur inline sur une légende verrouillée');
        } finally {
            global.document = origDoc;
            global.window = origWin;
        }
    });

    it('propose une passerelle homogène avec transfert direct entre les deux éditeurs .pws (electricite ↔ schemas)', async () => {
        const origDoc = global.document;
        const origWin = global.window;
        const origSession = global.sessionStorage;

        const localMap = new Map();
        const sessionMap = new Map();
        const openedUrls = [];
        const createdModals = [];
        const winEvents = new Map();

        const makeDomNode = (tag) => {
            const listeners = new Map();
            const children = [];
            const node = {
                tagName: tag.toUpperCase(),
                id: '',
                className: '',
                innerHTML: '',
                style: {},
                dataset: {},
                children,
                classList: {
                    set: new Set(),
                    add(c) { this.set.add(c); },
                    remove(c) { this.set.delete(c); },
                    contains(c) { return this.set.has(c); }
                },
                setAttribute() {},
                addEventListener(type, fn) {
                    if (!listeners.has(type)) listeners.set(type, []);
                    listeners.get(type).push(fn);
                },
                click() {
                    for (const fn of listeners.get('click') || []) fn({});
                },
                appendChild(child) {
                    children.push(child);
                    return child;
                },
                remove() { node.removed = true; }
            };
            return node;
        };

        const bodyEl = makeDomNode('body');
        global.document = {
            body: bodyEl,
            activeElement: bodyEl,
            title: '',
            getElementById: () => null,
            querySelector: () => null,
            querySelectorAll: () => [],
            createElement(tag) {
                const n = makeDomNode(tag);
                createdModals.push(n);
                return n;
            },
            addEventListener() {}
        };
        global.sessionStorage = {
            getItem: (k) => sessionMap.get(k) ?? null,
            setItem: (k, v) => sessionMap.set(k, String(v)),
            removeItem: (k) => sessionMap.delete(k)
        };
        global.window = {
            localStorage: {
                getItem: (k) => localMap.get(k) ?? null,
                setItem: (k, v) => localMap.set(k, String(v)),
                removeItem: (k) => localMap.delete(k)
            },
            open: (url) => { openedUrls.push(url); return {}; },
            location: { href: '' },
            addEventListener(type, fn) {
                if (!winEvents.has(type)) winEvents.set(type, []);
                winEvents.get(type).push(fn);
            }
        };

        try {
            const { createIOController: createElecIO } = await import('../../applets/electricite/modules/io.js');
            const { createIOController: createSchemasIO } = await import('../../applets/schemas/modules/io.js');
            const { SceneStore } = await import('../../applets/schemas/state.js');
            // 1. Créer un fichier .pws côté Schémas (Chimie/Physique) et tenter de l'ouvrir côté Électricité
            const schemasSrc = new SceneStore();
            schemasSrc.addItem('becher', 100, 100);
            schemasSrc.scene.title = 'Dosage pH';
            const schemasJson = schemasSrc.exportJSON();

            const elecStore = new CircuitStore();
            const elecIO = createElecIO({
                store: elecStore,
                editor: { transparentExport: false },
                notify: () => {},
                setTool: () => {},
                renderScene: () => {},
                renderInspector: () => {},
                centerInitialView: () => {},
                fitViewToScene: () => {}
            });

            let errSchemas = null;
            try { elecStore.importJSON(schemasJson); } catch (e) { errSchemas = e; }
            assert.equal(errSchemas?.code, 'WRONG_APP_SCHEMAS');

            const msg1 = elecIO.handleLoadError(errSchemas, schemasJson, 'dosage.pws');
            assert.match(msg1, /Schémas de Chimie & Physique/);
            const confirmBtn1 = createdModals.find(n => n.className.includes('modal-confirm-button'));
            assert.ok(confirmBtn1, 'Une modale avec bouton direct vers Schémas doit être affichée');
            assert.match(confirmBtn1.innerHTML, /Schémas de Chimie & Physique/);
            confirmBtn1.click();
            assert.equal(openedUrls[0], '../schemas/index.html');
            assert.ok(localMap.has('phyweb_schemas_pending_import_v1'), 'Le .pws doit être préparé en transfert pour Schémas');

            // 2. À l'ouverture de Schémas, restoreSession() consomme automatiquement le transfert
            const schemasDest = new SceneStore();
            const schemasIO = createSchemasIO({
                store: schemasDest,
                editor: { transparentExport: false },
                notify: () => {},
                setTool: () => {},
                renderScene: () => {},
                renderInspector: () => {},
                centerInitialView: () => {},
                fitViewToScene: () => {}
            });
            assert.equal(schemasIO.restoreSession(), true, 'restoreSession() côté Schémas doit charger le fichier transféré');
            assert.equal(schemasDest.scene.items.length, 1);
            assert.equal(schemasDest.scene.title, 'Dosage pH');
            assert.equal(localMap.has('phyweb_schemas_pending_import_v1'), false, 'La clé de transfert doit être nettoyée après lecture');

            // 3. Sens inverse : un .pws électrique tenté côté Schémas -> transfert vers Électricité
            const elecSrc = new CircuitStore();
            elecSrc.addComponent('resistor', 80, 80);
            elecSrc.scene.title = 'Pont RC';
            const elecJson = elecSrc.exportJSON();

            let errElec = null;
            try { schemasDest.importJSON(elecJson); } catch (e) { errElec = e; }
            assert.equal(errElec?.code, 'WRONG_APP_ELECTRICITE');

            createdModals.length = 0;
            const msg2 = schemasIO.handleLoadError(errElec, elecJson, 'pont-rc.pws');
            assert.match(msg2, /Schémas électriques/);
            const confirmBtn2 = createdModals.find(n => n.className.includes('modal-confirm-button'));
            assert.ok(confirmBtn2 && confirmBtn2.innerHTML.includes('Schémas électriques'));
            confirmBtn2.click();
            assert.equal(openedUrls[1], '../electricite/index.html');
            assert.ok(localMap.has('phyweb_electricite_pending_import_v1'));

            const elecDest = new CircuitStore();
            const elecDestIO = createElecIO({
                store: elecDest,
                editor: { transparentExport: false },
                notify: () => {},
                setTool: () => {},
                renderScene: () => {},
                renderInspector: () => {},
                centerInitialView: () => {},
                fitViewToScene: () => {}
            });
            assert.equal(elecDestIO.restoreSession(), true, 'restoreSession() côté Électricité doit charger le fichier transféré');
            assert.equal(elecDest.scene.components.length, 1);
            assert.equal(elecDest.scene.title, 'Pont RC');

            // 4. beforeunload dans common/diagram/io.js ne doit pas appeler preventDefault() (évite la double confirmation avec NavigationManager)
            elecDest.addComponent('lampe', 120, 80); // rend la scène non sauvegardée
            let beforeUnloadPrevented = false;
            const beforeUnloadEv = {
                preventDefault() { beforeUnloadPrevented = true; },
                returnValue: undefined
            };
            for (const fn of winEvents.get('beforeunload') || []) fn(beforeUnloadEv);
            assert.equal(beforeUnloadPrevented, false, 'beforeunload de common/diagram/io.js ne doit pas bloquer la navigation (gérée par NavigationManager)');
            assert.equal(beforeUnloadEv.returnValue, undefined);
            assert.ok(sessionMap.has('phyweb_electricite_session_v1'), 'beforeunload doit tout de même persister la session');
        } finally {
            global.document = origDoc;
            global.window = origWin;
            global.sessionStorage = origSession;
        }
    });
});
