import { loadRules } from "../source/packages/backend/src/services/chaosPenalty.js";
import test from "node:test";
import assert from "node:assert/strict";
import {
  ChaosPenalty,
  defaults,
  validRules,
} from "../source/packages/backend/src/services/chaosPenalty.js";
import { ControlUnit } from "../../../RaceHubOS-1.37/packages/backend/src/services/controlUnit.js";
import { SyncService } from "../../../RaceHubOS-1.37/packages/backend/src/services/SyncService.js";
import EventEmitter from "node:events";
const flush = () => new Promise((r) => setImmediate(r));
function setup(options = {}) {
  let now = 0;
  const writes = [];
  const serial = new EventEmitter();
  const cu = new ControlUnit({ ble: new EventEmitter(), serial });
  cu.connected = true;
  cu.transport = serial;
  cu.setSpeed = async (id, speed) => {
    writes.push([id, speed]);
    cu.speedLevels.set(id, speed);
  };
  const sync = new SyncService(null);
  sync.source = cu;
  const drivers = [
    { controller: 0, car: { maxSpeed: 80 } },
    { controller: 3, car: { maxSpeed: 100 } },
  ];
  const s = (sync.sessionService = {
    sessionConfig: { startedAt: 1 },
    currentPhase: "race",
    activeSessionId: 1,
    sessionStatus: "active",
    isActive: () => true,
    getDriverByController: (id) => drivers.find((d) => d.controller === id),
    hasDriverFinished: (d) => d.finished,
    onRaceStart() {},
    handleLap() {},
  });
  const p = (sync.chaos = new ChaosPenalty(
    sync,
    { ...defaults, ...options },
    () => now,
  ));
  const status = (start = 0, pit = false, fuel = 1, dt = 500) => {
    now += dt;
    sync.handleStatus({ start, pit: [pit], fuel: [fuel], mode: 5 });
  };
  const trigger = async (id = 0) => {
    await sync.handleTimerEvent({
      controller: id,
      timestamp: 1000 + now,
      sector: 3,
    });
    status(1);
    await flush();
  };
  const line = async (timestamp) => {
    await sync.handleTimerEvent({ controller: 0, sector: 1, timestamp });
    await flush();
  };
  status();
  return { sync, p, cu, s, writes, status, trigger, line, drivers };
}
test("real adapter frames record immediately, program only on green, separate controllers", async () => {
  const { cu, sync, writes } = setup();
  for (const [raw, id] of [
    ["?1006672893:", 0],
    ["?40066554839", 3],
  ]) {
    await sync.handleTimerEvent(cu.parseTimer(Buffer.from(raw)));
    assert.equal(writes.length, id === 0 ? 0 : 1);
    sync.handleStatus(cu.parseStatus(Buffer.from("?:>>>>>>001500800<")));
    assert.equal(writes.length, id === 0 ? 0 : 1);
    assert.ok(sync.chaos.cars.has(id));
    await flush();
    sync.handleStatus(cu.parseStatus(Buffer.from("?:>>>>>>000500800;")));
    await flush();
  }
  assert.deepEqual(writes, [
    [0, 4],
    [0, 4],
    [3, 5],
  ]);
});
test("repeat does not compound; two full laps, bounce ignored, actual previous speed restored", async () => {
  const { cu, trigger, status, line, writes, p } = setup({ laps: 2 });
  cu.speedLevels.set(0, 7);
  for (let i = 0; i < 2; i++) {
    await trigger();
    status();
    await flush();
  }
  await line(100);
  await line(200);
  await line(6100);
  assert.equal(p.cars.get(0).left, 1);
  assert.deepEqual(writes.at(-1), [0, 3]);
  await line(12100);
  assert.deepEqual(writes.at(-1), [0, 7]);
  assert.equal(p.cars.size, 0);
});
test("Auch ältere Boxenregeln erlauben kein Tanken bei der Reparatur", async () => {
  for (const triggerMode of ["pit","fuel","separate"]) {
    const {trigger,status,p,writes}=setup({mode:"pit",trigger:triggerMode,repairSeconds:2});
    await trigger();status();await flush();
    status(0,true,1);
    assert.ok(p.view()[0].repairing);
    status(0,true,2);
    for(let i=0;i<5;i++)status(0,true,2);
    assert.equal(p.view()[0].pitPenalty.state,"invalid");
    status(0,false,2);
    assert.equal(p.view()[0].pitPenalty.violations,1);
    assert.equal(writes.length,1);
    for(let i=0;i<5;i++)status(0,true,2);
    assert.equal(p.view()[0].pitPenalty.state,"ready");
    status(0,false,2);await flush();
    assert.deepEqual(writes,[[0,4],[0,8]]);
  }
});
test("Offene Reparatur begrenzt nur vollständige Runden und bleibt bis zur sauberen Ausfahrt",async()=>{
 const {trigger,status,p,writes,line,drivers}=setup({mode:"pit",percent:90,repairSeconds:1});
 drivers[0].totalLaps=2;
 await trigger();status();await flush();
 await line(1000);await line(1010);await line(4000);
 assert.equal(p.view()[0].pitPenalty.overdue,0);
 for(const t of [9000,15000,23000,31000]){
   drivers[0].totalLaps++;await line(t);
 }
 assert.deepEqual(writes,[[0,7],[0,4],[0,3],[0,2]]);
 assert.equal(p.view()[0].pitPenalty.overdue,4);
 status(0,true);status(0,true,1,1000);await flush();
 assert.equal(writes.length,4);
 status(0,false);await flush();
 assert.deepEqual(writes.at(-1),[0,8]);
});
test("Boxenfrist hebt niedrige Limits nicht an und ignoriert Chaos und Zwischenzeit",async()=>{
 const {trigger,status,p,writes,line,sync}=setup({mode:"pit",percent:20});
 await trigger();await line(1000);status();await flush();
 await line(2000);await sync.handleTimerEvent({controller:0,sector:2,timestamp:4000});
 assert.equal(p.view()[0].pitPenalty.overdue,0);
 await line(8000);
 assert.equal(p.view()[0].pitPenalty.overdue,1);
 assert.deepEqual(writes,[[0,1]]);
});
test("no penalty for ordinary CU start, late confirmation, unknown slot, practice, finished driver or simulator", async () => {
  const { trigger, status, p, writes, s, cu, drivers } = setup({
    windowMs: 100,
  });
  status(1);
  status();
  await trigger();
  p.rules.windowMs = 750;
  status();
  await trigger(2);
  s.currentPhase = "practice";
  status();
  await trigger();
  s.currentPhase = "race";
  drivers[0].finished = true;
  status();
  await trigger();
  drivers[0].finished = false;
  cu.transport = cu.ble;
  status();
  await trigger();
  assert.deepEqual(writes, []);
  assert.ok(validRules(defaults));
  assert.ok(!validRules({ ...defaults, percent: 110 }));
});
test("no restoration over finish throttle; explicit manual release", async () => {
  const { trigger, status, p, writes, drivers } = setup();
  await trigger();
  status();
  await flush();
  assert.ok(p.release(0));
  await flush();
  assert.deepEqual(writes.at(-1), [0, 8]);
  await trigger();
  drivers[0]._throttled = true;
  status();
  assert.equal(p.cars.size, 0);
  assert.deepEqual(writes.at(-1), [0, 8]);
});
test("each phase is independent for all eight switch combinations", async () => {
  for (let bits = 0; bits < 8; bits++) {
    const flags = {
      practice: !!(bits & 1),
      qualif: !!(bits & 2),
      race: !!(bits & 4),
    };
    for (const phase of ["practice", "qualif", "race", "balancing"]) {
      const { s, status, trigger, writes } = setup(flags);
      s.currentPhase = phase;
      status();
      await trigger();
      status();
      assert.deepEqual(
        writes,
        flags[phase] ? [[0, 4]] : [],
        phase + " " + bits,
      );
    }
  }
});
test("prior settings keep race-only scope, global off overrides switches", async () => {
  const { practice, qualif, race, ...old } = defaults;
  assert.deepEqual(loadRules({ ...old, percent: 37 }), {
    ...defaults,
    percent: 37,
  });
  assert.equal(validRules({ ...defaults, qualif: "false" }), false);
  const { trigger, writes } = setup({ mode: "off", race: true });
  await trigger();
  assert.deepEqual(writes, []);
});

