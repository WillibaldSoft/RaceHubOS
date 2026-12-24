import { publishBuild } from "../tools/update-guard/run.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  sha256,
  coreFindings,
  inspectTarget,
  isTestSandbox,
  validateApproval,
  requiredChecks,
} from "../tools/update-guard/policy.mjs";
import { guardedUpdate } from "../tools/update-guard/update-flow.mjs";

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "guard-policy-test-"));
  const put = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  put("package.json", JSON.stringify({ version: "1.32.0" }));
  put("packages/frontend/src/contract.jsx", "export const startBlocked=true;");
  put("docs/note.md", "text");
  const policy = {
    version: "1.32.0",
    files: Object.fromEntries(
      [
        "package.json",
        "packages/frontend/src/contract.jsx",
        "docs/note.md",
      ].map((name) => [name, sha256(fs.readFileSync(path.join(root, name)))]),
    ),
  };
  const git = (...args) =>
    execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
  git("init", "-q");
  git("add", ".");
  git(
    "-c",
    "user.name=Guard Test",
    "-c",
    "user.email=test@localhost",
    "commit",
    "-qm",
    "baseline",
  );
  return {
    root,
    put,
    policy,
    git,
    close: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}
test("an unchanged target is compatible; runtime drift and new runtime files are blocked", () => {
  const f = fixture();
  try {
    assert.deepEqual(coreFindings(f.root, f.policy), []);
    assert.equal(inspectTarget(f.root, "HEAD", f.policy).status, "compatible");
    f.put(
      "packages/frontend/src/contract.jsx",
      "export const startBlocked=false;",
    );
    assert(
      coreFindings(f.root, f.policy).some((x) => x.includes("contract.jsx")),
    );
    f.git("add", ".");
    f.git(
      "-c",
      "user.name=Guard Test",
      "-c",
      "user.email=test@localhost",
      "commit",
      "-qm",
      "regression",
    );
    const bad = f.git("rev-parse", "HEAD");
    f.git("checkout", "-q", "HEAD~1");
    assert(
      inspectTarget(f.root, bad, f.policy).changedCoreFiles.includes(
        "packages/frontend/src/contract.jsx",
      ),
    );
    f.put("packages/frontend/src/new-hook.js", "export default false");
    f.git("add", ".");
    f.git(
      "-c",
      "user.name=Guard Test",
      "-c",
      "user.email=test@localhost",
      "commit",
      "-qm",
      "new runtime",
    );
    const added = f.git("rev-parse", "HEAD");
    f.git("checkout", "-q", "HEAD~1");
    assert(
      inspectTarget(f.root, added, f.policy).changedCoreFiles.includes(
        "packages/frontend/src/new-hook.js",
      ),
    );
  } finally {
    f.close();
  }
});
test("documentation-only changes do not mask runtime changes; unknown version is blocked", () => {
  const f = fixture();
  try {
    f.put("docs/note.md", "new docs");
    f.git("add", ".");
    f.git(
      "-c",
      "user.name=Guard Test",
      "-c",
      "user.email=test@localhost",
      "commit",
      "-qm",
      "docs",
    );
    assert.equal(inspectTarget(f.root, "HEAD", f.policy).status, "compatible");
    f.put("package.json", JSON.stringify({ version: "1.33.0" }));
    f.git("add", ".");
    f.git(
      "-c",
      "user.name=Guard Test",
      "-c",
      "user.email=test@localhost",
      "commit",
      "-qm",
      "new version",
    );
    const target = f.git("rev-parse", "HEAD");
    f.git("checkout", "-q", "HEAD~1");
    assert(
      inspectTarget(f.root, target, f.policy).blockers.some((x) =>
        x.includes("1.33.0"),
      ),
    );
    assert.throws(
      () => inspectTarget(f.root, "--help", f.policy),
      /Ungültiger/,
    );
  } finally {
    f.close();
  }
});
const coreUpdate = async ({ run, build, rootDir }) => {
  await run("git fetch origin main");
  await run("git checkout -- .");
  await run("git pull origin main --ff-only");
  await build(rootDir);
  await run("MIGRATION");
  return "done";
};
function flowGuards(overrides = {}) {
  return {
    approve() {},
    compatible() {
      return { commit: "a".repeat(40) };
    },
    regressions: async () => {},
    report() {},
    ...overrides,
  };
}
test("a blocked target cannot reach checkout, build or migration", async () => {
  const commands = [];
  await assert.rejects(
    () =>
      guardedUpdate(
        coreUpdate,
        {
          rootDir: "/test",
          run: async (cmd) => {
            commands.push(cmd);
            return { stdout: "" };
          },
        },
        flowGuards({
          compatible() {
            throw Error("Startsperre ungeprüft");
          },
        }),
      ),
    /Startsperre/,
  );
  assert.deepEqual(commands, ["git fetch origin main"]);
});
test("a failing behavior test cannot reach database migration", async () => {
  const commands = [];
  await assert.rejects(
    () =>
      guardedUpdate(
        coreUpdate,
        {
          rootDir: "/test",
          run: async (cmd) => {
            commands.push(cmd);
            return { stdout: "" };
          },
        },
        flowGuards({
          regressions: async () => {
            throw Error("Maßstabsfilter fehlt");
          },
        }),
      ),
    /Maßstabsfilter/,
  );
  assert(!commands.includes("MIGRATION"));
  assert(commands.includes("git merge --ff-only " + "a".repeat(40)));
});
test("silent add-on disabling is rejected and never migrated", async () => {
  const commands = [];
  await assert.rejects(
    () =>
      guardedUpdate(
        coreUpdate,
        {
          rootDir: "/test",
          run: async (cmd) => {
            commands.push(cmd);
            return { stdout: "" };
          },
          build: async () => ({ disabled: ["carrera-local"] }),
        },
        flowGuards(),
      ),
    /deaktiviert/,
  );
  assert(!commands.includes("MIGRATION"));
});
test("the verified target is pinned and all behavior tests run before migration", async () => {
  const calls = [];
  assert.equal(
    await guardedUpdate(
      coreUpdate,
      {
        rootDir: "/test",
        run: async (cmd) => {
          calls.push(cmd);
          return { stdout: "" };
        },
      },
      flowGuards({
        regressions: async () => {
          calls.push("REGRESSIONS");
        },
      }),
    ),
    "done",
  );
  assert(calls.indexOf("REGRESSIONS") < calls.indexOf("MIGRATION"));
  assert(!calls.some((x) => x.startsWith("git pull")));
});
test("a changed FETCH_HEAD after preflight cannot reach code changes", async () => {
  const commands = [];
  let n = 0;
  await assert.rejects(
    () =>
      guardedUpdate(
        coreUpdate,
        {
          rootDir: "/test",
          run: async (cmd) => {
            commands.push(cmd);
            return { stdout: "" };
          },
        },
        flowGuards({
          compatible() {
            return { commit: (n++ ? "b" : "a").repeat(40) };
          },
        }),
      ),
    /Ziel.*verändert/,
  );
  assert.deepEqual(commands, ["git fetch origin main"]);
});
test("normal application directories never qualify as a test bypass", () => {
  assert.equal(isTestSandbox(process.cwd()), false);
  assert.equal(isTestSandbox("/tmp/not-a-guard-sandbox"), false);
});

