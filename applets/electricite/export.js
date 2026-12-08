// Moteur de rendu SVG vectoriel autonome et exports (SVG, PNG HD, JPEG, Impression/PDF, Mode élève)

import {
    getCatalogItem,
    SVG_CIRCUIT_STYLES,
    computeComponentLabelLayout,
    computeAttachedVoltageLayout,
    renderAttachedVoltageSVG,
    renderComponentLabelSVG,
    renderStudentBlankBox
} from './catalog.js';
import {
    localToWorld,
    computeAutoJunctions,
    computeWireCrossings,
    buildWirePathD,
    computeSmartLabelPlacement
} from './geometry.js';
import {
    escXml,
    getFontFamily,
    renderMathLineTspans,
    estimateMathLineWidth
} from './typography.js';
import {
    renderSVGToImageBlob,
    buildPrintDocumentHTMLFromSVG,
    buildImagePreviewHTMLFromSVG
} from '../../common/diagram/utils.js';

/**
 * Résout la palette de couleurs et conventions actives d'après `scene.settings`.
 */
export function resolveThemeContext(scene, extra = {}) {
    const s = scene?.settings || {};
    const isBW = s.theme === 'bw';
    return {
        strokeColor: '#0f172a',
        wireColor: '#0f172a',
        voltageColor: isBW ? '#0f172a' : '#2563eb',
        currentColor: isBW ? '#0f172a' : '#dc2626',
        electronColor: isBW ? '#475569' : '#0284c7',
        loopColor: isBW ? '#334155' : '#15803d',
        labelColor: '#0f172a',
        strokeWidth: Number(s.strokeWidth) || 2,
        fontStyle: s.fontStyle || 'sans',
        fontSize: Math.max(10, Math.min(32, Number(s.fontSize) || 18)),
        resistorStyle: s.resistorStyle || 'iec',
        inductorStyle: s.inductorStyle || 'loops',
        aliStyle: s.aliStyle || 'triangle',
        wireCrossings: s.wireCrossings || 'none',
        blankLabels: Boolean(extra.blankLabels)
    };
}

/**
 * Rendu SVG complet d'un composant (symbole + flèche de tension attachée + étiquette).
 */
export function renderComponentSVG(comp, scene, options = {}) {
    const def = getCatalogItem(comp.type);
    if (!def) return '';
    const theme = resolveThemeContext(scene, options);
    const strokeCol = comp.color || theme.strokeColor;
    const renderCtx = {
        ...theme,
        strokeColor: strokeCol,
        rotation: comp.rotation ?? 0,
        flipX: Boolean(comp.flipX),
        flipY: Boolean(comp.flipY)
    };
    const scale = comp.scale ?? 1;
    const fx = comp.flipX ? -scale : scale;
    const fy = comp.flipY ? -scale : scale;
    const transform = `translate(${comp.x}, ${comp.y}) rotate(${comp.rotation ?? 0}) scale(${fx}, ${fy})`;

    const isStudentBlank = Boolean(options.blankLabels && comp.props?.blankStudent);
    const bodySvg = isStudentBlank
        ? renderStudentBlankBox(comp, def, renderCtx)
        : def.render(comp.props || {}, comp.id, renderCtx);
    const voltageSvg = renderAttachedVoltageSVG(comp, def, renderCtx);
    const labelSvg = renderComponentLabelSVG(comp, def, renderCtx);

    return `
      <g transform="${transform}" stroke="${escXml(strokeCol)}" color="${escXml(strokeCol)}">
        ${bodySvg}
        ${voltageSvg}
      </g>
      ${labelSvg}
    `;
}

/**
 * Calcule la géométrie et le placement d'une flèche d'intensité / électrons sur un fil.
 */
