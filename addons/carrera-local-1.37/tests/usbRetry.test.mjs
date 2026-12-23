import test from "node:test";
import assert from "node:assert/strict";
import EventEmitter from "node:events";
import { ControlUnit } from "../../../RaceHubOS-1.37/packages/backend/src/services/controlUnit.js";
import { SyncService } from "../../../RaceHubOS-1.37/packages/backend/src/services/SyncService.js";
const bad = "?:>>>>>>000508800;",
  good = "?:>>>>>>000500800;";
function setup(frames) {
  const serial = new EventEmitter(),
    cu = new ControlUnit({ ble: new EventEmitter(), serial });
  cu.connected = true;
  cu.transport = serial;
  const sync = new SyncService(null),
    sent = [],
    events = [],
    trace = [];
  cu.on("error", () => {});
  cu.on("status", (s) => events.push(s));
  serial.send = async (frame) => {
    sent.push(frame.toString());
    cu.handleData(Buffer.from(frames.shift()));
  };
  sync.bots = {
    active: true,
    run: {},
    usb: true,
    guard: () => true,
    log: { poll: (r, s) => trace.push(r?.type || s.lastParseError) },
  };
  return {
    sync,
    sent,
    events,
    trace,
    poll: () => sync.pollDrivers(cu, () => true),
  };
}
test("Originalfehler Gas 6: nur frischen Status veröffentlichen", async () => {
  const { poll, sent, events, trace } = setup([bad, good, bad, good]);
  assert.equal((await poll()).type, "status");
  assert.deepEqual(sent, ["?", "?"]);
  assert.equal(events.length, 1);
  assert.match(trace[0], /Checksum/);
  assert.equal(trace[1], "status");
  assert.equal(await poll(), undefined);
  assert.equal(sent.length, 3);
});
test("Doppelfehler, Zeitmessung und ungültige Länge", async () => {
  for (const frames of [
    [bad, bad],
    ["?10000324915"],
    ["?:123"],
    [bad, "?10000324914"],
  ]) {
    const { poll, events } = setup(frames);
    assert.equal(await poll(), undefined);
    assert.equal(events.length, 0);
    assert.equal(frames.length, 0);
  }
});
test("Keine Wiederholung bei abgelaufener Freigabe", async () => {
  const { sync, poll, sent } = setup([bad]);
  sync.bots.guard = () => false;
  assert.equal(await poll(), undefined);
  assert.equal(sent.length, 1);
});
test("Stopp und ESC geben virtuelle Regler vor dem CU-Befehl zurück", async () => {
  const sync = new SyncService(null),
    events = [];
  sync.bots = {
    stopDrive: async () => {
      await Promise.resolve();
      events.push("release");
    },
  };
  sync.source = {
    stopCars: () => events.push("stop"),
    pressEsc: () => events.push("esc"),
    pressButton: (id) => events.push(id),
  };
  await sync.stopRace();
  await sync.pressButton(1);
  await sync.pressButton(2);
  assert.deepEqual(events, ["release", "stop", "esc", "release", 1, 2]);
});
test("USB-Zeitüberschreitung: nur eine Statuswiederholung, keine Gasbefehle", async () => {
  const { sync } = setup([]);
  const calls = [];
  const timeout = Object.assign(new Error("Request timeout"), {
    code: "CU_RESPONSE_TIMEOUT",
  });
  const source = {
    poll: async (ms, strict) => {
      calls.push([ms, strict]);
      if (ms === 200) throw timeout;
      return { type: "status" };
    },
  };
  const read = () => sync.pollDrivers(source, () => true);
  assert.equal((await read()).type, "status");
  await assert.rejects(read(), timeout);
  assert.deepEqual(calls, [
    [200, true],
    [125, true],
    [200, true],
  ]);
  sync.lastStatusRetry = -Infinity;
  sync.bots.guard = () => false;
  await assert.rejects(read(), timeout);
  assert.equal(calls.length, 4);
  assert.deepEqual(sync.bots.run.usbStats, {
    polls: 4,
    timeouts: 3,
    invalid: 0,
    retries: 1,
    recovered: 1,
    errors: 0,
  });
});
test("Abgebrochenes USB-Telegramm verschluckt die neutrale C-Antwort nicht", async () => {
  const cu = new ControlUnit({ ble: new EventEmitter() });
  cu.transport = cu.serial;
  cu.connected = true;
  cu.serial.send = async (frame) =>
    cu.serial.handleData(
      Buffer.from(frame.toString() === "?" ? "?:>>>>" : "C$"),
    );
  await assert.rejects(cu.poll(20, true), { code: "CU_RESPONSE_TIMEOUT" });
  await cu.controllerFrame("C000000000000", () => true);
  assert.equal(cu.serial.buffer.length, 0);
});
