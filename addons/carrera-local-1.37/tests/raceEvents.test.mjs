import test from "node:test";
import assert from "node:assert/strict";
import {
  RaceEvents,
  defaults,
  parseEvents,
} from "../source/packages/backend/src/services/raceEvents.js";
import {
  ChaosPenalty,
  defaults as penaltyDefaults,
} from "../source/packages/backend/src/services/chaosPenalty.js";
import { phoneRouter } from "../server/phone/index.js";
import express from "express";
const flush = () => new Promise((resolve) => setImmediate(resolve));
function setup(opts = {}) {
  let now = 0;
  const writes = [],
    serial = {};
  const drivers = ["Anna", "Fritz", "Ben"].map((name, i) => ({
    controller: i,
    driverId: name,
    driver: { name, email: "privat" },
    car: { brand: "Carrera", model: "GT" },
    position: i + 1,
    totalLaps: 5,
    totalTime: 55000 + i * 34,
    bestLapTime: 9300,
    lastLapTime: 9400,
  }));
  const s = {
    activeSessionId: "one",
    sessionStatus: "active",
    sessionDrivers: drivers,
    sessionConfig: { startedAt: 1 },
    currentPhase: "race",
    isActive: () => true,
    hasDriverFinished: (d) => d.finished,
    getSessionBestLapTime: () => 9300,
    getDriverByController: (i) => drivers[i],
  };
  const source = {
    serial,
    connected: true,
    transport: serial,
    speedLevels: new Map([
      [0, 10],
      [1, 8],
      [2, 9],
    ]),
    async setSpeed(id, val, guard) {
      if (guard) assert(guard());
      writes.push([id, val]);
      this.speedLevels.set(id, val);
    },
  };
  const sync = {
    sessionService: s,
    source,
    cuStatus: {
      mode: 5,
      start: 0,
      pit: [false, false, false],
      fuel: [7, 9, 10],
    },
    bots: { profiles: new Map([["Fritz", { mode: "track" }]]) },
    isConnected: () => true,
    publishDevice() {},
    lastStatusAt: Date.now(),
  };
  const events = (sync.raceEvents = new RaceEvents(
    sync,
    parseEvents({
      ...defaults,
      enabled: true,
      engine: false,
      puncture: false,
      minSeconds: 10,
      maxSeconds: 10,
      rainSeconds: 30,
      tyreSeconds: 2,
      repairSeconds: 2,
      ...opts,
    }),
    () => now,
    () => 0,
  ));
  const tick = async (n = 1, ms = 500) => {
    for (let i = 0; i < n; i++) {
      now += ms;
      events.status(sync.cuStatus);
      await flush();
    }
  };
  return {
    events,
    tick,
    drivers,
    s,
    source,
    writes,
    sync,
    status: sync.cuStatus,
  };
}
test("Ereignisse standardmäßig aus, Zeitgrenzen und ausgeschaltete Fahrmodi", async () => {
  assert(!defaults.enabled);
  assert.throws(() =>
    parseEvents({ ...defaults, minSeconds: 200, maxSeconds: 10 }),
  );
  assert.throws(() => parseEvents({ ...defaults, percent: 0 }));
  for (const opts of [{ enabled: false }, { race: false }]) {
    const { tick, writes, events } = setup(opts);
    await tick(500);
    assert.equal(events.summary(), null);
    assert.deepEqual(writes, []);
  }
});
test("Regen, Boxenabbruch, Sensorwiderspruch, Reifenwechsel, Ende", async () => {
  const { tick, writes, events, drivers, status, source } = setup();
  await tick(22);
  assert.deepEqual(writes, [
    [0, 7],
    [2, 6],
  ]);
  assert.equal(events.view(1), null);
  assert.throws(() => events.choose(drivers[1], "wet"));
  events.choose(drivers[0], "wet");
  await tick(7);
  assert.equal(events.view(0).remaining, 2);
  status.pit[0] = true;
  await tick(3);
  assert.equal(events.view(0).remaining, 1);
  status.pit[0] = false;
  await tick();
  assert.equal(events.view(0).remaining, 2);
  status.pit[0] = true;
  status.pitUncertain = [true];
  await tick(5);
  assert(!events.view(0).working);
  status.pitUncertain = [];
  await tick(5);
  assert.equal(events.view(0).tyres, "Regenreifen");
  assert.equal(source.speedLevels.get(0),4); status.pit[0]=false; await tick();
  assert.equal(source.speedLevels.get(0), 10);
  assert.equal(source.speedLevels.get(2), 6);
  events.end();
  await tick(3);
  assert.equal(source.speedLevels.get(2), 9);
  assert.equal(events.summary(), null);
});
for (const key of ["engine", "puncture"])
  test(key + " mit Pause, USB-Lücke und anschließendem Service", async () => {
    const { events, status, drivers, tick, writes } = setup({
      rain: false,
      [key]: true,
    });
    await tick(21);
    assert.deepEqual(writes, [[0, 7]]);
    assert.throws(() => events.choose(drivers[2], key));
    events.choose(drivers[0], key);
    status.pit[0] = true;
    await tick(3);
    status.start = 1;
    await tick(60);
    assert.equal(events.view(0).remaining, 2);
    status.start = 0;
    await tick(3);
    await tick(1, 2700);
    assert.equal(events.view(0).remaining, 2);
    await tick(5);
    assert.equal(events.view(0).fault, null);
    status.pit[0]=false; await tick();
    assert.deepEqual(writes, [
      [0, 7],
      [0, 4],
      [0, 10],
    ]);
  });