function computeWireCurrentArrowLayout(wire, theme, options = {}) {
    const ca = wire.currentArrow;
    if (!ca || !ca.enabled) return null;
    const dx = wire.x2 - wire.x1;
    const dy = wire.y2 - wire.y1;
    const len = Math.hypot(dx, dy);
    if (len < 12) return null;

    const t = Math.max(0.15, Math.min(0.85, Number(ca.pos ?? 0.5)));
    const mx = wire.x1 + dx * t;
    const my = wire.y1 + dy * t;
    const baseAngle = (Math.atan2(dy, dx) * 180) / Math.PI;
    const dirAngle = ca.reverse ? baseAngle + 180 : baseAngle;
    const isElectron = Boolean(ca.electronMode);
    const arrowCol = ca.color || (isElectron ? theme.electronColor : theme.currentColor);

    // Vecteur normal unitaire pour décaler le texte proprement du fil
    const rad = (baseAngle * Math.PI) / 180;
    let nx = -Math.sin(rad);
    let ny = Math.cos(rad);
    // Normaliser le "haut" pour que side='top' soit toujours vers le haut ou la gauche
    if (ny > 0.01 || (Math.abs(ny) <= 0.01 && nx > 0)) {
        nx = -nx;
        ny = -ny;
    }
    const fs = theme.fontSize;
    const sideMult = ca.side === 'bottom' ? -1 : 1;
    const ox = nx * sideMult;
    const oy = ny * sideMult;
    const placement = computeSmartLabelPlacement(ox, oy, fs, { sideGap: 10, vertGap: 8 });
    const lx = mx + ox * placement.dist;
    const ly = my + oy * placement.dist;
    const rawLabel = options.blankLabels ? '……' : String(ca.label ?? (isElectron ? 'e^-' : 'I')).trim();

    return { mx, my, dirAngle, isElectron, arrowCol, fs, anchor: placement.anchor, lx, ly, rawLabel };
}

/**
 * Rendu SVG d'un segment de fil électrique (+ flèche d'intensité / sens électrons optionnelle).
 */
export function renderWireSVG(wire, scene, crossings = [], options = {}) {
    const theme = resolveThemeContext(scene, options);
    const col = wire.color || theme.wireColor;
    const sw = Number(wire.width) > 0 ? Number(wire.width) : theme.strokeWidth;
    const dash = wire.dashed ? ' stroke-dasharray="6 5"' : '';
    const d = buildWirePathD(wire, crossings);

    let arrowSvg = '';
    const arrow = computeWireCurrentArrowLayout(wire, theme, options);
    if (arrow) {
        const { mx, my, dirAngle, isElectron, arrowCol, fs, anchor, lx, ly, rawLabel } = arrow;
        const arrowShape = isElectron
            ? `<g transform="translate(${mx.toFixed(1)}, ${my.toFixed(1)}) rotate(${dirAngle.toFixed(1)})">
                 <path d="M -6,-5 L 4,0 L -6,5" fill="none" stroke="${escXml(arrowCol)}" stroke-width="${Math.max(1.8, sw).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round" />
               </g>`
            : `<g transform="translate(${mx.toFixed(1)}, ${my.toFixed(1)}) rotate(${dirAngle.toFixed(1)})">
                 <polygon points="7,0 -5,-5 -2.2,0 -5,5" fill="${escXml(arrowCol)}" />
               </g>`;

        const labelSvg = rawLabel
            ? `<text class="elec-text" x="${lx.toFixed(1)}" y="${(ly + fs * 0.35).toFixed(1)}" text-anchor="${anchor}" font-family="${getFontFamily(theme.fontStyle)}" font-size="${fs}" font-weight="400" fill="${escXml(arrowCol)}" stroke="none">${renderMathLineTspans(rawLabel, fs, { fontStyle: theme.fontStyle })}</text>`
            : '';

        arrowSvg = `${arrowShape}${labelSvg}`;
    }

    return `
      <path d="${d}" fill="none" stroke="${escXml(col)}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"${dash} />
      ${arrowSvg}
    `;
}

/**
 * Calcule la géométrie d'une flèche de tension libre (droite ou légèrement courbée).
 */
