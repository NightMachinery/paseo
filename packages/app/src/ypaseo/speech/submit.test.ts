import { beforeEach, expect, it, vi } from "vitest";
import { queryClient } from "@/data/query-client";
import { buildDraftStoreKey } from "@/stores/draft-keys";
import { useSessionStore } from "@/stores/session-store";
import type { StreamItem } from "@/types/stream";
import { CLOSED, uncover } from "./card-state";
import { parseGloss, type GlossMode } from "@getpaseo/protocol/ypaseo/gloss/gloss";
import { answerKey, questionOf } from "./missing-ipa";
import { cardKey, openedSchema, useOpenedCards } from "./opened-cards";
import { submitAgentInput, withCardLines } from "./submit";
import { wordQuestionLine } from "./word-question";
import type { WordQuestion } from "./word-question-schema";

const word: WordQuestion = {
  kind: "word_question",
  text: "heute",
  sentence: "Der Zug fährt heute nicht.",
};
const link: WordQuestion = { kind: "word_question", text: "der Bahnhof", sentence: null };
const grammar: WordQuestion = {
  kind: "word_question",
  text: "Der Zug fährt heute nicht.",
  sentence: null,
  grammar: true,
};
const image = { kind: "image", metadata: { id: "i" } };

it("sends the marks as lines after the message, by every way out, and keeps the draft's own", () => {
  type Submission = Parameters<typeof withCardLines>[0];
  const [submitMessage, queueMessage, record] = [vi.fn(), vi.fn(), vi.fn()];
  const attachments = [word, image, grammar, link];
  const input = {
    message: "Next.",
    attachments,
    submitMessage,
    queueMessage,
    outbox: { record },
  } as unknown as Submission;
  const wrapped = withCardLines(input, { lines: ["Opened: nothing"], answers: [] });
  const sent = { message: "Next.", attachments } as never;
  void wrapped.submitMessage(sent);
  wrapped.queueMessage(sent);
  void wrapped.outbox!.record(sent);
  const expected = {
    message: `Next.\n\n---\n${wordQuestionLine(word)}\nPlease explain the grammar of „Der Zug fährt heute nicht.“\n${wordQuestionLine(link)}\nOpened: nothing`,
    attachments: [image],
  };
  for (const out of [submitMessage, queueMessage, record])
    expect(out).toHaveBeenCalledWith(expected);
  expect(wrapped).toMatchObject({ message: "Next.", attachments });
});

it("sends marks without a message of their own", () => {
  const submitMessage = vi.fn();
  const wrapped = withCardLines({ submitMessage } as never, { lines: [], answers: [] });
  void wrapped.submitMessage({ message: "", attachments: [link] } as never);
  expect(submitMessage).toHaveBeenCalledWith({ message: wordQuestionLine(link), attachments: [] });
});

it("takes what was said along as files, numbered after those the reader added", () => {
  const file = (id: string) => ({
    type: "uploaded_file",
    id,
    fileName: `${id}.wav`,
    mimeType: "audio/wav",
    size: 1,
    path: `/uploads/${id}.wav`,
    role: "audio",
  });
  const answer = (prompt: string, text: string, id?: string) =>
    ({
      kind: "exercise_answer",
      card: prompt,
      prompt,
      answers: [text],
      ...(id ? { recording: { id, seconds: 2, file: file(id) } } : {}),
    }) as never;
  // A dictation that goes out as a recording is one of the attachments, last when sent at once.
  const dictation = { ...file("song"), transcript: "Weiter.", durationMs: 900 };
  const own = { kind: "file", attachment: dictation };
  const picture = { kind: "file", attachment: { ...file("x"), role: "image" } };
  const answers = [
    answer("Eins.", "", "one"),
    answer("Two.", "Zwei"),
    answer("Drei.", "", "three"),
  ];
  const submitMessage = vi.fn();
  const wrapped = withCardLines({ submitMessage } as never, { lines: [], answers });
  void wrapped.submitMessage({ message: "", attachments: [...answers, own, picture] } as never);
  expect(submitMessage).toHaveBeenCalledWith({
    message: "„Eins.“ → (spoken, recording 2)\n„Two.“ → Zwei\n„Drei.“ → (spoken, recording 3)",
    attachments: [
      own,
      picture,
      { kind: "file", attachment: file("one") },
      { kind: "file", attachment: file("three") },
    ],
  });
});

const chat = { serverId: "host", agentId: "reader" };
const card = (mode: string, words: string, meanings = words) =>
  `\`\`\`gloss-de${mode}\n${words}\n-\n${meanings}\n= A translation.\n\`\`\``;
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

