const sendGuards = new WeakMap();
import EventEmitter from "events";
import { BLEService } from "./ble.js";
import { SerialService } from "@addon/source/packages/backend/src/services/serial.js";
import * as protocol from "./protocol.js";

/**
 * Interface vers le Control Unit Carrera Digital 124/132
 * Équivalent Node.js de carreralib.ControlUnit
 * Dérivé de carreralib (MIT, Thomas Kemmer) — voir THIRD_PARTY_NOTICES.md
 */
export class ControlUnit extends EventEmitter {
  // IDs des boutons du Control Unit
  static PACE_CAR_ESC_BUTTON_ID = 1;
  static START_ENTER_BUTTON_ID = 2;
  static SPEED_BUTTON_ID = 5;
  static BRAKE_BUTTON_ID = 6;
  static FUEL_BUTTON_ID = 7;
  static CODE_BUTTON_ID = 8;

  // Masques de mode
  static FUEL_MODE = 0x1;
  static REAL_MODE = 0x2;
  static PIT_LANE_MODE = 0x4;
  static LAP_COUNTER_MODE = 0x8;

  constructor({ ble, serial } = {}) {
    super();
    this.ble = ble || new BLEService();
    this.serial = serial || new SerialService();
    this.transport = this.ble;
    this.responseQueue = [];
    this.waitingForResponse = null;
    this.connected = false;
    this._requestBusy = false;
    this._requestTail = Promise.resolve();
    this._connectionGeneration = 0;
    this.speedLevels = new Map();
    this.brakeLevels = new Map();
    this.pitBrakes = new Map();

    for (const transport of [this.ble, this.serial]) {
      transport.on("ready", () => {
        if (transport !== this.transport) return;
        this._connectionGeneration++;
        this.connected = true;
        this.speedLevels.clear();
        this.brakeLevels.clear();
        this.pitBrakes.clear();
        this.emit("connected");
      });

      transport.on("disconnect", () => {
        if (transport !== this.transport) return;
        this.connected = false;
        this._connectionGeneration++;
        this.waitingForResponse?.reject(
          new Error("CU-Verbindung unterbrochen."),
        );
        this.emit("disconnected");
      });

      transport.on("data", (data) => {
        if (transport === this.transport) this.handleData(data);
      });

      transport.on("error", (error) => {
        this.emit("error", error);
      });

      transport.on("reconnect-failed", () => {
        if (transport !== this.transport) return;
        this.emit("reconnect-failed");
      });
    }
  }

  /**
   * Scanner pour trouver le Control Unit
   * @param {number} timeout - Timeout en ms
   * @returns {Promise<string>} Adresse du peripheral
   */
  async scan(timeout = 10000) {
    const peripheral = await this.ble.scan(timeout);
    // Sur macOS, l'adresse peut être vide, utiliser uuid comme fallback
    return peripheral.address || peripheral.uuid || peripheral.id;
  }

  /**
   * Se connecter au Control Unit
   * @param {string} address - Adresse du peripheral (optionnel)
   */
  async connect(address = null) {
    this.transport = address?.startsWith("usb:") ? this.serial : this.ble;
    await this.transport.connect(address);
    const p = this.ble.peripheral;
    this.address = address || p?.address || p?.uuid || p?.id || null;
  }

  /**
   * Se déconnecter du Control Unit
   */
  async disconnect() {
    await this.transport.disconnect();
    this.connected = false;
  }

  /**
   * Gérer les données reçues
   * @param {Buffer} data - Données reçues
   */
  handleData(data) {
    if (process.env.DEBUG_BLE === "1")
      console.log(
        "📨 CU Data received:",
        data.toString("hex"),
        "| ASCII:",
        data.toString("ascii").replace(/[^\x20-\x7E]/g, "."),
      );

    // Si on attend une réponse spécifique
    if (this.waitingForResponse) {
      const { expectedPrefix, resolve } = this.waitingForResponse;

      // Vérifier si c'est la réponse attendue
      if (data[0] === expectedPrefix) {
        resolve(data);
        return;
      }
    }

    // Sinon, ajouter à la queue ou traiter comme événement
    this.processMessage(data);
  }

