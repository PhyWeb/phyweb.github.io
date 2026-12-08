// Catalogue paramétrique des symboles électriques normalisés (CEI / Collège, Lycée, Post-bac)
// Grille de référence : G = 20 px. Tous les dipôles standards ont une portée de 80 px (4G) à 0°/90°
// et s'étendent automatiquement à 80√2 px aux angles ±45° / ±135° pour que leurs bornes restent
// exactement sur les nœuds de la grille (idéal pour les ponts de diodes et ponts de Wheatstone).

import { getDipoleHalfSpan, isDiagonal45, computeSmartLabelPlacement } from './geometry.js';
import { escXml, getFontFamily, renderMathLineTspans, estimateMathLineWidth } from './typography.js';

export const CATEGORIES = [
    { id: 'all', label: 'Tous', icon: 'fa-border-all' },
    { id: 'sources', label: 'Sources & Masse', icon: 'fa-battery-full' },
    { id: 'passifs', label: 'Passifs & Récepteurs', icon: 'fa-lightbulb' },
    { id: 'commande', label: 'Interrupteurs', icon: 'fa-toggle-on' },
    { id: 'mesure', label: 'Mesure', icon: 'fa-gauge-high' },
    { id: 'electronique', label: 'Électronique & Post-bac', icon: 'fa-microchip' }
];

export const COMPONENT_COLOR_PRESETS = [
    { label: 'Par défaut (thème)', color: '' },
    { label: 'Noir encre', color: '#0f172a' },
    { label: 'Rouge', color: '#dc2626' },
    { label: 'Bleu', color: '#2563eb' },
    { label: 'Vert', color: '#15803d' },
    { label: 'Orange', color: '#ea580c' },
    { label: 'Violet', color: '#7c3aed' }
];

export const SVG_CIRCUIT_STYLES = `
  .elec-stroke { fill: none; stroke-linecap: round; stroke-linejoin: round; }
  .elec-fill { stroke-linecap: round; stroke-linejoin: round; }
  .elec-bg { fill: #ffffff; stroke-linecap: round; stroke-linejoin: round; }
  .elec-hit { fill: transparent; stroke: none; pointer-events: all; }
  .elec-text, text { stroke: none; }
`;

/**
 * Rend un texte toujours droit (horizontal) à la position locale (lx, ly),
 * en annulant la rotation et les symétries du composant parent.
 */
function uprightText(lx, ly, content, opts = {}, ctx = {}) {
    const rot = Number(ctx.rotation) || 0;
    const fx = ctx.flipX ? -1 : 1;
    const fy = ctx.flipY ? -1 : 1;
    const fs = opts.fontSize ?? 15;
    const fill = opts.fill ?? ctx.strokeColor ?? '#0f172a';
    const weight = opts.weight ?? '400';
    const anchor = opts.anchor ?? 'middle';
    const fontFamily = opts.fontFamily ?? getFontFamily(ctx.fontStyle || 'sans');
    const math = opts.math !== false;
    const inner = math
        ? renderMathLineTspans(content, fs, {
            fontStyle: ctx.fontStyle || 'sans',
            forceNormalStyle: Boolean(opts.roman)
        })
        : escXml(content);

    const counterTransform = `translate(${lx.toFixed(1)}, ${ly.toFixed(1)}) scale(${fx}, ${fy}) rotate(${(-rot).toFixed(1)})`;
    return `<g transform="${counterTransform}"><text class="elec-text" x="0" y="${(fs * 0.35).toFixed(1)}" text-anchor="${anchor}" font-family="${fontFamily}" font-size="${fs}" font-weight="${weight}" fill="${escXml(fill)}" stroke="none">${inner}</text></g>`;
}

/**
 * Raccourci pour les 2 fils d'amenée d'un dipôle standard allant de -hs à -bodyHalf et +bodyHalf à +hs.
 */
function dipoleLeads(hs, leftEnd, rightStart, sw) {
    const parts = [];
    if (hs > leftEnd + 0.2) {
        parts.push(`<line class="elec-stroke" x1="${(-hs).toFixed(2)}" y1="0" x2="${(-leftEnd).toFixed(2)}" y2="0" stroke-width="${sw}" />`);
    }
    if (hs > rightStart + 0.2) {
        parts.push(`<line class="elec-stroke" x1="${rightStart.toFixed(2)}" y1="0" x2="${hs.toFixed(2)}" y2="0" stroke-width="${sw}" />`);
    }
    return parts.join('');
}

/**
 * Schéma de propriétés commun aux dipôles (étiquette + flèche de tension attachée + mode élève).
 */
function dipoleCommonSchema(defaultVoltageLabel = 'u') {
    return [
        { key: 'label', label: 'Nom / Grandeur', type: 'text', placeholder: 'Ex: R_1, L, C…' },
        { key: 'value', label: 'Valeur (optionnel)', type: 'text', placeholder: 'Ex: 100 Ω, 6 V' },
        {
            key: 'labelPos', label: 'Position du nom', type: 'select', options: [
                { value: 'auto', label: 'Auto (haut / droite)' },
                { value: 'top', label: 'Au-dessus' },
                { value: 'bottom', label: 'En dessous' },
                { value: 'left', label: 'À gauche' },
                { value: 'right', label: 'À droite' },
                { value: 'none', label: 'Masquer' }
            ]
        },
        { key: 'showVoltage', label: 'Flèche de tension', type: 'toggle' },
        { key: 'voltageLabel', label: 'Nom tension', type: 'text', placeholder: defaultVoltageLabel, showIf: p => p.showVoltage },
        {
            key: 'voltageSide', label: 'Côté flèche U', type: 'select', options: [
                { value: 'bottom', label: 'Bas / Gauche' },
                { value: 'top', label: 'Haut / Droite' }
            ], showIf: p => p.showVoltage
        },
        { key: 'voltageReverse', label: 'Inverser sens U', type: 'toggle', showIf: p => p.showVoltage },
        { key: 'blankStudent', label: 'À compléter (élève)', type: 'toggle' }
    ];
}

function defaultDipolePins(p, rotation = 0) {
    const hs = getDipoleHalfSpan(rotation);
    return [
        { id: 'left', x: -hs, y: 0, label: 'Borne 1' },
        { id: 'right', x: hs, y: 0, label: 'Borne 2' }
    ];
}

function defaultDipoleBBox(p, rotation = 0, halfH = 22) {
    const hs = getDipoleHalfSpan(rotation);
    return { x: -hs, y: -halfH, width: hs * 2, height: halfH * 2 };
}

function getAttachedVoltageWorldNormal(comp) {
    const p = comp.props || {};
    const sideSign = p.voltageSide === 'top' ? -1 : 1;
    const rad = ((Number(comp.rotation) || 0) * Math.PI) / 180;
    const fy = comp.flipY ? -1 : 1;
    const nyLocal = sideSign * fy;
    return {
        sideSign,
        ox: -nyLocal * Math.sin(rad),
        oy: nyLocal * Math.cos(rad)
    };
}

function resolveComponentLabelInfo(comp, def, ctx = {}) {
    const p = comp.props || {};
    if (p.labelPos === 'none') return { pos: 'none', lines: [] };
    const label = String(p.label ?? '').trim();
    const value = String(p.value ?? '').trim();
    if (!label && !value) return { pos: 'none', lines: [] };

    const blankLabels = Boolean(ctx.blankLabels);
    const text1 = blankLabels ? '……' : label;
    const text2 = blankLabels ? '' : value;
    const lines = [text1, text2].filter(Boolean);
    if (lines.length === 0) return { pos: 'none', lines: [] };

    const rot = ((Math.round(comp.rotation ?? 0) % 360) + 360) % 360;
    let pos = p.labelPos || 'auto';
    if (pos === 'auto') {
        if (def.defaultLabelPos) {
            pos = def.defaultLabelPos;
        } else if (p.showVoltage) {
            // En mode auto, placer naturellement le nom du côté opposé à la flèche de tension
            const { ox, oy } = getAttachedVoltageWorldNormal(comp);
            if (Math.abs(ox) > Math.abs(oy)) pos = ox > 0 ? 'left' : 'right';
            else pos = oy > 0 ? 'top' : 'bottom';
        } else if (rot === 90 || rot === 270) {
            pos = 'right';
        } else {
            pos = 'top';
        }
    }
    return { pos, lines };
}

