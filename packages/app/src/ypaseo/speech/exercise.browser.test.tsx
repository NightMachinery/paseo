import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { AssistantFileLinkResolverProvider } from "@/assistant-file-links/provider";
import type { ToastApi } from "@/components/toast-host";
import { MarkdownRenderer } from "@/components/markdown/renderer";
import { preloadMarkdownParser } from "react-native-enriched-markdown";
import { ToastApiProvider } from "@/contexts/toast-api-context";
import { buildDraftStoreKey } from "@/stores/draft-keys";
import { useDraftStore } from "@/stores/draft-store";
import { useSessionStore } from "@/stores/session-store";
import type { StreamItem } from "@/types/stream";
import { useOpenedCards } from "./opened-cards";
import { submitAgentInput } from "./submit";

const chat = { serverId: "host", agentId: "reader" };
const draftKey = buildDraftStoreKey(chat);
const toast = { error: () => {} } as unknown as ToastApi;
const FENCE = "```";
const WRITE = `${FENCE}gloss-de-write
Ich | muss | vorsichtig | sein.
- | - | - | -
I | must | careful | be
= I need to be careful.

Wie | viel | kosten | deine | Stiefel?
- | - | - | - | -
how | much | cost | your | boots
= How much are your boots?
@ Anna (thinks)
${FENCE}`;
const BLANK = `${FENCE}gloss-de-blank
Ich | gehe | mit | mein[em] | Hund.
- | - | - | - | -
I | walk | with | my | dog
= I walk my dog.
${FENCE}`;
const ORDER = WRITE.replace("-write", "-order");

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root;
let container: HTMLDivElement;
let rows: StreamItem[];

beforeEach(async () => {
  await preloadMarkdownParser();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  rows = [];
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  useDraftStore.setState({ drafts: {} });
  useOpenedCards.setState({ cards: {}, told: {} });
});

function render(node: ReactNode) {
  act(() =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <ToastApiProvider api={toast}>{node}</ToastApiProvider>
      </QueryClientProvider>,
    ),
  );
}

function show(text: string) {
  rows.push({
    kind: "assistant_message",
    id: "a1",
    messageId: "a1",
    text,
    timestamp: new Date(0),
  } as StreamItem);
  publish();
  // The boxes of a chat are found by the scroll box they are in.
  render(
    <div data-testid="agent-chat-scroll">
      <AssistantFileLinkResolverProvider {...chat} replyId="a1">
        <MarkdownRenderer text={text} />
      </AssistantFileLinkResolverProvider>
    </div>,
  );
}

function publish() {
  useSessionStore.setState({
    sessions: {
      host: { agentStreamTail: new Map([["reader", rows]]), agentStreamHead: new Map() },
    },
  } as never);
}

const all = <T extends HTMLElement = HTMLElement>(testId: string) =>
  Array.from(container.querySelectorAll<T>(`[data-testid="${testId}"]`));
const boxes = () => all<HTMLTextAreaElement>("exercise-box");
const texts = (testId: string) => all(testId).map((element) => element.textContent);
const click = (element: HTMLElement | undefined) =>
  act(() => void element!.dispatchEvent(new MouseEvent("click", { bubbles: true })));

function type(box: HTMLTextAreaElement | undefined, text: string) {
  act(() => {
    box!.focus();
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box, text);
    box!.dispatchEvent(new InputEvent("input", { bubbles: true }));
  });
}

const key = (box: HTMLElement, name: string, init: KeyboardEventInit = {}) =>
  act(
    () =>
      void box.dispatchEvent(
        new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init }),
      ),
  );

/** Until a second press counts as a press of its own (card-press.ts). */
const pause = () => act(() => new Promise((resolve) => setTimeout(resolve, 720)));

const attachments = () => useDraftStore.getState().getDraftInput(draftKey)?.attachments ?? [];

async function send(message: string, fails = false) {
  let sent = "";
  const before = attachments();
  const put = (next: unknown[]) =>
    useDraftStore.getState().updateDraftInput({
      draftKey,
      update: (draft) => ({ ...draft, attachments: next as typeof draft.attachments }),
    });
  await act(async () => {
    await submitAgentInput({
      chat,
      message,
      attachments: before,
      isAgentRunning: false,
      canSubmit: true,
      queueMessage: async () => {},
      submitMessage: async (out) => {
        if (fails) throw new Error("offline");
        sent = out.message;
      },
      clearDraft: () => {},
      setUserInput: () => {},
      setAttachments: put,
      getDraftRevision: () => 0,
      setSendError: () => {},
      setIsProcessing: () => {},
    });
  });
  return sent;
}