  /**
   * Traiter un message du Control Unit
   * @param {Buffer} data - Message reçu
   */
  processMessage(data) {
    this.lastParseError = null;
    try {
      // Timer event (voiture passe sur la ligne)
      if (data[0] === 0x3f) {
        // '?'
        if (data[1] === 0x3a) {
          // '?:'
          // Status message
          const status = this.parseStatus(data);
          this.emit("status", status);
          return { type: "status", ...status };
        } else {
          // Timer event
          const timer = this.parseTimer(data);
          this.emit("timer", timer);
          return { type: "timer", ...timer };
        }
      }
    } catch (error) {
      this.lastParseError = error.message;
      this.emit("error", error);
    }
  }

  /**
   * Parser un événement Timer
   * @param {Buffer} data - Données brutes
   * @returns {Object} Timer event
   */
  parseTimer(data) {
    // Format: "xYIYC" => skip 1 byte, address (4 bits), timestamp (32 bits), sector (4 bits), checksum
    const [address, timestamp, sector] = protocol.unpack("xYIYC", data);

    return {
      controller: address - 1, // 0-indexed
      timestamp,
      sector,
    };
  }

  /**
   * Parser un Status
   * @param {Buffer} data - Données brutes
   * @returns {Object} Status
   */
  parseStatus(data) {
    try {
      // Format: "2x8YYYBYC"
      const parts = protocol.unpack("2x8YYYBYC", data);
      const fuel = parts.slice(0, 8);
      const [start, mode, pitmask, display] = parts.slice(8);

      // Convertir le pitmask en tableau de booléens
      const pit = [];
      for (let i = 0; i < 8; i++) {
        pit.push((pitmask & (1 << i)) !== 0);
      }

      return {
        fuel,
        start,
        mode,
        pit,
        display,
      };
    } catch (error) {
      // Essayer le format alternatif
      const parts = protocol.unpack("2x8YYYBYxxC", data);
      const fuel = parts.slice(0, 8);
      const [start, mode, pitmask, display] = parts.slice(8);

      const pit = [];
      for (let i = 0; i < 8; i++) {
        pit.push((pitmask & (1 << i)) !== 0);
      }

      return {
        fuel,
        start,
        mode,
        pit,
        display,
      };
    }
  }

  /**
   * Envoyer une requête et attendre une réponse (sérialisé via queue)
   * @param {Buffer} buffer - Données à envoyer
   * @param {number} timeout - Timeout en ms
   * @returns {Promise<Buffer>} Réponse reçue
   */
  request(buffer, timeout = 5000) {
    // Firmware wrappers reserve the third argument for their lease.
    const beforeSend = sendGuards.get(buffer);
    const generation = this._connectionGeneration,
      queuedAt = Date.now();
    const operation = this._requestTail.then(() => {
      if (!this.connected || generation !== this._connectionGeneration)
        throw new Error("Not connected to Control Unit");
      const remaining = timeout - (Date.now() - queuedAt);
      if (remaining <= 0)
        throw new Error("CU-Anfrage wartet zu lange. Bitte erneut versuchen.");
      this._requestBusy = true;
      return new Promise((resolve, reject) => {
        let timer;
        const waiter = {
          expectedPrefix: buffer[0],
          resolve: (data) => finish(null, data),
          reject: (error) => finish(error),
        };
        const finish = (error, data) => {
          if (this.waitingForResponse !== waiter) return;
          clearTimeout(timer);
          this.waitingForResponse = null;
          error ? reject(error) : resolve(data);
        };
        this.waitingForResponse = waiter;
        timer = setTimeout(
          () => {
            if (this.waitingForResponse !== waiter) return;
            if (generation === this._connectionGeneration && this.transport === this.serial)
              this.serial.discardPartialFrame?.();
            const error = new Error("Request timeout");
            error.code = "CU_RESPONSE_TIMEOUT";
            finish(error);
          },
          remaining,
        );
        Promise.resolve()
          .then(() => {
            if (beforeSend && !beforeSend())
              throw new Error("CU-Status hat sich geändert");
            return this.transport.send(buffer);
          })
          .catch((error) => finish(error));
      }).finally(() => {
        this._requestBusy = false;
      });
    });
    // A failed command must not poison the FIFO. A reconnect invalidates queued
    // commands, so stale STOP/profile writes never run on the new connection.
    this._requestTail = operation.catch(() => {});
    return operation;
  }

