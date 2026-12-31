// YPaseo fork: see YPASEO.md (chat defaults).
import { ProviderOverridesSchema } from "@getpaseo/protocol/provider-config";
import { expect, test } from "vitest";
import { chatDefaultLabels } from "./chat-defaults.js";

const parse = (chat: unknown) =>
  ProviderOverridesSchema.parse({
    codex: { chat },
    "codex-notes": { extends: "codex", label: "Notes" },
    "codex-story": { extends: "codex", label: "Story", chat: { followReply: "start" } },
  });

test("a provider's defaults become labels, and one that extends it follows them", () => {
  const overrides = parse({ chatDisplay: "full", followReply: "start-below-mine" });
  const both = { "ypaseo.chat-display": "full", "ypaseo.follow-reply": "start-below-mine" };
  expect(chatDefaultLabels("codex", null, overrides)).toEqual(both);
  expect(chatDefaultLabels("codex-notes", "codex", overrides)).toEqual(both);
  expect(chatDefaultLabels("codex-story", "codex", overrides)).toEqual({
    "ypaseo.follow-reply": "start",
  });
  expect(chatDefaultLabels("claude", null, overrides)).toEqual({});
});

test("a choice this version does not know is ignored, and the config still loads", () => {
  expect(chatDefaultLabels("codex", null, parse({ followReply: "sideways", x: 1 }))).toEqual({});
  expect(chatDefaultLabels("codex", null, parse("full"))).toEqual({});
});
