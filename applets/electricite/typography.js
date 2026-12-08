// Moteur de typographie scientifique pour les étiquettes électriques (indices, exposants, variables italiques)
// Permet d'écrire simplement "U_AB", "R_1", "u_C(t)", "10^3 Ω", "i_{1}(t)" et d'obtenir un rendu SVG propre.

export function escXml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

export const ELEC_SYMBOLS = [
    { ch: 'Ω', title: 'Ohm (Ω)' },
    { ch: 'µ', title: 'Micro (µ)' },
    { ch: 'ω', title: 'Pulsation (ω)' },
    { ch: 'φ', title: 'Déphasage (φ)' },
    { ch: 'τ', title: 'Constante de temps (τ)' },
    { ch: '∞', title: 'Infini (∞)' },
    { ch: '⎓', title: 'Courant continu (⎓)' },
    { ch: '~', title: 'Alternatif (~)' },
    { ch: '±', title: 'Plus ou moins (±)' },
    { ch: '−', title: 'Signe moins (−)' },
    { ch: '·', title: 'Point médian (·)' },
    { ch: '×', title: 'Multiplication (×)' },
    { ch: '°', title: 'Degré (°)' },
    { ch: '→', title: 'Flèche (→)' },
    { ch: '₀', title: 'Indice 0' },
    { ch: '₁', title: 'Indice 1' },
    { ch: '₂', title: 'Indice 2' },
    { ch: '₃', title: 'Indice 3' },
    { ch: '⁺', title: 'Exposant +' },
    { ch: '⁻', title: 'Exposant −' }
];

// Unités et fonctions qui restent toujours en romain (droit) même en style mathématique serif
const ROMAN_WORDS = new Set([
    'V', 'A', 'mA', 'µA', 'uA', 'nA', 'kA', 'mV', 'kV', 'MV',
    'Ω', 'kΩ', 'MΩ', 'mΩ', 'F', 'mF', 'µF', 'uF', 'nF', 'pF',
    'H', 'mH', 'µH', 'uH', 'W', 'mW', 'kW', 'Hz', 'kHz', 'MHz', 'GHz',
    's', 'ms', 'µs', 'ns', 'dB', 'rad', 'VA', 'var', 'Wh', 'kWh', 'J', 'kJ', 'MJ', 'mS', 'µS', 'N', 'Pa', 'kPa',
    'COM', 'OFF', 'ON', 'DC', 'AC', 'GBF', 'GND', 'VCC', 'VDD', 'VSS',
    'IN', 'OUT', 'NO', 'NF', 'NC', 'CH1', 'CH2', 'Y1', 'Y2', 'LED', 'DEL', 'LDR', 'CTN', 'CTP', 'ALI', 'AO',
    'cos', 'sin', 'tan', 'max', 'min', 'eff', 'rms', 'eq', 'th', 'cc', 'moy', 'int', 'ext', 'tot'
]);

/**
 * Découpe une ligne en tokens typographiques : { text, kind: 'normal' | 'sub' | 'sup' }
 * Syntaxes supportées :
 *   - `U_AB`, `R_1`, `u_C(t)` (indice jusqu'au prochain espace, parenthèse, opérateur ou ponctuation)
 *   - `U_{AB}`, `10^{-3}`, `e^-` (accolades explicites ou caractère unique)
 */
export function parseMathTokens(line) {
    const src = String(line ?? '');
    const tokens = [];
    let i = 0;
    let buf = '';

    const flush = () => {
        if (buf.length > 0) {
            tokens.push({ text: buf, kind: 'normal' });
            buf = '';
        }
    };

    while (i < src.length) {
        const ch = src[i];
        if ((ch === '_' || ch === '^') && i + 1 < src.length) {
            const kind = ch === '_' ? 'sub' : 'sup';
            const next = src[i + 1];
            if (next === '{') {
                const close = src.indexOf('}', i + 2);
                if (close > i + 2) {
                    flush();
                    tokens.push({ text: src.slice(i + 2, close), kind });
                    i = close + 1;
                    continue;
                }
            }
            // Capture compacte : lettres/chiffres/signes courts (ex: _AB, _1, ^-, ^+, ^2, ^-3, ^-t)
            let j = i + 1;
            if (next === '+' || next === '-' || next === '−') {
                j++;
                while (j < src.length && /[A-Za-z0-9À-ÿα-ωΑ-Ω]/.test(src[j])) j++;
            } else {
                while (j < src.length && /[A-Za-z0-9À-ÿα-ωΑ-Ω]/.test(src[j])) j++;
            }
            if (j > i + 1) {
                flush();
                tokens.push({ text: src.slice(i + 1, j), kind });
                i = j;
                continue;
            }
        }
        buf += ch;
        i++;
    }
    flush();
    return tokens;
}

