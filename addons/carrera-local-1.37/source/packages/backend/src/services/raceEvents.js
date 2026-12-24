export const defaults = {
  enabled: false,
  practice: true,
  qualif: false,
  race: true,
  rain: true,
  engine: true,
  puncture: true,
  minSeconds: 60,
  maxSeconds: 150,
  rainSeconds: 120,
  tyreSeconds: 6,
  repairSeconds: 10,
  percent: 70,
};
const titles = {
  wet: "Regenreifen",
  dry: "Trockenreifen",
  engine: "Motor reparieren",
  puncture: "Reifenschaden beheben",
};
export function parseEvents(value) {
  const cfg = {};
  for (const key of Object.keys(defaults)) {
    const x = value?.[key],
      min = key === "percent" ? 10 : key === "minSeconds" ? 10 : 1,
      max = key === "percent" ? 90 : 3600;
    if (
      typeof defaults[key] === "boolean"
        ? typeof x !== "boolean"
        : !Number.isInteger(x) || x < min || x > max
    )
      throw Error("Ungültige Ereigniseinstellung: " + key);
    cfg[key] = x;
  }
  if (
    cfg.maxSeconds < cfg.minSeconds ||
    (cfg.enabled &&
      (!(cfg.rain || cfg.engine || cfg.puncture) ||
        !(cfg.practice || cfg.race || cfg.qualif)))
  )
    throw Error("Fahrmodus, Ereignis und Zeitabstände prüfen.");
  return cfg;
}
export class RaceEvents {
  constructor(
    sync,
    rules = defaults,
    clock = () => performance.now(),
    random = Math.random,
  ) {
    this.sync = sync;
    this.clock = clock;
    this.random = random;
    this.rules = rules;
    this.reset();
  }
  reset() {
    this.cars = new Map();
    this.session = null;
    this.last = null;
    this.green = false;
    this.elapsed = 0;
    this.wetUntil = 0;
    this.next = Infinity;
    this.busy = false;
    this.ended = false;
  }
  end() {
    this.ended = true;
    this.wetUntil = 0;
    this.next = Infinity;
    for (const c of this.cars.values()) {
      c.fault = c.task = null;
      c.working = c.wet = false;
      c.ms = 0;
      c.message = null;
    }
  }
  summary() {
    if (
      !this.enabled ||
      !this.s.isActive() ||
      this.session !== this.s.activeSessionId
    )
      return null;
    const cars = [...this.cars.keys()]
      .map((id) => this.view(id))
      .filter(Boolean);
    if (
      this.ended &&
      !cars.some((c) => c.error || c.pending || this.cars.get(c.id).changed)
    )
      return null;
    return {
      session: this.session,
      rain: this.raining,
      ended: this.ended,
      cars,
    };
  }
  schedule() {
    const r = this.rules;
    this.next =
      this.elapsed +
      1000 * (r.minSeconds + this.random() * (r.maxSeconds - r.minSeconds));
  }
  get raining() {
    return this.elapsed < this.wetUntil;
  }
  get s() {
    return this.sync.sessionService;
  }
  get enabled() {
    return (
      this.rules.enabled &&
      ["practice", "qualif", "race"].includes(this.s?.currentPhase) &&
      this.rules[this.s.currentPhase]
    );
  }
  eligible(d) {
    const profile = this.sync.bots?.profiles?.get(d.driverId);
    return (
      d.driverId &&
      (!profile || profile.mode === "human") &&
      !d._throttled &&
      !this.s.hasDriverFinished(d)
    );
  }
  original(id) {
    return this.cars.get(id)?.base;
  }
  cap(id, value) {
    const c = this.cars.get(id);
    return c &&
      this.session === this.s.activeSessionId &&
      (c.fault || (this.raining && !c.wet))
      ? Math.min(
          value,
          Math.max(1, Math.floor((c.base * this.rules.percent) / 100)),
        )
      : value;
  }
  options(c) {
    const keys = [];
    if (this.raining !== c.wet) keys.push(this.raining ? "wet" : "dry");
    if (c.fault) keys.push(c.fault);
    return keys;
  }
  duration(task) {
    return task === "engine"
      ? this.rules.repairSeconds
      : this.rules.tyreSeconds;
  }
  choose(d, task) {
    const c = this.cars.get(d.controller);
    if (
      this.ended ||
      !c ||
      !this.enabled ||
      this.session !== this.s.activeSessionId ||
      c.driver !== d.driverId ||
      !this.eligible(d) ||
      !this.options(c).includes(task)
    )
      throw Error("Arbeit nicht verfügbar");
    if (task !== c.task) {
      c.task = task;
      c.ms = 0;
      c.working = false;
      c.message = null;
    }
  }
  view(id) {
    const c = this.cars.get(id);
    if (!c || this.session !== this.s.activeSessionId || !this.enabled)
      return null;
    if (this.ended && !c.changed && !c.error && !c.pending) return null;
    const limit = this.cap(id, c.base);
    const options = this.options(c).map((key) => ({
      key,
      label: titles[key],
      seconds: this.duration(key),
    }));
    return {
      id,
      rain: this.raining,
      rainLeft: Math.ceil(Math.max(0, this.wetUntil - this.elapsed) / 1000),
      tyres: c.wet ? "Regenreifen" : "Trockenreifen",
      fault:
        c.fault === "engine"
          ? "Motorproblem"
          : c.fault
            ? "Reifenschaden"
            : null,
      options,
      task: c.task,
      working: c.working,
      remaining: c.task ? Math.ceil(this.duration(c.task) - c.ms / 1000) : null,
      limit,
      base: c.base,
      error: c.error || false,
      pending: !!c.pending,
      message: c.message || null,
    };
  }
  draw() {
    const available = [...this.cars.values()].filter(
      (c) => !c.fault && !c.pit && !this.sync.chaos?.cars.has(c.id),
    );
    const keys = [];
    if (this.rules.rain && !this.raining && this.cars.size) keys.push("rain");
    if (available.length)
      for (const key of ["engine", "puncture"])
        if (this.rules[key]) keys.push(key);
    const pick = (list) => list[Math.floor(this.random() * list.length)];
    const event = pick(keys);
    if (event === "rain") {
      this.wetUntil = this.elapsed + this.rules.rainSeconds * 1000;
      for (const c of this.cars.values()) c.message = null;
    } else if (event) {
      const c = pick(available);
      c.fault = event;
      c.message = null;
    }
    this.schedule();
  }
  status(status) {
    const s = this.s,
      cu = this.sync.source,
      now = this.clock();
    if (
      !s?.activeSessionId ||
      !s.isActive() ||
      (this.session && this.session !== s.activeSessionId)
    )
      this.reset();
    if (
      !this.enabled ||
      !s?.activeSessionId ||
      !s.isActive() ||
      !s.sessionConfig?.startedAt ||
      s._finishing
    )
      return;
    if (!this.session) {
      this.session = s.activeSessionId;
      this.schedule();
    }
    const green =
      status.start === 0 &&
      s.sessionStatus === "active" &&
      !s.sessionConfig.pauses?.some((p) => p.end == null) &&
      !!cu?.connected &&
      !!cu.serial &&
      cu.transport === cu.serial &&
      !cu._firmwareLease;
    const dt =
      green && this.green && this.last !== null && now - this.last <= 1500
        ? Math.max(0, now - this.last)
        : 0;
    this.green = green;
    this.last = now;
    const sensors = !!(status.mode & 4) && Array.isArray(status.pit);
    if (!green) {
      for (const c of this.cars.values()) {
        c.working = false;
        c.ms = 0;
      }
      return;
    }
    if (!sensors && this.cars.size) this.end();
    if (sensors) this.elapsed += dt;
    for (const [id, c] of this.cars)
      if (
        !s.sessionDrivers.some(
          (d) =>
            d.controller === id && d.driverId === c.driver && this.eligible(d),
        )
      )
        this.cars.delete(id);
    for (const d of s.sessionDrivers) {
      const id = d.controller;
      if (!this.eligible(d) || !Number.isInteger(id) || id < 0 || id > 5)
        continue;
      let c = this.cars.get(id);
      const chaos = this.sync.chaos?.cars.get(id);
      if (!c) {
        if (this.ended) continue;
        const base = chaos?.original ?? cu.speedLevels?.get(id);
        if (!sensors || !Number.isInteger(base) || base < 1 || base > 10)
          continue;
        c = {
          id,
          driver: d.driverId,
          base,
          wet: false,
          task: null,
          ms: 0,
          working: false,
        };
        this.cars.set(id, c);
      }
      c.pit = sensors && status.pit[id] === true && !status.pitUncertain?.[id];
      if (c.task && !this.options(c).includes(c.task)) {
        c.task = null;
        c.ms = 0;
        c.working = false;
      }
      if (c.task) {
        if (!c.pit || !dt || chaos?.visit) {
          c.ms = 0;
          c.working = false;
        } else {
          if (c.working) c.ms += dt;
          c.working = true;
          if (c.ms >= this.duration(c.task) * 1000) {
            if (c.task === "wet" || c.task === "dry") c.wet = c.task === "wet";
            else c.fault = null;
            c.message = titles[c.task] + " · erledigt";
            c.task = null;
            c.working = false;
            c.ms = 0;
          }
        }
      }
    }
    if (sensors && this.elapsed >= this.next) this.draw();
    // Only one guarded write at a time. Never increase a finish throttle or
    // override a pending chaos write, a hardware stop or a new connection.
    for (const c of this.cars.values()) {
      const id = c.id,
        p = this.sync.chaos?.cars.get(id);
      if (this.cap(id, c.base) < c.base) c.changed = true;
      if (p?.busy || p?.retry || p?.release) continue;
      const target = this.cap(id, p?.limit ?? c.base);
      const applied = cu.speedLevels?.get(id);
      if (!c.changed && target === c.base) continue;
      if (!c.changed && !p && applied !== c.base) continue;
      if (!applied) {
        c.pending = true;
        continue;
      }
      if (applied === target && !c.error) {
        c.changed = target !== c.base;
        c.pending = false;
        continue;
      }
      c.pending = true;
      if (this.busy || now < c.retryAt) continue;
      c.changed = true;
      this.busy = c;
      const generation = cu._connectionGeneration;
      const valid = () =>
        this.cars.get(id) === c &&
        this.s.activeSessionId === this.session &&
        this.sync.source === cu &&
        generation === cu._connectionGeneration &&
        this.sync.cuStatus?.start === 0 &&
        this.s.sessionStatus === "active" &&
        !this.s._finishing &&
        !cu._firmwareLease &&
        this.s.sessionDrivers.some(
          (d) =>
            d.controller === id && d.driverId === c.driver && this.eligible(d),
        ) &&
        cu.speedLevels.get(id) === applied &&
        this.sync.chaos?.cars.get(id) === p &&
        this.cap(id, p?.limit ?? c.base) === target;
      cu.setSpeed(id, target, valid)
        .then(() => {
          c.error = false;
          c.pending = false;
          c.changed = target !== c.base;
        })
        .catch(() => {
          c.error = true;
          c.retryAt = this.clock() + 1500;
        })
        .finally(() => {
          if (this.busy === c) this.busy = false;
        });
    }
  }
}
