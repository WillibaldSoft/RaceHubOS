import { RingPit } from "@addon/source/packages/backend/src/lib/ringPit.js";
import { randomUUID } from "node:crypto";
import { SectorTiming } from "@addon/source/packages/backend/src/lib/sectorTiming.js";

/**
 * SyncService - Synchronisation hardware CU/Simulator
 *
 * Responsabilite unique : formater les donnees hardware et les transmettre
 * - Ecoute CU/Simulator events
 * - Formate les donnees (calcul lapTime depuis timestamps)
 * - Emet cu:* events pour le frontend (logs/footer)
 * - Appelle SessionService pour la logique session
 */
export class SyncService {
  constructor(io) {
    this.ringPit = new RingPit();
    this.source = null; // ControlUnit ou Simulator (set via setDevice)
    this.io = io;
    this.sessionService = null;
    this.sectorTimingEnabled = false;

    // Timestamps pour calcul lapTime
    this.sectors = new SectorTiming();
    this.sectorSessionKey = null;
    this.lastTimestamps = new Map(); // controller -> timestamp

    // CU status & polling
    this.cuStatus = null;
    this.pollInterval = 500;
    this.pollTimer = null;
    this._polling = false;
    this._pollGeneration = 0;
    this._pollInFlight = null;
    this.lastStatusAt = null;
    this.serverId = randomUUID();
    this.revision = 0;
    this._lastStatusSignature = null;
    this._lastStatusBroadcastAt = 0;

    // Bound handlers for cleanup
    this._timerProcessing = Promise.resolve();
    this._onTimer = (event) => {
      this._timerProcessing = this._timerProcessing
        .then(() => this.handleTimerEvent(event))
        .catch((error) =>
          console.warn("[SyncService] Timer processing failed:", error.message),
        );
    };
    this._onStatus = (status) => this.handleStatus(status);
    this._onConnected = () => {
      this.publishDevice();
      this.io?.emit("cu:connected");
    };
    this._onDisconnected = () => {
      this.ringPit.reset();
      this.bots?.stop("CU getrennt");
      this.virtualController?.disconnect();
      this.chaos?.disconnect();
      this.cuStatus = null;
      this.lastStatusAt = null;
      this.sectors.reset();
      this.lastTimestamps.clear();
      this.sectorSessionKey = null;
      this.publishDevice();
      this.io?.emit("cu:disconnected");
    };
  }

  setSessionService(sessionService) {
    this.sessionService = sessionService;
  }

  // ==================== Device Management ====================

  /**
   * Set active device (hot-swap support)
   * @param {ControlUnit|CarreraSimulator} device
   */
  setDevice(device) {
    this.ringPit.reset();
    this.bots?.stop("CU getrennt");
    this.virtualController?.disconnect();
    this.chaos?.disconnect();
    // Remove listeners from old device
    if (this.source) {
      this.stopPolling();
      this.source.off("timer", this._onTimer);
      this.source.off("status", this._onStatus);
      this.source.off("connected", this._onConnected);
      this.source.off("disconnected", this._onDisconnected);
    }

    // Clear state
    this.lastTimestamps.clear();
    this.sectors.reset();
    this.sectorSessionKey = null;
    this.cuStatus = null;
    this.lastStatusAt = null;
    this._lastStatusSignature = null;
    this._lastStatusBroadcastAt = 0;

    // Set new device
    this.source = device;

    if (device) {
      this.setupListeners();
    }
    this.publishDevice();
  }

  /**
   * Get current device
   */
  getDevice() {
    return this.source;
  }

  // ==================== Event Listeners ====================

  setupListeners() {
    if (!this.source) return;

    this.source.on("timer", this._onTimer);
    this.source.on("status", this._onStatus);
    this.source.on("connected", this._onConnected);
    this.source.on("disconnected", this._onDisconnected);
  }

  // ==================== Hardware Event Handlers ====================

