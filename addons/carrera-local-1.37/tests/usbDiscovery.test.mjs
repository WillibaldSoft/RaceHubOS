import test from "node:test";
import assert from "node:assert/strict";
import EventEmitter from "node:events";
import {
  UsbDiscovery,
  probeCu,
} from "../source/packages/backend/src/services/UsbDiscovery.js";

function setup({ auto = true, state = "disabled" } = {}) {
  let ports = [{ address: "usb:COM3", name: "CU USB", type: "controlUnit" }];
  const calls = [];
  const cu = {
    connected: false,
    isConnected() {
      return this.connected;
    },
    serial: { list: async () => ports },
    carreraRecovery: {
      snapshot: () => ({ code: state }),
      connect: async (address) => {
        calls.push(address);
        cu.connected = true;
        cu.address = address;
      },
    },
  };
  const io = new EventEmitter();
  const discovery = new UsbDiscovery({
    cu,
    sync: { getDevice: () => null },
    prisma: {
      preference: { findUnique: async () => ({ value: String(auto) }) },
      device: { upsert: async () => {} },
    },
    io,
    probe: async () => true,
    interval: 100000,
  });
  return {
    discovery,
    cu,
    calls,
    ports: (value) => {
      ports = value;
    },
  };
}

test("detects insertion, auto-connects a verified CU, and removes an unplugged cable", async () => {
  const s = setup();
  try {
    await s.discovery.check();
    assert.deepEqual(s.calls, ["usb:COM3"]);
    assert.equal(s.discovery.devices.length, 1);
    s.ports([]);
    await s.discovery.check();
    assert.equal(s.discovery.devices.length, 0);
  } finally {
    s.discovery.close();
  }
});

test("autoConnect off and intentional disconnect still detect but do not connect", async () => {
  for (const options of [{ auto: false }, { state: "manual" }]) {
    const s = setup(options);
    try {
      await s.discovery.check();
      assert.equal(s.discovery.devices.length, 1);
      assert.deepEqual(s.calls, []);
    } finally {
      s.discovery.close();
    }
  }
});

test("does not probe or replace an active connection", async () => {
  const s = setup();
  s.cu.connected = true;
  s.cu.address = "ble:active";
  s.discovery.probe = async () => {
    throw new Error("must not probe");
  };
  try {
    await s.discovery.check();
    assert.deepEqual(s.calls, []);
  } finally {
    s.discovery.close();
  }
});

test("ignores non-CU serial devices and cancels detection before manual connect", async () => {
  const s = setup();
  try {
    s.discovery.probe = async () => false;
    await s.discovery.check();
    assert.equal(s.discovery.devices.length, 0);
    s.discovery.retryAt.clear();
    let resolve;
    s.discovery.probe = () =>
      new Promise((r) => {
        resolve = r;
      });
    const job = s.discovery.check();
    await new Promise((r) => setImmediate(r));
    const paused = s.discovery.pause();
    resolve(true);
    await Promise.all([job, paused]);
    assert.deepEqual(s.calls, []);
  } finally {
    s.discovery.close();
  }
});

test("version probe accepts only a CU reply with valid checksum and closes its port", async () => {
  for (const [reply, expected] of [
    ["053394", true],
    ["053395", false],
    ["hello!", false],
  ]) {
    const link = new EventEmitter();
    let closed = false;
    link.connect = async () => {};
    link.send = async (data) => {
      assert.equal(data.toString(), "0");
      link.emit("data", Buffer.from(reply));
    };
    link.disconnect = async () => {
      closed = true;
    };
    assert.equal(
      await probeCu("usb:COM3", { createSerial: () => link }),
      expected,
    );
    assert.equal(closed, true);
  }
});

test("a refused port returns false instead of throwing during probe cleanup", async () => {
  const link = new EventEmitter();
  link.connect = async () => { throw new Error("Permission denied, cannot open /dev/ttyUSB0"); };
  let closed = false;
  link.disconnect = async () => { closed = true; };
  assert.equal(await probeCu("usb:/dev/ttyUSB0", { createSerial: () => link }), false);
  assert.equal(closed, true);
});

test("unchanged USB topology is not broadcast repeatedly; new clients get the current list", async () => {
  const s = setup({ auto: false });
  const changes = [];
  s.discovery.io.on("cu:usb-devices", value => changes.push(value));
  try {
    await s.discovery.check();
    await s.discovery.check();
    assert.equal(changes.length, 1);
    const received = [];
    s.discovery.io.emit("connection", { emit: (name, value) => received.push([name, value]) });
    assert.deepEqual(received, [["cu:usb-devices", s.discovery.devices]]);
    s.ports([]);
    await s.discovery.check();
    assert.equal(changes.length, 2);
    assert.deepEqual(changes[1], []);
  } finally { s.discovery.close(); }
});
