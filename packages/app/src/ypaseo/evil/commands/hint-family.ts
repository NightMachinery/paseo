// YPaseo fork: see YPASEO.md. Only producer-owned metadata belongs here. IDs can
// include arbitrary file paths and titles, so match their fixed parts explicitly.
export const HINT_FAMILIES = [
  "general",
  "navigate",
  "compose",
  "media",
  "menu",
  "close",
  "destructive",
] as const;
export type HintFamily = (typeof HINT_FAMILIES)[number];
export type HintAction = "click" | "menu" | "copy" | "mark";

export interface HintTraits {
  role?: string | null;
  marker?: string;
  testId?: string;
  popup?: boolean;
  menuItem?: boolean;
  expanded?: boolean;
  link?: boolean;
  textBox?: boolean;
}

const danger = [
  /^(?:rewind-menu-(?:trigger|conversation|files|both)|confirm-rewind|outbox-discard|agent-action-archive|workspace-header-archive-workspace|workspace-selection-archive|workspace-label-manager-delete|provider-remove|host-page-remove-host-button|remove-(?:host|connection)-confirm)$/,
  /^(?:subagents-track-archive|sidebar-workspace-archive-button|sidebar-project-menu-remove|sidebar-workspace-menu-archive|voice-model-delete|workspace-scripts-(?:tunnel-)?stop|schedule-menu-delete|review-comment-delete|agent-profile-remove|terminal-profile-remove|settings-browser-profile-remove)-/,
  /^(?:agent-profile-drawer-remove|agent-profile-modal-remove-button|image-comment-remove|workspace-script-.+-stop|script-action-.+-remove)$/,
];
const close = [
  /^workspace-(?:agent|terminal|draft|browser|setup|provider-subagent|commit-diff|working-diff|plugin|new-tab|file)-close-/,
  /^workspace-(?:files|pull_request)-close$/,
  /^workspace-tab-(?:context|menu)-.+-close(?:-(?:others|above|below|left|right))?$/,
  /^(?:sidebar-close|question-form-dismiss|dismiss-failed-startup-settings|(?:tool-call(?:-group)?-sheet|agent-profile-drawer|attachment-lightbox|plugin-surface|mermaid-fullscreen)-close)$/,
];
const ordinary: readonly [RegExp, HintFamily][] = [
  [
    /^(?:combined-model-selector|mode-control|changes-branch-switcher|changes-primary-cta-caret|message-input-attach-button|ypaseo-workspace-activity-button|workspace-tab-switcher-trigger|settings-host-picker|sidebar-hosts-trigger|workspace-base-branch-trigger|(?:schedule|agent-profile)-model-trigger)$/,
    "menu",
  ],
  [
    /^(?:dictation-microphone|image-comment-dictate|voice-voice-mode|audio-play|audio-pause|video-play|video-pause)$/,
    "media",
  ],
  [
    /^(?:sidebar-(?:project|workspace)-row|workspace-tab|subagents-track-row|settings-(?:host-)?section|agent-row)-/,
    "navigate",
  ],
  [/(?:-picker(?:-trigger)?|-menu(?:-trigger)?)$/, "menu"],
  [
    /^(?:file-explorer-row-\d+|diff-(?:folder-.+|tree-file-\d+)-toggle|sheet-header-back|tool-call-open-file|sidebar-(?:settings|sessions|schedules|global-new-workspace)|sidebar-pinned-section-header|settings-back-to-workspace|(?:header|project-settings)-(?:back|forward)-button|changes-(?:open-tab|open-pull-request|jump-to-file))$/,
    "navigate",
  ],
];

export function hintFamily(t: HintTraits, action: HintAction): HintFamily {
  if (action === "menu") return "menu";
  if (action === "copy" || action === "mark") return "general";
  const id = t.testId ?? "";
  if (t.marker === "destructive" || danger.some((pattern) => pattern.test(id)))
    return "destructive";
  if (
    t.marker === "close" ||
    ((id === "workspace-explorer-toggle" || id === "menu-button") && t.expanded) ||
    close.some((pattern) => pattern.test(id))
  )
    return "close";
  const role = roleFamily(t);
  if (role) return role;
  if (t.marker === "compose" || t.marker === "media" || t.marker === "navigate") return t.marker;
  for (const [pattern, family] of ordinary) if (pattern.test(id)) return family;
  if (t.link) return "navigate";
  return t.textBox ? "compose" : "general";
}

function roleFamily(t: HintTraits): HintFamily | null {
  if (
    t.popup ||
    t.menuItem ||
    t.marker === "menu" ||
    /^(menuitem(?:checkbox|radio)?|combobox|option)$/.test(t.role ?? "")
  )
    return "menu";
  if (t.role === "link" || t.role === "tab" || t.role === "treeitem") return "navigate";
  if (t.role === "textbox") return "compose";
  return null;
}
