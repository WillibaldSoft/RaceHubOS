import { PhoneChaos } from "../server/phone/chaos.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  VirtualDrivers,
  defaults,
  validate,
  profile,
  pace,
  fitsRing,
} from "../source/packages/backend/src/services/virtualDrivers.js";
test("Plan und Reglergrenzen", () => {
  const plan = JSON.parse(
    readFileSync(
      new URL(
        "../legacy-addons/track-planner/track-plans/froehlichring.json",
        import.meta.url,
      ),
    ),
  );
  assert(fitsRing(plan));
  plan.pieces[49].type = "Standardgerade";
  assert(!fitsRing(plan));
  const a = defaults();
  assert(a.every((s) => s.mode === "human"));
  a[0].mode = "adaptive";
  a[0].reference = 1;
  assert.throws(() => validate(a));
  a[0].reference = 2;
  a[0].straight = 8;
  assert.throws(() => validate(a));
});
test("Lernphase, Geraden, K1 und reale Vergleichszeit", () => {
  const cfg = {
    ...defaults()[0],
    mode: "adaptive",
    reference: "real",
    level: "easy",
  };
  const c = {
    cfg,
    limit: 2,
    laps: [12000, 12000, 12000],
    at: 0,
    sector: 1,
    times: { 1: [5000, 5000], 2: [5000] },
  };
  const h = [
    { id: 1, driverId: "real", laps: [9900, 10000, 17000] },
    { id: 4, laps: [13000, 13000, 13000] },
  ];
  pace(c, h);
  assert.equal(c.target, 11000);
  assert.equal(c.limit, 3);
  assert.equal(profile(c, 4300)[0], 2);
  c.times[2].push(5000);
  assert.equal(profile(c, 4300)[0], 3);
  c.sector = 2;
  assert.equal(profile(c, 1600)[0], 3);
  assert.match(profile(c, 3000)[1], /K1/);
  assert.equal(profile(c, 6000)[0], 2);
  c.laps = [8000, 8000, 8000];
  pace(c, h);
  assert.equal(c.limit, 2);
});
function setup() {
  let now = 0;
  const serial = {},
    sent = [],
    slots = defaults();
  slots[0].mode = "track";
  slots[5].mode = "steady";
  const source = {
    serial,
    connected: true,
    transport: serial,
    version: async () => "5339",
    controllerFrame: async (f, g) => {
      assert(g());
      sent.push(f);
    },
  };
  const sessionService = {
    activeSessionId: "s",
    virtualTrack: { ring: true },
    currentPhase: "practice",
    sessionStatus: "active",
    sessionConfig: { startedAt: 1 },
    hasDriverFinished: (d) => d.done,
    sessionDrivers: [0, 1, 5].map((controller) => ({
      controller,
      driverId: String(controller),
    })),
  };
  const sync = { sessionService, source, cuStatus: { start: 0 } };
  const b = new VirtualDrivers(
    sync,
    new Map([
      ["0", slots[0]],
      ["5", slots[5]],
    ]),
    () => now,
  );
  b.random = () => 0.99;
  b.status(sync.cuStatus);
  return {
    b,
    sent,
    sync,
    arm: () => b.arm({ confirmed: true, session: "s", nonce: b.nonce }),
    tick: (n) => {
      now += n;
      b.status(sync.cuStatus);
    },
  };
}
test("USB-Freigabe, Handregler, Chaos und Rückgabe", async () => {
  const { b, arm, tick, sync, sent } = setup();
  sync.sessionService.virtualTrack.ring = false;
  await assert.rejects(arm);
  sync.sessionService.virtualTrack.ring = true;
  await arm();
  for (const n of [2,3,4,5,6,7]) {
    sync.cuStatus.start=n;
    tick(50);
    assert.equal(sent.length, 0);
  }
  sync.cuStatus.start = 0;
  tick(50);
  assert.equal(sent[0], "C200000000020");
  await b.timer({ sector: 3 });
  assert.equal(sent.at(-1), "C000000000000");
  assert(!b.active);
});
test("Bedienfenster, CU und Sensor überwachen", async () => {
  for (const mode of ["beat", "cu", "sensor", "finish", "duplicate"]) {
    const { b, arm, tick, sync } = setup();
    const owner = await arm();
    tick(10);
    if (mode === "finish")
      sync.sessionService.sessionDrivers.forEach((d) => (d.done = true));
    if (mode === "duplicate")
      for (const timestamp of [100, 5100])
        b.timer({ sector: 1, controller: 0, timestamp });
    for (let i = 0; i < 45 && b.active; i++) {
      if (mode !== "beat") b.heartbeat(owner);
      tick(mode === "cu" ? 700 : 500);
      await Promise.resolve();
    }
    assert(!b.active, mode);
  }
});
test("Verzögerten Impuls nach Stopp verwerfen", async () => {
  const { b, arm, tick, sync } = setup();
  let guard;
  sync.source.controllerFrame = async (f, g) => {
    guard = g;
  };
  await arm();
  tick(10);
  b.stop("Test");
  assert.equal(guard(), false);
});
test("Handregler ohne Freigabe, fehlende Zwischenzeit und Chaos", () => {
  const { b, sent, tick } = setup();
  const cross = (sector, timestamp) =>
    b.timer({ controller: 1, sector, timestamp });
  b.log.control("start");
  cross(1, 100);
  cross(2, 5100);
  cross(1, 10600);
  cross(1, 21000);
  cross(3, 21100);
  const [lap, bad, chaos] = b.log.view().rows;
  assert.deepEqual(
    [lap.s1, lap.s2, lap.lap, lap.profile, lap.events],
    [5000, 5500, 10500, null, []],
  );
  assert(bad.invalid);
  assert.equal(chaos.invalid, "Chaos");
  assert.equal(sent.length, 0);
  tick(3600001);
  assert(!b.log.view().active);
  b.log.control("clear");
  assert.equal(b.log.rows.length, 0);
});
test("K1-Befehl ab Zwischenzeit und kein erfundener Bremsvorgang", async () => {
  for (const reduced of [true, false]) {
    const { b, arm, tick } = setup();
    b.log.control("start");
    const owner = await arm();
    const cross = (sector, timestamp) =>
      b.timer({ controller: 0, sector, timestamp });
    async function advance(n) {
      b.heartbeat(owner);
      tick(n);
      await new Promise((r) => setImmediate(r));
    }
    await advance(50);
    const c = b.cars[0];
    c.times = { 1: [5000, 5000], 2: [5000, 5000] };
    c.cfg.k1 = reduced ? 1 : 2;
    cross(1, 100);
    await advance(100);
    cross(2, 5100);
    for (let i = 0; i < 6; i++) await advance(500);
    cross(1, 10100);
    await b.stop("Test");
    const row = b.log.rows[0];
    assert.equal(row.k1Reduced, reduced);
    assert.equal(row.k1Ms, reduced ? 1500 : 3000);
    assert.equal(row.events.at(-1).gas, c.cfg.k1);
  }
});
test("Zwischenzeit vor Ziel startet keine Runde, USB-Status separat protokolliert", () => {
  const { b, sync } = setup();
  b.log.control("start");
  b.timer({ controller: 1, sector: 2, timestamp: 50 });
  assert.equal(b.log.pending.size, 0);
  const status = { type: "status", start: 0, mode: 5, pit: [false, false] };
  for (let i = 0; i < 2; i++) b.log.poll(status, sync.source);
  b.log.poll({ ...status, pit: [false, true] }, sync.source);
  b.log.poll(undefined, { lastPollHex: "3f", lastParseError: "test" });
  assert.equal(b.log.trace.length, 3);
  assert.equal(b.log.trace[2].hex, "3f");
  for (const [sector, timestamp] of [
    [1, 5000],
    [2, 10000],
    [1, 15000],
  ])
    b.timer({ controller: 1, sector, timestamp });
  assert.equal(b.log.rows.length, 1);
  assert.equal(b.log.rows[0].lap, 10000);
  b.log.control("clear");
  assert.equal(b.log.trace.length, 0);
});
test("Fröhlichring 12/8/7 bei 65 %, adaptive Grenze bleibt erhalten", () => {
  const a = defaults();
  Object.assign(a[0], {
    mode: "track",
    straight: 12,
    curve: 8,
    k1: 7,
    brake: 65,
  });
  const cfg = validate(a)[0];
  const c = {
    cfg,
    limit: cfg.straight,
    at: 0,
    sector: 2,
    times: { 1: [4800, 4800], 2: [5600, 5600] },
  };
  assert.equal(profile(c, 1500)[0], 12);
  assert.equal(profile(c, 3000)[0], 8);
  assert.equal(profile(c, 3200)[0], 7);
  a[0].straight = 13;
  assert.throws(() => validate(a));
  a[0].straight = 12;
  a[0].mode = "adaptive";
  assert.throws(() => validate(a));
});
test("12/9/8: Grundgas bis zur Zwischenzeit, längere Geraden und K1 bei 65 %", () => {
  const a = defaults();
  Object.assign(a[0], {
    mode: "track",
    straight: 12,
    curve: 9,
    k1: 8,
    brake: 65,
  });
  const c = {
    cfg: validate(a)[0],
    limit: 12,
    at: 0,
    sector: 1,
    times: { 1: [4748, 4797, 4740], 2: [5443, 5516, 5504] },
  };
  for (const [sector, end] of [
    [1, 0.95],
    [2, 0.415],
  ]) {
    c.sector = sector;
    const span = (Math.min(...c.times[sector]) * 8) / 9;
    const oldEnd = span * end - 180;
    assert.equal(profile(c, oldEnd + 50)[0], 12);
    assert.equal(profile(c, oldEnd + 80)[0], 9);
    if (sector === 1) {
      for (let t = 4000; t <= 4950; t += 10) assert.equal(profile(c, t)[0], 9);
      assert.equal(profile(c, 5000)[0], 8);
    } else {
      assert.equal(profile(c, span * 0.65 - 1)[0], 9);
      assert.equal(profile(c, span * 0.65 + 1)[0], 8);
    }
  }
});
test("15/10/8: Vollgas nur in beiden Zeitfenstern, Rücknahme ab 65 %", async () => {
  const { controllerFrame } =
    await import("../source/packages/backend/src/services/virtualController.js");
  const slots = defaults();
  Object.assign(slots[0], {
    mode: "track",
    straight: 15,
    curve: 10,
    k1: 8,
    brake: 65,
  });
  const cfg = validate(slots)[0];
  const c = {
    cfg,
    limit: cfg.straight,
    at: 0,
    sector: 1,
    times: { 1: [4800, 4900], 2: [5500, 5600] },
  };
  assert.equal(profile(c, 3100)[0], 10);
  assert.equal(profile(c, 3300)[0], 15);
  assert.equal(controllerFrame(1, profile(c, 3300)[0], false), "C?00000000000");
  assert.equal(profile(c, 3600)[0], 10);
  c.sector = 2;
  assert.equal(profile(c, 1200)[0], 10);
  assert.equal(profile(c, 1400)[0], 15);
  assert.equal(profile(c, 1800)[0], 10);
  assert.equal(profile(c, 2860)[0], 8);
  slots[0].straight = 16;
  assert.throws(() => validate(slots));
  slots[0].straight = 15;
  slots[0].mode = "adaptive";
  assert.throws(() => validate(slots));
});
test("Einmalige Weichenfahrt R1, erst nach Lern- und Referenzrunde", async () => {
  const { trialButton } =
    await import("../source/packages/backend/src/services/virtualDrivers.js");
  const c = { at: 0, sector: 1, times: { 1: [4900, 3700], 2: [5500, 4300] } };
  for (const n of [null, 0, 1, 2, 3, 5, 6]) {
    c.testLines = n;
    assert(!trialButton(c, 1300));
  }
  c.testLines = 4;
  assert(!trialButton(c, 600));
  assert(trialButton(c, 1300));
  assert(!trialButton(c, 2200));
  c.sector = 2;
  assert(!trialButton(c, 1450));
  assert(trialButton(c, 2850));
  assert(trialButton(c, 3800));
  assert(!trialButton(c, 4300));
  const { b, sync, tick, sent } = setup();
  b.log.control("start");
  const arm = () =>
    b.arm({
      confirmed: true,
      session: "s",
      nonce: b.nonce,
      insidePitTrial: true,
    });
  await assert.rejects(arm);
  sync.sessionService.sessionDrivers.length = 1;
  const owner = await arm();
  const car = b.cars[0];
  Object.assign(car, c);
  async function step(ms) {
    b.heartbeat(owner);
    tick(ms);
    await new Promise((r) => setImmediate(r));
  }
  for (let i = 0; i < 6; i++) await step(500);
  assert.equal(sent.at(-1), "C210000000000");
  sync.cuStatus.pit = [true];
  await step(100);
  assert.equal(sent.at(-1), "C200000000000");
  await b.stop("Test");
});
test("Doppelweiche: 15/11/8 vor dem Tastendruck drosseln, erst am Sensor freigeben", async () => {
  const { b, sync, tick, sent } = setup();
  sync.sessionService.sessionDrivers.length = 1;
  Object.assign(b.profiles.get("0"), {
    curve: 11,
    straight: 15,
    k1: 8,
    brake: 65,
  });
  b.log.control("start");
  const owner = await b.arm({
    confirmed: true,
    session: "s",
    nonce: b.nonce,
    insidePitTrial: true,
  });
  const c = b.cars[0];
  Object.assign(c, {
    sector: 1,
    testLines: 4,
    times: { 1: [4885, 3912], 2: [5568, 4291] },
    last: 38242,
  });
  async function step(ms) {
    b.heartbeat(owner);
    tick(ms);
    await new Promise((r) => setImmediate(r));
    return sent.at(-1);
  }
  await step(0);
  assert.equal(await step(500), "C;00000000000");
  assert.equal(await step(100), "C800000000000");
  assert.equal(await step(319), "C810000000000");
  for (let i = 0; i < 5; i++) await step(250);
  assert.equal(await step(12), "C800000000000");
  assert.equal(await step(270), "C800000000000");
  assert.equal(profile({ ...c, testLines: 3 }, 2451)[0], 15);
  for (let i = 0; i < 5; i++) assert.equal(await step(500), "C800000000000");
  b.timer({ controller: 0, sector: 2, timestamp: 43193 });
  assert.equal(await step(20), "C;00000000000");
  for (let i = 0; i < 5; i++) await step(500);
  assert.equal(sent.at(-1), "C810000000000");
  await b.stop("Test");
});
async function battle(phase = "race") {
  const { b, sync, arm, tick } = setup(), s = sync.sessionService;
  s.currentPhase = phase;
  s.sessionDrivers.length = 2;
  const [bot, human] = s.sessionDrivers;
  Object.assign(b.profiles.get("0"), {racePace:true, practicePace:true});
  b.random = () => 0.7;
  await arm();
  tick(20);
  const c = b.cars[0], ref = b.cars[1];
  for (const controller of [0,1]) b.timer({controller,sector:1,timestamp:100});
  function cross(d, time, dirty) {
    const controller = d.controller, car = b.cars[controller];
    car.dirty = dirty;
    b.timer({controller,sector:2,timestamp:car.line + 4000});
    b.timer({controller,sector:1,timestamp:time});
    Object.assign(d,{position:1,totalTime:time-100,totalLaps:(d.totalLaps||0)+1});
    b.raceCrossing(d);
    b.raceCrossing(d);
  }
  function lap(gap, dirty=false, ms=8500) {
    const time = ref.line + ms;
    if (gap >= 0) cross(human,time,false);
    cross(bot,time+gap,dirty);
    if (gap < 0) cross(human,time,false);
    return [c.limit,c.cfg.curve,c.cfg.k1,c.cfg.brake];
  }
  return {b,c,ref,lap,s};
}
test("Fünf saubere Runden, Angriff, Maximalrunde und wachsender Rückstand", async () => {
  const {b,c,ref,lap} = await battle();
  try {
    assert.deepEqual(lap(200),[14,10,8,65]);
    lap(400);
    assert.deepEqual(lap(800),[15,10,8,65]);
    assert.equal(c.raceState,"Angriff");
    assert(c.changeLane);
    assert(c.boostTrim > 0 && c.boostTrim <= 75);
    assert.deepEqual(lap(1600),[15,11,8,65]);
    assert(!c.outpaced);
    lap(2200);
    assert(c.outpaced);
    assert.equal(c.boostTrim,0);
    lap(2100,false,9000);
    assert(!c.outpaced);
    assert.equal(ref.laps.length,5);
    assert.equal(c.target,8500);
    lap(3000,true);
    assert(!c.outpaced);
    assert.equal(b.profiles.get("0").curve,2);
  } finally { await b.stop("Test"); }
});
test("Verteidigung, klare Führung und Schlussspurt nur im Rennen", async () => {
  for (const phase of ["race","practice"]) {
    const {b,c,lap,s} = await battle(phase);
    try {
      lap(-500); lap(-500); lap(-500);
      assert.equal(c.raceState,"Verteidigung");
      assert(!c.changeLane);
      lap(-2400);
      assert.deepEqual(lap(-4200),[13,9,8,65]);
      assert.deepEqual(lap(-4300),[11,8,8,65]);
      s.sessionConfig.maxLaps=10;
      lap(-4400);
      assert.equal(c.limit,phase==="race"?13:11);
      lap(-4500); lap(-4600);
      assert.equal(c.raceState,phase==="race"?"Schlussspurt":"Führung");
      assert.equal(c.cfg.k1,8);
    } finally { await b.stop("Test"); }
  }
});
test("Renntempo verändert weder Training noch Qualifying", async () => {
  for (const phase of ["practice", "qualif"]) {
    const { b, sync, arm } = setup();
    sync.sessionService.currentPhase = phase;
    b.profiles.get("0").racePace = true;
    await arm();
    assert.equal(b.cars[0].cfg.curve, 2);
    assert.equal(b.view().cars[0].racePace, null);
    await b.stop("Test");
  }
  const slots = defaults();
  delete slots[0].racePace;
  assert.equal(validate(slots)[0].racePace, false);
  slots[0].racePace = true;
  assert.throws(() => validate(slots));
});
test("Fahrerprofil wandert frei mit, menschliche Regler bleiben unberührt", async () => {
  const { b, arm, sync, tick, sent } = setup();
  b.profiles.delete("5");
  b.profiles.get("0").racePace = true;
  const s = sync.sessionService;
  s.currentPhase = "race";
  const bot = s.sessionDrivers[0],
    human = s.sessionDrivers[1];
  s.sessionDrivers = [human, bot];
  for (const index of [5, 2, 4, 0, 3, 1]) {
    bot.controller = index;
    human.controller = index === 0 ? 1 : 0;
    const view = b.view();
    assert.equal(view.slots[index].mode, "track");
    assert.equal(view.slots[human.controller].mode, "human");
    await arm();
    tick(50);
    assert.equal(
      sent.at(-1),
      "C" + "00".repeat(index) + "80" + "00".repeat(5 - index),
    );
    assert.equal(b.view().cars[0].racePace.straight, 14);
    await b.stop("Test");
  }
  s.sessionDrivers = [human];
  await assert.rejects(arm);
});
test("Tankfahrt: alle Weichen, 01 zum Tanken, Ausfahrt erst nach Tankanstieg", async () => {
  const { b, sync, arm, tick, sent } = setup();
  sync.sessionService.sessionDrivers.length = 1;
  Object.assign(b.profiles.get("0"), {
    mode: "steady",
    curve: 11,
    k1: 8,
    straight: 15,
    autoFuel: true,
    fuelAt: 4,
    fuelTo: 14,
  });
  const owner = await arm();
  async function step(fuel, pit = false, mode = 5) {
    b.heartbeat(owner);
    Object.assign(sync.cuStatus, { fuel: [fuel], pit: [pit], mode });
    tick(100);
    await new Promise((r) => setImmediate(r));
    return sent.at(-1);
  }
  assert.equal(await step(4, false, 4), "C;00000000000");
  assert.equal(await step(5), "C;00000000000");
  for (let i = 0; i < 12; i++) assert.equal(await step(4), "C;10000000000");
  assert.equal(await step(4, true), "C010000000000");
  assert.equal(await step(9, true), "C010000000000");
  assert.equal(await step(14, true), "C400000000000");
  for (let i = 0; i < 12; i++) assert.equal(await step(14), "C600000000000");
  assert.equal(await step(14), "C;00000000000");
  await b.stop("Test");
});
test("Kein Weichenkommando bei Reparatur, belegter Box oder fremder Strecke, Stopp bei Tankfehlern", async () => {
  const { fuelRoute } =
    await import("../source/packages/backend/src/services/virtualFuel.js");
  const cfg = { curve: 11, autoFuel: true, fuelAt: 4, fuelTo: 14 };
  const c = { cfg, id: 3, gas: 11, lane: false };
  const s = {
    mode: 5,
    pit: [false, false, false, false],
    fuel: [12, 12, 12, 3],
  };
  for (const options of [
    { ring: false },
    { ring: true, penalty: true },
    { ring: true, occupied: true },
  ]) {
    fuelRoute(c, s, 10, options);
    assert.equal(c.lane, false);
  }
  const route = (now) => fuelRoute(c, s, now, { ring: true });
  route(20);
  assert(c.lane);
  s.pit[3] = true;
  route(200);
  assert.equal(c.gas, 0);
  assert.match(route(5300), /steigt nicht/);
  s.pit[3] = false;
  assert.match(route(5400), /verloren/);
  const slots = defaults();
  slots[0].fuelAt = 10;
  slots[0].fuelTo = 10;
  assert.throws(() => validate(slots));
});
test("Zuordnung startet Dom nur bei Grün und lässt Regler 1 frei", async () => {
  const { b, sync, sent, tick } = setup();
  const s = sync.sessionService;
  s.sessionConfig.startedAt = null;
  b.profiles.clear();
  b.profiles.set("1", {
    ...defaults()[0],
    mode: "adaptive",
    curve: 8,
    straight: 8,
    k1: 8,
  });
  const auto = () => b.arm({ session: "s", nonce: b.nonce }, true);
  await assert.rejects(auto);
  sync.cuStatus.start = 1;
  tick(50);
  assert.equal(b.view().autoReady, true);
  await auto();
  for (const light of [1, 2, 3, 4, 5, 6, 7]) {
    sync.cuStatus.start = light;
    tick(50);
  }
  assert.deepEqual(sent, []);
  s.sessionConfig.startedAt = 1;
  sync.cuStatus.start = 0;
  tick(50);
  assert.equal(sent[0], "C008000000000");
  await b.stop("Stopp");
  s.sessionConfig.startedAt = null;
  sync.cuStatus.start = 1;
  tick(50);
  await assert.rejects(auto);
});
test("Kein automatischer Einstieg in laufende Fahrt oder nach ESC", async () => {
  const { b, sync, sent, tick } = setup();
  sync.cuStatus.start = 1;
  tick(50);
  const auto = () => b.arm({ session: "s", nonce: b.nonce }, true);
  await assert.rejects(auto);
  sync.sessionService.sessionConfig.startedAt = null;
  await auto();
  sync.cuStatus.start = 0;
  tick(50);
  assert.equal(b.active, false);
  assert.deepEqual(sent, []);
});
test("Stopp sperrt die Startautomatik auch vor der Freigabe", async () => {
  const { b, sync, tick, sent } = setup();
  sync.sessionService.sessionConfig.startedAt = null;
  sync.cuStatus.start = 1;
  tick(50);
  assert(b.view().autoReady);
  const nonce = b.nonce;
  await b.stopDrive("ESC");
  assert(!b.view().autoReady);
  await assert.rejects(b.arm({ session: "s", nonce }, true));
  assert.deepEqual(sent, []);
  sync.sessionService.activeSessionId = "next";
  assert(b.view().autoReady);
});
test("Zufallsweiche pro Runde, Tankroute hat Vorrang", async () => {
  for (const roll of [0.29, 0.59, 0.6]) {
    const { b, sync, arm, tick, sent } = setup();
    sync.sessionService.sessionDrivers.length = 1;
    Object.assign(b.profiles.get("0"), {
      curve: 11,
      k1: 8,
      straight: 15,
      autoFuel: true,
    });
    Object.assign(sync.cuStatus, { fuel: [13], pit: [false], mode: 5 });
    let draws = 0;
    b.random = () => {
      draws++;
      return roll;
    };
    if (roll === 0.59) b.log.control("start");
    const owner = await b.arm({
      session: "s",
      nonce: b.nonce,
      confirmed: true,
      normalSwitches: roll === 0.59,
    });
    async function step(ms) {
      b.heartbeat(owner);
      tick(ms);
      await new Promise((r) => setImmediate(r));
      return sent.at(-1);
    }
    await step(0);
    const c = b.cars[0];
    Object.assign(c, {
      sector: 2,
      last: 4000,
      times: { 1: [4000, 4000], 2: [4000, 4000] },
    });
    b.timer({ controller: 0, sector: 1, timestamp: 8000 });
    await step(400);
    assert.equal(await step(200), "C;00000000000");
    assert.equal(
      await step(350),
      roll < 0.6 ? "C;10000000000" : "C;00000000000",
    );
    for (let i = 0; i < 4; i++) await step(350);
    assert.equal(c.lane, false);
    assert.equal(draws, 1);
    assert.equal(c.gas, profile(c, 2350)[0]);
    b.timer({ controller: 0, sector: 2, timestamp: 12000 });
    assert.equal(c.changeLane, false);
    sync.cuStatus.fuel[0] = 4;
    assert.equal(await step(100), "C710000000000");
    await b.stop("Test");
  }
});
test("Boxendurchfahrt ohne Tanken erst bei bestätigter Einfahrt auf Gas 4 begrenzen", async () => {
  const { b, sync, arm, tick, sent } = setup();
  sync.sessionService.sessionDrivers.length = 1;
  Object.assign(b.profiles.get("0"), { mode: "steady", curve: 9, k1: 8 });
  await arm();
  for (const pit of [false, true, false]) {
    sync.cuStatus.pit = [pit];
    tick(100);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(sent.at(-1), pit ? "C400000000000" : "C900000000000");
  }
  await b.stop("Test");
});
test("CU-Stopp, Chaos und Pause: nur mit neuer Ampel bei Grün weiterfahren", async () => {
  for (const kind of [
    "CU",
    "Chaos",
    "Handy",
    "Handy ohne Bestätigung",
    "Pause",
  ]) {
    const { b, sync, sent, arm, tick } = setup();
    await arm();
    tick(50);
    await new Promise((resolve) => setImmediate(resolve));
    const light = (n) => {
      sync.cuStatus.start = n;
      tick(100);
    };
    if (kind === "Chaos") await b.timer({ sector: 3 });
    if (kind.startsWith("Handy")) {
      const session = sync.sessionService;
      session.getDriverByController = (id) =>
        session.sessionDrivers.find((d) => d.controller === id);
      sync.bots = b;
      sync.lastStatusAt = Date.now();
      sync.source.chaosStop = async (guard) => {
        assert(guard());
        if (kind !== "Handy") throw Error("USB");
      };
      const phone = new PhoneChaos(session, sync);
      const driver = session.sessionDrivers[1];
      assert(phone.request(driver, phone.view(driver).key));
      assert(!b.active);
      await settled();
      light(0);
      assert(!b.autoReady());
      assert.deepEqual(sent, ["C200000000020", "C000000000000"]);
    }
    if (kind === "Pause") {
      sync.sessionService.sessionStatus = "paused";
      await b.interrupt("Pause");
      assert(!b.autoReady());
      sync.sessionService.sessionStatus = "active";
    }
    light(1);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(sent, ["C200000000020", "C000000000000"]);
    assert(!b.autoReady());
    light(2);
    assert(b.autoReady());
    await b.arm({ session: "s", nonce: b.nonce }, true);
    for (const n of [3, 4, 5, 6, 7]) light(n);
    assert.equal(sent.length, 2);
    light(0);
    assert.equal(sent.at(-1), "C200000000020");
    await b.stop("Test");
  }
});
test("Kein Wiederanlauf nach ESC, Stopp, Fahrerwechsel oder USB-Fehler", async () => {
  for (const kind of ["ESC", "Stopp", "Wechsel", "USB", "Freigabefehler"]) {
    const { b, sync, arm, tick } = setup();
    await arm();
    tick(50);
    await new Promise((resolve) => setImmediate(resolve));
    if (kind === "Freigabefehler")
      sync.source.controllerFrame = async () => {
        throw Error("USB");
      };
    sync.cuStatus.start = 1;
    tick(50);
    await new Promise((resolve) => setImmediate(resolve));
    if (kind === "ESC") {
      sync.cuStatus.start = 0;
      tick(50);
    }
    if (kind === "Stopp") await b.stopDrive("Manuell");
    if (kind === "Wechsel")
      sync.sessionService.sessionDrivers[0].driverId = "neu";
    if (kind === "USB") sync.source._connectionGeneration = 42;
    sync.cuStatus.start = 2;
    tick(50);
    assert(!b.autoReady(), kind);
  }
});
test("Fritz R2: nach bestätigtem Tanken ohne Zielkontakt an der Zwischenzeit synchronisieren", async () => {
  for (const next of [1, 2]) {
    const { b, sync, arm, tick } = setup();
    sync.sessionService.sessionDrivers.length = 2;
    b.profiles.clear();
    b.profiles.set("1", {
      ...defaults()[0],
      mode: "track",
      curve: 10,
      straight: 14,
      k1: 8,
      autoFuel: true,
    });
    const owner = await arm();
    async function step(fuel, pit, ms = 100) {
      b.heartbeat(owner);
      Object.assign(sync.cuStatus, {
        fuel: [9, fuel],
        pit: [false, pit],
        mode: 5,
      });
      tick(ms);
      await new Promise((resolve) => setImmediate(resolve));
    }
    const timer = (sector, timestamp) =>
      b.timer({ controller: 1, sector, timestamp });
    await step(5, false);
    const c = b.cars[1];
    Object.assign(c, {
      sector: 2,
      last: 13943,
      line: 10000,
      times: { 1: [3943, 3867], 2: [4357, 4535] },
    });
    await step(4, false);
    await step(4, true);
    assert.equal(c.gas, 0);
    await step(14, true);
    assert.equal(c.gas, 4);
    for (let i = 0; i < 18; i++) await step(13, false, 500);
    assert.equal(c.tank, null);
    timer(next, 24000);
    assert(b.active);
    assert.equal(c.sector, next);
    assert.equal(c.last, 24000);
    assert.deepEqual(c.laps, []);
    assert.deepEqual(c.times, { 1: [3943, 3867], 2: [4357, 4535] });
    if (next === 2) {
      timer(1, 28400);
      assert.equal(c.line, 28400);
      assert.deepEqual(c.laps, []);
      timer(2, 32400);
      timer(1, 36800);
      assert.deepEqual(c.laps, [8400]);
    }
    await b.stop("Test");
  }
});
test("Kurzes Sensorecho ignorieren, bei Zeitrücksprung oder Wiederholung weiterfahren", async () => {
  for (const time of [9000, 18000]) {
    const { b, arm, tick } = setup();
    await arm();
    tick(50);
    const timer = (timestamp) =>
      b.timer({ controller: 0, sector: 2, timestamp });
    timer(10000);
    tick(100);
    timer(10100);
    assert.equal(b.cars[0].last, 10000);
    assert.equal(b.cars[0].at, 50);
    assert(b.active);
    await timer(time);
    assert(b.active && b.cars[0].resync);
    assert.equal(profile(b.cars[0], 200)[0], 2);
    await b.stop("Test");
  }
});
test("Fritz fährt bei wiederholten Sensorlücken mit Gas 8 bis zum nächsten gültigen Abschnitt", async () => {
  for (const next of [1, 2]) {
    const { b, sync, arm, tick } = setup();
    sync.sessionService.sessionDrivers.length = 1;
    Object.assign(b.profiles.get("0"), { curve: 10, straight: 14, k1: 8 });
    const owner = await arm();
    tick(50);
    const c = b.cars[0];
    Object.assign(c, {
      sector: 2,
      last: 10000,
      line: 6057,
      laps: [8322, 8402, 8300],
      times: { 1: [3943, 3867], 2: [4357, 4535] },
    });
    async function advance() {
      for (let i = 0; i < 20; i++) {
        b.heartbeat(owner);
        tick(415);
        await new Promise((resolve) => setImmediate(resolve));
      }
    }
    await advance();
    b.timer({ controller: 0, sector: 2, timestamp: 18300 });
    assert(b.active && c.resync);
    assert.equal(profile(c, c.at + 1200)[0], 8);
    assert.equal(c.changeLane, false);
    if (next === 2) await advance();
    await b.timer({
      controller: 0,
      sector: next,
      timestamp: next === 1 ? 22700 : 26600,
    });
    assert(b.active);
    assert.equal(c.resync, next === 2);
    if (next === 2) {
      await advance();
      assert.equal(c.gas, 8);
      assert.equal(c.lane, false);
      b.timer({ controller: 0, sector: 1, timestamp: 34900 });
    }
    assert.deepEqual(c.laps, [8322, 8402, 8300]);
    assert.deepEqual(c.times[2], [4357, 4535]);
    assert(!c.resync);
    await b.stop("Test");
  }
});
test("Tankstopp auf allen Reglern: Gas 0 vor Bremse 10, keine Ausfahrt vor Rückstellung", async () => {
  for (let slot = 0; slot < 6; slot++) {
    const abort = slot === 1;
    const frame = (gas, lane = 1) =>
      "C" + "00".repeat(slot) + gas + lane + "00".repeat(5 - slot);
    const { b, sync, arm, tick, sent } = setup();
    sync.sessionService.sessionDrivers = [{ controller: slot, driverId: "1" }];
    b.profiles.clear();
    b.profiles.set("1", {
      ...defaults()[0],
      mode: "track",
      curve: 10,
      straight: 14,
      k1: 8,
      autoFuel: true,
    });
    const cu = sync.source;
    cu.brakeLevels = new Map([[slot, 5]]);
    cu.pitBrakes = new Map();
    cu.pitBrake = async (id, on, guard) => {
      assert(guard());
      assert.equal(id, slot);
      sent.push(on === 7 ? "approach" : on ? "max" : "restore");
      if (on) cu.pitBrakes.set(id, on);
      else cu.pitBrakes.delete(id);
    };
    await arm();
    async function step(fuel, pit) {
      Object.assign(sync.cuStatus, {
        mode: 5,
        pit: Array(6).fill(false).with(slot, pit),
        fuel: Array(6).fill(12).with(slot, fuel),
      });
      tick(90);
      await new Promise((resolve) => setImmediate(resolve));
    }
    await step(4, false);
    Object.assign(b.cars[0], {
      sector: 2,
      at: -3900,
      times: { 1: [3900, 4000], 2: [4400, 4500] },
    });
    await step(4, false);
    assert.deepEqual(sent.slice(-2), [frame(7), "approach"]);
    b.cars[0].at = 270 - 4799;
    await step(4, false);
    assert.equal(sent.at(-1), frame(7));
    await step(4, false);
    assert.equal(sent.at(-1), frame(4));
    await step(4, true);
    assert.deepEqual(sent.slice(-2), [frame(0), "max"]);
    await step(10, true);
    assert.equal(sent.filter((s) => s === "max").length, 1);
    if (!abort) {
      await step(14, true);
      assert.deepEqual(sent.slice(-2), [frame(0), "restore"]);
      await step(14, false);
      assert.equal(sent.at(-1), frame(6, 0));
    }
    await b.stop("Test");
    assert.equal(sent.filter((s) => s === "restore").length, 1);
  }
});
test("Nur neutrale Rückgabe wiederholen und bei Doppelfehler sperren", async () => {
  for (const mode of ["success", "failed", "disconnect"]) {
    const { b, sync, arm, tick } = setup();
    await arm();
    tick(50);
    await new Promise((resolve) => setImmediate(resolve));
    const frames = [];
    sync.source.controllerFrame = async (frame, guard) => {
      assert(guard());
      frames.push(frame);
      if (mode === "disconnect") sync.source._connectionGeneration = 1;
      if (frames.length === 1 || mode !== "success") throw Error("Timeout");
    };
    const pending = b.stop("USB-Zeitüberschreitung");
    assert(b.view().releasing);
    await pending;
    assert.deepEqual(
      frames,
      Array(mode === "disconnect" ? 1 : 2).fill("C000000000000"),
    );
    assert.equal(b.view().releaseFailed, mode !== "success");
    assert(!b.view().releasing);
    assert(!b.active);
    if (mode !== "success") await assert.rejects(arm);
  }
});
const settled = () => new Promise((resolve) => setImmediate(resolve));
test("Reglersperre übersteht Reset und Sitzungswechsel bis zur bestätigten neutralen Rückgabe", async () => {
  const { b, sync, arm, tick } = setup();
  await arm();
  tick(50);
  await settled();
  const frames = [];
  sync.source.controllerFrame = async (f) => {
    frames.push(f);
    throw Error("Timeout");
  };
  await b.stop("USB");
  await b.stop("CU-Reset");
  await b.stop("Sitzungswechsel");
  sync.sessionService.activeSessionId = "s2";
  sync.sessionService.sessionConfig.startedAt = null;
  sync.cuStatus.start = 1;
  tick(50);
  assert(b.view().releaseFailed);
  assert(!b.autoReady());
  await assert.rejects(
    b.arm({ session: "s2", confirmed: true, nonce: b.nonce }),
  );
  await assert.rejects(b.recover({ nonce: b.nonce, confirmed: false }));
  await assert.rejects(b.recover({ nonce: b.nonce, confirmed: true }));
  assert(b.needsRecovery);
  sync.source.controllerFrame = async (f, g) => {
    assert(g());
    frames.push(f);
  };
  await b.recover({ nonce: b.nonce, confirmed: true });
  assert(!b.needsRecovery);
  assert(!b.autoReady());
  assert.deepEqual(frames, Array(4).fill("C000000000000"));
});
test("CU-Stopp in beiden Bremsphasen: bei Grün erst Profil bestätigen, dann Gas", async () => {
  for (const stage of [7, 10]) {
    const { b, sync, arm, tick, sent } = setup();
    const cu = sync.source;
    await arm();
    tick(50);
    await settled();
    cu.brakeLevels = new Map([[0, 5]]);
    cu.pitBrakes = new Map([[0, stage]]);
    let ack;
    cu.pitBrake = async (id, level, guard) => {
      assert(guard());
      assert.equal(id, 0);
      assert.equal(level, false);
      await new Promise((resolve) => {
        ack = resolve;
      });
      cu.pitBrakes.delete(id);
    };
    const light = (n) => {
      sync.cuStatus.start = n;
      tick(60);
    };
    light(1);
    await settled();
    assert.deepEqual(b.view().pendingBrakes, [1]);
    light(2);
    assert(b.autoReady());
    await b.arm({ session: "s", nonce: b.nonce }, true);
    for (const n of [3, 4, 5, 6, 7]) light(n);
    assert.equal(ack, undefined);
    light(0);
    light(0);
    assert.equal(sent.length, 2);
    ack();
    await settled();
    assert(!b.needsRecovery);
    light(0);
    assert.equal(sent.length, 3);
    await b.stop("Ende");
  }
});
test("Abgebrochene Ampel stellt auch ohne Neustart zurück und sperrt bei fehlender Bestätigung", async () => {
  for (const fail of [true, false]) {
    const { b, sync, arm, tick } = setup();
    await arm();
    tick(60);
    await settled();
    sync.source.pitBrakes = new Map([[0, 10]]);
    sync.source.pitBrake = async (id) => {
      if (fail) throw Error("Timeout");
      sync.source.pitBrakes.delete(id);
    };
    sync.cuStatus.start = 1;
    tick(50);
    await settled();
    assert(b.needsRecovery);
    sync.cuStatus.start = 0;
    tick(50);
    await settled();
    assert.equal(b.view().releaseFailed, fail);
    assert.equal(b.needsRecovery, fail);
    assert(!b.active);
  }
});
test("Späte Belegung durch Handregler sperrt die Weiche bis zur Ziellinie", async () => {
  const { b, sync, arm, tick, sent } = setup();
  sync.sessionService.sessionDrivers.length = 2;
  Object.assign(b.profiles.get("0"), {
    mode: "track",
    k1: 8,
    curve: 10,
    straight: 14,
    autoFuel: true,
  });
  await arm();
  const step = async (occupied) => {
    Object.assign(sync.cuStatus, {
      mode: 5,
      pit: [false, occupied],
      fuel: [4, 8],
    });
    tick(80);
    await settled();
  };
  await step(false);
  const c = b.cars[0];
  Object.assign(c, {
    sector: 2,
    last: 4000,
    at: -4800,
    times: { 1: [4000, 4000], 2: [4400, 4400] },
  });
  await step(false);
  assert.equal(sent.at(-1), "C410000000000");
  await step(true);
  assert.equal(sent.at(-1), "C400000000000");
  await step(false);
  assert.equal(sent.at(-1), "C400000000000");
  b.timer({ controller: 0, sector: 1, timestamp: 10000 });
  await step(false);
  assert(c.lane);
  await b.stop("Ende");
});
test("Zwei virtuelle Fahrer mit Tankbedarf wählen die Box nacheinander", async () => {
  const { b, sync, arm, tick } = setup();
  for (const cfg of b.profiles.values())
    Object.assign(cfg, {
      mode: "track",
      checkPitOccupancy: false,
      autoFuel: true,
      k1: 8,
      curve: 10,
      straight: 14,
    });
  await arm();
  const pit = Array(6).fill(false);
  const fuel = Array(6).fill(4);
  Object.assign(sync.cuStatus, { mode: 5, pit, fuel });
  const poll = async () => {
    tick(80);
    await settled();
  };
  await poll();
  assert(b.cars[0].lane && !b.cars.find((c) => c.id === 5).lane);
  pit[0] = true;
  await poll();
  assert.equal(b.cars[0].gas, 0);
  assert(!b.cars.find((c) => c.id === 5).lane);
  fuel[0] = 14;
  await poll();
  assert.equal(b.cars[0].gas, 4);
  assert(!b.cars.find((c) => c.id === 5).lane);
  pit[0] = false;
  for (let n = 0; n < 16; n++) await poll();
  assert(b.cars.find((c) => c.id === 5).lane);
  await b.stop("Ende");
});
test("CU-Wechsel während der neutralen Rückgabe hält den Start gesperrt", async () => {
  const { b, sync, arm, tick } = setup();
  await arm();
  tick(50);
  await settled();
  sync.source.controllerFrame = async () => {
    sync.source._connectionGeneration = 2;
  };
  await b.stop("Stopp");
  assert(b.needsRecovery);
  assert(b.releaseFailed);
  assert(!b.autoReady());
});
test("Boxenprüfung ist für bestehende Profile aktiv und nur boolesch wählbar", () => {
  const slots = defaults();
  delete slots[0].checkPitOccupancy;
  assert.equal(validate(slots)[0].checkPitOccupancy, true);
  slots[0].checkPitOccupancy = "false";
  assert.throws(() => validate(slots));
});
test("Zweiter Tankplatz bei früher und später Belegung durch einen Handregler", async () => {
  for (const early of [false, true]) {
    const { b, sync, arm, tick } = setup();
    Object.assign(b.profiles.get("0"), {
      autoFuel: true,
      checkPitOccupancy: false,
      curve: 10,
      straight: 14,
      k1: 8,
    });
    await arm();
    const pit = [false, early, false, false, false, false];
    Object.assign(sync.cuStatus, { mode: 5, pit, fuel: [4, 8, 8, 8, 8, 8] });
    const step = async () => {
      tick(80);
      await settled();
    };
    await step();
    const car = b.cars[0];
    assert(car.lane);
    pit[1] = true;
    await step();
    assert(car.lane);
    assert.equal(car.tank.phase, "route");
    pit[0] = true;
    await step();
    assert.equal(car.gas, 0);
    assert.equal(car.tank.phase, "fill");
    await b.stop("Ende");
  }
});
test("Einzelfahrpause, Handystopp und Weiterfahrt bis zum Sensor", async () => {
  const { b, arm, tick, sent, sync } = setup();
  Object.assign(b.profiles.get("0"), { curve: 10, straight: 14, k1: 8 });
  const owner = await arm();
  const change = (id, paused, revision = b.view().pauseRevision) =>
    b.setPaused({ owner, session: "s", id, paused, revision });
  const next = async (dt = 80) => {
    tick(dt);
    await settled();
  };
  await next();
  const first = sent.at(-1);
  assert.notEqual(first.slice(1, 3), "00");
  assert.notEqual(first.slice(11), "00");
  assert.throws(() => change(1, true));
  assert.throws(() =>
    b.setPaused({
      session: "s",
      owner: "falsch",
      id: 0,
      paused: true,
      revision: 0,
    }),
  );
  change(0, true);
  assert.throws(() => change(0, false));
  await next();
  assert.equal(sent.at(-1), "C0000000000" + first.slice(11));
  assert.equal(b.view().cars[0].pausePending, false);
  assert.equal(sync.sessionService.sessionStatus, "active");
  b.pauseFromPhone("s");
  await next();
  assert.equal(sent.at(-1), "C000000000000");
  assert.throws(() => change(null, false, 1));
  for (let n = 0; n < 50; n++) {
    b.heartbeat(owner);
    await next(450);
  }
  assert(b.active);
  assert.equal(sent.at(-1), "C000000000000");
  b.timer({ controller: 0, sector: 2, timestamp: 1000 });
  assert.equal(b.cars[0].sector, undefined);
  change(null, false);
  await next();
  assert.equal(sent.at(-1).slice(1, 3), "80");
  assert.equal(sent.at(-1).slice(3, 5), "00");
  assert.notEqual(sent.at(-1).slice(11), "00");
  b.timer({ controller: 0, sector: 1, timestamp: 40000 });
  assert(!b.cars[0].resync);
  assert.deepEqual(b.cars[0].laps, []);
  await b.stop("Ende");
  await assert.rejects(async () => b.pauseFromPhone("s"));
});
test("Fahrpause ersetzt weder USB-Wächter noch ESC und übersteht Chaos", async () => {
  const { b, arm, tick, sync } = setup();
  await arm();
  tick(80);
  await settled();
  b.pauseFromPhone("s");
  tick(80);
  await settled();
  sync.cuStatus.start = 1;
  tick(80);
  await settled();
  sync.cuStatus.start = 2;
  tick(80);
  await b.arm({ session: "s", nonce: b.nonce }, true);
  for (const n of [3,4,5,6,7]) { sync.cuStatus.start=n; tick(80); }
  sync.cuStatus.start = 0;
  tick(80);
  await settled();
  assert(b.view().cars.every((c) => c.paused));
  await b.stopDrive("ESC");
  assert(!b.active);
  assert.throws(() => b.pauseFromPhone("s"));
});
test("Handy erneuert nicht den Kontakt zum Bedienfenster", async () => {
  const { b, arm, tick } = setup();
  await arm();
  for (let i = 0; i < 6; i++) {
    tick(400);
    await settled();
    if (b.active) b.pauseFromPhone("s");
  }
  assert(!b.active);
  assert.match(b.reason, /Bedienfenster/);
});
test("Fritz: Motorreparatur und Ausfahrt zählen getrennt von 20 Sekunden ohne Streckensensor",async()=>{
  for (const stuck of [false,true]) {
    const {b,sync,arm,tick}=setup();
    b.profiles.delete("5");
    Object.assign(b.profiles.get("0"),{autoFuel:true,curve:10,straight:14,k1:8});
    const owner=await arm();
    const job={task:"engine",working:false,ms:0};
    sync.desk={options:{autoService:true},throttle:(_,g)=>g};
    sync.raceEvents={cars:new Map([[0,job]])};
    Object.assign(sync.cuStatus,{mode:5,pit:[false],fuel:[13]});
    const step=async()=>{b.heartbeat(owner);tick(100);await settled()};
    await step();
    const car=b.cars[0];
    car.at=-12000;
    sync.cuStatus.pit[0]=true;
    await step();
    assert.equal(car.gas,0);
    job.working=true;
    for(let i=0;i<100 && b.active;i++){
      if(!stuck)job.ms+=100;
      await step();
    }
    if(stuck){
      assert.match(b.reason,/Boxenservice ohne Fortschritt/);
      continue;
    }
    assert(b.active);
    job.task=null;
    job.working=false;
    await step();
    assert.equal(car.gas,4);
    sync.cuStatus.pit[0]=false;
    for(let i=0;i<45;i++)await step();
    assert(b.active);
    assert.equal(car.at,-12000);
    for(let i=0;i<160 && b.active;i++)await step();
    assert.match(b.reason,/20 s ohne Sensor/);
    await b.stop("Ende");
  }
});

