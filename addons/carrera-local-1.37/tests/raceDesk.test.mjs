import test from "node:test";
import assert from "node:assert/strict";
import { RaceDesk } from "../source/packages/backend/src/services/raceDesk.js";
import {
  parseOptions,
  parseTemplate,
  presets,
  standard,
} from "../source/packages/backend/src/services/strategy.js";
import {
  RaceEvents,
  defaults,
} from "../source/packages/backend/src/services/raceEvents.js";
import { fuelRoute } from "../source/packages/backend/src/services/virtualFuel.js";
import {
  ConnectionStats,
  speedLimit,
} from "../source/packages/backend/src/services/raceSafety.js";
function fixture(options = {}) {
  let time = 0;
  const serial = {},
    writes = [];
  const drivers = ["A", "B"].map((id, controller) => ({
    driverId: id,
    controller,
    carId: "car" + id,
    totalLaps: 0,
    position: controller + 1,
    totalTime: 0,
  }));
  const s = {
    sessionDrivers: drivers,
    isActive: () => true,
    sessionStatus: "active",
    sessionConfig: { maxLaps: 30, startedAt: 1 },
    activeSessionId: "x",
    currentPhase: "race",
    hasDriverFinished: () => false,
    virtualTrack: { ring: true, distance: 20 },
  };
  const status = { mode: 5, start: 0, pit: [false, false], fuel: [15, 15] };
  const sync = {
    sessionService: s,
    source: {
      serial,
      transport: serial,
      connected: true,
      speedLevels: new Map([
        [0, 10],
        [1, 8],
      ]),
      async setSpeed(id, v, guard) {
        assert(guard());
        writes.push([id, v]);
        this.speedLevels.set(id, v);
      },
    },
    bots: { profiles: new Map(), cars: [] },
    cuStatus: status,
    chaos: { cars: new Map(), monitor: {}, rules: {} },
    lastStatusAt: Date.now(),
  };
  const events = (sync.raceEvents = new RaceEvents(sync, defaults, () => time));
  const desk = (sync.desk = new RaceDesk(
    sync,
    { options: parseOptions(options) },
    undefined,
    () => time,
  ));
  desk.start();
  async function tick(n = 1) {
    while (n--) {
      time += 500;
      sync.lastStatusAt = Date.now();
      events.status(status);
      desk.sample(status);
      await new Promise((r) => setImmediate(r));
    }
  }
  async function lap(i = 0) {
    const d = drivers[i];
    d.totalLaps++;
    d.lastLapTime = 10000;
    d.totalTime += 10000;
    d.sectors = { sector1: 4000, sector2: 6000 };
    status.fuel[i]--;
    await tick(2);
  }
  return { desk, s, sync, status, writes, tick, lap, events };
}
test("Kleinste Grenze und Stopp haben Vorrang", () => {
  assert.equal(speedLimit(10, 8, 2, 7), 2);
  assert.equal(speedLimit(0, 8), 0);
  assert.equal(speedLimit(10, undefined, 0), 0);
});
test("Verbindungsstatistik zählt Fehler und erfolgreiche Antwort", () => {
  const h = new ConnectionStats();
  h.record(0, null, "Fehler", 210);
  h.record(210, { type: "status" }, null, 235);
  assert.equal(h.last, 25);
  assert.equal(h.failures, 1);
  assert.equal(h.streak, 0);
  assert.equal(h.slow, 1);
});
test("Vorlagen prüfen Grenzen", () => {
  presets.forEach(parseTemplate);
  assert.throws(() => parseOptions({ from: 5, to: 2 }));
  assert.throws(() => parseOptions({ yellow: 20, vsc: 60 }));
  assert.throws(() => parseTemplate({ ...presets[0], minutes: 2 }));
});
test("Reichweite erst nach sauberen Intervallen, keine Tankrunde", async () => {
  const { tick, lap, desk, status } = fixture();
  await tick(2);
  for (let n = 0; n < 3; n++) await lap();
  assert.equal(desk.advice(0).economy, null);
  await lap();
  assert.equal(desk.advice(0).economy.range, 11);
  status.pit[0] = true;
  status.fuel[0] = 15;
  await tick(3);
  await lap();
  assert.equal(desk.advice(0).economy.rate, 1);
  assert.equal(desk.report("Test").drivers[0].ideal, 10000);
});
test("Pflichtstopp nur einmal pro bestätigtem Besuch, kein Chaos oder unsicherer Sensor", async () => {
  const { tick, desk, status } = fixture({ stops: 2, dwell: 2 });
  await tick();
  status.pit[0] = true;
  status.pitUncertain = [true];
  await tick(7);
  status.pitUncertain = [false];
  await tick(3);
  status.start = 1;
  await tick(8);
  assert.equal(desk.advice(0).required, 2);
  status.start = 0;
  await tick(15);
  assert.equal(desk.advice(0).required, 1);
});
test("Gelb, VSC und Rückgabe ohne aktive Zufallsereignisse", async () => {
  const { tick, desk, sync, status } = fixture({ safety: true });
  await tick();
  desk.flagSet("yellow");
  await tick(3);
  assert.equal(sync.source.speedLevels.get(0), 5);
  desk.flagSet("vsc");
  await tick(3);
  assert.equal(sync.source.speedLevels.get(0), 3);
  status.start = 1;
  await tick();
  assert.throws(() => desk.flagSet("green"));
  status.start = 0;
  await tick();
  desk.flagSet("green");
  await tick(3);
  assert.equal(sync.source.speedLevels.get(0), 10);
});
test("Reifensatz nutzt sich ab, Boxenarbeit setzt Alter zurück", async () => {
  const { tick, desk, events, s, lap, status } = fixture({
    wear: true,
    medium: 2,
  });
  await tick();
  await lap();
  await lap();
  assert.equal(desk.life(desk.cars.get(0)), 0);
  events.choose(s.sessionDrivers[0], "hard");
  status.pit[0] = true;
  await tick(15);
  assert.equal(desk.life(desk.cars.get(0)), 100);
  assert.equal(events.view(0).tyres, "Hard");
});
test("Automatische Zusatzarbeit ohne erzwungenen Tankanstieg", () => {
  const c = {
      id: 0,
      cfg: { autoFuel: true, fuelAt: 4, fuelTo: 14, curve: 9 },
      sector: 2,
      gas: 10,
    },
    status = { mode: 5, pit: [false], fuel: [15] };
  const f = (t, service) => fuelRoute(c, status, t, { ring: true, service });
  f(1, true);
  assert(c.lane);
  status.pit[0] = true;
  f(1000, true);
  assert.equal(c.gas, 0);
  f(9000, true);
  assert.equal(c.gas, 0);
  f(11000, false);
  assert.equal(c.gas, 4);
});
test("Werkstatt, Auswertung und Wertung nach Rennende", async () => {
  const { desk, lap, tick } = fixture({ ranking: true });
  await tick();
  await lap();
  await lap(1);
  desk.finish("Ziel");
  assert.equal(desk.store.garage[0].meters, 20);
  assert.equal(desk.store.reports.length, 1);
  assert.equal(desk.store.ratings[0].rating, 1012);
});
test("Sechs Fahrer, 6000 Statuspakete und Widerruf bei Sitzungswechsel",async()=>{
 const {desk,s,status,tick,writes}=fixture();
 desk.clearSession();
 for(let i=2;i<6;i++){
 s.sessionDrivers.push({...s.sessionDrivers[0],controller:i,driverId:"user"+i,position:i+1});
 status.fuel.push(15);status.pit.push(false);
 }
 desk.start();
 desk.share={key:"old",id:"x"};
 await tick(6000);
 assert.equal(desk.cars.size,6);
 assert.equal(desk.elapsed,2999500);
 assert.deepEqual(writes,[]);
 desk.finish("Test");
 assert.equal(desk.share,null);
 assert.equal(desk.store.reports[0].drivers.length,6);
});