export function computeVoltageArrowGeometry(v, fontSize = 18) {
    const x1 = Number(v.x1) || 0;
    const y1 = Number(v.y1) || 0;
    const x2 = Number(v.x2) || 0;
    const y2 = Number(v.y2) || 0;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    const curve = Number(v.curve) || 0;

    // Raccourcir légèrement aux extrémités pour ne pas écraser les fils/bornes
    const trim = Math.min(6, len * 0.12);
    const sx = x1 + ux * trim;
    const sy = y1 + uy * trim;
    const ex = x2 - ux * trim;
    const ey = y2 - uy * trim;

    const midBaseX = (sx + ex) / 2;
    const midBaseY = (sy + ey) / 2;
    const cx = midBaseX + nx * curve;
    const cy = midBaseY + ny * curve;

    // Point milieu réel sur la quadratique (t = 0.5)
    const mx = 0.25 * sx + 0.5 * cx + 0.25 * ex;
    const my = 0.25 * sy + 0.5 * cy + 0.25 * ey;

    // Tangente à la pointe (t = 1)
    const tx = ex - cx;
    const ty = ey - cy;
    const tipAngle = (Math.atan2(ty, tx) * 180) / Math.PI;

    const sideMult = v.labelSide === 'left' ? -1 : 1;
    const ox = nx * sideMult;
    const oy = ny * sideMult;
    const placement = computeSmartLabelPlacement(ox, oy, fontSize, { sideGap: 9, vertGap: 7 });
    const lx = mx + ox * placement.dist;
    const ly = my + oy * placement.dist;

    const d = Math.abs(curve) < 0.5
        ? `M ${sx.toFixed(1)},${sy.toFixed(1)} L ${ex.toFixed(1)},${ey.toFixed(1)}`
        : `M ${sx.toFixed(1)},${sy.toFixed(1)} Q ${cx.toFixed(1)},${cy.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}`;

    return { sx, sy, ex, ey, cx, cy, mx, my, lx, ly, labelAnchor: placement.anchor, tipAngle, d };
}

/**
 * Rendu SVG d'une flèche de tension libre entre deux points (ex: u_e(t), u_s(t), U_AB).
 */
export function renderVoltageArrowSVG(v, scene, options = {}) {
    const theme = resolveThemeContext(scene, options);
    const col = v.color || theme.voltageColor;
    const sw = Math.max(1.5, theme.strokeWidth * 0.85);
    const fs = theme.fontSize;
    const g = computeVoltageArrowGeometry(v, fs);
    const labelText = options.blankLabels ? '……' : String(v.label ?? '').trim();

    const head = `
      <g transform="translate(${g.ex.toFixed(1)}, ${g.ey.toFixed(1)}) rotate(${g.tipAngle.toFixed(1)})">
        <path d="M -8.5,-4 L 0,0 L -8.5,4" fill="none" stroke="${escXml(col)}" stroke-width="${sw.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round" />
      </g>
    `;

    const labelSvg = labelText
        ? `<text class="elec-text" x="${g.lx.toFixed(1)}" y="${(g.ly + fs * 0.35).toFixed(1)}" text-anchor="${g.labelAnchor}" font-family="${getFontFamily(theme.fontStyle)}" font-size="${fs}" font-weight="400" fill="${escXml(col)}" stroke="none">${renderMathLineTspans(labelText, fs, { fontStyle: theme.fontStyle })}</text>`
        : '';

    return `
      <path d="${g.d}" fill="none" stroke="${escXml(col)}" stroke-width="${sw.toFixed(2)}" stroke-linecap="round" />
      ${head}
      ${labelSvg}
    `;
}

/**
 * Rendu SVG d'une flèche de maille (loi des mailles).
 */
