// YPaseo fork: see YPASEO.md (old recordings). A Codex that keeps its threads in files, as the real
// one does: a fork before the first turn is empty, and injected items come after its own setup.
import { appendFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { RawItem } from "./items.js";

const META = "internal_chat_message_metadata_passthrough";

const RATE = 8000;

export function wav(seconds: number): string {
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(RATE, 28);
  return `data:audio/wav;base64,${Buffer.concat([head, Buffer.alloc(seconds * RATE - 44)]).toString("base64")}`;
}

export function spoken(turn: string, path: string, seconds: number): RawItem {
  return {
    type: "message",
    role: "user",
    content: [
      { type: "input_text", text: "look at this" },
      { type: "input_text", text: `<audio name=[Audio #1] path="${path}">` },
      { type: "input_audio", audio_url: wav(seconds) },
      { type: "input_text", text: "</audio>" },
    ],
    [META]: {
      turn_id: turn,
      content_item_kinds: ["user.text", "audio.wrapper", "user.audio", "audio.wrapper"],
      content_item_metadata: ["user", "harness", "user", "harness"].map((type) => ({
        provenance: { type },
      })),
    },
  };
}

export const answer = (text: string): RawItem => ({
  type: "message",
  role: "assistant",
  content: [{ type: "output_text", text }],
});
export const reasoning = (): RawItem => ({ type: "reasoning", encrypted_content: "x" });

const setup = (): RawItem[] => [
  { type: "additional_tools", role: "developer" },
  { type: "message", role: "developer", content: [{ type: "input_text", text: "rules" }] },
  {
    type: "message",
    role: "user",
    content: [{ type: "input_text", text: "<environment_context/>" }],
    [META]: { content_item_kinds: ["environment.context"] },
  },
];

interface FakeThread {
  path: string;
  ordinal: number;
  turns: string[];
  rows: { item: unknown; turnId: string }[];
}

export class FakeCodex {
  readonly threads = new Map<string, FakeThread>();
  readonly calls: string[] = [];
  constructor(private readonly dir: string) {}

  private async write(thread: FakeThread, type: string, payload: RawItem, metadata?: object) {
    const row = { ordinal: thread.ordinal++, type, payload, ...(metadata ? { metadata } : {}) };
    await appendFile(thread.path, `${JSON.stringify(row)}\n`);
  }

  async create(id: string): Promise<void> {
    const thread = { path: join(this.dir, `rollout-${id}.jsonl`), ordinal: 0, turns: [], rows: [] };
    await writeFile(thread.path, "");
    this.threads.set(id, thread);
    await this.write(thread, "session_meta", { id });
  }

  private async begin(thread: FakeThread) {
    if (thread.ordinal > 1) return;
    for (const item of setup()) await this.write(thread, "response_item", item);
  }

  async turn(threadId: string, turnId: string, messageId: string, items: RawItem[]): Promise<void> {
    const thread = this.threads.get(threadId)!;
    await this.begin(thread);
    await this.write(thread, "event_msg", { type: "task_started", turn_id: turnId });
    for (const [index, item] of items.entries())
      await this.write(
        thread,
        "response_item",
        item,
        index === 0 ? { user_input_order: 1 } : undefined,
      );
    await this.write(thread, "event_msg", { type: "task_complete", turn_id: turnId });
    thread.turns.push(turnId);
    thread.rows.push({ item: { type: "userMessage", id: messageId }, turnId });
  }

  /** What Codex leaves behind when it drops recordings or sums a chat up. */
  async compact(threadId: string, history: RawItem[]): Promise<void> {
    await this.write(this.threads.get(threadId)!, "compacted", {
      replacement_history: history,
      replacement_history_metadata: history.map(() => ({ client_authored: false })),
    });
  }

  async request(method: string, params?: unknown): Promise<unknown> {
    const input = params as Record<string, unknown>;
    const thread = this.threads.get(String(input.threadId));
    this.calls.push(method);
    if (!thread) throw new Error(`no thread ${String(input.threadId)}`);
    switch (method) {
      case "thread/read":
        return { thread: { id: input.threadId, historyMode: "paginated", path: thread.path } };
      case "thread/turns/list":
        return { data: thread.turns.slice(0, 1).map((id) => ({ id })) };
      case "thread/items/list":
        return { data: thread.rows, nextCursor: null };
      case "thread/fork": {
        if (input.beforeTurnId !== thread.turns[0]) throw new Error("not before the first turn");
        const id = `fork-${this.threads.size}`;
        await this.create(id);
        return {
          thread: { id, sessionId: id, forkedFromId: input.threadId, turns: [] },
          model: "gpt-hears",
          modelProvider: "openai",
          serviceTier: null,
          cwd: "/work",
          runtimeWorkspaceRoots: [],
          instructionSources: [],
          approvalPolicy: "on-request",
          approvalsReviewer: null,
          sandbox: { type: "workspaceWrite", networkAccess: false },
          activePermissionProfile: null,
          reasoningEffort: null,
        };
      }
      case "thread/inject_items":
        await this.begin(thread);
        for (const item of input.items as RawItem[])
          await this.write(thread, "response_item", item);
        return {};
      default:
        throw new Error(`unexpected ${method}`);
    }
  }
}
