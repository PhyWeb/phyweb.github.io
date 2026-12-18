import { showToast, normalizeWebUrl } from '../common.js';

/**
 * Module responsable de l'échange de données entre les applications (Tracker/Audio -> Grapher).
 * Il abstrait la différence entre l'environnement Web (IndexedDB) et Electron (IPC).
 */
export default class ExchangeManager {
  static STORAGE_KEY = "phyweb_transfer_data";
  static DIAGRAM_STORAGE_KEY = "phyweb_diagram_transfer_data";
  static DB_NAME = "PhyWebExchangeDB";
  static STORE_NAME = "TransferStore";

  static stripBOM(text) {
    if (typeof text !== 'string') return '';
    return text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
  }

  /**
   * Lit le premier fichier transmis par l'API PWA File Handling (window.launchQueue).
   * @param {LaunchParams} launchParams
   * @returns {Promise<{ data: string, fileName: string } | null>}
   */
  static async readLaunchFile(launchParams) {
    const files = launchParams?.files;
    if (!Array.isArray(files) || files.length === 0) return null;
    const handle = files[0];
    if (!handle || typeof handle.getFile !== 'function') return null;

    const file = await handle.getFile();
    const rawText = await file.text();
    return {
      data: this.stripBOM(rawText),
      fileName: file.name || ''
    };
  }

  /**
   * Détermine l'application cible pour un fichier .pw ou .pws (miroir de main.js côté Electron).
   * @param {string} fileName
   * @param {string} content
   * @returns {string}
   */
  static resolvePhyWebTarget(fileName, content) {
    const isSchema = String(fileName || '').toLowerCase().endsWith('.pws');
    if (!isSchema) {
      return './grapher/index.html';
    }
    try {
      const parsed = JSON.parse(content);
      if (parsed && parsed.app === 'PhyWeb-Electricite') {
        return './applets/electricite/index.html';
      }
    } catch (_) {
      // Laisse l'éditeur de schémas cible afficher l'erreur de format
    }
    return './applets/schemas/index.html';
  }

  /**
   * Route un fichier .pw / .pws reçu sur la page d'accueil PWA vers l'application appropriée.
   * @param {LaunchParams} launchParams
   */
  static async routeLaunchedFile(launchParams) {
    try {
      const launched = await this.readLaunchFile(launchParams);
      if (!launched) return false;

      const { data, fileName } = launched;
      const targetPath = this.resolvePhyWebTarget(fileName, data);
      const isSchema = String(fileName || '').toLowerCase().endsWith('.pws');
      const storageKey = isSchema ? this.DIAGRAM_STORAGE_KEY : this.STORAGE_KEY;
      const payload = { data, fileName, markAsSaved: true };

      await this._withStore((store) => store.put(payload, storageKey));

      const targetUrl = normalizeWebUrl(targetPath);
      if (typeof window !== 'undefined' && window.location) {
        if (typeof window.location.replace === 'function') {
          window.location.replace(targetUrl);
        } else {
          window.location.href = targetUrl;
        }
      }
      return true;
    } catch (e) {
      console.error("ExchangeManager: Erreur lors de l'ouverture du fichier PWA", e);
      showToast("Impossible d'ouvrir le fichier PhyWeb.", "is-danger");
      return false;
    }
  }

