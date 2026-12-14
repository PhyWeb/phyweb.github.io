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
        modalTitle: 'Charger un modèle de circuit',
        heading: 'Modèles de circuits',
        subtitle: 'Choisissez un circuit classique (Collège, Lycée, Post-bac) pour démarrer rapidement, puis personnalisez-le librement.',
        cardStyle: 'width: 84vw; max-width: 1060px; max-height: 86vh;'
    });
}
