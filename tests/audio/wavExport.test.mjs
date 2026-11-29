import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PhyAudio } from '../../audio/modules/audio.js';

describe('Audio - Export WAV (generateWavFile & bufferToWave)', () => {
  it('génère un en-tête RIFF/WAVE PCM 16 bits mono valide sans AudioContext', () => {
    const audio = new PhyAudio(2048);
    // audio.audioCtx est volontairement undefined
    const samples = new Int16Array([-32768, -10000, -1, 0, 1, 10000, 32767]);
    const wavBuffer = audio.generateWavFile(samples, 44100);

    assert.ok(wavBuffer instanceof ArrayBuffer);
    assert.equal(wavBuffer.byteLength, 44 + samples.length * 2);

    const view = new DataView(wavBuffer);
    // "RIFF"
    assert.equal(view.getUint32(0, true), 0x46464952);
    assert.equal(view.getUint32(4, true), wavBuffer.byteLength - 8);
    // "WAVE"
    assert.equal(view.getUint32(8, true), 0x45564157);
    // "fmt "
    assert.equal(view.getUint32(12, true), 0x20746d66);
    assert.equal(view.getUint32(16, true), 16);        // PCM chunk size
    assert.equal(view.getUint16(20, true), 1);         // format = PCM
    assert.equal(view.getUint16(22, true), 1);         // mono
    assert.equal(view.getUint32(24, true), 44100);     // sampleRate
    assert.equal(view.getUint32(28, true), 44100 * 2); // byteRate
    assert.equal(view.getUint16(32, true), 2);         // blockAlign
    assert.equal(view.getUint16(34, true), 16);        // bitsPerSample
    // "data"
    assert.equal(view.getUint32(36, true), 0x61746164);
    assert.equal(view.getUint32(40, true), samples.length * 2);

    // Vérification exacte (sans perte d'arrondi Float32) des échantillons Int16
    for (let i = 0; i < samples.length; i++) {
      assert.equal(view.getInt16(44 + i * 2, true), samples[i], `Échantillon ${i} préservé exactement`);
    }
  });

  it('fonctionne sur de très basses fréquences sous-échantillonnées (ex: 1500 Hz, 1378.125 Hz)', () => {
    const audio = new PhyAudio(2048);
    const samples = new Int16Array([0, 1234, -1234, 5000]);

    const wav1500 = audio.generateWavFile(samples, 1500);
    const view1500 = new DataView(wav1500);
    assert.equal(view1500.getUint32(24, true), 1500);
    assert.equal(view1500.getUint32(28, true), 3000);

    const wavFrac = audio.generateWavFile(samples, 44100 / 32); // 1378.125 Hz -> arrondi à 1378
    const viewFrac = new DataView(wavFrac);
    assert.equal(viewFrac.getUint32(24, true), 1378);
  });

  it('sature les valeurs hors plage Int16 et gère un tableau vide sans planter', () => {
    const audio = new PhyAudio(2048);
    const wavClamped = audio.generateWavFile([-50000, 50000], 8000);
    const view = new DataView(wavClamped);
    assert.equal(view.getInt16(44, true), -32768);
    assert.equal(view.getInt16(46, true), 32767);

    const wavEmpty = audio.generateWavFile(new Int16Array(0), 48000);
    assert.equal(wavEmpty.byteLength, 44);
    assert.equal(new DataView(wavEmpty).getUint32(40, true), 0);
  });

  it('bufferToWave convertit correctement les échantillons négatifs entre -0.5 et 0', () => {
    const audio = new PhyAudio(2048);
    const floatData = new Float32Array([-1, -0.5, -0.25, 0, 0.25, 1]);
    const fakeAudioBuffer = {
      numberOfChannels: 1,
      sampleRate: 44100,
      getChannelData: () => floatData
    };

    const wavBuffer = audio.bufferToWave(fakeAudioBuffer, floatData.length);
    const view = new DataView(wavBuffer);

    assert.equal(view.getInt16(44 + 0, true), -32768);
    assert.equal(view.getInt16(44 + 2, true), -16384); // -0.5 * 32768 = -16384 (et non -16383)
    assert.equal(view.getInt16(44 + 4, true), -8192);  // -0.25 * 32768 = -8192 (et non -8191)
    assert.equal(view.getInt16(44 + 6, true), 0);
    assert.equal(view.getInt16(44 + 8, true), Math.round(0.25 * 32767));
    assert.equal(view.getInt16(44 + 10, true), 32767);
  });
});
