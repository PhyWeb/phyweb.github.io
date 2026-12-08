// Moteur géométrique pour schémas électriques normalisés :
// - Grille calibrée (G = 20 px)
// - Rotations 90° ET 45° (ponts de diodes / Wheatstone) avec allongement automatique des bornes à 40√2
// - Routage de fils orthogonal (90°), diagonal (45°) ou direct
// - Détection automatique des nœuds de dérivation (jonctions en T / croix) et croisements (ponts optionnels)
// - Découpe automatique d'un fil quand on pose un dipôle aligné dessus

import { computeDistributionDeltas } from '../../common/diagram/utils.js';

export { computeDistributionDeltas };
export const GRID_SIZE = 20;
export const DIPOLE_HALF_SPAN = 40; // 2 × G -> longueur totale 80 px = 4G
export const SQRT2 = Math.SQRT2;
const EPS = 0.75;

/**
 * Calcule l'ancrage (`start` | `middle` | `end`) et la distance perpendiculaire optimaux
 * d'une étiquette placée dans la direction unitaire monde (ox, oy) par rapport à une flèche ou un fil.
 * Évite tout chevauchement sur les flèches verticales ou diagonales quelle que soit la longueur du texte.
 */
export function computeSmartLabelPlacement(ox, oy, fontSize = 18, { sideGap = 9, vertGap = 7 } = {}) {
    const fs = Number(fontSize) || 18;
    const len = Math.hypot(ox, oy) || 1;
    const ux = ox / len;
    const uy = oy / len;

    if (Math.abs(ux) > 0.35) {
        // Étiquette à gauche ou à droite (flèche/fil vertical ou diagonal) :
        // on ancre le bord du texte du côté de la flèche -> écart constant quelle que soit la largeur du texte.
        const anchor = ux < 0 ? 'end' : 'start';
        const dist = sideGap + Math.abs(uy) * (fs * 0.35);
        return { anchor, dist };
    }

    // Étiquette au-dessus ou en dessous (flèche/fil horizontal)
    const dist = uy < 0
        ? vertGap + fs * 0.48   // Au-dessus : marge pour les indices (ex. u_R)
        : vertGap + fs * 0.52;  // En dessous : marge pour les majuscules
    return { anchor: 'middle', dist };
}

/**
 * Ramène un angle dans l'intervalle ]-180, 180].
 */
export function normalizeAngle(deg) {
    let a = ((Number(deg) || 0) % 360 + 360) % 360;
    if (a > 180) a -= 360;
    if (Math.abs(a + 180) < 1e-6) a = 180;
    return Math.abs(a) < 1e-6 ? 0 : Math.round(a * 100) / 100;
}

/**
 * Retourne vrai si l'angle est un multiple impair de 45° (±45°, ±135°).
 */
export function isDiagonal45(deg) {
    const a = ((Math.round(Number(deg) || 0) % 360) + 360) % 360;
    return a === 45 || a === 135 || a === 225 || a === 315;
}

/**
 * Demi-longueur d'un dipôle standard selon son angle :
 * - 0° / ±90° / 180° : 40 px (les bornes tombent exactement sur la grille à ±40)
 * - ±45° / ±135°     : 40√2 ≈ 56.57 px (les bornes tombent exactement sur la grille à (±40, ±40) !)
 */
export function getDipoleHalfSpan(rotation = 0, baseHalfSpan = DIPOLE_HALF_SPAN) {
    return isDiagonal45(rotation) ? baseHalfSpan * SQRT2 : baseHalfSpan;
}

/**
 * Aimante une valeur sur la grille.
 */
export function snapToGrid(val, gridSize = GRID_SIZE) {
    if (!gridSize || gridSize <= 0) return Math.round(val);
    return Math.round(val / gridSize) * gridSize;
}

export function snapPointToGrid(x, y, gridSize = GRID_SIZE) {
    return {
        x: snapToGrid(x, gridSize),
        y: snapToGrid(y, gridSize)
    };
}

/**
 * Transforme un point local (lx, ly) d'un composant vers les coordonnées scène (wx, wy).
 */
