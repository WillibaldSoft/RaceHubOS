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
    cu,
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

import { ConnectionStats } from "../source/packages/backend/src/services/raceSafety.js";
function regular(frames) {
  const x = setup(frames);
  x.sync.bots.active = false;
  x.sync.desk = {health:new ConnectionStats()};
  x.sync.sessionService = {activeSessionId:null};
  return {...x, health:x.sync.desk.health, read:()=>x.sync.pollRegular(x.cu,()=>true)};
}
test("USB im Leerlauf und in allen Sitzungen zählt jeden Versuch und jede Erholung", async()=>{
  for (const phase of [null,"practice","qualifying","race","balancing"]) {
    const {sync,read,sent,health,events}=regular([bad,good,bad,good]);
    sync.sessionService.activeSessionId=phase;
    assert.equal((await read()).type,"status");
    assert.equal(await read(),undefined);
    assert.equal(health.streak,1);
    assert.equal((await read()).type,"status");
    assert.equal(health.checksums,2);
    assert.equal(health.samples,4);
    assert.equal(health.retrySuccess,1);
    assert.equal(health.recovered,2);
    assert.equal(health.history.length,2);
    assert.equal(events.length,2);
    assert.deepEqual(sent,["?","?","?","?"]);
  }
});
test("Keine erneute Abfrage bei defekter Zeitmessung, Wechsel, Diagnose oder Chaos",async()=>{
  for(const mode of ["timer","disconnect","session","chaos","diagnosis","stale","bot"]){
    const {sync,cu,sent}=regular([mode==="timer"?"?10000324915":bad]);
    const poll=cu.poll.bind(cu);
    cu.poll=async(...args)=>{
      const result=await poll(...args);
      if(mode==="disconnect")cu.connected=false;
      if(mode==="session")sync.sessionService.activeSessionId="new";
      if(mode==="bot")sync.bots.active=true;
      return result;
    };
    if(mode==="chaos")sync.chaos={monitor:{signal:{}}};
    if(mode==="diagnosis")sync.virtualController={active:true,pitTest:true};
    await sync.pollRegular(cu,()=>mode!=="stale");
    assert.equal(sent.length,1,mode);
  }
});
test("Zeitüberschreitungen begrenzen, Zeitmessung einmal verarbeiten, erst bei Status erholt",async()=>{
  const {sync,cu,read,health}=regular([]);
  const times=[];
  cu.poll=async(ms,strict)=>{
    times.push(ms);
    assert.equal(strict,true);
    if(times.length<3)throw Object.assign(Error(),{code:"CU_RESPONSE_TIMEOUT"});
    return {type:times.length===3?"timer":"status"};
  };
  await assert.rejects(read(),{code:"CU_RESPONSE_TIMEOUT"});
  assert.equal(health.timeouts,2);
  assert.equal(health.streak,2);
  await read();
  assert.equal(health.recovered,0);
  await read();
  assert.equal(health.recovered,1);
  assert.equal(health.retrySuccess,0);
  assert.deepEqual(times,[250,150,250,250]);
  assert.ok(health.recoveredAt>=health.errorAt);
  cu.transport={};
  cu.poll=async ms=>assert.equal(ms,undefined);
  await read();
});
test("10000 USB-Zyklen mit Statusfehlern, begrenzter Historie und ohne Stellbefehle",async()=>{
 const frames=Array.from({length:10000},(_,i)=>i%100===0?[bad,good]:[good]).flat();
 const {sync,read,sent,health}=regular(frames);
 for(let i=0;i<10000;i++){
   if(i%100===0)sync.lastStatusRetry=-Infinity;
   await read();
 }
 assert.equal(health.samples,10100);
 assert.equal(health.recovered,100);
 assert.equal(health.history.length,30);
 assert(sent.every(v=>v==="?"));
});
