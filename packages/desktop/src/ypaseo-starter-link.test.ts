// YPaseo fork: see YPASEO.md (workspace starters).
import { describe, expect, it, vi } from "vitest";
import {
  createStarterLinkCommandHandlers,
  parseStarterLink,
  receiveStarterLink,
} from "./ypaseo-starter-link.js";

vi.mock("electron", () => ({ BrowserWindow: {} }));

describe("a starter link", () => {
  it("names a starter", () => {
    expect(parseStarterLink("paseo://starter/recipes")).toBe("recipes");
    expect(parseStarterLink("paseo://starter/my%20recipes")).toBe("my recipes");
  });

  it("is nothing else", () => {
    const others = [
      "paseo://starter/",
      "paseo://starter/a/b",
      "paseo://starter/a%2Fb",
      "paseo://starter/a?start=1",
      "paseo://h/server/agent/agent",
      "https://starter/recipes",
      "/Applications/YPaseo.app/Contents/MacOS/YPaseo",
      "--no-sandbox",
    ];
    for (const other of others) expect(parseStarterLink(other), other).toBeNull();
  });

  it("is taken once, the newest one", () => {
    const [take] = Object.values(createStarterLinkCommandHandlers());
    expect(receiveStarterLink(["/bin/app"])).toBe(false);
    expect(receiveStarterLink(["/bin/app", "paseo://starter/recipes"])).toBe(true);
    expect(receiveStarterLink(["paseo://starter/walks"])).toBe(true);
    expect(take!()).toBe("walks");
    expect(take!()).toBeNull();
  });
});
