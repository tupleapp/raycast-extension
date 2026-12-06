#!/usr/bin/env node
"use strict";

const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const UPSTREAM_REPO = "raycast/extensions";
const UPSTREAM_SUBPATH = "extensions/tuple";

const PUBLISHABLE_ENTRIES = Object.freeze([
  ".gitignore",
  ".prettierrc",
  "CHANGELOG.md",
  "README.md",
  "assets",
  "eslint.config.js",
  "metadata",
  "package-lock.json",
  "package.json",
  "src",
  "tests",
  "tsconfig.json",
]);

const REPO_ONLY_ENTRIES = Object.freeze([
  ".agents",
  ".claude",
  ".cursor",
  ".github",
  ".inspect",
  "AGENTS.md",
  "AGENTS.override.md",
  "CLAUDE.md",
  "REVIEW.md",
  "scripts",
]);

const NESTED_REPO_ONLY_NAMES = new Set([
  "AGENTS.md",
  "AGENTS.override.md",
  "AGENTS.MD",
  "CLAUDE.md",
  "CLAUDE.MD",
  "REVIEW.md",
]);

const GENERATED_IGNORED_ENTRIES = Object.freeze([".DS_Store", ".git", "dist", "node_modules", "raycast-env.d.ts"]);

const PUBLISHABLE_SET = new Set(PUBLISHABLE_ENTRIES);
const REPO_ONLY_SET = new Set(REPO_ONLY_ENTRIES);
const IGNORED_SET = new Set(GENERATED_IGNORED_ENTRIES);

const CHANGELOG_HEADING_RE = /^## \[(.+?)\] - (.+)$/;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function toPosix(relPath) {
  return relPath.split(path.sep).join("/");
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function sha256Manifest(fileHashes) {
  const hash = crypto.createHash("sha256");
  for (const relPath of Object.keys(fileHashes).sort()) {
    hash.update(`${relPath}\0${fileHashes[relPath]}\n`);
  }
  return hash.digest("hex");
}

function runGit(rootDir, args) {
  return execFileSync("git", args, { cwd: rootDir, encoding: "utf8" }).trim();
}

function classifyTopLevelEntries(rootDir, entries) {
  const names = entries ?? fs.readdirSync(rootDir);
  const result = { publishable: [], repoOnly: [], ignored: [], unknown: [] };
  for (const name of [...names].sort()) {
    if (IGNORED_SET.has(name)) {
      result.ignored.push(name);
    } else if (PUBLISHABLE_SET.has(name)) {
      result.publishable.push(name);
    } else if (REPO_ONLY_SET.has(name)) {
      result.repoOnly.push(name);
    } else {
      result.unknown.push(name);
    }
  }
  return result;
}

function isValidIsoDate(value) {
  const match = ISO_DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function validateChangelog(rootDir, { requireResolvedDates = false } = {}) {
  const changelogPath = path.join(rootDir, "CHANGELOG.md");
  const errors = [];
  if (!fs.existsSync(changelogPath)) {
    return { ok: false, errors: ["CHANGELOG.md is missing."], entries: [], unresolvedCount: 0 };
  }
  const lines = fs.readFileSync(changelogPath, "utf8").split(/\r?\n/);
  if (lines[0] !== "# Tuple Changelog") {
    errors.push(`CHANGELOG.md must start with "# Tuple Changelog" (got ${JSON.stringify(lines[0] ?? "")}).`);
  }
  const entries = [];
  let unresolvedCount = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.startsWith("## ")) continue;
    const match = CHANGELOG_HEADING_RE.exec(line);
    if (!match) {
      errors.push(`CHANGELOG.md:${i + 1} invalid release heading: ${line}`);
      continue;
    }
    const [, title, dateToken] = match;
    if (dateToken === "{PR_MERGE_DATE}") {
      unresolvedCount++;
      entries.push({ line: i + 1, title, date: dateToken, resolved: false });
      if (requireResolvedDates) {
        errors.push(`CHANGELOG.md:${i + 1} contains unresolved {PR_MERGE_DATE} placeholder.`);
      }
    } else if (isValidIsoDate(dateToken)) {
      entries.push({ line: i + 1, title, date: dateToken, resolved: true });
    } else {
      errors.push(`CHANGELOG.md:${i + 1} invalid release date token: ${dateToken}`);
    }
  }
  if (entries.length === 0) {
    errors.push("CHANGELOG.md contains no release headings.");
  }
  return { ok: errors.length === 0, errors, entries, unresolvedCount };
}

