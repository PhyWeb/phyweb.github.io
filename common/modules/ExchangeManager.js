import { showToast, normalizeWebUrl } from '../common.js';

/**
 * Module responsable de l'échange de données entre les applications (Tracker/Audio -> Grapher).
 * Il abstrait la différence entre l'environnement Web (IndexedDB) et Electron (IPC).
 */
export default class ExchangeManager {
  static STORAGE_KEY = "phyweb_transfer_data";
  static DB_NAME = "PhyWebExchangeDB";
  static STORE_NAME = "TransferStore";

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

  /**
   * Envoie des données vers Grapher et ouvre l'application.
   * @param {string} payload - Les données à transférer (chaîne de caractères .pw).
   * @param {string} relativePathToGrapher - Chemin relatif vers Grapher.
   */
  static async sendToGrapher(payload, relativePathToGrapher = "../grapher/index.html") {
    const sizeInBytes = new Blob([payload]).size;
    const sizeInMB = sizeInBytes / (1024 * 1024);
  
    console.log(`Taille du payload : ${sizeInBytes} octets (${sizeInMB.toFixed(2)} Mo)`);

    if (window.electronAPI) {
      // Mode Electron : On passe par le processus principal
      window.electronAPI.openGrapherWindow(payload);
    } else {
      // Mode Web : On ouvre l'onglet de manière synchrone pour préserver le geste utilisateur (anti bloqueur de pop-ups)
      const newTab = window.open('', '_blank');
      let db = null;
      try {
        db = await this._getDB();
        
        await new Promise((resolve, reject) => {
          const tx = db.transaction([this.STORE_NAME], 'readwrite');
          const store = tx.objectStore(this.STORE_NAME);
          const request = store.put(payload, this.STORAGE_KEY);

          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error || request.error);
          tx.onabort = () => reject(tx.error || new Error('Transaction IndexedDB annulée'));
          request.onerror = () => reject(request.error);
        });

        // Une fois l'écriture terminée, on redirige l'onglet ouvert (ou on tente une ouverture directe)
        const targetUrl = normalizeWebUrl(relativePathToGrapher);
        if (newTab && !newTab.closed) {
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
      } finally {
        if (db && typeof db.close === 'function') {
          try { db.close(); } catch (_) {}
        }
      }
    }
  }

  /**
   * Vérifie la présence de données au démarrage et exécute le callback si trouvé.
   * @param {function(string, { markAsSaved: boolean }): void} callback - Fonction recevant les données importées et leur état de sauvegarde initial.
   */
  static async checkStartupData(callback) {
    // Cas 1 : Electron (via l'API exposée dans preload.js)
    if (window.electronAPI && window.electronAPI.onImportData) {
      window.electronAPI.onImportData((payload) => {
        if (payload && typeof payload === 'object' && Object.hasOwn(payload, 'data')) {
          callback(payload.data, { markAsSaved: Boolean(payload.markAsSaved) });
        } else {
          callback(payload, { markAsSaved: false });
        }
      });
    } 
    // Cas 2 : Web (IndexedDB)
    else {
      let db = null;
      try {
        db = await this._getDB();
        
        const data = await new Promise((resolve, reject) => {
          const tx = db.transaction([this.STORE_NAME], 'readwrite');
          const store = tx.objectStore(this.STORE_NAME);
          const request = store.get(this.STORAGE_KEY);
          let result;

          request.onsuccess = () => {
            result = request.result;
            if (result) {
              // On nettoie tout de suite le storage pour ne pas recharger ces données au prochain F5
              store.delete(this.STORAGE_KEY);
            }
          };
          request.onerror = () => reject(request.error);
          tx.oncomplete = () => resolve(result);
          tx.onerror = () => reject(tx.error || request.error);
          tx.onabort = () => reject(tx.error || new Error('Transaction IndexedDB annulée'));
        });

        // Si des données étaient en attente, on lance le callback (transfert web non sauvegardé sur disque)
        if (data) {
          callback(data, { markAsSaved: false });
        }
      } catch (e) {
        console.error("ExchangeManager: Erreur de lecture IndexedDB", e);
      } finally {
        if (db && typeof db.close === 'function') {
          try { db.close(); } catch (_) {}
        }
      }
    }
  }
}