it("sends the written sentences with one message, and the help that was used", async () => {
  show(WRITE);
  expect(texts("exercise-prompt")).toEqual(["I need to be careful.", "How much are your boots?"]);
  expect(texts("gloss-speaker")).toEqual(["Anna (thinks): "]);
  expect(container.textContent).not.toContain("Stiefel");
  const [careful, boots] = boxes();
  expect(careful!.placeholder).toBe("Write it in German");
  expect([careful!.spellcheck, careful!.lang, careful!.autocomplete]).toEqual([false, "de", "off"]);
  type(boots, "Wie viel kosten");
  type(careful, "Ich muss vorsichtig sein.");
  key(careful!, "Enter");
  expect(document.activeElement).toBe(boots);
  key(boots!, "Enter", { shiftKey: true });
  expect(document.activeElement).toBe(careful);

  const help = () => all("gloss-reveal")[1];
  click(help());
  expect(texts("gloss-word")).toEqual(["··· how", "··· much", "··· cost", "··· your", "··· boots"]);
  click(all("gloss-word")[4]);
  expect(all("gloss-word")[4]!.textContent).toContain("Stiefel");
  expect(all("exercise-answer")).toHaveLength(0);

  expect(await send("Hello.")).toBe(
    "Hello.\n\n„I need to be careful.“ → Ich muss vorsichtig sein.\n„How much are your boots?“ → Wie viel kosten\n\n---\nOpened: while writing: „Stiefel“",
  );
  expect(boxes()).toHaveLength(0);
  expect(texts("exercise-sent")).toEqual(["Ich muss vorsichtig sein.", "Wie viel kosten"]);
  // Now the answer can be compared, in the place of its bars.
  await pause();
  click(all("gloss-translation")[1]);
  expect(texts("exercise-answer")[0]).toContain("Wie viel kosten deine Stiefel?");
  expect(await send("Next.")).toBe("Next.");
});

it("keeps the text when sending fails or a command goes out, and lets it be written again", async () => {
  show(WRITE);
  type(boxes()[0], "Ich");
  expect(await send("/compact")).toBe("/compact");
  expect(boxes()[0]!.value).toBe("Ich");
  await send("", true);
  expect(boxes()[0]!.value).toBe("Ich");
  expect(await send("")).toBe("„I need to be careful.“ → Ich\n\n---\nOpened: nothing");
  expect(boxes()).toHaveLength(1);
  click(all("gloss-show-text")[0]);
  expect(boxes().map(({ value }) => value)).toEqual(["Ich", ""]);
  type(boxes()[0], "");
  expect(attachments()).toEqual([]);
});

it("puts boxes into a sentence, and covers only the missing words", async () => {
  show(BLANK);
  expect(texts("exercise-prompt")[0]).toBe("IchgehemitmeinHund.");
  expect(container.textContent).not.toMatch(/meinem|walk/);
  expect(all("gloss-play-slow")).toHaveLength(0);
  type(boxes()[0], "en");
  click(all("gloss-reveal")[0]);
  expect(all("gloss-word")[0]!.textContent).toContain("Ich");
  expect(all("gloss-word")[3]!.textContent).not.toContain("mein");
  // A double press opens one step.
  click(all("gloss-reveal")[0]);
  expect(all("exercise-answer")).toHaveLength(0);
  await pause();
  click(all("gloss-reveal")[0]);
  expect(texts("exercise-answer")[0]).toContain("Ich gehe mit meinem Hund.");
  expect(await send("")).toBe(
    "„Ich gehe mit mein___ Hund.“ → en\n\n---\nOpened: while writing: all of „Ich gehe mit mein___ Hund.“",
  );
});

it("writes a word that is picked, and takes it out again", () => {
  show(ORDER);
  const chip = (word: string) =>
    all("exercise-chip").find((element) => element.textContent === word);
  click(chip("Ich"));
  click(chip("muss"));
  expect(boxes()[0]!.value).toBe("Ich muss");
  click(chip("Ich"));
  expect(boxes()[0]!.value).toBe("muss");
  expect(document.activeElement).not.toBe(boxes()[0]);
});

it("shows what another device answered, but not what was answered before", () => {
  const says = (id: string, text: string) => ({ kind: "user_message", id, text }) as StreamItem;
  rows.push(says("u0", "„How much are your boots?“ → Was kosten sie?"));
  show(WRITE);
  expect(boxes()).toHaveLength(2);
  rows.push(says("u1", "„I need to be careful.“ → Ich bin vorsichtig."));
  publish();
  // The chat's rows mount again when it is opened.
  render(null);
  render(
    <AssistantFileLinkResolverProvider {...chat} replyId="a1">
      <MarkdownRenderer text={WRITE} />
    </AssistantFileLinkResolverProvider>,
  );
  expect(texts("exercise-sent")).toEqual(["Ich bin vorsichtig."]);
  expect(boxes()).toHaveLength(1);
});
