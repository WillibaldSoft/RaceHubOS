import { randomUUID } from "node:crypto";

// Channel 3 is reserved for the adapter. A status edge, never a command
// acknowledgement, confirms a stop. The same edge can be consumed only once.
export class ChaosMonitor {
  constructor(owner) {
    this.owner = owner;
    this.events = [];
    this.clear();
  }
  clear() {
    this.signal = null;
    this.stop = null;
    this.lastAt = null;
    this.seen = new Set();
    this.blocked = false;
    this.warning = null;
  }
  log(message, id = null, delay = null) {
    this.events.unshift({
      time: new Date().toISOString(),
      controller: id,
      message,
      delayMs: delay == null ? null : Math.round(delay),
    });
    this.events.length = Math.min(100, this.events.length);
  }
  fault(message) {
    if (this.signal || this.owner.eligible())
      this.log(message, this.signal?.id);
    if (this.signal)
      this.warning = {
        token: randomUUID(),
        message: "CU-Antwort fehlt. Stopp an der Bahn prüfen.",
      };
    this.signal = null;
    this.stop = null;
    this.lastAt = null;
    // Preserve the interlock only after an attempted command.
  }
  snapshot() {
    const { sync, rules } = this.owner;
    return {
      active: this.owner.eligible(),
      emergencyStop: rules.emergencyStop,
      pollMs: sync.effectivePollInterval(),
      events: this.events,
    };
  }
  manual() {
    const o = this.owner;
    if (
      !this.stop ||
      this.stop.claimed ||
      !o.eligible() ||
      o.previous?.start !== 1 ||
      o.clock() - this.stop.at < o.rules.windowMs ||
      o.clock() - this.lastAt > 500
    )
      return null;
    return {
      token: this.stop.token,
      drivers: Array.from({ length: 6 }, (_, id) => id)
        .filter((id) => o.driver(id))
        .map((id) => ({ id, name: o.driver(id).driver?.name })),
    };
  }
  assign(token, id) {
    const choice = this.manual();
    if (
      !choice ||
      choice.token !== token ||
      !choice.drivers.some((d) => d.id === id)
    )
      return false;
    this.stop.claimed = true;
    this.log("Manuell zugeordnet", id);
    this.owner.apply(id);
    return true;
  }
  match(id, delay, message) {
    this.stop.claimed = true;
    this.signal = null;
    this.log(message, id, delay);
    this.owner.apply(id);
  }
  receive(id, timestamp) {
    const o = this.owner,
      now = o.clock(),
      key = id + ":" + timestamp;
    if (this.seen.has(key)) {
      this.log("Doppelte Meldung ignoriert", id);
      return;
    }
    this.seen.add(key);
    if (this.seen.size > 64) this.seen.delete(this.seen.values().next().value);
    if (!o.driver(id)) {
      this.log("Kein aktiver Fahrer für diese ID", id);
      if (this.signal) this.signal.ambiguous = true;
      return;
    }
    if (o.previous?.start === 1 && this.stop) {
      const age = now - this.stop.at;
      if (!this.stop.claimed && !this.stop.ambiguous && age <= o.rules.windowMs)
        this.match(id, age, "Regler-ID nach CU-Stopp erkannt");
      else this.log("Verspätete oder bereits zugeordnete ID", id);
      return;
    }
    if (
      o.previous?.start !== 0 ||
      this.lastAt == null ||
      now - this.lastAt > 500
    ) {
      this.log("Kein frischer Fahrstatus", id);
      return;
    }
    if (this.signal) {
      if (this.signal.id !== id) {
        this.signal.ambiguous = true;
        this.log("Mehrere IDs – keine automatische Zuordnung", id);
      } else this.log("Weitere Meldung desselben Reglers", id);
      return;
    }
    this.warning = null;
    this.signal = {
      id,
      at: now,
      session: o.sync.sessionService.activeSessionId,
      sequence: o.sync.source.buttonSequence,
      green: 0,
    };
    this.log(
      this.blocked
        ? "Kanal 3 empfangen – Software-Stopp bis CU-Stopp gesperrt"
        : "Kanal 3 empfangen",
      id,
    );
  }
  status(prev, status, now) {
    const o = this.owner,
      signal = this.signal,
      windowMs = o.rules.windowMs;
    const gap = this.lastAt == null ? Infinity : now - this.lastAt;
    this.lastAt = now;
    if (status.start === 1 && prev?.start === 0) {
      this.warning = null;
      this.stop = {
        at: now,
        token: randomUUID(),
        ambiguous: signal?.ambiguous,
      };
      this.signal = null;
      this.blocked = false;
      if (
        signal &&
        !signal.ambiguous &&
        signal.session === o.sync.sessionService.activeSessionId &&
        now - signal.at <= windowMs &&
        o.driver(signal.id)
      ) {
        this.match(
          signal.id,
          now - signal.at,
          signal.sent
            ? "CU-Stopp nach Softwarebefehl bestätigt"
            : "CU-Stopp bestätigt",
        );
      } else {
        this.log("CU-Stopp ohne eindeutige ID", null);
      }
      return;
    }
    if (status.start === 1) {
      if (
        this.stop &&
        !this.stop.claimed &&
        !this.stop.reported &&
        now - this.stop.at >= windowMs
      ) {
        this.stop.reported = true;
        this.log("Keine eindeutige ID – manuelle Zuordnung möglich");
      }
      return;
    }
    if (this.stop && prev?.start === 1 && status.start === 0) {
      this.log(
        "CU meldet direkt wieder Fahrt ohne Startampel",
        null,
        now - this.stop.at,
      );
      this.warning = {
        token: randomUUID(),
        message: "CU meldet wieder Fahrt ohne Startampel. Bahn prüfen.",
      };
    }
    this.stop = null;
    if (status.start !== 0 || prev?.start !== 0) {
      this.signal = null;
      this.blocked = false;
      return;
    }
    if (!signal) return;
    const age = now - signal.at;
    if (
      age > windowMs ||
      signal.session !== o.sync.sessionService.activeSessionId
    ) {
      this.warning = {
        token: randomUUID(),
        message:
          "Regler " +
          (signal.id + 1) +
          ": Kein CU-Stopp bestätigt. Bahn prüfen.",
      };
      this.log(
        signal.sent
          ? "Software-Stopp nicht bestätigt – CU prüfen"
          : "Kein CU-Stopp im Zeitfenster",
        signal.id,
        age,
      );
      this.signal = null;
      return;
    }
    if (
      !o.rules.emergencyStop ||
      signal.sent ||
      signal.ambiguous ||
      this.blocked
    )
      return;
    if (!signal.unsafe && (gap > 300 || !o.driver(signal.id))) {
      signal.unsafe = true;
      this.log(
        "Notstopp unterdrückt – Statuslücke oder Fahrer inaktiv",
        signal.id,
      );
    }
    if (signal.unsafe || ++signal.green < 2 || age < o.rules.stopDelayMs)
      return;
    const cu = o.sync.source;
    signal.sent = true;
    this.blocked = true;
    this.log("Software-Stopp angefordert", signal.id, age);
    // Never queue a second press, even if the acknowledgement is lost.
    cu.chaosStop(
      () =>
        this.signal === signal &&
        !signal.ambiguous &&
        o.eligible() &&
        o.sync.source === cu &&
        cu.buttonSequence === signal.sequence &&
        signal.session === o.sync.sessionService.activeSessionId &&
        o.previous?.start === 0 &&
        o.clock() - now < 80 &&
        !!o.driver(signal.id),
    ).catch((error) =>
      this.log("Stoppbefehl fehlgeschlagen: " + error.message, signal.id),
    );
  }
}
