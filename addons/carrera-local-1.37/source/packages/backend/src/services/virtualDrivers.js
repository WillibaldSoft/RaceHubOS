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
    autoFuel: false,
    fuelAt: 4,
    fuelTo: 14,
  }));
const int = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
export function validate(slots) {
  if (!Array.isArray(slots) || slots.length !== 6)
    throw Error("Sechs Reglerplätze erforderlich.");
  const clean = slots.map((v, i) => {
    v = { autoFuel: false, fuelAt: 4, fuelTo: 14, ...v };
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
      (v.racePace && v.mode !== "track") ||
      typeof v.autoFuel !== "boolean" ||
      !int(v.fuelAt, 1, 13) ||
      !int(v.fuelTo, v.fuelAt + 1, 15) ||
      !int(v.reference, 0, 6)
    )
      throw Error("Ungültiges Profil für Regler " + (i + 1));
    return Object.fromEntries(
      Object.keys(defaults()[0]).map((k) => [
        k,
        k === "racePace" ? v[k] === true : v[k],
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
function add(a, v) {
  a.push(v);
  if (a.length > 3) a.shift();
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
  const boostUntil = (end) => Math.min(span, span * end + 75) - 180;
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
// Single diagnostic lap from K1 inside: cross out at the first double,
// return via the outer-to-inner curve switch and take the pit branch.
export function trialButton(c, now) {
  if (c.testLines !== 4 || c.times[1].length < 2 || c.times[2].length < 2)
    return false;
  const span = Math.min(...c.times[c.sector]);
  const elapsed = now - c.at;
  if (c.sector === 1)
    return elapsed >= firstSwitchAt(c) && elapsed < Math.min(span * 0.54, 2350);
  return (
    c.sector === 2 &&
    elapsed >= span * 0.56 &&
    elapsed < Math.min(span * 0.98, 4900)
  );
}
// Geraden / Grundgas. The pit and final corner remain at 8 across steps.
const raceSteps = [
  [8, 8],
  [12, 8],
  [12, 9],
  [15, 10],
  [15, 11],
];
function setRaceStep(car, step) {
  car.raceStep = Math.max(0, Math.min(step, raceSteps.length - 1));
  const [straight, curve] = raceSteps[car.raceStep];
  car.cfg = { ...car.cfg, straight, curve, k1: 8, brake: 65 };
  car.limit = straight;
}
export class VirtualDrivers {
  // Called after SessionService has ranked this crossing by laps and time.
  raceCrossing(driver) {
    const c = this.cars.find((c) => c.id === driver.controller);
    if (!this.active || !c?.paceReady || c.raceStep == null) return;
    c.paceReady = false;
    if (
      this.s.currentPhase !== "race" ||
      this.s.sessionStatus !== "active" ||
      driver.driverId !== c.driverId ||
      this.s.hasDriverFinished(driver) ||
      !driver.position
    )
      return;
    const rivals = this.s.sessionDrivers.filter(
      (d) =>
        d.driverId &&
        d.controller !== c.id &&
        !d._throttled &&
        !this.s.hasDriverFinished(d),
    );
    if (!rivals.length) return;
    const ahead = rivals.some(
      (d) =>
        d.totalLaps > driver.totalLaps ||
        (d.totalLaps === driver.totalLaps && d.totalTime < driver.totalTime),
    );
    const tied = rivals.some(
      (d) =>
        d.totalLaps === driver.totalLaps && d.totalTime === driver.totalTime,
    );
    if (!ahead && tied) return;
    const delta = ahead ? 1 : -1;
    setRaceStep(c, c.raceStep + delta);
    c.raceState = ahead ? "Rückstand" : "Führung";
    const row = this.log.pending.get(c.id);
    if (row) row.profile = c.cfg;
  }

  constructor(sync, profiles = new Map(), clock = () => performance.now()) {
    this.sync = sync;
    this.log = new DriverLog(this);
    this.profiles = profiles;
    this.manual = defaults()[0];
    this.clock = clock;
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
  allowed() {
    return (
      this.usb &&
      this.s?.activeSessionId &&
      ["practice", "qualif", "race"].includes(this.s.currentPhase) &&
      ["active", "finishing"].includes(this.s.sessionStatus) &&
      !this.s._finishing &&
      !this.sync.virtualController?.active
    );
  }
  autoReady() {
    const light = this.sync.cuStatus?.start;
    return !!(
      this.allowed() &&
      this.s.sessionStatus === "active" &&
      !this.s.sessionConfig?.startedAt &&
      this.autoSession !== this.s.activeSessionId &&
      !this.run &&
      !this.releasing &&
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
      nonce: this.nonce,
      active: this.active,
      session: this.s?.activeSessionId,
      track: this.s?.virtualTrack?.name,
      ring: !!this.s?.virtualTrack?.ring,
      usb: this.usb,
      reason: this.reason,
      waiting: !!this.run?.waiting,
      roster: roster.map((d) => ({ id: d.id, name: d.name, done: d.done })),
      cars: this.cars
        .filter((c) => c.cfg.mode !== "human")
        .map((c) => ({
          id: c.id,
          name: c.name,
          gas: this.run ? c.gas : 0,
          zone: c.zone,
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
    { session, nonce, confirmed, insidePitTrial = false },
    automatic = false,
  ) {
    if (
      this.run ||
      this.releasing ||
      this.checking ||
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
      this.cars = roster.map((c) => ({
        ...c,
        limit: c.cfg.mode === "adaptive" ? c.cfg.curve : c.cfg.straight,
        times: { 1: [], 2: [] },
        testLines: insidePitTrial ? 0 : null,
        laps: [],
        gas: 0,
        zone: "Start erwartet",
      }));
      if (this.s.currentPhase === "race") {
        for (const c of this.cars) if (c.cfg.racePace) setRaceStep(c, 2);
      }
      this.nonce = randomUUID();
      this.reason = "";
      this.autoSession = session;
      this.log.reset("Freigabe");
      this.run = {
        session,
        cu,
        generation,
        owner: randomUUID(),
        beat: this.clock(),
        automatic,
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
  heartbeat(owner) {
    if (this.run && owner === this.run.owner && this.guard())
      this.run.beat = this.clock();
  }
  stopDrive(reason) {
    // Cancel even a pending automatic request for this grid.
    if (this.s?.activeSessionId) this.autoSession = this.s.activeSessionId;
    this.nonce = randomUUID();
    return this.stop(reason);
  }
  stop(reason) {
    this.log.reset(reason);
    if (this.checking) this.nonce = randomUUID();
    const r = this.run;
    if (!r) return;
    this.run = null;
    this.nonce = randomUUID();
    this.reason = reason;
    clearInterval(this.watch);
    if (!r.sent) return;
    const same = () =>
      this.usb &&
      this.cu === r.cu &&
      r.generation === this.cu._connectionGeneration;
    if (!same()) {
      this.reason += " · Rückgabe nicht bestätigt, CU prüfen!";
      return;
    }
    this.releasing = true;
    return r.cu
      .controllerFrame(RELEASE, same)
      .catch(() => {
        this.reason += " · Rückgabe nicht bestätigt, CU prüfen!";
      })
      .finally(() => {
        this.releasing = false;
      });
  }
  status(status) {
    this.log.status(status);
    const now = this.clock(),
      gap = now - this.at;
    this.at = now;
    const r = this.run;
    if (!r || !this.guard()) return;
    if (!r.waiting && gap > 600) return this.stop("CU-Lücke");
    if (r.automatic && r.waiting) {
      if (status.start === 1) r.created = now;
      if (status.start === 7) r.green = true;
      if (status.start === 0 && !r.green)
        return this.stop("Startampel abgebrochen");
    }
    if (status.start !== 0) {
      if (r.waiting && status.start >= 1 && status.start <= 7) return;
      return this.stop("CU-Stopp · erneut freigeben");
    }
    if (!this.s.sessionConfig?.startedAt) {
      if (!r.waiting) this.stop("Start zurückgesetzt");
      return;
    }
    if (r.waiting) {
      r.waiting = false;
      for (const c of this.cars) c.at = now;
    }
    const roster = this.roster();
    let frame = RELEASE,
      any = false;
    for (const c of this.cars) {
      const restricted = status.pit?.[c.id] || this.sync.chaos?.cars.has(c.id);
      if (restricted) c.dirty = true;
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
      if (now - c.at > 20000)
        return this.stop("Regler " + (c.id + 1) + " · 20 s ohne Sensor");
      any = true;
      [c.gas, c.zone] = profile(c, now);
      if (restricted) {
        c.gas = c.cfg.k1;
        c.zone = "Box / Strafe";
      }
      c.lane = !restricted && trialButton(c, now);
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
      const fault = fuelRoute(c, status, now, {
        ring: this.s.virtualTrack?.ring,
        penalty: !!this.sync.chaos?.cars.has(c.id),
        occupied:
          this.cars.some((other) => other !== c && other.tank) ||
          status.pit?.slice(0, 6).some((bit, i) => i !== c.id && bit),
      });
      if (fault) return this.stop("Regler " + (c.id + 1) + " · " + fault);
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
      .then(() => {
        if (commands && this.run === r) this.log.command(commands, sentAt);
      })
      .catch(() => {
        if (this.run === r) this.stop("C-Befehl fehlgeschlagen");
      })
      .finally(() => {
        r.busy = false;
      });
  }
  timer({ controller, sector, timestamp }) {
    this.log.timer({ controller, sector, timestamp });
    const r = this.run;
    if (!r) return;
    if (sector === 3) return this.stop("Chaos · erneut freigeben");
    if (
      r.waiting ||
      ![1, 2].includes(sector) ||
      !Number.isInteger(timestamp) ||
      timestamp <= 0
    )
      return;
    const c = this.cars.find((c) => c.id === controller);
    if (!c || timestamp === c.last) return;
    const now = this.clock(),
      dt = timestamp - c.last;
    if (c.pitAttempt && c.sector === 2 && sector === 2 && dt > 0)
      return this.stop(
        "Boxendurchfahrt ohne Zielsignal · Zwischenzeit erreicht",
      );
    if (c.sector && (dt < 0 || c.sector === sector)) {
      if (c.cfg.mode !== "human" && c.cfg.mode !== "steady")
        return this.stop("Sensorfolge unklar · Regler " + (c.id + 1));
      if (dt < 0) c.line = null;
    }
    if (sector === 1) c.paceReady = false;
    const learned = c.times[1].length >= 2 && c.times[2].length >= 2;
    if (c.sector && c.sector !== sector && dt >= 800 && dt <= 20000) {
      if (!c.dirty) add(c.times[c.sector], dt);
    } else if (c.sector && c.cfg.mode !== "human" && c.cfg.mode !== "steady")
      return this.stop("Abschnittszeit unplausibel");
    c.sector = sector;
    c.at = now;
    c.last = timestamp;
    if (sector === 1) {
      if (c.testLines != null) c.testLines++;
      const lap = timestamp - c.line;
      if (
        !c.dirty &&
        c.line != null &&
        lap >= 2500 &&
        lap <= 40000 &&
        !this.sync.chaos?.cars.has(c.id)
      ) {
        add(c.laps, lap);
        c.paceReady = learned && c.raceStep != null;
        if (c.cfg.mode === "adaptive")
          pace(
            c,
            this.cars.filter((h) => h.cfg.mode === "human"),
          );
      }
      c.dirty = false;
      c.line = timestamp;
    }
  }
}