  /**
   * Polling pour récupérer les événements en attente
   * @returns {Promise<Object>} Status ou Timer
   */
  async poll(timeout = 5000, strictStatus = false) {
    const response = await this.request(Buffer.from("?"), timeout);
    this.lastPollHex = response.toString("hex");
    this.retryableStatus = false;
    // During virtual driving validate the complete USB status frame before
    // publishing it. Never try the shorter checksum on a long frame.
    if (strictStatus && this.transport === this.serial && response[1] === 0x3a) {
      if (![16,18].includes(response.length)) {
        this.lastParseError = "Ungültige USB-Statuslänge";
        return;
      }
      try {
        protocol.unpack(response.length === 18 ? "2x8YYYBYxxC" : "2x8YYYBYC",response);
      } catch (error) {
        this.lastParseError = error.message;
        this.retryableStatus = error.message.startsWith("Checksum error:");
        return;
      }
    }
    return this.processMessage(response);
  }

  /**
   * Récupérer la version du Control Unit
   * @returns {Promise<string>} Version
   */
  async version() {
    const response = await this.request(Buffer.from("0"));
    const [version] = protocol.unpack("x4sC", response);
    return version.toString("ascii");
  }

  /**
   * Récupérer toutes les infos du Control Unit
   * @returns {Promise<Object>} Infos complètes
   */
  async getInfo() {
    try {
      const version = await this.version();
      const status = await this.poll();

      // Extraire les bits du mode si c'est un status
      let info = {
        version,
        fuelMode: false,
        realMode: false,
        pitLane: false,
        lapCounter: false,
        numCars: 6,
      };

      if (status && status.type === "status") {
        const mode = status.mode || 0;
        info.fuelMode = (mode & ControlUnit.FUEL_MODE) !== 0;
        info.realMode = (mode & ControlUnit.REAL_MODE) !== 0;
        info.pitLane = (mode & ControlUnit.PIT_LANE_MODE) !== 0;
        info.lapCounter = (mode & ControlUnit.LAP_COUNTER_MODE) !== 0;
        info.numCars = status.display || 6;
      }

      return info;
    } catch (error) {
      console.error("Erreur lors de la récupération des infos CU:", error);
      return {
        version: null,
        fuelMode: false,
        realMode: false,
        pitLane: false,
        lapCounter: false,
        numCars: 6,
      };
    }
  }

  /**
   * Simuler l'appui sur un bouton du Control Unit
   * @param {number} buttonId - ID du bouton
   */
  async controllerFrame(frame, guard) {
    if (!/^C[0-?][01](?:[0-?][01]){5}$/.test(frame))
      throw Error("Ungültige Reglertabelle");
    const buffer = Buffer.from(frame, "ascii");
    sendGuards.set(buffer, () => this.transport === this.serial && guard());
    const reply = await this.request(buffer, 350);
    if (reply.length !== 1 || reply[0] !== 67)
      throw Error("Unerwartete Antwort auf C-Befehl");
  }

  async codeForPairing(canSend) {
    const buffer = protocol.pack("cYC", Buffer.from("T"), ControlUnit.CODE_BUTTON_ID);
    sendGuards.set(buffer, () => this.transport === this.serial && canSend());
    await this.request(buffer, 450);
  }

  async chaosStop(canSend) {
    const buffer = protocol.pack(
      "cYC",
      Buffer.from("T"),
      ControlUnit.START_ENTER_BUTTON_ID,
    );
    const sequence = this.buttonSequence || 0;
    sendGuards.set(buffer, () => {
      if ((this.buttonSequence || 0) !== sequence || !canSend()) return false;
      this.chaosPressedAt = performance.now();
      return true;
    });
    await this.request(buffer, 450);
  }

  async press(buttonId) {
    this.buttonSequence = (this.buttonSequence || 0) + 1;
    if (
      buttonId === ControlUnit.START_ENTER_BUTTON_ID &&
      performance.now() - this.chaosPressedAt < 1000
    )
      throw new Error("Software-Stopp wird geprüft. START kurz gesperrt.");
    const buffer = protocol.pack("cYC", Buffer.from("T"), buttonId);
    await this.request(buffer);
    return { success: true, buttonId };
  }

  /**
   * Démarrer la séquence de départ
   */
  async start() {
    return this.press(ControlUnit.START_ENTER_BUTTON_ID);
  }

  /**
   * Réinitialiser le timer
   */
  async reset() {
    const buffer = protocol.pack("cYYC", Buffer.from("="), 1, 0);
    await this.request(buffer);
    return { success: true };
  }

