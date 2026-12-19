import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import net from "node:net";
import { randomBytes } from "node:crypto";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { createRequire } from "node:module";
import {
  addonDir,
  baseline,
  enabledAddonDirs,
  snapshot,
  stateDir,
  writeReport,
  requiredChecks,
} from "./policy.mjs";

const exec = promisify(execFile);
async function run(program, args, { cwd, env, timeout = 90000 } = {}) {
  return exec(program, args, {
    cwd,
    env,
    timeout,
    maxBuffer: 20 * 1024 * 1024,
  });
}
async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) =>
    server.once("error", reject).listen(0, "127.0.0.1", resolve),
  );
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}
function browserPath(host) {
  if (
    process.env.RACEHUBOS_TEST_BROWSER &&
    fs.existsSync(process.env.RACEHUBOS_TEST_BROWSER)
  )
    return process.env.RACEHUBOS_TEST_BROWSER;
  const local = path.resolve(host, "../installation/playwright-browsers");
  if (fs.existsSync(local))
    for (const name of fs.readdirSync(local).sort().reverse()) {
      const file = path.join(
        local,
        name,
        "chrome-headless-shell-linux64/chrome-headless-shell",
      );
      if (fs.existsSync(file)) return file;
    }
  const require = createRequire(path.join(host, "package.json"));
  const file = require("playwright").chromium.executablePath();
  if (fs.existsSync(file)) return file;
  throw new Error(
    "Chromium für die Updateprüfung fehlt. RACEHUBOS_TEST_BROWSER auf den installierten Chromium-Pfad setzen. Es wird nichts automatisch heruntergeladen.",
  );
}
function fixtureDatabase(file, sql, host) {
  const Database = createRequire(path.join(host, "package.json"))(
    "better-sqlite3",
  );
  const db = new Database(file);
  try {
    for (const migration of sql) db.exec(migration);
    const now = Date.now();
    const pref = db.prepare(
      "INSERT INTO Preference(key,value,updatedAt) VALUES(?,?,?)",
    );
    for (const [key, value] of [
      ["autoConnect", false],
      ["viewMode:cars", "list"],
      ["columns:cars", {}],
      ["order:cars", []],
    ])
      pref.run(key, JSON.stringify(value), now);
    db.prepare("INSERT INTO Track(id,name,updatedAt) VALUES(?,?,?)").run(
      "test-track",
      "Teststrecke",
      now,
    );
    for (const [id, name] of [
      ["category-gt3", "GT3"],
      ["category-dtm", "DTM"],
    ])
      db.prepare(
        "INSERT OR IGNORE INTO Division(id,name,scope,updatedAt) VALUES(?,?,?,?)",
      ).run(id, name, "car", now);
    const car = db.prepare(
      "INSERT INTO Car(id,brand,model,scale,serial,updatedAt) VALUES(?,?,?,?,?,?)",
    );
    for (let i = 0; i < 61; i++) {
      const id = `regression-${i}`;
      car.run(
        id,
        "A Regression",
        `Test ${String(i).padStart(3, "0")}`,
        i < 60 ? "1:32" : "1:43",
        `REG-${i}`,
        now,
      );
      db.prepare("INSERT INTO CarDivision(carId,divisionId) VALUES(?,?)").run(
        id,
        i % 2 === 0 ? "category-gt3" : "category-dtm",
      );
    }
    car.run(
      "regression-scale-24",
      "B Regression",
      "Test 124",
      "1:24",
      "REG-124",
      now,
    );
    db.prepare(
      "INSERT INTO Car(id,brand,model,scale,deletedAt,updatedAt) VALUES(?,?,?,?,?,?)",
    ).run("regression-deleted", "Deleted Regression", "Test", "1:64", now, now);
  } finally {
    db.close();
  }
}
async function waitForServer(url, child) {
  const end = Date.now() + 25000;
  while (Date.now() < end) {
    if (child.exitCode !== null)
      throw new Error(`Testserver beendet (${child.exitCode})`);
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(1000) });
      if (r.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error("Testserver wurde nicht rechtzeitig erreichbar.");
}
async function stop(child) {
  if (!child || child.exitCode !== null) return;
  const exited = new Promise((resolve) => child.once("exit", resolve));
  child.kill("SIGTERM");
  let timer;
  await Promise.race([
    exited,
    new Promise((resolve) => {
      timer = setTimeout(() => {
        child.kill("SIGKILL");
        resolve();
      }, 3500);
    }),
  ]);
  clearTimeout(timer);
}
export function linkDependencies(host, stage) {
  // npm may install dependencies inside the individual workspaces.
  for (const name of ["backend", "frontend", "shared"]) {
    const local = path.join(host, "packages", name, "node_modules");
    if (fs.existsSync(local)) {
      const target = path.join(stage, "packages", name, "node_modules");
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.symlinkSync(local, target, "junction");
    }
  }
  const modules = path.join(stage, "node_modules");
  fs.mkdirSync(modules, { recursive: true });
  for (const entry of fs.readdirSync(path.join(host, "node_modules"), {
    withFileTypes: true,
  })) {
    if (entry.name === "@racehubos") continue;
    fs.symlinkSync(
      path.join(host, "node_modules", entry.name),
      path.join(modules, entry.name),
      entry.isDirectory() ? "junction" : "file",
    );
  }
  fs.mkdirSync(path.join(modules, "@racehubos"), { recursive: true });
  for (const name of ["backend", "frontend", "shared"])
    fs.symlinkSync(
      path.join(stage, "packages", name),
      path.join(modules, "@racehubos", name),
      "junction",
    );
}