export function localToWorld(item, lx, ly) {
    const scale = item.scale ?? 1;
    const fx = item.flipX ? -1 : 1;
    const fy = item.flipY ? -1 : 1;
    const rad = ((item.rotation ?? 0) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);

    const sx = lx * scale * fx;
    const sy = ly * scale * fy;

    const wx = item.x + sx * cos - sy * sin;
    const wy = item.y + sx * sin + sy * cos;

    // Nettoyer les micro-erreurs flottantes (ex: 39.999999999 -> 40, -0 -> 0)
    const clean = (v) => {
        const out = Math.abs(v - Math.round(v)) < 1e-4 ? Math.round(v) : Math.round(v * 100) / 100;
        return Object.is(out, -0) ? 0 : out;
    };
    return { x: clean(wx), y: clean(wy) };
}

/**
 * Retourne les bornes électriques d'un composant en coordonnées scène.
 */
export function getWorldPins(item, getCatalogItem) {
    const def = getCatalogItem(item.type);
    if (!def || !def.getPins) return [];
    const localPins = def.getPins(item.props || {}, item.rotation ?? 0);
    return localPins.map(pin => {
        const w = localToWorld(item, pin.x, pin.y);
        return {
            ...pin,
            itemId: item.id,
            wx: w.x,
            wy: w.y
        };
    });
}

/**
 * Trouve la borne (ou extrémité de fil) la plus proche d'un point (x, y).
 */
export function findNearestSnapTarget(
    x,
    y,
    scene,
    getCatalogItem,
    { radius = 16, gridSize = GRID_SIZE, snapEnabled = true, excludeWireId = null } = {}
) {
    if (!snapEnabled) {
        return { x: Math.round(x), y: Math.round(y), kind: 'free' };
    }

    let best = null;
    let bestDist = radius;

    // 1. Priorité aux bornes de composants
    for (const comp of scene.components || []) {
        for (const pin of getWorldPins(comp, getCatalogItem)) {
            const d = Math.hypot(pin.wx - x, pin.wy - y);
            if (d < bestDist) {
                bestDist = d;
                best = { x: pin.wx, y: pin.wy, kind: 'pin', itemId: comp.id, pinId: pin.id, label: pin.label };
            }
        }
    }
    if (best) return best;

    // 2. Extrémités de fils existants
    for (const w of scene.wires || []) {
        if (excludeWireId && w.id === excludeWireId) continue;
        for (const pt of [{ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }]) {
            const d = Math.hypot(pt.x - x, pt.y - y);
            if (d < bestDist) {
                bestDist = d;
                best = { x: pt.x, y: pt.y, kind: 'wire-end', wireId: w.id };
            }
        }
    }
    if (best) return best;

    // 3. Intérieur d'un segment de fil (pour créer une dérivation en T propre sur la grille)
    const gx = snapToGrid(x, gridSize);
    const gy = snapToGrid(y, gridSize);
    for (const w of scene.wires || []) {
        if (excludeWireId && w.id === excludeWireId) continue;
        if (isPointStrictlyOnSegment(gx, gy, w.x1, w.y1, w.x2, w.y2)) {
            const d = Math.hypot(gx - x, gy - y);
            if (d < bestDist) {
                bestDist = d;
                best = { x: gx, y: gy, kind: 'wire-mid', wireId: w.id };
            }
        }
    }
    if (best) return best;
    return { x: gx, y: gy, kind: 'grid' };
}

/**
 * Calcule le chemin (liste de points) d'un fil en cours de tracé de p1 à p2 selon le mode :
 * - 'ortho'    : 1 segment si aligné H/V, sinon 2 segments orthogonaux (flipBend inverse H→V vs V→H)
 * - 'diag45'   : 1 segment si aligné à 0°/45°/90°, sinon 2 segments (droit + 45°, flipBend inverse l'ordre)
 * - 'straight' : 1 segment direct p1 → p2
 */