function findEntrypoint(rootDir, baseRelPath) {
  for (const ext of [".ts", ".tsx"]) {
    const candidate = `${baseRelPath}${ext}`;
    if (fs.existsSync(path.join(rootDir, candidate))) return candidate;
  }
  return null;
}

function validatePackageManifest(rootDir) {
  const pkgPath = path.join(rootDir, "package.json");
  const errors = [];
  if (!fs.existsSync(pkgPath)) {
    return { ok: false, errors: ["package.json is missing."], commandCount: 0, toolCount: 0 };
  }
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  const commands = Array.isArray(pkg.commands) ? pkg.commands : [];
  const tools = Array.isArray(pkg.tools) ? pkg.tools : [];

  for (const command of commands) {
    if (!command?.name || !findEntrypoint(rootDir, path.join("src", command.name))) {
      errors.push(`Missing command entrypoint for package.json command "${command?.name ?? ""}" in src/.`);
    }
  }
  for (const tool of tools) {
    if (!tool?.name || !findEntrypoint(rootDir, path.join("src", "tools", tool.name))) {
      errors.push(`Missing tool entrypoint for package.json tool "${tool?.name ?? ""}" in src/tools/.`);
    }
  }
  return { ok: errors.length === 0, errors, commandCount: commands.length, toolCount: tools.length };
}

function findNestedRepoOnlyFiles(relPaths) {
  return relPaths.filter((relPath) => {
    const parts = relPath.split("/");
    return parts.length > 1 && parts.some((part) => NESTED_REPO_ONLY_NAMES.has(part));
  });
}

function walkRelativeFiles(rootDir, relStart, out) {
  const absPath = path.join(rootDir, relStart);
  const stat = fs.lstatSync(absPath);
  if (stat.isDirectory()) {
    for (const child of fs.readdirSync(absPath).sort()) {
      if (IGNORED_SET.has(child)) continue;
      walkRelativeFiles(rootDir, path.join(relStart, child), out);
    }
  } else {
    out.push(toPosix(relStart));
  }
}

function collectPublishableFiles(rootDir, { onlyTracked = false } = {}) {
  if (onlyTracked) {
    const raw = execFileSync("git", ["ls-files", "-z"], { cwd: rootDir, encoding: "utf8" });
    return raw
      .split("\0")
      .filter(Boolean)
      .filter((relPath) => {
        const top = relPath.split("/")[0];
        return PUBLISHABLE_SET.has(top);
      })
      .sort();
  }
  const files = [];
  for (const entry of PUBLISHABLE_ENTRIES) {
    const full = path.join(rootDir, entry);
    if (fs.existsSync(full)) {
      walkRelativeFiles(rootDir, entry, files);
    }
  }
  return files.sort();
}

function hashFiles(rootDir, relPaths) {
  const hashes = {};
  for (const relPath of relPaths) {
    hashes[relPath] = sha256File(path.join(rootDir, relPath));
  }
  return hashes;
}

