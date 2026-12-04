import { describe, expect, it } from "vitest";
import {
  BINDING_ACTION_COMMANDS,
  DISPATCHER_ACTION_COMMANDS,
  MESSAGE_INPUT_KIND_COMMANDS,
  STATIC_CONTRIBUTION_COMMANDS,
  type StockMapping,
} from "../commands/stock";
import { getEvilRuntime } from "./runtime.web";

describe("the built-in keymap and command registry", () => {
  it("builds the default keymap against the registered commands", () => {
    const { keymap, registry } = getEvilRuntime();
    expect(keymap.localleader).toEqual([",", "SPC m"]);
    expect(registry.get("m-x")).not.toBeNull();
  });

  it("gives every command a key, or lists it as keyless", () => {
    const { registry, bindings, keymap } = getEvilRuntime();
    const bound = new Set(bindings.map((binding) => binding.command));
    const unreachable = registry
      .list()
      .map((command) => command.id)
      .filter((id) => !bound.has(id) && !keymap.keyless.has(id));
    expect(unreachable).toEqual([]);
  });

  it("names only registered commands in the stock maps", () => {
    const ids = getEvilRuntime().registry.ids();
    const maps: Record<string, Record<string, StockMapping>> = {
      BINDING_ACTION_COMMANDS,
      DISPATCHER_ACTION_COMMANDS,
      MESSAGE_INPUT_KIND_COMMANDS,
      STATIC_CONTRIBUTION_COMMANDS,
    };
    const unknown: string[] = [];
    for (const [mapName, map] of Object.entries(maps)) {
      for (const [action, mapping] of Object.entries(map)) {
        if (mapping.command !== null && !ids.has(mapping.command)) {
          unknown.push(`${mapName}.${action} -> ${mapping.command}`);
        }
      }
    }
    expect(unknown).toEqual([]);
  });

  it("keeps the bracket pairs apart: [ w and ] b beside the recent-place keys", () => {
    const normal = new Map(
      getEvilRuntime()
        .bindings.filter((binding) => binding.map === "normal")
        .map((binding) => [binding.keys, binding.command]),
    );
    expect(normal.get("[ w")).toBe("workspace-prev");
    expect(normal.get("] w")).toBe("workspace-next");
    expect(normal.get("[ b")).toBe("tab-prev");
    expect(normal.get("] b")).toBe("tab-next");
    expect(normal.get("[ [")).toBe("recent-older");
    expect(normal.get("] ]")).toBe("recent-newer");
    expect(normal.get("[ ]")).toBe("recent-newer");
    expect(normal.get("s-k")).toBe("workspace-new");
    expect(normal.get("SPC w m")).toBe("window-minimize");
  });

  it("gives every command a label and a unique id", () => {
    const commands = getEvilRuntime().registry.list();
    expect(new Set(commands.map((command) => command.id)).size).toBe(commands.length);
    expect(commands.filter((command) => !command.label.trim())).toEqual([]);
  });
});