test("Fahrzeugfehler stoppt alle einmal und setzt Sensorzeiten erst mit Startampel neu", async () => {
  for (const fail of [false,true]) {
    const {b, sync, sent, arm, tick} = setup();
    const s = sync.sessionService;
    s.getDriverByController = id => s.sessionDrivers.find(d => d.controller === id);
    s.isActive = () => true;
    sync.bots = b;
    sync.phoneChaos = new PhoneChaos(s, sync);
    let presses = 0;
    sync.source.chaosStop = async guard => {
      assert(guard());
      presses++;
      if (fail) throw Error("USB");
    };
    await arm(); tick(50); await settled();
    const light = n => {
      sync.lastStatusAt = Date.now();
      sync.cuStatus.start = n;
      tick(100);
      sync.phoneChaos.status(sync.cuStatus);
    };
    light(0); await settled();
    b.cars.find(c => c.id === 5).at = -21000;
    light(0); await settled();
    assert.equal(presses,1);
    assert.equal(sent.at(-1),"C000000000000");
    assert(!b.active);
    assert.match(b.faultWarning.message,/Regler 6.*20 s ohne Sensor/);
    light(0); light(2);
    assert(!b.autoReady());
    await assert.rejects(arm());
    light(1);
    assert.match(b.faultWarning.message,/START/);
    light(2);
    assert(b.autoReady());
    await b.arm({session:"s",nonce:b.nonce},true);
    for(const n of [3,4,5,6,7]) light(n);
    assert.equal(sent.at(-1),"C000000000000");
    light(0); await settled();
    assert.equal(b.faultWarning,null);
    assert.equal(b.reason,"");
    assert(b.active);
    assert.equal(presses,1);
    await b.stop("Ende");
  }
});
test("Tankfehler löst Chaos aus, unbestätigte Reglerrückgabe sperrt die Weiterfahrt", async () => {
  const {b, sync, arm, tick} = setup();
  const s = sync.sessionService;
  s.getDriverByController = id => s.sessionDrivers.find(d => d.controller === id);
  sync.bots = b;
  sync.phoneChaos = new PhoneChaos(s, sync);
  let presses = 0;
  sync.source.chaosStop = async guard => { assert(guard()); presses++; };
  b.profiles.get("0").autoFuel = true;
  await arm(); tick(50); await settled();
  sync.source.controllerFrame = async () => { throw Error("USB"); };
  b.cars[0].tank = {phase:"fill"};
  sync.lastStatusAt = Date.now();
  tick(100); await settled();
  assert.equal(presses,1);
  assert.match(b.reason,/Tankstopp unterbrochen/);
  assert(b.releaseFailed);
  sync.cuStatus.start = 1; tick(100);
  sync.cuStatus.start = 2; tick(100);
  assert(!b.autoReady());
  await assert.rejects(arm());
});
test("Zeitrennen schätzt drei Schlussrunden, ein Fahrzeuglimit verhindert den Ausgleich", async () => {
  const {b,c,s,lap} = await battle();
  try {
    lap(100); lap(200); lap(300);
    s.sessionConfig.maxDuration = 60000;
    b.sync.desk = { elapsed: 42000, vehicle:()=>null };
    lap(600);
    assert.equal(c.raceState,"Schlussspurt");
    lap(1600);
    c.cappedLap = true;
    lap(2300);
    assert.equal(c.raceStep,4);
    assert(!c.outpaced);
  } finally { await b.stop("Test"); }
});
test("Dynamische Beschleunigung bleibt innerhalb des ursprünglichen Fensters", () => {
  const c={cfg:{mode:"track",k1:8,curve:10,brake:65},at:0,limit:14,times:{1:[5000,5000],2:[5000,5000]}};
  for (const sector of [1,2]) {
    let trimmed=0;
    for(let t=0;t<=5500;t+=5) {
      const normal=profile({...c,sector},t)[0], short=profile({...c,sector,boostTrim:75},t)[0];
      assert(short<=normal);
      if (short<normal) trimmed++;
      if (sector===2 && t>=2600) assert.equal(short,8);
    }
    assert(trimmed>0);
  }
});

