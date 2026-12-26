// YPaseo fork: see YPASEO.md (Y version).
//
//   npm run ypaseo:bump -- "What is new" ["Another change"]   raise the version, note the changes
//   npm run ypaseo:bump -- --check                            fail unless HEAD is a new version
//
// Every build that is handed out needs a version of its own, so the commit it is built from must
// be the one that raised the version. The build scripts run --check.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const versionFile = "packages/protocol/src/ypaseo/version.ts";
const changelogFile = "YPASEO-CHANGELOG.md";
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();

const source = readFileSync(join(root, versionFile), "utf8");
const current = Number(/Y_VERSION = (\d+)/.exec(source)[1]);
const args = process.argv.slice(2);

if (args[0] === "--check") {
  const raisedAt = git("log", "-1", "--format=%H", "-G", "Y_VERSION = [0-9]", "--", versionFile);
  if (git("rev-parse", "HEAD") !== raisedAt) {
    console.error(
      `This commit came after Y ${current}. Raise the version first: npm run ypaseo:bump -- "What is new", then commit.`,
    );
    process.exit(1);
  }
  console.log(`Y ${current}`);
} else if (args.length === 0 || args.some((arg) => arg.startsWith("-") || !arg.trim())) {
  console.error('usage: npm run ypaseo:bump -- "What is new" ["Another change"] | --check');
  process.exit(2);
} else {
  const next = current + 1;
  const paseo = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
  const changelog = readFileSync(join(root, changelogFile), "utf8");
  const top = changelog.indexOf("\n## ");
  if (top < 0) throw new Error(`${changelogFile} has no version to put the new one above`);
  const date = new Date().toLocaleDateString("sv-SE");
  const entry = [`## Y ${next} (${date}, Paseo ${paseo})`, "", ...args.map((line) => `- ${line}`)];
  writeFileSync(
    join(root, changelogFile),
    `${changelog.slice(0, top)}\n${entry.join("\n")}\n${changelog.slice(top)}`,
  );
  writeFileSync(join(root, versionFile), source.replace(/Y_VERSION = \d+/, `Y_VERSION = ${next}`));
  console.log(`Y ${next}. Commit ${versionFile} and ${changelogFile}, then build.`);
}
