import { ChaosMonitor } from "./chaosMonitor.js";
const monitoring = { emergencyStop: false, stopDelayMs: 350 };
const transfer = {
  showExtraButton: true,
  extraEnabled: true,
  extraMode: "double",
  extraSeconds: 10,
  extraLaps: 1,
};
const phases = { practice: false, qualif: false, race: true };

export const defaults = {
  ...phases,
  ...transfer,
  ...monitoring,
  mode: "lap",
  percent: 50,
  laps: 1,
  minLapMs: 1000,
  repairSeconds: 10,
  trigger: "separate",
  windowMs: 750,
};

export function loadRules(value) {
  // Before per-session switches, the penalty only applied to races.
  const rules = { ...phases, ...monitoring, ...transfer, ...value };
  return validRules(rules) ? {...rules, trigger:"separate"} : { ...defaults, mode: "off" };
}

export function validRules(value) {
  const within = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
  return (
    value &&
    Object.keys(phases).every((key) => typeof value[key] === "boolean") &&
    ["off", "lap", "pit"].includes(value.mode) &&
    ["pit", "fuel", "separate"].includes(value.trigger) &&
    typeof value.showExtraButton === "boolean" &&
    typeof value.extraEnabled === "boolean" &&
    ["double", "custom"].includes(value.extraMode) &&
    within(value.extraSeconds, 1, 600) &&
    within(value.extraLaps, 1, 20) &&
    within(value.percent, 1, 99) &&
    within(value.laps, 1, 20) &&
    within(value.minLapMs, 0, 600000) &&
    within(value.repairSeconds, 1, 600) &&
    typeof value.emergencyStop === "boolean" &&
    within(value.stopDelayMs, 200, 1700) &&
    (!value.emergencyStop || value.stopDelayMs + 300 <= value.windowMs) &&
    within(value.windowMs, 50, 2000)
  );
}