export function buildWirePreviewPoints(p1, p2, mode = 'ortho', flipBend = false) {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    if (Math.hypot(dx, dy) < 0.5) return [p1];

    if (mode === 'straight') {
        return [p1, p2];
    }

    if (mode === 'diag45') {
        const adx = Math.abs(dx);
        const ady = Math.abs(dy);
        // Déjà horizontal, vertical ou exactement à 45°
        if (adx < EPS || ady < EPS || Math.abs(adx - ady) < EPS) {
            return [p1, p2];
        }
        const sx = Math.sign(dx);
        const sy = Math.sign(dy);
        const diag = Math.min(adx, ady);
        let corner;
        if (!flipBend) {
            // Segment orthogonal d'abord, puis diagonale à 45°
            if (adx > ady) {
                corner = { x: p2.x - sx * diag, y: p1.y };
            } else {
                corner = { x: p1.x, y: p2.y - sy * diag };
            }
        } else {
            // Diagonale à 45° d'abord, puis segment orthogonal
            corner = { x: p1.x + sx * diag, y: p1.y + sy * diag };
        }
        return [p1, corner, p2];
    }

    // Mode 'ortho' par défaut (90°)
    if (Math.abs(dx) < EPS || Math.abs(dy) < EPS) {
        return [p1, p2];
    }
    const corner = flipBend
        ? { x: p1.x, y: p2.y }  // Vertical d'abord, puis horizontal
        : { x: p2.x, y: p1.y }; // Horizontal d'abord, puis vertical
    return [p1, corner, p2];
}

/**
 * Teste si le point (px, py) appartient strictement à l'intérieur du segment [(x1,y1), (x2,y2)].
 */
export function isPointStrictlyOnSegment(px, py, x1, y1, x2, y2, tol = EPS) {
    const vx = x2 - x1;
    const vy = y2 - y1;
    const lenSq = vx * vx + vy * vy;
    if (lenSq < 1) return false;
    const len = Math.sqrt(lenSq);
    const t = ((px - x1) * vx + (py - y1) * vy) / lenSq;
    if (t <= tol / len || t >= 1 - tol / len) return false;
    const projX = x1 + t * vx;
    const projY = y1 + t * vy;
    return Math.hypot(px - projX, py - projY) <= tol;
}

/**
 * Teste si le point (px, py) appartient au segment [(x1,y1), (x2,y2)] (extrémités incluses).
 */
export function isPointOnSegment(px, py, x1, y1, x2, y2, tol = EPS) {
    const vx = x2 - x1;
    const vy = y2 - y1;
    const lenSq = vx * vx + vy * vy;
    if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1) <= tol;
    const len = Math.sqrt(lenSq);
    const t = ((px - x1) * vx + (py - y1) * vy) / lenSq;
    if (t < -tol / len || t > 1 + tol / len) return false;
    const projX = x1 + t * vx;
    const projY = y1 + t * vy;
    return Math.hypot(px - projX, py - projY) <= tol;
}

/**
 * Calcule l'intersection stricte (en X) entre deux segments, si elle existe.
 */
export function getStrictSegmentIntersection(a, b) {
    const x1 = a.x1, y1 = a.y1, x2 = a.x2, y2 = a.y2;
    const x3 = b.x1, y3 = b.y1, x4 = b.x2, y4 = b.y2;
    const denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
    if (Math.abs(denom) < 1e-6) return null; // Parallèles ou colinéaires

    const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / denom;
    const u = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / denom;

    const lenA = Math.hypot(x2 - x1, y2 - y1);
    const lenB = Math.hypot(x4 - x3, y4 - y3);
    if (lenA < 2 || lenB < 2) return null;
    const mA = Math.min(0.25, 4 / lenA);
    const mB = Math.min(0.25, 4 / lenB);

    if (t > mA && t < 1 - mA && u > mB && u < 1 - mB) {
        return {
            x: x1 + t * (x2 - x1),
            y: y1 + t * (y2 - y1),
            t,
            u
        };
    }
    return null;
}

function pointKey(x, y) {
    return `${Math.round(x * 2) / 2},${Math.round(y * 2) / 2}`;
}

