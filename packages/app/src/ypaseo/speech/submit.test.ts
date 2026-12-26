import { beforeEach, expect, it, vi } from "vitest";
import { buildDraftStoreKey } from "@/stores/draft-keys";
import { useSessionStore } from "@/stores/session-store";
import type { StreamItem } from "@/types/stream";
import { useOpenedCards } from "./opened-cards";
import { submitAgentInput, withCardLines } from "./submit";
import { wordQuestionLine } from "./word-question";
import type { WordQuestion } from "./word-question-schema";

const word: WordQuestion = {
  kind: "word_question",
  text: "heute",
  sentence: "Der Zug fährt heute nicht.",
};
const link: WordQuestion = { kind: "word_question", text: "der Bahnhof", sentence: null };
const image = { kind: "image", metadata: { id: "i" } };

it("sends the marks as lines after the message, by every way out, and keeps the draft's own", () => {
  type Submission = Parameters<typeof withCardLines>[0];
  const [submitMessage, queueMessage, record] = [vi.fn(), vi.fn(), vi.fn()];
  const attachments = [word, image, link];
  const input = {
    message: "Next.",
    attachments,
    submitMessage,
    queueMessage,
    outbox: { record },
  } as unknown as Submission;
  const wrapped = withCardLines(input, "Opened: nothing");
  const sent = { message: "Next.", attachments } as never;
  void wrapped.submitMessage(sent);
  wrapped.queueMessage(sent);
  void wrapped.outbox!.record(sent);
  const expected = {
    message: `Next.\n\n${wordQuestionLine(word)}\n${wordQuestionLine(link)}\nOpened: nothing`,
    attachments: [image],
  };
  for (const out of [submitMessage, queueMessage, record])
    expect(out).toHaveBeenCalledWith(expected);
  expect(wrapped).toMatchObject({ message: "Next.", attachments });
});

it("sends marks without a message of their own", () => {
  const submitMessage = vi.fn();
  const wrapped = withCardLines({ submitMessage } as never, null);
  void wrapped.submitMessage({ message: "", attachments: [link] } as never);
  expect(submitMessage).toHaveBeenCalledWith({ message: wordQuestionLine(link), attachments: [] });
});

const chat = { serverId: "host", agentId: "reader" };
const card = (mode: string, words: string, meanings = words) =>
  `\`\`\`gloss-de${mode}\n${words}\n-\n${meanings}\n\`\`\``;
const STAIRS = "Der | Schlüssel | liegt | unter | der | alten | Treppe | im | Hof.";
const COFFEE = "Ich | möchte | einen | Kaffee.";
const TEXT = [
  "Listen.",
  card("", "Guten | Morgen!"),
  card("-hidden", STAIRS),
  card("-quiz", COFFEE),
  card("-hidden", "Danke!"),
].join("\n\n");

let rows: StreamItem[];
const row = (kind: "user_message" | "assistant_message", id: string, text: string) =>
  ({ kind, id, messageId: id, text, timestamp: new Date(0) }) as StreamItem;

function show(...items: StreamItem[]) {
  rows = items;
  useSessionStore.setState({
    sessions: {
      host: { agentStreamTail: new Map([["reader", rows]]), agentStreamHead: new Map() },
    },
  } as never);
}

/** What pressing the button of a card, or a word of a quiz, keeps. */
function open(reply: string, hides: "text" | "meaning", sentence: string, wordAt?: number) {
  const place = wordAt === undefined ? [] : [wordAt];
  const key = JSON.stringify([buildDraftStoreKey(chat), reply, hides, sentence, ...place]);
  useOpenedCards.setState(({ parts }) => ({ parts: { ...parts, [key]: true } }));
  return () => useOpenedCards.setState(({ parts }) => ({ parts: { ...parts, [key]: false } }));
}

/** Sends a message and returns it as the host gets it. */
async function send(message: string, { fails = false, to = chat as typeof chat | null } = {}) {
  let sent = "";
  await submitAgentInput({
    chat: to,
    message,
    attachments: [] as unknown[],
    isAgentRunning: false,
    canSubmit: true,
    queueMessage: async () => {},
    submitMessage: async (out) => {
      if (fails) throw new Error("offline");
      sent = out.message;
    },
    clearDraft: () => {},
    setUserInput: () => {},
    setAttachments: () => {},
    getDraftRevision: () => 0,
    setSendError: () => {},
    setIsProcessing: () => {},
  });
  return sent;
}

const line = async () => (await send("Next.")).replace("Next.", "").trim();

beforeEach(() => {
  useOpenedCards.setState({ parts: {}, told: {} });
  show(row("user_message", "u1", "Go"), row("assistant_message", "a1", TEXT));
});

// docs/ypaseo-speech.md promises this wording to the agents that read it.
it("ends a message with what was opened", async () => {
  expect(await send("Next.")).toBe("Next.\n\nOpened: nothing");
});

it("names the opened cards and words in the reply's order, a long sentence by its first words", async () => {
  open("a1", "meaning", "Ich möchte einen Kaffee.", 3);
  open("a1", "text", "Der Schlüssel liegt unter der alten Treppe im Hof.");
  expect(await line()).toBe("Opened: „Der Schlüssel liegt unter der alten …“, „Kaffee“");
});

it("names a card and not its words, and keeps what was closed again", async () => {
  open("a1", "meaning", "Ich möchte einen Kaffee.", 1);
  open("a1", "meaning", "Ich möchte einen Kaffee.")();
  expect(await line()).toBe("Opened: „Ich möchte einen Kaffee.“");
});

it("says when every card was opened", async () => {
  open("a1", "text", "Der Schlüssel liegt unter der alten Treppe im Hof.");
  open("a1", "meaning", "Ich möchte einen Kaffee.");
  open("a1", "text", "Danke!");
  expect(await line()).toBe("Opened: all 3");
});

it("tells it once, also while the first message still waits in a queue", async () => {
  await line();
  expect(await line()).toBe("");
  show(...rows, row("user_message", "u2", "Next."), row("assistant_message", "a2", "Fine."));
  expect(await line()).toBe("");
  show(...rows, row("assistant_message", "a3", card("-hidden", "Danke!")));
  open("a1", "text", "Danke!");
  expect(await line()).toBe("Opened: nothing");
});

it("says nothing about a reply that was answered elsewhere, or without such cards", async () => {
  show(...rows, row("user_message", "u2", "From another device"));
  expect(await line()).toBe("");
  show(row("assistant_message", "a4", card("", "Danke!")));
  expect(await line()).toBe("");
  expect(await send("Hello", { to: null })).toBe("Hello");
});

it("tells it with the next message when this one fails or is a command", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  await send("Next.", { fails: true });
  expect(await send("/compact")).toBe("/compact");
  show(...rows, row("user_message", "u2", "/compact"));
  expect(await line()).toBe("Opened: nothing");
});
