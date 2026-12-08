// Entrées/sorties de l'applet Schémas de Chimie & Physique (délègue au contrôleur partagé common/diagram/io.js)
import { createSharedIOController } from '../../../common/diagram/io.js';
import { sanitizeFilename } from '../state.js';
import { buildStandaloneSVG, renderSceneToPNGBlob } from '../export.js';

const SESSION_STORAGE_KEY = 'phyweb_schemas_session_v1';
const PENDING_IMPORT_KEY = 'phyweb_schemas_pending_import_v1';

export function createIOController(ctx) {
    return createSharedIOController(ctx, {
        sessionStorageKey: SESSION_STORAGE_KEY,
        pendingImportKey: PENDING_IMPORT_KEY,
        defaultTitle: 'Schémas de Chimie & Physique',
        defaultFilename: 'schema-phyweb',
        templatesMenuLabel: 'Modèles de montages…',
        loadModalTitle: 'Charger un projet',
        hasSceneData: (scene) => (
            scene.items.length > 0 ||
            scene.connectors.length > 0 ||
            scene.labels.length > 0
        ),
        sanitizeFilename,
        buildStandaloneSVG,
        renderSceneToPNGBlob,
        validateDroppedJSON: (parsed) => {
            if (parsed.app === 'PhyWeb-Electricite' || (!Array.isArray(parsed.items) && Array.isArray(parsed.components))) {
                const err = new Error('Wrong app');
                err.code = 'WRONG_APP_ELECTRICITE';
                throw err;
            }
            if (!Array.isArray(parsed.items)) {
                throw new Error('Format invalide');
            }
        },
        wrongAppBridge: {
            errorCode: 'WRONG_APP_ELECTRICITE',
            targetAppName: 'Schémas électriques',
            targetUrl: '../electricite/index.html',
            targetPendingImportKey: 'phyweb_electricite_pending_import_v1'
        },
        getLoadErrorMessage: (err) => {
            if (err?.code === 'WRONG_APP_ELECTRICITE') {
                return "Ce fichier .pws appartient à « Schémas électriques » : ouvrez-le dans l'éditeur correspondant.";
            }
            return 'Erreur : fichier .pws invalide.';
        }
    });
}
