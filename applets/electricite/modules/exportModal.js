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
        blankSuffix: '-a-completer',
        titlePlaceholder: 'Ex : Circuit RC - Charge du condensateur',
        defaultPadding: 32,
        blankLabelTitle: 'Version élève (à compléter)',
        blankLabelDesc: 'Masque les textes en pointillés et remplace les dipôles cochés « À compléter » par un cadre ?'
    });
}
