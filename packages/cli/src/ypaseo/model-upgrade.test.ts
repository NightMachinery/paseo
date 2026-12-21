import { expect, test } from "vitest";
import { createUpgradeModelsCommand, selectUpgrades } from "./model-upgrade.js";

test("default all, none and opt-in confirmation stay within provider and family", async () => {
  const options = createUpgradeModelsCommand().opts();
  expect(options).toMatchObject({ profiles: "all", schedules: "all" });
  const item = {
    id: "a",
    provider: "second",
    name: "Plan",
    family: "opus",
    current: { id: "old", label: "Old" },
    latest: { id: "new", label: "New" },
    fastDisabled: false,
    paused: true,
    nextRunAt: null,
  };
  const items = [
    item,
    { ...item, id: "b", provider: "first" },
    { ...item, id: "c", family: "sonnet" },
  ];
  const data = { families: [], profiles: items, schedules: items, unavailable: [] };
  for (const mode of ["none", "confirm", "all"] as const) {
    const answers = ["", "Y"];
    const result = await selectUpgrades(
      data,
      { profiles: mode, schedules: mode, provider: "second", family: ["opus"] },
      async () => answers.shift()!,
    );
    expect(result.profiles).toEqual(mode === "all" ? [item] : []);
    expect(result.schedules).toEqual(mode === "none" ? [] : [item]);
  }
});