export function renderLoopArrowSVG(loop, scene, options = {}) {
    const theme = resolveThemeContext(scene, options);
    const col = loop.color || theme.loopColor;
    const r = Math.max(12, Number(loop.radius) || 22);
    const sw = Math.max(1.4, theme.strokeWidth * 0.8);
    const cw = loop.clockwise !== false;

    // Arc de ~280° (laisse une ouverture nette de 80° à gauche/haut)
    const startAngle = cw ? -130 : -50;
    const endAngle = cw ? 140 : -320;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const x1 = loop.x + r * Math.cos(toRad(startAngle));
    const y1 = loop.y + r * Math.sin(toRad(startAngle));
    const x2 = loop.x + r * Math.cos(toRad(endAngle));
    const y2 = loop.y + r * Math.sin(toRad(endAngle));
    const sweep = cw ? 1 : 0;
    const tangentDeg = cw ? endAngle + 90 : endAngle - 90;

    const lbl = options.blankLabels ? '' : String(loop.label ?? '').trim();
    const lFs = Math.max(12, theme.fontSize - 1.5);
    const lblSvg = lbl
        ? `<text class="elec-text" x="${loop.x.toFixed(1)}" y="${(loop.y + lFs * 0.35).toFixed(1)}" text-anchor="middle" font-family="${getFontFamily(theme.fontStyle)}" font-size="${lFs}" font-weight="400" fill="${escXml(col)}" stroke="none">${renderMathLineTspans(lbl, lFs, { fontStyle: theme.fontStyle })}</text>`
        : '';

    return `
      <path d="M ${x1.toFixed(1)},${y1.toFixed(1)} A ${r},${r} 0 1,${sweep} ${x2.toFixed(1)},${y2.toFixed(1)}" fill="none" stroke="${escXml(col)}" stroke-width="${sw.toFixed(2)}" stroke-linecap="round" />
      <g transform="translate(${x2.toFixed(1)}, ${y2.toFixed(1)}) rotate(${tangentDeg.toFixed(1)})">
        <path d="M -7,-3.5 L 0,0 L -7,3.5" fill="none" stroke="${escXml(col)}" stroke-width="${sw.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round" />
      </g>
      ${lblSvg}
    `;
}

/**
 * Métriques d'une légende libre.
 */
export function getLabelMetrics(lbl, options = {}) {
    const fs = Number(lbl.fontSize) || 16;
    const raw = options.blankLabels ? '…………' : String(lbl.text || '');
    const lines = raw.split('\n');
    const lineHeight = fs * 1.25;
    const textW = Math.max(24, ...lines.map(l => estimateMathLineWidth(l, fs, Boolean(lbl.bold))));
    const textH = (lines.length - 1) * lineHeight + fs;
    const align = lbl.align === 'center' || lbl.align === 'right' ? lbl.align : 'left';
    const hasBox = Boolean(lbl.bgEnabled || lbl.borderEnabled);
    const padX = hasBox ? 8 : 0;
    const padY = hasBox ? 5 : 0;

    let textLeft = lbl.x;
    if (align === 'center') textLeft = lbl.x - textW / 2;
    else if (align === 'right') textLeft = lbl.x - textW;
    const textTop = lbl.y - fs * 0.85;

    return {
        fs,
        lines,
        lineHeight,
        align,
        textAnchor: align === 'center' ? 'middle' : (align === 'right' ? 'end' : 'start'),
        boxX: textLeft - padX,
        boxY: textTop - padY,
        boxW: textW + padX * 2,
        boxH: textH + padY * 2,
        hasBox
    };
}

export function getLabelLeaderAnchor(lbl, options = {}) {
    const m = getLabelMetrics(lbl, options);
    const gap = m.hasBox ? 0 : 6;
    const midY = m.boxY + m.boxH / 2;
    if (lbl.targetX < m.boxX) return { startX: m.boxX - gap, startY: midY, metrics: m };
    if (lbl.targetX > m.boxX + m.boxW) return { startX: m.boxX + m.boxW + gap, startY: midY, metrics: m };
    if (lbl.targetY < midY) return { startX: m.boxX + m.boxW / 2, startY: m.boxY - (m.hasBox ? 0 : 4), metrics: m };
    return { startX: m.boxX + m.boxW / 2, startY: m.boxY + m.boxH + (m.hasBox ? 0 : 4), metrics: m };
}