type Action = Parameters<typeof uncover>[2];
/** An action, or a word and which of its pieces. */
type Step = Action | [word: number, piece: number | "whole"];

function practice(mode: GlossMode, source: string, ...steps: Step[]) {
  const gloss = parseGloss(source, "de", mode);
  const key = cardKey(buildDraftStoreKey(chat), "a1", mode, gloss.sentence);
  useOpenedCards.setState(({ cards }) => {
    // As gloss-card.tsx does: only a listening card covers its text.
    const start = { ...(cards[key] ?? CLOSED), ...(mode === "hidden" ? {} : { text: true }) };
    const state = steps.reduce<typeof CLOSED>(
      (previous, step) =>
        Array.isArray(step) ? uncover(previous, gloss, ...step) : uncover(previous, gloss, step),
      start,
    );
    return { cards: { ...cards, [key]: state } };
  });
}

/** Sends a message and returns it as the host gets it. */
async function send(
  message: string,
  { fails = false, to = chat as typeof chat | null, attachments = [] as unknown[] } = {},
) {
  let sent = "";
  await submitAgentInput({
    chat: to,
    message,
    attachments,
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

const line = async () => (await send("Next.")).replace(/^Next\.(\n\n---\n)?/, "");

beforeEach(() => {
  queryClient.clear();
  useOpenedCards.setState({ cards: {}, told: {} });
  show(row("user_message", "u1", "Go"), row("assistant_message", "a1", TEXT));
});

// docs/ypaseo-speech.md promises this wording to the agents that read it.
it("ends a message with what was opened", async () => {
  expect(await send("Next.")).toBe("Next.\n\n---\nOpened: nothing");
});

const RIDE = "Die | Zugfahrt | endet.";
const DOOR = "Die | Haustür | hier.";
const QUESTION = "Wo | ist | der | Schlüssel?";
const doorSource = DOOR + "\n-\nthe | front door | here\n+ Haus·tür";
const stairsSource = STAIRS + "\n-\n- | - | - | - | - | - | stairs";
function reply(...blocks: string[]) {
  show(row("assistant_message", "a1", blocks.join("\n\n")));
}

it("reports a meaning once across cards and ignores plain and open cards", async () => {
  reply(
    card("-quiz", STAIRS),
    card("-hidden", "Treppe | dort."),
    card("", RIDE),
    card("-open", COFFEE),
  );
  practice("plain", RIDE + "\n-\nthe | journey | ends", 1);
  practice("quiz", stairsSource, 6);
  practice("hidden", "Treppe | dort.", 0);
  expect(await line()).toBe("Opened: „Treppe“");
});

it("reports partial words and sentences completed piece by piece, even after hiding", async () => {
  reply(card("-hidden", DOOR), card("-hidden", QUESTION));
  practice("hidden", doorSource, 1, "hide");
  practice("hidden", QUESTION, 1, 0, 2, 3, "hide");
  expect(await line()).toBe("Opened: only the text of „Haustür“, „Wo ist der Schlüssel?“");
});

it("tells the meaning of a part from that of the whole word", async () => {
  const words = "Die | Haus·tür | ist | er·wischt.";
  const meanings = "the | house·door = front door | is | -·caught = managed to catch";
  const source = `${words}\n${meanings}`;
  const opened = async (mode: "hidden" | "quiz", ...steps: Step[]) => {
    useOpenedCards.setState({ cards: {}, told: {} });
    reply(`\`\`\`gloss-de-${mode}\n${source}\n= A translation.\n\`\`\``);
    practice(mode, source, ...steps);
    return line();
  };
  expect(await opened("quiz", [1, 1])).toBe("Opened: „tür“ in „Haustür“");
  expect(await opened("quiz", [1, 0], [1, 1], [1, "whole"])).toBe(
    "Opened: „Haustür“, the parts of „Haustür“",
  );
  // The only part with a meaning is not all of them.
  expect(await opened("quiz", [3, 0], [3, 1])).toBe("Opened: „wischt“ in „erwischt“");
  expect(await opened("hidden", [1, 1], [3, 0], "hide")).toBe(
    "Opened: only the text of „Haustür“, „erwischt“",
  );
  expect(await opened("hidden", [1, 1], [1, 1], [3, 0], "hide")).toBe(
    "Opened: „tür“ in „Haustür“; only the text of „erwischt“",
  );
  expect(await opened("hidden", [1, "whole"])).toBe("Opened: „Haustür“");
});

it("keeps a translation and a word of it, then the text alone", async () => {
  reply(card("-hidden", STAIRS), card("-hidden", DOOR));
  practice("hidden", stairsSource, "text", 6, "translate", "hide");
  practice("hidden", doorSource, 1);
  expect(await line()).toBe(
    "Opened: „Der Schlüssel liegt unter der alten …“, „Treppe“; only the text of „Haustür“",
  );
});

it.each([false, true])("counts translations separately from words (%s)", async (meaning) => {
  const others = Array.from({ length: 7 }, (_, i) => `Gleis | ${i}.`);
  reply(card("-hidden", STAIRS), ...others.map((words) => card("-quiz", words)));
  practice("hidden", stairsSource, "text", "translate");
  if (meaning) practice("hidden", stairsSource, 6);
  for (const words of others) practice("quiz", words, "translate", "hide");
  expect(await line()).toBe(meaning ? "Opened: all 8, „Treppe“" : "Opened: all 8");
});

it("never counts a missing translation as open", async () => {
  reply(card("-hidden", QUESTION).replace("= A translation.", ""), card("-quiz", COFFEE));
  practice("hidden", QUESTION, "text", "hide");
  practice("quiz", COFFEE, "translate");
  expect(await line()).toBe(
    "Opened: „Ich möchte einen Kaffee.“; only the text of „Wo ist der Schlüssel?“",
  );
});

it("loads Y 14 parts, retaining closed history and open words without saving parts", async () => {
  const key = (mode: string, words: string, ...index: number[]) =>
    JSON.stringify([buildDraftStoreKey(chat), "a1", mode, words.replaceAll(" | ", " "), ...index]);
  const loaded = openedSchema.parse({
    parts: {
      [key("text", STAIRS)]: true,
      [key("meaning", COFFEE)]: false,
      [key("meaning", COFFEE, 3)]: true,
      bad: true,
    },
    told: {},
  });
  expect(loaded).not.toHaveProperty("parts");
  expect(loaded.cards[key("hidden", STAIRS)]).toMatchObject({ text: true, translation: true });
  expect(loaded.cards[key("quiz", COFFEE)]).toMatchObject({
    translation: false,
    words: { 3: { meaning: true } },
  });
  useOpenedCards.setState(loaded);
  expect(await line()).toBe(
    "Opened: „Der Schlüssel liegt unter der alten …“, „Ich möchte einen Kaffee.“, „Kaffee“",
  );
});

it("tells it once, also while the first message still waits in a queue", async () => {
  await line();
  expect(await line()).toBe("");
  show(...rows, row("user_message", "u2", "Next."), row("assistant_message", "a2", "Fine."));
  expect(await line()).toBe("");
  show(...rows, row("assistant_message", "a3", card("-hidden", "Danke!")));
  practice("hidden", "Danke!", "text", "translate");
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

const NAME = "Ich | heiße | Sara.";
/** The host's program was asked about a card on the screen, and knows no names. */
function asked(...sources: string[]) {
  for (const source of sources) {
    const question = questionOf(parseGloss(source, "de"), "de");
    const ipa = question.words.map((cell) => (cell.includes("Sara") ? "" : "ɪ"));
    queryClient.setQueryData(answerKey(chat.serverId, question), { ipa });
  }
}

// docs/ypaseo-speech.md promises this wording too.
it("names the words that had no pronunciation, each of them once", async () => {
  const [given, unseen] = ["Das | ist | Sara /ˈzaːʁa/.", "Wo | ist | Sara | Petersen?"];
  reply(...[NAME, "Sara! | –", given].map((words) => card("", words)), card("-open", unseen));
  asked(NAME, "Sara! | –", given);
  expect(await line()).toBe("No IPA: „Sara“");
  expect(await line()).toBe("");
});

it("names no word that is still covered", async () => {
  asked(NAME);
  reply(card("-hidden", NAME));
  practice("hidden", NAME, 0);
  expect(await line()).toBe("Opened: only the text of „Ich“");
  useOpenedCards.setState({ told: {} });
  practice("hidden", NAME, 2);
  const both = "Opened: only the text of „Ich“, „Sara“\nNo IPA: „Sara“";
  vi.spyOn(console, "error").mockImplementation(() => {});
  await send("Next.", { fails: true });
  expect(await line()).toBe(both);

  reply(card("-write", NAME));
  useOpenedCards.setState({ told: {} });
  expect(await line()).toBe("");
  const key = cardKey(buildDraftStoreKey(chat), "a1", "write", "Ich heiße Sara.");
  const answer = { kind: "exercise_answer", card: key, prompt: "My name.", answers: ["Ich bin."] };
  expect(await send("", { attachments: [answer] })).toBe(
    "„My name.“ → Ich bin.\n\n---\nOpened: nothing\nNo IPA: „Sara“",
  );
});