test("driver badge tracks complete laps and disappears after release", async () => {
  const { p, trigger, status, line } = setup({ laps: 2 });
  await trigger(3);
  assert.equal(p.view()[0].controller, 3);
  assert.equal(p.view()[0].sessionId, 1);
  assert.equal(p.view()[0].remainingLaps, 2);
  assert.equal(p.view()[0].waitingForLine, true);
  status();
  await flush();
  await trigger();
  status();
  await flush();
  await line(5000);
  await line(10000);
  assert.deepEqual(
    p.view().map((x) => [x.controller, x.remainingLaps]),
    [
      [3, 2],
      [0, 1],
    ],
  );
  await line(15000);
  assert.deepEqual(
    p.view().map((x) => x.controller),
    [3],
  );
});

test("driver badge counts down only during a continuous repair", async () => {
  const { p, trigger, status } = setup({ mode: "pit", repairSeconds: 10 });
  await trigger();
  assert.equal(p.view()[0].remainingSeconds, 10);
  assert.equal(p.view()[0].repairing, false);
  status(0, true);
  await flush();
  for (let i = 0; i < 6; i++) status(0, true);
  assert.equal(p.view()[0].remainingSeconds, 7);
  assert.equal(p.view()[0].repairing, true);
  status(0, false);
  assert.equal(p.view()[0].remainingSeconds, 10);
  assert.equal(p.view()[0].repairing, false);
  status(0, true);
  for (let i = 0; i < 20; i++) status(0, true);
  assert.ok(p.view()[0].pitPenalty.state==="ready");
  status(0,false);
  await flush();
  assert.deepEqual(p.view(), []);
});
function watch(options = { emergencyStop: true }) {
  const ctx = setup(options),
    sent = [];
  ctx.cu.serial.send = async (buf) => {
    sent.push(buf);
    ctx.cu.handleData(Buffer.from("T"));
  };
  return {
    ...ctx,
    sent,
    tick: (start = 0, dt = 100) => ctx.status(start, false, 1, dt),
    id: (controller = 0, timestamp = 1234) =>
      ctx.sync.handleTimerEvent({ controller, sector: 3, timestamp }),
  };
}
test("monitor matches either order once", async () => {
  for (const late of [false, true]) {
    const { tick, id, writes, sent } = watch();
    if (!late) {
      await id();
      tick();
    }
    tick(1);
    await id();
    await id();
    tick(1);
    await flush();
    assert.equal(writes.length, 0);
    tick();
    assert.equal(writes.length, 1);
    assert.equal(sent.length, 0);
  }
});
test("passive by default and warns on missing confirmation", async () => {
  const { tick, id, p, sent, sync } = watch({});
  assert.equal(sync.effectivePollInterval(), 100);
  await id();
  for (let i = 0; i < 9; i++) tick();
  await flush();
  assert.ok(p.monitor.warning);
  assert.equal(sent.length, 0);
});
test("one software press, penalty only on actual stop", async () => {
  const { tick, id, writes, sent } = watch();
  await id(3);
  for (let i = 0; i < 3; i++) tick();
  await flush();
  assert.equal(sent.length, 0);
  tick();
  await flush();
  await id(3);
  tick();
  await flush();
  assert.equal(sent.length, 1);
  assert.equal(writes.length, 0);
  tick(1);
  await flush();
  assert.equal(writes.length, 0);
  tick();
  assert.equal(writes.length, 1);
  assert.equal(writes[0][0], 3);
});
test("cancel on CU stop before dispatch, error, gap, competing signals or paused session", async () => {
  for (const cause of ["stop", "error", "gap", "multiple", "pause"]) {
    const { tick, id, p, s, sent } = watch();
    await id();
    if (cause === "multiple") await id(3);
    if (cause === "gap") tick(0, 320);
    if (cause === "error") p.monitor.fault("timeout");
    for (let i = 0; i < 4; i++) tick();
    if (cause === "stop") tick(1);
    if (cause === "pause") s.sessionStatus = "paused";
    await flush();
    assert.equal(sent.length, 0, cause);
  }
});
test("unidentified stop requires current token and can be assigned only once", async () => {
  const { tick, p, writes } = watch();
  tick(1);
  assert.equal(p.monitor.manual(), null);
  tick(1, 800);
  const { token } = p.monitor.manual();
  assert.equal(p.monitor.assign("expired", 0), false);
  assert.equal(p.monitor.assign(token, 3), true);
  assert.equal(p.monitor.assign(token, 0), false);
  await flush();
  assert.equal(writes.length, 0);
  tick();
  assert.ok(p.monitor.warning);
  assert.equal(writes.length, 1);
});
test("first chaos and manual release never program the CU during lights", async () => {
  const { trigger, p, writes, status } = setup();
  await trigger();
  assert.equal(p.view().length, 1);
  for (const light of [1, 1, 2, 3, 4, 5, 6, 7]) status(light);
  assert.deepEqual(writes, []);
  status();
  await flush();
  assert.deepEqual(writes, [[0, 4]]);
  assert.equal(p.monitor.warning, null);
  status(1);
  assert.ok(p.release(0));
  status(1);
  assert.deepEqual(writes, [[0, 4]]);
  status();
  assert.deepEqual(writes, [
    [0, 4],
    [0, 8],
  ]);
});
test("transfer shows both drivers and only throttles the selected driver at green", async () => {
  const { tick, id, writes, p, drivers } = watch({ mode: "pit" });
  drivers[0].driver = { name: "Anna" };
  drivers[1].driver = { name: "Ben" };
  await id();
  tick(1);
  const first = p.monitor.manual();
  assert.equal(first.trigger, 0);
  assert.deepEqual(
    first.drivers.map((d) => d.name),
    ["Anna", "Ben"],
  );
  assert.equal(p.monitor.assign(first.token, 3), true);
  assert.equal(p.monitor.assign(first.token, 0), false);
  assert.equal(p.monitor.manual().trigger, 0);
  assert.equal(p.monitor.manual().assigned, 3);
  assert.deepEqual(
    p.view().map((d) => [d.controller, d.remainingSeconds]),
    [[3, 20]],
  );
  assert.deepEqual(writes, []);
  const token = p.monitor.manual().token;
  tick(2);
  assert.equal(p.monitor.assign(token, 0), false);
  tick();
  await flush();
  assert.deepEqual(writes, [[3, 5]]);
});
test("custom repair duration and release after actual pit time", async () => {
  const { tick, id, writes, p, status } = watch({
    mode: "pit",
    extraMode: "custom",
    extraSeconds: 3,
  });
  await id(3);
  tick(1);
  assert.ok(p.monitor.assign(p.monitor.manual().token, 0));
  status(0, true);
  await flush();
  for (let i = 0; i < 12; i++) status(0, true, 1, 1000);
  assert.equal(p.view()[0].remainingSeconds, 1);
  status(0, true, 1, 1000);
  assert.equal(p.view()[0].pitPenalty.state,"ready");
  status(0,false);
  await flush();
  assert.deepEqual(writes, [
    [0, 4],
    [0, 8],
  ]);
});
test("transfer can be corrected without stacking or erasing an earlier penalty", async () => {
  for (const [rules, count] of [
    [{}, 4],
    [{ extraEnabled: false }, 2],
    [{ extraMode: "custom", extraLaps: 3 }, 5],
  ]) {
    const { tick, id, p } = watch({ laps: 2, ...rules });
    await id(3);
    tick(1);
    tick();
    await flush();
    p.cars.get(3).left = 1;
    await id(0, 2000);
    tick(1);
    const choose = (n) =>
      assert.ok(p.monitor.assign(p.monitor.manual().token, n));
    choose(3);
    assert.equal(p.cars.get(3).left, count);
    choose(0);
    assert.equal(p.cars.get(3).left, 1);
    assert.equal(p.cars.get(0).left, 2);
    choose(3);
    assert.equal(p.cars.get(3).left, count);
  }
});
test("unknown trigger has no surcharge, finished drivers and other sessions are blocked", () => {
  const { tick, p, drivers, s } = watch();
  tick(1);
  tick(1, 800);
  const token = p.monitor.manual().token;
  drivers[1].finished = true;
  assert.equal(p.monitor.assign(token, 3), false);
  assert.ok(p.monitor.assign(token, 0));
  assert.equal(p.cars.get(0).left, 1);
  s.activeSessionId = 2;
  assert.equal(p.monitor.manual(), null);
});
test("older configuration and validation of additional penalty", () => {
  const { extraMode, extraLaps, extraEnabled, extraSeconds, ...legacy } =
    defaults;
  assert.deepEqual(loadRules(legacy), defaults);
  for (const invalid of [
    { extraEnabled: 1 },
    { extraMode: "other" },
    { extraSeconds: 0 },
    { extraLaps: 21 },
  ])
    assert.equal(validRules({ ...defaults, ...invalid }), false);
});
test("stop override before and after transfer resets at next stop", async () => {
  for (const mode of ["lap", "pit"]) {
    const { p, id, tick, writes } = watch({
      mode,
      extraEnabled: false,
      extraMode: "custom",
      extraSeconds: 7,
      extraLaps: 3,
    });
    const m = p.monitor,
      duration = () =>
        p.view()[0].remainingSeconds ?? p.view()[0].remainingLaps;
    await id();
    tick(1);
    const old = m.manual().token;
    assert.ok(m.setExtra(old, true));
    assert.equal(m.setExtra(old, false), false);
    assert.equal(duration(), mode === "pit" ? 10 : 1);
    assert.ok(m.assign(m.manual().token, 3));
    assert.equal(duration(), mode === "pit" ? 17 : 4);
    assert.ok(m.setExtra(m.manual().token, false));
    assert.equal(duration(), mode === "pit" ? 10 : 1);
    assert.ok(m.setExtra(m.manual().token, true));
    assert.equal(duration(), mode === "pit" ? 17 : 4);
    assert.equal(p.view()[0].controller, 3);
    assert.deepEqual(writes, []);
    const token = m.manual().token;
    tick(2);
    assert.equal(m.setExtra(token, false), false);
    tick();
    await flush();
    await id(0, 4567);
    tick(1);
    assert.equal(m.manual().extraEnabled, false);
    assert.equal(p.rules.extraEnabled, false);
  }
});
test("double can be disabled for one transfer, no surcharge without ID", async () => {
  const { p, id, tick } = watch({ mode: "pit" });
  const m = p.monitor;
  tick(1);
  tick(1, 800);
  assert.equal(m.setExtra(m.manual().token, true), false);
  tick();
  await id();
  tick(1);
  assert.ok(m.assign(m.manual().token, 3));
  assert.equal(p.view()[0].remainingSeconds, 20);
  assert.equal(m.setExtra(m.manual().token, "false"), false);
  assert.ok(m.setExtra(m.manual().token, false));
  assert.equal(p.view()[0].remainingSeconds, 10);
  assert.equal(p.rules.extraEnabled, true);
});
test("hidden button locks the saved surcharge without blocking transfers", async () => {
  const { showExtraButton, ...old } = defaults;
  assert.equal(loadRules(old).showExtraButton, true);
  assert.equal(validRules({ ...old, showExtraButton: "false" }), false);
  for (const extraEnabled of [true, false]) {
    const { p, id, tick } = watch({
      mode: "pit",
      extraEnabled,
      showExtraButton: false,
    });
    await id();
    tick(1);
    const m = p.monitor;
    assert.equal(m.manual().showExtraButton, false);
    assert.equal(m.setExtra(m.manual().token, !extraEnabled), false);
    assert.ok(m.assign(m.manual().token, 3));
    assert.equal(m.setExtra(m.manual().token, !extraEnabled), false);
    assert.equal(p.view()[0].remainingSeconds, extraEnabled ? 20 : 10);
  }
});
import { refuellingSound } from "../source/packages/frontend/src/lib/refuellingSound.mjs";
test("separate repair starts on entry at full fuel and restores only at exit", async () => {
  const { p, trigger, status, writes } = setup({
    mode: "pit",
    trigger: "separate",
    repairSeconds: 2,
  });
  await trigger();
  status(0, false, 15);
  await flush();
  status(0, true, 15);
  assert.ok(p.view()[0].repairing);
  status(0, true, 15, 1000);
  status(0, true, 15, 1000);
  assert.match(p.view()[0].label, /Fertig/);
  assert.equal(writes.length, 1);
  status(0, false, 15);
  await flush();
  assert.deepEqual(writes, [
    [0, 4],
    [0, 8],
  ]);
  assert.deepEqual(p.view(), []);
  status(0, true, 12);
  status(0, true, 13);
  assert.deepEqual(p.view(), []);
});
test("fuel rise during repair, after countdown or at exit requires a fresh visit", async () => {
  for (const when of ["entry", "repair", "ready", "exit"]) {
    const { p, status, writes, trigger } = setup({
      mode: "pit",
      trigger: "separate",
      repairSeconds: 1,
    });
    await trigger();
    status();
    await flush();
    let fuel = when === "entry" ? 2 : 1;
    status(0, true, fuel);
    if (when === "repair") fuel++;
    status(0, true, fuel, 1000);
    if (when === "ready") fuel++;
    status(0, true, fuel);
    if (when !== "exit") assert.match(p.view()[0].label, /Getankt/);
    if (when === "exit") fuel++;
    status(0, false, fuel);
    await flush();
    assert.equal(writes.length, 1);
    assert.equal(p.view()[0].remainingSeconds, 1);
    status(0, true, fuel);
    status(0, true, fuel, 1000);
    status(0, false, fuel);
    await flush();
    assert.deepEqual(p.view(), []);
  }
});
test("a short visit or signal gap does not complete repair", async () => {
  const { p, status, trigger } = setup({
    mode: "pit",
    trigger: "separate",
    repairSeconds: 2,
  });
  await trigger();
  status();
  await flush();
  status(0, true);
  status(0, false);
  status(0, true);
  status(0, true, 1, 3000);
  assert.equal(p.view()[0].remainingSeconds, 2);
  status(0, false);
  assert.equal(p.view().length, 1);
});
test("one wrench cue per repair even with full tank, no second cue on violation", () => {
  let state = {};
  function cue(repairing, separateVisit, raw, now) {
    const r = refuellingSound(state, {
      running: true,
      controllers: [0],
      sessionId: 1,
      now,
      device: {
        connected: true,
        socketConnected: true,
        lastStatusAt: now,
        cuStatus: { mode: 5, pit: [separateVisit], fuel: [raw] },
        chaosPenalties: [
          { controller: 0, sessionId: 1, repairing, separateVisit },
        ],
      },
    });
    state = r.state;
    return r.fire;
  }
  assert.equal(cue(true, true, 15, 100), true);
  assert.equal(cue(true, true, 15, 200), false);
  assert.equal(cue(false, false, 9, 300), false);
  assert.equal(cue(true, true, 9, 400), true);
  assert.equal(cue(false, true, 10, 500), false);
});
test("Ein dauerhaftes Bit ab Start/Ziel löst keine Reparatur aus", async () => {
  const { p, s, status, trigger, sync, writes } = setup({
    mode: "pit",
    trigger: "separate",
    repairSeconds: 2,
  });
  s.virtualTrack = { ring: true };
  let time = 0;
  const filter = sync.ringPit.status.bind(sync.ringPit);
  sync.ringPit.status = (session, d) => filter(session, d, (time += 500));
  await trigger();
  status();
  await flush();
  sync.ringPit.timer(s, { controller: 0, sector: 1 }, time);
  for (let i = 0; i < 12; i++) status(0, true);
  assert.equal(p.view()[0].repairing, false);
  status(0, false);
  await flush();
  assert.equal(writes.length, 1);
  sync.ringPit.timer(s, { controller: 0, sector: 2 }, time);
  status();
  status();
  for (let i = 0; i < 6; i++) status(0, true);
  status(0, false);
  await flush();
  assert.equal(p.view().length, 0);
});
test("Gruppe 3 bleibt auch bei abgeschalteter Strafe für Chaos reserviert", async () => {
  const { sync, id } = watch({ mode: "off" });
  sync.sectorTimingEnabled = true;
  const seen = [];
  sync.sectors.push = (e) => seen.push(e.sector);
  await id();
  assert.deepEqual(seen, []);
  await sync.handleTimerEvent({ controller: 0, sector: 2, timestamp: 2000 });
  assert.deepEqual(seen, [2]);
});
test("Virtuelle Fahrer können Boxen- und Rundenstrafen übernehmen", async () => {
  for (const mode of ["pit", "lap"]) {
    const { sync, drivers, tick, id, p } = watch({ mode });
    drivers[1].driverId = "bot";
    sync.bots = {
      profiles: new Map([["bot", { mode: "track" }]]),
      timer() {},
      status() {},
    };
    await id();
    tick(1);
    const choice = p.monitor.manual();
    assert.equal(choice.drivers[1].active, true);
    assert.equal(p.monitor.assign(choice.token, 3), true);
    assert.equal(p.cars.has(3), true);
  }
});

