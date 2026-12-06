const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const repoRoot = path.resolve(__dirname, "..");
const releaseSyncPath = path.join(repoRoot, "scripts", "release-sync.cjs");

const PUBLISHABLE_DIRS = ["assets", "metadata", "src", "tests"];
const NESTED_REPO_ONLY_NAMES = new Set([
  "AGENTS.md",
  "AGENTS.override.md",
  "AGENTS.MD",
  "CLAUDE.md",
  "CLAUDE.MD",
  "REVIEW.md",
]);

function isValidIsoDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function walkFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (fs.lstatSync(full).isDirectory()) walkFiles(full, out);
    else out.push(full);
  }
  return out;
}

test("package.json commands and tools map to existing source entrypoints", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
  for (const command of pkg.commands) {
    const exists = [".ts", ".tsx"].some((ext) => fs.existsSync(path.join(repoRoot, "src", `${command.name}${ext}`)));
    assert.ok(exists, `Missing command entrypoint for ${command.name}`);
  }
  for (const tool of pkg.tools) {
    const exists = [".ts", ".tsx"].some((ext) =>
      fs.existsSync(path.join(repoRoot, "src", "tools", `${tool.name}${ext}`)),
    );
    assert.ok(exists, `Missing tool entrypoint for ${tool.name}`);
  }
});

test("CHANGELOG.md headings use valid calendar ISO dates or Raycast PR_MERGE_DATE", () => {
  const lines = fs.readFileSync(path.join(repoRoot, "CHANGELOG.md"), "utf8").split(/\r?\n/);
  assert.equal(lines[0], "# Tuple Changelog");
  const headings = lines.filter((line) => line.startsWith("## "));
  assert.ok(headings.length > 0);
  for (const heading of headings) {
    const match = /^## \[.+?\] - (.+)$/.exec(heading);
    assert.ok(match, `Invalid heading: ${heading}`);
    assert.ok(match[1] === "{PR_MERGE_DATE}" || isValidIsoDate(match[1]), `Invalid release date: ${match[1]}`);
  }
});

test("publishable extension directories contain no nested repository-only instruction files", () => {
  const leaked = [];
  for (const dir of PUBLISHABLE_DIRS) {
    for (const file of walkFiles(path.join(repoRoot, dir))) {
      if (NESTED_REPO_ONLY_NAMES.has(path.basename(file))) {
        leaked.push(path.relative(repoRoot, file));
      }
    }
  }
  assert.deepEqual(leaked, []);
});