  /**
   * Définir un mot de commande
   * @param {number} word - Mot de commande (0-31)
   * @param {number} address - Adresse du contrôleur (0-7)
   * @param {number} value - Valeur (0-15)
   * @param {number} repeat - Nombre de répétitions (1-15)
   */
  async setword(word, address, value, repeat = 1, guard) {
    if (word < 0 || word > 31) {
      throw new Error("Command word out of range");
    }
    if (address < 0 || address > 7) {
      throw new Error("Address out of range");
    }
    if (value < 0 || value > 15) {
      throw new Error("Value out of range");
    }
    if (repeat < 1 || repeat > 15) {
      throw new Error("Repeat count out of range");
    }

    const buffer = protocol.pack(
      "cBYYC",
      Buffer.from("J"),
      word | (address << 5),
      value,
      repeat,
    );
    console.log(
      `🎮 setword: word=${word}, addr=${address}, val=${value}, repeat=${repeat}, msg=${buffer.toString("hex")}`,
    );
    if (guard) sendGuards.set(buffer, guard);
    await this.request(buffer, guard ? 250 : 5000);
    return { success: true };
  }

  /**
   * Définir la vitesse d'un contrôleur
   * @param {number} address - Adresse du contrôleur (0-7)
   * @param {number} value - Valeur de vitesse (0-15)
   */
  async setSpeed(address, value, guard) {
    const result = await this.setword(0, address, value, 2, guard);
    this.speedLevels.set(Number(address), Number(value));
    return result;
  }

  /**
   * Définir le frein d'un contrôleur
   * @param {number} address - Adresse du contrôleur (0-7)
   * @param {number} value - Valeur de frein (0-15)
   */
  async setBrake(address, value) {
    const result = await this.setword(1, address, value, 2);
    this.brakeLevels.set(address, value);
    this.pitBrakes.delete(address);
    return result;
  }

  // Keep the profile value separate from the temporary pit override.
  async pitBrake(id, level, valid) {
    const original = this.brakeLevels.get(id);
    if (level) {
      if (![7, 10].includes(level)) throw Error("Bremsstufe ungültig");
      if ((this.pitBrakes.get(id) ?? original) === level) return;
      if (!Number.isInteger(original) || original < 1 || original > 10)
        throw Error("Bremsprofil fehlt");
      await this.setword(1, id, level, 2, () => {
        if (!valid()) return false;
        this.pitBrakes.set(id, level);
        return true;
      });
    } else if (this.pitBrakes.has(id)) {
      await this.setword(1, id, original, 2, valid);
      this.pitBrakes.delete(id);
    }
  }

  /**
   * Définir le carburant d'un contrôleur
   * @param {number} address - Adresse du contrôleur (0-7)
   * @param {number} value - Valeur de carburant (0-15)
   */
  async setFuel(address, value) {
    return this.setword(2, address, value, 2);
  }

  /**
   * Définir la position d'un contrôleur sur la Position Tower
   * @param {number} address - Adresse du contrôleur (0-7)
   * @param {number} position - Position (1-8)
   */
  async setPosition(address, position) {
    if (position < 1 || position > 8) {
      throw new Error("Position out of range");
    }
    return this.setword(6, address, position);
  }

  /**
   * Effacer l'affichage de la Position Tower
   */
  async clearPosition() {
    return this.setword(6, 0, 9);
  }

  /**
   * Generic button press (used by SyncService.pressButton)
   */
  async pressButton(buttonId) {
    return this.press(buttonId);
  }

  /**
   * Press ESC/Pace Car button
   */
  async pressEsc() {
    return this.press(ControlUnit.PACE_CAR_ESC_BUTTON_ID);
  }

  /**
   * Stop race: cut power to all 6 car slots
   */
  async stopCars() {
    for (let addr = 0; addr < 6; addr++) {
      await this.setSpeed(addr, 0);
    }
    return { success: true };
  }

  /**
   * Ignorer certains contrôleurs
   * Fire-and-forget pour éviter les conflits avec le polling
   * @param {number} mask - Masque de bits des contrôleurs à ignorer
   */
  async ignore(mask) {
    const buffer = protocol.pack("cBC", Buffer.from(":"), mask);
    await this.request(buffer);
    return { success: true };
  }

  /**
   * État de la connexion
   * @returns {boolean} Connecté ou non
   */
  isConnected() {
    return this.connected;
  }
}

export default ControlUnit;
