import test from "node:test";
import assert from "node:assert/strict";
import EventEmitter from "node:events";
import { ControlUnit } from "../../../RaceHubOS-1.37/packages/backend/src/services/controlUnit.js";

function transport() {
  const link = new EventEmitter();
  link.connect = async () => link.emit("ready");
  link.disconnect = async () => link.emit("disconnect");
  link.send = async (buffer) =>
    link.emit("data", Buffer.concat([buffer, Buffer.from("5337X")]));
  return link;
}

test("CU switches between USB and BLE and ignores inactive transport events", async () => {
  const ble = transport();
  const serial = transport();
  const cu = new ControlUnit({ ble, serial });
  await cu.connect("usb:COM3");
  assert.equal(cu.isConnected(), true);
  assert.equal(cu.address, "usb:COM3");
  assert.equal((await cu.request(Buffer.from("0"))).toString(), "05337X");
  ble.emit("disconnect");
  assert.equal(cu.isConnected(), true);
  await cu.disconnect();
  assert.equal(cu.isConnected(), false);
  await cu.connect("aa:bb:cc:dd:ee:ff");
  assert.equal(cu.transport, ble);
  serial.emit("disconnect");
  assert.equal(cu.isConnected(), true);
  await cu.disconnect();
});
