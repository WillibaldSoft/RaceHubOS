import test from "node:test";
import assert from "node:assert/strict";
import { RingPit } from "../source/packages/backend/src/lib/ringPit.js";
const s = {
  activeSessionId: "test",
  sessionStatus: "active",
  virtualTrack: { ring: true },
};
const sample = (flag = true, fuel = 8) => ({
  start: 0,
  mode: 5,
  pit: [flag, true],
  fuel: [fuel, 8],
});
test("R1 split -87 ms, R2 actual pit and latched CU across finish", () => {
  const p = new RingPit(),
    raw = sample();
  p.timer(s, { controller: 0, sector: 1 }, 0);
  p.timer(s, { controller: 1, sector: 2 }, 0);
  assert.deepEqual(p.status(s, raw, 7400).pit, [false, true]);
  p.timer(s, { controller: 0, sector: 2 }, 7487);
  p.timer(s, { controller: 0, sector: 1 }, 15950);
  assert.deepEqual(p.status(s, raw, 16000).pit, [false, true]);
  assert.equal(raw.pit[0], true);
  assert.equal(p.status(s, sample(true, 9), 16100).pit[0], true);
});
test("split first, falling edge, then real pit", () => {
  const p = new RingPit();
  p.timer(s, { controller: 0, sector: 2 }, 100);
  assert(!p.status(s, sample(), 145).pit[0]);
  assert(!p.status(s, sample(), 1200).pit[0]);
  p.status(s, sample(false), 1300);
  assert(p.status(s, sample(), 5400).pit[0]);
});
test("No split, other track, new session", () => {
  const p = new RingPit(),
    raw = sample();
  assert(!p.status(s, raw, 0).pit[0]);
  assert(p.status(s, raw, 701).pit[0]);
  assert(!p.status({ ...s, activeSessionId: "other" }, raw, 850).pit[0]);
  assert.equal(
    p.status({ ...s, virtualTrack: { ring: false } }, raw, 870),
    raw,
  );
});
test("After refueling without a finish, the next split is not another pit", () => {
  const p = new RingPit();
  p.timer(s, { controller: 0, sector: 2 }, 0);
  assert(p.status(s, sample(), 4200).pit[0]);
  assert(p.status(s, sample(true, 14), 11000).pit[0]);
  p.status(s, sample(false, 14), 12800);
  assert(!p.status(s, sample(true, 13), 17700).pit[0]);
  p.timer(s, { controller: 0, sector: 2 }, 17790);
  assert(!p.status(s, sample(true, 13), 26200).pit[0]);
  p.status(s, sample(false, 13), 26300);
  assert(p.status(s, sample(true, 13), 31000).pit[0]);
});
