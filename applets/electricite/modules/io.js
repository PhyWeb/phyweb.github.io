// Entrées/sorties de l'applet Schémas électriques (délègue au contrôleur partagé common/diagram/io.js)
import { createSharedIOController } from '../../../common/diagram/io.js';
import { sanitizeFilename, ELEMENT_KINDS } from '../state.js';
import { buildStandaloneSVG, renderSceneToPNGBlob } from '../export.js';

const SESSION_STORAGE_KEY = 'phyweb_electricite_session_v1';
const PENDING_IMPORT_KEY = 'phyweb_electricite_pending_import_v1';

export function createIOController(ctx) {
    return createSharedIOController(ctx, {
        sessionStorageKey: SESSION_STORAGE_KEY,
        pendingImportKey: PENDING_IMPORT_KEY,
        defaultTitle: 'Schémas électriques',
        defaultFilename: 'schema-electrique',
        templatesMenuLabel: 'Modèles de circuits…',
        loadModalTitle: 'Charger un schéma',
        hasSceneData: (scene) => ELEMENT_KINDS.some(k => {
            const col = ctx.store._collectionFor(k);
            return Array.isArray(col) && col.length > 0;
        }),
        sanitizeFilename,
        buildStandaloneSVG,
        renderSceneToPNGBlob,
        validateDroppedJSON: (parsed) => {
            if (parsed.app === 'PhyWeb-Schemas' || (!Array.isArray(parsed.components) && Array.isArray(parsed.items))) {
                const err = new Error('Wrong app');
                err.code = 'WRONG_APP_SCHEMAS';
                throw err;
            }
            if (!Array.isArray(parsed.components)) {
                throw new Error('Format invalide');
            }
        },
        wrongAppBridge: {
            errorCode: 'WRONG_APP_SCHEMAS',
            targetAppName: 'Schémas de Chimie & Physique',
            targetUrl: '../schemas/index.html',
            targetPendingImportKey: 'phyweb_schemas_pending_import_v1'
        },
        getLoadErrorMessage: (err) => {
            if (err?.code === 'WRONG_APP_SCHEMAS') {
                return "Ce fichier .pws appartient à « Schémas de Chimie & Physique » : ouvrez-le dans l'éditeur correspondant.";
            }
            return 'Erreur : fichier .pws invalide.';
        }
    });
}
