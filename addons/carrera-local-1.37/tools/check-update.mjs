#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import {
  assertApproved,
  requireCompatibleTarget,
  stateDir,
} from "./update-guard/policy.mjs";
import { runRegressions } from "./update-guard/run.mjs";
const [hostArg, mode = "--verify", ref = "FETCH_HEAD"] = process.argv.slice(2);
try {
  if (!hostArg || !["--verify", "--test", "--ref"].includes(mode))
    throw new Error(
      "Aufruf: node tools/check-update.mjs <RaceHubOS-Verzeichnis> [--verify | --test | --ref <Git-Commit>]",
    );
  const host = fs.realpathSync(hostArg);
  const report =
    mode === "--test"
      ? await runRegressions(host)
      : mode === "--ref"
        ? requireCompatibleTarget(host, ref)
        : assertApproved(host);
  console.log(
    `Lokale Updateprüfung: ${report.status}; ${report.checks?.length ?? 0} Verhaltenstests. Berichte: ${stateDir(host)}`,
  );
} catch (error) {
  console.error(`UPDATEPRÜFUNG ANGEHALTEN: ${error.message}`);
  process.exitCode = 1;
}