function checkRepository(rootDir, { requireResolvedDates = false, onlyTracked = false } = {}) {
  const errors = [];
  let topEntries;
  if (onlyTracked) {
    const raw = execFileSync("git", ["ls-files", "-z"], { cwd: rootDir, encoding: "utf8" });
    topEntries = [
      ...new Set(
        raw
          .split("\0")
          .filter(Boolean)
          .map((p) => p.split("/")[0]),
      ),
    ];
  } else {
    topEntries = fs.readdirSync(rootDir);
  }
  const classification = classifyTopLevelEntries(rootDir, topEntries);
  if (classification.unknown.length > 0) {
    errors.push(
      `Unclassified top-level entries (classify in PUBLISHABLE_ENTRIES or REPO_ONLY_ENTRIES): ${classification.unknown.join(", ")}`,
    );
  }
  const manifest = validatePackageManifest(rootDir);
  errors.push(...manifest.errors);
  const changelog = validateChangelog(rootDir, { requireResolvedDates });
  errors.push(...changelog.errors);
  const publishableFiles = collectPublishableFiles(rootDir, { onlyTracked });
  const nestedRepoOnly = findNestedRepoOnlyFiles(publishableFiles);
  if (nestedRepoOnly.length > 0) {
    errors.push(`Repository-only instruction files inside publishable directories: ${nestedRepoOnly.join(", ")}`);
  }
  const hashes = hashFiles(rootDir, publishableFiles);
  return {
    ok: errors.length === 0,
    upstreamTarget: `${UPSTREAM_REPO}/${UPSTREAM_SUBPATH}`,
    classification,
    manifest,
    changelog,
    nestedRepoOnly,
    publishableCount: publishableFiles.length,
    manifestSha256: sha256Manifest(hashes),
    errors,
  };
}

function compareWithUpstream(localDir, upstreamDir, { requireResolvedDates = false, onlyTracked = false } = {}) {
  const errors = [];
  if (!fs.existsSync(upstreamDir)) {
    return { ok: false, errors: [`Upstream directory does not exist: ${upstreamDir}`] };
  }
  const upstreamClass = classifyTopLevelEntries(upstreamDir);
  const localCheck = checkRepository(localDir, { requireResolvedDates, onlyTracked });
  errors.push(...localCheck.errors.map((e) => `local: ${e}`));
  const upstreamChangelog = validateChangelog(upstreamDir, { requireResolvedDates });
  errors.push(...upstreamChangelog.errors.map((e) => `upstream: ${e}`));

  const localFiles = collectPublishableFiles(localDir, { onlyTracked });
  const upstreamFiles = collectPublishableFiles(upstreamDir, { onlyTracked: false });
  const nestedLeaked = findNestedRepoOnlyFiles(upstreamFiles);
  const leakedRepoOnly = [...upstreamClass.repoOnly, ...nestedLeaked];
  if (leakedRepoOnly.length > 0) {
    errors.push(`Repository-only entries leaked into upstream directory: ${leakedRepoOnly.join(", ")}`);
  }
  if (upstreamClass.unknown.length > 0) {
    errors.push(`Unclassified entries present in upstream directory: ${upstreamClass.unknown.join(", ")}`);
  }
  const localHashes = hashFiles(localDir, localFiles);
  const upstreamHashes = hashFiles(upstreamDir, upstreamFiles);

  const localSet = new Set(localFiles);
  const upstreamSet = new Set(upstreamFiles);
  const missingInUpstream = localFiles.filter((f) => !upstreamSet.has(f));
  const extraInUpstream = upstreamFiles.filter((f) => !localSet.has(f));
  const modified = localFiles.filter((f) => upstreamSet.has(f) && localHashes[f] !== upstreamHashes[f]);

  if (missingInUpstream.length > 0) {
    errors.push(`Missing in upstream (${missingInUpstream.length}): ${missingInUpstream.join(", ")}`);
  }
  if (extraInUpstream.length > 0) {
    errors.push(`Extra in upstream (${extraInUpstream.length}): ${extraInUpstream.join(", ")}`);
  }
  if (modified.length > 0) {
    errors.push(`Modified files (${modified.length}): ${modified.join(", ")}`);
  }

  const changelogDateDrift =
    modified.includes("CHANGELOG.md") &&
    localCheck.changelog.entries.map((e) => e.date).join(",") !==
      upstreamChangelog.entries.map((e) => e.date).join(",");

  return {
    ok: errors.length === 0,
    upstreamTarget: `${UPSTREAM_REPO}/${UPSTREAM_SUBPATH}`,
    localManifestSha256: sha256Manifest(localHashes),
    upstreamManifestSha256: sha256Manifest(upstreamHashes),
    leakedRepoOnly,
    unknownUpstream: upstreamClass.unknown,
    missingInUpstream,
    extraInUpstream,
    modified,
    changelogDateDrift,
    errors,
  };
}

