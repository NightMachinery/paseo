// YPaseo fork: see YPASEO.md. The stylesheet of evil's M-x palette and its four help views, after
// the evilify skill's references/ui-surfaces.md and agent-desk's Keys component. Only the `--ev-*`
// theme variables (evil-css.ts), so every Paseo theme, light and dark, works.

export const EVIL_PALETTE_CSS = `
.ev-scrim{position:fixed;inset:0;z-index:30010;background:rgba(0,0,0,0.32);display:flex;
  justify-content:center;align-items:flex-start;padding-top:11vh;box-sizing:border-box}
.ev-scrim[data-ypaseo-evil-placement="center"]{align-items:center;padding:4vh 0}
/* The status line stays clear of the scrim: its badge and messages belong to the open view. */
body:has(.ev-modeline) .ev-scrim{bottom:var(--ev-modeline-h)}
.ev-palette{width:min(640px,calc(100vw - 32px));background:var(--ev-solid);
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
.ev-pal-list{height:min(50vh,420px);overflow:auto;padding:6px;box-sizing:border-box}
.ev-pal-row{display:flex;align-items:center;gap:10px;min-height:38px;padding:7px 11px;
  border-radius:8px;cursor:pointer;box-sizing:border-box}
.ev-pal-row[data-active="true"]{background:var(--ev-hover);
  box-shadow:inset 3px 0 0 var(--ev-accent)}
.ev-pal-row[data-applies="false"]{opacity:0.65}
.ev-pal-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.ev-pal-label{font-size:13.5px;line-height:1.4;overflow:hidden;text-overflow:ellipsis;
  white-space:nowrap}
.ev-pal-hit{background:transparent;color:var(--ev-accent);font-weight:650}
.ev-pal-meta{display:flex;gap:8px;align-items:center;min-width:0;font-size:12px;
  color:var(--ev-muted)}
.ev-pal-id{font:11.5px var(--ev-mono-font);color:var(--ev-muted);overflow:hidden;
  text-overflow:ellipsis;white-space:nowrap}
.ev-pal-detail{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ev-pal-tag{font:600 10px/1.5 var(--ev-mono-font);letter-spacing:0.04em;
  text-transform:uppercase;color:var(--ev-muted);border:1px solid var(--ev-border);
  border-radius:4px;padding:0 5px}
.ev-pal-keys{display:flex;gap:8px;flex-shrink:0;align-items:center}
.ev-pal-need{font-size:11px;color:var(--ev-muted);border:1px solid var(--ev-border);
  border-radius:999px;padding:1px 8px;white-space:nowrap;max-width:240px;overflow:hidden;
  text-overflow:ellipsis}
.ev-pal-tag[data-kind="workspace"],.ev-pal-tag[data-kind="tab"],.ev-pal-tag[data-kind="agent"]{
  color:var(--ev-accent);border-color:color-mix(in srgb, var(--ev-accent) 35%, transparent)}
.ev-pal-status{display:inline-flex;align-items:center;gap:6px;font-size:11px;
  color:var(--ev-muted);border:1px solid var(--ev-border);border-radius:999px;padding:1px 8px;
  white-space:nowrap}
.ev-pal-status::before{content:"";width:6px;height:6px;border-radius:50%;
  background:var(--ev-muted)}
.ev-pal-status[data-bucket="running"]::before{background:var(--ev-mode-insert)}
.ev-pal-status[data-bucket="needs_input"]::before,
.ev-pal-status[data-bucket="attention"]::before{background:var(--ev-accent)}
.ev-pal-status[data-bucket="failed"]::before{background:var(--ev-mode-capture)}
.ev-pal-empty{padding:24px 16px;text-align:center;color:var(--ev-muted);font-size:13px}
.ev-pal-foot{padding:7px 14px;border-top:1px solid var(--ev-border);font-size:11px;
  color:var(--ev-muted);background:var(--ev-sunken);display:flex;gap:14px;flex-wrap:wrap}

.ev-or{color:var(--ev-muted);padding:0 3px;font-size:11px}
.ev-keylist{display:inline-flex;flex-wrap:wrap;align-items:center;row-gap:3px}
.ev-keygroup{display:contents}
.ev-keyalt{display:inline-flex;align-items:center;white-space:nowrap}

.ev-help{background:var(--ev-solid);border:1px solid var(--ev-border-strong);
  border-radius:14px;box-shadow:var(--ev-shadow);display:flex;flex-direction:column;
  max-height:84vh;overflow:hidden;font:12.5px/1.4 var(--ev-ui-font);color:var(--ev-text);
  outline:none;animation:ev-drop 80ms ease-out;box-sizing:border-box}
.ev-help[data-size="wide"]{width:min(1000px,calc(100vw - 32px))}
.ev-help[data-size="medium"]{width:min(780px,calc(100vw - 32px))}
.ev-help[data-size="narrow"]{width:min(520px,calc(100vw - 32px))}
.ev-help-head{display:flex;align-items:center;gap:12px;padding:14px 20px 12px;
  border-bottom:1px solid var(--ev-border)}
.ev-help-titles{display:flex;flex-direction:column;gap:2px;min-width:0}
.ev-help-title{margin:0;font-size:15px;font-weight:650;color:var(--ev-text)}
.ev-help-sub{color:var(--ev-muted);font-size:12px}
.ev-help-controls{margin-left:auto;display:flex;gap:12px;align-items:center;flex-wrap:wrap;
  justify-content:flex-end;color:var(--ev-muted);font-size:11px}
.ev-help-filter{display:flex;align-items:center;gap:8px;padding:8px 20px;
  border-bottom:1px solid var(--ev-border);background:var(--ev-sunken)}
.ev-help-filter input{flex:1;min-width:0;border:1px solid var(--ev-border);border-radius:7px;
  background:var(--ev-surface);color:var(--ev-text);font:13px/1.4 var(--ev-ui-font);
  padding:5px 9px;outline:none}
.ev-help-filter input:focus{border-color:var(--ev-accent);
  box-shadow:0 0 0 2px var(--ev-accent-soft)}
.ev-help-filter input::placeholder{color:var(--ev-muted)}
.ev-help-body{overflow:auto;flex:1;min-height:0}
.ev-help-foot{padding:9px 20px;border-top:1px solid var(--ev-border);font-size:11px;
  color:var(--ev-muted);background:var(--ev-sunken);line-height:1.9}
.ev-help-foot .ev-kbd{font-size:10.5px}
.ev-mono{font-family:var(--ev-mono-font)}

.ev-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px;
  padding:16px 20px}
/* A card is one grid, so its keys share a column: as wide as its widest keys (104 px at least),
   and every description starts on the same rail. */
.ev-card{border:1px solid var(--ev-border);border-radius:10px;padding:12px 14px;
  background:var(--ev-sunken);display:grid;grid-template-columns:minmax(104px,max-content) 1fr;
  column-gap:12px;align-content:start}
.ev-card-title{grid-column:1/-1;margin:0 0 7px;padding-bottom:6px;
  border-bottom:1px solid var(--ev-border);font-size:11px;font-weight:700;letter-spacing:0.05em;
  text-transform:uppercase;color:var(--ev-accent)}
.ev-card-row{display:contents}
.ev-card-row>*{padding:3.5px 0;align-self:center}
.ev-card-row .ev-kbd{background:var(--ev-surface)}

.ev-bind-section{padding:6px 20px 12px}
.ev-bind-section+.ev-bind-section{border-top:1px solid var(--ev-border)}
.ev-bind-map{display:flex;align-items:center;gap:8px;margin:10px 0 4px;font-size:13px;
  font-weight:650}
.ev-bind-here{font-size:10.5px;font-weight:600;color:var(--ev-mode-local);
  background:var(--ev-accent-soft);border-radius:999px;padding:1px 8px}
.ev-bind-group{margin:8px 0 3px;font-size:11px;font-weight:700;letter-spacing:0.05em;
  text-transform:uppercase;color:var(--ev-accent)}
.ev-bind-row{display:grid;grid-template-columns:minmax(150px,auto) 1fr auto;gap:12px;
  align-items:center;padding:3px 0;min-height:24px}
.ev-bind-label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ev-bind-side{display:flex;gap:8px;align-items:center;justify-content:flex-end;min-width:0}
.ev-bind-id{font:11.5px var(--ev-mono-font);color:var(--ev-muted);white-space:nowrap}
.ev-bind-mark{font-size:10.5px;color:var(--ev-text);background:var(--ev-accent-soft);
  border:1px solid var(--ev-accent);border-radius:999px;padding:0 7px;white-space:nowrap}
.ev-bind-row[data-removed="true"] .ev-keylist{text-decoration:line-through;opacity:0.6}
.ev-bind-row[data-removed="true"] .ev-bind-label{color:var(--ev-muted)}
.ev-bind-empty{padding:28px 20px;text-align:center;color:var(--ev-muted);font-size:13px}

.ev-desc{padding:16px 20px 18px;display:flex;flex-direction:column;gap:12px}
.ev-desc-chord .ev-kbd{font-size:13px;padding:2px 9px}
.ev-desc-name{display:flex;flex-direction:column;gap:3px}
.ev-desc-label{font-size:15px;font-weight:650}
.ev-desc-text{color:var(--ev-text);margin:0}
.ev-desc-muted{color:var(--ev-muted);margin:0}
.ev-desc-status{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.ev-desc-pill{font-size:11px;font-weight:600;border-radius:999px;padding:2px 9px}
.ev-desc-pill[data-ok="true"]{color:var(--ev-mode-normal);
  background:color-mix(in srgb, var(--ev-mode-normal) 14%, transparent)}
.ev-desc-pill[data-ok="false"]{color:var(--ev-text);background:var(--ev-hover);
  border:1px solid var(--ev-border-strong)}
.ev-desc-section{display:flex;flex-direction:column;gap:5px}
.ev-desc-heading{font-size:11px;font-weight:700;letter-spacing:0.05em;
  text-transform:uppercase;color:var(--ev-muted)}
.ev-desc-list{display:grid;grid-template-columns:auto 1fr;gap:5px 12px;align-items:center}
.ev-desc-list-row{display:contents}
.ev-desc-where{color:var(--ev-muted)}
.ev-desc-action{align-self:flex-start;font:12px var(--ev-ui-font);color:var(--ev-text);
  background:var(--ev-sunken);border:1px solid var(--ev-border-strong);border-radius:7px;
  padding:4px 10px;cursor:pointer;display:inline-flex;gap:8px;align-items:center}
.ev-desc-action:hover{background:var(--ev-hover)}

@keyframes ev-drop{from{transform:translateY(-6px)}to{transform:none}}
@media (prefers-reduced-motion:reduce){.ev-palette,.ev-help{animation:none}}
`;
