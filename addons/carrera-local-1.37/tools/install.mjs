import { runRegressions } from "./update-guard/run.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";

const addon = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [hostArg, mode = "--verify"] = process.argv.slice(2);
if (!hostArg || !["--verify", "--link", "--build"].includes(mode)) {
  throw new Error(
    "Usage: node tools/install.mjs <RaceHubOS-1.37 folder> [--verify|--link|--build]",
  );
}
const host = fs.realpathSync(hostArg);
const baseline = JSON.parse(
  fs.readFileSync(path.join(addon, "core-1.37.0.sha256.json")),
);
function verify() {
  const changed = Object.entries(baseline.files)
    .filter(([name, expected]) => {
      const file = path.join(host, name);
      return (
        !fs.existsSync(file) ||
        createHash("sha256").update(fs.readFileSync(file)).digest("hex") !==
          expected
      );
    })
    .map(([name]) => name);
  if (changed.length)
    throw new Error(
      `Core differs from the verified 1.37.0 baseline:\n${changed.join("\n")}`,
    );
  console.log(
    `Core integrity OK: ${Object.keys(baseline.files).length} original files unchanged.`,
  );
}
verify();
if (mode !== "--verify") {
  const link = path.join(host, "addons/carrera-local");
  if (fs.existsSync(link)) {
    if (fs.realpathSync(link) !== fs.realpathSync(addon))
      throw new Error(`Another add-on already exists at ${link}`);
  } else
    fs.symlinkSync(
      addon,
      link,
      process.platform === "win32" ? "junction" : "dir",
    );
  console.log(`Add-on linked: ${link}`);
}
if (mode === "--build") {
  // The core's Prisma client is never replaced. Generate this add-on's own client.
  const cli = path.join(addon, "node_modules/prisma/build/index.js");
  if (!fs.existsSync(cli))
    throw new Error("Run npm ci inside the add-on folder first.");
  for (const [program, args, cwd] of [
    [process.execPath, [cli, "generate"], addon],
  ]) {
    const result = spawnSync(program, args, {
      cwd,
      stdio: "inherit",
      shell: process.platform === "win32",
    });
    if (result.status !== 0)
      throw new Error(
        `Build failed: ${program} (${result.error?.message || result.status})`,
      );
  }
  verify();
  await runRegressions(host);
}
