// YPaseo fork: see YPASEO.md (read-only tools).
import type { BuiltInToolName } from "../server/agent/tools/tool-metadata.js";
import type { PaseoToolDefinition } from "../server/agent/tools/types.js";

/**
 * The tools that only read, all the way down. Codex runs a tool marked `readOnlyHint` without
 * asking anyone, so add one only after reading everything it calls, on a connected host too.
 *
 * These read, but not only, and stay unmarked:
 * - `get_agent_activity` resumes the agent's provider when its history is not stored.
 * - `inspect_provider` can open a provider session in the given folder.
 * - `list_providers` and `list_models` can start the providers' own programs, and so can
 *   `list_profiles`, for the usage figures it adds.
 * - `capture_terminal` and the `browser_*` tools can show secrets.
 */
const READ_ONLY_TOOLS: ReadonlySet<string> = new Set<BuiltInToolName>([
  "get_agent_status",
  "inspect_schedule",
  "list_agents",
  "list_apps",
  "list_hosts",
  "list_pending_permissions",
  "list_schedules",
  "list_terminals",
  "list_workspace_scripts",
  "list_workspaces",
  "schedule_logs",
]);

/** What to spread into a tool's MCP registration. A plugin's tool is never marked. */
export function readOnlyAnnotations(tool: Pick<PaseoToolDefinition, "name" | "group">): {
  annotations?: { readOnlyHint: true };
} {
  return tool.group !== "plugin" && READ_ONLY_TOOLS.has(tool.name)
    ? { annotations: { readOnlyHint: true } }
    : {};
}
