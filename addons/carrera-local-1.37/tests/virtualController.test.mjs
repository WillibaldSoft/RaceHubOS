import test from "node:test";
import assert from "node:assert/strict";
import EventEmitter from "node:events";
import {
  VirtualController,
  controllerFrame,
  RELEASE,
} from "../source/packages/backend/src/services/virtualController.js";
import { ControlUnit } from "../../../RaceHubOS-1.37/packages/backend/src/services/controlUnit.js";
import { SyncService } from "../../../RaceHubOS-1.37/packages/backend/src/services/SyncService.js";
function setup() {
  let now = 0;
  const serial = new EventEmitter(),
    cu = new ControlUnit({ ble: new EventEmitter(), serial });
  cu.connected = true;
  cu.transport = serial;
  cu.version = async () => "5339";
  const sent = [];
  serial.send = async (frame) => {
    sent.push(frame.toString());
    cu.handleData(Buffer.from("C"));
  };
  const sync = new SyncService(null);
  sync.source = cu;
  sync.sessionService = { isActive: () => false };
  const d = (sync.virtualController = new VirtualController(sync, () => now));
  function tick(start = 0) {
    sync.cuStatus = { start };
    d.status(sync.cuStatus);
  }
  tick();
  const pulse = (extra = {}) =>
    d.pulse({
      token: d.view().token,
      confirmed: true,
      slot: 6,
      gas: 2,
      lane: false,
      ms: 150,
      ...extra,
    });
  return {
    cu,
    d,
    sync,
    sent,
    tick,
    pulse,
    stale() {
      now += 400;
    },
  };
}
test("C encodes six nibble/button pairs and neutral passthrough", () => {
  assert.equal(controllerFrame(1, 0, false), RELEASE);
  assert.equal(controllerFrame(1, 15, true), "C?10000000000");
  assert.equal(controllerFrame(4, 0, true), "C000000010000");
  assert.equal(controllerFrame(6, 2, false), "C000000000020");
  for (const n of [0, 7, -1, 2.1])
    assert.throws(() => controllerFrame(n, 4, true));
});
test("no test during session or on BLE or unsupported version", async () => {
  const { cu, d, sent, sync } = setup();
  cu.transport = {};
  await assert.rejects(d.check());
  cu.transport = cu.serial;
  sync.sessionService.isActive = () => true;
  await assert.rejects(d.check());
  sync.sessionService.isActive = () => false;
  cu.version = async () => "8339";
  await assert.rejects(d.check());
  assert.deepEqual(sent, []);
});
test("neutral check, isolated pulse and timed handback, no repeated gas", async () => {
  const { d, sent, pulse } = setup();
  await d.check();
  await pulse();
  await assert.rejects(pulse());
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(sent, [RELEASE, "C000000000020", RELEASE]);
  assert.equal(d.phase, "ready");
  await d.cancel();
});
test("reject invalid inputs, stale status and old tokens", async () => {
  const { d, sent, pulse, stale } = setup();
  await d.check();
  for (const x of [
    { gas: 16 },
    { gas: 0 },
    { ms: 900 },
    { slot: 7 },
    { lane: 1 },
    { token: "stale" },
    { confirmed: false },
  ])
    await assert.rejects(pulse(x));
  stale();
  await assert.rejects(pulse());
  assert.deepEqual(sent, [RELEASE]);
  await d.cancel();
});
test("queued impulse cancelled at lights", async () => {
  const { d, sent, pulse, tick } = setup();
  await d.check();
  const job = pulse();
  tick(1);
  await assert.rejects(job);
  assert.deepEqual(sent, [RELEASE]);
  assert.equal(d.phase, "idle");
});
test("immediate release on chaos and explicit cancel", async () => {
  for (const why of ["chaos", "manual", "session"]) {
    const { d, sent, pulse, sync, tick } = setup();
    await d.check();
    await pulse({ ms: 500, gas: 0, lane: true });
    if (why === "chaos")
      await sync.handleTimerEvent({ sector: 3, controller: 6, timestamp: 123 });
    if (why === "session") {
      sync.sessionService.isActive = () => true;
      tick();
    }
    await d.cancel();
    assert.deepEqual(sent, [RELEASE, "C000000000001", RELEASE]);
    assert.equal(d.phase, "idle");
  }
});
test("unconfirmed return leaves a warning and disarms", async () => {
  const { cu, d, pulse } = setup();
  await d.check();
  await pulse();
  cu.serial.send = async () => {
    throw Error("USB");
  };
  await d.cancel();
  assert.ok(d.warning);
  assert.equal(d.phase, "idle");
});
test("Anlernen: Einzelbestätigung, einmal CODE, nur die Weiche von R4 und Rückgabe", async () => {
  const { cu, d, sent, sync } = setup();
  await assert.rejects(d.pair(4, false));
  await assert.rejects(d.pair(7, true));
  sync.sessionService.activeSessionId = "live";
  await assert.rejects(d.pair(4, true));
  sync.sessionService.activeSessionId = null;
  assert.equal(sent.length, 0);
  cu.serial.send = async (frame) => {
    sent.push(frame.toString());
    cu.handleData(frame.subarray(0, 1));
  };
  await d.pair(4, true);
  assert.equal(sent.length, 4);
  assert.equal(sent[0], RELEASE);
  assert.equal(sent[1].slice(0, 2), "T8");
  assert.equal(sent[2], "C000000010000");
  assert.equal(sent[3], RELEASE);
  assert(!d.active);
});
test("Boxenbremse auf R2: Gas aus, Stufe 10 und anschließend ursprüngliche Stufe", async () => {
  const { cu, d, sync, sent, pulse } = setup();
  cu.serial.send = async (frame) => {
    sent.push(frame.toString());
    cu.handleData(Buffer.from(frame.toString()[0]));
  };
  await d.check();
  const status = (pit) => {
    sync.cuStatus = { start: 0, mode: 5, pit: [false, pit] };
    d.status(sync.cuStatus);
  };
  status(false);
  const args = { slot: 2, gas: 8, lane: true, ms: 500, pitTest: true };
  await assert.rejects(pulse(args));
  await cu.setBrake(1, 5);
  await pulse(args);
  assert.equal(cu.pitBrakes.get(1), 7);
  status(true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(d.phase, "braking");
  assert.equal(cu.pitBrakes.get(1), 10);
  assert.equal(sent.at(-2), "C000100000000");
  assert.equal(sent.at(-1)[0], "J");
  await d.cancel();
  assert.equal(sent.at(-2), RELEASE);
  assert.equal(sent.at(-1), sent[1]);
  assert.equal(cu.pitBrakes.size, 0);
  assert.equal(d.phase, "idle");
});
test("Boxenanfahrt: nur mit Tanksensorüberwachung verlängern, bei CU-Stopp freigeben", async () => {
  const { cu, d, sync, sent, pulse } = setup();
  cu.serial.send = async (frame) => {
    sent.push(frame.toString());
    cu.handleData(Buffer.from(frame.toString()[0]));
  };
  await d.check();
  await cu.setBrake(1, 5);
  sync.cuStatus = { start: 0, mode: 5, pit: [false, false] };
  d.status(sync.cuStatus);
  const args = { slot: 2, gas: 8, lane: true, ms: 3000 };
  await assert.rejects(pulse(args));
  await assert.rejects(pulse({ ...args, pitTest: true, gas: 9 }));
  await pulse({ ...args, pitTest: true });
  d.status(sync.cuStatus);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(sent.slice(-2), ["C008100000000", "C008100000000"]);
  sync.cuStatus.start = 1;
  d.status(sync.cuStatus);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(sent.at(-1), RELEASE);
  assert.equal(d.phase, "idle");
});
test("Sensorfahrt R2 bleibt mit aktuellem Status und Testverbindung aktiv bis zum Boxensignal", async () => {
  const { cu, d, sync, sent, pulse } = setup();
  cu.serial.send = async (frame) => {
    sent.push(frame.toString());
    cu.handleData(Buffer.from(frame.toString()[0]));
  };
  await d.check();
  await cu.setBrake(1, 5);
  sync.cuStatus = { start: 0, mode: 5, pit: [false, false] };
  d.status(sync.cuStatus);
  const token = d.view().token;
  const args = { slot: 2, gas: 8, lane: true, ms: "untilPit" };
  await assert.rejects(pulse(args));
  await pulse({ ...args, pitTest: true });
  let now = 0;
  d.clock = () => now;
  for (let i = 0; i < 42; i++) {
    now += 100;
    d.pitHeartbeat(token);
    d.status(sync.cuStatus);
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.equal(d.phase, "pulse");
  assert.equal(sent.at(-1), "C008100000000");
  sync.cuStatus.pit[1] = true;
  d.status(sync.cuStatus);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(d.phase, "braking");
  assert.equal(cu.pitBrakes.get(1), 10);
  await d.cancel();
  assert.equal(d.phase, "idle");
});
