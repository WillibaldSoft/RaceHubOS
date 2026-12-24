import { assertStartup } from "@addon/tools/update-guard/policy.mjs";
import { backendDir } from "@addon/source/paths.js";
import path from "node:path";
export * from "@base";
import { createServices as base } from "@base";
import { CuRecovery } from "@addon/source/packages/backend/src/services/CuRecovery.js";
import { setCuRecovery } from "../routes/bluetooth.js";
import { setDataServices } from "@addon/source/packages/backend/src/routes/data.js";
export function createServices(io) {
  assertStartup(path.resolve(backendDir, "../.."));
  const services = base(io);
  services.controlUnit.carreraRecovery = new CuRecovery(
    services.controlUnit,
    services.syncService,
    io,
  );
  setCuRecovery(services.controlUnit.carreraRecovery);
  setDataServices(services.sessionService, io);
  return services;
}