  /**
   * Handle timer event from CU/Simulator
   * Format: { controller: 0-5, timestamp: ms, sector: 1-3 }
   */
  async handleTimerEvent(event) {

    if (event.sector === 3) this.virtualController?.cancel("Chaos-Signal");
    const { controller, timestamp, sector } = event;
    if (
      !Number.isInteger(controller) ||
      controller < 0 ||
      controller > 5 ||
      !Number.isFinite(timestamp) ||
      timestamp <= 0 ||
      ![1, 2, 3].includes(sector)
    )
      return;
    this.ringPit.timer(this.sessionService,event);
    this.bots?.timer(event);
    if (sector === 3) {
      // The local Cockpit-XP adapter owns group 3 even with penalties off.
      this.chaos?.timer(event);
      return;
    }
    const session = this.sessionService;
    const running = session?.isActive() && session.sessionStatus !== "paused";
    const key = running
      ? `${session.activeSessionId}:${session.currentPhase}`
      : null;
    if (key !== this.sectorSessionKey) {
      this.sectors.reset();
      this.lastTimestamps.clear();
      this.sectorSessionKey = key;
    }
    const isFinishLine = sector === 1;

    let lapTime = 0;
    if (isFinishLine && timestamp > 0) {
      const lastTimestamp = this.lastTimestamps.get(controller) || 0;
      lapTime = lastTimestamp > 0 ? timestamp - lastTimestamp : 0;
      if (lapTime >= 0) {
        this.lastTimestamps.set(controller, timestamp);
      } else {
        lapTime = 0; // Restart all controller baselines after a CU clock reset.
        this.lastTimestamps.clear();
        this.lastTimestamps.set(controller, timestamp);
        this.sectors.reset();
      }
    }

    // Emit raw timer (for frontend logs/footer)
    this.io?.emit("cu:timer", {
      controller,
      timestamp,
      lapTime,
      sector,
      isFinishLine,
    });

    const sectors =
      this.sectorTimingEnabled && key ? this.sectors.push(event) : null;
    if (sectors && !isFinishLine) session.handleSector?.(controller, sectors);
    if (isFinishLine && running) {
      await session.handleLap({
        controller,
        timestamp,
        lapTime,
        sector,
        ...(this.sectorTimingEnabled ? { sectors } : {}),
      });
      this.chaos?.timer(event);
    }
  }

  /**
   * Handle status event from CU
   */
  handleStatus(status) {
    status = this.ringPit.status(this.sessionService,status);
    const wasInLights = this.isInLightsSequence(this.cuStatus);
    const isInLights = this.isInLightsSequence(status);
    const isNowRacing = status?.start === 0 || status?.start === 7;
    const wasNotRacing = this.cuStatus?.start >= 1 && this.cuStatus?.start <= 6;

    const wasNotInLights = !wasInLights;
    const isFirstLight = status?.start === 1;

    this.cuStatus = status;
    this.virtualController?.status(status);
    this.bots?.status(status);
    this.chaos?.status(status);
    this.raceEvents?.status(status);
    this.lastStatusAt = Date.now();
    this.phoneChaos?.status(status);
    try { this.desk?.sample(status); } catch (error) { if (!this.desk.storageError) console.error("Rennzentrale", error); this.desk.storageError = true; }
    this.revision++;
    const snapshot = this.getDeviceSnapshot();
    const signature = JSON.stringify([
      status,
      snapshot.raceEvents,
      snapshot.chaosPenalties,
      snapshot.chaosChoice,
      snapshot.chaosWarning,
    ]);
    if (
      signature !== this._lastStatusSignature ||
      this.lastStatusAt - this._lastStatusBroadcastAt >= 2000
    ) {
      this._lastStatusSignature = signature;
      this._lastStatusBroadcastAt = this.lastStatusAt;
      this.io?.emit("cu:status", {
        ...status,
        ...snapshot,
        lastStatus: undefined,
      });
    }

    // Clear software timing only. Hardware writes during physical START delay polling.
    if (isFirstLight && wasNotInLights) {
      this.lastTimestamps.clear();
      this.resetSectorTiming();
      this.io?.emit("cu:reset");
    }

    // Detect transition to racing (GO!) - start the timer
    if (isNowRacing && wasNotRacing && wasInLights) {
      this.sessionService?.onRaceStart();
    }

    // Adaptive polling: faster during lights sequence
    if (isInLights && !wasInLights) {
      this.setPollInterval(100);
    } else if (!isInLights && wasInLights) {
      this.setPollInterval(500);
    }
  }

  isInLightsSequence(status) {
    if (!status) return false;
    return status.start >= 1 && status.start <= 7;
  }

  // ==================== Polling ====================

  setPollInterval(ms) {
    // The active loop reads this value after the current request; never start a
    // second loop from inside the status handler of an in-flight request.
    this.pollInterval = ms;
  }

  effectivePollInterval() {
    if (this.virtualController?.pitTest) return 60;
    return this.bots?.active ? 75 : this.virtualController?.active || this.chaos?.eligible() || Date.now() - this.phoneChaos?.lastView < 3500
      ? Math.min(100, this.pollInterval)
      : this.pollInterval;
  }