export function renderLabelSVG(lbl, scene, options = {}) {
    const theme = resolveThemeContext(scene, options);
    const anchor = getLabelLeaderAnchor(lbl, options);
    const m = anchor.metrics;
    const col = lbl.color || theme.labelColor;
    const fontFamily = getFontFamily(theme.fontStyle);

    let leaderSvg = '';
    if (lbl.showLeader) {
        const dx = lbl.targetX - anchor.startX;
        const dy = lbl.targetY - anchor.startY;
        const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
        leaderSvg = `
          <line x1="${anchor.startX.toFixed(1)}" y1="${anchor.startY.toFixed(1)}" x2="${lbl.targetX.toFixed(1)}" y2="${lbl.targetY.toFixed(1)}" stroke="${escXml(col)}" stroke-width="1.5" stroke-linecap="round" />
          ${lbl.arrowHead !== false ? `<g transform="translate(${lbl.targetX.toFixed(1)}, ${lbl.targetY.toFixed(1)}) rotate(${angle.toFixed(1)})">
            <polygon points="0,0 -8,-3.5 -6,0 -8,3.5" fill="${escXml(col)}" />
          </g>` : ''}
        `;
    }

    const boxSvg = m.hasBox
        ? `<rect x="${m.boxX.toFixed(1)}" y="${m.boxY.toFixed(1)}" width="${m.boxW.toFixed(1)}" height="${m.boxH.toFixed(1)}" rx="4" fill="${lbl.bgEnabled ? escXml(lbl.bgColor || '#ffffff') : 'none'}" stroke="${lbl.borderEnabled ? escXml(col) : 'none'}" stroke-width="1.2" />`
        : '';

    const textLines = m.lines.map((line, i) => {
        const y = lbl.y + i * m.lineHeight;
        const inner = options.blankLabels
            ? escXml(line)
            : renderMathLineTspans(line, m.fs, { fontStyle: theme.fontStyle, forceNormalStyle: Boolean(lbl.italic) });
        return `<text class="elec-text" x="${lbl.x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${m.textAnchor}" font-family="${fontFamily}" font-size="${m.fs}" font-weight="${lbl.bold ? '600' : '400'}" font-style="${lbl.italic ? 'italic' : 'normal'}" fill="${escXml(col)}" stroke="none">${inner}</text>`;
    }).join('');

    const hitRect = options.interactive
        ? `<rect x="${(m.boxX - 4).toFixed(1)}" y="${(m.boxY - 4).toFixed(1)}" width="${(m.boxW + 8).toFixed(1)}" height="${(m.boxH + 8).toFixed(1)}" fill="transparent" />`
        : '';

    return `${leaderSvg}${boxSvg}${hitRect}${textLines}`;
}

/**
 * Calcule la boîte englobante globale d'une scène électrique.
 */
