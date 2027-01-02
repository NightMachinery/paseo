// YPaseo fork: see YPASEO.md (Apple's developer tools).
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCheckoutStatus } from "../utils/checkout-git.js";
import { runGitCommand } from "../utils/run-git-command.js";
import { execCommand, spawnProcess } from "../utils/spawn.js";
import { AppleStubGuard, setAppleToolsInstalled } from "./apple-tool-stubs.js";
import { createTempDirSync, removeTempDirSync } from "../test-utils/temp-dir.js";

const SYSTEM = "/usr/bin:/bin";

describe.runIf(process.platform === "darwin")("a Mac without Apple's developer tools", () => {
  let folder: string;
  beforeEach(async () => {
    folder = createTempDirSync("apple-stubs-", { cleanup: "manual" });
    await setAppleToolsInstalled(false);
  });
  afterEach(async () => {
    await setAppleToolsInstalled(true);
    removeTempDirSync(folder);
    vi.unstubAllEnvs();
  });

  it("names the stubs and leaves every other program alone", async () => {
    const guard = new AppleStubGuard(async () => false);
    await guard.look();
    for (const tool of ["git", "python3", "make", "cc", "swift", "xcrun", "/usr/bin/git"]) {
      expect(guard.check(tool, SYSTEM), tool).toContain("developer tools are not installed");
    }
    for (const tool of ["ls", "which", "say", "/bin/sh", "not-there"]) {
      expect(guard.check(tool, SYSTEM), tool).toBe(tool);
    }
  });

  it("starts another git that comes first in PATH", async () => {
    const own = join(folder, "git");
    writeFileSync(own, "#!/bin/sh\necho mine\n");
    chmodSync(own, 0o755);
    const { stdout } = await execCommand("git", ["--version"], {
      env: { PATH: `${folder}:${SYSTEM}` },
    });
    expect(stdout).toBe("mine\n");
  });

  it("fails like a program that is not installed", async () => {
    const env = { PATH: SYSTEM };
    await expect(execCommand("git", ["--version"], { env })).rejects.toMatchObject({
      code: "ENOENT",
    });
    const child = spawnProcess("git", ["--version"], { env });
    const error = await new Promise((resolve) => child.once("error", resolve));
    expect(error).toMatchObject({ code: "ENOENT" });
    expect(child.pid).toBeUndefined();
  });

  it("takes a folder for one without git", async () => {
    vi.stubEnv("PATH", SYSTEM);
    await expect(runGitCommand(["status"], { cwd: folder })).rejects.toMatchObject({
      code: "ENOENT",
    });
    expect(await getCheckoutStatus(folder)).toMatchObject({ isGit: false });
  });

  it("looks again after a minute, and never again once the tools are there", async () => {
    let time = 0;
    const areInstalled = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    const guard = new AppleStubGuard(areInstalled, () => time);
    const isStarted = () => guard.check("git", SYSTEM) === "git";
    await guard.look();
    expect(isStarted()).toBe(false);
    time = 59_000;
    expect(isStarted()).toBe(false);
    expect(areInstalled).toHaveBeenCalledTimes(1);
    time = 61_000;
    expect(isStarted()).toBe(false);
    await vi.waitFor(() => expect(isStarted()).toBe(true));
    time = 999_000;
    expect(isStarted()).toBe(true);
    expect(areInstalled).toHaveBeenCalledTimes(2);
  });
});
