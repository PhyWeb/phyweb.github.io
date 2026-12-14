// Modale de sélection de modèles de montages préconstruits (délègue à common/diagram/templatesModal.js)
import { createSharedTemplatesModalController } from '../../../common/diagram/templatesModal.js';
import { TEMPLATES, buildTemplateScene } from '../templates.js';
import { buildStandaloneSVG } from '../export.js';

export function createTemplatesModalController(ctx) {
    return createSharedTemplatesModalController(ctx, {
        templates: TEMPLATES,
        buildTemplateScene,
        buildStandaloneSVG,
        previewPadding: 24,
        modalTitle: 'Charger un modèle',
        heading: 'Modèles de montages',
        subtitle: 'Choisissez un montage classique pour démarrer rapidement, puis modifiez-le librement sur le schéma.',
        cardStyle: 'width: 82vw; max-width: 1020px; max-height: 84vh;'
    });
}
