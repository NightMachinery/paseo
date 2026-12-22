import { describe, expect, it } from "vitest";
import { hintFamily, type HintTraits } from "./hint-family";

describe("hintFamily", () => {
  it("uses the action being requested even for a dangerous target", () => {
    const stop = { marker: "destructive", role: "menuitem" };
    expect(hintFamily(stop, "menu")).toBe("menu");
    expect(hintFamily(stop, "copy")).toBe("general");
    expect(hintFamily(stop, "click")).toBe("destructive");
  });

  it.each<[HintTraits, string]>([
    [{ role: "menuitem", testId: "sidebar-workspace-menu-archive-123" }, "destructive"],
    [{ role: "menuitem", testId: "sidebar-project-menu-remove-project" }, "destructive"],
    [{ testId: "workspace-scripts-stop-dev" }, "destructive"],
    [{ popup: true, testId: "rewind-menu-trigger" }, "destructive"],
    [{ role: "menuitem", testId: "workspace-tab-menu-1-close" }, "close"],
    [{ testId: "menu-button", expanded: true }, "close"],
    [{ testId: "workspace-tab-context-123-close-right", role: "menuitem" }, "close"],
    [{ testId: "workspace-explorer-toggle", expanded: true }, "close"],
    [{ testId: "workspace-explorer-toggle", expanded: false }, "general"],
    [{ role: "menuitem", link: true }, "menu"],
    [{ popup: true, testId: "workspace-tab-1" }, "menu"],
    [{ testId: "combined-model-selector" }, "menu"],
    [{ role: "tab" }, "navigate"],
    [{ testId: "workspace-agent-close-1" }, "close"],
    [{ testId: "sidebar-workspace-row-delete-stop-close" }, "navigate"],
    [{ testId: "diff-folder-src/delete-toggle" }, "navigate"],
    [{ testId: "subagents-track-row-2" }, "navigate"],
    [{ testId: "sidebar-sessions" }, "navigate"],
    [{ testId: "sidebar-schedules" }, "navigate"],
    [{ testId: "sidebar-global-new-workspace" }, "navigate"],
    [{ testId: "dictation-microphone" }, "media"],
    [{ marker: "compose" }, "compose"],
    [{ role: "textbox" }, "compose"],
    [{ link: true }, "navigate"],
    [{ testId: "message-copy" }, "general"],
    [{ testId: "unknown-delete-action" }, "general"],
  ])("classifies %j", (traits, family) => {
    expect(hintFamily(traits, "click")).toBe(family);
  });
});
