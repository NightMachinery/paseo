// YPaseo fork: keep existing modal commands mapped to the current Paseo actions.
import type { ActionRegistry } from "@/actions";
import type { KeyboardShortcutPayload } from "@/keyboard/actions";
import type { KeyboardActionDefinition } from "@/keyboard/keyboard-action-dispatcher";

function relativeAction(group: string, delta: number): string {
  return `${group}.${delta < 0 ? "previous" : "next"}`;
}

export function dispatchBindingAction(
  registry: ActionRegistry,
  id: string,
  payload: KeyboardShortcutPayload,
): boolean {
  switch (id) {
    case "agent.new":
      return registry.dispatch("paseo.project.open");
    case "worktree.new":
      return registry.dispatch("paseo.workspace.new");
    case "shortcuts.dialog.toggle":
      return registry.dispatch("paseo.shortcuts-dialog.toggle");
    case "view.toggle.focus":
      return registry.dispatch("paseo.workspace.focus.toggle");
    case "workspace.tab.close.current":
      return registry.dispatch("paseo.workspace.tab.close-current");
    case "workspace.tab.navigate.relative":
    case "workspace.navigate.relative":
      return payload !== null && "delta" in payload &&
        registry.dispatch(relativeAction(`paseo.${id.replace(".navigate.relative", "")}`, payload.delta));
    case "message-input.action":
      return payload !== null && "kind" in payload &&
        registry.dispatch(`paseo.message-input.${payload.kind}`);
    default: {
      const actionId = id.startsWith("ypaseo.") ? id : `paseo.${id}`;
      const input = payload !== null && "index" in payload ? { index: payload.index } : undefined;
      return registry.dispatch(actionId, input);
    }
  }
}

export function dispatchLegacyAction(registry: ActionRegistry, action: KeyboardActionDefinition): boolean {
  switch (action.id) {
    case "workspace.tab.navigate-index":
      return registry.dispatch("paseo.workspace.tab.navigate.index", { index: action.index });
    case "workspace.tab.navigate-relative":
      return registry.dispatch(relativeAction("paseo.workspace.tab", action.delta));
    case "workspace.tab.open": {
      const base = `paseo.workspace.tab.open.${action.target}`;
      return registry.dispatch(action.target === "pull-request" && action.placement !== "supporting"
        ? `${base}.${action.placement}`
        : base);
    }
    case "workspace.agent.new":
      return registry.dispatch("paseo.workspace.tab.target.agent");
    case "workspace.browser.new":
      return registry.dispatch("paseo.workspace.tab.target.browser");
    default:
      return dispatchBindingAction(registry, action.id, null);
  }
}
