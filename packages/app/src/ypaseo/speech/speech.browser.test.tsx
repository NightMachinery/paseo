import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ToastApiProvider } from "@/contexts/toast-api-context";
import type { ToastApi } from "@/components/toast-host";
import { MarkdownRenderer } from "@/components/markdown/renderer";
import { preloadMarkdownParser } from "react-native-enriched-markdown";
import { AssistantFileLinkResolverProvider } from "@/assistant-file-links/provider";
import { buildDraftStoreKey } from "@/stores/draft-keys";
import { useDraftStore } from "@/stores/draft-store";
import { useOpenedCards } from "@/ypaseo/speech/opened-cards";
import { createElementClipboardContent } from "@/assistant-selection-copy/content.web";

import { findRenderedMatches } from "@/agent-stream/chat-find/ranges.web";
import { WordQuestionPill } from "./word-question-pill";
import { wordQuestionLine } from "./word-question";
import { isWordQuestion } from "./word-question-schema";

interface Command {
  command: string;
  args?: Record<string, unknown>;
}

let root: Root;
let container: HTMLDivElement;
let commands: Command[];
let finish: ((outcome: string) => void) | null;
let errors: unknown[];

beforeEach(async () => {
  commands = [];
  errors = [];
  finish = null;
  // The desktop bridge on a Mac, without the sound.
  Object.assign(window, {
    paseoDesktop: {
      platform: "darwin",
      invoke: (command: string, args?: Record<string, unknown>) => {
        commands.push({ command, args });
        if (command !== "ypaseo_speak") return Promise.resolve();
        return new Promise((resolve) => (finish = resolve));
      },
    },
  });
  await preloadMarkdownParser();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => finish?.("stopped"));
  act(() => root.unmount());
  container.remove();
  useDraftStore.setState({ drafts: {} });
  useOpenedCards.setState({ cards: {}, told: {} });
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, "paseoDesktop");
});

const toast = { error: (message: unknown) => errors.push(message) } as unknown as ToastApi;

function render(node: ReactNode) {
  act(() =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <ToastApiProvider api={toast}>{node}</ToastApiProvider>
      </QueryClientProvider>,
    ),
  );
}