function collectCommittedPublishableFiles(rootDir, ref = "HEAD") {
  const raw = execFileSync("git", ["ls-tree", "-r", "-z", "--name-only", ref], { cwd: rootDir, encoding: "utf8" });
  return raw
    .split("\0")
    .filter(Boolean)
    .filter((relPath) => PUBLISHABLE_SET.has(relPath.split("/")[0]))
    .sort();
}

function canonicalPath(targetPath) {
  const abs = path.resolve(targetPath);
  let cur = abs;
  const tail = [];
  while (!fs.existsSync(cur)) {
    const parent = path.dirname(cur);
    if (parent === cur) break;
    tail.unshift(path.basename(cur));
    cur = parent;
  }
  const base = fs.existsSync(cur) ? fs.realpathSync(cur) : cur;
  return tail.length ? path.join(base, ...tail) : base;
}

function pathsOverlap(dirA, dirB) {
  const a = canonicalPath(dirA);
  const b = canonicalPath(dirB);
  const relAB = path.relative(a, b);
  const relBA = path.relative(b, a);
  return (
    relAB === "" ||
    (!relAB.startsWith("..") && !path.isAbsolute(relAB)) ||
    (!relBA.startsWith("..") && !path.isAbsolute(relBA))
  );
}

// Writes must never follow a symlink out of rootDir or fail on a directory left at a file's path.
function prepareDestination(rootDir, relPath) {
  const parts = relPath.split("/");
  let cur = rootDir;
  for (let i = 0; i < parts.length; i++) {
    cur = path.join(cur, parts[i]);
    let stat;
    try {
      stat = fs.lstatSync(cur);
    } catch {
      break;
    }
    const isLast = i === parts.length - 1;
    if (stat.isSymbolicLink() || (isLast ? stat.isDirectory() : !stat.isDirectory())) {
      fs.rmSync(cur, { recursive: true, force: true });
      break;
    }
  }
  const dest = path.join(rootDir, relPath);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  return dest;
}

