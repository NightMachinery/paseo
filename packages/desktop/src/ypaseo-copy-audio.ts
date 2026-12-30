// YPaseo fork: see YPASEO.md (voice messages). Puts a recording on the clipboard of this Mac as a
// file, so that Cmd+V attaches it here, in the Finder and in other apps. Electron 44's clipboard
// takes no files, so Apple's own script runner does it. On other systems only the app's own
// clipboard has the recording.
import { execFile } from "node:child_process";
import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { DesktopCommandHandler } from "./settings/desktop-settings-commands.js";

const COPY_AUDIO_COMMAND = "ypaseo_copy_audio";
const KEPT_MS = 7 * 24 * 60 * 60_000;
const MAX_BYTES = 25 * 1024 * 1024;
const SCRIPT = `
ObjC.import("AppKit");
function run([path, board]) {
  const pasteboard = board
    ? $.NSPasteboard.pasteboardWithName(board)
    : $.NSPasteboard.generalPasteboard;
  pasteboard.clearContents;
  return pasteboard.writeObjects($([$.NSURL.fileURLWithPath(path)]));
}`;

const run = promisify(execFile);
const defaultFolder = () => join(tmpdir(), "ypaseo-copied-audio");

function safeName(name: unknown): string {
  const plain = typeof name === "string" ? name.replace(/[^\p{L}\p{N}._ -]/gu, "-") : "";
  return plain.replace(/^[. ]+/, "").slice(-120) || "recording.wav";
}

/** The clipboard holds the place of a file, so the file has to stay for a while. */
async function removeOld(folder: string): Promise<void> {
  for (const name of await readdir(folder)) {
    const path = join(folder, name);
    if (Date.now() - (await stat(path)).mtimeMs > KEPT_MS) await rm(path, { force: true });
  }
}

export async function copyAudioFile(
  args: { fileName?: unknown; bytes?: unknown },
  // A test has its own folder and its own clipboard, and leaves the user's alone.
  { folder = defaultFolder(), board = "" } = {},
): Promise<string> {
  const { bytes } = args;
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > MAX_BYTES)
    throw new Error("This recording cannot be copied.");
  await mkdir(folder, { recursive: true, mode: 0o700 });
  await removeOld(folder);
  const path = join(folder, safeName(args.fileName));
  await writeFile(path, bytes, { mode: 0o600 });
  const { stdout } = await run(
    "/usr/bin/osascript",
    ["-l", "JavaScript", "-e", SCRIPT, path, board],
    { timeout: 10_000 },
  );
  if (stdout.trim() !== "true") throw new Error("The clipboard did not take the recording.");
  return path;
}

export function createCopyAudioCommandHandlers(): Record<string, DesktopCommandHandler> {
  return {
    [COPY_AUDIO_COMMAND]: async (args) => {
      if (process.platform !== "darwin") return false;
      await copyAudioFile(args ?? {});
      return true;
    },
  };
}