test("Virtuelles Fehler-Chaos nennt den Auslöser auch bei Boxenstrafe", async () => {
  const {PhoneChaos} = await import("../server/phone/chaos.js");
  for (const mode of ["lap","pit"]) {
    const {sync,s,drivers,p,cu,status} = setup({mode,race:true});
    drivers[1].driverId = "Fritz";
    sync.bots = {profiles:new Map([["Fritz",{mode:"track"}]]),status() {}};
    sync.phoneChaos = new PhoneChaos(s,sync);
    cu.chaosStop = async guard => { assert(guard()); };
    assert(sync.phoneChaos.vehicleFault(drivers[1],"R4"));
    status(1);
    assert.equal(p.monitor.manual()?.trigger,3);
    assert.equal(p.cars.has(3),true);
    assert.equal(p.cars.has(0),false);
  }
});

test("Keiner widerruft nur diese Strafe und nur die letzte Zuordnung aktiviert den Schutz", async () => {
  for (const final of [null, 3, 0]) {
    const {tick,id,p,sync,drivers} = watch({mode:"pit"});
    const selected = [];
    drivers[1].driverId = "bot";
    sync.bots = { profiles:new Map([["bot",{mode:"track"}]]), timer(){}, status(){},
      rememberIncident(n){selected.push(n)} };
    await id(3);
    tick(1); tick(2); tick(0); await flush();
    const previous = p.cars.get(3);
    previous.overdue=2;
    selected.length=0;
    await id(0,3000); tick(1);
    const choose = n => assert(p.monitor.assign(p.monitor.manual().token,n));
    choose(3);
    const old = p.monitor.manual().token;
    choose(null);
    assert.equal(p.monitor.manual().assigned,null);
    assert(!p.monitor.assign(old,3));
    assert(!p.monitor.assign(p.monitor.manual().token,undefined));
    assert.equal(p.cars.get(3),previous);
    assert.equal(p.cars.size,1);
    if(final!==null) choose(final);
    assert.deepEqual(selected,[]);
    tick(2); tick(3);
    assert.deepEqual(selected,final===3?[3]:[]);
    if(final!==3) assert.equal(p.cars.get(3).overdue,2);
  }
});
