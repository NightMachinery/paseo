// YPaseo fork: see YPASEO.md. Evil's one stylesheet, ported from agent-desk's keyboard surfaces
// and the evilify skill's references/ui-surfaces.md. Colours come from `--ev-*` custom properties
// that theme-variables.web.tsx fills from the current Paseo theme, so every surface follows all
// of Paseo's themes, light and dark. Mode badge colours are the skill's fixed semantic palette.

import type { Theme } from "@/styles/theme";

export const EVIL_MODELINE_HEIGHT = 26;

export interface EvilThemeTokens {
  colorScheme: "light" | "dark";
  surface: string;
  sunken: string;
  hover: string;
  border: string;
  borderStrong: string;
  text: string;
  muted: string;
  accent: string;
  uiFont: string;
  monoFont: string;
}

export function evilThemeTokens(theme: Theme): { tokens: EvilThemeTokens } {
  return {
    tokens: {
      colorScheme: theme.colorScheme === "light" ? "light" : "dark",
      surface: theme.colors.surface1,
      sunken: theme.colors.surface0,
      hover: theme.colors.surface2,
      border: theme.colors.border,
      borderStrong: theme.colors.borderAccent,
      text: theme.colors.foreground,
      muted: theme.colors.foregroundMuted,
      accent: theme.colors.accent,
      uiFont: theme.fontFamily.ui,
      monoFont: theme.fontFamily.mono,
    },
  };
}

interface ModePalette {
  normal: string;
  insert: string;
  leader: string;
  local: string;
  capture: string;
  raw: string;
}

const LIGHT_MODES: ModePalette = {
  normal: "#2f7d44",
  insert: "#2563eb",
  leader: "#6d28d9",
  local: "#0f766e",
  capture: "#86198f",
  raw: "#475569",
};

const DARK_MODES: ModePalette = {
  normal: "#358c4d",
  insert: "#3b82f6",
  leader: "#7c3aed",
  local: "#0d9488",
  capture: "#a21caf",
  raw: "#64748b",
};

/** The `--ev-*` variables for a theme. */
export function evilVariables(tokens: EvilThemeTokens): string {
  const modes = tokens.colorScheme === "light" ? LIGHT_MODES : DARK_MODES;
  const shadow =
    tokens.colorScheme === "light"
      ? "0 0 0 1px rgba(15,23,42,0.06), 0 12px 32px rgba(15,23,42,0.16)"
      : "0 0 0 1px rgba(0,0,0,0.35), 0 14px 36px rgba(0,0,0,0.5)";
  return `:root{
--ev-surface:${tokens.surface};
--ev-sunken:${tokens.sunken};
--ev-hover:${tokens.hover};
--ev-border:${tokens.border};
--ev-border-strong:${tokens.borderStrong};
--ev-text:${tokens.text};
--ev-muted:${tokens.muted};
--ev-accent:${tokens.accent};
--ev-accent-soft:color-mix(in srgb, ${tokens.accent} 12%, transparent);
--ev-shadow:${shadow};
--ev-ui-font:${tokens.uiFont};
--ev-mono-font:${tokens.monoFont};
--ev-mode-normal:${modes.normal};
--ev-mode-insert:${modes.insert};
--ev-mode-leader:${modes.leader};
--ev-mode-local:${modes.local};
--ev-mode-capture:${modes.capture};
--ev-mode-raw:${modes.raw};
--ev-modeline-h:${EVIL_MODELINE_HEIGHT}px;
}`;
}