export function computeSceneBounds(scene, padding = 36, options = {}) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const expand = (x, y) => {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
    };

    const theme = resolveThemeContext(scene, options);
    const expandAnchoredText = (x, baselineY, text, fontSize, anchor, extraMargin = 6) => {
        if (!text) return;
        const w = estimateMathLineWidth(text, fontSize, false) + extraMargin;
        const leftExt = anchor === 'end' ? w : (anchor === 'middle' ? w / 2 : 0);
        const rightExt = anchor === 'start' ? w : (anchor === 'middle' ? w / 2 : 0);
        expand(x - leftExt, baselineY - fontSize * 0.9);
        expand(x + rightExt, baselineY + fontSize * 0.42);
    };

    for (const comp of scene.components || []) {
        const def = getCatalogItem(comp.type);
        if (!def) continue;
        const bb = def.getBBox(comp.props || {}, comp.rotation ?? 0);
        const bodyPad = 10;
        const corners = [
            localToWorld(comp, bb.x - bodyPad, bb.y - bodyPad),
            localToWorld(comp, bb.x + bb.width + bodyPad, bb.y - bodyPad),
            localToWorld(comp, bb.x - bodyPad, bb.y + bb.height + bodyPad),
            localToWorld(comp, bb.x + bb.width + bodyPad, bb.y + bb.height + bodyPad)
        ];
        for (const c of corners) expand(c.x, c.y);

        const scale = comp.scale ?? 1;
        const labelLayout = computeComponentLabelLayout(comp, def, theme);
        if (labelLayout) {
            const wx = comp.x + labelLayout.dx * scale;
            for (let i = 0; i < labelLayout.lines.length; i++) {
                const wy = comp.y + labelLayout.yOffsets[i] * scale;
                expandAnchoredText(wx, wy, labelLayout.lines[i], labelLayout.sizes[i], labelLayout.anchor);
            }
        }

        const vLayout = computeAttachedVoltageLayout(comp, def, theme);
        if (vLayout) {
            const p1 = localToWorld(comp, vLayout.x1, vLayout.y);
            const p2 = localToWorld(comp, vLayout.x2, vLayout.y);
            const arrowPad = 6 * scale;
            expand(Math.min(p1.x, p2.x) - arrowPad, Math.min(p1.y, p2.y) - arrowPad);
            expand(Math.max(p1.x, p2.x) + arrowPad, Math.max(p1.y, p2.y) + arrowPad);
            if (vLayout.vText) {
                const lp = localToWorld(comp, 0, vLayout.labelY);
                const scaledFs = vLayout.vFs * scale;
                expandAnchoredText(lp.x, lp.y + scaledFs * 0.35, vLayout.vText, scaledFs, vLayout.anchor);
            }
        }
    }

    for (const w of scene.wires || []) {
        const wirePad = 8;
        expand(Math.min(w.x1, w.x2) - wirePad, Math.min(w.y1, w.y2) - wirePad);
        expand(Math.max(w.x1, w.x2) + wirePad, Math.max(w.y1, w.y2) + wirePad);

        const arrow = computeWireCurrentArrowLayout(w, theme, options);
        if (arrow) {
            expand(arrow.mx - 10, arrow.my - 10);
            expand(arrow.mx + 10, arrow.my + 10);
            if (arrow.rawLabel) {
                expandAnchoredText(arrow.lx, arrow.ly + arrow.fs * 0.35, arrow.rawLabel, arrow.fs, arrow.anchor);
            }
        }
    }

    for (const v of scene.voltages || []) {
        const g = computeVoltageArrowGeometry(v, theme.fontSize);
        const vText = options.blankLabels ? '……' : String(v.label ?? '').trim();
        expand(Math.min(v.x1, v.x2, g.cx) - 10, Math.min(v.y1, v.y2, g.cy) - 8);
        expand(Math.max(v.x1, v.x2, g.cx) + 10, Math.max(v.y1, v.y2, g.cy) + 8);
        if (vText) {
            expandAnchoredText(g.lx, g.ly + theme.fontSize * 0.35, vText, theme.fontSize, g.labelAnchor, 10);
        }
    }

    for (const loop of scene.loops || []) {
        const r = (Number(loop.radius) || 22) + 10;
        expand(loop.x - r, loop.y - r);
        expand(loop.x + r, loop.y + r);
    }

    for (const lbl of scene.labels || []) {
        const m = getLabelMetrics(lbl, options);
        expand(m.boxX - 4, m.boxY - 4);
        expand(m.boxX + m.boxW + 4, m.boxY + m.boxH + 4);
        if (lbl.showLeader) expand(lbl.targetX, lbl.targetY);
    }

    if (!isFinite(minX)) {
        return { x: 0, y: 0, width: 640, height: 420 };
    }
    return {
        x: Math.floor(minX - padding),
        y: Math.floor(minY - padding),
        width: Math.ceil(maxX - minX + padding * 2),
        height: Math.ceil(maxY - minY + padding * 2)
    };
}

/**
 * Construit le SVG vectoriel autonome prêt à l'export / impression.
 */
