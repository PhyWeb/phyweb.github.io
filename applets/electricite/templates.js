// Modèles de schémas électriques normalisés préconstruits (Collège, Lycée, Post-bac)
import { getCatalogItem } from './catalog.js';
import { createDefaultSettings } from './state.js';

function createBuilder(title, idPrefix = 'tpl', settingsOverride = {}) {
    const safePrefix = String(idPrefix || 'tpl').replace(/[^a-zA-Z0-9_-]/g, '_');
    let seq = 1;
    const components = [];
    const wires = [];
    const voltages = [];
    const loops = [];
    const labels = [];

    const addComp = (type, x, y, props = {}, extra = {}) => {
        const def = getCatalogItem(type);
        if (!def) throw new Error(`Composant inconnu dans le modèle : ${type}`);
        const comp = {
            id: `${safePrefix}_cmp_${seq++}`,
            type,
            x,
            y,
            rotation: extra.rotation ?? 0,
            scale: extra.scale ?? 1,
            flipX: Boolean(extra.flipX),
            flipY: Boolean(extra.flipY),
            color: extra.color || '',
            props: { ...JSON.parse(JSON.stringify(def.defaultProps || {})), ...props }
        };
        components.push(comp);
        return comp;
    };

    const addWire = (x1, y1, x2, y2, opts = {}) => {
        const wire = {
            id: `${safePrefix}_wir_${seq++}`,
            x1,
            y1,
            x2,
            y2,
            color: opts.color || '',
            width: opts.width || 0,
            dashed: Boolean(opts.dashed),
            currentArrow: opts.currentArrow
                ? {
                    enabled: true,
                    label: opts.currentArrow.label ?? 'I',
                    reverse: Boolean(opts.currentArrow.reverse),
                    side: opts.currentArrow.side || 'top',
                    pos: opts.currentArrow.pos ?? 0.5,
                    color: opts.currentArrow.color || '',
                    electronMode: Boolean(opts.currentArrow.electronMode)
                }
                : { enabled: false, label: 'I', reverse: false, side: 'top', pos: 0.5, color: '', electronMode: false }
        };
        wires.push(wire);
        return wire;
    };

    const addVoltage = (x1, y1, x2, y2, label = 'u', opts = {}) => {
        const v = {
            id: `${safePrefix}_vlt_${seq++}`,
            x1,
            y1,
            x2,
            y2,
            label,
            curve: opts.curve ?? 0,
            labelSide: opts.labelSide || 'right',
            color: opts.color || ''
        };
        voltages.push(v);
        return v;
    };

    const addLoop = (x, y, opts = {}) => {
        const l = {
            id: `${safePrefix}_lop_${seq++}`,
            x,
            y,
            radius: opts.radius ?? 22,
            clockwise: opts.clockwise !== false,
            label: opts.label ?? '+',
            color: opts.color || ''
        };
        loops.push(l);
        return l;
    };

    const addLabel = (x, y, text, opts = {}) => {
        const lbl = {
            id: `${safePrefix}_lbl_${seq++}`,
            text,
            x,
            y,
            fontSize: opts.fontSize ?? 15,
            color: opts.color || '',
            bold: Boolean(opts.bold),
            italic: Boolean(opts.italic),
            align: opts.align || 'center',
            bgEnabled: Boolean(opts.bgEnabled),
            bgColor: opts.bgColor || '#ffffff',
            borderEnabled: Boolean(opts.borderEnabled),
            showLeader: opts.targetX !== undefined && opts.targetY !== undefined,
            targetX: opts.targetX ?? x - 40,
            targetY: opts.targetY ?? y + 24,
            arrowHead: opts.arrowHead !== false
        };
        labels.push(lbl);
        return lbl;
    };

    return {
        addComp,
        addWire,
        addVoltage,
        addLoop,
        addLabel,
        build: () => ({
            version: 1,
            title,
            settings: { ...createDefaultSettings(), ...settingsOverride },
            components,
            wires,
            voltages,
            loops,
            labels
        })
    };
}

