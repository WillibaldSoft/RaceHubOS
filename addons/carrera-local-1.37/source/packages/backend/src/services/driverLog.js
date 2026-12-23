// CU timestamps measure sectors. Local monotonic time only locates commands
// relative to receipt of the most recent crossing.
export class DriverLog {
  constructor(drivers) {
    this.d = drivers;
    this.rows = [];
    this.trace = [];
    this.pending = new Map();
    this.last = new Map();
    this.until = 0;
  }
  get active() {
    return this.until > this.d.clock();
  }
  reset(reason) {
    for (const lap of this.pending.values())
      this.push({ ...lap, invalid: reason });
    this.pending.clear();
    this.last.clear();
  }
  push(row) {
    this.rows.push(row);
    if (this.rows.length > 300) this.rows.shift();
  }
  control(action) {
    if (action === "clear") {
      this.reset();
      this.rows = [];
      this.trace = [];
      this.until = 0;
    } else if (action === "start") {
      this.reset("Neustart");
      this.statusKey = null;
      this.until = this.d.clock() + 3600000;
    } else if (action === "stop") {
      this.reset("Aufzeichnung beendet");
      this.until = 0;
    } else throw Error("Unbekannte Aktion");
  }
  view() {
    if (!this.active && this.pending.size) this.reset("Zeitlimit");
    return {
      active: this.active,
      seconds: Math.max(0, Math.ceil((this.until - this.d.clock()) / 1000)),
      rows: this.rows,
      trace: this.trace,
    };
  }
  poll(reply, source) {
    if (!this.active || !this.d.usb) return;
    const key =
      reply?.type === "status"
        ? JSON.stringify([
            reply.start,
            reply.mode,
            reply.pit,
            this.d.sync.cuStatus?.pit,
          ])
        : null;
    if (key && key === this.statusKey) return;
    this.statusKey = key;
    this.trace.push({
      at: Date.now(),
      session: this.d.s?.activeSessionId,
      hex: source.lastPollHex,
      filteredPit:
        reply?.type === "status" ? this.d.sync.cuStatus?.pit : undefined,
      reply: reply || null,
      error: source.lastParseError,
    });
    if (this.trace.length > 500) this.trace.shift();
  }
  status(status) {
    if (!this.active) return;
    if (status.start !== 0) {
      this.reset("CU-Unterbrechung");
      return;
    }
    for (const [id, row] of this.pending)
      if (status.pit?.[id] || this.d.sync.chaos?.cars.has(id))
        row.invalid = "Box / Strafe";
  }
  command(commands, at) {
    if (!this.active) return;
    for (const { id, gas, zone, lane = false } of commands) {
      const old = this.last.get(id);
      if (old?.gas === gas && old.zone === zone && old.lane === lane) continue;
      this.last.set(id, { gas, zone, lane });
      const row = this.pending.get(id);
      if (!row || !row.profile) continue;
      if (row.events.length >= 100) {
        row.invalid = "Ereignislimit";
        continue;
      }
      const ms = Math.round(at - (row.splitAt ?? row.at));
      const change = old?.gas !== gas;
      row.events.push({
        sector: row.splitAt == null ? 1 : 2,
        ms,
        gas,
        zone,
        lane,
        change,
      });
      if (row.splitAt != null && zone === "K1 · Boxeneinfahrt") {
        row.k1Ms = ms;
        row.k1Reduced = !!old && old.gas > gas;
      }
    }
  }
  timer({ controller: id, sector, timestamp: t }) {
    if (!this.active) return;
    if (sector === 3) {
      this.reset("Chaos");
      return;
    }
    const d = this.d,
      s = d.s;
    if (
      !d.usb ||
      !s?.virtualTrack?.ring ||
      !["active", "finishing"].includes(s.sessionStatus) ||
      d.sync.cuStatus?.start !== 0 ||
      !s.sessionConfig?.startedAt ||
      ![1, 2].includes(sector) ||
      !Number.isInteger(t) ||
      t <= 0
    )
      return;
    const driver = s.sessionDrivers.find(
      (x) => x.controller === id && x.driverId,
    );
    if (!driver) return;
    const bot =
      d.run &&
      !d.run.waiting &&
      d.cars.find((c) => c.id === id && c.cfg.mode !== "human");
    const now = d.clock(),
      row = this.pending.get(id);
    if (!row && sector === 2) return;
    if (row) {
      if (
        row.session !== s.activeSessionId ||
        row.driver !== driver.driverId ||
        row.car !== driver.carId ||
        !!bot !== !!row.profile
      )
        row.invalid = "Wechsel";
      if (t === row.start || t === row.split) return;
      if (sector === 2) {
        if (row.split || t <= row.start) row.invalid = "Sensorfolge";
        row.split = t;
        row.splitAt = now;
        return;
      }
      row.s1 = row.split - row.start;
      row.s2 = t - row.split;
      row.lap = t - row.start;
      if (
        !row.split ||
        row.s1 < 800 ||
        row.s2 < 800 ||
        row.s1 > 20000 ||
        row.s2 > 20000
      )
        row.invalid = "Zwischenzeit fehlt oder unplausibel";
      if (row.events.some((e) => e.zone === "Lernfahrt"))
        row.invalid ||= "Lernfahrt";
      this.push(row);
    }
    if (driver._throttled || s.hasDriverFinished(driver)) {
      this.pending.delete(id);
      return;
    }
    const initial = bot && this.last.get(id);
    this.pending.set(id, {
      session: s.activeSessionId,
      track: s.virtualTrack.name,
      driver: driver.driverId,
      car: driver.carId,
      name: driver.driver?.name || "R" + (id + 1),
      slot: id + 1,
      profile: bot ? bot.cfg : null,
      start: t,
      at: now,
      date: new Date().toISOString(),
      events: initial ? [{ ...initial, sector: 1, ms: 0, change: false }] : [],
    });
  }
}
