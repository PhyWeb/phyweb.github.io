// Modale de sélection des modèles de circuits préconstruits (délègue à common/diagram/templatesModal.js)
import { createSharedTemplatesModalController } from '../../../common/diagram/templatesModal.js';
import { TEMPLATES, buildTemplateScene } from '../templates.js';
import { buildStandaloneSVG } from '../export.js';

export function createTemplatesModalController(ctx) {
    return createSharedTemplatesModalController(ctx, {
        templates: TEMPLATES,
        buildTemplateScene,
        buildStandaloneSVG,
        previewPadding: 20,
        modalTitle: 'Charger un modèle de circuit'
    });
}
