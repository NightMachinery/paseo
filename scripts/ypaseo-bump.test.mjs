import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

test("a build needs a version raised by its own commit", () => {
  const root = mkdtempSync(join(tmpdir(), "ypaseo-bump-"));
  const versionFile = join(root, "packages/protocol/src/ypaseo/version.ts");
  const git = (...args) =>
    execFileSync(
      "git",
      [
        "-c",
        "commit.gpgsign=false",
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@example.com",
        ...args,
      ],
      { cwd: root },
    );
  const commit = () => {
    git("add", "-A");
    git("commit", "-qm", "x");
  };
  const bump = (...args) =>
    spawnSync(process.execPath, [join(root, "scripts/ypaseo-bump.mjs"), ...args], {
      encoding: "utf8",
    });
  try {
    mkdirSync(join(versionFile, ".."), { recursive: true });
    mkdirSync(join(root, "scripts"));
    cpSync(
      fileURLToPath(new URL("./ypaseo-bump.mjs", import.meta.url)),
      join(root, "scripts/ypaseo-bump.mjs"),
    );
    writeFileSync(join(root, "package.json"), '{"version":"0.19.2"}');
    writeFileSync(versionFile, "export const Y_VERSION = 9;\n");
    writeFileSync(
      join(root, "YPASEO-CHANGELOG.md"),
      "# Versions\n\nAbout.\n\n## Y 9 (then)\n\n- Old.\n",
    );
    git("init", "-q");
    commit();
    assert.equal(bump("--check").status, 0);

    writeFileSync(join(root, "more.txt"), "a change");
    commit();
    assert.equal(bump("--check").status, 1);

    assert.equal(bump("New.", "Newer.").status, 0);
    assert.equal(readFileSync(versionFile, "utf8"), "export const Y_VERSION = 10;\n");
    assert.match(
      readFileSync(join(root, "YPASEO-CHANGELOG.md"), "utf8"),
      /^# Versions\n\nAbout\.\n\n## Y 10 \(\d{4}-\d\d-\d\d, Paseo 0\.19\.2\)\n\n- New\.\n- Newer\.\n\n## Y 9 \(then\)\n\n- Old\.\n$/,
    );
    commit();
    assert.equal(bump("--check").stdout, "Y 10\n");
    assert.equal(bump().status, 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