  async readPoll(source, valid, ms, strict, retry = false, stats) {
    const start = performance.now();
    if (stats) stats.polls++;
    let reply, reason;
    try {
      reply = await source.poll(ms, strict);
      if (!reply) {
        if (stats) stats.invalid++;
        const detail = source.lastParseError || "";
        reason = detail.startsWith("Checksum error:") ? "Prüfsummenfehler"
          : detail.includes("Statuslänge") ? "Ungültige USB-Statuslänge"
          : "Ungültige CU-Antwort";
      }
      return reply;
    } catch (error) {
      const timeout = error.code === "CU_RESPONSE_TIMEOUT";
      if (stats) stats[timeout ? "timeouts" : "errors"]++;
      reason = timeout ? "CU-Zeitüberschreitung" : "USB-Abfrage fehlgeschlagen";
      throw error;
    } finally {
      if (valid()) this.desk?.health?.record(start, reply, reason, performance.now(), retry);
    }
  }

  async pollRegular(source, valid) {
    const vc = this.virtualController;
    // Manual gas pulses retain their immediate abort on the first failure.
    if (vc?.active) return this.readPoll(source, valid, vc.pitTest ? 220 : 125, !!vc.pitTest);
    if (!source.serial || source.transport !== source.serial)
      return this.readPoll(source, valid);
    const generation = source._connectionGeneration;
    const session = this.sessionService?.activeSessionId;
    let timeout;
    try {
      const reply = await this.readPoll(source, valid, 250, true);
      if (reply || !source.retryableStatus) return reply;
    } catch (error) {
      if (error.code !== "CU_RESPONSE_TIMEOUT") throw error;
      timeout = error;
    }
    const now = performance.now();
    if (!valid() || !source.isConnected() || generation !== source._connectionGeneration ||
        source.transport !== source.serial || session !== this.sessionService?.activeSessionId ||
        this.bots?.active || this.virtualController?.active || this.chaos?.monitor?.signal ||
        now - (this.lastStatusRetry ?? -Infinity) < 1000) {
      if (timeout) throw timeout;
      return;
    }
    this.lastStatusRetry = now;
    // A new read can deliver a real lap event. It is processed exactly once.
    return this.readPoll(source, valid, 150, true, true);
  }

  async pollDrivers(source, valid) {
    const bots = this.bots, run = bots.run;
    const generation = source._connectionGeneration;
    const stats = run && (run.usbStats ??= {
      polls: 0, timeouts: 0, invalid: 0, retries: 0, recovered: 0, errors: 0,
    });
    const read = (ms, retry = false) => this.readPoll(source, valid, ms, true, retry, stats);
    let first, timeout;
    try {
      first = await read(200);
    } catch (error) {
      if (error.code !== "CU_RESPONSE_TIMEOUT") throw error;
      timeout = error;
    }
    if (!valid()) return first;
    if (!timeout) bots.log?.poll(first, source);
    if (first || (!timeout && !source.retryableStatus) || !run || bots.run !== run ||
        source._connectionGeneration !== generation || !bots.usb || !bots.guard()) {
      if (timeout) throw timeout;
      return first;
    }
    const now = performance.now();
    if (now - (this.lastStatusRetry ?? -Infinity) < 1000) {
      if (timeout) throw timeout;
      return;
    }
    this.lastStatusRetry = now;
    // One fresh read only. Never replay a throttle, timer or button command.
    stats.retries++;
    const next = await read(125, true);
    if (valid() && next?.type === "status") stats.recovered++;
    if (valid()) bots.log?.poll(next, source);
    return next?.type === "status" ? next : undefined;
  }

  startPolling() {
    if (this._polling || !this.source) return;
    this._polling = true;
    const generation = ++this._pollGeneration;
    const source = this.source;
    const valid = () =>
      this._polling &&
      generation === this._pollGeneration &&
      source === this.source;
    const poll = async () => {
      this.pollTimer = null;
      if (!valid()) return;
      let result;
      try {
        // A previous generation may still be waiting for a BLE response.
        if (this._pollInFlight) await this._pollInFlight.catch(() => {});
        if (!valid()) return;
        if (source.poll && source.isConnected?.()) {
          const request = Promise.resolve().then(async () => {
            const driving = this.bots?.active;
            const reply = driving ? await this.pollDrivers(source, valid) : await this.pollRegular(source, valid);
            if (!driving && valid()) this.bots?.log?.poll(reply, source);
            if (!reply && valid()) this.bots?.stop("Ungültige CU-Antwort");
            if (!reply && valid())
              this.virtualController?.cancel("Ungültige CU-Antwort");
            if (!reply && valid())
              this.chaos?.monitor.fault("Ungültige CU-Antwort");
            if (reply?.type === "timer") await this._timerProcessing;
            return reply;
          });
          this._pollInFlight = request;
          try {
            result = await request;
          } finally {
            if (this._pollInFlight === request) this._pollInFlight = null;
          }
        }
      } catch (error) {
        if(valid())await this.bots?.stop(error.code === "CU_RESPONSE_TIMEOUT" ? "USB-Zeitüberschreitung" : "USB-Abfrage fehlgeschlagen");
        if (valid())
          this.virtualController?.cancel(
            "USB-Abfrage fehlgeschlagen · " + error.message,
          );
        if (valid()) this.chaos?.monitor.fault("CU-Abfrage: " + error.message);
        console.warn("[SyncService] Poll error:", error.message);
      }
      // Drain pending lap events promptly, then return to the normal status rate.
      if (valid())
        this.pollTimer = setTimeout(
          poll,
          result?.type === "timer" ? 0 : this.effectivePollInterval(),
        );
    };
    void poll();
  }

