// YPaseo fork: see YPASEO.md (voice messages).
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import type { AgentSnapshotPayload } from "@getpaseo/protocol/messages";
import { resolveDisplayModel } from "../commands/agent/display-model.js";

type Agent = Pick<AgentSnapshotPayload, "provider" | "cwd" | "model" | "runtimeInfo">;
type Snapshots = Pick<DaemonClient, "getProvidersSnapshot">;

/** Whether an agent's model hears recordings, as its provider lists it. Null when it does not say. */
export async function hearsAudio(client: Snapshots, agent: Agent): Promise<boolean | null> {
  const { entries } = await client.getProvidersSnapshot({ cwd: agent.cwd });
  const models = entries.find(({ provider }) => provider === agent.provider)?.models ?? [];
  const id = resolveDisplayModel(agent);
  const model = id
    ? models.find((each) => each.id === id || each.aliases?.includes(id))
    : (models.find(({ isDefault }) => isDefault) ?? models[0]);
  return model?.inputModalities?.includes("audio") ?? null;
}
