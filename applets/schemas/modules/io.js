// Entrées/sorties de l'applet Schémas de Chimie & Physique (délègue au contrôleur partagé common/diagram/io.js)
import { createSharedIOController } from '../../../common/diagram/io.js';
import { sanitizeFilename } from '../state.js';
import { buildStandaloneSVG, renderSceneToPNGBlob } from '../export.js';

const SESSION_STORAGE_KEY = 'phyweb_schemas_session_v1';

export function createIOController(ctx) {
    return createSharedIOController(ctx, {
        sessionStorageKey: SESSION_STORAGE_KEY,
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
        getLoadErrorMessage: (err) => {
            if (err?.code === 'WRONG_APP_ELECTRICITE') {
                return 'Ce fichier .pws est un schéma électrique : ouvrez-le dans « Schémas électriques ».';
            }
            return 'Erreur : fichier .pws invalide.';
        }
    });
}
