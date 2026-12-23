import { randomUUID } from "node:crypto";

// V339 cmd_ctl_table_set reads six pairs. 00 means physical input,
// nonzero pairs override it. SerialService adds the quote and dollar.
export const RELEASE = "C000000000000";
export function controllerFrame(slot, gas, lane) {
  if (
    !Number.isInteger(slot) ||
    slot < 1 ||
    slot > 6 ||
    !Number.isInteger(gas) ||
    gas < 0 ||
    gas > 15 ||
    typeof lane !== "boolean"
  )
    throw Error("Regler, Gas oder Weichentaste ungültig");
  const pairs = Array(6).fill("00");
  pairs[slot - 1] = String.fromCharCode(48 + gas) + (lane ? "1" : "0");
  return "C" + pairs.join("");
}
export class VirtualController {
  constructor(sync, clock = () => performance.now()) {
    this.sync = sync;
    this.clock = clock;
    this.events = [];
    this.phase = "idle";
  }
  get active() {
    return this.phase !== "idle";
  }
  usb() {
    const cu = this.sync.source;
    return !!(
      cu?.connected &&
      cu.serial &&
      cu.transport === cu.serial &&
      !cu._firmwareLease
    );
  }
  free() {
    return (
      this.usb() &&
      !this.sync.bots?.active &&
      !this.sync.bots?.releasing &&
      !this.sync.bots?.checking &&
      !this.sync.sessionService?.isActive() &&
      !this.sync.chaos?.cars?.size
    );
  }
  same() {
    return (
      this.cu === this.sync.source &&
      this.usb() &&
      this.generation === this.cu._connectionGeneration
    );
  }
  green() {
    return (
      this.same() &&
      this.free() &&
      this.sync.cuStatus?.start === 0 &&
      this.clock() - this.at < 350
    );
  }
  log(message) {
    this.events.unshift({ time: new Date().toISOString(), message });
    if (this.events.length > 30) this.events.pop();
  }
  view() {
    return {
      usb: this.usb(),
      free: this.free(),
      phase: this.phase,
      version: this.version,
      green: this.green(),
      slot: this.slot,
      token: this.phase === "ready" ? this.token : null,
      events: this.events,
      warning: this.warning,
      ackMs: this.ackMs,
    };
  }
  status(status) {
    this.at = this.clock();
    if (this.active && (!this.free() || status.start !== 0))
      this.cancel("CU-Stopp oder Sitzungswechsel");
  }
  disconnect() {
    if (!this.active) return;
    if (this.sent) this.warning = "USB getrennt · Fahrzeug an der Bahn prüfen!";
    this.end("Verbindung beendet");
  }
  end(message) {
    clearTimeout(this.timer);
    clearTimeout(this.expiry);
    this.token = null;
    this.phase = "idle";
    this.sent = false;
    this.log(message);
  }
  async pair(slot, onlyCar) {
    const lane = controllerFrame(slot, 0, true);
    if (onlyCar !== true) throw Error("Nur ein Auto auf der Bahn bestätigen.");
    if (
      this.active ||
      !this.free() ||
      this.sync.sessionService?.activeSessionId
    )
      throw Error(
        "Zum Anlernen eine freie USB-CU ohne laufende Sitzung verwenden.",
      );
    const cu = (this.cu = this.sync.source);
    this.generation = cu._connectionGeneration;
    this.phase = "pairing";
    this.slot = slot;
    this.warning = null;
    const token = (this.token = randomUUID());
    const valid = () =>
      this.token === token &&
      this.phase === "pairing" &&
      this.same() &&
      this.free() &&
      !this.sync.sessionService?.activeSessionId &&
      this.sync.cuStatus?.start === 0 &&
      this.clock() - this.at < 900;
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    try {
      if ((await cu.version()) !== "5339" || !valid())
        throw Error("CU 5339 und aktueller Status erforderlich.");
      await cu.controllerFrame(RELEASE, valid);
      await cu.codeForPairing(valid);
      await wait(300);
      await cu.controllerFrame(lane, () => {
        if (!valid()) return false;
        this.sent = true;
        return true;
      });
      await wait(250);
      if (!valid()) throw Error("Codierung unterbrochen. CU prüfen.");
      await this.release(true);
      if (this.warning) throw Error(this.warning);
      this.log(
        "CODE und Weichentaste für Regler " + slot + " gesendet. LED prüfen.",
      );
    } finally {
      if (this.token === token) await this.cancel("Anlernen abgebrochen");
      else if (this.phase === "release") await this.pending;
    }
  }
  async check() {
    if (this.active || !this.free())
      throw Error("Freie USB-CU ohne laufende Sitzung erforderlich.");
    const cu = (this.cu = this.sync.source);
    this.generation = cu._connectionGeneration;
    this.phase = "checking";
    this.ackMs = this.version = this.slot = null;
    const token = (this.token = randomUUID());
    const valid = () =>
      this.token === token &&
      this.phase === "checking" &&
      this.same() &&
      this.free();
    try {
      const version = await cu.version();
      if (!valid()) throw Error("Prüfung abgebrochen");
      this.version = version;
      if (version !== "5339") throw Error("Nur CU 5339 wird unterstützt.");
      const start = this.clock();
      await cu.controllerFrame(RELEASE, valid);
      if (!valid()) throw Error("Prüfung abgebrochen");
      this.ackMs = Math.round(this.clock() - start);
      this.warning = null;
      this.phase = "ready";
      this.log(
        "CU 5339 · C-Antwort nach " +
          this.ackMs +
          " ms · alle Plätze freigegeben",
      );
      this.renew();
    } catch (e) {
      if (this.token === token)
        this.end("Prüfung fehlgeschlagen · " + e.message);
      throw e;
    }
  }
  renew() {
    clearTimeout(this.expiry);
    this.expiry = setTimeout(
      () => this.cancel("Diagnose nach 2 Minuten beendet"),
      120000,
    );
    this.expiry.unref();
  }
  async pulse({ token, slot, gas, lane, ms, confirmed }) {
    const frame = controllerFrame(slot, gas, lane);
    if (
      this.phase !== "ready" ||
      token !== this.token ||
      !this.green() ||
      confirmed !== true ||
      frame === RELEASE ||
      ![150, 250, 500].includes(ms)
    )
      throw Error("Test nicht freigegeben. Fahrstatus und Eingaben prüfen.");
    const cu = this.cu,
      id = (this.token = randomUUID()),
      queued = this.clock();
    this.slot = slot;
    this.phase = "pulse";
    try {
      await cu.controllerFrame(frame, () => {
        if (
          this.phase !== "pulse" ||
          id !== this.token ||
          !this.green() ||
          this.clock() - queued > 100
        )
          return false;
        this.sent = true;
        this.timer = setTimeout(() => void this.release(false), ms);
        this.timer.unref();
        this.log(
          "Regler " +
            slot +
            " · Gas " +
            gas +
            "/15" +
            (lane ? " · Weiche" : "") +
            " · " +
            ms +
            " ms",
        );
        return true;
      });
      if (this.token === id) this.log("CU-Antwort auf Impuls");
    } catch (e) {
      if (this.token === id)
        await this.cancel("Fehler beim Impuls · " + e.message);
      throw e;
    }
  }
  cancel(reason = "Diagnose beendet") {
    if (!this.active) return;
    if (this.phase === "release") {
      this.finish = true;
      return this.pending;
    }
    if (!this.sent) {
      this.end(reason);
      return;
    }
    this.log(reason);
    return this.release(true);
  }
  release(finish) {
    clearTimeout(this.timer);
    this.finish = finish;
    this.phase = "release";
    const token = (this.token = randomUUID());
    const valid = () =>
      this.token === token && this.same() && this.phase === "release";
    this.pending = this.cu
      .controllerFrame(RELEASE, valid)
      .then(() => {
        if (!valid()) return;
        this.sent = false;
        this.log("C-Antwort · zurück am Handregler");
        if (this.finish || !this.green()) this.end("Diagnose beendet");
        else {
          this.phase = "ready";
          this.renew();
        }
      })
      .catch(() => {
        if (this.token !== token) return;
        this.warning =
          "Rückgabe nicht bestätigt · sofort an der CU anhalten und Regler prüfen!";
        this.end(this.warning);
      });
    return this.pending;
  }
}