export class ChaosPenalty {
  constructor(sync, rules, clock = () => performance.now()) {
    this.sync = sync;
    this.rules = rules;
    this.clock = clock;
    this.cars = new Map();
    this.monitor = new ChaosMonitor(this);
  }
  reset() {
    this.cars.clear();
    this.monitor.clear();
    this.previous = null;
  }
  disconnect() {
    this.monitor.clear();
    this.previous = null;
    for (const p of this.cars.values()) {
      p.repair = null;
      p.ready = false;
      p.visitFuel = null;
      p.line = null;
      p.retry = true;
    }
  }
  eligible() {
    const s = this.sync.sessionService,
      cu = this.sync.source;
    return (
      this.rules.mode !== "off" &&
      cu?.serial &&
      cu.transport === cu.serial &&
      cu.connected &&
      Object.hasOwn(phases, s?.currentPhase) &&
      this.rules[s.currentPhase] === true &&
      !!s.activeSessionId &&
      !!s.sessionConfig?.startedAt &&
      ["active", "finishing"].includes(s.sessionStatus) &&
      !s._finishing
    );
  }
  pitExcluded(id) {
    if (this.rules.mode !== "pit") return false;
    const d = this.sync.sessionService.getDriverByController(id);
    const cfg = this.sync.bots?.profiles?.get(d?.driverId);
    return !!cfg && cfg.mode !== "human";
  }
  driver(id) {
    if (this.pitExcluded(id)) return null;
    const s = this.sync.sessionService;
    const driver = s.getDriverByController(id);
    return driver && !driver._throttled && !s.hasDriverFinished(driver)
      ? driver
      : null;
  }
  timer({ controller: id, sector, timestamp }) {
    if (!this.eligible()) return false;
    if (sector === 3) {
      this.monitor.receive(id, timestamp);
      return true;
    }
    const p = this.cars.get(id);
    if (
      !p ||
      p.release ||
      sector !== 1 ||
      this.previous?.start !== 0 ||
      (this.rules.mode === "pit" && (p.visit || this.previous?.pitUncertain?.[id])) ||
      !this.driver(id)
    )
      return false;
    if (p.line == null || timestamp < p.line) p.line = timestamp;
    else if (timestamp > p.line && timestamp - p.line >= this.rules.minLapMs) {
      p.line = timestamp;
      if (this.rules.mode === "lap") {
        if (--p.left === 0) this.release(id);
      } else {
        const driver = this.driver(id);
        if (Number.isInteger(driver.totalLaps) && driver.totalLaps <= p.lastLap) return false;
        p.lastLap = driver.totalLaps;
        p.overdue++;
        const percent = [60, 40, 30][Math.min(2, p.overdue - 1)];
        const limit = Math.max(1, Math.floor(p.original * percent / 100));
        if (limit < p.limit) {
          p.limit = limit;
          this.write(p);
        } else this.sync.publishDevice();
      }
    }
    return false;
  }
  write(p) {
    // Programming speed while stopped can interrupt the CU light sequence.
    if (this.previous?.start !== 0 || p.busy) {
      p.retry = true;
      return;
    }
    if (!this.eligible() || !this.driver(p.id)) return;
    const restoring = p.release;
    p.busy = true;
    p.retry = false;
    const cu = this.sync.source;
    const requested = restoring ? p.original : p.limit;
    const target=()=>this.sync.raceEvents?.cap(p.id,requested)??requested;
    const value=target(), generation=cu._connectionGeneration;
    const valid=()=>this.cars.get(p.id)===p && this.eligible() && !!this.driver(p.id) &&
      this.sync.sessionService.activeSessionId===p.session && this.sync.source===cu &&
      cu._connectionGeneration===generation && this.previous?.start===0 &&
      this.sync.sessionService.sessionStatus!=="paused" && !cu._firmwareLease &&
      !!p.release===!!restoring && (restoring || p.limit===requested) && target()===value && cu.speedLevels?.get(p.id)!==0;
    cu.setSpeed(p.id,value,valid)
      .then(() => {
        p.error = false;
        this.sync.raceEvents?.applied?.(p.id,value);
        if (restoring && this.cars.get(p.id) === p && !p.retry)
          this.cars.delete(p.id);
      })
      .catch((err) => {
        p.error = true;
        p.retry = true;
        p.after = this.clock() + 1000;
        console.warn("[Chaos] Regler", p.id + 1, err.message);
      })
      .finally(() => {
        p.busy = false;
        this.sync.publishDevice();
      });
  }
  release(id) {
    const p = this.cars.get(id);
    if (!p || !this.eligible() || !this.driver(id)) return false;
    p.release = true;
    this.write(p);
    return true;
  }
  duration(withExtra = false) {
    const r = this.rules,
      pit = r.mode === "pit";
    const base = pit ? r.repairSeconds : r.laps;
    if (!withExtra) return base;
    return (
      base +
      (r.extraMode === "double" ? base : pit ? r.extraSeconds : r.extraLaps)
    );
  }
  apply(id, withExtra = false) {
    const driver = this.driver(id),
      cu = this.sync.source,
      s = this.sync.sessionService;
    if (driver) {
      const original =
        this.cars.get(id)?.original ??
        this.sync.raceEvents?.original(id) ??
        cu.speedLevels?.get(id) ??
        Math.max(
          1,
          Math.min(10, Math.round((driver.car?.maxSpeed ?? 100) / 10)),
        );
      if (original > 0) {
        const limit = Math.max(
          1,
          Math.floor((original * this.rules.percent) / 100),
        );
        const previous = this.rules.mode === "pit" ? this.cars.get(id) : null;
        const p = {
          id,
          original,
          limit: Math.min(limit, previous?.limit ?? limit),
          overdue: previous?.overdue ?? 0,
          lastLap: driver.totalLaps,
          line: previous?.line,
          violations: previous?.violations ?? 0,
          left:
            this.rules.mode === "lap"
              ? this.duration(withExtra)
              : this.rules.laps,
          seconds:
            this.rules.mode === "pit"
              ? this.duration(withExtra)
              : this.rules.repairSeconds,
          session: s.activeSessionId,
        };
        this.cars.set(id, p);
        this.write(p);
        return p;
      }
    }
  }
  status(status) {
    const prev = this.previous,
      now = this.clock(),
      s = this.sync.sessionService;
    this.previous = status;
    if (!s?.activeSessionId || s._finishing || !s.isActive()) {
      this.reset();
      return;
    }
    if (!this.eligible()) {
      this.disconnect();
      this.previous = status;
      return;
    }
    this.monitor.status(prev, status, now);
    for (const [id, p] of this.cars) {
      if (p.session !== s.activeSessionId || !this.driver(id)) {
        this.cars.delete(id);
        continue;
      }
      const green = status.start === 0;
      if (green && prev?.start !== 0) p.retry = true;
      if (green && p.retry && !p.busy && (!p.after || now >= p.after))
        this.write(p);
      if (p.release || this.rules.mode !== "pit") continue;
      if (status.pitUncertain?.[id]) {
        p.ready = p.visit = p.refuelled = false;
        p.repair = p.visitFuel = p.lastSample = null;
        continue;
      }
      this.repairVisit(p, status, prev, now);
    }
  }
  // The CU owns refuelling. Validate the entire visit before restoring speed.
  repairVisit(p, status, prev, now) {
    const id = p.id,
      pit = status.pit?.[id];
    const previousSample = p.lastSample;
    const continuous =
      prev?.start === 0 && prev.mode & 4 && now - p.lastSample <= 1500;
    p.lastSample = now;
    if (
      !continuous ||
      status.start !== 0 ||
      !(status.mode & 4) ||
      typeof pit !== "boolean"
    ) {
      p.repair = null;
      p.ready = false;
    }
    if (status.start !== 0 || !(status.mode & 4) || typeof pit !== "boolean")
      return;
    if (!pit && !p.visit) return;
    if (pit) p.visit = true;
    const valid = (v) => Number.isInteger(v) && v >= 0 && v <= 15;
    const fuel = status.fuel?.[id],
      before =
        p.visitFuel ?? (prev?.mode & 1 && now - previousSample <= 1500 ? prev.fuel?.[id] : null);
    if (!(status.mode & 1)) p.visitFuel = null;
    else if (valid(fuel)) p.visitFuel = fuel;
    if (
      status.mode & 1 &&
      valid(fuel) &&
      valid(before) &&
      fuel > before &&
      !p.refuelled
    ) {
      p.refuelled = true;
      p.violations++;
      p.ready = false;
      p.repair = null;
      this.monitor.log(
        "Tankanstieg beim Reparaturstopp – Reparatur erneut erforderlich",
        id,
      );
    }
    if (!pit) {
      const completed = p.ready && !p.refuelled;
      p.visit = false;
      p.visitFuel = null;
      p.refuelled = false;
      p.ready = false;
      p.repair = null;
      if (completed) this.release(id);
      return;
    }
    if (p.refuelled) return;
    p.repair ??= now;
    p.ready = now - p.repair >= p.seconds * 1000;
  }
  view() {
    return Array.from(this.cars.values(), (p) => {
      const byLap = this.rules.mode === "lap";
      const elapsed = p.repair == null ? 0 : p.lastSample - p.repair;
      const seconds = Math.max(0, Math.ceil(p.seconds - elapsed / 1000));
      let label;
      if (p.error) label = "CU-Fehler · neuer Versuch";
      else if (p.release) label = "Freigabe läuft";
      else if (p.refuelled) label = "Getankt · Reparatur beim nächsten Stopp";
      else if (p.ready) label = "Fertig · ohne Tanken ausfahren";
      else if (p.visit && p.repair != null)
        label = "Reparatur · " + seconds + " s · nicht tanken";
      else if (byLap)
        label =
          (p.line == null ? "Ab Start/Ziel · " : "Noch ") + p.left + " Rd.";
      else {
        label = "Boxenstopp · " + seconds + " s · nicht tanken";
        if (p.overdue) label += " · " + p.overdue + " Rd. offen · Stufe " + p.limit + "/" + p.original;
      }
      return {
        sessionId: p.session,
        controller: p.id,
        limit: p.limit,
        original: p.original,
        ...(!byLap && {pitPenalty: {
          overdue: p.overdue, seconds: p.seconds, limit: p.limit,
          violations: p.violations,
          state: p.release ? "release" : p.refuelled ? "invalid" : p.ready ? "ready"
            : p.repair != null ? "repair" : "due"
        }}),
        remainingLaps: byLap ? p.left : null,
        remainingSeconds: byLap ? null : seconds,
        waitingForLine: byLap && p.line == null,
        separateVisit: Boolean(p.visit),
        repairing: !byLap && p.repair != null && !p.ready && !p.release,
        pending: Boolean(p.release || p.error),
        label,
      };
    });
  }
}
