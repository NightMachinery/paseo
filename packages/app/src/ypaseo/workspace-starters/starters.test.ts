import { describe, expect, it } from "vitest";
import type { WorkspaceStarter } from "@getpaseo/protocol/ypaseo/workspace-starters";
import {
  lucideName,
  starterChoices,
  starterItemForOption,
  starterItemRows,
  withStarterAgent,
  type AgentForm,
} from "./starters";

const starter: WorkspaceStarter = {
  id: "recipes",
  title: "Recipes",
  icon: "book-open",
  error: null,
  items: [
    {
      title: "Bread",
      cwd: "/bread",
      description: "Rye",
      usedAt: new Date().toISOString(),
      agent: {},
    },
    { title: "Soup", cwd: "/soup", agent: { chatDisplay: "full", followReply: "start" } },
  ],
};
const form: AgentForm = {
  provider: "codex",
  modelId: "big",
  modeId: "auto",
  thinkingOptionId: "high",
  systemPrompt: "Be brief",
};

describe("starter rows", () => {
  it("say when an item was used and, in a mixed list, whose it is", () => {
    const [bread, soup] = starterItemRows(starter, { named: true }).map(({ option }) => option);
    expect(bread?.description).toBe("Recipes · just now · Rye");
    expect(soup?.description).toBe("Recipes");
    expect(starterItemForOption([starter], soup!.id)?.item.title).toBe("Soup");
  });
});

describe("withStarterAgent", () => {
  it("takes what the starter leaves open from the form", () => {
    expect(withStarterAgent(form, {})).toEqual(form);
    expect(withStarterAgent(form, { modeId: "plan" })).toEqual({ ...form, modeId: "plan" });
  });
  it("does not carry the effort to another model, or anything to another provider", () => {
    expect(withStarterAgent(form, { model: "small" })).toEqual({
      ...form,
      modelId: "small",
      thinkingOptionId: "",
    });
    expect(withStarterAgent(form, { provider: "claude" })).toEqual({
      provider: "claude",
      modelId: "",
      modeId: "",
      thinkingOptionId: "",
      systemPrompt: "",
    });
  });
});

it("gives the new agent the starter's choices for the chat", () => {
  const [bread, soup] = starter.items;
  expect(starterChoices({ serverId: "a", starter, item: soup! })).toEqual({
    forkChatDisplay: "full",
    forkFollowReply: "start",
  });
  expect(starterChoices({ serverId: "a", starter, item: bread! })).toEqual({});
  expect(starterChoices(null)).toEqual({});
  const unknown = { ...soup!, agent: { followReply: "middle" } };
  expect(starterChoices({ serverId: "a", starter, item: unknown })).toEqual({});
});

it("reads both spellings of an icon", () => {
  expect(["book-open", "BookOpen", "languages"].map(lucideName)).toEqual([
    "BookOpen",
    "BookOpen",
    "Languages",
  ]);
});
