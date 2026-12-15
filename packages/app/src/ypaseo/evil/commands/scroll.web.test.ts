// @vitest-environment jsdom
// YPaseo fork: see YPASEO.md. A scroll up from Normal mode must reach a chat transcript as the
// reader's own: the transcript keeps following its end through a scripted scroll that no wheel,
// key, drag or touch came before, and pins straight back to the end.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../engine/focus.web", () => ({
  isVisible: () => true,
  regionElement: () => document.body,
}));
vi.mock("../../prompt-navigation", () => ({
  promptGotoFeedback: () => null,
  promptNavigationOutcome: () => null,
  requestPromptGoto: () => null,
}));

const { SCROLL_COMMANDS } = await import("./scroll.web");

function run(id: string, count = 1): void {
  const command = SCROLL_COMMANDS.find((entry) => entry.id === id);
  if (!command) throw new Error(`no command ${id}`);
  command.run(count);
}

describe("evil scroll commands and a chat following its end", () => {
  let events: string[];
  let box: HTMLDivElement;

  beforeEach(() => {
    document.body.replaceChildren();
    box = document.createElement("div");
    box.dataset.testid = "agent-chat-scroll";
    Object.defineProperty(box, "clientHeight", { value: 400 });
    document.body.append(box);
    events = [];
    box.addEventListener("wheel", (event) => {
      events.push(event.deltaY < 0 ? "wheel-up" : "wheel-down");
    });
    box.scrollBy = ((options: ScrollToOptions) => {
      events.push(`scrollBy ${options.top}`);
    }) as typeof box.scrollBy;
  });

  it("marks a scroll up as the reader's before it scrolls", () => {
    run("scroll-up", 3);
    expect(events).toEqual(["wheel-up", "scrollBy -120"]);
  });

  it("marks the half-page and page scrolls up too", () => {
    run("half-up");
    run("page-up");
    expect(events.filter((event) => event === "wheel-up")).toHaveLength(2);
    expect(events[0]).toBe("wheel-up");
  });

  it("sends nothing before a scroll down, which re-attaches at the end by itself", () => {
    run("scroll-down");
    expect(events).toEqual(["scrollBy 40"]);
  });

  it("marks the scroll to the top when no prompt answers gg", () => {
    run("scroll-top", 0);
    expect(events).toEqual(["wheel-up"]);
  });
});