test("Chaos-Limit und Regenlimit überlagern sich ohne doppelte Reduzierung", async () => {
  const { events, status, sync, source, tick } = setup();
  const chaos = (sync.chaos = new ChaosPenalty(sync, {
    ...penaltyDefaults,
    mode: "lap",
    percent: 50,
  }));
  chaos.previous = status;
  await tick(22);
  const p = chaos.apply(0, false);
  await flush();
  assert.equal(p.original, 10);
  assert.equal(source.speedLevels.get(0), 5);
  await tick(2);
  assert.equal(source.speedLevels.get(0), 5);
  chaos.release(0);
  await flush();
  assert.equal(source.speedLevels.get(0), 7);
  events.end();
  await tick(2);
  assert.equal(source.speedLevels.get(0), 10);
});
test("Handy-Link gilt für genau einen Fahrer und eine Sitzung, stoppt nur virtuell", async (t) => {
  const { events, s, sync, tick } = setup();
  await tick(21);
  let stops = 0;
  sync.bots.pauseFromPhone = (id) => {
    assert.equal(id, "one");
    stops++;
  };
  const app = express();
  app.use(
    "/api/fahrer",
    phoneRouter({ session: s, sync }, () => ["192.168.10.3"]),
  );
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => server.close());
  const root = "http://127.0.0.1:" + server.address().port + "/api/fahrer/";
  const list = await (await fetch(root + "links?session=one")).json();
  const link = list.drivers[0].links[0];
  assert.match(link.qr, /^data:image\/svg/);
  const headers = { "X-Session":"one", "X-Fahrer": link.url.split("#")[1] };
  assert.equal((await fetch(root + "live")).status, 410);
  const d = await (await fetch(root + "live", { headers })).json();
  assert.equal(d.name, "Anna");
  assert(!JSON.stringify(d).match(/Ben|Fritz|privat/));
  assert.equal(d.event.rain, true);
  const post = (path) => fetch(root + path, { method: "POST", headers });
  assert.equal((await post("service/wet")).status, 200);
  assert.equal(events.view(0).task, "wet");
  assert.equal(events.view(2).task, null);
  assert.equal((await post("stop")).status, 200);
  assert.equal(stops, 1);
  assert.equal((await post("resume")).status, 404);
  s.activeSessionId = "two";
  assert.equal((await post("stop")).status, 409);
  assert.equal((await (await fetch(root+"live",{headers})).json()).session,"two");
  s.activeSessionId=null;
  assert.equal((await (await fetch(root+"live",{headers})).json()).waiting,true);
  assert.equal(stops, 1);
});
test("Fahrerdisplay vor Start, Sitzungswechsel, Anzeige und Widerruf", async (t) => {
  const { s, sync } = setup();
  s.activeSessionId = null;
  const app = express();
  const prisma = { driver: { findFirst: async () => ({ name: "Anna" }) } };
  app.use(
    "/api/fahrer",
    phoneRouter({ session: s, sync, prisma }, () => ["192.168.10.3"]),
  );
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => server.close());
  const root = "http://127.0.0.1:" + server.address().port + "/api/fahrer/";
  const manage = (action, opts = {}) =>
    fetch(root + "displays/Anna", {
      method: "POST",
      headers: { "X-Display": "manage", "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...opts }),
    });
  const { token, settings, links } = await (await manage("open")).json();
  assert.equal(links[0].url.split("#")[1], token);
  const headers = { "X-Fahrer": token };
  const live = () => fetch(root + "live", { headers });
  assert.deepEqual(await (await live()).json(), {
    waiting: true, driverId:"Anna", display: settings, strategy:{radio:true},
    name: "Anna",
  });
  const setupPhone=(key,value)=>fetch(root+"setup",{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({key,value})});
  assert.equal((await setupPhone("token",true)).status,400);
  assert.equal((await setupPhone("large","true")).status,400);
  assert.equal((await setupPhone("large",true)).status,200);
  assert.equal((await (await live()).json()).display.large,true);
  assert.equal(
    (await fetch(root + "stop", { headers, method: "POST" })).status,
    409,
  );
  settings.history = false;
  assert.equal((await manage("save", { token, settings })).status, 200);
  s.activeSessionId = "one";
  const qr=await (await fetch(root+"links?session=one")).json();
  assert.equal(qr.drivers[0].links[0].url.split("#")[1],token);
  assert.equal((await setupPhone("large",false)).status,409);
  assert.equal((await (await live()).json()).display.history, false);
  s.activeSessionId = "two";
  s.sessionDrivers[0].controller = 3;
  assert.equal((await (await live()).json()).controller, 4);
  s.sessionDrivers[0].driverId = "other";
  assert.equal((await (await live()).json()).waiting, true);
  assert.equal((await manage("remove")).status, 200);
  assert.equal((await live()).status, 410);
});
test("Handy-Chaos stoppt einmal und ordnet erst mit CU-Bestätigung zu", async (t) => {
  const { s, sync, source, status } = setup();
  let commands = 0;
  source.chaosStop = async (guard) => {
    assert(guard());
    commands++;
  };
  const owner = (sync.chaos = new ChaosPenalty(sync, {
    ...penaltyDefaults,
    mode: "lap",
  }));
  const app = express();
  app.use(
    "/api/fahrer",
    phoneRouter({ session: s, sync }, () => ["192.168.10.3"]),
  );
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => server.close());
  const root = "http://127.0.0.1:" + server.address().port + "/api/fahrer/";
  const list = await (await fetch(root + "links?session=one")).json();
  const headers = { "X-Session":"one", "X-Fahrer": list.drivers[0].links[0].url.split("#")[1] };
  function light(start) {
    sync.cuStatus = { ...status, start };
    sync.lastStatusAt = Date.now();
    owner.status(sync.cuStatus);
    sync.phoneChaos.status(sync.cuStatus);
  }
  const view = async () =>
    (await (await fetch(root + "live", { headers })).json()).chaos;
  const press = (key) =>
    fetch(root + "chaos", {
      method: "POST",
      headers: { ...headers, "X-Chaos": key },
    });
  light(0);
  const { key } = await view();
  assert(key);
  assert.equal((await press("invalid")).status, 409);
  assert.equal((await press(key)).status, 202);
  assert.equal((await view()).state, "pending");
  assert.equal(owner.cars.size, 0);
  assert.equal((await press(key)).status, 409);
  light(1);
  assert.equal((await view()).state, "stopped");
  assert.equal(owner.monitor.manual().trigger, 0);
  assert.equal(owner.cars.size, 1);
  light(2);
  assert.equal((await view()).state, "off");
  light(0);
  assert.equal((await press(key)).status, 409);
  assert.equal(commands, 1);
});
test("Chaos ohne Strafen sperrt veraltete, fremde und unbestätigte Befehle", async () => {
  const { s, sync, source, drivers } = setup();
  let time = 0,
    count = 0;
  source.chaosStop = async (guard) => {
    if (guard()) count++;
    throw Error("USB");
  };
  phoneRouter({ session: s, sync });
  const control = sync.phoneChaos;
  control.clock = () => time;
  control.status(sync.cuStatus);
  const [d, other] = drivers;
  const { key } = control.view(d);
  assert(!control.request(other, key));
  time = 2300;
  assert(!control.request(d, key));
  sync.lastStatusAt -= 1000;
  assert.equal(control.view(d).state, "off");
  sync.lastStatusAt = Date.now();
  assert(control.request(d, control.view(d).key));
  await flush();
  assert.equal(control.view(d).state, "fault");
  assert(!control.request(d, key));
  assert.equal(count, 1);
});
test("Verzögerte Chaos-Schreibvorgänge nach CU-Stopp verwerfen", async()=>{
 const {sync,source,status}=setup()
 const chaos=sync.chaos=new ChaosPenalty(sync,penaltyDefaults)
 chaos.status(status)
 let valid;
 source.setSpeed=async(_,__,guard)=>{valid=guard}
 chaos.apply(0);
 assert(valid())
 chaos.status({...status,start:1});
 assert(!valid())
});
test("Regen darf extern gesenktes Tempo nicht erhöhen", async()=>{
 const {source,tick}=setup()
 await tick(4)
 source.speedLevels.set(0,3)
 await tick(22)
 assert.equal(source.speedLevels.get(0),3)
});
