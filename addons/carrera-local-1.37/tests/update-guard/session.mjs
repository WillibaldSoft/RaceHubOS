import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
const load = (p) => import(pathToFileURL(path.join(process.env.GUARD_HOST, p)));
const { SessionService } = await load(
  "packages/backend/src/services/SessionService.js",
);
const { CarreraSimulator } = await load(
  "packages/backend/src/services/simulator.js",
);
const { SyncService } = await load(
  "packages/backend/src/services/SyncService.js",
);
const io = { emit() {} };
const service = new SessionService(io);
let made;
try {
  const track = await service.prisma.track.findFirst();
  made = await service.createSession({
    type: "practice",
    trackId: track.id,
    sessionNames: { practice: "Freies Testtraining" },
    maxDuration: 60000,
    maxLaps: 5,
  });
  assert.equal(made.name, "Freies Testtraining");
  assert.equal(made.maxDuration, 60000);
  assert.equal(made.maxLaps, 5);
  await service.prisma.session.delete({ where: { id: made.id } });
  made = null;
  const sim = new CarreraSimulator(io),
    sync = new SyncService(io);
  try {
    sync.setDevice(sim);
    await sim.connect();
    await sync.startRace();
    assert.equal(sim.cuState, 1);
    await sync.startRace();
    assert.equal(sim.cuState, 0);
    console.log(
      "Local engine: localized session, practice limits, simulator start/reset/countdown OK",
    );
  } finally {
    sync.close();
    await sim.disconnect();
  }
} finally {
  if (made) await service.prisma.session.delete({ where: { id: made.id } });
  await service.close();
}
