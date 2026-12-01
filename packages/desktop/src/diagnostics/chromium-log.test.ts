import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { rotateChromiumLog } from "./chromium-log.js";

test("archives a bounded tail and leaves an already-open append stream usable", () => {
  const directory = mkdtempSync(join(tmpdir(), "paseo-chromium-log-"));
  const log = join(directory, "chromium.log");
  const archive = `${log}.old`;
  try {
    rotateChromiumLog(log, 8);
    writeFileSync(log, "short");
    rotateChromiumLog(log, 8);
    expect(existsSync(archive)).toBe(false);

    const fd = openSync(log, "a");
    try {
      appendFileSync(fd, "1234567890");
      rotateChromiumLog(log, 8);
      expect(readFileSync(archive, "utf8")).toBe("34567890");
      appendFileSync(fd, "fresh log");
      expect(readFileSync(log, "utf8")).toBe("fresh log");
      rotateChromiumLog(log, 8);
      expect(readFileSync(archive, "utf8")).toBe("resh log");
    } finally {
      closeSync(fd);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