function stageToUpstream(
  localDir,
  upstreamDir,
  { allowDirty = false, allowUnmerged = false, originRef = "origin/main" } = {},
) {
  if (pathsOverlap(localDir, upstreamDir)) {
    return {
      ok: false,
      errors: [`Refusing stage: source (${localDir}) and destination (${upstreamDir}) paths overlap.`],
    };
  }
  const errors = [];
  if (!allowDirty) {
    const status = runGit(localDir, ["status", "--porcelain"]);
    if (status) {
      errors.push("Working tree is not clean. Commit or stash changes before staging an upstream release.");
    }
  }
  const commitSha = runGit(localDir, ["rev-parse", "HEAD"]);
  if (!allowUnmerged) {
    try {
      const originSha = runGit(localDir, ["rev-parse", originRef]);
      if (commitSha !== originSha) {
        errors.push(`HEAD (${commitSha}) does not match ${originRef} (${originSha}). Merge to remote main first.`);
      }
    } catch {
      errors.push(`Unable to resolve ${originRef}. Fetch remote main before staging.`);
    }
  }
  const localCheck = checkRepository(localDir, { onlyTracked: true });
  errors.push(...localCheck.errors);
  if (errors.length > 0) {
    return { ok: false, commitSha, errors };
  }

  fs.mkdirSync(upstreamDir, { recursive: true });

  // Remove any leaked repo-only entries from upstreamDir.
  for (const name of fs.readdirSync(upstreamDir)) {
    if (REPO_ONLY_SET.has(name)) {
      fs.rmSync(path.join(upstreamDir, name), { recursive: true, force: true });
    }
  }

  const trackedPublishable = collectCommittedPublishableFiles(localDir, "HEAD");
  const nestedInHead = findNestedRepoOnlyFiles(trackedPublishable);
  if (nestedInHead.length > 0) {
    return {
      ok: false,
      commitSha,
      errors: [`Committed HEAD contains nested repository-only instruction files: ${nestedInHead.join(", ")}`],
    };
  }
  const trackedSet = new Set(trackedPublishable);
  const existingUpstream = collectPublishableFiles(upstreamDir, { onlyTracked: false });

  let removedCount = 0;
  for (const relPath of existingUpstream) {
    if (!trackedSet.has(relPath)) {
      fs.rmSync(path.join(upstreamDir, relPath), { force: true });
      removedCount++;
    }
  }

  // Export directly from committed HEAD so uncommitted working-tree bytes can never leak into a staged release.
  for (const relPath of trackedPublishable) {
    const dest = prepareDestination(upstreamDir, relPath);
    const fd = fs.openSync(dest, "w");
    try {
      execFileSync("git", ["show", `HEAD:${relPath}`], { cwd: localDir, stdio: ["ignore", fd, "pipe"] });
    } finally {
      fs.closeSync(fd);
    }
  }

  const verified = allowDirty
    ? { ok: true, localManifestSha256: sha256Manifest(hashFiles(upstreamDir, trackedPublishable)), errors: [] }
    : compareWithUpstream(localDir, upstreamDir, { onlyTracked: true });
  return {
    ok: verified.ok,
    commitSha,
    stagedCount: trackedPublishable.length,
    removedCount,
    manifestSha256: verified.localManifestSha256,
    errors: verified.errors,
  };
}

function syncFromUpstream(localDir, upstreamDir, { requireResolvedDates = false, allowDirty = false } = {}) {
  if (pathsOverlap(localDir, upstreamDir)) {
    return {
      ok: false,
      errors: [`Refusing sync: source (${upstreamDir}) and destination (${localDir}) paths overlap.`],
    };
  }
  const upstreamClass = classifyTopLevelEntries(upstreamDir);
  const errors = [];
  if (!allowDirty && runGit(localDir, ["status", "--porcelain"])) {
    errors.push(
      "Refusing sync: working tree is not clean. Commit or stash local changes before syncing from upstream.",
    );
  }
  if (upstreamClass.repoOnly.length > 0) {
    errors.push(`Refusing sync: repository-only entries exist in upstream: ${upstreamClass.repoOnly.join(", ")}`);
  }
  if (upstreamClass.unknown.length > 0) {
    errors.push(`Refusing sync: unclassified entries exist in upstream: ${upstreamClass.unknown.join(", ")}`);
  }
  const upstreamChangelog = validateChangelog(upstreamDir, { requireResolvedDates });
  errors.push(...upstreamChangelog.errors);
  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const upstreamFiles = collectPublishableFiles(upstreamDir, { onlyTracked: false });
  const upstreamSet = new Set(upstreamFiles);
  const localFiles = collectPublishableFiles(localDir, { onlyTracked: false });

  let removedCount = 0;
  for (const relPath of localFiles) {
    if (!upstreamSet.has(relPath)) {
      fs.rmSync(path.join(localDir, relPath), { force: true });
      removedCount++;
    }
  }

  for (const relPath of upstreamFiles) {
    const src = path.join(upstreamDir, relPath);
    fs.copyFileSync(src, prepareDestination(localDir, relPath));
  }

  const verified = compareWithUpstream(localDir, upstreamDir, { requireResolvedDates });
  return {
    ok: verified.ok,
    syncedCount: upstreamFiles.length,
    removedCount,
    manifestSha256: verified.localManifestSha256,
    errors: verified.errors,
  };
}

