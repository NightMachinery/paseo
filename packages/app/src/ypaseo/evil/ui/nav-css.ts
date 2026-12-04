// YPaseo fork: see YPASEO.md. Styles for evil's navigation surfaces: link hint tags, the list
// cursor ring and the status line's list position. Appended to EVIL_CSS by
// theme-variables.web.tsx; only `--ev-*` tokens, except the hint tags, whose fixed amber is the
// evilify skill's (it must read the same over light and dark content).

export const EVIL_NAV_CSS = `
.ev-hints{position:fixed;inset:0;z-index:30030;pointer-events:none}
.ev-hint{position:fixed;transform:translate(-2px,-2px);background:#ffd84a;color:#1c1917;
  border:1px solid #b89200;border-radius:4px;padding:0 4px;
  font:700 11px/1.5 var(--ev-mono-font);letter-spacing:0.04em;text-transform:uppercase;
  box-shadow:0 1px 3px rgba(0,0,0,0.3);white-space:nowrap}
.ev-hint b{color:#b91c1c;font-weight:700}

.ev-cursor-ring{position:fixed;z-index:25;pointer-events:none;box-sizing:border-box;
  border:1.5px solid var(--ev-accent);border-radius:6px;
  box-shadow:0 0 0 2px var(--ev-accent-soft);background:var(--ev-accent-soft)}

.ev-position{font-family:var(--ev-mono-font);font-variant-numeric:tabular-nums;
  color:var(--ev-text)}
`;
