import { describe, expect, it } from "vitest";
import {
  BINDING_ACTION_COMMANDS,
  DISPATCHER_ACTION_COMMANDS,
  MESSAGE_INPUT_KIND_COMMANDS,
  STATIC_CONTRIBUTION_COMMANDS,
  type StockMapping,
} from "../commands/stock";
import { DEFAULT_KEYS } from "../keymap/default-keys";
import { buildKeymap } from "../keymap/effective";
import { readKeyFile } from "../keymap/keyfile";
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

  it("puts J and K on your prompts and C-j and C-k on workspaces", () => {
    const normal = new Map(
      getEvilRuntime()
        .bindings.filter((binding) => binding.map === "normal")
        .map((binding) => [binding.keys, binding.command]),
    );
    expect(normal.get("J")).toBe("prompt-next");
    expect(normal.get("K")).toBe("prompt-prev");
    expect(normal.get("C-j")).toBe("workspace-next");
    expect(normal.get("C-k")).toBe("workspace-prev");
    const chat = new Map(
      getEvilRuntime()
        .bindings.filter((binding) => binding.map === "chat")
        .map((binding) => [binding.keys, binding.command]),
    );
    expect(chat.get("}")).toBe("prompt-next");
    expect(chat.get("{")).toBe("prompt-prev");
  });

  it("lets a user's keys.edn take J and K back", () => {
    const keymap = buildKeymap({
      base: readKeyFile(DEFAULT_KEYS),
      user: readKeyFile('{:normal {"J" :workspace-next "K" :workspace-prev}}'),
      commands: getEvilRuntime().registry.ids(),
    });
    const normal = keymap.maps.get("normal");
    expect(normal?.binds.get("J")?.command).toBe("workspace-next");
    expect(normal?.binds.get("K")?.command).toBe("workspace-prev");
  });

  it("gives every command a label and a unique id", () => {
    const commands = getEvilRuntime().registry.list();
    expect(new Set(commands.map((command) => command.id)).size).toBe(commands.length);
    expect(commands.filter((command) => !command.label.trim())).toEqual([]);
  });
});
