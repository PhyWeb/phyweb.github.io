// Modale d'export avancé & impression / PDF (délègue au contrôleur partagé common/diagram/exportModal.js)
import { createSharedExportModalController } from '../../../common/diagram/exportModal.js';
import { sanitizeFilename } from '../state.js';
import {
    buildStandaloneSVG,
    renderSceneToImageBlob,
    computeSceneBounds,
    buildPrintDocumentHTML,
    buildImagePreviewHTML
} from '../export.js';

export function createExportModalController(ctx) {
    return createSharedExportModalController(ctx, {
        sanitizeFilename,
        buildStandaloneSVG,
        renderSceneToImageBlob,
        computeSceneBounds,
        buildPrintDocumentHTML,
        buildImagePreviewHTML,
        defaultDocTitle: 'Schéma électrique PhyWeb',
        blankSuffix: '-a-completer'
    });
}
