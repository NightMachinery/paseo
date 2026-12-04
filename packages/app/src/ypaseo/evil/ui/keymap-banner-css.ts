// YPaseo fork: see YPASEO.md. The keymap problems banner: a thin row above the status line, in the
// layout (so it pushes content up instead of covering it), tinted with the accent.

export const KEYMAP_BANNER_CSS = `
.ev-keyerr{flex:0 0 auto;display:flex;align-items:flex-start;gap:10px;padding:4px 8px 4px 10px;
  background:linear-gradient(var(--ev-accent-soft),var(--ev-accent-soft)),var(--ev-sunken);
  border-top:1px solid var(--ev-border);box-shadow:inset 3px 0 0 var(--ev-accent);
  font:12px/18px var(--ev-ui-font);color:var(--ev-text);box-sizing:border-box;min-width:0}
.ev-keyerr-body{flex:1;min-width:0;display:flex;flex-direction:column}
.ev-keyerr-head{display:flex;gap:8px;align-items:baseline;min-width:0;white-space:nowrap}
.ev-keyerr-title{font-weight:650;flex:0 0 auto}
.ev-keyerr-path{font-family:var(--ev-mono-font);font-size:11.5px;color:var(--ev-muted);
  overflow:hidden;text-overflow:ellipsis;min-width:0}
.ev-keyerr-note{color:var(--ev-muted);flex:0 0 auto}
.ev-keyerr-line{font-family:var(--ev-mono-font);font-size:11.5px;white-space:nowrap;
  overflow:hidden;text-overflow:ellipsis}
.ev-keyerr-more{color:var(--ev-muted)}
.ev-keyerr-hide{flex:0 0 auto;display:flex;gap:6px;align-items:center;color:var(--ev-muted);
  font-size:11.5px;white-space:nowrap}
.ev-keyerr-hide .ev-kbd{font-size:10.5px;padding:0 5px;min-width:0}
.ev-keyerr-close{all:unset;cursor:pointer;display:grid;place-items:center;width:18px;height:18px;
  border-radius:4px;color:var(--ev-muted);font:14px/1 var(--ev-ui-font)}
.ev-keyerr-close:hover{background:var(--ev-hover);color:var(--ev-text)}
.ev-keyerr-close:focus-visible{outline:2px solid var(--ev-accent);outline-offset:1px}
`;
