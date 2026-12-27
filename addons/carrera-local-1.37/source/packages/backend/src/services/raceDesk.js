import { ConnectionStats } from "./raceSafety.js";
import { parseOptions, standard, tracker, lapSample, mean, economy } from "./strategy.js";
import { randomUUID } from "node:crypto";
export class RaceDesk {
  constructor(
    sync,
    store = {},
    save = async () => {},
    clock = () => performance.now(),
  ) {
    this.sync = sync;
    this.clock = clock;
    this.health = new ConnectionStats();
    this.store = {
      options: { ...standard },
      templates: [],
      plans: {},
      reports: [],
      garage: [],
      ratings: [],
      ...store,
    };
    this.store.options = parseOptions(this.store.options);
    this.save = save;
    this.cars = new Map();
    this.messages = [];
    this.flag = "green";
    this.tail = Promise.resolve();
  }
  get s() {
    return this.sync.sessionService;
  }
  get options() {
    return this.active || this.store.options;
  }
  get isLive() {
    return this.id && this.id === this.s.activeSessionId && this.s.isActive();
  }
  commit() {
    const data = JSON.stringify(this.store);
    this.tail = this.tail.catch(() => {}).then(() => this.save(data));
    this.tail.then(
      () => {
        this.storageError = false;
      },
      () => {
        this.storageError = true;
      },
    );
    return this.tail;
  }
  start() {
    const s = this.s;
    if (!s?.activeSessionId || this.id === s.activeSessionId) return;
    this.clearSession();
    this.rain = false;
    this.id = s.activeSessionId;
    this.flag = "green";
    this.startAt = Date.now();
    this.last = null;
    this.elapsed = 0;
    this.messages = [];
    this.cars.clear();
    this.savedAt = 0;
    this.prev = null;
    const plan = this.store.plans[this.id];
    this.active = { ...standard, ...(plan?.options || this.store.options) };
    if (s.currentPhase === "balancing")
      Object.assign(this.active, {
        wear: false,
        safety: false,
        vehicle: false,
        stops: 0,
        ranking: false,
      });
    this.original = null;
    if (plan && s.currentPhase !== "balancing") {
      const e = this.sync.raceEvents,
        q = this.sync.chaos;
      this.original = { events: e.rules, chaos: q.rules };
      e.rules = {
        ...e.rules,
        enabled: plan.rain || plan.damage,
        [s.currentPhase]: true,
        rain: plan.rain,
        engine: plan.damage,
        puncture: plan.damage,
      };
      if (plan.chaos) q.rules = plan.chaos;
    }
    for (const d of s.sessionDrivers)
      if (d.driverId) this.cars.set(d.controller, tracker(d));
    this.notice(plan ? "Vorlage · " + plan.name : "Sitzung geladen");
  }
  notice(text, id) {
    this.messages.unshift({
      time: Date.now(),
      lap: this.cars.get(id)?.n,
      id,
      text,
    });
    if (this.messages.length > 300) this.messages.pop();
  }
  forecast() {
    const e = this.sync.raceEvents;
    if (
      !this.isLive ||
      !this.options.forecast ||
      !e?.enabled ||
      !e.rules.rain ||
      e.ended ||
      !Number.isFinite(e.next)
    )
      return null;
    if (e.raining)
      return e.wetUntil - e.elapsed < 30000 ? "Abtrocknend" : "Regen";
    const seconds = Math.ceil((e.next - e.elapsed) / 1000);
    return seconds < 31
      ? "Bewölkt · Regen möglich in " + Math.max(0, seconds) + " s"
      : "Trocken";
  }
  sample(status) {
    const s = this.s;
    if (!s?.activeSessionId || !s.isActive() || s._finishing) return;
    if (this.id !== s.activeSessionId) this.start();
    const now = this.clock(),
      gap = this.last == null ? 0 : now - this.last;
    const green =
      status.start === 0 &&
      s.sessionStatus === "active" &&
      s.sessionConfig?.startedAt &&
      !s.sessionConfig.pauses?.some((p) => !p.end);
    const dt = green && this.prev === 0 && gap < 1500 ? gap : 0;
    if (status.start === 1 && this.prev === 0) this.notice("CU-Stopp");
    if (green && this.prev !== 0) this.notice("Fahrfreigabe");
    this.last = now;
    this.prev = status.start;
    this.elapsed += dt;
    const opt = this.options;
    const rain = !!this.sync.raceEvents?.raining;
    if (rain !== this.rain) {
      if (rain || this.rain) this.notice(rain ? "Regenbeginn" : "Regenende");
      this.rain = rain;
    }
    const choice = this.sync.chaos?.monitor.stop;
    if (choice?.trigger != null && this.triggerToken !== choice) {
      this.triggerToken = choice;
      this.notice("Chaos ausgelöst", choice.trigger);
    }
    let changed = false;
    for (const d of s.sessionDrivers) {
      const c = this.cars.get(d.controller);
      if (!c || c.driver !== d.driverId) continue;
      const i = c.id,
        raw = status.fuel?.[i],
        uncertain = !!status.pitUncertain?.[i];
      const valid =
        (status.mode & 5) === 5 &&
        Number.isInteger(raw) &&
        raw >= 0 &&
        raw <= 15 &&
        !uncertain;
      const pit = status.pit?.[i] === true && !!(status.mode & 4) && !uncertain;
      if (uncertain && !c.uncertain) this.notice("Boxensignal unklar", i);
      c.uncertain = uncertain;
      if (!dt || !valid || pit || raw > c.fuel) c.dirty = true;
      c.fuel = valid ? raw : null;
      if (pit && !c.pit) {
        this.notice("Boxeneinfahrt", i);
        c.arrived = d.totalLaps + 1;
        c.stay = 0;
        c.counted = false;
      }
      if (!pit && c.pit) {
        this.notice(
          uncertain ? "Boxenmessung abgebrochen" : "Boxenausfahrt",
          i,
        );
        c.stay = 0;
      }
      if (pit && c.pit && dt) {
        c.stay += dt;
        c.pitMs += dt;
      }
      if (!dt) c.stay = 0;
      c.pit = pit;
      if (
        pit &&
        opt.stops &&
        !c.counted &&
        c.arrived >= opt.from &&
        (!opt.to || c.arrived <= opt.to) &&
        c.stay >= opt.dwell * 1000
      ) {
        c.counted = true;
        c.stops++;
        this.notice("Pflichtstopp gewertet", i);
      }
      const p = this.sync.chaos?.cars.get(i);
      if (p !== c.penalty) {
        if (c.penalty)
          c.chaos = Math.max(
            0,
            c.chaos - (choice && choice === c.incident ? 1 : 0),
          );
        if (p) {
          c.chaos++;
          this.notice("Chaos-Strafe", i);
          c.incident = choice;
        } else if (c.penalty) this.notice("Strafe aufgehoben", i);
        c.penalty = p;
      }
      const e = this.sync.raceEvents?.cars.get(i);
      const msg = e?.message || e?.fault || null;
      if (msg && msg !== c.msg)
        this.notice(
          msg === "engine"
            ? "Motorproblem"
            : msg === "puncture"
              ? "Reifenschaden"
              : msg,
          i,
        );
      c.msg = msg;
      if (lapSample(c, d, dt)) {
        changed = true;
        this.notice(
          "Runde " + c.n + " · " + d.lastLapTime + " ms · P" + d.position,
          i,
        );
      }
      c.position = d.position;
      c.time = d.totalTime;
      c.best = d.bestLapTime;
    }
    if (
      (changed || this.elapsed - this.savedAt > 20000) &&
      opt.log &&
      this.elapsed - this.savedAt > 4500
    ) {
      this.savedAt = this.elapsed;
      this.store.checkpoint = this.report("Zwischenstand");
      this.commit();
    }
  }
  advice(id) {
    const c = this.cars.get(id),
      o = this.options;
    if (!this.isLive || !c) return null;
    const cfg = this.s.sessionConfig,
      avg = mean(c.laps.slice(-5));
    const remaining = cfg.maxLaps
      ? Math.max(0, cfg.maxLaps - c.n)
      : avg && cfg.maxDuration
        ? Math.max(0, Math.ceil((cfg.maxDuration - this.elapsed) / avg))
        : null;
    const used = [...this.cars.values()].filter((d) => d.pit && d !== c).length;
    return {
      radio: o.radio,
      flag: this.flag,
      forecast: this.forecast(),
      economy: o.engineer ? economy(c, remaining) : null,
      room: o.engineer && !c.uncertain ? Math.max(0, o.places - used) : null,
      required: Math.max(0, o.stops - c.stops),
      from: o.from,
      to: o.to,
      dwell: o.dwell,
      wear: o.wear ? this.life(c) : null,
    };
  }
  report(reason) {
    return {
      id: this.id,
      date: this.startAt,
      reason,
      elapsed: this.elapsed,
      events: this.messages.slice(),
      drivers: [...this.cars.values()]
        .map((c) => {
          const avg = mean(c.laps),
            spread = avg
              ? Math.sqrt(mean(c.laps.map((t) => (t - avg) ** 2)))
              : null;
          return {
            id: c.id,
            driver: c.driver,
            car: c.car,
            name: c.name,
            model: c.model,
            position: c.position,
            n: c.n,
            time: c.time,
            best: c.best,
            average: avg,
            spread,
            sectors: c.sector.slice(),
            ideal:
              c.sector.length >= 2 ? c.sector.reduce((a, b) => a + b, 0) : null,
            pitMs: c.pitMs,
            chaos: c.chaos,
            stops: c.stops,
            missing: Math.max(0, this.options.stops - c.stops),
            rate: mean(c.burn),
            history: c.history.slice(),
          };
        })
        .sort((a, b) => a.position - b.position),
    };
  }
  finish(reason) {
    if (!this.id) return;
    const report = this.report(reason);
    if (this.options.log)
      this.store.reports = [
        report,
        ...this.store.reports.filter((r) => r.id !== this.id),
      ].slice(0, 20);
    if (this.store.checkpoint?.id === this.id) this.store.checkpoint = null;
    this.score(report);
    delete this.store.plans[this.id];
    this.clearSession();
    this.commit();
  }
  clearSession() {
    this.share = null;
    if (this.original) {
      this.sync.chaos.rules = this.original.chaos;
      this.sync.raceEvents.rules = this.original.events;
    }
    this.original = null;
    this.active = null;
    this.id = null;
    this.flag = "green";
  }
  life(c) {
    return Math.max(0, Math.ceil(100 * (1 - c.age / this.options[c.tyre])));
  }
  flagSet(value) {
    const u = this.sync,
      cu = u.source;
    if (
      !this.isLive ||
      !this.options.safety ||
      !["green", "yellow", "vsc"].includes(value) ||
      this.s.sessionStatus !== "active" ||
      !this.s.sessionConfig?.startedAt ||
      u.cuStatus?.start !== 0 ||
      !cu?.connected ||
      !cu.serial ||
      cu.serial !== cu.transport ||
      cu._firmwareLease ||
      Date.now() - u.lastStatusAt > 750 ||
      this.s.sessionDrivers.some(
        (d) =>
          d.driverId &&
          !this.s.hasDriverFinished(d) &&
          !(cu.speedLevels?.get(d.controller) > 0),
      )
    )
      throw Error("Keine frische USB-Fahrfreigabe oder fehlende Grundwerte");
    this.flag = value;
    this.notice(
      {
        green: "Freigabe angefordert",
        yellow: "Gelb angefordert",
        vsc: "Safety-Car angefordert",
      }[value],
    );
  }
  limit(id, base) {
    const c = this.cars.get(id);
    if (!this.isLive || !c) return null;
    let pct = this.flag === "green" ? 100 : this.options[this.flag];
    if (
      this.options.wear &&
      !this.sync.raceEvents?.ended &&
      this.sync.raceEvents?.cars.has(id)
    ) {
      const wet = this.sync.raceEvents?.raining;
      pct = Math.min(
        pct,
        this.life(c) === 0 ? 60 : this.life(c) <= 15 ? 80 : 100,
        wet ? 100 : { soft: 100, medium: 95, hard: 90, wet: 85 }[c.tyre],
      );
    }
    return pct < 100 ? Math.max(1, Math.floor((base * pct) / 100)) : null;
  }
  vehicle(id) {
    return this.isLive && this.options.vehicle
      ? this.store.garage.find((v) => v.id === this.cars.get(id)?.car)
      : null;
  }
  throttle(id, gas, zone) {
    const car = this.vehicle(id);
    const ceiling = !car
      ? 15
      : /K1|Lernfahrt/.test(zone)
        ? car.k1
        : /Gerade/.test(zone)
          ? car.straight
          : car.curve;
    return Math.min(
      gas,
      ceiling,
      this.flag === "green"
        ? 15
        : Math.max(1, Math.floor((15 * this.options[this.flag]) / 100)),
    );
  }
  score(report) {
    for (const d of report.drivers) {
      if (!d.car || !d.n) continue;
      let v = this.store.garage.find((g) => g.id === d.car);
      if (!v) {
        v = vehicleDefaults(d.car);
        this.store.garage.push(v);
      }
      v.laps += d.n;
      v.meters += d.n * (this.s.virtualTrack?.distance || 0);
      v.ms += d.time || 0;
      if (d.best) v.best = Math.min(v.best || Infinity, d.best);
      if (d.rate) v.rate = d.rate;
    }
    if (!this.options.ranking || this.s.currentPhase !== "race") return;
    const racers = report.drivers.filter(
      (d) =>
        d.position > 0 && d.n > 0 && !this.sync.bots?.profiles.has(d.driver),
    );
    if (racers.length < 2) return;
    const list = racers.map((d) => {
      let r = this.store.ratings.find((a) => a.id === d.driver);
      if (!r) {
        r = { id: d.driver, name: d.name, rating: 1000, races: 0, wins: 0 };
        this.store.ratings.push(r);
      }
      r.name = d.name;
      return { ...r, record: r, pos: d.position };
    });
    for (const r of list) {
      let delta = 0;
      for (const b of list)
        if (b !== r)
          delta +=
            (r.pos === b.pos ? 0.5 : r.pos < b.pos ? 1 : 0) -
            1 / (1 + 10 ** ((b.rating - r.rating) / 400));
      r.record.rating += Math.round((24 * delta) / (list.length - 1));
      r.record.races++;
      if (r.pos === 1) r.record.wins++;
    }
  }
}
export const vehicleDefaults = (id) => ({
  id,
  straight: 15,
  curve: 15,
  k1: 15,
  style: "normal",
  laps: 0,
  meters: 0,
  ms: 0,
  maintenance: [],
  interval: 500,
});