export function buildStandaloneSVG(scene, options = {}) {
    const padding = options.padding ?? 32;
    const transparent = Boolean(options.transparent);
    const blankLabels = Boolean(options.blankLabels);
    const bounds = computeSceneBounds(scene, padding, { blankLabels });
    const theme = resolveThemeContext(scene, { blankLabels });

    const bgRect = transparent
        ? ''
        : `<rect x="${bounds.x}" y="${bounds.y}" width="${bounds.width}" height="${bounds.height}" fill="#ffffff" />`;

    const crossingsMap = theme.wireCrossings === 'bridge'
        ? computeWireCrossings(scene.wires || [], scene.components || [])
        : new Map();

    const wiresSvg = (scene.wires || [])
        .map(w => renderWireSVG(w, scene, crossingsMap.get(w.id) || [], { blankLabels }))
        .join('\n');

    const junctions = computeAutoJunctions(scene, getCatalogItem);
    const junctionsSvg = junctions
        .map(j => `<circle cx="${j.x}" cy="${j.y}" r="${Math.max(3.2, theme.strokeWidth * 1.7).toFixed(1)}" fill="${escXml(theme.wireColor)}" />`)
        .join('\n');

    const compsSvg = (scene.components || [])
        .map(c => renderComponentSVG(c, scene, { blankLabels }))
        .join('\n');

    const voltagesSvg = (scene.voltages || [])
        .map(v => renderVoltageArrowSVG(v, scene, { blankLabels }))
        .join('\n');

    const loopsSvg = (scene.loops || [])
        .map(l => renderLoopArrowSVG(l, scene, { blankLabels }))
        .join('\n');

    const labelsSvg = (scene.labels || [])
        .map(l => renderLabelSVG(l, scene, { blankLabels }))
        .join('\n');

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}" width="${bounds.width}" height="${bounds.height}">
  <style>${SVG_CIRCUIT_STYLES}</style>
  ${bgRect}
  <g id="wires">${wiresSvg}</g>
  <g id="junctions">${junctionsSvg}</g>
  <g id="components">${compsSvg}</g>
  <g id="voltages">${voltagesSvg}</g>
  <g id="loops">${loopsSvg}</g>
  <g id="labels">${labelsSvg}</g>
</svg>`;
}

export function renderSceneToImageBlob(scene, options = {}) {
    const format = options.format || 'image/png';
    const scale = Number(options.scale) || 3;
    const transparent = format === 'image/jpeg' ? false : Boolean(options.transparent);
    const padding = options.padding ?? 32;
    const blankLabels = Boolean(options.blankLabels);

    const bounds = computeSceneBounds(scene, padding, { blankLabels });
    const svgStr = buildStandaloneSVG(scene, { transparent, padding, blankLabels });
    return renderSVGToImageBlob(svgStr, bounds, { format, scale, transparent, quality: 0.94 });
}

export function renderSceneToPNGBlob(scene, options = {}) {
    return renderSceneToImageBlob(scene, { ...options, format: 'image/png' });
}

export function buildImagePreviewHTML(scene, options = {}) {
    const svg = buildStandaloneSVG(scene, {
        transparent: Boolean(options.transparent),
        padding: options.padding ?? 32,
        blankLabels: Boolean(options.blankLabels)
    });
    return buildImagePreviewHTMLFromSVG(svg, { transparent: Boolean(options.transparent) });
}

export function buildPrintDocumentHTML(scene, options = {}) {
    const title = String(options.title || '').trim();
    const orientation = options.orientation === 'landscape' ? 'landscape' : 'portrait';
    const margin = options.margin || '1.5cm';
    const svg = buildStandaloneSVG(scene, {
        transparent: false,
        padding: options.padding ?? 24,
        blankLabels: Boolean(options.blankLabels)
    });
    return buildPrintDocumentHTMLFromSVG(svg, {
        title,
        defaultTitle: 'Schéma électrique PhyWeb',
        margin,
        orientation
    });
}
