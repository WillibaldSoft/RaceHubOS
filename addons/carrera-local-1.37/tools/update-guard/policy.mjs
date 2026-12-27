import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash, timingSafeEqual } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const addonDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
export const baseline = JSON.parse(
  fs.readFileSync(path.join(addonDir, "core-1.37.0.sha256.json")),
);
export const requiredChecks = [
  "cars-scale-options",
  "digital-voltage-confirmation",
  "startup-voltage-confirmation",
  "cars-scale-filter",
  "cars-category-filter",
  "cars-clear-filter",
  "cars-multiselect",
  "cars-pagination-sort",
  "cars-deleted-filter",
  "session-start-block",
  "session-reset",
  "session-reset-confirm",
  "session-connect-picker",
  "lap-analysis",
  "planner-bridge",
  "local-settings",
  "assignment-previews",
  "driver-decimals",
  "stale-responses",
  "addons-loaded",
  "local-session-engine",
];
export const requiredAddons = ["carrera-local", "cu-firmware"];
export const sha256 = (value) =>
  createHash("sha256").update(value).digest("hex");
export const protectedCore = (name) =>
  name.startsWith("packages/") ||
  name.startsWith("scripts/") ||
  ["package.json", "package-lock.json", "eslint.config.mjs"].includes(name);
export const stateDir = (host) =>
  path.join(host, "addons/.data/carrera-local/update-checks");
export const certificateFile = (host) =>
  path.join(stateDir(host), "approved.json");
const json = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