test("Chaos-Stelle verwendet Unterbrechungszeit, übersteht Neustart und läuft nach drei Passagen aus", async () => {
  const {approachIncident,finishSection,incidentWindows}=await import("../source/packages/backend/src/services/incidentPace.js");
  const {b,arm,tick,sync}=setup();
  await arm(); tick(10); await settled();
  const old=b.cars[0];
  Object.assign(old,{at:-2800,sector:2,times:{1:[4000],2:[5000]}});
  sync.cuStatus.start=1;
  tick(100); await settled();
  tick(5000);
  b.rememberIncident(0);
  sync.cuStatus.start=2; tick(100);
  await b.arm({session:"s",nonce:b.nonce},true);
  try {
    const c=b.cars[0];
    assert(!b.cars.find(o=>o.id===5).caution);
    Object.assign(c,{sector:2,at:0});
    const gas=t=>{ c.gas=10;approachIncident(c,t);return c.gas; };
    assert.equal(gas(1300),10);
    assert.equal(gas(3300),10);
    for(const expected of [8,9,9,10]){
      assert.equal(gas(2000),expected);
      assert.equal(gas(2100),expected);
      finishSection(c,true,5000);
    }
    assert(!c.caution);
    assert.equal(incidentWindows(old,30000),undefined);
    const split=incidentWindows({...old,at:5000,previousSpan:4000},5300);
    assert.equal(split[1].sector,1);
    assert.equal(split[1].from,2800);
  } finally {await b.stop("Ende");}
});
test("Durchfahrt mit Gas 4 ohne Halten, auch wenn Tanken deaktiviert ist",async()=>{
  const {fuelRoute}=await import("../source/packages/backend/src/services/virtualFuel.js");
  for (const autoFuel of [false,true]) {
    const c={cfg:{curve:10,autoFuel,fuelAt:4},id:0,gas:8,sector:2};
    const status={mode:5,pit:[false],fuel:[2]};
    const route=t=>fuelRoute(c,status,t,{ring:true,driveThrough:true,penalty:true});
    route(0);assert.equal(c.gas,7);assert(c.lane);
    status.pit[0]=true;
    route(500);assert.equal(c.gas,4);assert(!c.lane);
    status.fuel[0]=3;route(700);assert.equal(c.gas,4);assert(!c.lane);
    status.pit[0]=false;
    route(800);assert.equal(c.gas,6);assert(!c.lane);
  }
});
test("Komplette Chaos-Durchfahrt ohne Gas 0 mit bestätigter Ausfahrt", async () => {
  const {ChaosPenalty,defaults:rules}=await import("../source/packages/backend/src/services/chaosPenalty.js");
  const {b,arm,tick,sync,sent}=setup();
  const s=sync.sessionService;
  s.sessionDrivers.length=1;
  s.getDriverByController=id=>s.sessionDrivers.find(d=>d.controller===id);
  s.isActive=()=>true;
  sync.bots=b;
  sync.publishDevice=()=>{};
  sync.source.speedLevels=new Map([[0,10]]);
  sync.source.setSpeed=async (id,v,guard)=>{assert(guard());sync.source.speedLevels.set(id,v)};
  const penalty=sync.chaos=new ChaosPenalty(sync,{...rules,practice:true,mode:"pit",repairSeconds:25},b.clock);
  Object.assign(b.profiles.get("0"),{curve:10,straight:14,k1:8,autoFuel:false});
  Object.assign(sync.cuStatus,{mode:5,pit:[false],fuel:[2]});
  const step=async(start,pit=false)=>{
    sync.cuStatus.start=start;
    sync.cuStatus.pit=[pit];
    if(b.active)b.heartbeat(b.run.owner);
    tick(100);
    penalty.status({...sync.cuStatus});
    await settled();
  };
  await arm();
  try {
    await step(0);
    b.timer({controller:0,sector:1,timestamp:100});
    for(let i=0;i<20;i++)await step(0);
    penalty.monitor.receive(0,2000);
    await step(1);
    assert.equal(penalty.monitor.manual().assigned,0);
    await step(2);
    await b.arm({session:"s",nonce:b.nonce},true);
    assert.equal(b.view().cars[0].cautious,3);
    for(const n of [3,4,5,6,7,0])await step(n);
    assert.equal(sent.at(-1),"C810000000000");
    for(let i=0;i<12;i++) {
      await step(0,true);
      assert.equal(sent.at(-1),"C400000000000");
      assert(b.active);
    }
    await step(0,false);
    assert.equal(sent.at(-1),"C600000000000");
    assert.equal(penalty.cars.size,0);
    assert.equal(sync.source.speedLevels.get(0),10);
  } finally {await b.stop("Ende");}
});