const all = (testId: string) =>
  Array.from(container.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`));
const spoken = () =>
  commands.filter(({ command }) => command === "ypaseo_speak").map((c) => c.args);
const click = (element: HTMLElement | undefined, init?: MouseEventInit) =>
  act(() => void element!.dispatchEvent(new MouseEvent("click", { bubbles: true, ...init })));

it("speaks the label of a say link in prose, bold, a list and a table", async () => {
  render(
    <MarkdownRenderer
      text={[
        "He says **[„Guten Morgen!“](say:de)** to all.",
        "",
        "- [Bis **bald**](say:de-DE)",
        "",
        "| a | b |",
        "|---|---|",
        "| [Hola](say:es) | [not a language](say:?) |",
      ].join("\n")}
    />,
  );
  const buttons = all("say-link-button");
  expect(buttons).toHaveLength(3);
  expect(spoken()).toEqual([]);
  for (const button of buttons) click(button);
  expect(spoken()).toEqual([
    { text: "Guten Morgen!", language: "de", speed: "slow" },
    { text: "Bis bald", language: "de-DE", speed: "slow" },
    { text: "Hola", language: "es", speed: "slow" },
  ]);
  expect(container.textContent).toContain("not a language");
  expect(container.querySelector("a")).toBeNull();
});

it("stops on a second press and plays at natural speed on Shift or a right click", () => {
  render(<MarkdownRenderer text="[Danke](say:de)" />);
  const button = () => all("say-link-button")[0]!;
  click(button());
  expect(button().getAttribute("aria-label")).toBe("Stop");
  click(button());
  expect(commands.at(-1)?.command).toBe("ypaseo_stop_speaking");
  expect(button().getAttribute("aria-label")).toBe("Play slowly");
  click(button(), { shiftKey: true });
  expect(spoken().at(-1)).toMatchObject({ speed: "natural" });
  click(button());
  expect(commands.at(-1)?.command).toBe("ypaseo_stop_speaking");
  act(
    () =>
      void button().dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
      ),
  );
  expect(spoken().at(-1)).toMatchObject({ speed: "natural" });
});

it("says when there is no voice for the language", async () => {
  render(<MarkdownRenderer text="[Saluton](say:eo)" />);
  click(all("say-link-button")[0]);
  await act(async () => finish!("no-voice"));
  expect(errors).toEqual(["No voice for “eo” on this device or a connected Mac"]);
});

const inChat = (text: string, replyId = "reply") => (
  <AssistantFileLinkResolverProvider
    serverId="host"
    agentId="reader"
    replyId={replyId}
    client={null}
  >
    <MarkdownRenderer text={text} />
  </AssistantFileLinkResolverProvider>
);

const GLOSS = "Guten | Morgen!\nˈɡuːtn̩ | ˈmɔʁɡn̩\ngood | morning\n= A greeting.";
const card = (mode = "") => `\`\`\`gloss-de${mode}\n${GLOSS}\n\`\`\``;

it("shows a gloss in order and speaks the sentence or one word", () => {
  render(<MarkdownRenderer text={card("-open")} />);
  expect(all("gloss-card")[0]!.innerText.replace(/\s+/g, " ").trim()).toBe(
    "1× Guten Morgen! [ˈɡuːtn̩ ˈmɔʁɡn̩] A greeting. Guten ˈɡuːtn̩ good Morgen! ˈmɔʁɡn̩ morning",
  );
  click(all("gloss-play-slow")[0]);
  click(all("gloss-play-natural")[0]);
  click(all("gloss-word")[1]);
  expect(spoken()).toEqual([
    { text: "Guten Morgen!", language: "de", speed: "slow" },
    { text: "Guten Morgen!", language: "de", speed: "natural" },
    { text: "Morgen", language: "de", speed: "slow" },
  ]);
  expect(createElementClipboardContent(container)?.plainText).toBe(
    "Guten Morgen!\n\n[ˈɡuːtn̩ ˈmɔʁɡn̩]\n\nA greeting.",
  );
});

it("waits for each meaning on plain cards, the translation apart from the words", () => {
  let now = 0;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  render(<div data-message-text="true">{inChat(card())}</div>);
  expect(container.textContent).toContain("Guten Morgen!");
  for (const secret of ["greeting", "good", "morning"])
    expect(container.innerHTML).not.toContain(secret);
  const translation = () => all("gloss-translation")[0]!;
  expect(translation().getAttribute("aria-label")).toBe("Show the translation");
  const size = () => JSON.stringify(all("gloss-card")[0]!.getBoundingClientRect());
  const before = size();
  click(translation());
  expect(container.textContent).toContain("A greeting.");
  expect(findRenderedMatches(container, "greeting")).toHaveLength(1);
  expect(size()).toBe(before);
  for (const secret of ["good", "morning"]) expect(container.innerHTML).not.toContain(secret);
  click(all("gloss-word")[1]);
  expect(container.textContent).toContain("morning");
  expect(container.innerHTML).not.toContain("good");
  now += 700;
  click(translation());
  expect(container.innerHTML).not.toContain("greeting");
  expect(container.textContent).toContain("morning");
  render(inChat(card().replace("= A greeting.", "")));
  expect(all("gloss-translation")).toHaveLength(0);
});

const listening = card("-hidden").replace("= A greeting.", "+ Mor·gen\n= A greeting.");
it("uncovers one piece per press, then IPA, then meaning, without leaking the rest", () => {
  let now = 0;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  render(<div data-message-text="true">{inChat(listening)}</div>);
  const box = () => all("gloss-word")[1]!;
  const piece = (index: number) => all("gloss-piece")[index]!;
  const main = () => all("gloss-reveal")[0]!;
  const secret = (...secrets: string[]) => {
    for (const text of secrets) {
      expect(all("gloss-card")[0]!.outerHTML).not.toContain(text);
      expect(findRenderedMatches(container, text)).toHaveLength(0);
      expect(createElementClipboardContent(container)?.plainText ?? "").not.toContain(text);
    }
  };
  expect(box().getAttribute("aria-label")).toBe("Covered word 2 of 2");
  secret("Morgen", "Guten", "ˈmɔʁɡn̩", "greeting", "morning");
  expect(all("gloss-piece").map((part) => part.textContent)).toEqual(["···", "···"]);
  expect(piece(1).getAttribute("aria-label")).toBe("Covered word 2 of 2, part 2 of 2");
  const [first, second] = [piece(0), piece(1)].map((part) => part.getBoundingClientRect().width);
  expect(first).toBeCloseTo(second!, 0);
  click(piece(0));
  expect(all("gloss-piece").map((part) => part.textContent)).toEqual(["Mor", "···"]);
  expect(piece(0).getAttribute("aria-label")).toBe("Mor, part 1 of 2");
  secret("gen!", "ˈmɔʁɡn̩", "morning", "Guten");
  click(piece(1), { metaKey: true });
  expect(marks()).toEqual([]);
  expect(piece(1).textContent).toBe("···");
  click(piece(1));
  expect(all("gloss-piece")).toHaveLength(0);
  expect(box().textContent).toContain("Morgen!");
  expect(box().textContent).toContain("ˈmɔʁɡn̩");
  secret("morning", "Guten");
  click(box());
  expect(box().textContent).toContain("morning");
  expect(spoken().map((args) => args?.text)).toEqual(["Morgen", "Morgen", "Morgen"]);
  click(main());
  expect(spoken().at(-1)?.text).toBe("Guten");
  expect(container.textContent).toContain("Guten Morgen!");
  expect(findRenderedMatches(container, "Guten Morgen!")).toHaveLength(1);
  expect(all("gloss-show-text")).toHaveLength(0);
  secret("greeting", "good");
  click(main());
  secret("greeting");
  now += 700;
  click(main());
  expect(container.textContent).toContain("A greeting.");
  secret("good");
  now += 700;
  click(main());
  secret("Mor", "Guten", "ˈmɔʁɡn̩", "greeting", "morning");
});

it("opens the segments in any order, and the button the first one still covered", () => {
  render(inChat(listening.replace("Mor·gen", "Mo·r·gen")));
  const parts = () => all("gloss-piece").map((part) => part.textContent);
  click(all("gloss-piece")[2]);
  expect(parts()).toEqual(["···", "···", "gen!"]);
  // An open one only plays the word again.
  click(all("gloss-piece")[2], { shiftKey: true });
  expect(parts()).toEqual(["···", "···", "gen!"]);
  expect(spoken().map((args) => args?.text)).toEqual(["Morgen", "Morgen"]);
  const main = all("gloss-reveal")[0];
  click(main);
  expect(container.textContent).toContain("Guten");
  click(main);
  expect(parts()).toEqual(["Mo", "···", "gen!"]);
  expect(container.innerHTML).not.toContain("morning");
});

it("does not point out the same word in a second listening card", () => {
  render(inChat(`${listening}\n\n${listening.replace("Morgen!", "Abend!")}`));
  const other = all("gloss-card")[1]!;
  const changes = new MutationObserver(() => {});
  changes.observe(other, { attributes: true, childList: true, subtree: true });
  click(all("gloss-word")[0]);
  expect(changes.takeRecords()).toEqual([]);
  expect(other.outerHTML).not.toContain("Guten");
  changes.disconnect();
});

it("marks only a whole word and keeps its sentence out of the pill", async () => {
  render(inChat(listening));
  const box = all("gloss-word")[0]!;
  pointer(box, "pointerdown");
  await act(() => new Promise((resolve) => setTimeout(resolve, 600)));
  pointer(box, "pointerup");
  click(box);
  expect(marks()).toEqual([]);
  expect(spoken()).toEqual([]);
  click(box, { ctrlKey: true });
  expect(marks()).toEqual([]);
  click(box);
  click(box, { metaKey: true });
  const question = marks().find(isWordQuestion)!;
  expect(wordQuestionLine(question)).toBe("Please explain „Guten“ in „Guten Morgen!“");
  render(<WordQuestionPill question={question} index={0} disabled={false} onRemove={vi.fn()} />);
  expect(container.innerHTML).toContain("Guten");
  expect(container.innerHTML).not.toContain("Morgen");
});

it("shows the whole text without meanings and remembers it only for its reply", () => {
  const reply = (id: string) => inChat(listening, id);
  render(reply("one"));
  click(all("gloss-show-text")[0]);
  expect(container.textContent).toContain("Guten Morgen!");
  expect(container.innerHTML).not.toContain("greeting");
  expect(container.innerHTML).not.toContain("morning");
  expect(spoken()).toEqual([]);
  render(null);
  render(reply("two"));
  expect(container.innerHTML).not.toContain("Guten");
  render(null);
  render(reply("one"));
  expect(container.textContent).toContain("Guten Morgen!");
  expect(all("gloss-reveal")[0]!.textContent).toBe("Show the translation");
});

it("steps through the first incomplete word and can hide directly without a translation", () => {
  render(inChat(listening.replace("= A greeting.", "")));
  const main = () => all("gloss-reveal")[0]!;
  click(main());
  click(main());
  expect(container.textContent).toContain("Mor···");
  click(main());
  expect(main().textContent).toBe("Hide again");
  expect(spoken().map((args) => args?.text)).toEqual(["Guten", "Morgen", "Morgen"]);
});

it("keeps back only what a quiz asks, and gives away one word at a time", () => {
  let now = 100;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  render(inChat(card("-quiz")));
  expect(container.textContent).toContain("Guten Morgen!");
  const translation = () => all("gloss-translation")[0]!;
  expect(translation().getAttribute("aria-label")).toBe("Guess first, then show the translation");
  for (const secret of ["greeting", "good", "morning"])
    expect(container.innerHTML).not.toContain(secret);
  click(all("gloss-word")[1]);
  expect(container.textContent).toContain("morning");
  expect(container.innerHTML).not.toContain("good");
  render(null);
  render(inChat(card("-quiz")));
  expect(container.textContent).toContain("morning");
  expect(container.innerHTML).not.toContain("good");
  click(translation());
  expect(container.textContent).toContain("A greeting.");
  expect(container.innerHTML).not.toContain("good");
  now += 700;
  click(translation());
  expect(container.innerHTML).not.toContain("greeting");
});

it("does not render a finished card again while another part of the message changes", () => {
  const seen = () => all("gloss-word")[0]!;
  render(<MarkdownRenderer streaming text={`${card()}\n\nMore`} />);
  const before = seen();
  const mutations = new MutationObserver(() => {});
  mutations.observe(all("gloss-card")[0]!, { subtree: true, childList: true, attributes: true });
  for (const more of ["More te", "More text", "More text.\n\nAnd more"])
    render(<MarkdownRenderer streaming text={`${card()}\n\n${more}`} />);
  expect(seen()).toBe(before);
  expect(mutations.takeRecords()).toEqual([]);
  mutations.disconnect();
});

it("names the speaker above the sentence, in every mode and in a copy", () => {
  const said = (mode = "") => card(mode).replace("\n= ", "\n@ Anna\n= ");
  render(<MarkdownRenderer text={said()} />);
  expect(all("gloss-speaker")[0]!.textContent!.trim()).toBe("Anna:");
  expect(createElementClipboardContent(container)?.plainText).toMatch(/^Anna: Guten Morgen!\n/);
  render(<MarkdownRenderer text={said("-hidden")} />);
  expect(all("gloss-speaker")).toHaveLength(1);
  expect(container.innerHTML).not.toContain("Guten");
  render(<MarkdownRenderer text={card()} />);
  expect(all("gloss-speaker")).toHaveLength(0);
});

const marks = () =>
  Object.values(useDraftStore.getState().drafts).flatMap((draft) => draft.input.attachments);
const pointer = (element: HTMLElement, type: string, x = 0) =>
  act(
    () =>
      void element.dispatchEvent(
        new PointerEvent(type, { bubbles: true, button: 0, clientX: x, clientY: 0 }),
      ),
  );

it("marks a word to ask about without speaking it or giving a quiz away", () => {
  render(inChat(card("-quiz").replace("Morgen!", "Abend!").replace("morning", "evening")));
  const word = () => all("gloss-word")[1]!;
  click(word(), { metaKey: true });
  expect(marks()).toEqual([{ kind: "word_question", text: "Abend", sentence: "Guten Abend!" }]);
  expect(all("gloss-word-mark")).toHaveLength(1);
  expect(word().getAttribute("aria-label")).toContain("marked to ask about");
  expect(container.innerHTML).not.toContain("evening");
  expect(spoken()).toEqual([]);
  click(word(), { metaKey: true });
  expect(marks()).toEqual([]);
  expect(all("gloss-word-mark")).toHaveLength(0);
});

const grammarOf = (sentence: string) => ({
  kind: "word_question",
  text: sentence,
  sentence: null,
  grammar: true,
});

it("asks for the grammar of a sentence in every mode, speaking and opening nothing", () => {
  const toggle = () => all("gloss-grammar")[0]!;
  for (const mode of ["", "-open", "-quiz"]) {
    render(inChat(card(mode), mode));
    const shown = container.textContent;
    expect(toggle().getAttribute("aria-pressed")).toBe("false");
    click(toggle());
    expect(marks()).toEqual([grammarOf("Guten Morgen!")]);
    expect(toggle().getAttribute("aria-pressed")).toBe("true");
    expect(all("gloss-grammar-mark")).toHaveLength(1);
    expect(all("gloss-word-mark")).toHaveLength(0);
    click(toggle());
    expect(marks()).toEqual([]);
    expect(container.textContent).toBe(shown);
  }
  expect(spoken()).toEqual([]);
  expect(useOpenedCards.getState().cards).toEqual({});
});

it("lets a listening card ask for its grammar once its text is seen", () => {
  let now = 0;
  vi.spyOn(Date, "now").mockImplementation(() => (now += 1000));
  render(inChat(listening));
  const toggle = () => all("gloss-grammar")[0]!;
  // Another card may ask about the same sentence. This one must not tell that it is the same.
  act(() =>
    useDraftStore.getState().updateDraftInput({
      draftKey: buildDraftStoreKey({ serverId: "host", agentId: "reader" }),
      update: (draft) => ({ ...draft, attachments: [grammarOf("Guten Morgen!") as never] }),
    }),
  );
  expect(toggle().getAttribute("aria-pressed")).toBe("false");
  expect(toggle().getAttribute("aria-disabled")).toBe("true");
  click(toggle());
  expect(marks()).toHaveLength(1);
  click(all("gloss-show-text")[0]);
  expect(toggle().getAttribute("aria-pressed")).toBe("true");
  click(all("gloss-reveal")[0]);
  click(all("gloss-reveal")[0]);
  expect(container.textContent).not.toContain("Guten");
  expect(toggle().getAttribute("aria-pressed")).toBe("true");
  click(toggle());
  expect(marks()).toEqual([]);
  expect(toggle().getAttribute("aria-disabled")).toBe("true");
});

it("keeps a quick second press on the last piece away from the grammar", () => {
  render(inChat(listening));
  const at = { clientX: 40, clientY: 40 };
  for (let i = 0; i < 2; i++) click(all("gloss-word")[1], at);
  click(all("gloss-word")[0], at);
  click(all("gloss-grammar")[0], at);
  expect(marks()).toEqual([]);
  click(all("gloss-reveal")[0], { clientX: 80, clientY: 40 });
  click(all("gloss-grammar")[0], { clientX: 80, clientY: 40 });
  expect(marks()).toEqual([]);
});

it("marks a play link held down, and not one the pointer moves across", async () => {
  render(inChat("[Danke](say:de)"));
  const button = () => all("say-link-button")[0]!;
  const hold = async (x: number) => {
    pointer(button(), "pointerdown");
    pointer(button(), "pointermove", x);
    await act(() => new Promise((resolve) => setTimeout(resolve, 600)));
    pointer(button(), "pointerup", x);
  };
  await hold(40);
  expect(marks()).toEqual([]);
  await hold(2);
  click(button());
  expect(marks()).toEqual([{ kind: "word_question", text: "Danke", sentence: null }]);
  expect(spoken()).toEqual([]);
  expect(button().getAttribute("aria-label")).toContain("marked to ask about");
  click(button(), { metaKey: true });
  expect(marks()).toEqual([]);
});

const CUT = "Die | Haus·tür.\ndiː | ˈhaʊ̯stüːɐ̯\nthe | house·door = front door\n= A sentence.";
const cutCard = (mode: string) => `\`\`\`gloss-de${mode}\n${CUT}\n\`\`\``;
const partTexts = () => all("gloss-piece").map((part) => part.textContent);

it("shows the parts of a cut word, and covers what each and the whole mean", () => {
  let now = 0;
  vi.spyOn(Date, "now").mockImplementation(() => (now += 1000));
  render(inChat(cutCard("-quiz")));
  const whole = () => all("gloss-whole")[0]!;
  expect(container.textContent).not.toContain("Haus·tür");
  expect(partTexts()).toEqual(["Haus···", "tür.···"]);
  expect(whole().textContent).toBe("···");
  expect(all("gloss-word")[1]!.textContent).toContain("ˈhaʊ̯stüːɐ̯");
  for (const secret of ["house", "door", "front"])
    expect(container.innerHTML).not.toContain(secret);
  click(all("gloss-piece")[1]);
  expect(partTexts()).toEqual(["Haus···", "tür.door"]);
  expect(all("gloss-piece")[1]!.getAttribute("aria-label")).toBe("tür., part 2 of 2, door");
  expect(whole().textContent).toBe("···");
  click(whole());
  expect(whole().textContent).toBe("front door");
  expect(container.innerHTML).not.toContain("house");
  expect(spoken().map((args) => args?.text)).toEqual(["Haustür", "Haustür"]);
  // Nothing is left to open there: a press stops what is playing.
  click(whole());
  expect(commands.at(-1)?.command).toBe("ypaseo_stop_speaking");
});

it("opens a part of a listening card in two steps, and the whole meaning apart", () => {
  let now = 0;
  vi.spyOn(Date, "now").mockImplementation(() => (now += 1000));
  render(inChat(cutCard("-hidden")));
  expect(partTexts()).toEqual(["······", "······"]);
  click(all("gloss-piece")[0]);
  expect(partTexts()).toEqual(["Haus···", "······"]);
  click(all("gloss-piece")[0], { metaKey: true });
  expect(marks()).toEqual([]);
  click(all("gloss-piece")[0]);
  expect(partTexts()).toEqual(["Haushouse", "······"]);
  click(all("gloss-whole")[0]);
  expect(all("gloss-whole")[0]!.textContent).toBe("front door");
  expect(all("gloss-whole")[0]!.getAttribute("aria-label")).toBe("Covered word 2 of 2, front door");
  expect(container.innerHTML).not.toContain("tür");
  // The button opens spellings only.
  click(all("gloss-reveal")[0]);
  click(all("gloss-reveal")[0]);
  expect(partTexts()).toEqual(["Haushouse", "tür.···"]);
  expect(all("gloss-reveal")[0]!.textContent).toBe("Show the translation");
  for (const button of ["gloss-whole", "gloss-word", "gloss-piece"])
    click(all(button).at(-1), { metaKey: true });
  expect(marks()).toEqual([{ kind: "word_question", text: "Haustür", sentence: "Die Haustür." }]);
  expect(all("gloss-word-mark")).toHaveLength(1);
});

it("shows everything about a cut word on an open card", () => {
  render(inChat(cutCard("-open")));
  expect(partTexts()).toEqual(["Haushouse", "tür.door"]);
  expect(all("gloss-whole")[0]!.textContent).toBe("front door");
  click(all("gloss-whole")[0]);
  expect(spoken().map((args) => args?.text)).toEqual(["Haustür"]);
  expect(createElementClipboardContent(container)?.plainText).toBe(
    "Die Haustür.\n\n[diː ˈhaʊ̯stüːɐ̯]\n\nA sentence.",
  );
});
