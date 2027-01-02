// Writes files with a real Siri voice of this Mac. Run it after a macOS update.
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
import { withoutPadding } from "./m4a.js";
import { createSiriVoices } from "./siri-voice.js";
import { createTempDir, removeTempDir } from "../test-utils/temp-dir.js";

const onMac = process.platform === "darwin" && !process.env.CI;
const siri = createSiriVoices();
const voice = onMac ? (await siri.list().catch(() => []))[0]?.id : undefined;

const secondsOf = (file: string) =>
  Number(/estimated duration: ([\d.]+)/.exec(execFileSync("afinfo", [file]).toString())?.[1]);

it.skipIf(!voice)(
  "writes each text whole, slowly and at natural speed",
  async () => {
    const directory = await createTempDir("siri-voice-", { cleanup: "manual" });
    try {
      const write = async (name: string, text: string, slow: boolean) => {
        const path = join(directory, `${name}.m4a`);
        const sound = await siri.write({ text, voice: voice!, slow, path });
        return { path, sound };
      };
      const sentence = "Anna, Otto, Emma, Hugo, Clara, Oscar, Martha, Leo.";
      const [slow, natural, word] = await Promise.all([
        write("slow", sentence, true),
        write("natural", sentence, false),
        write("word", "Anna", true),
      ]);
      const seconds = secondsOf(slow.path);
      expect(seconds).toBeGreaterThan(3);
      expect(seconds / secondsOf(natural.path)).toBeGreaterThan(1.3);
      expect(secondsOf(word.path)).toBeLessThan(2);
      expect(slow.sound).toBe(true);

      const file = await readFile(slow.path);
      const small = withoutPadding(file);
      expect(small.length).toBeLessThan(file.length);
      const path = join(directory, "small.m4a");
      await writeFile(path, small);
      expect(secondsOf(path)).toBeCloseTo(seconds, 1);
      await expect(siri.write({ text: "a", voice: "none", slow: true, path })).rejects.toThrow(
        "gone",
      );
    } finally {
      await removeTempDir(directory);
    }
  },
  60_000,
);