function runValidationSuite(rootDir) {
  const env = { ...process.env, NODE_NO_WARNINGS: "1" };
  execFileSync("npm", ["run", "lint"], { cwd: rootDir, env, stdio: "inherit" });
  execFileSync("npm", ["run", "build"], { cwd: rootDir, env, stdio: "inherit" });
  execFileSync("npx", ["tsc", "--noEmit"], { cwd: rootDir, env, stdio: "inherit" });
  execFileSync("npm", ["test"], { cwd: rootDir, env, stdio: "inherit" });
}

function parseCli(argv) {
  const [command, ...rest] = argv;
  const flags = new Set();
  const positional = [];
  for (const arg of rest) {
    if (arg.startsWith("--")) flags.add(arg);
    else positional.push(arg);
  }
  return { command, flags, positional };
}

function main(argv) {
  const rootDir = path.resolve(__dirname, "..");
  const { command, flags, positional } = parseCli(argv);
  const asJson = flags.has("--json");
  const requireResolvedDates = flags.has("--require-resolved-dates");

  let result;
  if (command === "check") {
    result = checkRepository(rootDir, { requireResolvedDates, onlyTracked: flags.has("--tracked") });
    if (result.ok && flags.has("--validate")) {
      runValidationSuite(rootDir);
      result.validationSuite = "passed";
    }
  } else if (command === "compare") {
    if (!positional[0]) {
      throw new Error("Usage: release-sync.cjs compare <upstream-dir> [--require-resolved-dates] [--json]");
    }
    result = compareWithUpstream(rootDir, path.resolve(positional[0]), {
      requireResolvedDates,
      onlyTracked: flags.has("--tracked"),
    });
  } else if (command === "stage") {
    if (!positional[0]) {
      throw new Error("Usage: release-sync.cjs stage <upstream-dir> [--allow-dirty] [--allow-unmerged] [--json]");
    }
    result = stageToUpstream(rootDir, path.resolve(positional[0]), {
      allowDirty: flags.has("--allow-dirty"),
      allowUnmerged: flags.has("--allow-unmerged"),
    });
  } else if (command === "sync-from-upstream") {
    if (!positional[0]) {
      throw new Error(
        "Usage: release-sync.cjs sync-from-upstream <upstream-dir> [--require-resolved-dates] [--allow-dirty] [--json]",
      );
    }
    result = syncFromUpstream(rootDir, path.resolve(positional[0]), {
      requireResolvedDates,
      allowDirty: flags.has("--allow-dirty"),
    });
  } else {
    throw new Error(
      "Usage: node scripts/release-sync.cjs <check|compare|stage|sync-from-upstream> [upstream-dir] [flags]",
    );
  }

  if (asJson) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else if (result.ok) {
    process.stdout.write(`OK (${command}): manifest=${result.manifestSha256 ?? result.localManifestSha256}\n`);
    if (result.commitSha) process.stdout.write(`Submitted local commit: ${result.commitSha}\n`);
  } else {
    for (const err of result.errors) {
      process.stderr.write(`ERROR: ${err}\n`);
    }
  }
  process.exitCode = result.ok ? 0 : 1;
}

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`${err.message}\n`);
    process.exitCode = 1;
  }
}

module.exports = {
  UPSTREAM_REPO,
  UPSTREAM_SUBPATH,
  PUBLISHABLE_ENTRIES,
  REPO_ONLY_ENTRIES,
  GENERATED_IGNORED_ENTRIES,
  classifyTopLevelEntries,
  findNestedRepoOnlyFiles,
  validateChangelog,
  validatePackageManifest,
  collectPublishableFiles,
  checkRepository,
  compareWithUpstream,
  stageToUpstream,
  syncFromUpstream,
};
