import { expect, it } from "vitest";
import type { AgentManagerEvent } from "../server/agent/agent-manager.js";
import { createCardWatch } from "./card-watch.js";

const CARD = "```gloss-de-hidden\nDer | Zug\n-\nthe | train\n```";

function watch(wants = () => true) {
  const cards: string[] = [];
  const listen = createCardWatch({
    wants,
    onCard: (card) => cards.push(card.map(({ text, words }) => [text, ...words!].join("/")).join()),
  });
  const send = (event: object, agentId = "a") =>
    listen({ type: "agent_stream", agentId, event } as unknown as AgentManagerEvent);
  const write = (text: string, messageId = "m", agentId?: string) =>
    send({ type: "timeline", item: { type: "assistant_message", text, messageId } }, agentId);
  return { cards, send, write };
}

it("sees a card once its last line is there, however the text is cut", () => {
  const { cards, write } = watch();
  for (const char of `Look:\n\n${CARD}`) {
    expect(cards).toEqual([]);
    write(char);
  }
  expect(cards).toEqual(["Der Zug/Der/Zug"]);
  write(`\n\nAnd:\n${CARD}\n${CARD.replace("Zug", "Bus")}\nEnd`);
  expect(cards.slice(1)).toEqual(["Der Zug/Der/Zug", "Der Bus/Der/Bus"]);
});

it("passes over other code, and a card that is quoted in it", () => {
  const { cards, write } = watch();
  write(`\`\`\`ts\nx\n\`\`\`\n\`\`\`\`md\n${CARD}\n\`\`\`\`\n~~~gloss-de\nJa\n~~~`);
  expect(cards).toEqual(["Ja/Ja"]);
});

it("starts anew with every reply, and keeps the chats apart", () => {
  const { cards, send, write } = watch();
  write("```gloss-de\nnever");
  write("```gloss-de\nHallo", "m", "b");
  send({ type: "timeline", item: { type: "tool_call" } });
  write(CARD);
  write("\n```", "m", "b");
  expect(cards).toEqual(["Der Zug/Der/Zug", "Hallo/Hallo"]);
});

it("leaves a reply alone that began before an app asked for sound", () => {
  let wanted = false;
  const { cards, write } = watch(() => wanted);
  write("```ts\nx\n");
  wanted = true;
  write(`\`\`\`\n${CARD}`);
  expect(cards).toEqual([]);
  write(CARD, "next");
  expect(cards).toHaveLength(1);
});
