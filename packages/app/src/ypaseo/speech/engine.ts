// YPaseo fork: see YPASEO.md. The phone has no speech of its own yet. engine.web.ts is the web and
// desktop one.
import type { SpeechEngine } from "./types";

export const speechEngine: SpeechEngine = {
  speak: () => Promise.resolve("no-voice"),
  stop() {},
  prepare() {},
};
