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
        defaultDocTitle: 'Schéma PhyWeb',
        blankSuffix: '-a-legender',
        titlePlaceholder: 'Ex : Montage à reflux',
        defaultPadding: 36,
        blankLabelTitle: 'Schéma à légender',
        blankLabelDesc: 'Remplace les textes par des pointillés (version élève)'
    });
}