function versus(options) {
  const f = fixture(options);
  const cfg = { mode: "track" };
  f.sync.bots.profiles.set("B", cfg);
  Object.assign(f.sync.bots, { active: true, cars: [{ id: 1, driverId: "B", cfg, raceStep:4, outpaced:true }] });
  return f;
}
test("Duell vergleicht dieselbe Runde, begrenzt nur den Menschen und gibt stufenweise frei", async () => {
  const { tick, lap, writes, events } = versus();
  await tick();
  await lap(); await tick(8); await lap(1);
  assert.deepEqual(writes, []);
  await lap(); await tick(8); await lap(1); await lap();
  assert.equal(events.view(0).duel, true);
  assert.equal(events.cap(0, 3), 3);
  assert.equal(events.cap(0, 0), 0);
  await tick(20);
  assert.deepEqual(writes, [[0,9],[0,8]]);
  await lap(1); await lap(1); await lap(); await lap(1); await lap();
  assert.deepEqual(writes, [[0,9],[0,8],[0,9],[0,10]]);
});
test("Kein Duell bei Training, zusätzlichem Fahrer, Pause oder ausgeschalteter Option", async () => {
  for (const change of [
    f => f.s.currentPhase = "practice",
    f => f.s.currentPhase = "qualif",
    f => f.s.sessionDrivers.push({driverId:"C",controller:2,totalLaps:0}),
    f => f.sync.bots.active = false,
    f => f.sync.bots.cars[0].pausedAt = 0,
    f => f.desk.active.duel = false,
    f => f.status.pit[1] = true,
    f => f.sync.bots.profiles.clear(),
  ]) {
    const f = versus();
    change(f);
    await f.tick(); await f.lap(); await f.lap();
    assert.deepEqual(f.writes, []);
  }
});
test("Duell ohne Tanksensoren, Regler getauscht, Freigabe nach virtuellem Stopp", async () => {
  const { tick, lap, sync, s, status, writes } = versus();
  status.mode = 1;
  s.sessionDrivers[0].controller = 1;
  s.sessionDrivers[1].controller = sync.bots.cars[0].id = 0;
  await tick(); await lap(); await lap();
  sync.bots.active = false;
  await tick();
  assert.deepEqual(writes, [[1,7],[1,8]]);
});
test("Freies Fahren und Rennen haben unabhängige Duellschalter", async () => {
  for (const phase of ["practice","race","qualif"]) {
    const f = versus({duel:false, duelPractice:true});
    f.s.currentPhase = phase;
    await f.tick(); await f.lap(); await f.lap();
    assert.deepEqual(f.writes, phase === "practice" ? [[0,9]] : []);
  }
});
test("Handregler erst nach bestätigtem Zeitverlust bei Maximaltempo reduzieren", async () => {
  const f = versus();
  const car = f.sync.bots.cars[0];
  car.raceStep=3;
  await f.tick(); await f.lap(); await f.lap();
  car.raceStep=4; car.outpaced=false;
  await f.lap();
  assert.deepEqual(f.writes,[]);
  car.outpaced=true;
  await f.lap();
  assert.deepEqual(f.writes,[[0,9]]);
  car.raceStep=3;
  await f.lap();
  assert.deepEqual(f.writes,[[0,9],[0,10]]);
});
test("Normales Tanken begrenzt beide Handregler unabhängig und stellt jedes Profil wieder her",async()=>{
  for (const phase of ["race","practice","qualif"]) {
    const {s,status,tick,writes}=fixture({duel:false});
    s.currentPhase=phase;
    status.pit=[true,true];status.pitUncertain=[true,true];
    await tick();assert.deepEqual(writes,[]);
    status.pitUncertain=[];
    await tick(4);
    assert.deepEqual(writes,[[0,4],[1,4]]);
    status.mode=1;await tick(2);assert.equal(writes.length,2);status.mode=5;
    status.pit[1]=false;
    await tick();
    status.pit[0]=false;
    await tick();
    assert.deepEqual(writes,[[0,4],[1,4],[1,8],[0,10]]);
  }
});