test("Frühstart vor dem ersten Gas: wiederholte Abbrüche abwarten, erst nach vollständiger Ampel fahren",async()=>{
  for (const abort of [8,9,0]) {
    const {b,sync,tick,sent}=setup();
    const s=sync.sessionService;
    s.sessionConfig.startedAt=null;
    const light=n=>{ sync.cuStatus.start=n; tick(80); };
    const auto=()=>b.arm({session:"s",nonce:b.nonce},true);
    light(1); await auto();
    for(const n of [2,3,abort,0]) light(n);
    assert(!b.active && b.view().resumePending);
    s.sessionConfig.startedAt=1;
    assert(!b.autoReady());
    for(const seq of [[2,3,5,6,7,0],[2,3,4,5,6,8,0],[2,3,4,5,6,0]]){
      light(seq[0]); assert(b.autoReady()); await auto();
      for(const n of seq.slice(1)) light(n);
      assert(!b.active && b.view().resumePending);
      assert.deepEqual(sent,[]);
    }
    for(const n of [1,2,2,3,4]) light(n);
    assert(b.autoReady()); await auto();
    for(const n of [4,5,6,7,7]) light(n);
    assert.deepEqual(sent,[]);
    light(0); await settled();
    assert.deepEqual(sent,["C200000000020"]);
    await b.stop("Ende");
  }
});
test("CU-Abbruch während Fahrt gibt neutral zurück und respektiert einen manuellen Stopp",async()=>{
  for(const manual of [true,false]){
    const {b,arm,sync,tick,sent}=setup();
    const light=n=>{ sync.cuStatus.start=n; tick(80); };
    await arm(); light(0);await settled();
    light(9); await settled();
    assert.equal(sent.at(-1),"C000000000000");
    light(0);assert(!b.autoReady());
    if(manual) await b.stopDrive("ESC");
    light(1);light(2);
    assert.equal(b.autoReady(),!manual);
    if(!manual)await b.arm({session:"s",nonce:b.nonce},true);
    for(const n of [3,4,5,6,7,0])light(n);
    assert.equal(sent.length,manual?2:3);
    await b.stop("Ende");
  }
});
test("Bereits laufende Sitzung darf nur mit einer neuen Ampel automatisch einsteigen",async()=>{
  const {b,sync,tick,sent}=setup();
  const light=n=>{sync.cuStatus.start=n;tick(80)};
  for(const n of [0,7,0,1,4,5,6,7,0]){light(n);assert(!b.autoReady());}
  light(2);light(3);assert(b.autoReady());
  await b.arm({session:"s",nonce:b.nonce},true);
  for(const n of [4,5,6,7])light(n);
  assert.deepEqual(sent,[]);
  light(0);
  assert.equal(sent.length,1);
  await b.stop("Ende");
});