test("stale or incomplete behavior approvals are rejected even when marked passed", () => {
  const approved = {
    schema: 1,
    status: "passed",
    checks: requiredChecks,
    snapshot: { digest: "current" },
  };
  assert.equal(validateApproval(approved, { digest: "current" }), approved);
  assert.throws(
    () => validateApproval(approved, { digest: "changed-build-or-addon" }),
    /veraltet/,
  );
  assert.throws(
    () =>
      validateApproval(
        {
          ...approved,
          checks: requiredChecks.filter((x) => x !== "session-start-block"),
        },
        { digest: "current" },
      ),
    /veraltet/,
  );
  assert.throws(
    () =>
      validateApproval(
        { ...approved, status: "failed" },
        { digest: "current" },
      ),
    /veraltet/,
  );
});

test("a candidate cannot replace the previous build when its approval fails", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "guard-build-test-"));
  try {
    const host = path.join(root, "host"),
      dist = path.join(host, "packages/frontend/dist"),
      candidate = path.join(root, "candidate");
    fs.mkdirSync(dist, { recursive: true });
    fs.mkdirSync(candidate);
    fs.writeFileSync(path.join(dist, "index.html"), "previous");
    fs.writeFileSync(path.join(candidate, "index.html"), "candidate");
    assert.throws(
      () =>
        publishBuild(candidate, host, () => {
          throw Error("approval failed");
        }),
      /approval failed/,
    );
    assert.equal(
      fs.readFileSync(path.join(dist, "index.html"), "utf8"),
      "previous",
    );
    assert.equal(
      publishBuild(candidate, host, () => "approved"),
      "approved",
    );
    assert.equal(
      fs.readFileSync(path.join(dist, "index.html"), "utf8"),
      "candidate",
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
