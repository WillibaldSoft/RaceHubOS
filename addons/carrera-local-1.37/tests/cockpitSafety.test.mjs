import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { mapLaps } from "../source/packages/backend/src/lib/cockpitMappers.js";
import { checkImportSize } from "../source/packages/backend/src/lib/dataBackup.js";

test("Cockpit-XP ordnet MasterID und Datum zu und lässt Mehrdeutigkeiten offen", () => {
  const ref = [{ aliases: ["Fritz", "FRITZ"], key: "a" }];
  const sessions = Array.from({ length: 400 }, (_, i) => ({
    key: String(i),
    sourceDate: "day" + i,
    sourceGroup: "group" + i,
    data: { track: "a" },
  }));
  const results = sessions.map((s) => ({
    data: { driver: "a", car: "a", session: s.key, controller: 1 },
  }));
  const rows = { drivers: ref, cars: ref, tracks: ref, sessions, results };
  const lap = {
    Driver: "fritz",
    Car: "Fritz",
    Course: "Fritz",
    RoundTime: 5000,
  };
  const start = performance.now();
  const mapped = mapLaps(
    sessions.map((s) => ({ ...lap, MasterID: s.sourceGroup })),
    rows,
  );
  console.log("400 Runden (ms)", performance.now() - start);
  assert.deepEqual(
    mapped.map((m) => m.data.session),
    sessions.map((s) => s.key),
  );
  assert.deepEqual(
    mapLaps(
      [
        lap,
        { ...lap, Date: "day2" },
        { ...lap, MasterID: "group4", Date: "day1" },
      ],
      rows,
    ).map((m) => m.data.session),
    ["", "2", "4"],
  );
  rows.results.push(results[0]);
  assert.equal(
    mapLaps([{ ...lap, MasterID: "group0" }], rows)[0].data.session,
    "",
  );
});
test("Sicherungsgrenze zählt vorhandene und neu gewählte Bildbytes zusammen", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rh-image-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "cars"));
  const img = path.join(root, "cars", "a.jpg");
  fs.writeFileSync(img, "");
  fs.truncateSync(img, 30 * 1024 * 1024 - 1);
  checkImportSize(root, [{ data: "YQ==" }]);
  assert.throws(() => checkImportSize(root, [{ data: "YWI=" }]), /30 MiB/);
});
