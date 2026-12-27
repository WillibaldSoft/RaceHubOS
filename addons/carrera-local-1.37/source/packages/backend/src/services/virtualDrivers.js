import { incidentWindows, approachIncident, finishSection } from "./incidentPace.js";
import { recordFinish, setRaceStep, tunePace, switchChance } from "./dynamicPace.js";
import { fuelRoute } from "./virtualFuel.js";
import { DriverLog } from "./driverLog.js";
import { randomUUID } from "node:crypto";
import { RELEASE, controllerFrame } from "./virtualController.js";

export const defaults = () =>
  Array.from({ length: 6 }, () => ({
    mode: "human",
    curve: 2,
    straight: 3,
    k1: 2,
    brake: 55,
    level: "equal",
    reference: 0,
    racePace: false,
    practicePace: false,
    autoFuel: false,
    checkPitOccupancy: true,
    fuelAt: 4,
    fuelTo: 14,
  }));
const int = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
export function validate(slots) {
  if (!Array.isArray(slots) || slots.length !== 6)
    throw Error("Sechs Reglerplätze erforderlich.");
  const clean = slots.map((v, i) => {
    v = {
      checkPitOccupancy: true,
      autoFuel: false,
      fuelAt: 4,
      fuelTo: 14,
      ...v,
    };
    if (
      !v ||
      !["human", "steady", "track", "adaptive"].includes(v.mode) ||
      !int(v.curve, 1, 15) ||
      !int(
        v.straight,
        v.curve,
        v.mode === "track" && v.curve >= 10
          ? 15
          : v.mode === "track" && v.curve === 8
            ? 12
            : Math.min(15, v.curve + 3),
      ) ||
      !int(v.k1, 1, v.curve) ||
      !int(v.brake, 45, 65) ||
      !["easy", "equal", "hard"].includes(v.level) ||
      (v.racePace !== undefined && typeof v.racePace !== "boolean") ||
      (v.practicePace !== undefined && typeof v.practicePace !== "boolean") ||
      ((v.racePace || v.practicePace) && v.mode !== "track") ||
      typeof v.autoFuel !== "boolean" ||
      typeof v.checkPitOccupancy !== "boolean" ||
      !int(v.fuelAt, 1, 13) ||
      !int(v.fuelTo, v.fuelAt + 1, 15) ||
      !int(v.reference, 0, 6)
    )
      throw Error("Ungültiges Profil für Regler " + (i + 1));
    return Object.fromEntries(
      Object.keys(defaults()[0]).map((k) => [
        k,
        k === "racePace" || k === "practicePace" ? v[k] === true : v[k],
      ]),
    );
  });
  for (const v of clean)
    if (
      v.mode === "adaptive" &&
      v.reference &&
      clean[v.reference - 1].mode !== "human"
    )
      throw Error("Als Vergleich bitte einen echten Fahrer wählen.");
  return clean;
}
export function fitsRing(layout) {
  try {
    const p = (typeof layout === "string" ? JSON.parse(layout) : layout)
      ?.pieces;
    return (
      p?.length === 55 &&
      p[54].type === "Control_unit" &&
      p[26].type === "Check_lane" &&
      [4, 5, 14, 31, 49].every((i) => p[i].type.startsWith("Kurve_1_")) &&
      [23, 24, 25, 34, 37, 38].every((i) => p[i].type === "Standardgerade") &&
      p[47].type === "Kurvenweiche_rechts_ai_1" &&
      p[51].type === "Pit_stop_weiche_anfang"
    );
  } catch {
    return false;
  }
}
function median(values) {
  const a = [...values].sort((a, b) => a - b);
  return a.length
    ? (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2
    : null;
}
function add(a, v, size = 3) {
  a.push(v);
  if (a.length > size) a.shift();
}
export function pace(car, humans) {
  const v = car.cfg;
  const valid = humans.filter(
    (h) => (!v.reference || v.reference === h.driverId) && h.laps.length >= 3,
  );
  const ref = median(valid.map((h) => median(h.laps)));
  car.target = ref
    ? Math.round(ref * { easy: 1.1, equal: 1, hard: 0.97 }[v.level])
    : null;
  if (!car.target || car.laps.length < 3) return;
  const ratio = median(car.laps) / car.target;
  if (ratio > 1.03) car.limit = Math.min(v.straight, car.limit + 1);
  if (ratio < 0.97) car.limit = Math.max(v.curve, car.limit - 1);
}
// The 55-piece plan starts immediately after the CU. Check Lane is piece
// 26. Times are estimates, reset at each sensor, never wrap at sector end.
export function profile(car, now) {
  const v = car.cfg;
  if (car.resync)
    return [Math.min(v.curve, 8), "Sensorfolge unklar · konstantes Gas"];
  if (v.mode === "steady") return [v.curve, "Konstant"];
  if (!car.sector || car.times[1].length < 2 || car.times[2].length < 2)
    return [Math.min(v.k1, v.curve), "Lernfahrt"];
  const sector = car.sector;
  const elapsed = now - car.at;
  // Crossing changes the travel time. Wait for a physical split before
  // allowing the next boost instead of using the previous lane's timing.
  if (
    sector === 1 &&
    car.testLines === 4 &&
    elapsed >= firstSwitchAt(car) - 300
  )
    return [Math.min(v.k1, 8), "Spurwechsel · bis Zwischenzeit"];
  const measured = Math.min(...car.times[sector]);
  // The shortened estimate schedules the boosts, not a sensor deadline.
  const span = (measured * v.k1) / v.curve;
  // Extend by at most one poll, retaining 180 ms at the sector boundary.
  const boostUntil = (end) => Math.min(span, span * end + 75) - 180 - (car.boostTrim || 0);
  const part = elapsed / span;
  // End acceleration early. Reserve polling and braking distance before bends.
  if (sector === 2 && part >= v.brake / 100)
    return [v.k1, "K1 · Boxeneinfahrt"];
  if (sector === 1 && elapsed > measured + 250)
    return [v.k1, "Zwischenzeit überfällig"];
  if (sector === 1) {
    if (part >= 0.84 && elapsed < boostUntil(0.95))
      return [car.limit, "Gerade zur Zwischenzeit"];
    return [
      v.curve,
      part < 0.58
        ? "K1 · Infield"
        : part >= 0.95
          ? "Vor Zwischenzeit"
          : "Weiter Bogen",
    ];
  }
  if (part >= 0.29 && elapsed < boostUntil(0.415))
    return [car.limit, "Gerade · Doppelweiche"];
  return [
    v.curve,
    part < 0.29 ? "K1 nach Zwischenzeit" : "Bogen vor Schlusskurve",
  ];
}
// Shared timing keeps the speed reduction ahead of the switch command.
const firstSwitchAt = (c) => Math.min(...c.times[1]) * 0.22;
const firstSwitchOpen = (c, elapsed) =>
  elapsed >= firstSwitchAt(c) &&
  elapsed < Math.min(Math.min(...c.times[1]) * 0.54, 2350);
// Single diagnostic lap from K1 inside: cross out at the first double,
// return via the outer-to-inner curve switch and take the pit branch.
export function trialButton(c, now) {
  if (c.testLines !== 4 || c.times[1].length < 2 || c.times[2].length < 2)
    return false;
  const span = Math.min(...c.times[c.sector]);
  const elapsed = now - c.at;
  if (c.sector === 1) return firstSwitchOpen(c, elapsed);
  return (
    c.sector === 2 &&
    elapsed >= span * 0.56 &&
    elapsed < Math.min(span * 0.98, 4900)
  );
}
export class VirtualDrivers {
  // Called after SessionService has ranked this crossing by laps and time.
  raceCrossing(driver) {
    const c = this.cars.find((c) => c.id === driver.controller);
    if (!this.active || !c || driver.driverId !== c.driverId) return;
    recordFinish(c, driver.totalLaps);
    if (!c.paceReady || c.raceStep == null) return;
    c.paceReady = false;
    if (this.s.sessionStatus !== "active" || this.s.hasDriverFinished(driver)) return;
    const opponents = this.s.sessionDrivers.filter(d =>
      d.driverId && d.controller !== c.id && !d._throttled && !this.s.hasDriverFinished(d))
      .map(d => ({driver: d, car: this.cars.find(o => o.id === d.controller && o.driverId === d.driverId)}))
      .filter(o => o.car && o.car.pausedAt == null);
    tunePace(c, driver, opponents, this.s, this.sync.desk?.elapsed, this.random, median);
    if (typeof c.switchRoll === "number")
      c.changeLane = c.switchRoll < switchChance(c, this.sync.desk?.vehicle(c.id)?.style);
    const row = this.log.pending.get(c.id);
    if (row) row.profile = c.cfg;
  }

  constructor(sync, profiles = new Map(), clock = () => performance.now()) {
    this.sync = sync;
    this.log = new DriverLog(this);
    this.profiles = profiles;
    this.manual = defaults()[0];
    this.clock = clock;
    this.random = Math.random;
    this.pendingBrakes = new Map();
    this.reason = "";
    this.cars = [];
    this.nonce = randomUUID();
  }
  get active() {
    return !!this.run;
  }
  get s() {
    return this.sync.sessionService;
  }
  get cu() {
    return this.sync.source;
  }
  get usb() {
    return !!(
      this.cu?.connected &&
      this.cu.serial &&
      this.cu.transport === this.cu.serial &&
      !this.cu._firmwareLease
    );
  }
  roster() {
    return (this.s?.sessionDrivers || [])
      .filter((d) => int(d.controller, 0, 5) && d.driverId)
      .map((d) => ({
        id: d.controller,
        name: d.driver?.name || "Regler " + (d.controller + 1),
        driverId: d.driverId,
        cfg: this.profiles.get(d.driverId) ?? this.manual,
        done: !!d._throttled || this.s.hasDriverFinished(d),
      }));
  }
  get faultWarning() {
    const f = this.vehicleError;
    if (!f || f.session !== this.s?.activeSessionId) return null;
    return { token: f.token, message: f.message + (f.confirmed
      ? " · Fahrzeug prüfen, dann mit START freigeben"
      : " · Stopp nicht bestätigt – CU prüfen!") };
  }
  vehicleFault(c, detail) {
    const reason = "Regler " + (c.id + 1) + " · " + detail;
    const d = this.s.getDriverByController?.(c.id);
    if (!this.sync.phoneChaos?.vehicleFault || !d || d.driverId !== c.driverId ||
        this.log.active || c.testLines != null) return this.stop(reason);
    this.vehicleError = {
      token: randomUUID(), session: this.s.activeSessionId,
      message: "Chaos · " + (d.driver?.name ? d.driver.name + " · " : "") + reason,
      confirmed: false,
    };
    // START is a toggle. Never retry it, even if the acknowledgement is lost.
    let requested = false;
    try {
      requested = this.sync.phoneChaos.vehicleFault(d, reason);
    } catch {
      // The neutral frame must still be sent on a synchronous CU error.
    }
    return this.interrupt(reason + (requested ? " · Chaos angefordert" : " · CU prüfen!"));
  }
  allowed() {
    return (
      !(this.vehicleError && this.vehicleError.session === this.s?.activeSessionId && !this.vehicleError.confirmed) &&
      this.usb &&
      this.s?.activeSessionId &&
      ["practice", "qualif", "race"].includes(this.s.currentPhase) &&
      ["active", "finishing"].includes(this.s.sessionStatus) &&
      !this.s._finishing &&
      !this.sync.virtualController?.active
    );
  }
  canResume() {
    const saved = this.interrupted;
    if (
      !saved ||
      saved.session !== this.s?.activeSessionId ||
      saved.cu !== this.cu ||
      saved.generation !== this.cu?._connectionGeneration ||
      saved.profiles !== this.profiles
    )
      return false;
    const current = this.roster();
    return (
      current.length === saved.cars.length &&
      saved.cars.every((car) =>
        current.some((d) => d.id === car.id && d.driverId === car.driverId),
      )
    );
  }
  // Track the countdown even before the desktop acquires its driving lease.
  // Status 1 is the waiting grid. Only 2..6, GO (7), then driving (0) count.
  observeLights(light, gap) {
    const session = this.s?.activeSessionId;
    if (this.lightSession !== session || gap > 600 || this.lightCu !== this.cu ||
        this.lightGeneration !== this.cu?._connectionGeneration) {
      this.lightSession = session;
      this.lightCu = this.cu;
      this.lightGeneration = this.cu?._connectionGeneration;
      this.lightStep = 0;
    }
    const previous = this.lightStep;
    if (light === 2) {
      // A missed desktop request may be tried again only on a fresh countdown.
      if (previous !== 2 && !this.run && !this.checking) this.nonce = randomUUID();
      this.lightStep = 2;
    }
    else if (light >= 3 && light <= 7 && (light === previous || light === previous + 1))
      this.lightStep = light;
    else this.lightStep = 0;
    return light === 0 && previous === 7;
  }
  autoReady() {
    const light = this.sync.cuStatus?.start;
    return !!(
      this.allowed() &&
      this.s.sessionStatus === "active" &&
      ((!this.s.sessionConfig?.startedAt &&
        this.autoSession !== this.s.activeSessionId) ||
        (light >= 2 && this.lightStep === light &&
          (this.canResume() || this.autoSession !== this.s.activeSessionId))) &&
      !this.run &&
      !this.releasing &&
      !this.releaseFailed &&
      (!this.pendingBrakes.size || this.canResume()) &&
      !this.saving &&
      !this.log.active &&
      light >= 1 &&
      light <= 6 &&
      this.at != null &&
      this.clock() - this.at < 600 &&
      this.roster().some((c) => !c.done && c.cfg.mode !== "human")
    );
  }
  view() {
    const roster = this.roster();
    return {
      slots: defaults().map(
        (manual, i) => roster.find((d) => d.id === i)?.cfg ?? manual,
      ),
      race: this.s?.currentPhase === "race",
      autoReady: this.autoReady(),
      resumePending: this.canResume() && !this.log.active,
      faultPending: !!this.faultWarning && !this.vehicleError.confirmed,
      nonce: this.nonce,
      pauseRevision: this.run?.pauseRevision ?? 0,
      active: this.active,
      session: this.s?.activeSessionId,
      track: this.s?.virtualTrack?.name,
      ring: !!this.s?.virtualTrack?.ring,
      usb: this.usb,
      releasing: !!this.releasing,
      releaseFailed: !!this.releaseFailed,
      pendingBrakes: [...this.pendingBrakes.keys()].map((id) => id + 1),
      usbStats: this.run ? this.run.usbStats : this.lastUsbStats,
      reason: this.reason,
      waiting: !!this.run?.waiting,
      roster: roster.map((d) => ({ id: d.id, name: d.name, done: d.done })),
      cars: this.cars
        .filter((c) => c.cfg.mode !== "human")
        .map((c) => ({
          id: c.id,
          name: c.name,
          paused: c.pausedAt != null,
          pausePending: !!c.pausePending,
          gas: this.run ? c.gas : 0,
          zone: c.zone,
          cautious: c.caution ? Math.max(...c.caution.map(w => w.left)) : 0,
          target: c.target,
          limit: c.limit,
          racePace:
            c.raceStep == null
              ? null
              : {
                  state: c.raceState || "Start",
                  curve: c.cfg.curve,
                  straight: c.limit,
                },
          lap: c.laps.at(-1),
        })),
    };
  }
  async arm(
    {
      session,
      nonce,
      confirmed,
      normalSwitches = false,
      insidePitTrial = false,
    },
    automatic = false,
  ) {
    if (
      this.run ||
      this.releasing ||
      this.releaseFailed ||
      (this.pendingBrakes.size && !(automatic && this.canResume())) ||
      this.checking ||
      this.pairing ||
      this.saving ||
      !this.allowed() ||
      session !== this.s.activeSessionId ||
      nonce !== this.nonce ||
      (automatic ? insidePitTrial || !this.autoReady() : confirmed !== true)
    )
      throw Error("Freie USB-CU und aktive Sitzung erforderlich.");
    const roster = this.roster(),
      bots = roster.filter((c) => c.cfg.mode !== "human" && !c.done);
    if (
      !bots.length ||
      new Set(roster.map((c) => c.id)).size !== roster.length ||
      new Set(bots.map((c) => c.driverId)).size !== bots.length
    )
      throw Error("Virtuelle Regler eindeutig in der Sitzung besetzen.");
    if (!this.s.virtualTrack?.ring && bots.some((c) => c.cfg.mode !== "steady"))
      throw Error(
        "Streckenprofil passt nicht zum Fröhlichring. Bitte Konstant wählen.",
      );
    if (
      insidePitTrial &&
      (insidePitTrial !== true ||
        !this.log.active ||
        !this.s.virtualTrack?.ring ||
        this.s.currentPhase !== "practice" ||
        roster.length !== 1 ||
        bots[0].cfg.mode !== "track" ||
        bots[0].cfg.k1 > 8)
    )
      throw Error(
        "Weichentest nur im Einzeltraining mit einem virtuellen Fahrer und Diagnose möglich.",
      );
    for (const b of bots)
      if (
        b.cfg.mode === "adaptive" &&
        !roster.some(
          (h) =>
            !h.done &&
            h.cfg.mode === "human" &&
            (!b.cfg.reference || b.cfg.reference === h.driverId),
        )
      )
        throw Error("Realer Vergleichsfahrer fehlt.");
    const cu = this.cu,
      generation = cu._connectionGeneration;
    this.checking = true;
    try {
      if ((await cu.version()) !== "5339")
        throw Error("Nur CU 5339 unterstützt.");
      if (
        !this.allowed() ||
        this.cu !== cu ||
        cu._connectionGeneration !== generation ||
        session !== this.s.activeSessionId ||
        nonce !== this.nonce ||
        (automatic && !this.autoReady())
      )
        throw Error("Sitzung oder CU geändert.");
      const start = this.sync.cuStatus?.start;
      if (
        ![0, 1, 2, 3, 4, 5, 6, 7].includes(start) ||
        this.clock() - this.at > 800 ||
        this.at == null
      )
        throw Error("Keine aktuelle CU-Meldung.");
      // A CU interruption must not implicitly resume a deliberately parked car.
      const parked = this.canResume() ? this.interrupted.cars : [];
      this.cars = roster.map((c) => ({
        caution: parked.find(old => old.id === c.id)?.caution?.map(w => ({...w, used:false})),
        pausedAt: parked.some((old) => old.id === c.id && old.pausedAt != null)
          ? this.clock()
          : null,
        ...c,
        limit: c.cfg.mode === "adaptive" ? c.cfg.curve : c.cfg.straight,
        times: { 1: [], 2: [] },
        testLines: insidePitTrial ? 0 : null,
        laps: [],
        gas: 0,
        zone: "Start erwartet",
      }));
      if (!insidePitTrial) {
        for (const c of this.cars) {
          if (c.cfg.mode === "track" && (this.s.currentPhase === "race" ? c.cfg.racePace :
              this.s.currentPhase === "practice" && c.cfg.practicePace)) setRaceStep(c, 2);
        }
      }
      this.nonce = randomUUID();
      this.reason = "";
      this.interrupted = null;
      this.autoSession = session;
      this.log.reset("Freigabe");
      this.run = {
        session,
        cu,
        generation,
        owner: randomUUID(),
        pauseRevision: 0,
        normalSwitches: normalSwitches === true,
        beat: this.clock(),
        automatic,
        requiresLights: automatic || (start >= 1 && start <= 7),
        waiting: true,
        created: this.clock(),
      };
      this.watch = setInterval(() => this.guard(), 100);
      this.watch.unref();
      return this.run.owner;
    } finally {
      this.checking = false;
    }
  }
  guard() {
    const r = this.run;
    if (!r) return false;
    const now = this.clock();
    if (
      !this.allowed() ||
      this.cu !== r.cu ||
      this.cu._connectionGeneration !== r.generation ||
      this.s.activeSessionId !== r.session
    )
      this.stop("Sitzung oder USB-Verbindung geändert");
    else if (now - r.beat > 2200) this.stop("Bedienfenster nicht erreichbar");
    else if (now - this.at > 600) this.stop("CU-Status veraltet");
    else if (r.waiting && now - r.created > 60000)
      this.stop("Startzeit überschritten");
    return this.run === r;
  }
  pauseFromPhone(session) {
    // Only the desktop owner can resume or renew the driving lease.
    this.setPaused({
      session,
      owner: this.run?.owner,
      id: null,
      paused: true,
      revision: this.run?.pauseRevision,
    });
  }
  setPaused({ session, owner, id, paused, revision }) {
    const r = this.run;
    if (
      !r ||
      r.pauseRevision !== revision ||
      r.owner !== owner ||
      r.session !== session ||
      r.waiting ||
      typeof paused !== "boolean" ||
      (id !== null && !int(id, 0, 5)) ||
      this.needsRecovery ||
      !this.guard() ||
      this.sync.cuStatus?.start !== 0
    )
      throw Error("Fahrsteuerung nicht verfügbar. Sitzung und CU prüfen.");
    const roster = this.roster();
    const cars = this.cars.filter(
      (c) =>
        c.cfg.mode !== "human" &&
        (id === null || id === c.id) &&
        roster.some(
          (d) => d.id === c.id && d.driverId === c.driverId && !d.done,
        ),
    );
    if (!cars.length) throw Error("Kein aktiver virtueller Fahrer.");
    const now = this.clock();
    if (!paused && cars.some((c) => c.pausePending))
      throw Error("Rückmeldung der CU abwarten.");
    r.pauseRevision++;
    for (const c of cars) {
      if ((c.pausedAt != null) === paused) continue;
      c.changeLane = c.lane = c.paceReady = c.outpaced = false;
      c.dirty = true;
      c.line = null;
      if (paused) {
        c.pausedAt = now;
        c.pausePending = true;
        c.gas = 0;
        c.zone = "Fahrpause";
      } else {
        const delay = now - c.pausedAt;
        c.pausedAt = null;
        // Keep the learned sector times, never learn the time spent parked.
        c.at += delay;
        c.resumedAt = now;
        c.resync = true;
        c.zone = "Weiterfahrt bis zum Sensor";
        if (c.tank) {
          for (const k of ["at", "progress", "exit", "workAt", "entered"])
            if (Number.isFinite(c.tank[k])) c.tank[k] += delay;
        }
      }
    }
  }
  heartbeat(owner) {
    if (this.run && owner === this.run.owner && this.guard())
      this.run.beat = this.clock();
  }
  stopDrive(reason) {
    if (this.interrupted) this.reason = reason;
    // Cancel even a pending automatic request for this grid.
    if (this.s?.activeSessionId) this.autoSession = this.s.activeSessionId;
    this.nonce = randomUUID();
    return this.stop(reason);
  }
  rememberIncident(id) {
    if (!this.canResume()) return;
    const c = this.interrupted.cars.find(c => c.id === id && c.cfg.mode !== "human");
    if (!c) return;
    const windows = incidentWindows(c, this.interrupted.stoppedAt);
    if (windows) c.caution = windows;
  }
  interrupt(reason) {
    return this.stop(reason, true);
  }
  get needsRecovery() {
    return !!(this.releaseFailed || this.releasing || this.pendingBrakes.size);
  }
  async restoreBrakes(same) {
    for (const [id, original] of this.pendingBrakes) {
      if (!same()) throw Error("CU gewechselt");
      if (this.sync.cuStatus?.start !== 0) return;
      const cu = this.cu;
      const valid = () => same() && this.sync.cuStatus?.start === 0;
      if (cu.pitBrakes?.has(id) && cu.brakeLevels?.get(id) === original) {
        await cu.pitBrake(id, false, valid);
      } else {
        // A reconnect clears the CU service's maps, not the physical setting.
        if (!int(original, 1, 10)) throw Error("Bremsprofil fehlt");
        await cu.setword(1, id, original, 2, valid);
        if (!same()) throw Error("CU gewechselt");
        cu.brakeLevels.set(id, original);
        cu.pitBrakes.delete(id);
      }
      if (!same()) throw Error("CU gewechselt");
      this.pendingBrakes.delete(id);
      if (!this.pendingBrakes.size) this.brakeConnection = null;
    }
  }
  async recover({ confirmed, nonce }) {
    if (
      confirmed !== true ||
      nonce !== this.nonce ||
      !this.usb ||
      this.run ||
      this.checking ||
      this.pairing ||
      this.releasing ||
      this.saving ||
      this.sync.virtualController?.active ||
      !this.needsRecovery
    )
      throw Error("Freigabe derzeit nicht möglich.");
    const cu = this.cu,
      generation = cu._connectionGeneration;
    const same = () =>
      this.usb && this.cu === cu && cu._connectionGeneration === generation;
    this.interrupted = null;
    this.autoSession = this.s?.activeSessionId;
    this.nonce = randomUUID();
    this.releasing = true;
    try {
      if ((await cu.version()) !== "5339" || !same()) throw Error("CU prüfen");
      await cu.controllerFrame(RELEASE, same);
      if (!same()) throw Error("CU gewechselt");
      await this.restoreBrakes(same);
      if (!same()) throw Error("CU gewechselt");
      this.brakeConnection = this.pendingBrakes.size ? same : null;
      this.releaseFailed = false;
      this.reason = "Reglerrückgabe bestätigt";
    } catch (error) {
      this.releaseFailed = true;
      this.reason = "Rückgabe oder Bremsprofil nicht bestätigt, CU prüfen!";
      throw error;
    } finally {
      this.releasing = false;
    }
  }
  stop(reason, resume = false) {
    if (!resume) this.interrupted = null;
    this.log.reset(reason);
    if (this.checking) this.nonce = randomUUID();
    const r = this.run;
    if (!r) {
      if (reason === "Sitzungswechsel" && !this.needsRecovery) this.reason = "";
      return;
    }
    if (resume && !this.log.active && (r.waiting ? r.requiresLights :
        r.sent || this.vehicleError?.session === r.session)) {
      this.interrupted = {
        stoppedAt: this.clock(),
        session: r.session,
        cu: r.cu,
        generation: r.generation,
        sawLights:
          this.s.sessionStatus === "active" && this.sync.cuStatus?.start === 1,
        profiles: this.profiles,
        cars: this.cars,
      };
    }
    this.lastUsbStats = r.usbStats;
    this.run = null;
    this.nonce = randomUUID();
    this.reason = reason;
    clearInterval(this.watch);
    if (!r.sent) return;
    for (const c of this.cars) {
      if (c.cfg.mode === "human") continue;
      if (r.cu.pitBrakes?.has(c.id) || c.brakeOverride != null)
        this.pendingBrakes.set(
          c.id,
          c.brakeOverride ?? r.cu.brakeLevels?.get(c.id),
        );
    }
    const same = () =>
      this.usb &&
      this.cu === r.cu &&
      r.generation === this.cu._connectionGeneration;
    if (this.pendingBrakes.size) this.brakeConnection = same;
    if (!same()) {
      this.interrupted = null;
      this.releaseFailed = true;
      this.reason += " · Rückgabe nicht bestätigt, CU prüfen!";
      return;
    }
    this.releasing = true;
    let released = false;
    return r.cu
      .controllerFrame(RELEASE, same)
      .catch((error) => {
        if (!same()) throw error;
        // Only the all-neutral frame is safe to resend.
        return r.cu.controllerFrame(RELEASE, same);
      })
      .then(async () => {
        if (!same()) throw Error("CU gewechselt");
        released = true;
        await this.restoreBrakes(same);
      })
      .catch(() => {
        this.interrupted = null;
        this.releaseFailed = true;
        this.reason += released
          ? " · Bremsprofil nicht bestätigt, CU prüfen!"
          : " · Rückgabe nicht bestätigt, CU prüfen!";
      })
      .finally(() => {
        this.releasing = false;
      });
  }
  status(status) {
    this.log.status(status);
    if (this.vehicleError) {
      if (this.vehicleError.session !== this.s?.activeSessionId) this.vehicleError = null;
      else if (status.start === 1) this.vehicleError.confirmed = true;
      else if (this.vehicleError.confirmed) this.vehicleError = null;
    }
    const now = this.clock(),
      gap = now - this.at;
    this.at = now;
    const complete = this.observeLights(status.start, gap);
    if (
      this.pendingBrakes.size &&
      !this.releaseFailed &&
      !this.releasing &&
      !this.brakeConnection?.()
    ) {
      this.releaseFailed = true;
      this.interrupted = null;
      this.reason = "CU gewechselt · Bremsprofil prüfen!";
      if (this.run) this.stop(this.reason);
    }
    if (
      this.pendingBrakes.size &&
      !this.releaseFailed &&
      !this.releasing &&
      this.usb &&
      status.start === 0
    ) {
      const cu = this.cu,
        generation = cu._connectionGeneration;
      this.releasing = true;
      this.restoreBrakes(
        () =>
          this.usb && this.cu === cu && cu._connectionGeneration === generation,
      )
        .catch(() => {
          this.releaseFailed = true;
          this.interrupted = null;
          this.reason = "Bremsprofil nicht bestätigt, CU prüfen!";
          if (this.run) this.stop(this.reason);
        })
        .finally(() => {
          this.releasing = false;
        });
    }
    if (this.interrupted && this.s?.sessionStatus === "active") {
      // Cancelling the waiting grid with ESC must never launch a car.
      if (status.start === 1) this.interrupted.sawLights = true;
      if (status.start >= 2) this.interrupted.sawLights = false;
      if (this.interrupted.sawLights && status.start === 0)
        this.stopDrive("Startampel beendet · erneut freigeben");
    }
    const r = this.run;
    if (!r || !this.guard()) return;
    if (!r.waiting && gap > 600) return this.stop("CU-Lücke");
    if (r.waiting && status.start >= 1 && status.start <= 7) {
      r.requiresLights = true;
      r.green = false;
      r.created = now;
      return;
    }
    if (status.start !== 0) {
      if (status.start === 1 && !r.waiting)
        return this.interrupt("CU-Stopp · nächste Startampel abwarten");
      if (status.start === 8 || status.start === 9) {
        r.requiresLights = true;
        return this.interrupt("CU-Abbruch · nächste vollständige Startampel abwarten");
      }
      return this.stop("CU-Stopp · erneut freigeben");
    }
    if (r.waiting && r.requiresLights && !r.green) {
      if (!complete) return this.interrupt("Start abgebrochen · nächste vollständige Startampel abwarten");
      r.green = true;
    }
    if (this.pendingBrakes.size || this.releasing || this.releaseFailed) return;
    if (!this.s.sessionConfig?.startedAt) {
      if (!r.waiting) this.stop("Start zurückgesetzt");
      return;
    }
    if (r.waiting) {
      r.waiting = false;
      for (const c of this.cars) c.at = now;
    }
    const roster = this.roster();
    const brakes = [];
    let frame = RELEASE,
      any = false;
    for (const c of this.cars) {
      const penalty = this.sync.chaos?.cars.get(c.id);
      const driveThrough = !!penalty && !penalty.release && this.sync.chaos.rules?.mode === "pit";
      const restricted = status.pit?.[c.id] || !!penalty;
      const event = this.sync.raceEvents?.cars.get(c.id);
      if (restricted || status.pitUncertain?.[c.id] || event?.fault ||
          (event && this.sync.raceEvents.raining && !event.wet) ||
          (this.sync.desk?.flag && this.sync.desk.flag !== "green")) {
        c.dirty = true;
        c.outpaced = false;
      }
      if (c.cfg.mode === "human") continue;
      const d = roster.find((d) => d.id === c.id);
      if (!d || d.driverId !== c.driverId) return this.stop("Fahrerwechsel");
      if (d.done) {
        c.zone = "Ziel";
        c.lane = false;
        c.tank = null;
        c.gas = 0;
        continue;
      }
      if (c.pausedAt != null) {
        // Leave this pair neutral. Gas 0 + lane would start refuelling.
        any = true;
        c.gas = 0;
        c.lane = false;
        c.zone = "Fahrpause";
        continue;
      }
      // Only a confirmed stationary pit visit can suspend the driving watchdog.
      // Never change sector timing, USB heartbeat or the pit-specific deadlines.
      const parkedInPit = c.tank?.phase === "fill" && c.gas === 0 &&
        status.pit?.[c.id] === true && !status.pitUncertain?.[c.id] &&
        (status.mode & 5) === 5;
      if (parkedInPit) {
        const job = this.sync.raceEvents?.cars.get(c.id);
        if (job?.working && (job.task !== c.tank.workTask || job.ms > (c.tank.workMs ?? -1))) {
          c.tank.workTask = job.task;
          c.tank.workMs = job.ms;
          c.tank.workAt = now;
        }
        if (job?.task && now - (c.tank.workAt ?? c.tank.entered) > 5000)
          return this.vehicleFault(c, "Boxenservice ohne Fortschritt");
        c.pitWatchAt = now;
      }
      if (now - Math.max(c.resumedAt ?? c.at, c.pitWatchAt ?? -Infinity) > 20000)
        return this.vehicleFault(c, "20 s ohne Sensor");
      any = true;
      [c.gas, c.zone] = profile(c, now);
      if (restricted) {
        c.gas = c.cfg.k1;
        c.zone = "Box / Strafe";
      }
      c.lane = !restricted && trialButton(c, now);
      // One decision at the line. Never extend a random press toward the pit.
      if (
        restricted ||
        c.tank ||
        !this.s.virtualTrack?.ring ||
        (c.cfg.autoFuel &&
          (status.mode & 5) === 5 &&
          status.fuel?.[c.id] <= c.cfg.fuelAt)
      )
        c.changeLane = false;
      if (c.changeLane && firstSwitchOpen(c, now - c.at)) {
        c.zone = "Zufälliger Spurwechsel";
        c.lane = true;
      }
      if (c.testLines === 4 && c.sector === 2 && c.lane) {
        c.gas = c.cfg.k1;
        c.pitAttempt = true;
      }
      if (
        c.pitAttempt &&
        c.testLines === 5 &&
        c.sector === 1 &&
        now - c.at < 1200
      ) {
        c.gas = c.cfg.k1;
        c.zone = "Boxenausfahrt";
      }
      const uncertain = status.pitUncertain?.[c.id];
      const fault = fuelRoute(c, status, now, {
        ring: this.s.virtualTrack?.ring,
        service: !!(this.sync.desk?.options.autoService&&this.sync.raceEvents?.cars.get(c.id)?.task),
        penalty: !!penalty,
        driveThrough,
        occupied:
          uncertain ||
          // Virtual cars target the same second stall even in two-stall mode.
          this.cars.some(
            (other) => other !== c && other.tank && !other.tank.yielding,
          ) ||
          (c.cfg.checkPitOccupancy !== false &&
            (status.pitUncertain?.some(Boolean) ||
              status.pit?.slice(0, 6).some((bit, i) => i !== c.id && bit))),
      });
      if (fault) return this.vehicleFault(c, fault);
      if (uncertain) {
        c.dirty = true;
        c.lane = false;
        c.changeLane = false;
        c.gas = Math.min(c.gas, c.cfg.k1, 8);
        c.zone = "Boxensignal unklar";
      }
      if (status.pit?.[c.id])
        c.gas = Math.min(4, c.gas);
      const original = r.cu.brakeLevels?.get(c.id);
      const held = r.cu.pitBrakes?.get(c.id);
      // The pit switch has no separate USB event. Use the measured split-to-line
      // time only for the approach. Full braking requires a real tank sensor.
      const approaching =
        c.tank?.phase === "route" &&
        c.sector === 2 &&
        (c.times[2].length ? now - c.at >= Math.min(...c.times[2]) * 0.85 :
          c.tank.driveThrough && now - c.at >= 4800);
      // Slow only the final approach. The tank sensor still triggers the stop.
      if (approaching && !c.tank.yielding && now - c.at >= 4800) {
        c.gas = Math.min(c.gas, 4);
        c.zone = "Boxenanfahrt · alle Weichen";
      }
      const level = c.tank?.phase === "fill" ? 10 : approaching && !driveThrough ? 7 : 0;
      if (level && original != null && (held ?? original) !== level)
        brakes.push([c.id, level]);
      if (held && !level) {
        // Keep throttle at zero until the original brake has been acknowledged.
        c.gas = 0;
        c.lane =
          !uncertain &&
          !this.sync.chaos?.cars.has(c.id) &&
          !status.pit?.some((bit, i) => i !== c.id && i < 6 && bit);
        c.zone = "Bremskraft zurückstellen";
        brakes.push([c.id, 0]);
      }
      if (c.resumedAt != null) {
        c.gas = Math.min(8, c.cfg.curve, c.gas);
        if (!c.tank && !held) {
          c.lane = false;
          c.zone = "Weiterfahrt bis zum Sensor";
        }
      }
      approachIncident(c, now);
      if (this.sync.desk) {
        const requested = c.gas;
        c.gas = this.sync.desk.throttle(c.id, requested, c.zone);
        if (c.gas < requested) c.cappedLap = true;
      }
      const pos = 1 + c.id * 2;
      frame =
        frame.slice(0, pos) +
        controllerFrame(c.id + 1, c.gas, c.lane).slice(pos, pos + 2) +
        frame.slice(pos + 2);
    }
    if (!any) return this.stop("Ziel erreicht");
    if (r.busy) return;
    r.busy = true;
    const commands = this.log.active
      ? this.cars
          .filter((c) => c.gas > 0 || c.lane)
          .map(({ id, gas, zone, lane }) => ({ id, gas, zone, lane }))
      : null;
    const parked = this.cars.filter((c) => c.pausePending);
    let sentAt;
    r.cu
      .controllerFrame(frame, () => {
        if (
          this.run !== r ||
          !this.guard() ||
          this.sync.cuStatus?.start !== 0 ||
          this.clock() - now > 100
        )
          return false;
        sentAt = this.clock();
        r.sent = true;
        return true;
      })
      .then(async () => {
        if (this.run === r) for (const c of parked) c.pausePending = false;
        if (commands && this.run === r) this.log.command(commands, sentAt);
        for (const [id, level] of brakes) {
          if (this.run !== r) return;
          const car = this.cars.find((c) => c.id === id);
          if (level) car.brakeOverride = r.cu.brakeLevels.get(id);
          await r.cu.pitBrake(
            id,
            level,
            () =>
              this.run === r &&
              this.guard() &&
              this.sync.cuStatus?.start === 0 &&
              (level !== 10 || this.sync.cuStatus.pit?.[id] === true),
          );
          if (!level) car.brakeOverride = null;
        }
      })
      .catch(() => {
        if (this.run === r)
          this.stop(
            brakes.length
              ? "Boxenbremse · CU prüfen"
              : "C-Befehl fehlgeschlagen",
          );
      })
      .finally(() => {
        r.busy = false;
      });
  }
  timer({ controller, sector, timestamp }) {
    this.log.timer({ controller, sector, timestamp });
    const r = this.run;
    if (!r) return;
    if (sector === 3) {
      if (r.waiting && this.sync.cuStatus?.start === 1) return;
      return this.interrupt("Chaos · nächste Startampel abwarten");
    }
    if (
      r.waiting ||
      ![1, 2].includes(sector) ||
      !Number.isInteger(timestamp) ||
      timestamp <= 0
    )
      return;
    const c = this.cars.find((c) => c.id === controller);
    if (!c || c.pausedAt != null || timestamp === c.last) return;
    const now = this.clock(),
      dt = timestamp - c.last;
    // A short echo is not another crossing. Keep the original time and watchdog.
    if (c.sector === sector && dt > 0 && dt < 250) return;
    if (c.resumedAt != null) {
      c.resumedAt = null;
      c.sector = null;
      c.last = null;
      c.pitSplit = null;
    }
    if (c.pitAttempt && c.sector === 2 && sector === 2 && dt > 0)
      return this.stop(
        "Boxendurchfahrt ohne Zielsignal · Zwischenzeit erreicht",
      );
    if (sector === 1 && c.tank?.phase === "route" && c.tank.yielding)
      c.tank = null;
    const pitBypass =
      c.pitSplit != null &&
      c.pitSplit === c.last &&
      c.sector === 2 &&
      sector === 2 &&
      dt >= 2500 &&
      dt <= 20000 &&
      this.s.virtualTrack?.ring &&
      this.sync.cuStatus?.pit?.[controller] === false;
    c.pitSplit = null;
    const validSection =
      c.sector && c.sector !== sector && dt >= 800 && dt <= 20000;
    finishSection(c, validSection, dt);
    const dynamic = c.cfg.mode === "track" || c.cfg.mode === "adaptive";
    const fallback = dynamic && c.sector && !pitBypass && !validSection;
    if (fallback && c.testLines != null)
      return this.stop("Sensorfolge unklar · Weichentest abgebrochen");
    // A bad event is only a new reference point. Do not learn its times,
    // fire a random switch or change the speed of another controller.
    if (c.resync || (c.cfg.mode === "human" && c.sector && !validSection)) c.dirty = true;
    c.resync = !!fallback;
    if (pitBypass || fallback) {
      c.line = null;
      c.paceReady = false;
      c.dirty = true;
    }
    if (dt < 0) c.line = null;
    if (sector === 1) c.paceReady = false;
    const learned = c.times[1].length >= 2 && c.times[2].length >= 2;
    if (validSection && !c.dirty) add(c.times[c.sector], dt);
    c.switchRoll =
      sector === 1 &&
      c.sector === 2 &&
      dt >= 800 &&
      dt <= 20000 &&
      !c.dirty &&
      c.cfg.mode !== "human" &&
      c.testLines == null &&
      (!this.log.active || r.normalSwitches) &&
      this.s.virtualTrack?.ring &&
      c.times[1].length >= 2 &&
      c.times[2].length >= 2 &&
      firstSwitchAt(c) < 2350 &&
      this.random();
    c.changeLane = typeof c.switchRoll === "number" &&
      c.switchRoll < switchChance(c, this.sync.desk?.vehicle(c.id)?.style);
    c.sector = sector;
    c.at = now;
    c.pitWatchAt = null;
    c.last = timestamp;
    if (sector === 1) {
      if (c.testLines != null) c.testLines++;
      const lap = timestamp - c.line;
      c.fullPaceLap = !c.cappedLap;
      c.cappedLap = false;
      c.cleanLap = false;
      c.outpaced = false;
      if (
        !c.dirty &&
        c.line != null &&
        lap >= 2500 &&
        lap <= 40000 &&
        !this.sync.chaos?.cars.has(c.id)
      ) {
        c.cleanLap = true;
        add(c.laps, lap, 5);
        c.paceReady = learned && c.raceStep != null;
        if (c.cfg.mode === "adaptive")
          pace(
            c,
            this.cars.filter((h) => h.cfg.mode === "human"),
          );
      }
      c.dirty = c.resync;
      c.line = timestamp;
    }
  }
}
