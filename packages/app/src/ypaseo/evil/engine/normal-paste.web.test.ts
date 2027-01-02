// @vitest-environment jsdom
// YPaseo fork: see YPASEO.md. A paste in Normal mode (a dictation app's Cmd+V) goes into a
// composer at its kept caret and leaves the focus where it was.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  mode: "normal" as "normal" | "insert",
  selected: null as HTMLElement | null,
  pane: null as HTMLElement | null,
}));

vi.mock("./focus.web", () => ({
  detectMode: () => ({ mode: state.mode, rawSurface: null }),
  isVisible: () => true,
  mainElement: () => state.pane,
  selectedTextBox: () => state.selected,
}));

const { attachNormalPaste, registerEvilPromptEditor } = await import("./normal-paste.web");

function composer(value: string): HTMLTextAreaElement {
  const root = document.createElement("div");
  root.dataset.testid = "message-input-root";
  const box = document.createElement("textarea");
  box.value = value;
  box.setAttribute("contenteditable", "true");
  registerEvilPromptEditor(box, {
    getSnapshot: () => ({
      text: box.value,
      selection: { start: box.selectionStart, end: box.selectionEnd },
    }),
    getText: () => box.value,
    focus: () => box.focus(),
    blur: () => box.blur(),
    isFocused: () => document.activeElement === box,
    reset: () => {
      box.value = "";
    },
    replaceText: (text) => {
      box.value = text;
    },
    setSelection: ({ start, end }) => box.setSelectionRange(start, end),
  });
  box.addEventListener("paste", (event) => {
    if (event.defaultPrevented) return;
    const text = (event as ClipboardEvent).clipboardData?.getData("text/plain");
    if (text) {
      const start = box.selectionStart;
      box.setRangeText(text, start, box.selectionEnd);
      box.setSelectionRange(start + text.length, start + text.length);
    }
    event.preventDefault();
  });
  root.append(box);
  state.pane?.append(root);
  return box;
}

// jsdom has no ClipboardEvent.
class FakeClipboardEvent extends Event {
  readonly clipboardData: unknown;
  constructor(type: string, init: EventInit & { clipboardData?: unknown }) {
    super(type, init);
    this.clipboardData = init.clipboardData;
  }
}
vi.stubGlobal("ClipboardEvent", FakeClipboardEvent);

function paste(text: string, types: string[] = ["text/plain"]): Event {
  const event = new FakeClipboardEvent("paste", {
    bubbles: true,
    cancelable: true,
    clipboardData: { types, getData: (type: string) => (type === "text/plain" ? text : "") },
  });
  document.body.dispatchEvent(event);
  return event;
}

describe("a paste in Normal mode", () => {
  let detach: () => void;
  let inputs: string[];

  beforeEach(() => {
    document.body.replaceChildren();
    state.mode = "normal";
    state.selected = null;
    state.pane = document.createElement("div");
    document.body.append(state.pane);
    inputs = [];
    document.addEventListener("input", (event) => inputs.push((event as InputEvent).inputType));
    detach = attachNormalPaste();
  });

  afterEach(() => detach());

  it("goes into the focused pane's composer at its caret, without focusing it", () => {
    const box = composer("hello world");
    box.setSelectionRange(6, 6);
    const event = paste("big ");
    expect(box.value).toBe("hello big world");
    expect(box.selectionStart).toBe(10);
    expect(event.defaultPrevented).toBe(true);
    expect(inputs).toEqual([]);
    expect(document.activeElement).not.toBe(box);
  });

  it("prefers the composer Escape left selected", () => {
    const other = composer("");
    const selected = composer("draft ");
    selected.setSelectionRange(6, 6);
    state.selected = selected;
    paste("more");
    expect(selected.value).toBe("draft more");
    expect(other.value).toBe("");
  });

  it("replaces the composer's kept selection", () => {
    const box = composer("say old thing");
    box.setSelectionRange(4, 7);
    paste("new");
    expect(box.value).toBe("say new thing");
  });

  it("hands files to the composer's own paste handler and keeps their names out of the text", () => {
    const box = composer("look: ");
    const seen: unknown[] = [];
    box.addEventListener(
      "paste",
      (event) => {
        seen.push((event as ClipboardEvent).clipboardData);
        event.preventDefault();
      },
      { capture: true },
    );
    const event = paste("shot.png", ["text/plain", "Files"]) as ClipboardEvent;
    expect(seen).toEqual([event.clipboardData]);
    expect(event.defaultPrevented).toBe(true);
    expect(box.value).toBe("look: ");
    expect(document.activeElement).not.toBe(box);
  });

  it("falls back to the text when the composer does not take the files", () => {
    const box = composer("");
    const event = paste("some-folder", ["text/plain", "Files"]);
    expect(box.value).toBe("some-folder");
    expect(event.defaultPrevented).toBe(true);
  });

  it("leaves a paste alone outside Normal mode", () => {
    const box = composer("");
    state.mode = "insert";
    const event = paste("text");
    expect(box.value).toBe("");
    expect(event.defaultPrevented).toBe(false);
  });

  it("leaves a paste alone when no composer can take it", () => {
    const event = paste("text");
    expect(event.defaultPrevented).toBe(false);
    const box = composer("");
    box.setAttribute("contenteditable", "false");
    expect(paste("text").defaultPrevented).toBe(false);
  });
});
