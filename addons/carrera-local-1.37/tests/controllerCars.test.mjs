import { test } from "node:test";
import assert from "node:assert/strict";
import {
  readProfiles,
  recordCars,
  restoreCars,
  profileKey,
} from "../source/packages/frontend/src/lib/controllerCars.mjs";

const cars = [
  { id: "a", scale: "1:32" },
  { id: "b", scale: "1:32" },
  { id: "c", scale: "1:24" },
];
const rows = [
  { controller: 0, carId: "a", driverId: "d", gridPos: 3 },
  { controller: 5, carId: "b", driverId: "e", gridPos: 1 },
];
test("Neuer Maßstab bleibt leer, Regler, Fahrer und Startplätze bleiben erhalten", () => {
  const saved = readProfiles(null, rows, cars);
  const empty = restoreCars(saved, "1:24", rows);
  assert.deepEqual(
    empty,
    rows.map((row) => ({ ...row, carId: null })),
  );
  const edited = empty.map((row, i) =>
    i === 1 ? { ...row, carId: "c" } : row,
  );
  const both = recordCars(saved, "1:24", empty, edited, cars);
  assert.deepEqual(restoreCars(both, "1:32", edited), rows);
  assert.deepEqual(restoreCars(both, "1:24", rows), edited);
  assert.equal(restoreCars(both, "", edited), edited);
});
test("Gemischter Bestand und Alle erhalten beide Belegungen", () => {
  const mixed = [rows[0], { ...rows[1], carId: "c" }];
  const saved = readProfiles(null, mixed, cars);
  assert.equal(saved["1:24"][5], "c");
  const next = recordCars(saved, "", mixed, rows, cars);
  assert.equal(next["1:24"][5], "c");
  assert.equal(next["1:32"][5], "b");
  assert.equal(recordCars(next, "", rows, [rows[0]], cars)["1:32"][5], null);
});
test("Entfernte, doppelte und maßstabsfremde Autos bleiben unbesetzt", () => {
  const data = readProfiles(
    { "1:24": ["a", "c", "c", "weg", null, null] },
    rows,
    cars,
  );
  assert.deepEqual(data["1:24"], [null, "c", null, null, null, null]);
  assert.throws(() => readProfiles({ "1:24": {} }, rows, cars));
});
test("Auch das Entfernen der letzten Zuordnung bleibt gespeichert", () => {
  const cleared = recordCars({}, "1:32", rows, [], cars);
  const saved = readProfiles(cleared, rows, cars);
  assert.deepEqual(
    restoreCars(saved, "1:32", [{ controller: 0, carId: "a" }]),
    [],
  );
});
test("Entwürfe sind nach Strecke, Fahrzeugabgleich und Meisterschaft getrennt", () => {
  const draft = {
    trackId: "track",
    type: "practice",
    id: "one",
    status: "draft",
  };
  const key = profileKey(draft);
  assert.equal(key, profileKey({ ...draft, type: "race", id: "two" }));
  for (const edit of [
    { trackId: "two" },
    { type: "balancing" },
    { championshipId: "c" },
  ])
    assert.notEqual(key, profileKey({ ...draft, ...edit }));
  for (const status of ["active", "paused", "finishing", "finished", "ready"])
    assert.equal(profileKey({ ...draft, status }), null);
});