  /**
   * Utilitaire pour ouvrir/créer la base de données IndexedDB
   */
  static async _getDB() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.DB_NAME, 1);
      
      // S'exécute lors de la création ou du changement de version
      request.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(this.STORE_NAME)) {
          db.createObjectStore(this.STORE_NAME);
        }
      };
      
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  static async _withStore(fn) {
    let db = null;
    try {
      db = await this._getDB();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction([this.STORE_NAME], 'readwrite');
        const store = tx.objectStore(this.STORE_NAME);
        let result;
        const setResult = (val) => { result = val; };
        const request = fn(store, setResult);

        if (request) {
          request.onerror = () => reject(request.error);
        }
        tx.oncomplete = () => resolve(result);
        tx.onerror = () => reject(tx.error || request?.error);
        tx.onabort = () => reject(tx.error || new Error('Transaction IndexedDB annulée'));
      });
    } finally {
      if (db && typeof db.close === 'function') {
        try { db.close(); } catch (_) {}
      }
    }
  }

  /**
   * Envoie des données vers Grapher et ouvre l'application.
   * @param {string} payload - Les données à transférer (chaîne de caractères .pw).
   * @param {string} relativePathToGrapher - Chemin relatif vers Grapher.
   */
  static async sendToGrapher(payload, relativePathToGrapher = "../grapher/index.html") {
    if (window.electronAPI) {
      // Mode Electron : On passe par le processus principal
      window.electronAPI.openGrapherWindow(payload);
    } else {
      // Mode Web : On ouvre l'onglet de manière synchrone pour préserver le geste utilisateur (anti bloqueur de pop-ups)
      const newTab = window.open('', '_blank');
      const hasDedicatedTab = Boolean(newTab && !newTab.closed);
      const transferId = hasDedicatedTab
        ? ((typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`)
        : null;
      const storageKey = transferId ? `${this.STORAGE_KEY}:${transferId}` : this.STORAGE_KEY;

      try {
        await this._withStore((store) => store.put(payload, storageKey));

        // Une fois l'écriture terminée, on redirige l'onglet ouvert (ou on tente une ouverture directe)
        const targetUrl = normalizeWebUrl(relativePathToGrapher);
        if (newTab && !newTab.closed) {
          if (transferId) {
            newTab.name = `phyweb-transfer:${transferId}`;
          }
          newTab.location.href = targetUrl;
        } else {
          const fallbackTab = window.open(targetUrl, '_blank');
          if (!fallbackTab) {
            showToast("L'ouverture de Grapher a été bloquée par votre navigateur. Veuillez autoriser les fenêtres pop-up pour ce site.", "is-warning", 6000);
          }
        }
      } catch (e) {
        if (newTab && !newTab.closed) {
          try { newTab.close(); } catch (_) {}
        }
        console.error("Erreur lors de l'écriture dans IndexedDB", e);
        showToast("Impossible de transférer les données : le stockage local est inaccessible.", "is-danger");
      }
    }
  }

  /**
   * Vérifie la présence de données au démarrage et exécute le callback si trouvé.
   * @param {function(string, { markAsSaved: boolean, fileName?: string }): void} callback - Fonction recevant les données importées et leur état de sauvegarde initial.
   */
  static async checkStartupData(callback) {
    // Cas 1 : Electron (via l'API exposée dans preload.js)
    if (window.electronAPI && window.electronAPI.onImportData) {
      window.electronAPI.onImportData((payload) => {
        if (payload && typeof payload === 'object' && Object.hasOwn(payload, 'data')) {
          callback(payload.data, { markAsSaved: Boolean(payload.markAsSaved), fileName: payload.fileName || '' });
        } else {
          callback(payload, { markAsSaved: false });
        }
      });
    } 
    // Cas 2 : Web / PWA (IndexedDB + window.launchQueue)
    else {
      try {
        let storageKey = this.STORAGE_KEY;
        if (typeof window !== 'undefined' && typeof window.name === 'string' && window.name.startsWith('phyweb-transfer:')) {
          const transferId = window.name.slice('phyweb-transfer:'.length);
          window.name = '';
          if (transferId) {
            storageKey = `${this.STORAGE_KEY}:${transferId}`;
          }
        }

        const stored = await this._withStore((store, setResult) => {
          const request = store.get(storageKey);
          request.onsuccess = () => {
            setResult(request.result);
            if (request.result) {
              // On nettoie tout de suite le storage pour ne pas recharger ces données au prochain F5
              store.delete(storageKey);
            }
          };
          return request;
        });

        // Si des données étaient en attente, on lance le callback
        if (stored) {
          if (typeof stored === 'object' && Object.hasOwn(stored, 'data')) {
            callback(stored.data, { markAsSaved: Boolean(stored.markAsSaved), fileName: stored.fileName || '' });
          } else {
            callback(stored, { markAsSaved: false });
          }
        }
      } catch (e) {
        console.error("ExchangeManager: Erreur de lecture IndexedDB", e);
      }

      // Association de fichiers PWA (.pw) via File Handling API
      if (window.launchQueue && typeof window.launchQueue.setConsumer === 'function') {
        window.launchQueue.setConsumer(async (launchParams) => {
          try {
            const launched = await this.readLaunchFile(launchParams);
            if (launched) {
              callback(launched.data, { markAsSaved: true, fileName: launched.fileName });
            }
          } catch (e) {
            console.error("ExchangeManager: Erreur lors de la lecture du fichier .pw (PWA)", e);
            showToast("Impossible de lire le fichier .pw.", "is-danger");
          }
        });
      }
    }
  }

  /**
   * Vérifie la présence d'un schéma (.pws) transmis au démarrage (Electron IPC, IndexedDB ou PWA launchQueue).
   * @param {function({ data: string, fileName: string, markAsSaved: boolean }): void} callback
   */
  static async checkDiagramStartupData(callback) {
    if (window.electronAPI && typeof window.electronAPI.onImportData === 'function') {
      window.electronAPI.onImportData((payload) => {
        const data = (payload && typeof payload === 'object' && Object.hasOwn(payload, 'data'))
          ? payload.data
          : payload;
        callback({
          data,
          fileName: payload?.fileName || '',
          markAsSaved: Boolean(payload?.markAsSaved)
        });
      });
      return;
    }

    try {
      const stored = await this._withStore((store, setResult) => {
        const request = store.get(this.DIAGRAM_STORAGE_KEY);
        request.onsuccess = () => {
          setResult(request.result);
          if (request.result) {
            store.delete(this.DIAGRAM_STORAGE_KEY);
          }
        };
        return request;
      });

      if (stored) {
        const data = (typeof stored === 'object' && Object.hasOwn(stored, 'data')) ? stored.data : stored;
        callback({
          data,
          fileName: stored?.fileName || '',
          markAsSaved: Boolean(stored?.markAsSaved ?? true)
        });
      }
    } catch (e) {
      console.error("ExchangeManager: Erreur de lecture IndexedDB (schéma)", e);
    }

    if (window.launchQueue && typeof window.launchQueue.setConsumer === 'function') {
      window.launchQueue.setConsumer(async (launchParams) => {
        try {
          const launched = await this.readLaunchFile(launchParams);
          if (launched) {
            callback({
              data: launched.data,
              fileName: launched.fileName,
              markAsSaved: true
            });
          }
        } catch (e) {
          console.error("ExchangeManager: Erreur lors de la lecture du fichier .pws (PWA)", e);
          showToast("Impossible de lire le fichier .pws.", "is-danger");
        }
      });
    }
  }
}