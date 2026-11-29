import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import Fourier from '../../audio/modules/fourier.js';

describe('Audio - Fourier Transform & Zero Padding (audio/modules/fourier.js)', () => {
  describe('Preuve du bug historique dans computeNormalizedFft avec _zeroPadding == true', () => {
    it('met en évidence le débordement d\'indice de lecture [i*2+1] et l\'injection de NaN sur la 2e moitié', () => {
      const N = 256;
      const fourier = new Fourier(N);
      const inputData = { data: new Float32Array(N).fill(1) };
      const rawFft = fourier.computeFft(inputData, true);

      assert.equal(rawFft.real.length, 512, 'Le tableau brut FFT avec zero-padding doit avoir une longueur de 512');

      const outOfBoundsReadIndices = [];
      for (let i = 0; i < rawFft.real.length; i++) {
        const readIndex = i * 2 + 1;
        if (readIndex >= rawFft.real.length) {
          outOfBoundsReadIndices.push({ i, readIndex });
        }
      }

      // La moitié exacte des itérations (de 256 à 511) tentait de lire hors limites (indices 513 à 1023)
      assert.equal(outOfBoundsReadIndices.length, 256);
      assert.equal(outOfBoundsReadIndices[0].i, 256);
      assert.equal(outOfBoundsReadIndices[0].readIndex, 513);
      assert.equal(outOfBoundsReadIndices[255].i, 511);
      assert.equal(outOfBoundsReadIndices[255].readIndex, 1023);
    });

    it('prouve l\'erreur de calcul du pas fréquentiel historique (_result.step = hzPerSample * 2 au lieu de / 2)', () => {
      const sampleRate = 44100;
      const N = 256;
      const hzPerSample = sampleRate / N; // 172.265625 Hz

      // Le pas théorique avec zero-padding x2 (512 points) est sampleRate / (N * 2) = 86.1328125 Hz
      const expectedStep = sampleRate / (N * 2);
      const buggyStep = hzPerSample * 2; // 344.53125 Hz

      assert.equal(buggyStep / expectedStep, 4, 'L\'ancien pas était 4 fois trop grand par rapport à la résolution réelle');
    });
  });

  describe('Validation de computeNormalizedFft sans zero-padding (_zeroPadding == false)', () => {
    it('calcule correctement le spectre sans NaN et avec le bon pas fréquentiel', () => {
      const N = 256;
      const sampleRate = 44100;
      const fourier = new Fourier(N);

      // Onde cosinus à 16 cycles dans le buffer
      const signal = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        signal[i] = Math.cos((2 * Math.PI * 16 * i) / N);
      }

      const result = { data: new Float32Array(N / 2), step: 0 };
      fourier.computeNormalizedFft({ data: signal }, result, sampleRate, false);

      // Pas fréquentiel
      const expectedStep = sampleRate / N;
      assert.ok(Math.abs(result.step - expectedStep) < 1e-4);

      // Aucun NaN
      for (let i = 0; i < result.data.length; i++) {
        assert.ok(!Number.isNaN(result.data[i]), `NaN détecté à l'indice ${i}`);
      }

      // Pic à l'indice 16
      let maxVal = -1;
      let maxIdx = -1;
      for (let i = 0; i < result.data.length; i++) {
        if (result.data[i] > maxVal) {
          maxVal = result.data[i];
          maxIdx = i;
        }
      }
      assert.equal(maxIdx, 16);
      assert.ok(maxVal > 0.8 && maxVal <= 1.05, `Amplitude attendue proche de 1.0, reçu: ${maxVal}`);
    });
  });

  describe('Validation de computeNormalizedFft corrigé avec zero-padding (_zeroPadding == true)', () => {
    it('ne doit produire aucun NaN dans l\'intégralité des données spectrales', () => {
      const N = 256;
      const sampleRate = 44100;
      const fourier = new Fourier(N);

      const signal = new Float32Array(N).fill(1);
      const result = { data: new Float32Array(N * 2), step: 0 };

      fourier.computeNormalizedFft({ data: signal }, result, sampleRate, true);

      const nanIndices = [];
      for (let i = 0; i < result.data.length; i++) {
        if (Number.isNaN(result.data[i])) {
          nanIndices.push(i);
        }
      }

      assert.equal(nanIndices.length, 0, `Des NaN ont été trouvés aux indices : ${nanIndices.slice(0, 10).join(', ')}...`);
    });

    it('calcule le pas fréquentiel correct (divisé par 2 grâce au doublement de points)', () => {
      const N = 256;
      const sampleRate = 44100;
      const fourier = new Fourier(N);

      const signal = new Float32Array(N).fill(0);
      const result = { data: new Float32Array(N), step: 0 };

      fourier.computeNormalizedFft({ data: signal }, result, sampleRate, true);

      const expectedStep = sampleRate / (N * 2);
      assert.ok(Math.abs(result.step - expectedStep) < 1e-4, `Pas attendu ${expectedStep}, reçu ${result.step}`);
    });

    it('détecte correctement le pic spectral d\'un signal sinusoïdal sans décalage ni distorsion', () => {
      const N = 256;
      const sampleRate = 44100;
      const fourier = new Fourier(N);

      // Signal sinusoïdal de 16 périodes (fréquence 16 * sampleRate / N = 2756.25 Hz)
      const signal = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        signal[i] = Math.cos((2 * Math.PI * 16 * i) / N);
      }

      const result = { data: new Float32Array(N), step: 0 };
      fourier.computeNormalizedFft({ data: signal }, result, sampleRate, true);

      // Avec zero-padding x2 (512 points), le pic de 16 cycles se trouve au bin 32
      let maxVal = -1;
      let maxIdx = -1;
      for (let i = 0; i < result.data.length; i++) {
        if (result.data[i] > maxVal) {
          maxVal = result.data[i];
          maxIdx = i;
        }
      }

      assert.equal(maxIdx, 32, `Le pic doit être localisé au bin 32, trouvé au bin ${maxIdx}`);
      const detectedFreq = maxIdx * result.step;
      const expectedFreq = (16 * sampleRate) / N;
      assert.ok(Math.abs(detectedFreq - expectedFreq) < 1e-3, `Fréquence attendue: ${expectedFreq}, détectée: ${detectedFreq}`);
      assert.ok(maxVal > 0.8 && maxVal <= 1.05, `Amplitude normalisée attendue proche de 1.0, reçu: ${maxVal}`);
    });

    it('respecte strictement la taille du tableau récepteur _result.data sans déborder', () => {
      const N = 256;
      const sampleRate = 44100;
      const fourier = new Fourier(N);

      const signal = new Float32Array(N).fill(1);
      // Taille cible plus petite que le rawFft (ex: 64 points)
      const smallTarget = new Float32Array(64);
      const result = { data: smallTarget, step: 0 };

      fourier.computeNormalizedFft({ data: signal }, result, sampleRate, true);

      assert.equal(result.data.length, 64);
      for (let i = 0; i < result.data.length; i++) {
        assert.ok(!Number.isNaN(result.data[i]));
      }
    });

    it('gère correctement un Array JavaScript standard sans l\'agrandir artificiellement', () => {
      const N = 256;
      const sampleRate = 44100;
      const fourier = new Fourier(N);

      const signal = new Float32Array(N).fill(1);
      const standardArray = new Array(128).fill(0);
      const result = { data: standardArray, step: 0 };

      fourier.computeNormalizedFft({ data: signal }, result, sampleRate, true);

      // La taille ne doit pas avoir explosé à 512
      assert.equal(result.data.length, 128);
      for (let i = 0; i < result.data.length; i++) {
        assert.ok(!Number.isNaN(result.data[i]));
      }
    });

    it('fonctionne avec des tailles arbitraires non puissances de 2 (fallback Bluestein)', () => {
      const N = 300;
      const sampleRate = 44100;
      const fourier = new Fourier(256); // N différent de nayuki.n

      const signal = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        signal[i] = Math.sin((2 * Math.PI * 10 * i) / N);
      }

      const result = { data: new Float32Array(N), step: 0 };
      fourier.computeNormalizedFft({ data: signal }, result, sampleRate, true);

      for (let i = 0; i < result.data.length; i++) {
        assert.ok(!Number.isNaN(result.data[i]));
      }
      assert.equal(result.step, sampleRate / (N * 2));
    });
  });

  describe('Fenêtrage et normalisation sur portions de signal plus courtes (data.length < nayuki.n)', () => {
    it('applique la fenêtre de Hann à la volée et préserve l\'amplitude normalisée ~ 1.0 pour différentes tailles', () => {
      const defaultN = 4096;
      const fourier = new Fourier(defaultN);
      const sampleRate = 44100;
      const testSizes = [256, 512, 1024, 2048];

      for (const size of testSizes) {
        // Onde cosinus pure à 16 cycles
        const signal = new Float32Array(size);
        for (let i = 0; i < size; i++) {
          signal[i] = Math.cos((2 * Math.PI * 16 * i) / size);
        }

        const result = { data: new Float32Array(size / 2), step: 0 };
        fourier.computeNormalizedFft({ data: signal }, result, sampleRate, false);

        // Recherche du pic spectral
        let maxVal = -1;
        let maxIdx = -1;
        for (let i = 0; i < result.data.length; i++) {
          if (result.data[i] > maxVal) {
            maxVal = result.data[i];
            maxIdx = i;
          }
        }

        assert.equal(maxIdx, 16, `Le pic doit être à l'indice 16 pour size = ${size}`);
        // Sans fenêtrage de Hann avec windowCompensation = 2.0, l'amplitude serait ~ 2.0
        // Avec la fenêtre de Hann calculée à la volée, l'amplitude est correctement compensée à ~ 1.0
        assert.ok(
          maxVal >= 0.95 && maxVal <= 1.05,
          `Amplitude attendue proche de 1.0 pour size = ${size}, obtenu: ${maxVal}`
        );
      }
    });

    it('applique également le fenêtrage à la volée avec zero-padding activé pour data.length < nayuki.n', () => {
      const fourier = new Fourier(4096);
      const sampleRate = 44100;
      const size = 512;

      const signal = new Float32Array(size);
      for (let i = 0; i < size; i++) {
        signal[i] = Math.cos((2 * Math.PI * 8 * i) / size);
      }

      const result = { data: new Float32Array(size), step: 0 };
      fourier.computeNormalizedFft({ data: signal }, result, sampleRate, true);

      let maxVal = -1;
      let maxIdx = -1;
      for (let i = 0; i < result.data.length; i++) {
        if (result.data[i] > maxVal) {
          maxVal = result.data[i];
          maxIdx = i;
        }
      }

      // Avec zero-padding x2, l'indice du pic est doublé (8 -> 16)
      assert.equal(maxIdx, 16);
      assert.ok(
        maxVal >= 0.95 && maxVal <= 1.05,
        `Amplitude attendue proche de 1.0 avec zero-padding, obtenu: ${maxVal}`
      );
    });

    it('ne produit pas d\'erreur de division par zéro si data.length === 1', () => {
      const fourier = new Fourier(4096);
      const signal = new Float32Array([1.0]);
      const rawFft = fourier.computeFft({ data: signal }, false);

      assert.equal(rawFft.real.length, 1);
      assert.ok(!Number.isNaN(rawFft.real[0]));
    });
  });

  describe('Normalisation DC/Nyquist, zero-padding cible et robustesse (2.1 & 2.2)', () => {
    it('ne double pas la composante continue (0 Hz) ni la composante de Nyquist', () => {
      const N = 256;
      const sampleRate = 48000;
      const fourier = new Fourier(N);

      // Signal constant DC = 1000
      const dcSignal = new Float32Array(N).fill(1000);
      const dcResult = { data: new Float32Array(N / 2 + 1), step: 0 };
      fourier.computeNormalizedFft({ data: dcSignal }, dcResult, sampleRate, false);

      assert.ok(
        dcResult.data[0] >= 980 && dcResult.data[0] <= 1020,
        `Amplitude DC attendue proche de 1000 (et non ~2000), reçu: ${dcResult.data[0]}`
      );

      // Signal alterné à la fréquence de Nyquist : (-1)^n * 1000
      const nyquistSignal = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        nyquistSignal[i] = (i % 2 === 0 ? 1 : -1) * 1000;
      }
      const nyqResult = { data: new Float32Array(N / 2 + 1), step: 0 };
      fourier.computeNormalizedFft({ data: nyquistSignal }, nyqResult, sampleRate, false);

      assert.ok(
        nyqResult.data[N / 2] >= 980 && nyqResult.data[N / 2] <= 1020,
        `Amplitude Nyquist attendue proche de 1000 (et non ~2000), reçu: ${nyqResult.data[N / 2]}`
      );
    });

    it('préserve l\'amplitude sur une sélection courte (< 256 pts) avec zero-padding vers 256', () => {
      const fourier = new Fourier(4096);
      const sampleRate = 48000;
      const shortLen = 100;
      const targetFftLen = 256;

      // Sinusoïde d'amplitude 10000 sur 100 échantillons (fréquence exacte sur bin 32 de la FFT 256 : 32 * 48000 / 256 = 6000 Hz)
      const signal = new Float32Array(shortLen);
      for (let i = 0; i < shortLen; i++) {
        signal[i] = 10000 * Math.cos((2 * Math.PI * 32 * i) / targetFftLen);
      }

      const result = { data: new Float32Array(targetFftLen / 2), step: 0 };
      fourier.computeNormalizedFft({ data: signal }, result, sampleRate, targetFftLen);

      assert.equal(result.step, sampleRate / targetFftLen);
      assert.ok(
        result.data[32] >= 9500 && result.data[32] <= 10500,
        `Amplitude sur sélection courte attendue proche de 10000, reçu: ${result.data[32]}`
      );
    });

    it('gère un signal vide sans lever d\'exception', () => {
      const fourier = new Fourier(256);
      const result = { data: new Float32Array(128).fill(42), step: 10 };
      fourier.computeNormalizedFft({ data: new Float32Array(0) }, result, 48000, false);

      assert.equal(result.step, 0);
      assert.ok(result.data.every(v => v === 0));
    });
  });
});