/**
 * Détecte automatiquement tous les nœuds de dérivation (points noirs pleins) d'un schéma :
 * - Tout sommet où >= 3 segments de fils/bornes se rejoignent
 * - Tout point en T (extrémité d'un fil ou borne touchant l'intérieur d'un autre fil)
 */
export function computeAutoJunctions(scene, getCatalogItem) {
    const wires = scene.wires || [];
    const counts = new Map(); // key -> { x, y, count }

    const bump = (x, y, amount = 1) => {
        const k = pointKey(x, y);
        const entry = counts.get(k) || { x, y, count: 0 };
        entry.count += amount;
        counts.set(k, entry);
    };

    // 1. Compter chaque extrémité de fil
    for (const w of wires) {
        if (Math.hypot(w.x2 - w.x1, w.y2 - w.y1) < 1) continue;
        bump(w.x1, w.y1, 1);
        bump(w.x2, w.y2, 1);
    }

    // 2. Compter chaque borne de composant (hors nœuds manuels et bornes rondes isolées)
    const pinPoints = [];
    const openTerminalKeys = new Set();
    for (const comp of scene.components || []) {
        if (comp.type === 'noeud') continue;
        if (comp.type === 'borne' && comp.props?.style !== 'vcc') {
            if (!comp.props?.style || comp.props.style === 'open') {
                openTerminalKeys.add(pointKey(comp.x, comp.y));
            }
            continue;
        }
        for (const pin of getWorldPins(comp, getCatalogItem)) {
            bump(pin.wx, pin.wy, 1);
            pinPoints.push({ x: pin.wx, y: pin.wy });
        }
    }

    // 3. Détecter les jonctions en T : une extrémité de fil ou une borne qui tombe strictement à l'intérieur d'un autre fil
    const candidates = new Map();
    for (const w of wires) {
        if (Math.hypot(w.x2 - w.x1, w.y2 - w.y1) < 1) continue;
        candidates.set(pointKey(w.x1, w.y1), { x: w.x1, y: w.y1 });
        candidates.set(pointKey(w.x2, w.y2), { x: w.x2, y: w.y2 });
    }
    for (const p of pinPoints) {
        candidates.set(pointKey(p.x, p.y), p);
    }

    for (const [k, pt] of candidates.entries()) {
        for (const w of wires) {
            if (isPointStrictlyOnSegment(pt.x, pt.y, w.x1, w.y1, w.x2, w.y2)) {
                // Ce fil passe par pt : il contribue +2 branches au degré du sommet !
                bump(pt.x, pt.y, 2);
            }
        }
    }

    const junctions = [];
    for (const [k, entry] of counts.entries()) {
        if (entry.count >= 3 && !openTerminalKeys.has(k)) {
            junctions.push({ x: entry.x, y: entry.y });
        }
    }
    return junctions;
}

/**
 * Calcule les croisements de fils non connectés (utile si le mode pont de saut 'bridge' est activé).
 * Pour chaque fil wIndex, renvoie les paramètres t triés où un fil antérieur le croise.
 * Ignore les intersections où un composant 'noeud' relie explicitement les fils.
 */
export function computeWireCrossings(wires, components = []) {
    const map = new Map(); // wireId -> [{ x, y, t }]
    const nodePoints = (components || [])
        .filter(c => c && c.type === 'noeud')
        .map(c => ({ x: c.x, y: c.y }));

    for (let i = 0; i < wires.length; i++) {
        for (let j = i + 1; j < wires.length; j++) {
            const inter = getStrictSegmentIntersection(wires[i], wires[j]);
            if (inter) {
                if (nodePoints.some(n => Math.hypot(n.x - inter.x, n.y - inter.y) <= 4)) {
                    continue;
                }
                // On place le pont sur le fil j (celui tracé au-dessus)
                const arr = map.get(wires[j].id) || [];
                arr.push({ x: inter.x, y: inter.y, t: inter.u });
                map.set(wires[j].id, arr);
            }
        }
    }
    for (const arr of map.values()) {
        arr.sort((a, b) => a.t - b.t);
    }
    return map;
}