  stopPolling() {
    this._polling = false;
    this._pollGeneration++;
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = null;
  }

  // ==================== CU Control ====================

  /**
   * Prepare race - puts CU in L1 state and waits
   */
  async prepareRace() {
    if (!this.source) return;
    if (!this.source.start) return;

    // Stop polling and wait for any in-flight poll to settle
    this.stopPolling();
    if (this._pollInFlight) await this._pollInFlight.catch(() => {});

    // Send START — CU will respond with 'T' ack
    try { await this.source.start(); } finally { this.startPolling(); }
  }

  /**
   * Start race - triggers START button (advances lights or starts countdown)
   */
  async startRace() {
    if (!this.source) return;
    if (this.source.start) {
      await this.source.start();
    }
  }

  async stopRace({ pause = false } = {}) {
    if (!pause) await this.bots?.stopDrive?.("Stopp / ESC");
    if (!this.source) return;
    if (this.source.stopCars) {
      await this.source.stopCars();
    }
    if (this.source.pressEsc) {
      await this.source.pressEsc();
    } else if (this.source.stop) {
      await this.source.stop();
    }
  }

  async pressButton(button) {
    if (button === 1) await this.bots?.stopDrive?.("ESC");
    if (this.source?.pressButton) {
      await this.source.pressButton(button);
    }
  }

  setSectorTimingEnabled(enabled) {
    this.sectorTimingEnabled = enabled === true;
    this.sectors.reset();
    this.sectorSessionKey = null;
  }

  resetSectorTiming() {
    this.lastTimestamps.clear();
    this.sectors.reset();
    this.sectorSessionKey = null;
  }

  async reset() {
    this.ringPit.reset();
    await this.bots?.stop("CU-Reset");
    this.lastTimestamps.clear();
    this.sectors.reset();
    this.sectorSessionKey = null;
    this.io?.emit("cu:reset");
    if (this.source?.reset) {
      await this.source.reset();
    }
    if (this.source?.clearPosition) {
      await this.source.clearPosition();
    }
  }

  // ==================== Getters ====================

  getDeviceSnapshot() {
    const connected = this.isConnected();
    const simulator = this.source?.isSimulator === true;
    return {
      available: true,
      connected,
      deviceType: this.source
        ? simulator
          ? "simulator"
          : "controlUnit"
        : null,
      deviceAddress: this.source
        ? simulator
          ? "SIMULATOR"
          : this.source.address || null
        : null,
      raceEvents: this.raceEvents?.summary() || null,
      chaosPenalties: this.chaos?.view() || [],
      chaosChoice: this.chaos?.monitor.manual() || null,
      chaosWarning: this.bots?.faultWarning || this.chaos?.monitor.warning || null,
      lastStatus: connected ? this.cuStatus : null,
      lastStatusAt: connected ? this.lastStatusAt : null,
      serverTime: Date.now(),
      serverId: this.serverId,
      revision: this.revision,
      pollInterval: this.effectivePollInterval(),
    };
  }

  publishDevice() {
    this.revision++;
    this.io?.emit("cu:device", this.getDeviceSnapshot());
  }

  getCuStatus() {
    return this.cuStatus;
  }

  isConnected() {
    return this.source?.isConnected?.() || false;
  }

  getInfo() {
    return (
      this.source?.getInfo?.() || {
        version: "NOT CONNECTED",
        fuelMode: false,
        realMode: false,
        pitLane: false,
        lapCounter: false,
        numCars: 0,
      }
    );
  }

  getState() {
    return {
      connected: this.isConnected(),
      cuStatus: this.cuStatus,
      pollInterval: this.effectivePollInterval(),
    };
  }

  close() {
    this.stopPolling();
  }
}

export default SyncService;
