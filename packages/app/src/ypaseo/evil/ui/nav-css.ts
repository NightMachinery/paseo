// YPaseo fork: see YPASEO.md. Styles for evil's navigation surfaces: link hint tags, the list
// cursor ring and the status line's list position. Appended to EVIL_CSS by
// theme-variables.web.tsx, which also supplies the family colors.

export const EVIL_NAV_CSS = `
.ev-hints{position:fixed;inset:0;z-index:30030;pointer-events:none}
.ev-hint{position:fixed;display:flex;align-items:center;justify-content:center;box-sizing:border-box;
  height:18px;color:var(--ev-hint-ink);font:700 11px/1 var(--ev-mono-font);
  text-transform:uppercase;white-space:nowrap}
.ev-hint svg{position:absolute;inset:0}
.ev-hint span{position:relative}
.ev-hint b{color:var(--ev-hint-prefix);font-weight:700;text-decoration:underline}

.ev-cursor-ring{position:absolute;inset:1px 2px;z-index:1;pointer-events:none;box-sizing:border-box;
  border:1.5px solid var(--ev-accent);border-radius:6px;
  box-shadow:0 0 0 2px var(--ev-accent-soft);background:var(--ev-accent-soft)}

[data-ypaseo-speech-cursor]{outline:2px solid var(--ev-accent);outline-offset:2px;border-radius:6px}

.ev-position{font-family:var(--ev-mono-font);font-variant-numeric:tabular-nums;
  color:var(--ev-text)}
`;