export function computeComponentLabelLayout(comp, def, ctx = {}) {
    const p = comp.props || {};
    const { pos, lines } = resolveComponentLabelInfo(comp, def, ctx);
    if (pos === 'none' || lines.length === 0) return null;

    const fs = Number(ctx.fontSize) || 18;
    const fs2 = Math.max(11, fs - 2);
    const lineH = Math.round(fs * 1.08);
    const bb = def.getBBox(p, comp.rotation ?? 0);
    const rot = ((Math.round(comp.rotation ?? 0) % 360) + 360) % 360;
    const isDiag = isDiagonal45(rot);

    // Projeter les 4 coins de la BBox locale dans le repère monde (sans scale, appliqué plus bas)
    // pour respecter les composants asymétriques (potentiomètre, thyristor, wattmètre, transistor…) et les symétries.
    const rad = ((Number(comp.rotation) || 0) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const fx = comp.flipX ? -1 : 1;
    const fy = comp.flipY ? -1 : 1;
    const corners = [
        [bb.x, bb.y],
        [bb.x + bb.width, bb.y],
        [bb.x, bb.y + bb.height],
        [bb.x + bb.width, bb.y + bb.height]
    ].map(([lx, ly]) => {
        const sx = lx * fx;
        const sy = ly * fy;
        return { x: sx * cos - sy * sin, y: sx * sin + sy * cos };
    });
    const minX = Math.min(...corners.map(c => c.x));
    const maxX = Math.max(...corners.map(c => c.x));
    const minY = Math.min(...corners.map(c => c.y));
    const maxY = Math.max(...corners.map(c => c.y));

    const diagHalf = isDiag && def.isDipole
        ? Math.max(Math.abs(bb.y), Math.abs(bb.y + bb.height))
        : null;
    const topEdge = diagHalf !== null ? diagHalf : Math.max(0, -minY);
    const bottomEdge = diagHalf !== null ? diagHalf : Math.max(0, maxY);
    const leftEdge = diagHalf !== null
        ? Math.max(22, Math.round(diagHalf * Math.SQRT2) + 6)
        : Math.max(16, Math.round(-minX) + 10);
    const rightEdge = diagHalf !== null
        ? Math.max(22, Math.round(diagHalf * Math.SQRT2) + 6)
        : Math.max(16, Math.round(maxX) + 10);

    const sizes = lines.map((_, idx) => (idx === 1 ? fs2 : fs));
    const lastSize = sizes[sizes.length - 1];
    let dx = 0;
    let anchor = 'middle';
    let yOffsets = [];
    let outerEdge = 0;

    if (pos === 'top') {
        // Ancre la ligne du bas au-dessus du symbole (marge pour les descendantes g, j, p, q, y)
        // et empile les lignes supplémentaires vers le haut.
        const bottomBaseline = -(topEdge + Math.round(lastSize * 0.28) + 2);
        yOffsets = lines.map((_, idx) => bottomBaseline - (lines.length - 1 - idx) * lineH);
        outerEdge = Math.abs(yOffsets[0]) + Math.round(fs * 0.75);
        anchor = 'middle';
    } else if (pos === 'bottom') {
        // Ancre la ligne du haut sous le symbole et empile les lignes suivantes vers le bas.
        const topBaseline = bottomEdge + Math.round(fs * 0.78) + 3;
        yOffsets = lines.map((_, idx) => topBaseline + idx * lineH);
        outerEdge = yOffsets[yOffsets.length - 1] + Math.round(lastSize * 0.26);
        anchor = 'middle';
    } else if (pos === 'left' || pos === 'right') {
        const edgeH = pos === 'left' ? leftEdge : rightEdge;
        dx = pos === 'left' ? -edgeH : edgeH;
        anchor = pos === 'left' ? 'end' : 'start';
        const firstY = -((lines.length - 1) * lineH) / 2 + fs * 0.35;
        yOffsets = lines.map((_, idx) => firstY + idx * lineH);
        const maxW = Math.max(...lines.map((ln, idx) => estimateMathLineWidth(ln, sizes[idx], false)));
        outerEdge = edgeH + Math.round(maxW);
    }

    return { pos, lines, sizes, dx, yOffsets, anchor, outerEdge };
}

export function computeAttachedVoltageLayout(comp, def, ctx = {}) {
    const p = comp.props || {};
    if (!p.showVoltage) return null;
    const hs = getDipoleHalfSpan(comp.rotation ?? 0);
    const fs = Number(ctx.fontSize) || 18;
    const { sideSign, ox: worldOx, oy: worldOy } = getAttachedVoltageWorldNormal(comp);

    let bodyHalfH = def.voltageOffset ?? 28;
    const layout = computeComponentLabelLayout(comp, def, ctx);
    if (layout) {
        const sameSide =
            (layout.pos === 'top' && worldOy < -0.35) ||
            (layout.pos === 'bottom' && worldOy > 0.35) ||
            (layout.pos === 'left' && worldOx < -0.35) ||
            (layout.pos === 'right' && worldOx > 0.35);
        if (sameSide) {
            bodyHalfH = Math.max(bodyHalfH, layout.outerEdge + 11);
        }
    }

    const y = sideSign * bodyHalfH;
    const xSpan = Math.min(34, hs - 8);
    const x1 = p.voltageReverse ? xSpan : -xSpan;
    const x2 = p.voltageReverse ? -xSpan : xSpan;
    const vText = ctx.blankLabels ? '……' : String(p.voltageLabel || '').trim();
    const vFs = Math.max(12, fs - 0.5);
    const placement = computeSmartLabelPlacement(worldOx, worldOy, vFs, { sideGap: 9, vertGap: 7 });
    const labelY = y + sideSign * placement.dist;

    return { y, x1, x2, vText, vFs, labelY, anchor: placement.anchor };
}

/**
 * Rend une flèche de tension attachée à un dipôle dans son repère local.
 * Si le nom/valeur du composant se trouve du même côté, place la flèche juste
 * au-delà du bord extérieur exact du texte (sans chevauchement ni écart excessif).
 */
export function renderAttachedVoltageSVG(comp, def, ctx = {}) {
    const vLayout = computeAttachedVoltageLayout(comp, def, ctx);
    if (!vLayout) return '';
    const p = comp.props || {};
    const { y, x1, x2, vText, vFs, labelY, anchor } = vLayout;
    const col = p.voltageColor || ctx.voltageColor || '#2563eb';
    const sw = Math.max(1.4, (ctx.strokeWidth || 2) * 0.85);
    const headDir = x2 > x1 ? 1 : -1;
    const tipX = x2;
    const head = `M ${(tipX - headDir * 8).toFixed(1)},${(y - 3.6).toFixed(1)} L ${tipX.toFixed(1)},${y.toFixed(1)} L ${(tipX - headDir * 8).toFixed(1)},${(y + 3.6).toFixed(1)}`;
    const labelSvg = vText
        ? uprightText(0, labelY, vText, { fontSize: vFs, fill: col, weight: '400', anchor }, ctx)
        : '';
    return `
      <g class="attached-voltage" stroke="${escXml(col)}">
        <line x1="${x1.toFixed(1)}" y1="${y.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${escXml(col)}" stroke-width="${sw.toFixed(2)}" stroke-linecap="round" />
        <path d="${head}" fill="none" stroke="${escXml(col)}" stroke-width="${sw.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round" />
        ${labelSvg}
      </g>
    `;
}

/**
 * Rend le nom/valeur d'un composant dans le repère monde (toujours droit, sans chevaucher le symbole).
 */
export function renderComponentLabelSVG(comp, def, ctx = {}) {
    const layout = computeComponentLabelLayout(comp, def, ctx);
    if (!layout) return '';

    const fontFamily = getFontFamily(ctx.fontStyle || 'sans');
    const col = ctx.labelColor || ctx.strokeColor || '#0f172a';
    const scale = comp.scale ?? 1;
    const wx = comp.x + layout.dx * scale;

    const tspans = layout.lines.map((ln, idx) => {
        const wy = comp.y + layout.yOffsets[idx] * scale;
        const size = layout.sizes[idx];
        const inner = renderMathLineTspans(ln, size, { fontStyle: ctx.fontStyle || 'sans' });
        return `<text class="elec-text" x="${wx.toFixed(1)}" y="${wy.toFixed(1)}" text-anchor="${layout.anchor}" font-family="${fontFamily}" font-size="${size}" font-weight="400" fill="${escXml(col)}" stroke="none">${inner}</text>`;
    }).join('');

    return `<g class="comp-label">${tspans}</g>`;
}

/**
 * Rend le cadre pointillé "À compléter" lorsqu'un composant est masqué en mode fiche élève.
 */
export function renderStudentBlankBox(comp, def, ctx = {}) {
    const hs = getDipoleHalfSpan(comp.rotation ?? 0);
    const sw = ctx.strokeWidth || 2;
    const col = ctx.strokeColor || '#0f172a';
    if (def.isDipole) {
        return `
          ${dipoleLeads(hs, 24, 24, sw)}
          <rect x="-24" y="-14" width="48" height="28" rx="3" fill="#ffffff" stroke="${escXml(col)}" stroke-width="${(sw * 0.85).toFixed(2)}" stroke-dasharray="4 3" />
          ${uprightText(0, 0, '?', { fontSize: 16, fill: '#64748b', weight: '400', roman: true }, ctx)}
        `;
    }
    const bb = def.getBBox(comp.props || {}, comp.rotation ?? 0);
    const insetX = Math.min(12, Math.max(4, bb.width * 0.14));
    const insetY = Math.min(12, Math.max(4, bb.height * 0.14));
    const bx = bb.x + insetX;
    const by = bb.y + insetY;
    const bw = Math.max(24, bb.width - insetX * 2);
    const bh = Math.max(24, bb.height - insetY * 2);
    const cx = bx + bw / 2;
    const cy = by + bh / 2;
    const pins = def.getPins ? def.getPins(comp.props || {}, comp.rotation ?? 0) : [];
    const leads = pins.map(pin => {
        const tx = Math.max(bx, Math.min(bx + bw, pin.x));
        const ty = Math.max(by, Math.min(by + bh, pin.y));
        if (Math.hypot(pin.x - tx, pin.y - ty) < 0.5) return '';
        return `<line class="elec-stroke" x1="${pin.x.toFixed(1)}" y1="${pin.y.toFixed(1)}" x2="${tx.toFixed(1)}" y2="${ty.toFixed(1)}" stroke-width="${sw}" />`;
    }).join('');
    return `
      ${leads}
      <rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="4" fill="#ffffff" stroke="${escXml(col)}" stroke-width="${(sw * 0.85).toFixed(2)}" stroke-dasharray="4 3" />
      ${uprightText(cx, cy, '?', { fontSize: 16, fill: '#64748b', weight: '400', roman: true }, ctx)}
    `;
}

// =========================================================================
// CATALOGUE COMPLET DES SYMBOLES ÉLECTRIQUES NORMALISÉS
// =========================================================================

export const CATALOG = [
    // ---------------------------------------------------------------------
    // 1. SOURCES & RÉFÉRENCES
    // ---------------------------------------------------------------------
    {
        id: 'pile',
        name: 'Pile',
        category: 'sources',
        isDipole: true,
        voltageOffset: 30,
        keywords: 'pile generateur continu batterie tension dc source',
        defaultProps: { label: 'E', value: '', labelPos: 'auto', showPolarity: true, showVoltage: false, voltageLabel: 'U_G', voltageSide: 'top', voltageReverse: false, blankStudent: false },
        propSchema: [
            { key: 'showPolarity', label: 'Signes + et −', type: 'toggle' },
            ...dipoleCommonSchema('U_G')
        ],
        getBBox: (p, rot) => defaultDipoleBBox(p, rot, 24),
        getPins: defaultDipolePins,
        render(p, uid, ctx = {}) {
            const hs = getDipoleHalfSpan(ctx.rotation);
            const sw = ctx.strokeWidth || 2;
            // Borne + à gauche (trait long fin), borne − à droite (trait court épais)
            const pol = p.showPolarity ? `
              ${uprightText(-15, -13, '+', { fontSize: 13, weight: '400', roman: true }, ctx)}
              ${uprightText(15, -13, '−', { fontSize: 13, weight: '400', roman: true }, ctx)}
            ` : '';
            return `
              <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-22" width="${(hs * 2).toFixed(1)}" height="44" />
              ${dipoleLeads(hs, 5, 5, sw)}
              <line class="elec-stroke" x1="-5" y1="-19" x2="-5" y2="19" stroke-width="${sw}" />
              <line class="elec-stroke" x1="5" y1="-10" x2="5" y2="10" stroke-width="${(sw * 2.1).toFixed(2)}" />
              ${pol}
            `;
        }
    },

    {
        id: 'generateur-dc',
        name: 'Générateur de tension DC',
        category: 'sources',
        isDipole: true,
        voltageOffset: 32,
        keywords: 'generateur tension continu ideal source e g dc',
        defaultProps: { variant: 'barre', label: 'E', value: '', labelPos: 'auto', showPolarity: true, showVoltage: false, voltageLabel: 'E', voltageSide: 'top', voltageReverse: false, blankStudent: false },
        propSchema: [
            {
                key: 'variant', label: 'Norme / Style', type: 'select', options: [
                    { value: 'barre', label: 'CEI / Lycée-Prépa (cercle barré)' },
                    { value: 'g', label: 'Collège (cercle G)' },
                    { value: 'pm', label: 'Cercle avec + et − internes' }
                ]
            },
            { key: 'showPolarity', label: 'Signes + et − externes', type: 'toggle', showIf: p => p.variant !== 'pm' },
            ...dipoleCommonSchema('E')
        ],
        getBBox: (p, rot) => defaultDipoleBBox(p, rot, 24),
        getPins: defaultDipolePins,
        render(p, uid, ctx = {}) {
            const hs = getDipoleHalfSpan(ctx.rotation);
            const sw = ctx.strokeWidth || 2;
            const r = 18;
            let inner = '';
            if (p.variant === 'g') {
                inner = uprightText(0, 0, 'G', { fontSize: 17, weight: '400', roman: true }, ctx);
            } else if (p.variant === 'pm') {
                inner = `
                  ${uprightText(-8, 0, '+', { fontSize: 13, weight: '400', roman: true }, ctx)}
                  ${uprightText(8, 0, '−', { fontSize: 13, weight: '400', roman: true }, ctx)}
                `;
            } else {
                // Cercle traversé par le fil (source idéale de tension CEI)
                inner = `<line class="elec-stroke" x1="${-r}" y1="0" x2="${r}" y2="0" stroke-width="${sw}" />`;
            }
            const extPol = (p.showPolarity && p.variant !== 'pm') ? `
              ${uprightText(-25, -11, '+', { fontSize: 13, weight: '400', roman: true }, ctx)}
              ${uprightText(25, -11, '−', { fontSize: 13, weight: '400', roman: true }, ctx)}
            ` : '';
            return `
              <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-22" width="${(hs * 2).toFixed(1)}" height="44" />
              ${dipoleLeads(hs, r, r, sw)}
              <circle class="elec-bg" cx="0" cy="0" r="${r}" stroke-width="${sw}" />
              ${inner}
              ${extPol}
            `;
        }
    },

    {
        id: 'generateur-ac',
        name: 'Générateur alternatif / GBF',
        category: 'sources',
        isDipole: true,
        voltageOffset: 32,
        keywords: 'generateur alternatif gbf sinusoidal ac tension variable',
        defaultProps: { label: 'e(t)', value: '', labelPos: 'auto', showGbf: false, showVoltage: false, voltageLabel: 'e(t)', voltageSide: 'top', voltageReverse: false, blankStudent: false },
        propSchema: [
            { key: 'showGbf', label: 'Mention GBF', type: 'toggle' },
            ...dipoleCommonSchema('e(t)')
        ],
        getBBox: (p, rot) => defaultDipoleBBox(p, rot, 24),
        getPins: defaultDipolePins,
        render(p, uid, ctx = {}) {
            const hs = getDipoleHalfSpan(ctx.rotation);
            const sw = ctx.strokeWidth || 2;
            const r = 18;
            const rot = Number(ctx.rotation) || 0;
            const fx = ctx.flipX ? -1 : 1;
            const fy = ctx.flipY ? -1 : 1;
            const ff = getFontFamily(ctx.fontStyle || 'sans');
            const col = ctx.strokeColor || '#0f172a';
            // La sinusoïde et la mention GBF restent horizontales et empilées verticalement quelle que soit la rotation
            const wave = `<g${p.showGbf ? ' transform="translate(0, -4)"' : ''}>
              <path class="elec-stroke" d="M -9,0 C -6,-8 -3,-8 0,0 C 3,8 6,8 9,0" stroke-width="${(sw * 0.95).toFixed(2)}" />
            </g>`;
            const gbf = p.showGbf
                ? `<text class="elec-text" x="0" y="13" text-anchor="middle" font-family="${ff}" font-size="8.5" font-weight="400" fill="${escXml(col)}" stroke="none">GBF</text>`
                : '';
            const inner = `<g transform="scale(${fx}, ${fy}) rotate(${(-rot).toFixed(1)})">${wave}${gbf}</g>`;
            return `
              <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-22" width="${(hs * 2).toFixed(1)}" height="44" />
              ${dipoleLeads(hs, r, r, sw)}
              <circle class="elec-bg" cx="0" cy="0" r="${r}" stroke-width="${sw}" />
              ${inner}
            `;
        }
    },

    {
        id: 'generateur-courant',
        name: 'Générateur de courant',
        category: 'sources',
        isDipole: true,
        voltageOffset: 32,
        keywords: 'generateur courant ideal source i norton postbac prepa',
        defaultProps: { variant: 'cei', label: 'I_0', value: '', labelPos: 'auto', showVoltage: false, voltageLabel: 'u', voltageSide: 'top', voltageReverse: false, blankStudent: false },
        propSchema: [
            {
                key: 'variant', label: 'Norme', type: 'select', options: [
                    { value: 'cei', label: 'CEI (barre perpendiculaire)' },
                    { value: 'fleche', label: 'Cercle avec flèche' },
                    { value: 'double', label: 'Double cercle (CEI alt.)' }
                ]
            },
            ...dipoleCommonSchema('u')
        ],
        getBBox: (p, rot) => defaultDipoleBBox(p, rot, 24),
        getPins: defaultDipolePins,
        render(p, uid, ctx = {}) {
            const hs = getDipoleHalfSpan(ctx.rotation);
            const sw = ctx.strokeWidth || 2;
            const r = 18;
            if (p.variant === 'double') {
                return `
                  <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-22" width="${(hs * 2).toFixed(1)}" height="44" />
                  ${dipoleLeads(hs, 22, 22, sw)}
                  <circle class="elec-bg" cx="-7" cy="0" r="15" stroke-width="${sw}" />
                  <circle class="elec-bg" cx="7" cy="0" r="15" stroke-width="${sw}" />
                  <circle class="elec-stroke" cx="-7" cy="0" r="15" stroke-width="${sw}" />
                `;
            }
            const inner = p.variant === 'fleche'
                ? `<line class="elec-stroke" x1="-10" y1="0" x2="9" y2="0" stroke-width="${sw}" />
                   <path class="elec-stroke" d="M 3,-5 L 10,0 L 3,5" stroke-width="${sw}" />`
                : `<line class="elec-stroke" x1="0" y1="${-r}" x2="0" y2="${r}" stroke-width="${sw}" />`;
            return `
              <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-22" width="${(hs * 2).toFixed(1)}" height="44" />
              ${dipoleLeads(hs, r, r, sw)}
              <circle class="elec-bg" cx="0" cy="0" r="${r}" stroke-width="${sw}" />
              ${inner}
            `;
        }
    },

    {
        id: 'source-commandee',
        name: 'Source commandée',
        category: 'sources',
        isDipole: true,
        voltageOffset: 32,
        keywords: 'source commandee liee dependante losange tension courant postbac prepa',
        defaultProps: { kind: 'tension', label: 'β·i_B', value: '', labelPos: 'auto', showVoltage: false, voltageLabel: 'u', voltageSide: 'top', voltageReverse: false, blankStudent: false },
        propSchema: [
            {
                key: 'kind', label: 'Type de source', type: 'select', options: [
                    { value: 'tension', label: 'Source de tension (+ / −)' },
                    { value: 'courant', label: 'Source de courant (→)' }
                ]
            },
            ...dipoleCommonSchema('u')
        ],
        getBBox: (p, rot) => defaultDipoleBBox(p, rot, 24),
        getPins: defaultDipolePins,
        render(p, uid, ctx = {}) {
            const hs = getDipoleHalfSpan(ctx.rotation);
            const sw = ctx.strokeWidth || 2;
            const inner = p.kind === 'courant'
                ? `<line class="elec-stroke" x1="-9" y1="0" x2="8" y2="0" stroke-width="${sw}" />
                   <path class="elec-stroke" d="M 3,-4.5 L 9,0 L 3,4.5" stroke-width="${sw}" />`
                : `${uprightText(-8, 0, '+', { fontSize: 13, weight: '400', roman: true }, ctx)}
                   ${uprightText(8, 0, '−', { fontSize: 13, weight: '400', roman: true }, ctx)}`;
            return `
              <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-24" width="${(hs * 2).toFixed(1)}" height="48" />
              ${dipoleLeads(hs, 21, 21, sw)}
              <polygon class="elec-bg" points="-21,0 0,-21 21,0 0,21" stroke-width="${sw}" />
              ${inner}
            `;
        }
    },

    {
        id: 'cellule-pv',
        name: 'Cellule photovoltaïque',
        category: 'sources',
        isDipole: true,
        voltageOffset: 34,
        keywords: 'cellule photovoltaique panneau solaire pv lumiere generateur energie',
        defaultProps: { showPolarity: true, label: 'PV', value: '', labelPos: 'bottom', showVoltage: false, voltageLabel: 'U', voltageSide: 'bottom', voltageReverse: false, blankStudent: false },
        propSchema: [
            { key: 'showPolarity', label: 'Afficher + et −', type: 'toggle' },
            ...dipoleCommonSchema('U')
        ],
        getBBox: (p, rot) => defaultDipoleBBox(p, rot, 28),
        getPins: defaultDipolePins,
        render(p, uid, ctx = {}) {
            const hs = getDipoleHalfSpan(ctx.rotation);
            const sw = ctx.strokeWidth || 2;
            const r = 18;
            const pol = p.showPolarity ? `
              ${uprightText(-26, -11, '+', { fontSize: 13, weight: '400', roman: true }, ctx)}
              ${uprightText(26, -11, '−', { fontSize: 13, weight: '400', roman: true }, ctx)}
            ` : '';
            return `
              <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-28" width="${(hs * 2).toFixed(1)}" height="50" />
              ${dipoleLeads(hs, r, r, sw)}
              <circle class="elec-bg" cx="0" cy="0" r="${r}" stroke-width="${sw}" />
              <line class="elec-stroke" x1="${-r}" y1="0" x2="-4" y2="0" stroke-width="${sw}" />
              <line class="elec-stroke" x1="4" y1="0" x2="${r}" y2="0" stroke-width="${sw}" />
              <line class="elec-stroke" x1="-4" y1="-11" x2="-4" y2="11" stroke-width="${sw}" />
              <line class="elec-stroke" x1="4" y1="-6" x2="4" y2="6" stroke-width="${(sw * 1.9).toFixed(2)}" />
              <line class="elec-stroke" x1="-20" y1="-29" x2="-11" y2="-20" stroke-width="${(sw * 0.8).toFixed(2)}" />
              <path class="elec-stroke" d="M -15,-20 L -11,-20 L -11,-24" stroke-width="${(sw * 0.8).toFixed(2)}" />
              <line class="elec-stroke" x1="-11" y1="-31" x2="-2" y2="-22" stroke-width="${(sw * 0.8).toFixed(2)}" />
              <path class="elec-stroke" d="M -6,-22 L -2,-22 L -2,-26" stroke-width="${(sw * 0.8).toFixed(2)}" />
              ${pol}
            `;
        }
    },

    {
        id: 'masse',
        name: 'Masse',
        category: 'sources',
        isDipole: false,
        defaultLabelPos: 'bottom',
        keywords: 'masse gnd reference potentiel zero',
        defaultProps: { style: 'rateau', label: '', labelPos: 'bottom', blankStudent: false },
        propSchema: [
            {
                key: 'style', label: 'Symbole', type: 'select', options: [
                    { value: 'rateau', label: 'Hachures (Lycée / Prépa)' },
                    { value: 'cei', label: 'Barre épaisse (CEI)' },
                    { value: 'triangle', label: 'Triangle vide' }
                ]
            },
            { key: 'label', label: 'Nom (optionnel)', type: 'text', placeholder: 'M, GND…' }
        ],
        getBBox: () => ({ x: -16, y: -20, width: 32, height: 34 }),
        getPins: () => [{ id: 'top', x: 0, y: -20, label: 'Connexion masse' }],
        render(p, uid, ctx = {}) {
            const sw = ctx.strokeWidth || 2;
            let sym = '';
            if (p.style === 'cei') {
                sym = `<line class="elec-stroke" x1="-13" y1="0" x2="13" y2="0" stroke-width="${(sw * 2.2).toFixed(2)}" />`;
            } else if (p.style === 'triangle') {
                sym = `<polygon class="elec-bg" points="-12,0 12,0 0,13" stroke-width="${sw}" />`;
            } else {
                sym = `
                  <line class="elec-stroke" x1="-13" y1="0" x2="13" y2="0" stroke-width="${sw}" />
                  <line class="elec-stroke" x1="-10" y1="0" x2="-15" y2="9" stroke-width="${(sw * 0.85).toFixed(2)}" />
                  <line class="elec-stroke" x1="-2" y1="0" x2="-7" y2="9" stroke-width="${(sw * 0.85).toFixed(2)}" />
                  <line class="elec-stroke" x1="6" y1="0" x2="1" y2="9" stroke-width="${(sw * 0.85).toFixed(2)}" />
                  <line class="elec-stroke" x1="13" y1="0" x2="8" y2="9" stroke-width="${(sw * 0.85).toFixed(2)}" />
                `;
            }
            return `
              <rect class="elec-hit" x="-16" y="-20" width="32" height="34" />
              <line class="elec-stroke" x1="0" y1="-20" x2="0" y2="0" stroke-width="${sw}" />
              ${sym}
            `;
        }
    },

    {
        id: 'terre',
        name: 'Terre',
        category: 'sources',
        isDipole: false,
        defaultLabelPos: 'bottom',
        keywords: 'terre prise protection securite',
        defaultProps: { label: '', labelPos: 'bottom', blankStudent: false },
        propSchema: [
            { key: 'label', label: 'Nom (optionnel)', type: 'text', placeholder: '' }
        ],
        getBBox: () => ({ x: -16, y: -20, width: 32, height: 34 }),
        getPins: () => [{ id: 'top', x: 0, y: -20, label: 'Connexion terre' }],
        render(p, uid, ctx = {}) {
            const sw = ctx.strokeWidth || 2;
            return `
              <rect class="elec-hit" x="-16" y="-20" width="32" height="34" />
              <line class="elec-stroke" x1="0" y1="-20" x2="0" y2="0" stroke-width="${sw}" />
              <line class="elec-stroke" x1="-13" y1="0" x2="13" y2="0" stroke-width="${sw}" />
              <line class="elec-stroke" x1="-8.5" y1="5.5" x2="8.5" y2="5.5" stroke-width="${sw}" />
              <line class="elec-stroke" x1="-4" y1="11" x2="4" y2="11" stroke-width="${sw}" />
            `;
        }
    },

    {
        id: 'borne',
        name: 'Borne / Potentiel',
        category: 'sources',
        isDipole: false,
        defaultLabelPos: 'top',
        keywords: 'borne point entree sortie potentiel vcc a b e s',
        defaultProps: { style: 'open', label: 'A', labelPos: 'top', blankStudent: false },
        propSchema: [
            {
                key: 'style', label: 'Aspect', type: 'select', options: [
                    { value: 'open', label: 'Borne ronde ouverte (○)' },
                    { value: 'filled', label: 'Point plein (●)' },
                    { value: 'vcc', label: 'Alimentation (+V_cc)' }
                ]
            },
            { key: 'label', label: 'Nom', type: 'text', placeholder: 'A, B, E, S, +V_cc…' },
            {
                key: 'labelPos', label: 'Position du nom', type: 'select', options: [
                    { value: 'top', label: 'Au-dessus' },
                    { value: 'bottom', label: 'En dessous' },
                    { value: 'left', label: 'À gauche' },
                    { value: 'right', label: 'À droite' },
                    { value: 'none', label: 'Masquer' }
                ]
            }
        ],
        getBBox: (p) => p.style === 'vcc'
            ? { x: -12, y: -22, width: 24, height: 24 }
            : { x: -10, y: -10, width: 20, height: 20 },
        getPins: () => [{ id: 'p', x: 0, y: 0, label: 'Borne' }],
        render(p, uid, ctx = {}) {
            const sw = ctx.strokeWidth || 2;
            const col = ctx.strokeColor || '#0f172a';
            if (p.style === 'vcc') {
                return `
                  <rect class="elec-hit" x="-12" y="-22" width="24" height="24" />
                  <line class="elec-stroke" x1="0" y1="0" x2="0" y2="-18" stroke-width="${sw}" />
                  <line class="elec-stroke" x1="-9" y1="-18" x2="9" y2="-18" stroke-width="${(sw * 1.4).toFixed(2)}" />
                `;
            }
            if (p.style === 'filled') {
                return `
                  <circle class="elec-hit" cx="0" cy="0" r="10" />
                  <circle cx="0" cy="0" r="4" fill="${escXml(col)}" />
                `;
            }
            return `
              <circle class="elec-hit" cx="0" cy="0" r="10" />
              <circle class="elec-bg" cx="0" cy="0" r="4.2" stroke-width="${sw}" />
            `;
        }
    },

    {
        id: 'noeud',
        name: 'Point de nœud',
        category: 'sources',
        isDipole: false,
        defaultLabelPos: 'top',
        keywords: 'noeud jonction derivation point connexion',
        defaultProps: { label: 'A', labelPos: 'top', blankStudent: false },
        propSchema: [
            { key: 'label', label: 'Nom du nœud', type: 'text', placeholder: 'A, B, N…' },
            {
                key: 'labelPos', label: 'Position', type: 'select', options: [
                    { value: 'top', label: 'Au-dessus' },
                    { value: 'bottom', label: 'En dessous' },
                    { value: 'left', label: 'À gauche' },
                    { value: 'right', label: 'À droite' },
                    { value: 'none', label: 'Masquer' }
                ]
            }
        ],
        getBBox: () => ({ x: -10, y: -10, width: 20, height: 20 }),
        getPins: () => [{ id: 'p', x: 0, y: 0, label: 'Nœud' }],
        render(p, uid, ctx = {}) {
            const col = ctx.strokeColor || '#0f172a';
            return `
              <circle class="elec-hit" cx="0" cy="0" r="10" />
              <circle cx="0" cy="0" r="4.2" fill="${escXml(col)}" />
            `;
        }
    },

    // ---------------------------------------------------------------------
    // 2. PASSIFS & RÉCEPTEURS
    // ---------------------------------------------------------------------
    {
        id: 'resistor',
        name: 'Résistor (Résistance)',
        category: 'passifs',
        isDipole: true,
        voltageOffset: 24,
        keywords: 'resistor resistance ohm conducteur ohmique r',
        defaultProps: { style: 'auto', label: 'R', value: '', labelPos: 'auto', showVoltage: false, voltageLabel: 'u_R', voltageSide: 'bottom', voltageReverse: false, blankStudent: false },
        propSchema: [
            {
                key: 'style', label: 'Style', type: 'select', options: [
                    { value: 'auto', label: 'Suivre le thème du schéma' },
                    { value: 'iec', label: 'Rectangle (CEI — France)' },
                    { value: 'zigzag', label: 'Zigzag (ANSI / US)' }
                ]
            },
            ...dipoleCommonSchema('u_R')
        ],
        getBBox: (p, rot) => defaultDipoleBBox(p, rot, 16),
        getPins: defaultDipolePins,
        render(p, uid, ctx = {}) {
            const hs = getDipoleHalfSpan(ctx.rotation);
            const sw = ctx.strokeWidth || 2;
            const style = (p.style && p.style !== 'auto') ? p.style : (ctx.resistorStyle || 'iec');
            if (style === 'zigzag') {
                return `
                  <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-16" width="${(hs * 2).toFixed(1)}" height="32" />
                  ${dipoleLeads(hs, 22, 22, sw)}
                  <path class="elec-stroke" d="M -22,0 L -18,-8 L -11,8 L -4,-8 L 4,8 L 11,-8 L 18,8 L 22,0" stroke-width="${sw}" />
                `;
            }
            return `
              <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-16" width="${(hs * 2).toFixed(1)}" height="32" />
              ${dipoleLeads(hs, 22, 22, sw)}
              <rect class="elec-bg" x="-22" y="-9" width="44" height="18" stroke-width="${sw}" />
            `;
        }
    },

    {
        id: 'rheostat',
        name: 'Résistance variable',
        category: 'passifs',
        isDipole: true,
        voltageOffset: 28,
        keywords: 'rheostat resistance variable ajustable',
        defaultProps: { label: 'R_v', value: '', labelPos: 'auto', showVoltage: false, voltageLabel: 'u', voltageSide: 'bottom', voltageReverse: false, blankStudent: false },
        propSchema: [...dipoleCommonSchema('u')],
        getBBox: (p, rot) => defaultDipoleBBox(p, rot, 20),
        getPins: defaultDipolePins,
        render(p, uid, ctx = {}) {
            const hs = getDipoleHalfSpan(ctx.rotation);
            const sw = ctx.strokeWidth || 2;
            return `
              <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-20" width="${(hs * 2).toFixed(1)}" height="40" />
              ${dipoleLeads(hs, 22, 22, sw)}
              <rect class="elec-bg" x="-22" y="-9" width="44" height="18" stroke-width="${sw}" />
              <line class="elec-stroke" x1="-15" y1="17" x2="16" y2="-16" stroke-width="${(sw * 0.9).toFixed(2)}" />
              <path class="elec-stroke" d="M 9,-15 L 16,-16 L 15,-9" stroke-width="${(sw * 0.9).toFixed(2)}" />
            `;
        }
    },

    {
        id: 'potentiometre',
        name: 'Potentiomètre (3 bornes)',
        category: 'passifs',
        isDipole: false,
        defaultLabelPos: 'bottom',
        keywords: 'potentiometre curseur diviseur resistance 3 bornes',
        defaultProps: { label: 'P', value: '', labelPos: 'bottom', blankStudent: false },
        propSchema: [
            { key: 'label', label: 'Nom', type: 'text', placeholder: 'P, R_p…' },
            { key: 'value', label: 'Valeur', type: 'text', placeholder: '10 kΩ' },
            {
                key: 'labelPos', label: 'Position du nom', type: 'select', options: [
                    { value: 'bottom', label: 'En dessous' },
                    { value: 'top', label: 'Au-dessus' },
                    { value: 'left', label: 'À gauche' },
                    { value: 'right', label: 'À droite' },
                    { value: 'none', label: 'Masquer' }
                ]
            },
            { key: 'blankStudent', label: 'À compléter (élève)', type: 'toggle' }
        ],
        getBBox: () => ({ x: -40, y: -40, width: 80, height: 54 }),
        getPins: () => [
            { id: 'left', x: -40, y: 0, label: 'Borne 1' },
            { id: 'right', x: 40, y: 0, label: 'Borne 2' },
            { id: 'wiper', x: 0, y: -40, label: 'Curseur' }
        ],
        render(p, uid, ctx = {}) {
            const sw = ctx.strokeWidth || 2;
            const col = ctx.strokeColor || '#0f172a';
            return `
              <rect class="elec-hit" x="-40" y="-40" width="80" height="54" />
              ${dipoleLeads(40, 22, 22, sw)}
              <rect class="elec-bg" x="-22" y="-9" width="44" height="18" stroke-width="${sw}" />
              <line class="elec-stroke" x1="0" y1="-40" x2="0" y2="-11" stroke-width="${sw}" />
              <polygon points="0,-9 -4.5,-17 4.5,-17" fill="${escXml(col)}" />
            `;
        }
    },

    {
        id: 'ldr',
        name: 'Photorésistance (LDR)',
        category: 'passifs',
        isDipole: true,
        voltageOffset: 32,
        keywords: 'ldr photoresistance capteur lumiere',
        defaultProps: { label: 'LDR', value: '', labelPos: 'bottom', showVoltage: false, voltageLabel: 'u', voltageSide: 'bottom', voltageReverse: false, blankStudent: false },
        propSchema: [...dipoleCommonSchema('u')],
        getBBox: (p, rot) => defaultDipoleBBox(p, rot, 26),
        getPins: defaultDipolePins,
        render(p, uid, ctx = {}) {
            const hs = getDipoleHalfSpan(ctx.rotation);
            const sw = ctx.strokeWidth || 2;
            return `
              <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-26" width="${(hs * 2).toFixed(1)}" height="52" />
              ${dipoleLeads(hs, 20, 20, sw)}
              <circle class="elec-bg" cx="0" cy="0" r="21" stroke-width="${(sw * 0.85).toFixed(2)}" />
              <rect class="elec-bg" x="-16" y="-7.5" width="32" height="15" stroke-width="${sw}" />
              <line class="elec-stroke" x1="-22" y1="-26" x2="-11" y2="-15" stroke-width="${(sw * 0.8).toFixed(2)}" />
              <path class="elec-stroke" d="M -15,-15 L -11,-15 L -11,-19" stroke-width="${(sw * 0.8).toFixed(2)}" />
              <line class="elec-stroke" x1="-14" y1="-30" x2="-3" y2="-19" stroke-width="${(sw * 0.8).toFixed(2)}" />
              <path class="elec-stroke" d="M -7,-19 L -3,-19 L -3,-23" stroke-width="${(sw * 0.8).toFixed(2)}" />
            `;
        }
    },

    {
        id: 'thermistance',
        name: 'Thermistance (CTN / CTP)',
        category: 'passifs',
        isDipole: true,
        voltageOffset: 28,
        keywords: 'thermistance ctn ctp capteur temperature',
        defaultProps: { kind: 'CTN', label: 'R_T', value: '', labelPos: 'auto', showVoltage: false, voltageLabel: 'u', voltageSide: 'bottom', voltageReverse: false, blankStudent: false },
        propSchema: [
            {
                key: 'kind', label: 'Type', type: 'select', options: [
                    { value: 'CTN', label: 'CTN (−t°)' },
                    { value: 'CTP', label: 'CTP (+t°)' }
                ]
            },
            ...dipoleCommonSchema('u')
        ],
        getBBox: (p, rot) => defaultDipoleBBox(p, rot, 20),
        getPins: defaultDipolePins,
        render(p, uid, ctx = {}) {
            const hs = getDipoleHalfSpan(ctx.rotation);
            const sw = ctx.strokeWidth || 2;
            const sign = p.kind === 'CTP' ? '+t°' : '−t°';
            return `
              <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-20" width="${(hs * 2).toFixed(1)}" height="40" />
              ${dipoleLeads(hs, 22, 22, sw)}
              <rect class="elec-bg" x="-22" y="-9" width="44" height="18" stroke-width="${sw}" />
              <path class="elec-stroke" d="M -18,16 L -12,16 L 14,-15" stroke-width="${(sw * 0.9).toFixed(2)}" />
              ${uprightText(18, 15, sign, { fontSize: 10, weight: '400', roman: true }, ctx)}
            `;
        }
    },

    {
        id: 'condensateur',
        name: 'Condensateur',
        category: 'passifs',
        isDipole: true,
        voltageOffset: 28,
        keywords: 'condensateur capacite rc rlc farad polarise',
        defaultProps: { variant: 'simple', label: 'C', value: '', labelPos: 'auto', showVoltage: false, voltageLabel: 'u_C', voltageSide: 'bottom', voltageReverse: false, blankStudent: false },
        propSchema: [
            {
                key: 'variant', label: 'Type', type: 'select', options: [
                    { value: 'simple', label: 'Non polarisé' },
                    { value: 'polarise', label: 'Polarisé (+)' },
                    { value: 'variable', label: 'Variable' }
                ]
            },
            ...dipoleCommonSchema('u_C')
        ],
        getBBox: (p, rot) => defaultDipoleBBox(p, rot, 20),
        getPins: defaultDipolePins,
        render(p, uid, ctx = {}) {
            const hs = getDipoleHalfSpan(ctx.rotation);
            const sw = ctx.strokeWidth || 2;
            const rightPlate = p.variant === 'polarise'
                ? `<path class="elec-stroke" d="M 8,-15 Q 2,0 8,15" stroke-width="${sw}" />
                   ${uprightText(-13, -12, '+', { fontSize: 12, weight: '400', roman: true }, ctx)}`
                : `<line class="elec-stroke" x1="5" y1="-16" x2="5" y2="16" stroke-width="${sw}" />`;
            const rightStart = p.variant === 'polarise' ? 5 : 5;
            const arrow = p.variant === 'variable'
                ? `<line class="elec-stroke" x1="-15" y1="16" x2="15" y2="-16" stroke-width="${(sw * 0.9).toFixed(2)}" />
                   <path class="elec-stroke" d="M 9,-15 L 15,-16 L 14,-10" stroke-width="${(sw * 0.9).toFixed(2)}" />`
                : '';
            return `
              <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-20" width="${(hs * 2).toFixed(1)}" height="40" />
              ${dipoleLeads(hs, 5, rightStart, sw)}
              <line class="elec-stroke" x1="-5" y1="-16" x2="-5" y2="16" stroke-width="${sw}" />
              ${rightPlate}
              ${arrow}
            `;
        }
    },

    {
        id: 'bobine',
        name: 'Bobine (Inductance)',
        category: 'passifs',
        isDipole: true,
        voltageOffset: 26,
        keywords: 'bobine inductance self henry rlc rl noyau fer',
        defaultProps: { style: 'auto', core: false, label: 'L', value: '', labelPos: 'auto', showVoltage: false, voltageLabel: 'u_L', voltageSide: 'bottom', voltageReverse: false, blankStudent: false },
        propSchema: [
            {
                key: 'style', label: 'Style', type: 'select', options: [
                    { value: 'auto', label: 'Suivre le thème du schéma' },
                    { value: 'loops', label: 'Boucles (classique)' },
                    { value: 'iec', label: 'Rectangle plein (CEI)' }
                ]
            },
            { key: 'core', label: 'Noyau de fer', type: 'toggle' },
            ...dipoleCommonSchema('u_L')
        ],
        getBBox: (p, rot) => defaultDipoleBBox(p, rot, 18),
        getPins: defaultDipolePins,
        render(p, uid, ctx = {}) {
            const hs = getDipoleHalfSpan(ctx.rotation);
            const sw = ctx.strokeWidth || 2;
            const col = ctx.strokeColor || '#0f172a';
            const style = (p.style && p.style !== 'auto') ? p.style : (ctx.inductorStyle || 'loops');
            const coreSvg = p.core
                ? `<line class="elec-stroke" x1="-22" y1="-13" x2="22" y2="-13" stroke-width="${(sw * 0.9).toFixed(2)}" />`
                : '';
            if (style === 'iec') {
                return `
                  <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-18" width="${(hs * 2).toFixed(1)}" height="36" />
                  ${dipoleLeads(hs, 22, 22, sw)}
                  <rect x="-22" y="-7.5" width="44" height="15" fill="${escXml(col)}" stroke="${escXml(col)}" stroke-width="${sw}" />
                  ${coreSvg}
                `;
            }
            return `
              <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-18" width="${(hs * 2).toFixed(1)}" height="36" />
              ${dipoleLeads(hs, 24, 24, sw)}
              <path class="elec-stroke" d="M -24,0 A 6,7.5 0 0,1 -12,0 A 6,7.5 0 0,1 0,0 A 6,7.5 0 0,1 12,0 A 6,7.5 0 0,1 24,0" stroke-width="${sw}" />
              ${coreSvg}
            `;
        }
    },

    {
        id: 'transformateur',
        name: 'Transformateur',
        category: 'passifs',
        isDipole: false,
        defaultLabelPos: 'top',
        keywords: 'transformateur transfo primaire secondaire noyau fer bobines couplees mutuelle redressement',
        defaultProps: { core: 'fer', showDots: true, invertDot: false, centerTap: false, label: '', value: '', labelPos: 'top', blankStudent: false },
        propSchema: [
            {
                key: 'core', label: 'Circuit magnétique', type: 'select', options: [
                    { value: 'fer', label: 'Noyau de fer (2 traits)' },
                    { value: 'ferrite', label: 'Ferrite (pointillés)' },
                    { value: 'air', label: 'Sans noyau (air)' }
                ]
            },
            { key: 'showDots', label: 'Points homologues (●)', type: 'toggle' },
            { key: 'invertDot', label: 'Inverser point secondaire', type: 'toggle', showIf: p => p.showDots },
            { key: 'centerTap', label: 'Prise médiane (point milieu)', type: 'toggle' },
            { key: 'label', label: 'Rapport / Nom', type: 'text', placeholder: 'Ex: m, N_1 : N_2' },
            { key: 'value', label: 'Info secondaire', type: 'text', placeholder: 'Ex: 230 V / 12 V' },
            {
                key: 'labelPos', label: 'Position du nom', type: 'select', options: [
                    { value: 'top', label: 'Au-dessus' },
                    { value: 'bottom', label: 'En dessous' },
                    { value: 'none', label: 'Masquer' }
                ]
            },
            { key: 'blankStudent', label: 'À compléter (élève)', type: 'toggle' }
        ],
        getBBox: () => ({ x: -40, y: -42, width: 80, height: 84 }),
        getPins(p) {
            const pins = [
                { id: 'p1', x: -40, y: -40, label: 'Primaire 1' },
                { id: 'p2', x: -40, y: 40, label: 'Primaire 2' },
                { id: 's1', x: 40, y: -40, label: 'Secondaire 1' },
                { id: 's2', x: 40, y: 40, label: 'Secondaire 2' }
            ];
            if (p.centerTap) {
                pins.push({ id: 'sm', x: 40, y: 0, label: 'Point milieu' });
            }
            return pins;
        },
        render(p, uid, ctx = {}) {
            const sw = ctx.strokeWidth || 2;
            const col = ctx.strokeColor || '#0f172a';
            // 4 spires verticales de y = -32 à y = +32 (pas de 16 px -> 4 arcs de rayon 8)
            // Primaire à gauche (arcs bombés vers la droite, vers le noyau)
            const primary = `
              <path class="elec-stroke" d="M -40,-40 L -18,-40 L -18,-32 A 7,8 0 0,1 -18,-16 A 7,8 0 0,1 -18,0 A 7,8 0 0,1 -18,16 A 7,8 0 0,1 -18,32 L -18,40 L -40,40" stroke-width="${sw}" />
            `;
            // Secondaire à droite (arcs bombés vers la gauche, vers le noyau)
            const secondary = `
              <path class="elec-stroke" d="M 40,-40 L 18,-40 L 18,-32 A 7,8 0 0,0 18,-16 A 7,8 0 0,0 18,0 A 7,8 0 0,0 18,16 A 7,8 0 0,0 18,32 L 18,40 L 40,40" stroke-width="${sw}" />
            `;
            const tap = p.centerTap
                ? `<line class="elec-stroke" x1="18" y1="0" x2="40" y2="0" stroke-width="${sw}" />`
                : '';
            let coreSvg = '';
            if (p.core === 'fer') {
                coreSvg = `
                  <line class="elec-stroke" x1="-3.5" y1="-34" x2="-3.5" y2="34" stroke-width="${sw}" />
                  <line class="elec-stroke" x1="3.5" y1="-34" x2="3.5" y2="34" stroke-width="${sw}" />
                `;
            } else if (p.core === 'ferrite') {
                coreSvg = `
                  <line class="elec-stroke" x1="-3.5" y1="-34" x2="-3.5" y2="34" stroke-width="${sw}" stroke-dasharray="5 4" />
                  <line class="elec-stroke" x1="3.5" y1="-34" x2="3.5" y2="34" stroke-width="${sw}" stroke-dasharray="5 4" />
                `;
            }
            const dot2Y = p.invertDot ? 28 : -28;
            const dots = p.showDots ? `
              <circle cx="-25" cy="-28" r="2.8" fill="${escXml(col)}" />
              <circle cx="25" cy="${dot2Y}" r="2.8" fill="${escXml(col)}" />
            ` : '';
            return `
              <rect class="elec-hit" x="-40" y="-42" width="80" height="84" />
              ${primary}
              ${secondary}
              ${tap}
              ${coreSvg}
              ${dots}
            `;
        }
    },

    {
        id: 'lampe',
        name: 'Lampe',
        category: 'passifs',
        isDipole: true,
        voltageOffset: 30,
        keywords: 'lampe ampoule eclairage recepteur college',
        defaultProps: { label: 'L', value: '', labelPos: 'auto', showVoltage: false, voltageLabel: 'U_L', voltageSide: 'bottom', voltageReverse: false, blankStudent: false },
        propSchema: [...dipoleCommonSchema('U_L')],
        getBBox: (p, rot) => defaultDipoleBBox(p, rot, 22),
        getPins: defaultDipolePins,
        render(p, uid, ctx = {}) {
            const hs = getDipoleHalfSpan(ctx.rotation);
            const sw = ctx.strokeWidth || 2;
            const r = 17;
            const d = (r * Math.SQRT1_2).toFixed(2);
            return `
              <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-22" width="${(hs * 2).toFixed(1)}" height="44" />
              ${dipoleLeads(hs, r, r, sw)}
              <circle class="elec-bg" cx="0" cy="0" r="${r}" stroke-width="${sw}" />
              <line class="elec-stroke" x1="${-d}" y1="${-d}" x2="${d}" y2="${d}" stroke-width="${sw}" />
              <line class="elec-stroke" x1="${-d}" y1="${d}" x2="${d}" y2="${-d}" stroke-width="${sw}" />
            `;
        }
    },

    {
        id: 'moteur',
        name: 'Moteur',
        category: 'passifs',
        isDipole: true,
        voltageOffset: 30,
        keywords: 'moteur m recepteur electromecanique college continu alternatif triphase mcc',
        defaultProps: { kind: 'M', label: '', value: '', labelPos: 'auto', showVoltage: false, voltageLabel: 'U_M', voltageSide: 'bottom', voltageReverse: false, blankStudent: false },
        propSchema: [
            {
                key: 'kind', label: 'Type de moteur', type: 'select', options: [
                    { value: 'M', label: 'Simple (M)' },
                    { value: 'MDC', label: 'Courant continu (M ⎓)' },
                    { value: 'MAC', label: 'Alternatif (M ~)' },
                    { value: 'M3', label: 'Triphasé (M 3~)' }
                ]
            },
            ...dipoleCommonSchema('U_M')
        ],
        getBBox: (p, rot) => defaultDipoleBBox(p, rot, 22),
        getPins: defaultDipolePins,
        render(p, uid, ctx = {}) {
            const hs = getDipoleHalfSpan(ctx.rotation);
            const sw = ctx.strokeWidth || 2;
            const col = ctx.strokeColor || '#0f172a';
            const r = 18;
            const kind = p.kind || 'M';
            let inner = '';
            if (kind === 'M') {
                inner = uprightText(0, 0, 'M', { fontSize: 17, weight: '400', roman: true }, ctx);
            } else {
                const rot = Number(ctx.rotation) || 0;
                const fx = ctx.flipX ? -1 : 1;
                const fy = ctx.flipY ? -1 : 1;
                const ff = getFontFamily(ctx.fontStyle || 'sans');
                let sub = '';
                if (kind === 'MDC') {
                    sub = `
                      <line class="elec-stroke" x1="-7" y1="6.5" x2="7" y2="6.5" stroke-width="${(sw * 0.75).toFixed(2)}" />
                      <line class="elec-stroke" x1="-7" y1="10" x2="-3.5" y2="10" stroke-width="${(sw * 0.75).toFixed(2)}" />
                      <line class="elec-stroke" x1="-1.7" y1="10" x2="1.7" y2="10" stroke-width="${(sw * 0.75).toFixed(2)}" />
                      <line class="elec-stroke" x1="3.5" y1="10" x2="7" y2="10" stroke-width="${(sw * 0.75).toFixed(2)}" />
                    `;
                } else if (kind === 'MAC') {
                    sub = `<path class="elec-stroke" d="M -7,8.5 C -4.5,4.5 -2,4.5 0,8.5 C 2,12.5 4.5,12.5 7,8.5" stroke-width="${(sw * 0.8).toFixed(2)}" />`;
                } else {
                    sub = `
                      <text class="elec-text" x="-4.5" y="11.5" text-anchor="middle" font-family="${ff}" font-size="9.5" font-weight="400" fill="${escXml(col)}" stroke="none">3</text>
                      <path class="elec-stroke" d="M -0.5,8.5 C 1.2,5.5 3,5.5 4.5,8.5 C 6,11.5 7.8,11.5 9.5,8.5" stroke-width="${(sw * 0.75).toFixed(2)}" />
                    `;
                }
                inner = `<g transform="scale(${fx}, ${fy}) rotate(${(-rot).toFixed(1)})">
                  <text class="elec-text" x="0" y="1.5" text-anchor="middle" font-family="${ff}" font-size="14" font-weight="400" fill="${escXml(col)}" stroke="none">M</text>
                  ${sub}
                </g>`;
            }
            return `
              <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-22" width="${(hs * 2).toFixed(1)}" height="44" />
              ${dipoleLeads(hs, r, r, sw)}
              <circle class="elec-bg" cx="0" cy="0" r="${r}" stroke-width="${sw}" />
              ${inner}
            `;
        }
    },

    {
        id: 'electrolyseur',
        name: 'Électrolyseur',
        category: 'passifs',
        isDipole: true,
        voltageOffset: 30,
        keywords: 'electrolyseur cuve chimie electrodes recepteur',
        defaultProps: { label: '', value: '', labelPos: 'auto', showVoltage: false, voltageLabel: 'U', voltageSide: 'bottom', voltageReverse: false, blankStudent: false },
        propSchema: [...dipoleCommonSchema('U')],
        getBBox: (p, rot) => defaultDipoleBBox(p, rot, 22),
        getPins: defaultDipolePins,
        render(p, uid, ctx = {}) {
            const hs = getDipoleHalfSpan(ctx.rotation);
            const sw = ctx.strokeWidth || 2;
            return `
              <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-22" width="${(hs * 2).toFixed(1)}" height="44" />
              <line class="elec-stroke" x1="${(-hs).toFixed(2)}" y1="0" x2="-8" y2="0" stroke-width="${sw}" />
              <line class="elec-stroke" x1="8" y1="0" x2="${hs.toFixed(2)}" y2="0" stroke-width="${sw}" />
              <path class="elec-stroke" d="M -20,-12 L -20,14 L 20,14 L 20,-12" stroke-width="${sw}" />
              <line class="elec-stroke" x1="-8" y1="-10" x2="-8" y2="9" stroke-width="${(sw * 1.4).toFixed(2)}" />
              <line class="elec-stroke" x1="8" y1="-10" x2="8" y2="9" stroke-width="${(sw * 1.4).toFixed(2)}" />
            `;
        }
    },

    {
        id: 'haut-parleur',
        name: 'Haut-parleur / Sonnerie',
        category: 'passifs',
        isDipole: false,
        defaultLabelPos: 'right',
        keywords: 'haut parleur hp buzzer sonnerie cloche son audio acoustique',
        defaultProps: { variant: 'hp', label: 'HP', value: '', labelPos: 'right', blankStudent: false },
        propSchema: [
            {
                key: 'variant', label: 'Symbole', type: 'select', options: [
                    { value: 'hp', label: 'Haut-parleur' },
                    { value: 'sonnerie', label: 'Sonnerie / Buzzer (CEI)' }
                ]
            },
            { key: 'label', label: 'Nom', type: 'text', placeholder: 'HP' },
            { key: 'blankStudent', label: 'À compléter (élève)', type: 'toggle' }
        ],
        getBBox: () => ({ x: -24, y: -24, width: 48, height: 48 }),
        getPins: () => [
            { id: 'top', x: -20, y: -20, label: 'Borne 1' },
            { id: 'bottom', x: -20, y: 20, label: 'Borne 2' }
        ],
        render(p, uid, ctx = {}) {
            const sw = ctx.strokeWidth || 2;
            if (p.variant === 'sonnerie') {
                return `
                  <rect class="elec-hit" x="-24" y="-24" width="48" height="48" />
                  <path class="elec-stroke" d="M -20,-20 L -8,-20 L -8,-10" stroke-width="${sw}" />
                  <path class="elec-stroke" d="M -20,20 L -8,20 L -8,10" stroke-width="${sw}" />
                  <path class="elec-bg" d="M -8,-18 A 18,18 0 0,1 -8,18 Z" stroke-width="${sw}" />
                `;
            }
            return `
              <rect class="elec-hit" x="-24" y="-24" width="48" height="48" />
              <path class="elec-stroke" d="M -20,-20 L -8,-20 L -8,-10" stroke-width="${sw}" />
              <path class="elec-stroke" d="M -20,20 L -8,20 L -8,10" stroke-width="${sw}" />
              <rect class="elec-bg" x="-14" y="-10" width="12" height="20" stroke-width="${sw}" />
              <polygon class="elec-bg" points="-2,-10 14,-22 14,22 -2,10" stroke-width="${sw}" />
            `;
        }
    },

    {
        id: 'microphone',
        name: 'Microphone',
        category: 'passifs',
        isDipole: false,
        defaultLabelPos: 'top',
        keywords: 'microphone micro capteur son acoustique audio electret capsule ondes',
        defaultProps: { variant: 'iec', label: 'Mic', value: '', labelPos: 'top', blankStudent: false },
        propSchema: [
            {
                key: 'variant', label: 'Représentation', type: 'select', options: [
                    { value: 'iec', label: 'Normalisé (CEI 60617)' },
                    { value: 'ondes', label: 'Normalisé + ondes sonores' },
                    { value: 'studio', label: 'Micro figuratif (capsule)' },
                    { value: 'electret', label: 'Électret / condensateur (CEI)' }
                ]
            },
            { key: 'label', label: 'Nom', type: 'text', placeholder: 'Mic' },
            { key: 'blankStudent', label: 'À compléter (élève)', type: 'toggle' }
        ],
        getBBox: () => ({ x: -24, y: -24, width: 48, height: 48 }),
        getPins: () => [
            { id: 'top', x: -20, y: -20, label: 'Borne 1' },
            { id: 'bottom', x: -20, y: 20, label: 'Borne 2' }
        ],
        render(p, uid, ctx = {}) {
            const sw = ctx.strokeWidth || 2;
            const thin = Math.max(1.1, sw * 0.65).toFixed(2);
            const variant = p.variant || 'iec';

            if (variant === 'studio') {
                return `
                  <rect class="elec-hit" x="-24" y="-24" width="48" height="48" />
                  <path class="elec-stroke" d="M -20,-20 L -15,-20 L -15,-3.5 L -11,-3.5" stroke-width="${sw}" />
                  <path class="elec-stroke" d="M -20,20 L -15,20 L -15,3.5 L -11,3.5" stroke-width="${sw}" />
                  <polygon class="elec-bg" points="-11,-5 2,-7 2,7 -11,5" stroke-width="${sw}" />
                  <circle class="elec-bg" cx="10" cy="0" r="10" stroke-width="${sw}" />
                  <line class="elec-stroke" x1="10" y1="-10" x2="10" y2="10" stroke-width="${sw}" />
                  <line class="elec-stroke" x1="15" y1="-8.6" x2="15" y2="8.6" stroke-width="${thin}" />
                  <line class="elec-stroke" x1="10" y1="-4" x2="19.1" y2="-4" stroke-width="${thin}" />
                  <line class="elec-stroke" x1="10" y1="4" x2="19.1" y2="4" stroke-width="${thin}" />
                `;
            }

            if (variant === 'ondes') {
                return `
                  <rect class="elec-hit" x="-24" y="-24" width="48" height="48" />
                  <path class="elec-stroke" d="M -20,-20 L -15,-20 L -15,-7 L -10.7,-7" stroke-width="${sw}" />
                  <path class="elec-stroke" d="M -20,20 L -15,20 L -15,7 L -10.7,7" stroke-width="${sw}" />
                  <circle class="elec-bg" cx="-1" cy="0" r="12" stroke-width="${sw}" />
                  <line class="elec-stroke" x1="11" y1="-14" x2="11" y2="14" stroke-width="${sw}" />
                  <path class="elec-stroke" d="M 17,-7 A 9,9 0 0,0 17,7" stroke-width="${thin}" />
                  <path class="elec-stroke" d="M 21,-11 A 14,14 0 0,0 21,11" stroke-width="${thin}" />
                `;
            }

            const electretInner = variant === 'electret' ? `
                  <line class="elec-stroke" x1="-1" y1="-6" x2="-1" y2="6" stroke-width="${thin}" />
                  <line class="elec-stroke" x1="5" y1="-6" x2="5" y2="6" stroke-width="${thin}" />
                  <line class="elec-stroke" x1="-6" y1="0" x2="-1" y2="0" stroke-width="${thin}" />
                  <line class="elec-stroke" x1="5" y1="0" x2="10" y2="0" stroke-width="${thin}" />
                ` : '';

            return `
              <rect class="elec-hit" x="-24" y="-24" width="48" height="48" />
              <path class="elec-stroke" d="M -20,-20 L -14,-20 L -14,-9 L -8.7,-9" stroke-width="${sw}" />
              <path class="elec-stroke" d="M -20,20 L -14,20 L -14,9 L -8.7,9" stroke-width="${sw}" />
              <circle class="elec-bg" cx="2" cy="0" r="14" stroke-width="${sw}" />
              ${electretInner}
              <line class="elec-stroke" x1="16" y1="-16" x2="16" y2="16" stroke-width="${sw}" />
            `;
        }
    },

    {
        id: 'antenne',
        name: 'Antenne',
        category: 'passifs',
        isDipole: false,
        defaultLabelPos: 'right',
        keywords: 'antenne radio onde telecom emetteur recepteur hertzienne',
        defaultProps: { label: '', value: '', labelPos: 'right', blankStudent: false },
        propSchema: [
            { key: 'label', label: 'Nom', type: 'text', placeholder: '' },
            { key: 'blankStudent', label: 'À compléter (élève)', type: 'toggle' }
        ],
        getBBox: () => ({ x: -18, y: -26, width: 36, height: 48 }),
        getPins: () => [
            { id: 'feed', x: 0, y: 20, label: 'Connexion' }
        ],
        render(p, uid, ctx = {}) {
            const sw = ctx.strokeWidth || 2;
            return `
              <rect class="elec-hit" x="-18" y="-26" width="36" height="48" />
              <line class="elec-stroke" x1="0" y1="-24" x2="0" y2="20" stroke-width="${sw}" />
              <path class="elec-stroke" d="M -14,-24 L 0,-5 L 14,-24" stroke-width="${sw}" />
            `;
        }
    },

    {
        id: 'quartz',
        name: 'Quartz (résonateur)',
        category: 'passifs',
        isDipole: true,
        voltageOffset: 28,
        keywords: 'quartz cristal piezoelectrique oscillateur horloge resonateur postbac',
        defaultProps: { label: 'Q', value: '', labelPos: 'auto', showVoltage: false, voltageLabel: 'u', voltageSide: 'bottom', voltageReverse: false, blankStudent: false },
        propSchema: [...dipoleCommonSchema('u')],
        getBBox: (p, rot) => defaultDipoleBBox(p, rot, 20),
        getPins: defaultDipolePins,
        render(p, uid, ctx = {}) {
            const hs = getDipoleHalfSpan(ctx.rotation);
            const sw = ctx.strokeWidth || 2;
            return `
              <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-20" width="${(hs * 2).toFixed(1)}" height="40" />
              ${dipoleLeads(hs, 10, 10, sw)}
              <line class="elec-stroke" x1="-10" y1="-12" x2="-10" y2="12" stroke-width="${sw}" />
              <line class="elec-stroke" x1="10" y1="-12" x2="10" y2="12" stroke-width="${sw}" />
              <rect class="elec-bg" x="-5" y="-15" width="10" height="30" stroke-width="${sw}" />
            `;
        }
    },

    {
        id: 'fusible',
        name: 'Fusible',
        category: 'passifs',
        isDipole: true,
        voltageOffset: 24,
        keywords: 'fusible protection court circuit securite',
        defaultProps: { label: 'F', value: '', labelPos: 'auto', showVoltage: false, voltageLabel: 'u', voltageSide: 'bottom', voltageReverse: false, blankStudent: false },
        propSchema: [...dipoleCommonSchema('u')],
        getBBox: (p, rot) => defaultDipoleBBox(p, rot, 14),
        getPins: defaultDipolePins,
        render(p, uid, ctx = {}) {
            const hs = getDipoleHalfSpan(ctx.rotation);
            const sw = ctx.strokeWidth || 2;
            return `
              <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-14" width="${(hs * 2).toFixed(1)}" height="28" />
              <rect class="elec-bg" x="-20" y="-8" width="40" height="16" stroke-width="${sw}" />
              <line class="elec-stroke" x1="${(-hs).toFixed(2)}" y1="0" x2="${hs.toFixed(2)}" y2="0" stroke-width="${sw}" />
            `;
        }
    },

    {
        id: 'dipole-generique',
        name: 'Dipôle quelconque',
        category: 'passifs',
        isDipole: true,
        voltageOffset: 26,
        keywords: 'dipole impedance boite quelconque d z x',
        defaultProps: { innerText: 'D', label: '', value: '', labelPos: 'auto', showVoltage: false, voltageLabel: 'u', voltageSide: 'bottom', voltageReverse: false, blankStudent: false },
        propSchema: [
            { key: 'innerText', label: 'Texte interne', type: 'text', placeholder: 'D, Z, Z_1…' },
            ...dipoleCommonSchema('u')
        ],
        getBBox: (p, rot) => defaultDipoleBBox(p, rot, 18),
        getPins: defaultDipolePins,
        render(p, uid, ctx = {}) {
            const hs = getDipoleHalfSpan(ctx.rotation);
            const sw = ctx.strokeWidth || 2;
            const txt = String(p.innerText ?? 'D').trim();
            return `
              <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-18" width="${(hs * 2).toFixed(1)}" height="36" />
              ${dipoleLeads(hs, 22, 22, sw)}
              <rect class="elec-bg" x="-22" y="-11" width="44" height="22" stroke-width="${sw}" />
              ${txt ? uprightText(0, 0, txt, { fontSize: 14, weight: '400' }, ctx) : ''}
            `;
        }
    },

    // ---------------------------------------------------------------------
    // 3. COMMANDE / INTERRUPTEURS
    // ---------------------------------------------------------------------
    {
        id: 'interrupteur',
        name: 'Interrupteur / Disjoncteur',
        category: 'commande',
        isDipole: true,
        voltageOffset: 26,
        keywords: 'interrupteur disjoncteur sectionneur ouvert ferme k commande switch protection',
        defaultProps: { variant: 'simple', closed: false, label: 'K', value: '', labelPos: 'auto', showVoltage: false, voltageLabel: 'u_K', voltageSide: 'bottom', voltageReverse: false, blankStudent: false },
        propSchema: [
            {
                key: 'variant', label: 'Type', type: 'select', options: [
                    { value: 'simple', label: 'Interrupteur simple' },
                    { value: 'disjoncteur', label: 'Disjoncteur (×)' }
                ]
            },
            { key: 'closed', label: 'Contact fermé', type: 'toggle' },
            ...dipoleCommonSchema('u_K')
        ],
        getBBox: (p, rot) => defaultDipoleBBox(p, rot, 20),
        getPins: defaultDipolePins,
        render(p, uid, ctx = {}) {
            const hs = getDipoleHalfSpan(ctx.rotation);
            const sw = ctx.strokeWidth || 2;
            const blade = p.closed
                ? `<line class="elec-stroke" x1="-16" y1="0" x2="16" y2="0" stroke-width="${sw}" />`
                : `<line class="elec-stroke" x1="-16" y1="0" x2="15" y2="-14" stroke-width="${sw}" />`;
            const rightContact = p.variant === 'disjoncteur'
                ? `<line class="elec-stroke" x1="12" y1="-4" x2="20" y2="4" stroke-width="${sw}" />
                   <line class="elec-stroke" x1="12" y1="4" x2="20" y2="-4" stroke-width="${sw}" />`
                : `<circle class="elec-bg" cx="16" cy="0" r="3" stroke-width="${(sw * 0.9).toFixed(2)}" />`;
            return `
              <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-20" width="${(hs * 2).toFixed(1)}" height="40" />
              ${dipoleLeads(hs, 16, 16, sw)}
              ${blade}
              <circle class="elec-bg" cx="-16" cy="0" r="3" stroke-width="${(sw * 0.9).toFixed(2)}" />
              ${rightContact}
            `;
        }
    },

    {
        id: 'inverseur',
        name: 'Inverseur (2 positions)',
        category: 'commande',
        isDipole: false,
        defaultLabelPos: 'top',
        keywords: 'inverseur commutateur 2 positions rc charge decharge va et vient k',
        defaultProps: { position: '1', showPosNumbers: true, label: 'K', labelPos: 'top', blankStudent: false },
        propSchema: [
            {
                key: 'position', label: 'Position active', type: 'select', options: [
                    { value: '1', label: 'Position 1 (haut)' },
                    { value: '2', label: 'Position 2 (bas)' },
                    { value: '0', label: 'Neutre (ouvert)' }
                ]
            },
            { key: 'showPosNumbers', label: 'Afficher repères (1) et (2)', type: 'toggle' },
            { key: 'label', label: 'Nom', type: 'text', placeholder: 'K' },
            {
                key: 'labelPos', label: 'Position du nom', type: 'select', options: [
                    { value: 'top', label: 'Au-dessus' },
                    { value: 'bottom', label: 'En dessous' },
                    { value: 'none', label: 'Masquer' }
                ]
            },
            { key: 'blankStudent', label: 'À compléter (élève)', type: 'toggle' }
        ],
        getBBox: (p) => p?.showPosNumbers
            ? { x: -40, y: -39, width: 80, height: 78 }
            : { x: -40, y: -26, width: 80, height: 52 },
        getPins: () => [
            { id: 'common', x: -40, y: 0, label: 'Commun' },
            { id: 'pos1', x: 40, y: -20, label: 'Position 1' },
            { id: 'pos2', x: 40, y: 20, label: 'Position 2' }
        ],
        render(p, uid, ctx = {}) {
            const sw = ctx.strokeWidth || 2;
            const targetY = p.position === '1' ? -18 : (p.position === '2' ? 18 : -8);
            const nums = p.showPosNumbers ? `
              ${uprightText(16, -34, '(1)', { fontSize: 11.5, weight: '400', roman: true }, ctx)}
              ${uprightText(16, 34, '(2)', { fontSize: 11.5, weight: '400', roman: true }, ctx)}
            ` : '';
            return `
              <rect class="elec-hit" x="-40" y="-26" width="80" height="52" />
              <line class="elec-stroke" x1="-40" y1="0" x2="-16" y2="0" stroke-width="${sw}" />
              <line class="elec-stroke" x1="16" y1="-20" x2="40" y2="-20" stroke-width="${sw}" />
              <line class="elec-stroke" x1="16" y1="20" x2="40" y2="20" stroke-width="${sw}" />
              <line class="elec-stroke" x1="-16" y1="0" x2="15" y2="${targetY}" stroke-width="${sw}" />
              <circle class="elec-bg" cx="-16" cy="0" r="3" stroke-width="${(sw * 0.9).toFixed(2)}" />
              <circle class="elec-bg" cx="16" cy="-20" r="3" stroke-width="${(sw * 0.9).toFixed(2)}" />
              <circle class="elec-bg" cx="16" cy="20" r="3" stroke-width="${(sw * 0.9).toFixed(2)}" />
              ${nums}
            `;
        }
    },

    {
        id: 'bouton-poussoir',
        name: 'Bouton poussoir',
        category: 'commande',
        isDipole: true,
        voltageOffset: 28,
        keywords: 'bouton poussoir bp contact no nf',
        defaultProps: { closed: false, label: 'BP', value: '', labelPos: 'bottom', showVoltage: false, voltageLabel: 'u', voltageSide: 'bottom', voltageReverse: false, blankStudent: false },
        propSchema: [
            { key: 'closed', label: 'Contact fermé (NF)', type: 'toggle' },
            ...dipoleCommonSchema('u')
        ],
        getBBox: (p, rot) => defaultDipoleBBox(p, rot, 24),
        getPins: defaultDipolePins,
        render(p, uid, ctx = {}) {
            const hs = getDipoleHalfSpan(ctx.rotation);
            const sw = ctx.strokeWidth || 2;
            const barY = p.closed ? 0 : -11;
            return `
              <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-24" width="${(hs * 2).toFixed(1)}" height="44" />
              ${dipoleLeads(hs, 16, 16, sw)}
              <line class="elec-stroke" x1="-18" y1="${barY}" x2="18" y2="${barY}" stroke-width="${sw}" />
              <line class="elec-stroke" x1="0" y1="${barY}" x2="0" y2="${barY - 10}" stroke-width="${sw}" />
              <line class="elec-stroke" x1="-8" y1="${barY - 10}" x2="8" y2="${barY - 10}" stroke-width="${sw}" />
              <circle class="elec-bg" cx="-16" cy="0" r="3" stroke-width="${(sw * 0.9).toFixed(2)}" />
              <circle class="elec-bg" cx="16" cy="0" r="3" stroke-width="${(sw * 0.9).toFixed(2)}" />
            `;
        }
    },

    {
        id: 'relais',
        name: 'Relais électromécanique',
        category: 'commande',
        isDipole: false,
        defaultLabelPos: 'top',
        keywords: 'relais bobine contacteur commande isolation puissance',
        defaultProps: { closed: false, label: 'K', labelPos: 'top', blankStudent: false },
        propSchema: [
            { key: 'closed', label: 'Contact fermé', type: 'toggle' },
            { key: 'label', label: 'Nom', type: 'text', placeholder: 'K, KM1…' },
            {
                key: 'labelPos', label: 'Position du nom', type: 'select', options: [
                    { value: 'top', label: 'Au-dessus' },
                    { value: 'bottom', label: 'En dessous' },
                    { value: 'none', label: 'Masquer' }
                ]
            },
            { key: 'blankStudent', label: 'À compléter (élève)', type: 'toggle' }
        ],
        getBBox: () => ({ x: -34, y: -40, width: 62, height: 80 }),
        getPins: () => [
            { id: 'c1', x: -20, y: -40, label: 'Bobine 1' },
            { id: 'c2', x: -20, y: 40, label: 'Bobine 2' },
            { id: 'sw1', x: 20, y: -40, label: 'Contact 1' },
            { id: 'sw2', x: 20, y: 40, label: 'Contact 2' }
        ],
        render(p, uid, ctx = {}) {
            const sw = ctx.strokeWidth || 2;
            const blade = p.closed
                ? `<line class="elec-stroke" x1="20" y1="16" x2="20" y2="-16" stroke-width="${sw}" />`
                : `<line class="elec-stroke" x1="20" y1="16" x2="7" y2="-14" stroke-width="${sw}" />`;
            return `
              <rect class="elec-hit" x="-34" y="-40" width="62" height="80" />
              <line class="elec-stroke" x1="-20" y1="-40" x2="-20" y2="-18" stroke-width="${sw}" />
              <line class="elec-stroke" x1="-20" y1="18" x2="-20" y2="40" stroke-width="${sw}" />
              <rect class="elec-bg" x="-30" y="-18" width="20" height="36" stroke-width="${sw}" />
              <line class="elec-stroke" x1="-30" y1="10" x2="-10" y2="-10" stroke-width="${(sw * 0.85).toFixed(2)}" />
              <line class="elec-stroke" x1="-10" y1="0" x2="${p.closed ? 19 : 13}" y2="0" stroke-width="${(sw * 0.8).toFixed(2)}" stroke-dasharray="4 3" />
              <line class="elec-stroke" x1="20" y1="-40" x2="20" y2="-16" stroke-width="${sw}" />
              <line class="elec-stroke" x1="20" y1="16" x2="20" y2="40" stroke-width="${sw}" />
              ${blade}
              <circle class="elec-bg" cx="20" cy="-16" r="3" stroke-width="${(sw * 0.9).toFixed(2)}" />
              <circle class="elec-bg" cx="20" cy="16" r="3" stroke-width="${(sw * 0.9).toFixed(2)}" />
            `;
        }
    },

    // ---------------------------------------------------------------------
    // 4. APPAREILS DE MESURE
    // ---------------------------------------------------------------------
    {
        id: 'amperemetre',
        name: 'Ampèremètre',
        category: 'mesure',
        isDipole: true,
        voltageOffset: 30,
        keywords: 'amperemetre courant intensite mesure a ma com galvanometre',
        defaultProps: { unit: 'A', showTerminals: true, terminalStyle: 'com', label: '', value: '', labelPos: 'auto', showVoltage: false, voltageLabel: 'u_A', voltageSide: 'bottom', voltageReverse: false, blankStudent: false },
        propSchema: [
            {
                key: 'unit', label: 'Symbole interne', type: 'select', options: [
                    { value: 'A', label: 'Ampèremètre (A)' },
                    { value: 'mA', label: 'Milliampèremètre (mA)' },
                    { value: 'µA', label: 'Microampèremètre (µA)' },
                    { value: 'G', label: 'Galvanomètre (G)' }
                ]
            },
            { key: 'showTerminals', label: 'Afficher bornes', type: 'toggle' },
            {
                key: 'terminalStyle', label: 'Type de bornes', type: 'select', options: [
                    { value: 'com', label: 'A / COM' },
                    { value: 'pm', label: '+ / −' }
                ], showIf: p => p.showTerminals
            },
            ...dipoleCommonSchema('u_A')
        ],
        getBBox: (p, rot) => defaultDipoleBBox(p, rot, 24),
        getPins: defaultDipolePins,
        render(p, uid, ctx = {}) {
            const hs = getDipoleHalfSpan(ctx.rotation);
            const sw = ctx.strokeWidth || 2;
            const r = 17;
            const sym = p.unit || 'A';
            const leftTerm = p.terminalStyle === 'pm' ? '+' : (sym === 'G' ? '+' : sym);
            const rightTerm = p.terminalStyle === 'pm' ? '−' : 'COM';
            const terms = p.showTerminals ? `
              ${uprightText(-26, -12, leftTerm, { fontSize: 10.5, weight: '400', roman: true }, ctx)}
              ${uprightText(28, -12, rightTerm, { fontSize: 9.5, weight: '400', roman: true }, ctx)}
            ` : '';
            return `
              <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-24" width="${(hs * 2).toFixed(1)}" height="48" />
              ${dipoleLeads(hs, r, r, sw)}
              <circle class="elec-bg" cx="0" cy="0" r="${r}" stroke-width="${sw}" />
              ${uprightText(0, 0, sym, { fontSize: sym.length > 1 ? 13 : 17, weight: '400', roman: true }, ctx)}
              ${terms}
            `;
        }
    },

    {
        id: 'voltmetre',
        name: 'Voltmètre',
        category: 'mesure',
        isDipole: true,
        voltageOffset: 30,
        keywords: 'voltmetre tension mesure v com derivation',
        defaultProps: { unit: 'V', showTerminals: true, terminalStyle: 'com', label: '', value: '', labelPos: 'auto', showVoltage: false, voltageLabel: 'U', voltageSide: 'bottom', voltageReverse: false, blankStudent: false },
        propSchema: [
            {
                key: 'unit', label: 'Symbole interne', type: 'select', options: [
                    { value: 'V', label: 'Voltmètre (V)' },
                    { value: 'mV', label: 'Millivoltmètre (mV)' }
                ]
            },
            { key: 'showTerminals', label: 'Afficher bornes', type: 'toggle' },
            {
                key: 'terminalStyle', label: 'Type de bornes', type: 'select', options: [
                    { value: 'com', label: 'V / COM' },
                    { value: 'pm', label: '+ / −' }
                ], showIf: p => p.showTerminals
            },
            ...dipoleCommonSchema('U')
        ],
        getBBox: (p, rot) => defaultDipoleBBox(p, rot, 24),
        getPins: defaultDipolePins,
        render(p, uid, ctx = {}) {
            const hs = getDipoleHalfSpan(ctx.rotation);
            const sw = ctx.strokeWidth || 2;
            const r = 17;
            const sym = p.unit || 'V';
            const leftTerm = p.terminalStyle === 'pm' ? '+' : 'V';
            const rightTerm = p.terminalStyle === 'pm' ? '−' : 'COM';
            const terms = p.showTerminals ? `
              ${uprightText(-26, -12, leftTerm, { fontSize: 10.5, weight: '400', roman: true }, ctx)}
              ${uprightText(28, -12, rightTerm, { fontSize: 9.5, weight: '400', roman: true }, ctx)}
            ` : '';
            return `
              <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-24" width="${(hs * 2).toFixed(1)}" height="48" />
              ${dipoleLeads(hs, r, r, sw)}
              <circle class="elec-bg" cx="0" cy="0" r="${r}" stroke-width="${sw}" />
              ${uprightText(0, 0, sym, { fontSize: sym.length > 1 ? 13 : 17, weight: '400', roman: true }, ctx)}
              ${terms}
            `;
        }
    },

    {
        id: 'ohmmetre',
        name: 'Ohmmètre',
        category: 'mesure',
        isDipole: true,
        voltageOffset: 30,
        keywords: 'ohmmetre resistance mesure omega',
        defaultProps: { label: '', value: '', labelPos: 'auto', showVoltage: false, voltageLabel: 'U', voltageSide: 'bottom', voltageReverse: false, blankStudent: false },
        propSchema: [...dipoleCommonSchema('U')],
        getBBox: (p, rot) => defaultDipoleBBox(p, rot, 22),
        getPins: defaultDipolePins,
        render(p, uid, ctx = {}) {
            const hs = getDipoleHalfSpan(ctx.rotation);
            const sw = ctx.strokeWidth || 2;
            const r = 17;
            return `
              <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-22" width="${(hs * 2).toFixed(1)}" height="44" />
              ${dipoleLeads(hs, r, r, sw)}
              <circle class="elec-bg" cx="0" cy="0" r="${r}" stroke-width="${sw}" />
              ${uprightText(0, 0, 'Ω', { fontSize: 17, weight: '400', roman: true }, ctx)}
            `;
        }
    },

    {
        id: 'wattmetre',
        name: 'Wattmètre',
        category: 'mesure',
        isDipole: false,
        defaultLabelPos: 'top',
        keywords: 'wattmetre puissance mesure w postbac',
        defaultProps: { label: '', labelPos: 'top', blankStudent: false },
        propSchema: [
            { key: 'label', label: 'Nom', type: 'text', placeholder: '' },
            { key: 'blankStudent', label: 'À compléter (élève)', type: 'toggle' }
        ],
        getBBox: () => ({ x: -40, y: -24, width: 80, height: 64 }),
        getPins: () => [
            { id: 'i1', x: -40, y: 0, label: 'Entrée courant' },
            { id: 'i2', x: 40, y: 0, label: 'Sortie courant' },
            { id: 'u2', x: 0, y: 40, label: 'Référence tension' }
        ],
        render(p, uid, ctx = {}) {
            const sw = ctx.strokeWidth || 2;
            const r = 18;
            return `
              <rect class="elec-hit" x="-40" y="-22" width="80" height="62" />
              <line class="elec-stroke" x1="-40" y1="0" x2="${-r}" y2="0" stroke-width="${sw}" />
              <line class="elec-stroke" x1="${r}" y1="0" x2="40" y2="0" stroke-width="${sw}" />
              <line class="elec-stroke" x1="0" y1="${r}" x2="0" y2="40" stroke-width="${sw}" />
              <circle class="elec-bg" cx="0" cy="0" r="${r}" stroke-width="${sw}" />
              ${uprightText(0, 0, 'W', { fontSize: 16, weight: '400', roman: true }, ctx)}
            `;
        }
    },

    {
        id: 'oscilloscope',
        name: 'Voie d\'oscilloscope',
        category: 'mesure',
        isDipole: false,
        defaultLabelPos: 'top',
        keywords: 'oscilloscope voie y1 y2 ch1 sonde mesure',
        defaultProps: { channel: 'Y_1', label: '', labelPos: 'none', blankStudent: false },
        propSchema: [
            { key: 'channel', label: 'Nom de la voie', type: 'text', placeholder: 'Y_1, Y_2, CH1…' }
        ],
        getBBox: () => ({ x: -16, y: -38, width: 32, height: 42 }),
        getPins: () => [{ id: 'probe', x: 0, y: 0, label: 'Point de mesure' }],
        render(p, uid, ctx = {}) {
            const sw = ctx.strokeWidth || 2;
            const col = ctx.strokeColor || '#0f172a';
            const ch = String(p.channel || 'Y_1');
            return `
              <rect class="elec-hit" x="-16" y="-38" width="32" height="42" />
              <line class="elec-stroke" x1="0" y1="-22" x2="0" y2="-2" stroke-width="${sw}" />
              <polygon points="0,0 -4.5,-9 4.5,-9" fill="${escXml(col)}" />
              ${uprightText(0, -30, ch, { fontSize: 13.5, weight: '400' }, ctx)}
            `;
        }
    },

    // ---------------------------------------------------------------------
    // 5. ÉLECTRONIQUE & POST-BAC
    // ---------------------------------------------------------------------
    {
        id: 'diode',
        name: 'Diode',
        category: 'electronique',
        isDipole: true,
        voltageOffset: 24,
        keywords: 'diode redressement pont graetz 45 degre semi conducteur',
        defaultProps: { filled: false, label: 'D', value: '', labelPos: 'auto', showVoltage: false, voltageLabel: 'u_D', voltageSide: 'bottom', voltageReverse: false, blankStudent: false },
        propSchema: [
            { key: 'filled', label: 'Triangle plein', type: 'toggle' },
            ...dipoleCommonSchema('u_D')
        ],
        getBBox: (p, rot) => defaultDipoleBBox(p, rot, 16),
        getPins: defaultDipolePins,
        render(p, uid, ctx = {}) {
            const hs = getDipoleHalfSpan(ctx.rotation);
            const sw = ctx.strokeWidth || 2;
            const col = ctx.strokeColor || '#0f172a';
            const fill = p.filled ? col : '#ffffff';
            return `
              <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-16" width="${(hs * 2).toFixed(1)}" height="32" />
              ${dipoleLeads(hs, 10, 10, sw)}
              <polygon points="-10,-11 -10,11 10,0" fill="${escXml(fill)}" stroke="${escXml(col)}" stroke-width="${sw}" stroke-linejoin="round" />
              <line class="elec-stroke" x1="10" y1="-11" x2="10" y2="11" stroke-width="${sw}" />
            `;
        }
    },

    {
        id: 'del',
        name: 'DEL (LED)',
        category: 'electronique',
        isDipole: true,
        voltageOffset: 30,
        keywords: 'del led diode electroluminescente lumiere',
        defaultProps: { filled: false, label: 'DEL', value: '', labelPos: 'bottom', showVoltage: false, voltageLabel: 'u_D', voltageSide: 'bottom', voltageReverse: false, blankStudent: false },
        propSchema: [
            { key: 'filled', label: 'Triangle plein', type: 'toggle' },
            ...dipoleCommonSchema('u_D')
        ],
        getBBox: (p, rot) => defaultDipoleBBox(p, rot, 24),
        getPins: defaultDipolePins,
        render(p, uid, ctx = {}) {
            const hs = getDipoleHalfSpan(ctx.rotation);
            const sw = ctx.strokeWidth || 2;
            const col = ctx.strokeColor || '#0f172a';
            const fill = p.filled ? col : '#ffffff';
            return `
              <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-24" width="${(hs * 2).toFixed(1)}" height="44" />
              ${dipoleLeads(hs, 10, 10, sw)}
              <polygon points="-10,-11 -10,11 10,0" fill="${escXml(fill)}" stroke="${escXml(col)}" stroke-width="${sw}" stroke-linejoin="round" />
              <line class="elec-stroke" x1="10" y1="-11" x2="10" y2="11" stroke-width="${sw}" />
              <line class="elec-stroke" x1="-1" y1="-14" x2="9" y2="-24" stroke-width="${(sw * 0.8).toFixed(2)}" />
              <path class="elec-stroke" d="M 5,-24 L 9,-24 L 9,-20" stroke-width="${(sw * 0.8).toFixed(2)}" />
              <line class="elec-stroke" x1="6" y1="-12" x2="16" y2="-22" stroke-width="${(sw * 0.8).toFixed(2)}" />
              <path class="elec-stroke" d="M 12,-22 L 16,-22 L 16,-18" stroke-width="${(sw * 0.8).toFixed(2)}" />
            `;
        }
    },

    {
        id: 'photodiode',
        name: 'Photodiode',
        category: 'electronique',
        isDipole: true,
        voltageOffset: 30,
        keywords: 'photodiode capteur optique diode lumiere',
        defaultProps: { filled: false, label: 'PD', value: '', labelPos: 'bottom', showVoltage: false, voltageLabel: 'u', voltageSide: 'bottom', voltageReverse: false, blankStudent: false },
        propSchema: [
            { key: 'filled', label: 'Triangle plein', type: 'toggle' },
            ...dipoleCommonSchema('u')
        ],
        getBBox: (p, rot) => defaultDipoleBBox(p, rot, 24),
        getPins: defaultDipolePins,
        render(p, uid, ctx = {}) {
            const hs = getDipoleHalfSpan(ctx.rotation);
            const sw = ctx.strokeWidth || 2;
            const col = ctx.strokeColor || '#0f172a';
            const fill = p.filled ? col : '#ffffff';
            return `
              <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-24" width="${(hs * 2).toFixed(1)}" height="44" />
              ${dipoleLeads(hs, 10, 10, sw)}
              <polygon points="-10,-11 -10,11 10,0" fill="${escXml(fill)}" stroke="${escXml(col)}" stroke-width="${sw}" stroke-linejoin="round" />
              <line class="elec-stroke" x1="10" y1="-11" x2="10" y2="11" stroke-width="${sw}" />
              <line class="elec-stroke" x1="-11" y1="-25" x2="-1" y2="-15" stroke-width="${(sw * 0.8).toFixed(2)}" />
              <path class="elec-stroke" d="M -5,-15 L -1,-15 L -1,-19" stroke-width="${(sw * 0.8).toFixed(2)}" />
              <line class="elec-stroke" x1="-3" y1="-27" x2="7" y2="-17" stroke-width="${(sw * 0.8).toFixed(2)}" />
              <path class="elec-stroke" d="M 3,-17 L 7,-17 L 7,-21" stroke-width="${(sw * 0.8).toFixed(2)}" />
            `;
        }
    },

    {
        id: 'diode-zener',
        name: 'Diode Zener',
        category: 'electronique',
        isDipole: true,
        voltageOffset: 24,
        keywords: 'diode zener stabilisation tension postbac',
        defaultProps: { filled: false, label: 'D_Z', value: '', labelPos: 'auto', showVoltage: false, voltageLabel: 'U_Z', voltageSide: 'bottom', voltageReverse: false, blankStudent: false },
        propSchema: [
            { key: 'filled', label: 'Triangle plein', type: 'toggle' },
            ...dipoleCommonSchema('U_Z')
        ],
        getBBox: (p, rot) => defaultDipoleBBox(p, rot, 16),
        getPins: defaultDipolePins,
        render(p, uid, ctx = {}) {
            const hs = getDipoleHalfSpan(ctx.rotation);
            const sw = ctx.strokeWidth || 2;
            const col = ctx.strokeColor || '#0f172a';
            const fill = p.filled ? col : '#ffffff';
            return `
              <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-16" width="${(hs * 2).toFixed(1)}" height="32" />
              ${dipoleLeads(hs, 10, 10, sw)}
              <polygon points="-10,-11 -10,11 10,0" fill="${escXml(fill)}" stroke="${escXml(col)}" stroke-width="${sw}" stroke-linejoin="round" />
              <path class="elec-stroke" d="M 6,-13 L 10,-10 L 10,10 L 14,13" stroke-width="${sw}" />
            `;
        }
    },

    {
        id: 'diode-schottky',
        name: 'Diode Schottky',
        category: 'electronique',
        isDipole: true,
        voltageOffset: 24,
        keywords: 'diode schottky rapide commutation semi conducteur postbac',
        defaultProps: { filled: false, label: 'D_S', value: '', labelPos: 'auto', showVoltage: false, voltageLabel: 'u_D', voltageSide: 'bottom', voltageReverse: false, blankStudent: false },
        propSchema: [
            { key: 'filled', label: 'Triangle plein', type: 'toggle' },
            ...dipoleCommonSchema('u_D')
        ],
        getBBox: (p, rot) => defaultDipoleBBox(p, rot, 16),
        getPins: defaultDipolePins,
        render(p, uid, ctx = {}) {
            const hs = getDipoleHalfSpan(ctx.rotation);
            const sw = ctx.strokeWidth || 2;
            const col = ctx.strokeColor || '#0f172a';
            const fill = p.filled ? col : '#ffffff';
            return `
              <rect class="elec-hit" x="${(-hs).toFixed(1)}" y="-16" width="${(hs * 2).toFixed(1)}" height="32" />
              ${dipoleLeads(hs, 10, 10, sw)}
              <polygon points="-10,-11 -10,11 10,0" fill="${escXml(fill)}" stroke="${escXml(col)}" stroke-width="${sw}" stroke-linejoin="round" />
              <path class="elec-stroke" d="M 14,-7 L 14,-11 L 10,-11 L 10,11 L 6,11 L 6,7" stroke-width="${sw}" />
            `;
        }
    },

    {
        id: 'thyristor',
        name: 'Thyristor (SCR)',
        category: 'electronique',
        isDipole: false,
        defaultLabelPos: 'top',
        keywords: 'thyristor scr redressement commande gachette puissance postbac',
        defaultProps: { filled: false, label: 'Th', labelPos: 'top', blankStudent: false },
        propSchema: [
            { key: 'filled', label: 'Triangle plein', type: 'toggle' },
            { key: 'label', label: 'Nom', type: 'text', placeholder: 'Th, SCR…' },
            { key: 'blankStudent', label: 'À compléter (élève)', type: 'toggle' }
        ],
        getBBox: () => ({ x: -40, y: -16, width: 80, height: 56 }),
        getPins: () => [
            { id: 'A', x: -40, y: 0, label: 'Anode (A)' },
            { id: 'K', x: 40, y: 0, label: 'Cathode (K)' },
            { id: 'G', x: 20, y: 40, label: 'Gâchette (G)' }
        ],
        render(p, uid, ctx = {}) {
            const sw = ctx.strokeWidth || 2;
            const col = ctx.strokeColor || '#0f172a';
            const fill = p.filled ? col : '#ffffff';
            return `
              <rect class="elec-hit" x="-40" y="-16" width="80" height="56" />
              <line class="elec-stroke" x1="-40" y1="0" x2="-10" y2="0" stroke-width="${sw}" />
              <line class="elec-stroke" x1="10" y1="0" x2="40" y2="0" stroke-width="${sw}" />
              <polygon points="-10,-12 -10,12 10,0" fill="${escXml(fill)}" stroke="${escXml(col)}" stroke-width="${sw}" stroke-linejoin="round" />
              <line class="elec-stroke" x1="10" y1="-12" x2="10" y2="12" stroke-width="${sw}" />
              <path class="elec-stroke" d="M 10,7 L 20,17 L 20,40" stroke-width="${sw}" />
            `;
        }
    },

    {
        id: 'triac',
        name: 'Triac',
        category: 'electronique',
        isDipole: false,
        defaultLabelPos: 'top',
        keywords: 'triac gradateur alternatif puissance gachette postbac',
        defaultProps: { filled: false, label: 'Tr', labelPos: 'top', blankStudent: false },
        propSchema: [
            { key: 'filled', label: 'Triangles pleins', type: 'toggle' },
            { key: 'label', label: 'Nom', type: 'text', placeholder: 'Tr…' },
            { key: 'blankStudent', label: 'À compléter (élève)', type: 'toggle' }
        ],
        getBBox: () => ({ x: -40, y: -18, width: 80, height: 58 }),
        getPins: () => [
            { id: 'A1', x: -40, y: 0, label: 'Anode 1 (A1)' },
            { id: 'A2', x: 40, y: 0, label: 'Anode 2 (A2)' },
            { id: 'G', x: 20, y: 40, label: 'Gâchette (G)' }
        ],
        render(p, uid, ctx = {}) {
            const sw = ctx.strokeWidth || 2;
            const col = ctx.strokeColor || '#0f172a';
            const fill = p.filled ? col : '#ffffff';
            return `
              <rect class="elec-hit" x="-40" y="-18" width="80" height="58" />
              <line class="elec-stroke" x1="-40" y1="0" x2="-12" y2="0" stroke-width="${sw}" />
              <line class="elec-stroke" x1="12" y1="0" x2="40" y2="0" stroke-width="${sw}" />
              <line class="elec-stroke" x1="-12" y1="-14" x2="-12" y2="14" stroke-width="${sw}" />
              <line class="elec-stroke" x1="12" y1="-14" x2="12" y2="14" stroke-width="${sw}" />
              <polygon points="-12,-14 -12,0 12,-7" fill="${escXml(fill)}" stroke="${escXml(col)}" stroke-width="${sw}" stroke-linejoin="round" />
              <polygon points="12,0 12,14 -12,7" fill="${escXml(fill)}" stroke="${escXml(col)}" stroke-width="${sw}" stroke-linejoin="round" />
              <path class="elec-stroke" d="M 12,10 L 20,18 L 20,40" stroke-width="${sw}" />
            `;
        }
    },

    {
        id: 'transistor-bipolaire',
        name: 'Transistor bipolaire',
        category: 'electronique',
        isDipole: false,
        defaultLabelPos: 'right',
        keywords: 'transistor bipolaire npn pnp bjt base collecteur emetteur postbac',
        defaultProps: { kind: 'NPN', showCircle: true, label: 'T', labelPos: 'right', blankStudent: false },
        propSchema: [
            {
                key: 'kind', label: 'Type', type: 'select', options: [
                    { value: 'NPN', label: 'NPN' },
                    { value: 'PNP', label: 'PNP' }
                ]
            },
            { key: 'showCircle', label: 'Enveloppe circulaire', type: 'toggle' },
            { key: 'label', label: 'Nom', type: 'text', placeholder: 'T, Q_1…' },
            { key: 'blankStudent', label: 'À compléter (élève)', type: 'toggle' }
        ],
        getBBox: () => ({ x: -40, y: -40, width: 68, height: 80 }),
        getPins: () => [
            { id: 'B', x: -40, y: 0, label: 'Base (B)' },
            { id: 'C', x: 20, y: -40, label: 'Collecteur (C)' },
            { id: 'E', x: 20, y: 40, label: 'Émetteur (E)' }
        ],
        render(p, uid, ctx = {}) {
            const sw = ctx.strokeWidth || 2;
            const col = ctx.strokeColor || '#0f172a';
            const circle = p.showCircle
                ? `<circle class="elec-bg" cx="2" cy="0" r="24" stroke-width="${(sw * 0.9).toFixed(2)}" />`
                : '';
            // Flèche sur la branche émetteur (-8, 8) -> (20, 24)
            const arrow = p.kind === 'PNP'
                ? `<polygon points="-4,10 6,11 2,19" fill="${escXml(col)}" />`
                : `<polygon points="15,21 5,20 9,12" fill="${escXml(col)}" />`;
            return `
              <rect class="elec-hit" x="-40" y="-40" width="68" height="80" />
              ${circle}
              <line class="elec-stroke" x1="-40" y1="0" x2="-8" y2="0" stroke-width="${sw}" />
              <line class="elec-stroke" x1="-8" y1="-15" x2="-8" y2="15" stroke-width="${(sw * 1.6).toFixed(2)}" />
              <path class="elec-stroke" d="M -8,-8 L 20,-24 L 20,-40" stroke-width="${sw}" />
              <path class="elec-stroke" d="M -8,8 L 20,24 L 20,40" stroke-width="${sw}" />
              ${arrow}
            `;
        }
    },

    {
        id: 'transistor-mosfet',
        name: 'Transistor MOSFET',
        category: 'electronique',
        isDipole: false,
        defaultLabelPos: 'right',
        keywords: 'transistor mosfet nmos pmos grille drain source postbac',
        defaultProps: { kind: 'N', showCircle: true, label: 'M_1', labelPos: 'right', blankStudent: false },
        propSchema: [
            {
                key: 'kind', label: 'Canal', type: 'select', options: [
                    { value: 'N', label: 'Canal N (NMOS)' },
                    { value: 'P', label: 'Canal P (PMOS)' }
                ]
            },
            { key: 'showCircle', label: 'Enveloppe circulaire', type: 'toggle' },
            { key: 'label', label: 'Nom', type: 'text', placeholder: 'M_1, Q_1…' },
            { key: 'blankStudent', label: 'À compléter (élève)', type: 'toggle' }
        ],
        getBBox: () => ({ x: -40, y: -40, width: 68, height: 80 }),
        getPins: () => [
            { id: 'G', x: -40, y: 0, label: 'Grille (G)' },
            { id: 'D', x: 20, y: -40, label: 'Drain (D)' },
            { id: 'S', x: 20, y: 40, label: 'Source (S)' }
        ],
        render(p, uid, ctx = {}) {
            const sw = ctx.strokeWidth || 2;
            const col = ctx.strokeColor || '#0f172a';
            const circle = p.showCircle
                ? `<circle class="elec-bg" cx="4" cy="0" r="24" stroke-width="${(sw * 0.9).toFixed(2)}" />`
                : '';
            const arrow = p.kind === 'P'
                ? `<polygon points="15,0 6,-4.5 6,4.5" fill="${escXml(col)}" />`
                : `<polygon points="-1,0 8,-4.5 8,4.5" fill="${escXml(col)}" />`;
            return `
              <rect class="elec-hit" x="-40" y="-40" width="68" height="80" />
              ${circle}
              <line class="elec-stroke" x1="-40" y1="0" x2="-10" y2="0" stroke-width="${sw}" />
              <line class="elec-stroke" x1="-10" y1="-14" x2="-10" y2="14" stroke-width="${sw}" />
              <line class="elec-stroke" x1="-3" y1="-16" x2="-3" y2="-8" stroke-width="${(sw * 1.3).toFixed(2)}" />
              <line class="elec-stroke" x1="-3" y1="-4" x2="-3" y2="4" stroke-width="${(sw * 1.3).toFixed(2)}" />
              <line class="elec-stroke" x1="-3" y1="8" x2="-3" y2="16" stroke-width="${(sw * 1.3).toFixed(2)}" />
              <path class="elec-stroke" d="M -3,-12 L 20,-12 L 20,-40" stroke-width="${sw}" />
              <path class="elec-stroke" d="M -3,0 L 20,0 L 20,40" stroke-width="${sw}" />
              <line class="elec-stroke" x1="-3" y1="12" x2="20" y2="12" stroke-width="${sw}" />
              ${arrow}
            `;
        }
    },

    {
        id: 'igbt',
        name: 'Transistor IGBT',
        category: 'electronique',
        isDipole: false,
        defaultLabelPos: 'right',
        keywords: 'transistor igbt puissance hacheur onduleur grille collecteur emetteur postbac',
        defaultProps: { showCircle: true, label: 'T', labelPos: 'right', blankStudent: false },
        propSchema: [
            { key: 'showCircle', label: 'Enveloppe circulaire', type: 'toggle' },
            { key: 'label', label: 'Nom', type: 'text', placeholder: 'T, Q_1…' },
            { key: 'blankStudent', label: 'À compléter (élève)', type: 'toggle' }
        ],
        getBBox: () => ({ x: -40, y: -40, width: 68, height: 80 }),
        getPins: () => [
            { id: 'G', x: -40, y: 0, label: 'Grille (G)' },
            { id: 'C', x: 20, y: -40, label: 'Collecteur (C)' },
            { id: 'E', x: 20, y: 40, label: 'Émetteur (E)' }
        ],
        render(p, uid, ctx = {}) {
            const sw = ctx.strokeWidth || 2;
            const col = ctx.strokeColor || '#0f172a';
            const circle = p.showCircle
                ? `<circle class="elec-bg" cx="2" cy="0" r="24" stroke-width="${(sw * 0.9).toFixed(2)}" />`
                : '';
            return `
              <rect class="elec-hit" x="-40" y="-40" width="68" height="80" />
              ${circle}
              <line class="elec-stroke" x1="-40" y1="0" x2="-13" y2="0" stroke-width="${sw}" />
              <line class="elec-stroke" x1="-13" y1="-13" x2="-13" y2="13" stroke-width="${sw}" />
              <line class="elec-stroke" x1="-7" y1="-15" x2="-7" y2="15" stroke-width="${(sw * 1.5).toFixed(2)}" />
              <path class="elec-stroke" d="M -7,-8 L 20,-24 L 20,-40" stroke-width="${sw}" />
              <path class="elec-stroke" d="M -7,8 L 20,24 L 20,40" stroke-width="${sw}" />
              <polygon points="15,21 5,20 9,12" fill="${escXml(col)}" />
            `;
        }
    },

    {
        id: 'optocoupleur',
        name: 'Optocoupleur',
        category: 'electronique',
        isDipole: false,
        defaultLabelPos: 'top',
        keywords: 'optocoupleur photocoupleur isolation galvanique led phototransistor postbac',
        defaultProps: { label: 'OC', labelPos: 'top', blankStudent: false },
        propSchema: [
            { key: 'label', label: 'Nom', type: 'text', placeholder: 'OC, U_1…' },
            { key: 'blankStudent', label: 'À compléter (élève)', type: 'toggle' }
        ],
        getBBox: () => ({ x: -60, y: -32, width: 120, height: 64 }),
        getPins: () => [
            { id: 'a', x: -60, y: -20, label: 'Anode DEL' },
            { id: 'k', x: -60, y: 20, label: 'Cathode DEL' },
            { id: 'c', x: 60, y: -20, label: 'Collecteur' },
            { id: 'e', x: 60, y: 20, label: 'Émetteur' }
        ],
        render(p, uid, ctx = {}) {
            const sw = ctx.strokeWidth || 2;
            const col = ctx.strokeColor || '#0f172a';
            return `
              <rect class="elec-hit" x="-60" y="-32" width="120" height="64" />
              <rect class="elec-bg" x="-42" y="-30" width="84" height="60" rx="4" stroke-width="${sw}" />
              <path class="elec-stroke" d="M -60,-20 L -24,-20 L -24,-9" stroke-width="${sw}" />
              <path class="elec-stroke" d="M -60,20 L -24,20 L -24,7" stroke-width="${sw}" />
              <polygon class="elec-bg" points="-31,-9 -17,-9 -24,7" stroke-width="${(sw * 0.9).toFixed(2)}" />
              <line class="elec-stroke" x1="-31" y1="7" x2="-17" y2="7" stroke-width="${(sw * 0.9).toFixed(2)}" />
              <line class="elec-stroke" x1="-11" y1="-6" x2="4" y2="-1" stroke-width="${(sw * 0.75).toFixed(2)}" />
              <path class="elec-stroke" d="M 0,-4.5 L 4,-1 L -1,1" stroke-width="${(sw * 0.75).toFixed(2)}" />
              <line class="elec-stroke" x1="-11" y1="4" x2="4" y2="9" stroke-width="${(sw * 0.75).toFixed(2)}" />
              <path class="elec-stroke" d="M 0,5.5 L 4,9 L -1,11" stroke-width="${(sw * 0.75).toFixed(2)}" />
              <line class="elec-stroke" x1="12" y1="-13" x2="12" y2="13" stroke-width="${(sw * 1.4).toFixed(2)}" />
              <path class="elec-stroke" d="M 12,-6 L 28,-20 L 60,-20" stroke-width="${sw}" />
              <path class="elec-stroke" d="M 12,6 L 28,20 L 60,20" stroke-width="${sw}" />
              <polygon points="27,19 19,17 23,11" fill="${escXml(col)}" />
            `;
        }
    },

    {
        id: 'ali',
        name: 'ALI / Amplificateur Op.',
        category: 'electronique',
        isDipole: false,
        defaultLabelPos: 'top',
        keywords: 'ali ao aop amplificateur operationnel lineaire integre postbac prepa',
        defaultProps: { style: 'auto', invertInputs: true, showInfinity: true, showSupply: false, label: '', labelPos: 'top', blankStudent: false },
        propSchema: [
            {
                key: 'style', label: 'Norme', type: 'select', options: [
                    { value: 'auto', label: 'Suivre le thème du schéma' },
                    { value: 'triangle', label: 'Triangle (classique)' },
                    { value: 'european', label: 'Rectangle CEI (∞)' }
                ]
            },
            { key: 'invertInputs', label: 'Entrée − en haut (inverseur)', type: 'toggle' },
            { key: 'showInfinity', label: 'Symbole ∞ (idéal)', type: 'toggle' },
            { key: 'showSupply', label: 'Bornes d\'alim (±V_cc)', type: 'toggle' },
            { key: 'label', label: 'Nom', type: 'text', placeholder: 'ALI, AO_1…' },
            { key: 'blankStudent', label: 'À compléter (élève)', type: 'toggle' }
        ],
        getBBox: (p) => ({ x: -60, y: p.showSupply ? -44 : -40, width: 120, height: p.showSupply ? 88 : 80 }),
        getPins(p) {
            const pins = [
                { id: 'in_top', x: -60, y: -20, label: p.invertInputs ? 'Entrée −' : 'Entrée +' },
                { id: 'in_bot', x: -60, y: 20, label: p.invertInputs ? 'Entrée +' : 'Entrée −' },
                { id: 'out', x: 60, y: 0, label: 'Sortie S' }
            ];
            if (p.showSupply) {
                pins.push({ id: 'vcc', x: 0, y: -40, label: '+V_cc' });
                pins.push({ id: 'vee', x: 0, y: 40, label: '−V_cc' });
            }
            return pins;
        },
        render(p, uid, ctx = {}) {
            const sw = ctx.strokeWidth || 2;
            const style = (p.style && p.style !== 'auto') ? p.style : (ctx.aliStyle || 'triangle');
            const topSign = p.invertInputs ? '−' : '+';
            const botSign = p.invertInputs ? '+' : '−';
            const supplySvg = p.showSupply ? `
              <line class="elec-stroke" x1="0" y1="${style === 'european' ? -34 : -19.5}" x2="0" y2="-40" stroke-width="${sw}" />
              <line class="elec-stroke" x1="0" y1="${style === 'european' ? 34 : 19.5}" x2="0" y2="40" stroke-width="${sw}" />
            ` : '';
            if (style === 'european') {
                return `
                  <rect class="elec-hit" x="-60" y="-40" width="120" height="80" />
                  <line class="elec-stroke" x1="-60" y1="-20" x2="-36" y2="-20" stroke-width="${sw}" />
                  <line class="elec-stroke" x1="-60" y1="20" x2="-36" y2="20" stroke-width="${sw}" />
                  <line class="elec-stroke" x1="36" y1="0" x2="60" y2="0" stroke-width="${sw}" />
                  ${supplySvg}
                  <rect class="elec-bg" x="-36" y="-34" width="72" height="68" stroke-width="${sw}" />
                  ${uprightText(-24, -20, topSign, { fontSize: 15, weight: '400', roman: true }, ctx)}
                  ${uprightText(-24, 20, botSign, { fontSize: 15, weight: '400', roman: true }, ctx)}
                  ${p.showInfinity ? uprightText(10, 0, '∞', { fontSize: 18, weight: '400', roman: true }, ctx) : ''}
                  <polygon points="28,-4 35,0 28,4" fill="none" stroke="currentColor" stroke-width="1.3" />
                `;
            }
            return `
              <rect class="elec-hit" x="-60" y="-40" width="120" height="80" />
              <line class="elec-stroke" x1="-60" y1="-20" x2="-38" y2="-20" stroke-width="${sw}" />
              <line class="elec-stroke" x1="-60" y1="20" x2="-38" y2="20" stroke-width="${sw}" />
              <line class="elec-stroke" x1="42" y1="0" x2="60" y2="0" stroke-width="${sw}" />
              ${supplySvg}
              <polygon class="elec-bg" points="-38,-38 -38,38 42,0" stroke-width="${sw}" />
              ${uprightText(-25, -20, topSign, { fontSize: 15, weight: '400', roman: true }, ctx)}
              ${uprightText(-25, 20, botSign, { fontSize: 15, weight: '400', roman: true }, ctx)}
              ${p.showInfinity ? uprightText(4, 0, '∞', { fontSize: 16, weight: '400', roman: true }, ctx) : ''}
            `;
        }
    },

    {
        id: 'trigger-schmitt',
        name: 'Trigger de Schmitt / Hystérésis',
        category: 'electronique',
        isDipole: false,
        defaultLabelPos: 'top',
        keywords: 'trigger schmitt hysteresis comparateur bascule seuil ali aop postbac prepa',
        defaultProps: { mode: 'buffer', style: 'triangle', invertInputs: false, label: '', labelPos: 'top', blankStudent: false },
        propSchema: [
            {
                key: 'mode', label: 'Configuration', type: 'select', options: [
                    { value: 'buffer', label: 'Trigger non-inverseur (1 entrée)' },
                    { value: 'inv', label: 'Trigger inverseur (1 entrée + bulle)' },
                    { value: 'comp', label: 'Comparateur à hystérésis (+ / −)' }
                ]
            },
            {
                key: 'style', label: 'Style', type: 'select', options: [
                    { value: 'triangle', label: 'Triangle (classique)' },
                    { value: 'iec', label: 'Rectangle CEI' }
                ]
            },
            { key: 'invertInputs', label: 'Entrée − en haut', type: 'toggle', showIf: p => p.mode === 'comp' },
            { key: 'label', label: 'Nom (optionnel)', type: 'text', placeholder: '' },
            { key: 'blankStudent', label: 'À compléter (élève)', type: 'toggle' }
        ],
        getBBox: (p) => p?.mode === 'comp'
            ? { x: -60, y: -40, width: 120, height: 80 }
            : { x: -40, y: -28, width: 80, height: 56 },
        getPins(p) {
            if (p.mode === 'comp') {
                return [
                    { id: 'in_top', x: -60, y: -20, label: p.invertInputs ? 'Entrée −' : 'Entrée +' },
                    { id: 'in_bot', x: -60, y: 20, label: p.invertInputs ? 'Entrée +' : 'Entrée −' },
                    { id: 'out', x: 60, y: 0, label: 'Sortie' }
                ];
            }
            return [
                { id: 'in', x: -40, y: 0, label: 'Entrée' },
                { id: 'out', x: 40, y: 0, label: 'Sortie' }
            ];
        },
        render(p, uid, ctx = {}) {
            const sw = ctx.strokeWidth || 2;
            const rot = Number(ctx.rotation) || 0;
            const fx = ctx.flipX ? -1 : 1;
            const fy = ctx.flipY ? -1 : 1;
            const hystSw = (sw * 0.85).toFixed(2);
            const hysteresis = (cx, cy, sc = 1) => `
              <g transform="translate(${cx}, ${cy}) scale(${fx}, ${fy}) rotate(${(-rot).toFixed(1)}) scale(${sc})">
                <path class="elec-stroke" d="M -10,6 L 3,6 L 5,-6 M 10,-6 L -3,-6 L -5,6" stroke-width="${hystSw}" />
              </g>
            `;

            if (p.mode === 'comp') {
                const topSign = p.invertInputs ? '−' : '+';
                const botSign = p.invertInputs ? '+' : '−';
                if (p.style === 'iec') {
                    return `
                      <rect class="elec-hit" x="-60" y="-40" width="120" height="80" />
                      <line class="elec-stroke" x1="-60" y1="-20" x2="-36" y2="-20" stroke-width="${sw}" />
                      <line class="elec-stroke" x1="-60" y1="20" x2="-36" y2="20" stroke-width="${sw}" />
                      <line class="elec-stroke" x1="36" y1="0" x2="60" y2="0" stroke-width="${sw}" />
                      <rect class="elec-bg" x="-36" y="-34" width="72" height="68" stroke-width="${sw}" />
                      ${uprightText(-24, -20, topSign, { fontSize: 15, weight: '400', roman: true }, ctx)}
                      ${uprightText(-24, 20, botSign, { fontSize: 15, weight: '400', roman: true }, ctx)}
                      ${hysteresis(8, 0, 1.05)}
                    `;
                }
                return `
                  <rect class="elec-hit" x="-60" y="-40" width="120" height="80" />
                  <line class="elec-stroke" x1="-60" y1="-20" x2="-38" y2="-20" stroke-width="${sw}" />
                  <line class="elec-stroke" x1="-60" y1="20" x2="-38" y2="20" stroke-width="${sw}" />
                  <line class="elec-stroke" x1="42" y1="0" x2="60" y2="0" stroke-width="${sw}" />
                  <polygon class="elec-bg" points="-38,-38 -38,38 42,0" stroke-width="${sw}" />
                  ${uprightText(-25, -20, topSign, { fontSize: 15, weight: '400', roman: true }, ctx)}
                  ${uprightText(-25, 20, botSign, { fontSize: 15, weight: '400', roman: true }, ctx)}
                  ${hysteresis(-1, 0, 0.95)}
                `;
            }

            const isInv = p.mode === 'inv';
            const outStart = isInv ? 30 : 22;
            const bubble = isInv ? `<circle class="elec-bg" cx="26" cy="0" r="4" stroke-width="${sw}" />` : '';
            if (p.style === 'iec') {
                return `
                  <rect class="elec-hit" x="-40" y="-28" width="80" height="56" />
                  <line class="elec-stroke" x1="-40" y1="0" x2="-22" y2="0" stroke-width="${sw}" />
                  <line class="elec-stroke" x1="${outStart}" y1="0" x2="40" y2="0" stroke-width="${sw}" />
                  <rect class="elec-bg" x="-22" y="-24" width="44" height="48" stroke-width="${sw}" />
                  ${hysteresis(0, 0, 0.95)}
                  ${bubble}
                `;
            }
            return `
              <rect class="elec-hit" x="-40" y="-28" width="80" height="56" />
              <line class="elec-stroke" x1="-40" y1="0" x2="-22" y2="0" stroke-width="${sw}" />
              <line class="elec-stroke" x1="${outStart}" y1="0" x2="40" y2="0" stroke-width="${sw}" />
              <polygon class="elec-bg" points="-22,-22 -22,22 22,0" stroke-width="${sw}" />
              ${hysteresis(-8, 0, 0.78)}
              ${bubble}
            `;
        }
    },

    {
        id: 'multiplieur',
        name: 'Multiplieur (×)',
        category: 'electronique',
        isDipole: false,
        defaultLabelPos: 'top',
        keywords: 'multiplieur produit modulation demodulation x postbac prepa',
        defaultProps: { style: 'cercle', label: '', labelPos: 'top', blankStudent: false },
        propSchema: [
            {
                key: 'style', label: 'Style', type: 'select', options: [
                    { value: 'cercle', label: 'Cercle (×)' },
                    { value: 'bloc', label: 'Rectangle (×)' }
                ]
            },
            { key: 'label', label: 'Nom (optionnel)', type: 'text', placeholder: 'k' },
            { key: 'blankStudent', label: 'À compléter (élève)', type: 'toggle' }
        ],
        getBBox: () => ({ x: -40, y: -28, width: 80, height: 56 }),
        getPins: () => [
            { id: 'in1', x: -40, y: -20, label: 'Entrée 1' },
            { id: 'in2', x: -40, y: 20, label: 'Entrée 2' },
            { id: 'out', x: 40, y: 0, label: 'Sortie' }
        ],
        render(p, uid, ctx = {}) {
            const sw = ctx.strokeWidth || 2;
            if (p.style === 'bloc') {
                return `
                  <rect class="elec-hit" x="-40" y="-28" width="80" height="56" />
                  <line class="elec-stroke" x1="-40" y1="-20" x2="-22" y2="-20" stroke-width="${sw}" />
                  <line class="elec-stroke" x1="-40" y1="20" x2="-22" y2="20" stroke-width="${sw}" />
                  <line class="elec-stroke" x1="22" y1="0" x2="40" y2="0" stroke-width="${sw}" />
                  <rect class="elec-bg" x="-22" y="-26" width="44" height="52" stroke-width="${sw}" />
                  <line class="elec-stroke" x1="-8" y1="-8" x2="8" y2="8" stroke-width="${sw}" />
                  <line class="elec-stroke" x1="-8" y1="8" x2="8" y2="-8" stroke-width="${sw}" />
                `;
            }
            return `
              <rect class="elec-hit" x="-40" y="-28" width="80" height="56" />
              <path class="elec-stroke" d="M -40,-20 L -20,-20 L -14,-14" stroke-width="${sw}" />
              <path class="elec-stroke" d="M -40,20 L -20,20 L -14,14" stroke-width="${sw}" />
              <line class="elec-stroke" x1="20" y1="0" x2="40" y2="0" stroke-width="${sw}" />
              <circle class="elec-bg" cx="0" cy="0" r="20" stroke-width="${sw}" />
              <line class="elec-stroke" x1="-8" y1="-8" x2="8" y2="8" stroke-width="${sw}" />
              <line class="elec-stroke" x1="-8" y1="8" x2="8" y2="-8" stroke-width="${sw}" />
            `;
        }
    },

    {
        id: 'sommateur',
        name: 'Sommateur / Comparateur (bloc)',
        category: 'electronique',
        isDipole: false,
        defaultLabelPos: 'top',
        keywords: 'sommateur comparateur asservissement boucle retroaction schema bloc prepa si',
        defaultProps: { layout: 'boucle', sign2: '−', showSigma: false, label: '', labelPos: 'top', blankStudent: false },
        propSchema: [
            {
                key: 'layout', label: 'Entrées', type: 'select', options: [
                    { value: 'boucle', label: 'Boucle d\'asservissement (gauche + bas)' },
                    { value: 'parallele', label: '2 entrées parallèles (gauche)' }
                ]
            },
            {
                key: 'sign2', label: 'Signe entrée 2', type: 'select', options: [
                    { value: '−', label: 'Soustracteur (−)' },
                    { value: '+', label: 'Additionneur (+)' }
                ]
            },
            { key: 'showSigma', label: 'Symbole Σ au centre', type: 'toggle' },
            { key: 'label', label: 'Nom (optionnel)', type: 'text', placeholder: '' },
            { key: 'blankStudent', label: 'À compléter (élève)', type: 'toggle' }
        ],
        getBBox: (p) => p?.layout === 'parallele'
            ? { x: -40, y: -26, width: 80, height: 52 }
            : { x: -40, y: -24, width: 80, height: 64 },
        getPins(p) {
            if (p.layout === 'parallele') {
                return [
                    { id: 'in1', x: -40, y: -20, label: 'Entrée 1 (+)' },
                    { id: 'in2', x: -40, y: 20, label: `Entrée 2 (${p.sign2 || '−'})` },
                    { id: 'out', x: 40, y: 0, label: 'Sortie' }
                ];
            }
            return [
                { id: 'in1', x: -40, y: 0, label: 'Consigne (+)' },
                { id: 'in2', x: 0, y: 40, label: `Retour (${p.sign2 || '−'})` },
                { id: 'out', x: 40, y: 0, label: 'Sortie' }
            ];
        },
        render(p, uid, ctx = {}) {
            const sw = ctx.strokeWidth || 2;
            const s2 = p.sign2 === '+' ? '+' : '−';
            const r = 18;
            if (p.layout === 'parallele') {
                const signs = p.showSigma ? `
                  ${uprightText(0, 0, 'Σ', { fontSize: 16, weight: '400', roman: true }, ctx)}
                  ${uprightText(-27, -28, '+', { fontSize: 12, weight: '400', roman: true }, ctx)}
                  ${uprightText(-27, 29, s2, { fontSize: 12, weight: '400', roman: true }, ctx)}
                ` : `
                  ${uprightText(-8, -7, '+', { fontSize: 12, weight: '400', roman: true }, ctx)}
                  ${uprightText(-8, 8, s2, { fontSize: 12, weight: '400', roman: true }, ctx)}
                `;
                return `
                  <rect class="elec-hit" x="-40" y="-26" width="80" height="52" />
                  <path class="elec-stroke" d="M -40,-20 L -20,-20 L -13,-13" stroke-width="${sw}" />
                  <path class="elec-stroke" d="M -40,20 L -20,20 L -13,13" stroke-width="${sw}" />
                  <line class="elec-stroke" x1="${r}" y1="0" x2="40" y2="0" stroke-width="${sw}" />
                  <circle class="elec-bg" cx="0" cy="0" r="${r}" stroke-width="${sw}" />
                  ${signs}
                `;
            }
            const signs = p.showSigma ? `
              ${uprightText(0, 0, 'Σ', { fontSize: 16, weight: '400', roman: true }, ctx)}
              ${uprightText(-25, -10, '+', { fontSize: 12, weight: '400', roman: true }, ctx)}
              ${uprightText(11, 27, s2, { fontSize: 12, weight: '400', roman: true }, ctx)}
            ` : `
              ${uprightText(-9, 0, '+', { fontSize: 12.5, weight: '400', roman: true }, ctx)}
              ${uprightText(0, 9.5, s2, { fontSize: 12.5, weight: '400', roman: true }, ctx)}
            `;
            return `
              <rect class="elec-hit" x="-40" y="-24" width="80" height="64" />
              <line class="elec-stroke" x1="-40" y1="0" x2="${-r}" y2="0" stroke-width="${sw}" />
              <line class="elec-stroke" x1="0" y1="${r}" x2="0" y2="40" stroke-width="${sw}" />
              <line class="elec-stroke" x1="${r}" y1="0" x2="40" y2="0" stroke-width="${sw}" />
              <circle class="elec-bg" cx="0" cy="0" r="${r}" stroke-width="${sw}" />
              ${signs}
            `;
        }
    },

    {
        id: 'quadripole',
        name: 'Quadripôle / Bloc',
        category: 'electronique',
        isDipole: false,
        defaultLabelPos: 'none',
        keywords: 'quadripole filtre bloc transfert h boite noire postbac',
        defaultProps: { innerText: 'Filtre', label: '', labelPos: 'none', blankStudent: false },
        propSchema: [
            { key: 'innerText', label: 'Texte dans le bloc', type: 'text', placeholder: 'Filtre, H(jω), Régulateur…' },
            { key: 'label', label: 'Étiquette externe', type: 'text', placeholder: '' },
            { key: 'blankStudent', label: 'À compléter (élève)', type: 'toggle' }
        ],
        getBBox: () => ({ x: -60, y: -32, width: 120, height: 64 }),
        getPins: () => [
            { id: 'in1', x: -60, y: -20, label: 'Entrée 1' },
            { id: 'in2', x: -60, y: 20, label: 'Entrée 2' },
            { id: 'out1', x: 60, y: -20, label: 'Sortie 1' },
            { id: 'out2', x: 60, y: 20, label: 'Sortie 2' }
        ],
        render(p, uid, ctx = {}) {
            const sw = ctx.strokeWidth || 2;
            const txt = String(p.innerText || '');
            return `
              <rect class="elec-hit" x="-60" y="-32" width="120" height="64" />
              <line class="elec-stroke" x1="-60" y1="-20" x2="-40" y2="-20" stroke-width="${sw}" />
              <line class="elec-stroke" x1="-60" y1="20" x2="-40" y2="20" stroke-width="${sw}" />
              <line class="elec-stroke" x1="40" y1="-20" x2="60" y2="-20" stroke-width="${sw}" />
              <line class="elec-stroke" x1="40" y1="20" x2="60" y2="20" stroke-width="${sw}" />
              <rect class="elec-bg" x="-40" y="-30" width="80" height="60" rx="2" stroke-width="${sw}" />
              ${txt ? uprightText(0, 0, txt, { fontSize: txt.length > 7 ? 12 : 14, weight: '400' }, ctx) : ''}
            `;
        }
    },

    {
        id: 'porte-logique',
        name: 'Porte logique',
        category: 'electronique',
        isDipole: false,
        defaultLabelPos: 'top',
        keywords: 'porte logique et ou non nand nor xor numerique sti2d postbac',
        defaultProps: { gate: 'AND', norm: 'iec', label: '', labelPos: 'top', blankStudent: false },
        propSchema: [
            {
                key: 'gate', label: 'Fonction logique', type: 'select', options: [
                    { value: 'AND', label: 'ET (AND)' },
                    { value: 'OR', label: 'OU (OR)' },
                    { value: 'NOT', label: 'NON (NOT)' },
                    { value: 'NAND', label: 'NON-ET (NAND)' },
                    { value: 'NOR', label: 'NON-OU (NOR)' },
                    { value: 'XOR', label: 'OU exclusif (XOR)' }
                ]
            },
            {
                key: 'norm', label: 'Norme', type: 'select', options: [
                    { value: 'iec', label: 'Européenne (CEI)' },
                    { value: 'ansi', label: 'Américaine (ANSI)' }
                ]
            },
            { key: 'label', label: 'Nom (optionnel)', type: 'text', placeholder: '' },
            { key: 'blankStudent', label: 'À compléter (élève)', type: 'toggle' }
        ],
        getBBox: () => ({ x: -40, y: -28, width: 80, height: 56 }),
        getPins(p) {
            if (p.gate === 'NOT') {
                return [
                    { id: 'in', x: -40, y: 0, label: 'Entrée' },
                    { id: 'out', x: 40, y: 0, label: 'Sortie' }
                ];
            }
            return [
                { id: 'in1', x: -40, y: -20, label: 'Entrée 1' },
                { id: 'in2', x: -40, y: 20, label: 'Entrée 2' },
                { id: 'out', x: 40, y: 0, label: 'Sortie' }
            ];
        },
        render(p, uid, ctx = {}) {
            const sw = ctx.strokeWidth || 2;
            const g = p.gate || 'AND';
            const isNot = g === 'NOT';
            const hasBubble = g === 'NOT' || g === 'NAND' || g === 'NOR';
            const inLeads = isNot
                ? `<line class="elec-stroke" x1="-40" y1="0" x2="-22" y2="0" stroke-width="${sw}" />`
                : `<line class="elec-stroke" x1="-40" y1="-20" x2="-22" y2="-20" stroke-width="${sw}" />
                   <line class="elec-stroke" x1="-40" y1="20" x2="-22" y2="20" stroke-width="${sw}" />`;
            const outStart = hasBubble ? 30 : 22;
            const outLead = `<line class="elec-stroke" x1="${outStart}" y1="0" x2="40" y2="0" stroke-width="${sw}" />`;
            const bubble = hasBubble ? `<circle class="elec-bg" cx="26" cy="0" r="4" stroke-width="${sw}" />` : '';

            if (p.norm === 'ansi') {
                let body = '';
                if (g === 'NOT') {
                    body = `<polygon class="elec-bg" points="-22,-20 -22,20 22,0" stroke-width="${sw}" />`;
                } else if (g === 'AND' || g === 'NAND') {
                    body = `<path class="elec-bg" d="M -22,-24 L -2,-24 A 24,24 0 0,1 -2,24 L -22,24 Z" stroke-width="${sw}" />`;
                } else if (g === 'OR' || g === 'NOR') {
                    body = `<path class="elec-bg" d="M -24,-24 Q -14,0 -24,24 L -6,24 Q 14,24 22,0 Q 14,-24 -6,-24 Z" stroke-width="${sw}" />`;
                } else {
                    // XOR
                    body = `
                      <path class="elec-stroke" d="M -28,-24 Q -18,0 -28,24" stroke-width="${sw}" />
                      <path class="elec-bg" d="M -22,-24 Q -12,0 -22,24 L -6,24 Q 14,24 22,0 Q 14,-24 -6,-24 Z" stroke-width="${sw}" />
                    `;
                }
                return `
                  <rect class="elec-hit" x="-40" y="-28" width="80" height="56" />
                  ${inLeads}${outLead}${body}${bubble}
                `;
            }

            // Norme européenne CEI
            const iecSymbol = { AND: '&', NAND: '&', OR: '≥1', NOR: '≥1', XOR: '=1', NOT: '1' }[g] || '&';
            return `
              <rect class="elec-hit" x="-40" y="-28" width="80" height="56" />
              ${inLeads}${outLead}
              <rect class="elec-bg" x="-22" y="-26" width="44" height="52" stroke-width="${sw}" />
              ${uprightText(0, 0, iecSymbol, { fontSize: 16, weight: '400', roman: true }, ctx)}
              ${bubble}
            `;
        }
    },

    {
        id: 'bascule',
        name: 'Bascule (D, JK, RS, T)',
        category: 'electronique',
        isDipole: false,
        defaultLabelPos: 'top',
        keywords: 'bascule flip flop d jk rs t horloge clk numerique sequentiel sti2d postbac',
        defaultProps: { kind: 'D', fallingEdge: false, showSetReset: false, label: '', labelPos: 'top', blankStudent: false },
        propSchema: [
            {
                key: 'kind', label: 'Type de bascule', type: 'select', options: [
                    { value: 'D', label: 'Bascule D' },
                    { value: 'JK', label: 'Bascule JK' },
                    { value: 'RS', label: 'Bascule RS' },
                    { value: 'T', label: 'Bascule T' }
                ]
            },
            { key: 'fallingEdge', label: 'Front descendant (bulle CLK)', type: 'toggle', showIf: p => p.kind !== 'RS' },
            { key: 'showSetReset', label: 'Entrées asynchrones S / R', type: 'toggle', showIf: p => p.kind !== 'RS' },
            { key: 'label', label: 'Nom (optionnel)', type: 'text', placeholder: 'B_1' },
            { key: 'blankStudent', label: 'À compléter (élève)', type: 'toggle' }
        ],
        getBBox: (p) => {
            const hasAsyncSR = Boolean(p?.showSetReset && (p?.kind || 'D') !== 'RS');
            return {
                x: -60,
                y: hasAsyncSR ? -60 : -38,
                width: 120,
                height: hasAsyncSR ? 120 : 76
            };
        },
        getPins(p) {
            const kind = p.kind || 'D';
            const hasAsyncSR = Boolean(p.showSetReset && kind !== 'RS');
            const pins = [];
            if (kind === 'JK') {
                pins.push(
                    { id: 'J', x: -60, y: -20, label: 'Entrée J' },
                    { id: 'clk', x: -60, y: 0, label: 'Horloge (CLK)' },
                    { id: 'K', x: -60, y: 20, label: 'Entrée K' }
                );
            } else if (kind === 'RS') {
                pins.push(
                    { id: 'S', x: -60, y: -20, label: 'Set (S)' },
                    { id: 'R', x: -60, y: 20, label: 'Reset (R)' }
                );
            } else {
                pins.push(
                    { id: kind, x: -60, y: -20, label: `Entrée ${kind}` },
                    { id: 'clk', x: -60, y: 20, label: 'Horloge (CLK)' }
                );
            }
            pins.push(
                { id: 'Q', x: 60, y: -20, label: 'Sortie Q' },
                { id: 'Qn', x: 60, y: 20, label: 'Sortie Q̄' }
            );
            if (hasAsyncSR) {
                pins.push(
                    { id: 'set', x: 0, y: -60, label: 'Set asynchrone (S)' },
                    { id: 'reset', x: 0, y: 60, label: 'Reset asynchrone (R)' }
                );
            }
            return pins;
        },
        render(p, uid, ctx = {}) {
            const sw = ctx.strokeWidth || 2;
            const kind = p.kind || 'D';
            const hasClk = kind !== 'RS';
            const hasAsyncSR = Boolean(p.showSetReset && kind !== 'RS');
            const rot = Number(ctx.rotation) || 0;
            const fx = ctx.flipX ? -1 : 1;
            const fy = ctx.flipY ? -1 : 1;
            const ff = getFontFamily(ctx.fontStyle || 'sans');
            const col = ctx.strokeColor || '#0f172a';
            const clkY = kind === 'JK' ? 0 : 20;
            const clkEnd = p.fallingEdge ? -48 : -40;
            const clkSvg = hasClk ? `
              <line class="elec-stroke" x1="-60" y1="${clkY}" x2="${clkEnd}" y2="${clkY}" stroke-width="${sw}" />
              ${p.fallingEdge ? `<circle class="elec-bg" cx="-44" cy="${clkY}" r="4" stroke-width="${sw}" />` : ''}
              <path class="elec-stroke" d="M -40,${clkY - 5.5} L -31,${clkY} L -40,${clkY + 5.5}" stroke-width="${(sw * 0.85).toFixed(2)}" />
            ` : '';
            let leftSvg = '';
            if (kind === 'JK') {
                leftSvg = `
                  <line class="elec-stroke" x1="-60" y1="-20" x2="-40" y2="-20" stroke-width="${sw}" />
                  <line class="elec-stroke" x1="-60" y1="20" x2="-40" y2="20" stroke-width="${sw}" />
                  ${uprightText(-29, -20, 'J', { fontSize: 13, weight: '400', roman: true }, ctx)}
                  ${uprightText(-29, 20, 'K', { fontSize: 13, weight: '400', roman: true }, ctx)}
                `;
            } else if (kind === 'RS') {
                leftSvg = `
                  <line class="elec-stroke" x1="-60" y1="-20" x2="-40" y2="-20" stroke-width="${sw}" />
                  <line class="elec-stroke" x1="-60" y1="20" x2="-40" y2="20" stroke-width="${sw}" />
                  ${uprightText(-29, -20, 'S', { fontSize: 13, weight: '400', roman: true }, ctx)}
                  ${uprightText(-29, 20, 'R', { fontSize: 13, weight: '400', roman: true }, ctx)}
                `;
            } else {
                leftSvg = `
                  <line class="elec-stroke" x1="-60" y1="-20" x2="-40" y2="-20" stroke-width="${sw}" />
                  ${uprightText(-29, -20, kind, { fontSize: 13, weight: '400', roman: true }, ctx)}
                `;
            }
            const srSvg = hasAsyncSR ? `
              <line class="elec-stroke" x1="0" y1="-60" x2="0" y2="-36" stroke-width="${sw}" />
              <line class="elec-stroke" x1="0" y1="36" x2="0" y2="60" stroke-width="${sw}" />
              ${uprightText(0, -25, 'S', { fontSize: 11.5, weight: '400', roman: true }, ctx)}
              ${uprightText(0, 25, 'R', { fontSize: 11.5, weight: '400', roman: true }, ctx)}
            ` : '';
            const qBarSvg = `<g transform="translate(28.0, 20.0) scale(${fx}, ${fy}) rotate(${(-rot).toFixed(1)})">
              <text class="elec-text" x="0" y="4.6" text-anchor="middle" font-family="${ff}" font-size="13" font-weight="400" fill="${escXml(col)}" stroke="none">Q</text>
              <line class="elec-stroke" x1="-4.5" y1="-6.8" x2="4.5" y2="-6.8" stroke-width="${Math.max(1.1, sw * 0.55).toFixed(2)}" />
            </g>`;
            return `
              <rect class="elec-hit" x="-60" y="${hasAsyncSR ? -60 : -38}" width="120" height="${hasAsyncSR ? 120 : 76}" />
              <rect class="elec-bg" x="-40" y="-36" width="80" height="72" rx="2" stroke-width="${sw}" />
              ${leftSvg}
              ${clkSvg}
              <line class="elec-stroke" x1="40" y1="-20" x2="60" y2="-20" stroke-width="${sw}" />
              <line class="elec-stroke" x1="48" y1="20" x2="60" y2="20" stroke-width="${sw}" />
              <circle class="elec-bg" cx="44" cy="20" r="4" stroke-width="${sw}" />
              ${uprightText(28, -20, 'Q', { fontSize: 13, weight: '400', roman: true }, ctx)}
              ${qBarSvg}
              ${srSvg}
            `;
        }
    },

    {
        id: 'convertisseur-can-cna',
        name: 'Convertisseur CAN / CNA',
        category: 'electronique',
        isDipole: false,
        defaultLabelPos: 'top',
        keywords: 'convertisseur can cna adc dac analogique numerique echantillonnage sti2d postbac',
        defaultProps: { kind: 'CAN', notation: 'AN', showClock: false, label: '', labelPos: 'top', blankStudent: false },
        propSchema: [
            {
                key: 'kind', label: 'Sens de conversion', type: 'select', options: [
                    { value: 'CAN', label: 'CAN (Analogique → Numérique)' },
                    { value: 'CNA', label: 'CNA (Numérique → Analogique)' }
                ]
            },
            {
                key: 'notation', label: 'Notation interne', type: 'select', options: [
                    { value: 'AN', label: 'Lettres (A / N)' },
                    { value: 'sym', label: 'Symboles (~ / #)' }
                ]
            },
            { key: 'showClock', label: 'Entrée horloge (CLK)', type: 'toggle' },
            { key: 'label', label: 'Nom (optionnel)', type: 'text', placeholder: 'CAN' },
            { key: 'blankStudent', label: 'À compléter (élève)', type: 'toggle' }
        ],
        getBBox: (p) => ({
            x: -60,
            y: -28,
            width: 120,
            height: p?.showClock ? 68 : 56
        }),
        getPins(p) {
            const pins = [
                { id: 'in', x: -60, y: 0, label: p.kind === 'CNA' ? 'Entrée numérique' : 'Entrée analogique' },
                { id: 'out', x: 60, y: 0, label: p.kind === 'CNA' ? 'Sortie analogique' : 'Sortie numérique' }
            ];
            if (p.showClock) {
                pins.push({ id: 'clk', x: 0, y: 40, label: 'Horloge (CLK)' });
            }
            return pins;
        },
        render(p, uid, ctx = {}) {
            const sw = ctx.strokeWidth || 2;
            const isCna = p.kind === 'CNA';
            const useSym = p.notation === 'sym';
            const leftSym = isCna ? (useSym ? '#' : 'N') : (useSym ? '~' : 'A');
            const rightSym = isCna ? (useSym ? '~' : 'A') : (useSym ? '#' : 'N');
            const clkSvg = p.showClock ? `
              <line class="elec-stroke" x1="0" y1="26" x2="0" y2="40" stroke-width="${sw}" />
              <path class="elec-stroke" d="M -5,26 L 0,19 L 5,26" stroke-width="${(sw * 0.85).toFixed(2)}" />
            ` : '';
            return `
              <rect class="elec-hit" x="-60" y="-28" width="120" height="${p.showClock ? 68 : 56}" />
              <line class="elec-stroke" x1="-60" y1="0" x2="-40" y2="0" stroke-width="${sw}" />
              <line class="elec-stroke" x1="40" y1="0" x2="60" y2="0" stroke-width="${sw}" />
              <rect class="elec-bg" x="-40" y="-26" width="80" height="52" rx="2" stroke-width="${sw}" />
              <line class="elec-stroke" x1="-40" y1="26" x2="40" y2="-26" stroke-width="${(sw * 0.85).toFixed(2)}" />
              ${uprightText(-18, -10, leftSym, { fontSize: 15, weight: '400', roman: true }, ctx)}
              ${uprightText(18, 10, rightSym, { fontSize: 15, weight: '400', roman: true }, ctx)}
              ${clkSvg}
            `;
        }
    }
];

const CATALOG_MAP = new Map(CATALOG.map(c => [c.id, c]));

export function getCatalogItem(id) {
    return CATALOG_MAP.get(id) || null;
}
