// YPaseo fork: see YPASEO.md. The commented starter for the user's keymap file. The desktop app
// writes it to ~/.config/ypaseo/keys.edn when that file is missing (never over an existing one).
// As shipped it is an empty overlay; each example group is valid once its ";;" are removed
// (starter-keys.test.ts checks both).

export const STARTER_KEYS = `; YPaseo modal keys: your keymap. Entries here change the built-in keymap; anything you
; leave out keeps its built-in key. Nothing below is active until you remove its ";;".
; YPaseo reloads this file when you save it (or press SPC h r). If any entry is wrong,
; the whole file is ignored, the last good keys stay, and a banner names the line.
;
; The file is one map of named maps. Each named map binds a chord to:
;   :command-id   run that command (replaces the built-in key on that chord)
;   nil           remove the built-in binding on exactly that chord in that map
;   "label"       name a prefix in which-key, such as "SPC d"
; Chords use Doom notation: "SPC b d", "g s", "C-w h", "M-x", "S-g" or "G", "RET", "<up>".
;
; Named maps, most specific first:
;   :dialog                   while a dialog or menu is open
;   :sidebar :chat :tree :changes :page
;                             Normal-mode keys for the focused region
;   :normal                   Normal-mode keys everywhere
;   :insert                   while typing; the first key needs C-, M- or s-
;   :raw                      in a terminal or a vim-mode editor; same rule
;   :agent :permission :terminal-tab :workspace-row
;                             keys typed after the localleader (, or SPC m)
;   :global                   every mode, below all the others, and the only map still
;                             active with modal keys off; the first key needs C- or M-
;
; SPC h b lists every key in force, SPC h f finds command ids, SPC h k describes a key,
; ? opens the cheatsheet, and SPC f e d opens this file.
{
 ;; :localleader ["SPC m"]               ; only SPC m starts local keys; frees ","

 ;; :normal {"SPC w d" :pane-close       ; Doom's "delete window"
 ;;          "SPC b k" :tab-close        ; Doom's "kill buffer"
 ;;          "g s"     nil               ; drop "go to Settings" (SPC o s still works)
 ;;          "SPC d"   "workspaces"}     ; rename a which-key group

 ;; :chat {"C-e" :scroll-down            ; Vim's line scrolling in the transcript
 ;;        "C-y" :scroll-up}

 ;; :insert {"M-m" :mode-cycle}          ; cycle the agent's mode while typing

 ;; :global {"C-M-s" :settings}          ; Settings from anywhere, modal keys on or off

 ;; :agent {"x" :agent-stop}             ; , x stops the agent
}
`;