/**
 * Retourne le texte brut sans les marqueurs `_` / `^` / `{}` (utile pour mesurer la largeur estimée).
 */
export function stripMathMarkup(text) {
    return String(text ?? '')
        .split('\n')
        .map(line => parseMathTokens(line).map(t => t.text).join(''))
        .join('\n');
}

/**
 * Détermine si un segment normal en mode "mathSerif" doit être rendu en italique
 * (ex: variable physique "R", "U", "i", "u", "E", "C", "L", "t") ou en romain (chiffres, unités, signes).
 */
function renderMathNormalSegment(text, mathStyle) {
    if (!mathStyle) return escXml(text);
    // Découper en mots alphabétiques vs chiffres/symboles
    const parts = text.match(/[A-Za-zÀ-ÿµΩ]+|[^A-Za-zÀ-ÿµΩ]+/g) || [text];
    return parts.map(part => {
        if (/^[A-Za-z]+$/.test(part) && !ROMAN_WORDS.has(part) && part.length <= 2) {
            return `<tspan font-style="italic">${escXml(part)}</tspan>`;
        }
        return escXml(part);
    }).join('');
}

/**
 * Retourne la police CSS pour les étiquettes selon le thème typographique.
 */
export function getFontFamily(fontStyle = 'sans') {
    if (fontStyle === 'serif') {
        return "Georgia, 'Times New Roman', serif";
    }
    if (fontStyle === 'latex') {
        return "'STIX Two Text', Georgia, 'Times New Roman', serif";
    }
    return "system-ui, -apple-system, 'Segoe UI', Arial, sans-serif";
}

/**
 * Construit le contenu interne `<tspan>` d'une ligne de texte scientifique SVG.
 */
export function renderMathLineTspans(line, fontSize, { fontStyle = 'sans', forceNormalStyle = false } = {}) {
    const tokens = parseMathTokens(line);
    if (tokens.length === 0) return '&#160;';
    const useMathItalic = fontStyle === 'latex' && !forceNormalStyle;
    const subSize = Math.max(8, fontSize * 0.72);
    const subDy = fontSize * 0.24;
    const supDy = -fontSize * 0.34;

    let html = '';
    let pendingDy = 0;

    for (const tok of tokens) {
        if (tok.kind === 'normal') {
            const dyAttr = Math.abs(pendingDy) > 0.01 ? ` dy="${pendingDy.toFixed(1)}"` : '';
            pendingDy = 0;
            if (dyAttr) {
                html += `<tspan${dyAttr}>${renderMathNormalSegment(tok.text, useMathItalic)}</tspan>`;
            } else {
                html += renderMathNormalSegment(tok.text, useMathItalic);
            }
        } else if (tok.kind === 'sub') {
            const dy = subDy + pendingDy;
            pendingDy = -subDy;
            html += `<tspan font-size="${subSize.toFixed(1)}" dy="${dy.toFixed(1)}" font-style="normal">${escXml(tok.text)}</tspan>`;
        } else if (tok.kind === 'sup') {
            const dy = supDy + pendingDy;
            pendingDy = -supDy;
            html += `<tspan font-size="${subSize.toFixed(1)}" dy="${dy.toFixed(1)}" font-style="normal">${escXml(tok.text)}</tspan>`;
        }
    }
    return html;
}

/**
 * Estime la largeur (en px) d'une ligne de texte scientifique (en tenant compte des indices plus petits).
 */
export function estimateMathLineWidth(line, fontSize = 15, bold = false) {
    const tokens = parseMathTokens(line);
    let w = 0;
    const boldMult = bold ? 1.07 : 1;
    for (const tok of tokens) {
        const fs = tok.kind === 'normal' ? fontSize : Math.max(8, fontSize * 0.72);
        for (const ch of tok.text) {
            if ('MW@#%&Ω'.includes(ch)) w += fs * 0.86;
            else if ("ilI1|!.,:;·'()[]".includes(ch)) w += fs * 0.34;
            else if (ch === ' ') w += fs * 0.32;
            else if (ch >= 'A' && ch <= 'Z') w += fs * 0.68;
            else if (ch >= '0' && ch <= '9') w += fs * 0.56;
            else w += fs * 0.54;
        }
    }
    return Math.max(fontSize * 0.5, w * boldMult);
}