if (fs.existsSync(releaseSyncPath)) {
  const releaseSync = require(releaseSyncPath);

  function initTempRepo() {
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "tuple-release-sync-"));
    const remote = path.join(scratch, "origin.git");
    const local = path.join(scratch, "local");
    const upstream = path.join(scratch, "upstream");
    execFileSync("git", ["init", "--bare", remote], { stdio: "ignore" });
    execFileSync("git", ["init", "-b", "main", local], { stdio: "ignore" });
    execFileSync("git", ["config", "user.name", "Test"], { cwd: local });
    execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: local });
    execFileSync("git", ["remote", "add", "origin", remote], { cwd: local });

    fs.mkdirSync(path.join(local, "src", "tools"), { recursive: true });
    fs.mkdirSync(path.join(local, ".github"), { recursive: true });
    fs.mkdirSync(path.join(local, "scripts"), { recursive: true });
    fs.writeFileSync(path.join(local, "AGENTS.md"), "# Repo only\n");
    fs.writeFileSync(path.join(local, ".github", "note.txt"), "repo only\n");
    fs.writeFileSync(path.join(local, "scripts", "release-sync.cjs"), "// repo only\n");
    fs.writeFileSync(path.join(local, "README.md"), "# Tuple\n");
    fs.writeFileSync(path.join(local, "CHANGELOG.md"), "# Tuple Changelog\n\n## [Release] - {PR_MERGE_DATE}\n\n- Hi\n");
    fs.writeFileSync(path.join(local, "src", "cmd.ts"), "export default function () {}\n");
    fs.writeFileSync(path.join(local, "src", "tools", "tool.ts"), "export default function () {}\n");
    fs.writeFileSync(
      path.join(local, "package.json"),
      JSON.stringify({
        name: "tuple",
        commands: [{ name: "cmd" }],
        tools: [{ name: "tool" }],
      }),
    );
    execFileSync("git", ["add", "."], { cwd: local });
    execFileSync("git", ["commit", "-m", "initial"], { cwd: local, stdio: "ignore" });
    execFileSync("git", ["push", "-u", "origin", "main"], { cwd: local, stdio: "ignore" });
    return { scratch, local, upstream };
  }

  test("release-sync check rejects unresolved placeholders, invalid calendar dates, unknown files, and nested instruction files", () => {
    const check = releaseSync.checkRepository(repoRoot, { onlyTracked: true });
    assert.equal(check.ok, true, check.errors.join("; "));
    const { scratch, local } = initTempRepo();
    try {
      assert.equal(releaseSync.checkRepository(local).ok, true);

      // Unresolved placeholder rejected when resolved dates are required.
      const strict = releaseSync.checkRepository(local, { requireResolvedDates: true });
      assert.equal(strict.ok, false);
      assert.match(strict.errors[0], /PR_MERGE_DATE/);

      // Invalid calendar date rejected even without requireResolvedDates.
      fs.writeFileSync(path.join(local, "CHANGELOG.md"), "# Tuple Changelog\n\n## [Bad] - 2026-02-30\n\n- Hi\n");
      const badDate = releaseSync.checkRepository(local);
      assert.equal(badDate.ok, false);
      assert.match(badDate.errors[0], /2026-02-30/);
      fs.writeFileSync(path.join(local, "CHANGELOG.md"), "# Tuple Changelog\n\n## [Release] - 2026-12-03\n\n- Hi\n");

      // Unclassified top-level file rejected.
      fs.writeFileSync(path.join(local, "UNEXPECTED.md"), "oops\n");
      const unknown = releaseSync.checkRepository(local);
      assert.equal(unknown.ok, false);
      assert.match(unknown.errors[0], /UNEXPECTED\.md/);
      fs.rmSync(path.join(local, "UNEXPECTED.md"));

      // Nested instruction file inside src/ rejected.
      fs.writeFileSync(path.join(local, "src", "AGENTS.md"), "# nested leak\n");
      const nested = releaseSync.checkRepository(local);
      assert.equal(nested.ok, false);
      assert.match(nested.errors[0], /src\/AGENTS\.md/);
    } finally {
      fs.rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("release-sync stage enforces clean origin/main checkout, exports committed HEAD bytes, and strips repo-only files", () => {
    const { scratch, local, upstream } = initTempRepo();
    try {
      // Dirty working tree is rejected by default.
      fs.writeFileSync(path.join(local, "README.md"), "# Dirty uncommitted\n");
      const dirty = releaseSync.stageToUpstream(local, upstream);
      assert.equal(dirty.ok, false);
      assert.match(dirty.errors[0], /not clean/);

      // Even with --allow-dirty, committed HEAD bytes are staged rather than uncommitted edits.
      const dryRun = releaseSync.stageToUpstream(local, upstream, { allowDirty: true });
      assert.equal(dryRun.ok, true, dryRun.errors.join("; "));
      assert.equal(fs.readFileSync(path.join(upstream, "README.md"), "utf8"), "# Tuple\n");
      execFileSync("git", ["checkout", "--", "README.md"], { cwd: local });

      // Unmerged commit ahead of origin/main is rejected.
      fs.writeFileSync(path.join(local, "README.md"), "# Unmerged\n");
      execFileSync("git", ["commit", "-am", "unmerged"], { cwd: local, stdio: "ignore" });
      const unmerged = releaseSync.stageToUpstream(local, upstream);
      assert.equal(unmerged.ok, false);
      assert.match(unmerged.errors[0], /origin\/main/);
      execFileSync("git", ["push", "origin", "main"], { cwd: local, stdio: "ignore" });

      // Pre-seed top-level and nested leaked repo-only files in upstream target; stage must strip both.
      fs.mkdirSync(path.join(upstream, "src"), { recursive: true });
      fs.writeFileSync(path.join(upstream, "AGENTS.md"), "leaked\n");
      fs.writeFileSync(path.join(upstream, "src", "CLAUDE.md"), "nested leaked\n");
      const staged = releaseSync.stageToUpstream(local, upstream);
      assert.equal(staged.ok, true, staged.errors.join("; "));
      assert.equal(fs.existsSync(path.join(upstream, "AGENTS.md")), false);
      assert.equal(fs.existsSync(path.join(upstream, "src", "CLAUDE.md")), false);
      assert.equal(fs.existsSync(path.join(upstream, ".github")), false);
      assert.equal(fs.existsSync(path.join(upstream, "scripts")), false);
      assert.equal(fs.readFileSync(path.join(upstream, "README.md"), "utf8"), "# Unmerged\n");
    } finally {
      fs.rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("release-sync compare catches top-level and nested repo-only leaks and changelog drift; sync-from-upstream reconciles safely", () => {
    const { scratch, local, upstream } = initTempRepo();
    try {
      const staged = releaseSync.stageToUpstream(local, upstream);
      assert.equal(staged.ok, true);

      // Top-level and nested leak detection.
      fs.writeFileSync(path.join(upstream, "AGENTS.md"), "leak\n");
      fs.writeFileSync(path.join(upstream, "src", "AGENTS.md"), "nested leak\n");
      const leaked = releaseSync.compareWithUpstream(local, upstream);
      assert.equal(leaked.ok, false);
      assert.deepEqual(leaked.leakedRepoOnly, ["AGENTS.md", "src/AGENTS.md"]);
      fs.rmSync(path.join(upstream, "AGENTS.md"));
      fs.rmSync(path.join(upstream, "src", "AGENTS.md"));

      // Upstream resolved changelog date and maintainer fix.
      fs.writeFileSync(path.join(upstream, "CHANGELOG.md"), "# Tuple Changelog\n\n## [Release] - 2026-12-03\n\n- Hi\n");
      fs.writeFileSync(path.join(upstream, "README.md"), "# Tuple Updated Upstream\n");
      const drifted = releaseSync.compareWithUpstream(local, upstream);
      assert.equal(drifted.ok, false);
      assert.equal(drifted.changelogDateDrift, true);
      assert.deepEqual(drifted.modified, ["CHANGELOG.md", "README.md"]);

      // Uncommitted local work blocks sync instead of being deleted or overwritten.
      fs.writeFileSync(path.join(local, "src", "wip.ts"), "// uncommitted\n");
      const dirty = releaseSync.syncFromUpstream(local, upstream, { requireResolvedDates: true });
      assert.equal(dirty.ok, false);
      assert.match(dirty.errors[0], /not clean/);
      assert.equal(fs.readFileSync(path.join(local, "src", "wip.ts"), "utf8"), "// uncommitted\n");
      assert.equal(fs.readFileSync(path.join(local, "README.md"), "utf8"), "# Tuple\n");
      fs.rmSync(path.join(local, "src", "wip.ts"));

      // Sync back without touching local repo-only files.
      const synced = releaseSync.syncFromUpstream(local, upstream, { requireResolvedDates: true });
      assert.equal(synced.ok, true, synced.errors.join("; "));
      assert.equal(fs.readFileSync(path.join(local, "AGENTS.md"), "utf8"), "# Repo only\n");
      assert.equal(fs.readFileSync(path.join(local, ".github", "note.txt"), "utf8"), "repo only\n");
      assert.match(fs.readFileSync(path.join(local, "CHANGELOG.md"), "utf8"), /2026-12-03/);
    } finally {
      fs.rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("release-sync stage and sync-from-upstream replace symlinks and directories at file paths without writing outside", () => {
    const { scratch, local, upstream } = initTempRepo();
    try {
      const outside = path.join(scratch, "outside.txt");
      fs.writeFileSync(outside, "keep me\n");
      fs.mkdirSync(path.join(upstream, "src", "tools", "tool.ts"), { recursive: true });
      fs.writeFileSync(path.join(upstream, "src", "tools", "tool.ts", "index.ts"), "old\n");
      fs.symlinkSync(outside, path.join(upstream, "README.md"));
      const staged = releaseSync.stageToUpstream(local, upstream);
      assert.equal(staged.ok, true, staged.errors.join("; "));
      assert.equal(fs.readFileSync(outside, "utf8"), "keep me\n");
      assert.equal(fs.lstatSync(path.join(upstream, "README.md")).isSymbolicLink(), false);
      assert.equal(fs.readFileSync(path.join(upstream, "README.md"), "utf8"), "# Tuple\n");
      assert.equal(fs.lstatSync(path.join(upstream, "src", "tools", "tool.ts")).isFile(), true);

      fs.rmSync(path.join(local, "src", "tools"), { recursive: true });
      fs.mkdirSync(path.join(local, "src", "tools", "tool.ts"), { recursive: true });
      fs.writeFileSync(path.join(local, "src", "tools", "tool.ts", "index.ts"), "nested\n");
      fs.rmSync(path.join(local, "README.md"));
      fs.symlinkSync(outside, path.join(local, "README.md"));
      execFileSync("git", ["add", "-A"], { cwd: local });
      execFileSync("git", ["commit", "-qm", "dir at file path"], { cwd: local });
      const synced = releaseSync.syncFromUpstream(local, upstream);
      assert.equal(synced.ok, true, synced.errors.join("; "));
      assert.equal(fs.readFileSync(outside, "utf8"), "keep me\n");
      assert.equal(fs.readFileSync(path.join(local, "README.md"), "utf8"), "# Tuple\n");
      assert.equal(fs.lstatSync(path.join(local, "src", "tools", "tool.ts")).isFile(), true);
    } finally {
      fs.rmSync(scratch, { recursive: true, force: true });
    }
  });

  test("release-sync stage and sync-from-upstream refuse overlapping source/destination paths without mutating files", () => {
    const { scratch, local } = initTempRepo();
    try {
      for (const badDest of [local, path.join(local, "nested-out"), path.dirname(local)]) {
        const res = releaseSync.stageToUpstream(local, badDest);
        assert.equal(res.ok, false);
        assert.match(res.errors[0], /overlap/i);
      }
      const badSync = releaseSync.syncFromUpstream(local, local);
      assert.equal(badSync.ok, false);
      assert.match(badSync.errors[0], /overlap/i);

      assert.equal(fs.readFileSync(path.join(local, "AGENTS.md"), "utf8"), "# Repo only\n");
      assert.equal(fs.readFileSync(path.join(local, "scripts", "release-sync.cjs"), "utf8"), "// repo only\n");
      assert.equal(fs.readFileSync(path.join(local, ".github", "note.txt"), "utf8"), "repo only\n");
      assert.equal(fs.existsSync(path.join(local, "nested-out")), false);
    } finally {
      fs.rmSync(scratch, { recursive: true, force: true });
    }
  });
}