export const TEMPLATES = [
    {
        id: 'circuit-serie',
        name: 'Circuit série simple',
        category: 'Collège',
        description: 'Pile, interrupteur fermé, lampe, résistor et sens conventionnel du courant.',
        build(idPrefix = 'tpl_serie') {
            const b = createBuilder('Circuit série simple', idPrefix);
            b.addComp('pile', -120, 0, { label: '', showPolarity: true }, { rotation: -90 });
            b.addComp('interrupteur', 0, -80, { closed: true, label: 'K', labelPos: 'top' });
            b.addComp('lampe', 120, 0, { label: 'L', labelPos: 'right' }, { rotation: 90 });
            b.addComp('resistor', 0, 80, { label: 'R', labelPos: 'bottom' });

            b.addWire(-120, -40, -120, -80);
            b.addWire(-120, -80, -40, -80, { currentArrow: { label: 'I', side: 'top' } });
            b.addWire(40, -80, 120, -80);
            b.addWire(120, -80, 120, -40);
            b.addWire(120, 40, 120, 80);
            b.addWire(120, 80, 40, 80);
            b.addWire(-40, 80, -120, 80);
            b.addWire(-120, 80, -120, 40);
            return b.build();
        }
    },

    {
        id: 'circuit-derivation',
        name: 'Circuit en dérivation',
        category: 'Collège',
        description: 'Générateur, deux branches en dérivation (L₁, L₂), nœuds A et B, loi des nœuds.',
        build(idPrefix = 'tpl_deriv') {
            const b = createBuilder('Circuit en dérivation', idPrefix);
            b.addComp('generateur-dc', -140, 0, { variant: 'g', label: '', showPolarity: true }, { rotation: -90 });
            b.addComp('lampe', 0, 0, { label: 'L_1', labelPos: 'right' }, { rotation: 90 });
            b.addComp('lampe', 140, 0, { label: 'L_2', labelPos: 'right' }, { rotation: 90 });
            b.addComp('noeud', 0, -80, { label: 'A', labelPos: 'top' });
            b.addComp('noeud', 0, 80, { label: 'B', labelPos: 'bottom' });

            b.addWire(-140, -40, -140, -80);
            b.addWire(-140, -80, 0, -80, { currentArrow: { label: 'I', side: 'top' } });
            b.addWire(0, -80, 140, -80, { currentArrow: { label: 'I_2', side: 'top' } });
            b.addWire(0, -80, 0, -40, { currentArrow: { label: 'I_1', side: 'top', pos: 0.55 } });
            b.addWire(140, -80, 140, -40);
            b.addWire(0, 40, 0, 80);
            b.addWire(140, 40, 140, 80);
            b.addWire(-140, 40, -140, 80);
            b.addWire(-140, 80, 0, 80);
            b.addWire(0, 80, 140, 80);
            return b.build();
        }
    },

    {
        id: 'mesure-u-i',
        name: 'Mesure de U et I (Loi d’Ohm)',
        category: 'Lycée',
        description: 'Générateur, ampèremètre en série, résistor R et voltmètre en dérivation avec bornes COM.',
        build(idPrefix = 'tpl_mesure') {
            const b = createBuilder('Mesure de U et I', idPrefix);
            b.addComp('generateur-dc', -160, 0, { variant: 'barre', label: 'E', labelPos: 'left', showPolarity: true }, { rotation: -90 });
            b.addComp('amperemetre', -40, -80, { unit: 'A', showTerminals: true, terminalStyle: 'com' });
            b.addComp('resistor', 80, 0, { label: 'R', labelPos: 'left', showVoltage: false }, { rotation: 90 });
            b.addComp('voltmetre', 200, 0, { unit: 'V', showTerminals: true, terminalStyle: 'com' }, { rotation: 90 });

            b.addWire(-160, -40, -160, -80);
            b.addWire(-160, -80, -80, -80, { currentArrow: { label: 'I', side: 'top' } });
            b.addWire(0, -80, 80, -80);
            b.addWire(80, -80, 80, -40);
            b.addWire(80, -80, 200, -80);
            b.addWire(200, -80, 200, -40);
            b.addWire(80, 40, 80, 80);
            b.addWire(200, 40, 200, 80);
            b.addWire(80, 80, 200, 80);
            b.addWire(-160, 40, -160, 80);
            b.addWire(-160, 80, 80, 80);
            return b.build();
        }
    },

    {
        id: 'pont-diviseur',
        name: 'Pont diviseur de tension',
        category: 'Lycée',
        description: 'Deux résistances R₁ et R₂ en série, tensions d’entrée U_e et de sortie U_s.',
        build(idPrefix = 'tpl_diviseur') {
            const b = createBuilder('Pont diviseur de tension', idPrefix);
            b.addComp('borne', -120, -100, { style: 'open', label: 'A', labelPos: 'left' });
            b.addComp('borne', -120, 100, { style: 'open', label: 'M', labelPos: 'left' });
            b.addComp('resistor', 0, -60, { label: 'R_1', labelPos: 'left' }, { rotation: 90 });
            b.addComp('resistor', 0, 40, { label: 'R_2', labelPos: 'left' }, { rotation: 90 });
            b.addComp('borne', 120, -10, { style: 'open', label: 'S', labelPos: 'right' });
            b.addComp('borne', 120, 100, { style: 'open', label: '', labelPos: 'none' });
            b.addComp('masse', 0, 120, { style: 'rateau' });

            b.addWire(-120, -100, 0, -100, { currentArrow: { label: 'I', side: 'top' } });
            b.addWire(0, -20, 0, 0);
            b.addWire(0, -10, 120, -10);
            b.addWire(0, 80, 0, 100);
            b.addWire(-120, 100, 120, 100);

            b.addVoltage(-120, 90, -120, -90, 'U_e', { labelSide: 'left' });
            b.addVoltage(120, 90, 120, 0, 'U_s', { labelSide: 'right' });
            return b.build();
        }
    },

    {
        id: 'circuit-rc',
        name: 'Circuit RC (charge / décharge)',
        category: 'Lycée',
        description: 'Générateur E, inverseur 2 positions (1)/(2), résistor R, condensateur C, flèches u_R(t), u_C(t) et i(t).',
        build(idPrefix = 'tpl_rc') {
            const b = createBuilder('Circuit RC — Charge et décharge', idPrefix);
            b.addComp('generateur-dc', -160, 0, { variant: 'barre', label: 'E', labelPos: 'left', showPolarity: true }, { rotation: -90 });
            b.addComp('inverseur', -60, -80, { position: '1', showPosNumbers: true, label: 'K', labelPos: 'top' }, { flipX: true });
            b.addComp('resistor', 40, -80, { label: 'R', labelPos: 'top', showVoltage: true, voltageLabel: 'u_R(t)', voltageSide: 'bottom', voltageReverse: true });
            b.addComp('condensateur', 140, 0, { label: 'C', labelPos: 'right', showVoltage: true, voltageLabel: 'u_C(t)', voltageSide: 'bottom', voltageReverse: true }, { rotation: 90 });

            b.addWire(-160, -40, -160, -100);
            b.addWire(-160, -100, -100, -100);
            b.addWire(-100, -60, -100, 80);
            b.addWire(-20, -80, 0, -80);
            b.addWire(80, -80, 140, -80, { currentArrow: { label: 'i(t)', side: 'top' } });
            b.addWire(140, -80, 140, -40);
            b.addWire(140, 40, 140, 80);
            b.addWire(-160, 40, -160, 80);
            b.addWire(-160, 80, 140, 80);
            return b.build();
        }
    },

    {
        id: 'circuit-rlc',
        name: 'Circuit RLC série',
        category: 'Post-bac',
        description: 'GBF e(t), résistor R, bobine L, condensateur C, tensions, intensité et flèche de maille.',
        build(idPrefix = 'tpl_rlc') {
            const b = createBuilder('Circuit RLC série', idPrefix);
            b.addComp('generateur-ac', -160, 0, { label: 'e(t)', labelPos: 'left', showGbf: true }, { rotation: -90 });
            b.addComp('resistor', -60, -80, { label: 'R', labelPos: 'top', showVoltage: true, voltageLabel: 'u_R', voltageSide: 'bottom', voltageReverse: true });
            b.addComp('bobine', 60, -80, { label: 'L', labelPos: 'top', showVoltage: true, voltageLabel: 'u_L', voltageSide: 'bottom', voltageReverse: true });
            b.addComp('condensateur', 160, 0, { label: 'C', labelPos: 'right', showVoltage: true, voltageLabel: 'u_C', voltageSide: 'bottom', voltageReverse: true }, { rotation: 90 });

            b.addWire(-160, -40, -160, -80);
            b.addWire(-160, -80, -100, -80, { currentArrow: { label: 'i(t)', side: 'top' } });
            b.addWire(-20, -80, 20, -80);
            b.addWire(100, -80, 160, -80);
            b.addWire(160, -80, 160, -40);
            b.addWire(160, 40, 160, 80);
            b.addWire(-160, 40, -160, 80);
            b.addWire(-160, 80, 160, 80);

            b.addLoop(0, 10, { radius: 22, clockwise: true, label: '+' });
            return b.build();
        }
    },

    {
        id: 'filtre-passe-bas',
        name: 'Filtre passe-bas RC',
        category: 'Post-bac',
        description: 'Quadripôle passe-bas du 1er ordre avec bornes d’entrée/sortie, masse et u_e(t) / u_s(t).',
        build(idPrefix = 'tpl_passe_bas') {
            const b = createBuilder('Filtre passe-bas RC', idPrefix);
            b.addComp('borne', -140, -60, { style: 'open', label: 'E', labelPos: 'left' });
            b.addComp('borne', -140, 60, { style: 'open', label: '', labelPos: 'none' });
            b.addComp('resistor', -40, -60, { label: 'R', labelPos: 'top' });
            b.addComp('condensateur', 60, 0, { label: 'C', labelPos: 'left' }, { rotation: 90 });
            b.addComp('borne', 140, -60, { style: 'open', label: 'S', labelPos: 'right' });
            b.addComp('borne', 140, 60, { style: 'open', label: '', labelPos: 'none' });
            b.addComp('masse', 60, 80, { style: 'rateau' });

            b.addWire(-140, -60, -80, -60, { currentArrow: { label: 'i(t)', side: 'top' } });
            b.addWire(0, -60, 140, -60);
            b.addWire(60, -60, 60, -40);
            b.addWire(60, 40, 60, 60);
            b.addWire(-140, 60, 140, 60);

            b.addVoltage(-140, 50, -140, -50, 'u_e(t)', { labelSide: 'left' });
            b.addVoltage(140, 50, 140, -50, 'u_s(t)', { labelSide: 'right' });
            return b.build();
        }
    },

    {
        id: 'ali-inverseur',
        name: 'ALI — Amplificateur inverseur',
        category: 'Post-bac',
        description: 'Montage linéaire à ALI idéal avec contre-réaction R₂, résistance d’entrée R₁, masse, u_e et u_s.',
        build(idPrefix = 'tpl_ali') {
            const b = createBuilder('Amplificateur inverseur à ALI', idPrefix);
            b.addComp('borne', -200, -20, { style: 'open', label: 'E', labelPos: 'left' });
            b.addComp('resistor', -120, -20, { label: 'R_1', labelPos: 'bottom' });
            b.addComp('resistor', 20, -100, { label: 'R_2', labelPos: 'top' });
            b.addComp('ali', 20, 0, { invertInputs: true, showInfinity: true, label: '' });
            b.addComp('masse', -60, 60, { style: 'rateau' });
            b.addComp('borne', 140, 0, { style: 'open', label: 'S', labelPos: 'right' });
            b.addComp('masse', 140, 100, { style: 'rateau' });
            b.addComp('masse', -200, 100, { style: 'rateau' });

            b.addWire(-200, -20, -160, -20);
            b.addWire(-80, -20, -40, -20);
            b.addWire(-60, -20, -60, -100);
            b.addWire(-60, -100, -20, -100);
            b.addWire(60, -100, 100, -100);
            b.addWire(100, -100, 100, 0);
            b.addWire(80, 0, 140, 0);
            b.addWire(-40, 20, -60, 20);
            b.addWire(-60, 20, -60, 40);

            b.addVoltage(-200, 72, -200, -12, 'u_e', { labelSide: 'left' });
            b.addVoltage(140, 72, 140, 8, 'u_s', { labelSide: 'right' });
            return b.build();
        }
    },

    {
        id: 'pont-diodes-transfo',
        name: 'Redressement — Transfo + Pont de diodes (45°)',
        category: 'Post-bac',
        description: 'Transformateur à noyau de fer, pont de Graetz à 4 diodes à 45°, condensateur de lissage C et charge R_c.',
        build(idPrefix = 'tpl_graetz') {
            const b = createBuilder('Redressement double alternance — Pont de Graetz', idPrefix);
            // Source AC + Transformateur
            b.addComp('generateur-ac', -240, 0, { label: 'u_1(t)', labelPos: 'left' }, { rotation: -90 });
            b.addComp('transformateur', -120, 0, { core: 'fer', showDots: true, label: 'm', labelPos: 'top' });

            // Pont de 4 diodes exactement à ±45° sur un losange de sommets (80,-80), (160,0), (80,80), (0,0)
            b.addComp('diode', 120, -40, { label: 'D_1', labelPos: 'right' }, { rotation: 45 });
            b.addComp('diode', 120, 40, { label: 'D_2', labelPos: 'right' }, { rotation: -45 });
            b.addComp('diode', 40, -40, { label: 'D_3', labelPos: 'left' }, { rotation: -45 });
            b.addComp('diode', 40, 40, { label: 'D_4', labelPos: 'left' }, { rotation: 45 });

            // Lissage C + Charge R_c
            b.addComp('condensateur', 220, 60, { label: 'C', labelPos: 'left' }, { rotation: 90 });
            b.addComp('resistor', 300, 60, { label: 'R_c', labelPos: 'left' }, { rotation: 90 });

            // Primaire
            b.addWire(-240, -40, -160, -40);
            b.addWire(-240, 40, -160, 40);

            // Secondaire -> sommets Haut (80,-80) et Bas (80,80) du pont
            b.addWire(-80, -40, -80, -80);
            b.addWire(-80, -80, 80, -80);
            b.addWire(-80, 40, -80, 80);
            b.addWire(-80, 80, 80, 80);

            // Sortie + (160,0) -> C et R_c
            b.addWire(160, 0, 300, 0, { currentArrow: { label: 'i_s', side: 'top', pos: 0.3 } });
            b.addWire(220, 0, 220, 20);
            b.addWire(300, 0, 300, 20);

            // Retour − (0,0) -> bas de C et R_c (croisement propre sans nœud sur le fil du bas)
            b.addWire(0, 0, -20, 0);
            b.addWire(-20, 0, -20, 120);
            b.addWire(-20, 120, 300, 120);
            b.addWire(220, 100, 220, 120);
            b.addWire(300, 100, 300, 120);

            // Tension de sortie redressée
            b.addVoltage(340, 110, 340, 10, 'u_s(t)', { labelSide: 'right' });
            return b.build();
        }
    }
];

export function buildTemplateScene(templateId, idPrefix) {
    const tpl = TEMPLATES.find(t => t.id === templateId);
    if (!tpl) return null;
    return tpl.build(idPrefix);
}
