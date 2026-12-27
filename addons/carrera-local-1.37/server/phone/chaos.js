import { randomUUID } from "node:crypto";

// START is a toggle. A second press can restart the lights, so never retry.
export class PhoneChaos {
  constructor(session, sync, clock = () => performance.now()) {
    this.s = session;
    this.sync = sync;
    this.clock = clock;
    this.tickets = new Map();
  }
  status(status) {
    const session = this.s.activeSessionId;
    if (this.session !== session || !this.s.isActive()) {
      this.pending = null;
      this.session = session;
      this.tickets.clear();
    }
    if (status.start !== 0) this.tickets.clear();
    if (status.start === 1) this.pending = null;
  }
  ready(d) {
    const { s, sync } = this,
      cu = sync.source,
      m = sync.chaos?.monitor;
    return (
      s.activeSessionId &&
      s.sessionConfig?.startedAt &&
      !s._finishing &&
      ["active", "finishing"].includes(s.sessionStatus) &&
      ["practice", "qualif", "race"].includes(s.currentPhase) &&
      d.driverId &&
      !s.hasDriverFinished(d) &&
      cu?.connected &&
      cu.serial &&
      cu.transport === cu.serial &&
      typeof cu.chaosStop === "function" &&
      sync.cuStatus?.start === 0 &&
      Date.now() - sync.lastStatusAt < 450 &&
      !m?.blocked &&
      !m?.signal
    );
  }
  view(d) {
    this.lastView = Date.now();
    const now = this.clock();
    if (this.pending)
      return {
        state:
          this.pending.failed || now - this.pending.at > 1200
            ? "fault"
            : "pending",
      };
    if (
      this.sync.cuStatus?.start === 1 &&
      this.sync.isConnected() &&
      Date.now() - this.sync.lastStatusAt < 650
    )
      return { state: "stopped" };
    if (!this.ready(d)) return { state: "off" };
    for (const [key, t] of this.tickets)
      if (now - t.at > 2200) this.tickets.delete(key);
    const key = randomUUID();
    this.tickets.set(key, {
      at: now,
      session: this.s.activeSessionId,
      id: d.driverId,
      controller: d.controller,
      cu: this.sync.source,
      sequence: this.sync.source.buttonSequence,
    });
    if (this.tickets.size > 128)
      this.tickets.delete(this.tickets.keys().next().value);
    return { state: "ready", key };
  }
  vehicleFault(d, reason) {
    if (this.pending || !this.ready(d) || this.s.getDriverByController(d.controller)?.driverId !== d.driverId) return false;
    const cu = this.sync.source;
    return this.send(d, {
      session: this.s.activeSessionId, id: d.driverId, controller: d.controller,
      cu, sequence: cu.buttonSequence,
    }, reason);
  }
  request(d, key) {
    const t = this.tickets.get(key),
      { s, sync } = this,
      now = this.clock();
    if (
      !t ||
      this.pending ||
      t.id !== d.driverId ||
      t.controller !== d.controller ||
      now - t.at > 2200 ||
      t.session !== s.activeSessionId ||
      t.cu !== sync.source ||
      t.sequence !== t.cu.buttonSequence ||
      !this.ready(d)
    )
      return false;
    return this.send(d, t);
  }
  send(d, t, reason) {
    const { s, sync } = this, now = this.clock();
    this.tickets.clear();
    this.session = t.session;
    const pending = (this.pending = { at: now });
    const owner = sync.chaos,
      m = owner?.monitor;
    t.cu
      .chaosStop(() => {
        if (
          this.pending !== pending ||
          this.clock() - now >= 80 ||
          s.activeSessionId !== t.session ||
          sync.source !== t.cu ||
          !this.ready(d) ||
          s.getDriverByController(t.controller)?.driverId !== t.id
        )
          return false;
        if (owner?.eligible() && (owner.driver(t.controller) || (reason && owner.pitExcluded(t.controller)))) {
          m.signal = {
            id: t.controller,
            session: t.session,
            at: owner.clock(),
            sent: true,
            vehicleFault: !!reason,
            sequence: t.sequence,
          };
          m.blocked = true;
        }
        m?.log(reason || "Chaos über Fahrerdisplay angefordert", t.controller);
        return true;
      })
      .catch(() => {
        pending.failed = true;
        m?.log(reason ? "Fahrzeug-Chaos nicht bestätigt – CU prüfen" : "Handy-Chaos nicht bestätigt – CU prüfen", t.controller);
      });
    // Queue neutral immediately after START, independently of its acknowledgement.
    if (!reason && sync.bots?.active)
      sync.bots.interrupt("Handy-Chaos · nächste Startampel abwarten");
    return true;
  }
}