export function coreFindings(host, policy = baseline) {
  const findings = [];
  let version;
  try {
    version = json(path.join(host, "package.json")).version;
  } catch {
    findings.push("package.json fehlt oder ist ungültig");
  }
  if (version !== policy.version)
    findings.push(
      `Kernversion ${version ?? "?"} ist noch nicht für die lokalen Erweiterungen geprüft (freigegeben: ${policy.version}).`,
    );
  for (const [name, hash] of Object.entries(policy.files)) {
    if (!protectedCore(name)) continue;
    const file = path.join(host, name);
    if (!fs.existsSync(file) || sha256(fs.readFileSync(file)) !== hash)
      findings.push(`Geänderte/fehlende Kernabhängigkeit: ${name}`);
  }
  for (const dir of [
    "packages/frontend/src",
    "packages/backend/src",
    "packages/shared/src",
    "packages/backend/scripts",
    "packages/frontend/vite",
    "scripts",
  ]) {
    if (!fs.existsSync(path.join(host, dir))) continue;
    for (const file of filesBelow(path.join(host, dir)))
      if (!Object.hasOwn(policy.files, `${dir}/${file}`))
        findings.push(`Neue, ungeprüfte Kernabhängigkeit: ${dir}/${file}`);
  }
  return findings;
}
export function enabledAddonDirs(host) {
  const state = fs.existsSync(path.join(host, "addons/.data/state.json"))
    ? json(path.join(host, "addons/.data/state.json"))
    : {};
  const ids = [...requiredAddons];
  for (const entry of fs.readdirSync(path.join(host, "addons"))) {
    if (ids.includes(entry) || entry.startsWith(".") || state.disabled?.[entry])
      continue;
    if (fs.existsSync(path.join(host, "addons", entry, "racehubos-addon.json")))
      ids.push(entry);
  }
  return ids.map((id) => {
    const dir = path.join(host, "addons", id);
    if (state.disabled?.[id])
      throw new Error(`Erforderliches Add-on ist deaktiviert: ${id}`);
    const manifest = json(path.join(dir, "racehubos-addon.json"));
    if (manifest.id !== id) throw new Error(`Falsches Add-on unter ${dir}`);
    return { id, dir: fs.realpathSync(dir) };
  });
}
function filesBelow(root, prefix = "") {
  return fs
    .readdirSync(path.join(root, prefix), { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name, "en"))
    .flatMap((entry) => {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (["node_modules", ".git", ".data", "generated"].includes(entry.name))
        return [];
      if (entry.isSymbolicLink())
        throw new Error(`Ungeprüfte Dateiverknüpfung: ${root}/${rel}`);
      return entry.isDirectory()
        ? filesBelow(root, rel)
        : entry.isFile()
          ? [rel]
          : [];
    });
}
export function snapshot(host, { allowMissingBuild = false } = {}) {
  const findings = coreFindings(host);
  if (findings.length) throw new Error(findings.join("\n"));
  const entries = [];
  for (const name of Object.keys(baseline.files).filter(protectedCore).sort())
    entries.push([
      `core/${name}`,
      sha256(fs.readFileSync(path.join(host, name))),
    ]);
  for (const { id, dir } of enabledAddonDirs(host)) {
    for (const name of filesBelow(dir).filter(
      (name) => !/^(README|docs\/|LICENSE|\.gitattributes)/.test(name),
    ))
      entries.push([
        `addon/${id}/${name}`,
        sha256(fs.readFileSync(path.join(dir, name))),
      ]);
    const generated = path.join(dir, "generated/client/schema.prisma");
    if (fs.existsSync(generated))
      entries.push([
        `addon/${id}/generated-schema`,
        sha256(fs.readFileSync(generated)),
      ]);
  }
  const sourceDigest = sha256(JSON.stringify(entries));
  const dist = path.join(host, "packages/frontend/dist");
  if (!allowMissingBuild && !fs.existsSync(path.join(dist, "index.html")))
    throw new Error(
      "Produktionsbuild fehlt. Erst tools/install.mjs <Host> --build ausführen.",
    );
  for (const name of fs.existsSync(dist) ? filesBelow(dist) : [])
    entries.push([
      `build/${name}`,
      sha256(fs.readFileSync(path.join(dist, name))),
    ]);
  return {
    digest: sha256(JSON.stringify(entries)),
    files: entries.length,
    version: baseline.version,
    sourceDigest,
  };
}
export function writeReport(host, name, data) {
  const dir = stateDir(host);
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, name);
  const tmp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(tmp, target);
  return target;
}
export function validateApproval(approved, current) {
  if (
    approved.schema !== 1 ||
    approved.status !== "passed" ||
    !Array.isArray(approved.checks) ||
    !requiredChecks.every((name) => approved.checks.includes(name)) ||
    current.digest !== approved.snapshot?.digest
  ) {
    throw new Error(
      "Lokale Updateprüfung fehlt oder ist veraltet: Quellcode, Add-ons oder Build wurden seit der erfolgreichen Prüfung verändert. Bitte tools/check-update.mjs <Host> --test ausführen.",
    );
  }
  return approved;
}
export function assertApproved(host) {
  let approved;
  try {
    approved = json(certificateFile(host));
  } catch {
    throw new Error(
      "Keine gültige lokale Prüffreigabe. Bitte tools/check-update.mjs <Host> --test ausführen.",
    );
  }
  return validateApproval(approved, snapshot(host));
}
// A runner-created, temporary checkout with its own database; never a bypass for a race-PC database.
export function isTestSandbox(host) {
  try {
    const root = fs.realpathSync(host);
    if (
      !root.startsWith(
        path.join(fs.realpathSync(os.tmpdir()), "racehubos-guard-"),
      )
    )
      return false;
    const marker = json(path.join(root, ".guard-sandbox.json"));
    const token = process.env.RACEHUBOS_GUARD_SANDBOX_TOKEN || "";
    if (
      !token ||
      marker.token.length !== token.length ||
      !timingSafeEqual(Buffer.from(marker.token), Buffer.from(token))
    )
      return false;
    if (
      marker.root !== root ||
      Date.now() - marker.createdAt > 3600000 ||
      Date.now() < marker.createdAt
    )
      return false;
    return (
      process.env.DATABASE_URL ===
      `file:${path.join(root, "packages/backend/prisma/guard-test.db")}`
    );
  } catch {
    return false;
  }
}
export function assertStartup(host) {
  if (isTestSandbox(host)) return;
  try {
    assertApproved(host);
  } catch (error) {
    throw new Error(
      `RaceHubOS-Start angehalten, damit lokale Funktionen nicht unbemerkt fehlen: ${error.message}`,
    );
  }
}
export function inspectTarget(host, ref = "FETCH_HEAD", policy = baseline) {
  if (!/^[A-Za-z0-9_./-]+$/.test(ref) || ref.startsWith("-"))
    throw new Error("Ungültiger Git-Verweis");
  const git = (args) =>
    execFileSync("git", ["-C", host, ...args], {
      encoding: "utf8",
      maxBuffer: 8 * 1024 * 1024,
    });
  const commit = git(["rev-parse", "--verify", `${ref}^{commit}`]).trim();
  if (!/^[a-f0-9]{40,64}$/.test(commit))
    throw new Error("Ungültiger Zielcommit");
  const targetVersion = JSON.parse(
    git(["show", `${commit}:package.json`]),
  ).version;
  const blockers = coreFindings(host, policy);
  if (targetVersion !== policy.version)
    blockers.push(
      `Zielversion ${targetVersion} ist noch nicht geprüft; unterstützt wird ${policy.version}.`,
    );
  const tree = new Map(
    git(["ls-tree", "-r", commit])
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [meta, name] = line.split("\t");
        return [name, meta.split(" ")[2]];
      }),
  );
  const runtimeNames = new Set(
    [...Object.keys(policy.files), ...tree.keys()].filter(protectedCore),
  );
  const changed = [];
  for (const name of runtimeNames) {
    const file = path.join(host, name);
    const blob = fs.existsSync(file)
      ? (() => {
          const bytes = fs.readFileSync(file);
          return createHash("sha1")
            .update(`blob ${bytes.length}\0`)
            .update(bytes)
            .digest("hex");
        })()
      : null;
    if (
      !Object.hasOwn(policy.files, name) ||
      !tree.has(name) ||
      tree.get(name) !== blob
    )
      changed.push(name);
  }
  if (changed.length)
    blockers.push(
      `Vor dem Update abzugleichende Kernabhängigkeiten: ${changed.join(", ")}`,
    );
  return {
    schema: 1,
    checkedAt: new Date().toISOString(),
    status: blockers.length ? "blocked" : "compatible",
    commit,
    targetVersion,
    changedCoreFiles: changed,
    blockers,
  };
}
export function requireCompatibleTarget(host, ref = "FETCH_HEAD") {
  const report = inspectTarget(host, ref);
  const file = writeReport(host, "latest-target.json", report);
  if (report.blockers.length)
    throw new Error(
      `Update vor Code-/Datenbankänderungen angehalten. ${report.blockers.join(" ")} Bericht: ${file}`,
    );
  return report;
}
