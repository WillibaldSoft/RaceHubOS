import { exec } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import fs from "node:fs";
import {
  assertApproved,
  requireCompatibleTarget,
  writeReport,
} from "./policy.mjs";
import { runRegressions } from "./run.mjs";
const execAsync = promisify(exec);

/** Keeps the core updater, but checks the fetched commit before its first checkout, and tests before migration. */
export function guardedUpdate(baseUpdate, options, guards = {}) {
  const approve = guards.approve ?? assertApproved,
    compatible = guards.compatible ?? requireCompatibleTarget,
    regressions = guards.regressions ?? runRegressions,
    report = guards.report ?? writeReport;
  const {
    rootDir,
    emit = () => {},
    run = execAsync,
    build: requestedBuild,
  } = options;
  approve(rootDir);
  let approvedCommit;
  const guardedRun = async (command, settings) => {
    if (
      command === "git checkout -- ." ||
      command.startsWith("git pull ") ||
      command.startsWith("git reset --hard")
    ) {
      if (!approvedCommit)
        throw new Error(
          "Updateprüfung wurde vor der Codeänderung nicht ausgeführt.",
        );
      // Check FETCH_HEAD again immediately before each mutation: the remote target must stay the one checked.
      const checked = compatible(rootDir, "FETCH_HEAD");
      if (checked.commit !== approvedCommit)
        throw new Error(
          "Git-Ziel während der Updateprüfung verändert; Update angehalten.",
        );
      // Pull performs another fetch; merge the already checked commit instead.
      if (command === "git pull origin main --ff-only")
        return run(`git merge --ff-only ${approvedCommit}`, settings);
      if (command === "git reset --hard FETCH_HEAD")
        return run(`git reset --hard ${approvedCommit}`, settings);
    }
    const result = await run(command, settings);
    if (command === "git fetch origin main") {
      const target = compatible(rootDir, "FETCH_HEAD");
      approvedCommit = target.commit;
      emit(2, "Lokale Erweiterungen: Zielcommit geprüft.");
    }
    return result;
  };
  const guardedBuild = async (root) => {
    emit(
      4,
      "Produktionsbuild und lokale Funktionsprüfung in isolierter Testinstallation …",
    );
    let result;
    if (requestedBuild) result = await requestedBuild(root);
    else result = { disabled: [] };
    if (!result || !Array.isArray(result.disabled) || result.disabled.length)
      throw new Error(
        `Update angehalten: Add-ons wurden deaktiviert (${result?.disabled?.join(", ") || "unbekannt"}).`,
      );
    // Unlike the core fallback, a local add-on build failure never silently removes its functions.
    await regressions(root);
    return result;
  };
  return Promise.resolve()
    .then(() =>
      baseUpdate({ ...options, run: guardedRun, build: guardedBuild }),
    )
    .catch((error) => {
      report(rootDir, "latest-update-error.json", {
        status: "blocked",
        checkedAt: new Date().toISOString(),
        message: error.message,
      });
      emit(0, `Lokale Updateprüfung: ${error.message}`, "error");
      throw error;
    });
}
