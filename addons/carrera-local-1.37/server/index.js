import {deskRouter} from "@addon/source/packages/backend/src/routes/raceDesk.js";
import {eventsRouter} from "@addon/source/packages/backend/src/routes/raceEvents.js";
import {phoneRouter} from "./phone/index.js";
import {driversRouter} from "@addon/source/packages/backend/src/routes/virtualDrivers.js";
import { virtualControllerRouter } from "@addon/source/packages/backend/src/routes/virtualController.js";
import { chaosRouter } from "@addon/source/packages/backend/src/routes/chaosPenalty.js";
import express from "express";
import { UsbDiscovery } from "@addon/source/packages/backend/src/services/UsbDiscovery.js";
import { createPlannerUpdatesRouter } from "./planner-updates.js";
import path from "node:path";
import { addonDir } from "@addon/source/paths.js";
import catalog from "@addon/source/packages/backend/src/routes/catalog.js";
import legacyAddons from "@addon/source/packages/backend/src/routes/addons.js";
import data from "@addon/source/packages/backend/src/routes/data.js";
import voice from "@addon/source/packages/backend/src/routes/voice.js";
import { createCockpitRouter } from "@addon/source/packages/backend/src/routes/cockpit.js";
import { createLegacyCockpitRouter } from "@addon/source/packages/backend/src/routes/legacyCockpit.js";
import { createSectorTimingRouter } from "@addon/source/packages/backend/src/routes/sectorTiming.js";
export default async function register(ctx) {
  if (ctx.version !== "1.37.0")
    throw new Error("Diese Migration ist nur gegen RaceHubOS 1.37.0 geprüft.");
  ctx.app.use("/api/virtual-drivers",await driversRouter(ctx.services.sync));
  ctx.app.use("/api/race-events", await eventsRouter(ctx.services));
  ctx.app.use("/api/fahrer", phoneRouter({...ctx.services, prisma:ctx.prisma}));
  ctx.app.use("/api/virtual-controller",virtualControllerRouter(ctx.services.sync));
  ctx.app.use("/api/chaos-penalty", await chaosRouter(ctx));
  ctx.app.use("/api/rennzentrale",await deskRouter(ctx.services));
  ctx.app.use("/api/catalog", catalog);
  ctx.app.use(
    "/api/addons/track-planner/updates",
    await createPlannerUpdatesRouter({ sessionService: ctx.services.session }),
  );
  ctx.app.use("/api/addons", legacyAddons);
  ctx.app.use("/api/data", createLegacyCockpitRouter());
  ctx.app.use("/api/data", createCockpitRouter({ io: ctx.io, session: ctx.services.session }));
  ctx.app.use("/api/data", data);
  ctx.app.use("/api/voice", voice);
  ctx.app.use(
    "/api/sector-timing",
    await createSectorTimingRouter({
      syncService: ctx.services.sync,
      sessionService: ctx.services.session,
    }),
  );
  ctx.app.use(
    "/sounds/racing",
    express.static(
      path.join(addonDir, "source/packages/frontend/public/sounds/racing"),
    ),
  );
  const discovery = process.env.RACEHUBOS_GUARD_SANDBOX_TOKEN
    ? null
    : new UsbDiscovery({
        cu: ctx.services.controlUnit,
        sync: ctx.services.sync,
        prisma: ctx.prisma,
        io: ctx.io,
      });
  ctx.services.controlUnit.usbDiscovery = discovery;
  return () => {
    discovery?.close();
    ctx.services.controlUnit.carreraRecovery?.close();
  };
}
