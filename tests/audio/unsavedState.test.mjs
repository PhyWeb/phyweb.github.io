import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createAudioSaveState } from '../../audio/modules/audio.js';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

describe('Audio - Gestion de l’état non sauvegardé (createAudioSaveState & audio/main.js)', () => {
  it('démarre sans aucune donnée non sauvegardée', () => {
    const state = createAudioSaveState();
    assert.equal(state.hasUnsavedRec(), false);
    assert.equal(state.hasUnsavedData([]), false);
    assert.equal(state.isRecSaved(), true);
  });

  it('marque un enregistrement micro comme non sauvegardé, puis sauvegardé après téléchargement', () => {
    const state = createAudioSaveState();
    state.setRecRecorded();
    assert.equal(state.hasUnsavedRec(), true);
    assert.equal(state.hasUnsavedData([]), true);

    // Téléchargement depuis l'onglet Acquisition (activeTab === 1)
    state.markTabSaved(1, []);
    assert.equal(state.hasUnsavedRec(), false);
    assert.equal(state.hasUnsavedData([]), false);
  });

  it('distingue import complet (déjà sauvegardé sur disque) et import découpé (non sauvegardé)', () => {
    const state = createAudioSaveState();
    state.setRecImported({ trimmed: false });
    assert.equal(state.hasUnsavedRec(), false);
    assert.equal(state.hasUnsavedData([]), false);

    state.setRecImported({ trimmed: true });
    assert.equal(state.hasUnsavedRec(), true);
    assert.equal(state.hasUnsavedData([]), true);

    state.markTabSaved(1, []);
    assert.equal(state.hasUnsavedRec(), false);
    assert.equal(state.hasUnsavedData([]), false);
  });

  it('suit indépendamment plusieurs onglets copiés (saves[]) sans masquer les onglets non sauvegardés', () => {
    const state = createAudioSaveState();
    const saves = [
      { name: 'Enreg 1', saved: false },
      { name: 'Enreg 2', saved: false }
    ];

    assert.equal(state.hasUnsavedData(saves), true);
    // Un onglet copié non sauvegardé ne bloque pas importAudioFile (qui ne remplace que Acquisition)
    assert.equal(state.hasUnsavedRec(), false);

    // Téléchargement de l'onglet 1 (activeTab === 2)
    state.markTabSaved(2, saves);
    assert.equal(saves[0].saved, true);
    assert.equal(saves[1].saved, false);
    assert.equal(state.hasUnsavedData(saves), true, 'Enreg 2 reste non sauvegardé');

    // Téléchargement de l'onglet 2 (activeTab === 3)
    state.markTabSaved(3, saves);
    assert.equal(saves[1].saved, true);
    assert.equal(state.hasUnsavedData(saves), false);
  });

  it('met à jour automatiquement hasUnsavedData lorsqu’un onglet non sauvegardé est fermé', () => {
    const state = createAudioSaveState();
    const saves = [
      { name: 'Enreg 1', saved: true },
      { name: 'Enreg 2', saved: false }
    ];
    assert.equal(state.hasUnsavedData(saves), true);

    // Fermeture de l'onglet 2 (splice comme onCloseTabButton)
    saves.splice(1, 1);
    assert.equal(state.hasUnsavedData(saves), false);
  });

  it('vérifie le câblage complet dans audio/main.js (hasAudioData, confirmation importAudioFile, markTabSaved)', () => {
    const src = fs.readFileSync(path.join(ROOT, 'audio', 'main.js'), 'utf8');
    assert.match(src, /const audioSaveState = createAudioSaveState\(\);/);
    assert.match(src, /const hasAudioData = \(\) => audioSaveState\.hasUnsavedData\(saves\);/);
    assert.match(src, /if \(audioSaveState\.hasUnsavedRec\(\)\) \{[\s\S]*?alertModal\(/);
    const markSavedCalls = src.match(/audioSaveState\.markTabSaved\(tabManager\.activeTab,\s*saves\)/g) || [];
    assert.equal(markSavedCalls.length, 2, 'Les exports WAV et PW/CSV/RW3 doivent tous deux marquer l’onglet actif comme sauvegardé');
  });
});