/**
 * Calcule le tracé SVG `d` d'un segment de fil, avec éventuellement des petits ponts semi-circulaires aux croisements.
 * Le sens du pont est normalisé (toujours bombé vers le haut, ou vers la droite pour un fil vertical)
 * indépendamment du sens dans lequel le fil a été tracé.
 */
export function buildWirePathD(wire, crossings = []) {
    const { x1, y1, x2, y2 } = wire;
    if (!crossings || crossings.length === 0) {
        return `M ${x1},${y1} L ${x2},${y2}`;
    }
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 12) return `M ${x1},${y1} L ${x2},${y2}`;
    const ux = dx / len;
    const uy = dy / len;
    const r = 6;
    // En SVG (Y vers le bas), sweep=1 bombe dans la direction (uy, -ux).
    // On choisit sweep pour toujours bomber vers le haut (-ux < 0 => ux > 0) ou vers la droite si vertical (uy > 0).
    const sweep = (ux > 0.01 || (Math.abs(ux) <= 0.01 && uy > 0)) ? 1 : 0;

    let d = `M ${x1},${y1}`;
    let lastDist = 0;
    for (const c of crossings) {
        const dist = c.t * len;
        if (dist - r <= lastDist + 1 || dist + r >= len - 1) continue;
        const ax = x1 + ux * (dist - r);
        const ay = y1 + uy * (dist - r);
        const bx = x1 + ux * (dist + r);
        const by = y1 + uy * (dist + r);
        d += ` L ${ax.toFixed(1)},${ay.toFixed(1)} A ${r},${r} 0 0,${sweep} ${bx.toFixed(1)},${by.toFixed(1)}`;
        lastDist = dist + r;
    }
    d += ` L ${x2},${y2}`;
    return d;
}

/**
 * Si un composant à 2 bornes (dipôle) est posé de sorte que ses deux bornes p1 et p2
 * reposent toutes les deux sur un même segment de fil existant (horizontal, vertical OU à 45°),
 * retourne la liste des remplacements de fil à effectuer pour insérer proprement le dipôle dans le fil.
 */
export function findWireSplitForComponent(comp, wires, getCatalogItem) {
    const pins = getWorldPins(comp, getCatalogItem);
    if (pins.length !== 2) return null;
    const [p1, p2] = pins;
    const pinDist = Math.hypot(p2.wx - p1.wx, p2.wy - p1.wy);
    if (pinDist < 10) return null;

    for (const w of wires) {
        if (w.locked) continue;
        if (
            isPointOnSegment(p1.wx, p1.wy, w.x1, w.y1, w.x2, w.y2) &&
            isPointOnSegment(p2.wx, p2.wy, w.x1, w.y1, w.x2, w.y2)
        ) {
            const vx = w.x2 - w.x1;
            const vy = w.y2 - w.y1;
            const lenSq = vx * vx + vy * vy;
            if (lenSq < 1) continue;
            const t1 = ((p1.wx - w.x1) * vx + (p1.wy - w.y1) * vy) / lenSq;
            const t2 = ((p2.wx - w.x1) * vx + (p2.wy - w.y1) * vy) / lenSq;
            const first = t1 <= t2 ? { x: p1.wx, y: p1.wy, t: t1 } : { x: p2.wx, y: p2.wy, t: t2 };
            const second = t1 <= t2 ? { x: p2.wx, y: p2.wy, t: t2 } : { x: p1.wx, y: p1.wy, t: t1 };

            const segments = [];
            if (Math.hypot(first.x - w.x1, first.y - w.y1) >= 2) {
                segments.push({ x1: w.x1, y1: w.y1, x2: first.x, y2: first.y });
            }
            if (Math.hypot(w.x2 - second.x, w.y2 - second.y) >= 2) {
                segments.push({ x1: second.x, y1: second.y, x2: w.x2, y2: w.y2 });
            }
            return { wireId: w.id, wire: w, segments };
        }
    }
    return null;
}
