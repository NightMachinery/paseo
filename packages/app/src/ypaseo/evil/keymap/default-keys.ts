// YPaseo fork: see YPASEO.md. Evil's built-in keymap, in the shared EDN format (keymap-edn.md in
// the evilify skill). Every command has one home in a SPC group, a Vim prefix or the localleader;
// frequent ones add a short key reusing the letter; Shift reverses or widens; short keys never
// commit what cannot be undone. A tab is Doom's buffer (SPC b), a workspace is the scope shown
// (SPC d), a project is SPC p.

export const DEFAULT_KEYS = `
{:localleader ["," "SPC m"]

 :normal
 {"SPC" "leader"  "SPC b" "tab"  "SPC d" "workspace"  "SPC f" "files"  "SPC g" "git"
  "SPC h" "help"  "SPC i" "composer"  "SPC n" "new"  "SPC o" "open"  "SPC p" "project"
  "SPC q" "session"  "SPC s" "search"  "SPC t" "toggle"  "SPC w" "window"
  "SPC l" "listen"  "z" "fold"
  "g" "go"  "y" "yank"  "[" "previous"  "]" "next"  "C-w" "window"

  ; Help and pickers.
  "?" :cheatsheet  "SPC ?" :bindings  "SPC h b" :bindings  "SPC h c" :cheatsheet
  "SPC h k" :describe-key  "SPC h f" :describe-command
  "SPC h s" :stock-shortcuts
  "SPC h r" :keymap-reload  "SPC h x" :keymap-problems-hide  "SPC h m" :help-menu
  "SPC f e" "keys file"  "SPC f e d" :keymap-open
  ":" :m-x  "SPC :" :m-x
  "SPC SPC" :find  "SPC ," :tab-switch  "SPC RET" :workspace-switch
  "/" :search  "SPC s s" :search  "SPC s f" :files-search  "SPC s w" :workspace-switch
  "SPC s a" :archived-find
  "f" :hints  "F" :hints-menu  "SPC j" :hints
  "ESC" :escape  "C-g" :escape

  ; Modes.
  "i" :insert  "a" :insert

  ; Moving between your prompts in the focused chat, workspaces and tabs.
  "J" :prompt-next  "K" :prompt-prev
  "C-j" :workspace-next  "C-k" :workspace-prev  "] w" :workspace-next  "[ w" :workspace-prev
  "n" :attention-next  "N" :attention-prev
  "g t" :tab-next  "g T" :tab-prev  "] b" :tab-next  "[ b" :tab-prev
  ; Most recently used places (a workspace with its tab), like a browser's recent tabs.
  "s-n" :recent-older  "s-m" :recent-newer  "[ [" :recent-older  "] ]" :recent-newer
  "[ ]" :recent-newer  "s-k" :workspace-new
  "SPC 1" :workspace-1  "SPC 2" :workspace-2  "SPC 3" :workspace-3  "SPC 4" :workspace-4
  "SPC 5" :workspace-5  "SPC 6" :workspace-6  "SPC 7" :workspace-7  "SPC 8" :workspace-8
  "SPC 9" :workspace-9

  ; g: go.
  "g h" :home  "g s" :settings  "g l" :sessions  "g a" :schedules
  "g r" :tab-reload  "g R" :app-reload  "g i" :insert
  "g c" :changes-open  "g e" :explorer-files  "g p" :pull-request-open

  ; Short keys (each has its group home below).
  "c" :agent-new  "p" :workspace-pin  "u" :workspace-archive-undo

  ; SPC b: the focused tab.
  "SPC b b" :tab-switch  "SPC b n" :tab-next  "SPC b N" :tab-prev
  "SPC b d" :tab-close  "SPC b r" :tab-rename  "SPC b R" :tab-reload
  "SPC b m" :tab-menu  "SPC b H" :tab-close-left  "SPC b L" :tab-close-right
  "SPC b O" :tab-close-others  "SPC b u" :tab-reopen  "SPC b f" :tab-reveal-in-files

  ; SPC d: the workspace shown.
  "SPC d f" :workspace-switch  "SPC d r" :workspace-rename  "SPC d p" :workspace-pin
  "SPC d a" :workspace-archive  "SPC d u" :workspace-archive-undo
  "SPC d d" :mark-all-read  "SPC d s" :workspace-setup  "SPC d m" :workspace-menu
  "SPC d e" :workspace-open-in-editor  "SPC d x" :workspace-scripts
  "SPC d c" :workspace-compaction

  ; SPC p: projects.
  "SPC p p" :project-open  "SPC p w" :worktree-new

  ; SPC f, SPC g.
  "SPC f f" :files-search  "SPC f t" :explorer-files
  "SPC g g" :changes-open  "SPC g r" :pull-request-open  "SPC g m" :git-menu
  "SPC g c" :git-commit  "SPC g p" :git-push  "SPC g l" :git-pull

  ; SPC i: the composer.
  "SPC i i" :insert  "SPC i f" :attach  "SPC i v" :dictation-toggle  "SPC i V" :voice-toggle
  "SPC i m" :mode-cycle  "SPC i M" :model-picker  "SPC i e" :effort-cycle  "SPC i s" :send
  "SPC i a" :insert-agent-id  "SPC i d" :insert-agent-id-from-desk
  "SPC i r" :recent-dictations
  "M-'" :dictation-toggle

  ; SPC l: hearing the focused chat's lines and word cards. s says, S at natural speed, and . is
  ; Vim's repeat; ( and ) are its sentence motions, w and b its word motions, z a its fold toggle.
  "s" :speech-toggle  "S" :speech-natural  "." :speech-repeat
  ")" :speech-line-next  "(" :speech-line-prev  "w" :speech-word-next  "b" :speech-word-prev
  "z a" :speech-reveal  "z R" :speech-show-text  "m" :speech-ask
  "SPC l s" :speech-toggle  "SPC l n" :speech-natural  "SPC l r" :speech-repeat
  "SPC l j" :speech-line-next  "SPC l k" :speech-line-prev
  "SPC l w" :speech-word-next  "SPC l b" :speech-word-prev
  "SPC l v" :speech-reveal  "SPC l t" :speech-show-text  "SPC l f" :speech-hints  "SPC l a" :speech-ask
  "SPC l g" :speech-grammar  "SPC l i" :speech-write  "SPC l o" :speech-say

  ; SPC n: new.
  "SPC n a" :agent-new  "SPC n t" :terminal-new  "SPC n b" :browser-new
  "SPC n n" :tab-new  "SPC n w" :workspace-new  "SPC n W" :worktree-new
  "SPC n i" :session-import  "SPC n s" :workspace-starter

  ; SPC o: open a page or panel.
  "SPC o s" :settings  "SPC o h" :home  "SPC o l" :sessions  "SPC o a" :schedules
  "SPC o p" :explorer-files  "SPC o t" :terminal-new  "SPC o b" :browser-new
  "SPC o u" :usage  "SPC o H" :hosts-menu  "SPC o P" :sidebar-plugins

  ; SPC q, SPC t.
  "SPC q r" :app-reload
  "SPC t b" :sidebar-toggle  "SPC t e" :explorer-toggle  "SPC t B" :sidebars-toggle
  "SPC t f" :focus-mode-toggle  "SPC t t" :theme-cycle  "SPC t g" :sidebar-grouping
  "SPC t k" :modal-keys-toggle  "SPC t d" :sidebar-display

  ; SPC w and C-w: regions and split panes.
  "SPC w h" :pane-left  "SPC w j" :pane-down  "SPC w k" :pane-up  "SPC w l" :pane-right
  "SPC w w" :pane-next  "SPC w v" :pane-split-right  "SPC w s" :pane-split-down
  "SPC w c" :pane-close  "SPC w o" :focus-mode-toggle  "SPC w z" :pane-maximize
  "SPC w H" :tab-move-left  "SPC w J" :tab-move-down  "SPC w K" :tab-move-up
  "SPC w L" :tab-move-right  "SPC w m" :window-minimize
  "SPC w 1" :region-sidebar  "SPC w 2" :region-main  "SPC w 3" :region-explorer
  "C-w h" :pane-left  "C-w j" :pane-down  "C-w k" :pane-up  "C-w l" :pane-right
  "C-w w" :pane-next  "C-w v" :pane-split-right  "C-w s" :pane-split-down
  "C-w c" :pane-close  "C-w o" :focus-mode-toggle  "C-w z" :pane-maximize
  "C-w H" :tab-move-left  "C-w J" :tab-move-down  "C-w K" :tab-move-up
  "C-w L" :tab-move-right
  "C-w 1" :region-sidebar  "C-w 2" :region-main  "C-w 3" :region-explorer
  "M-1" :region-sidebar  "M-2" :region-main  "M-3" :region-explorer

  ; y: everything copyable.
  "y y" :yank-last-turn  "y i" :yank-id  "y r" :yank-resume  "y p" :yank-path
  "y b" :yank-branch  "y h" :yank-browser-host
  "y f" :yank-hint}

 ; Lists with evil's cursor (moving it never opens a row; RET, l and o do).
 :sidebar {"j" :cursor-down  "k" :cursor-up  "<down>" :cursor-down  "<up>" :cursor-up
           "g g" :cursor-first  "G" :cursor-last  "}" :section-next  "{" :section-prev
           "C-d" :cursor-half-down  "C-u" :cursor-half-up
           "RET" :cursor-open  "l" :cursor-open  "o" :cursor-open  "m" :cursor-menu}
 :tree    {"j" :cursor-down  "k" :cursor-up  "<down>" :cursor-down  "<up>" :cursor-up
           "g g" :cursor-first  "G" :cursor-last  "}" :section-next  "{" :section-prev
           "C-d" :cursor-half-down  "C-u" :cursor-half-up
           "RET" :cursor-open  "o" :cursor-open  "l" :cursor-expand  "h" :cursor-collapse
           "m" :cursor-menu}
 :changes {"j" :cursor-down  "k" :cursor-up  "<down>" :cursor-down  "<up>" :cursor-up
           "g g" :cursor-first  "G" :cursor-last  "}" :section-next  "{" :section-prev
           "C-d" :cursor-half-down  "C-u" :cursor-half-up
           "RET" :cursor-open  "l" :cursor-open  "o" :cursor-open  "m" :cursor-menu}

 ; A stock dialog, sheet, menu or picker that passed the key on.
 :dialog  {"j" :focus-next  "k" :focus-prev  "C-n" :focus-next  "C-p" :focus-prev
           "g g" :focus-first  "G" :focus-last  "RET" :focus-activate  "q" :dialog-close
           "f" :hints  "F" :hints-menu  "?" :dialog-cheatsheet  ":" :dialog-m-x
           "M-x" :dialog-m-x}

 :chat    {"j" :scroll-down  "k" :scroll-up  "<down>" :scroll-down  "<up>" :scroll-up
           "C-d" :half-down  "C-u" :half-up  "C-f" :page-down  "C-b" :page-up
           "g g" :scroll-top  "G" :scroll-bottom  "}" :prompt-next  "{" :prompt-prev
           "h" :pane-left  "l" :pane-right}
 :page    {"j" :scroll-down  "k" :scroll-up  "<down>" :scroll-down  "<up>" :scroll-up
           "C-d" :half-down  "C-u" :half-up  "C-f" :page-down  "C-b" :page-up
           "g g" :scroll-top  "G" :scroll-bottom}
 ; C-n and C-p move in an open picker (the composer's / and @ menus, a dialog's search) and are
 ; left to the text box otherwise. C-r inserts, as in Vim (there, a register).
 :insert  {"C-c" :agent-stop  "M-'" :dictation-toggle
           "M-DEL" :kill-word-backward
           "C-r" "insert"  "C-r a" :insert-agent-id  "C-r d" :insert-agent-id-from-desk
           ; C-l has SPC l's letters. Option is left alone: Option+s types a letter.
           "C-s" :speech-toggle  "C-;" :speech-repeat
           "C-l" "listen"  "C-l s" :speech-toggle  "C-l n" :speech-natural  "C-l r" :speech-repeat
           "C-l j" :speech-line-next  "C-l k" :speech-line-prev
           "C-l w" :speech-word-next  "C-l b" :speech-word-prev
           "C-l v" :speech-reveal  "C-l t" :speech-show-text  "C-l f" :speech-hints  "C-l a" :speech-ask
           "C-l g" :speech-grammar  "C-l i" :speech-write  "C-l o" :speech-say
           "C-n" :picker-next  "C-p" :picker-prev
           "s-n" :recent-older  "s-m" :recent-newer  "s-k" :workspace-new}
 :raw     {"C-\\\\ C-n" :escape
           "s-n" :recent-older  "s-m" :recent-newer  "s-k" :workspace-new}

 ; Every mode (a text box, a terminal, a dialog too) and with modal keys off, below every other
 ; map: a mode, region or context map shadows these (the dialog's own M-x does).
 :global  {"M-x" :m-x  "M-RET" :workspace-switch}

 ; Context maps, after the localleader. Same letter, same idea: m menu, r rename or reload,
 ; y / n yes and no, s stop, D the destructive variant behind its usual confirmation.
 :agent        {"d" :message-delivery  "v" :chat-display  "f" :follow-reply  "c" :compaction  "s" :agent-stop  "r" :tab-reload  "R" :tab-rename  "t" :transcript-open
                "b" :scroll-bottom  "m" :tab-menu}
 :terminal-tab {"R" :tab-rename  "/" :search  "D" :tab-close  "m" :tab-menu  "y" :yank-id}
 :browser-tab  {"r" :browser-reload  "H" :browser-back  "L" :browser-forward
                "l" :browser-address  "y" :browser-copy-url  "o" :browser-open-outside
                "m" :tab-menu  "D" :tab-close}
 :file-tab     {"y" :file-copy-path  "Y" :file-copy-relative-path  "f" :tab-reveal-in-files
                "o" :file-open-outside  "O" :file-reveal-outside
                "/" :search  "m" :tab-menu  "D" :tab-close}
 :settings     {"j" :settings-section-next  "k" :settings-section-prev
                "n" :settings-section-next  "N" :settings-section-prev
                "/" :settings-focus  "i" :settings-focus}
 :permission   {"y" :permission-allow  "n" :permission-deny  "a" :permission-always}
 :question     {"1" :question-option-1  "2" :question-option-2  "3" :question-option-3
                "4" :question-option-4  "5" :question-option-5  "6" :question-option-6
                "7" :question-option-7  "8" :question-option-8  "9" :question-option-9
                "o" :question-answer}
 :workspace-row {"m" :cursor-menu  "o" :cursor-open  "r" :row-rename  "y" :row-copy-path
                 "b" :row-copy-branch  "d" :row-mark-read  "p" :row-pin  "x" :row-select
                 "D" :row-archive}
 :tree-row     {"m" :cursor-menu  "o" :cursor-open  "r" :row-rename  "y" :row-copy-path
                "Y" :row-copy-relative-path  "v" :row-open-to-side  "a" :row-add-to-chat
                "e" :row-open-in-editor  "n" :row-new-file  "N" :row-new-folder
                "c" :row-duplicate  "D" :row-delete}
 :changes-row  {"m" :cursor-menu  "o" :row-open-file  "y" :row-copy-path
                "Y" :row-copy-relative-path  "v" :row-open-to-side  "a" :row-add-to-chat
                "c" :row-duplicate  "D" :row-revert}

 ; Reached by name (M-x) on purpose.
 :keyless [:undo-rewind :voice-mute-toggle
           ; Only used while editing a schedule on a supported host.
           :schedule-toggle-no-tools
           ; Bulk edits require the review sheet and are infrequent.
           :update-agent-models
           ; Paseo's own command center; SPC SPC (find) is evil's way in.
           :stock-command-center
           ; Rare: the microphone stays open by itself when that setting is on.
           :microphone-hold :microphone-release :microphone-hold-after-recording-toggle
           ; For a report on misplaced hints: copies what hints considered, as JSON.
           :hints-diagnose]}
`;