export const EVIL_CSS = `
.ev-kbd{font-family:var(--ev-mono-font);font-size:11px;font-weight:550;line-height:1.45;
  white-space:nowrap;display:inline-block;min-width:20px;text-align:center;padding:1px 6px;
  border-radius:5px;border:1px solid var(--ev-border-strong);background:var(--ev-sunken);
  color:var(--ev-text);box-shadow:0 1px 0 var(--ev-border-strong);box-sizing:border-box}
.ev-chord{display:inline-flex;gap:4px;align-items:center}

.ev-modeline{height:var(--ev-modeline-h);flex:0 0 var(--ev-modeline-h);display:flex;
  align-items:center;gap:12px;padding:0 12px 0 0;background:var(--ev-sunken);
  border-top:1px solid var(--ev-border);font:11.5px/1 var(--ev-ui-font);color:var(--ev-muted);
  white-space:nowrap;overflow:hidden;box-sizing:border-box;user-select:none}
.ev-mode{align-self:stretch;display:grid;place-items:center;padding:0 11px;
  font:700 11px/1 var(--ev-mono-font);letter-spacing:0.05em;color:#fff;
  background:var(--ev-mode-normal)}
.ev-mode[data-mode="insert"]{background:var(--ev-mode-insert)}
.ev-mode[data-mode="leader"]{background:var(--ev-mode-leader)}
.ev-mode[data-mode="local"]{background:var(--ev-mode-local)}
.ev-mode[data-mode="capture"]{background:var(--ev-mode-capture)}
.ev-mode[data-mode="raw"]{background:var(--ev-mode-raw)}
.ev-region{font-weight:600;color:var(--ev-text)}
.ev-pill{padding:2px 7px;border-radius:999px;background:var(--ev-hover);color:var(--ev-text);
  font-size:11px}
.ev-pending{font-family:var(--ev-mono-font);font-variant-numeric:tabular-nums;
  color:var(--ev-text);background:var(--ev-accent-soft);border:1px solid var(--ev-accent);
  padding:1px 7px;border-radius:5px}
.ev-pending-label{color:var(--ev-muted);font-family:var(--ev-mono-font)}
.ev-feedback{color:var(--ev-text);overflow:hidden;text-overflow:ellipsis;min-width:0}
.ev-spacer{flex:1}
.ev-cues{display:flex;gap:6px;align-items:center}
.ev-cues .ev-kbd{font-size:10.5px;padding:0 5px;min-width:0}
@media (max-width:900px){.ev-cues{display:none}}

.ev-whichkey{position:fixed;left:0;right:0;bottom:var(--ev-modeline-h);z-index:30000;
  max-height:38vh;overflow:auto;background:var(--ev-surface);
  border-top:1px solid var(--ev-border-strong);box-shadow:0 -10px 28px rgba(0,0,0,0.18);
  font:12.5px/1.4 var(--ev-ui-font);color:var(--ev-text);animation:ev-rise 80ms ease-out}
.ev-wk-head{display:flex;align-items:center;gap:8px;padding:8px 16px;
  border-bottom:1px solid var(--ev-border)}
.ev-wk-title{color:var(--ev-muted)}
.ev-wk-pill{padding:1px 8px;border-radius:999px;background:var(--ev-accent-soft);
  color:var(--ev-mode-local);font-size:11px;font-weight:600}
.ev-wk-controls{margin-left:auto;color:var(--ev-muted);font-size:11px;display:flex;gap:10px;
  align-items:center}
.ev-wk-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(215px,1fr));
  gap:5px 20px;padding:10px 16px 12px}
.ev-wk-row{display:flex;align-items:center;gap:10px;min-width:0}
.ev-wk-key{width:38px;flex:0 0 38px;display:flex;justify-content:flex-end}
.ev-wk-label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.ev-wk-label[data-kind="group"]{color:var(--ev-accent);font-weight:600}

.ev-scrim{position:fixed;inset:0;z-index:30010;background:rgba(0,0,0,0.32);display:flex;
  justify-content:center;align-items:flex-start;padding-top:11vh;box-sizing:border-box}
.ev-palette{width:min(640px,calc(100vw - 32px));background:var(--ev-surface);
  border:1px solid var(--ev-border-strong);border-radius:13px;box-shadow:var(--ev-shadow);
  overflow:hidden;font-family:var(--ev-ui-font);color:var(--ev-text);
  animation:ev-drop 80ms ease-out}
.ev-pal-head{display:flex;align-items:center;gap:10px;padding:12px 14px;
  border-bottom:1px solid var(--ev-border)}
.ev-pal-prompt{font:600 12px/1.4 var(--ev-mono-font);color:var(--ev-accent);
  background:var(--ev-accent-soft);border-radius:6px;padding:2px 8px;white-space:nowrap}
.ev-pal-input{flex:1;min-width:0;border:0;outline:0;background:transparent;
  color:var(--ev-text);font:400 15px/1.4 var(--ev-ui-font)}
.ev-pal-input::placeholder{color:var(--ev-muted)}
.ev-pal-count{font:11px var(--ev-mono-font);font-variant-numeric:tabular-nums;
  color:var(--ev-muted)}
.ev-pal-list{max-height:min(50vh,420px);overflow:auto;padding:6px}
.ev-pal-row{display:flex;align-items:center;gap:10px;min-height:38px;padding:7px 11px;
  border-radius:8px;cursor:pointer;box-sizing:border-box}
.ev-pal-row[data-active="true"]{background:var(--ev-hover);
  box-shadow:inset 3px 0 0 var(--ev-accent)}
.ev-pal-row[data-applies="false"]{opacity:0.65}
.ev-pal-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.ev-pal-label{font-size:13.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ev-pal-id{font:11.5px var(--ev-mono-font);color:var(--ev-muted);overflow:hidden;
  text-overflow:ellipsis;white-space:nowrap}
.ev-pal-keys{display:flex;gap:8px;flex-shrink:0;align-items:center}
.ev-pal-need{font-size:11px;color:var(--ev-muted);border:1px solid var(--ev-border);
  border-radius:999px;padding:1px 8px;white-space:nowrap;max-width:220px;overflow:hidden;
  text-overflow:ellipsis}
.ev-pal-empty{padding:24px 16px;text-align:center;color:var(--ev-muted);font-size:13px}
.ev-pal-foot{padding:7px 14px;border-top:1px solid var(--ev-border);font-size:11px;
  color:var(--ev-muted);background:var(--ev-sunken);display:flex;gap:12px}

.ev-region-line{position:fixed;height:2px;background:var(--ev-accent);z-index:20;
  pointer-events:none;border-radius:2px}
[data-ypaseo-evil-selected="true"]{outline:1.5px dashed var(--ev-accent)!important;
  outline-offset:2px}

@keyframes ev-rise{from{transform:translateY(6px);opacity:0.6}to{transform:none;opacity:1}}
@keyframes ev-drop{from{transform:translateY(-6px);opacity:0.6}to{transform:none;opacity:1}}
@media (prefers-reduced-motion:reduce){.ev-whichkey,.ev-palette{animation:none}}
`;