/** Publish only a tested candidate; if approval fails, restore the previous frontend. */
export function publishBuild(candidate, host, finalize) {
  const front = path.join(host, "packages/frontend");
  const next = fs.mkdtempSync(path.join(front, ".guard-dist-next-"));
  const dist = path.join(front, "dist"),
    backup = next + ".previous";
  let movedOld = false,
    movedNew = false;
  try {
    fs.cpSync(candidate, next, { recursive: true });
    if (fs.existsSync(dist)) {
      fs.renameSync(dist, backup);
      movedOld = true;
    }
    fs.renameSync(next, dist);
    movedNew = true;
    const result = finalize();
    fs.rmSync(backup, { recursive: true, force: true });
    return result;
  } catch (error) {
    if (movedNew) fs.rmSync(dist, { recursive: true, force: true });
    if (movedOld) fs.renameSync(backup, dist);
    throw error;
  } finally {
    fs.rmSync(next, { recursive: true, force: true });
  }
}

export async function runRegressions(host) {
  host = fs.realpathSync(host);
  const initial = snapshot(host, { allowMissingBuild: true });
  const chromium = browserPath(host);
  const stamp = new Date().toISOString().replaceAll(":", "-");
  const reportDir = path.join(
    stateDir(host),
    "runs",
    `${stamp}-${process.pid}`,
  );
  fs.mkdirSync(reportDir, { recursive: true });
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), "racehubos-guard-"));
  let server;
  const env = { ...process.env };
  delete env.RACEHUBOS_ADDONS_DIR;
  delete env.DATABASE_URL;
  try {
    for (const name of Object.keys(baseline.files)) {
      const target = path.join(stage, name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(path.join(host, name), target);
    }
    linkDependencies(host, stage);
    fs.mkdirSync(path.join(stage, "addons"), { recursive: true });
    for (const { id, dir } of enabledAddonDirs(host))
      fs.symlinkSync(dir, path.join(stage, "addons", id), "junction");
    const db = path.join(stage, "packages/backend/prisma/guard-test.db");
    const token = randomBytes(24).toString("hex");
    fs.writeFileSync(
      path.join(stage, ".guard-sandbox.json"),
      JSON.stringify({
        root: fs.realpathSync(stage),
        createdAt: Date.now(),
        token,
      }),
      { mode: 0o600 },
    );
    Object.assign(env, {
      DATABASE_URL: `file:${db}`,
      RACEHUBOS_GUARD_SANDBOX_TOKEN: token,
      PORT: String(await freePort()),
    });
    // Exercise the same versioned migrations as the application, on an empty SQLite file.
    const migrations = path.join(stage, "packages/backend/prisma/migrations");
    const sql = fs
      .readdirSync(migrations)
      .sort()
      .filter((name) =>
        fs.existsSync(path.join(migrations, name, "migration.sql")),
      )
      .map((name) =>
        fs.readFileSync(path.join(migrations, name, "migration.sql"), "utf8"),
      );
    sql.push(
      fs.readFileSync(
        path.join(addonDir, "tests/update-guard/addon-schema.sql"),
        "utf8",
      ),
    );
    fixtureDatabase(db, sql, host);
    const front = path.join(stage, "packages/frontend");
    // Build from current sources in the isolated checkout, not from an old host dist.
    const production = await run(
      process.execPath,
      [path.join(host, "node_modules/vite/bin/vite.js"), "build"],
      { cwd: front, env },
    );
    fs.writeFileSync(
      path.join(reportDir, "production-build.log"),
      production.stdout + production.stderr,
    );
    const candidate = path.join(stage, ".tested-production");
    fs.cpSync(path.join(front, "dist"), candidate, { recursive: true });
    fs.copyFileSync(
      path.join(addonDir, "tests/update-guard/harness.html"),
      path.join(front, "local-regressions.html"),
    );
    fs.copyFileSync(
      path.join(addonDir, "tests/update-guard/harness.jsx"),
      path.join(front, "src/local-regressions.jsx"),
    );
    fs.writeFileSync(
      path.join(front, "guard.config.mjs"),
      `import {mergeConfig} from 'vite';import config from './vite.config.js';export default mergeConfig(config,{build:{outDir:'.guard-harness',emptyOutDir:true,rollupOptions:{input:'local-regressions.html'}}});`,
    );
    const build = await run(
      process.execPath,
      [
        path.join(host, "node_modules/vite/bin/vite.js"),
        "build",
        "--config",
        "guard.config.mjs",
      ],
      { cwd: front, env },
    );
    fs.writeFileSync(
      path.join(reportDir, "harness-build.log"),
      build.stdout + build.stderr,
    );
    fs.cpSync(path.join(front, ".guard-harness"), path.join(front, "dist"), {
      recursive: true,
    });
    const log = fs.openSync(path.join(reportDir, "server.log"), "w");
    server = spawn(
      process.execPath,
      ["--import", "./src/addons/preload.js", "src/index.js"],
      {
        cwd: path.join(stage, "packages/backend"),
        env,
        stdio: ["ignore", log, log],
      },
    );
    fs.closeSync(log);
    await waitForServer(`http://127.0.0.1:${env.PORT}/health`, server);
    Object.assign(env, {
      GUARD_HOST: stage,
      GUARD_REQUIRE_HOST: host,
      GUARD_BASE_URL: `http://127.0.0.1:${env.PORT}`,
      GUARD_BROWSER: chromium,
      GUARD_REPORT_DIR: reportDir,
    });
    const browser = await run(
      process.execPath,
      [path.join(addonDir, "tests/update-guard/browser.cjs")],
      { cwd: host, env, timeout: 120000 },
    );
    fs.writeFileSync(
      path.join(reportDir, "browser.log"),
      browser.stdout + browser.stderr,
    );
    const session = await run(
      process.execPath,
      [
        "--import",
        path.join(stage, "packages/backend/src/addons/preload.js"),
        path.join(addonDir, "tests/update-guard/session.mjs"),
      ],
      { cwd: stage, env, timeout: 20000 },
    );
    fs.writeFileSync(
      path.join(reportDir, "session.log"),
      session.stdout + session.stderr,
    );
    const result = JSON.parse(
      fs.readFileSync(path.join(reportDir, "checks.json")),
    );
    result.checks.push("local-session-engine");
    if (
      !requiredChecks.every((name) => result.checks.includes(name)) ||
      result.errors.length
    )
      throw new Error("Verhaltenstests sind unvollständig.");
    const unchanged = snapshot(host, { allowMissingBuild: true });
    if (initial.digest !== unchanged.digest)
      throw new Error(
        "Quellen oder Build wurden während der Prüfung verändert; keine Freigabe erstellt.",
      );
    const approved = publishBuild(candidate, host, () => {
      const released = snapshot(host);
      if (initial.sourceDigest !== released.sourceDigest)
        throw new Error("Quellen während der Freigabe verändert.");
      const approval = {
        schema: 1,
        status: "passed",
        checkedAt: new Date().toISOString(),
        snapshot: released,
        checks: result.checks,
        reportDir,
      };
      writeReport(host, "approved.json", approval);
      return approval;
    });
    try {
      writeReport(host, "latest.json", approved);
    } catch (error) {
      console.warn(
        "Prüffreigabe erstellt; zusätzliches Ergebnisprotokoll konnte nicht geschrieben werden:",
        error.message,
      );
    }
    return approved;
  } catch (error) {
    const report = {
      schema: 1,
      status: "failed",
      checkedAt: new Date().toISOString(),
      message: error.message,
      reportDir,
    };
    fs.writeFileSync(
      path.join(reportDir, "failure.log"),
      [error.stack, error.stdout, error.stderr].filter(Boolean).join("\n"),
    );
    writeReport(host, "latest.json", report);
    throw new Error(
      `Lokale Updateprüfung fehlgeschlagen: ${error.message}. Details: ${reportDir}`,
      { cause: error },
    );
  } finally {
    await stop(server);
    fs.rmSync(stage, { recursive: true, force: true });
  }
}
