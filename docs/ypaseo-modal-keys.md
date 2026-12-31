# Modal keys (YPaseo)

YPaseo, this fork, adds an optional modal key layer to the desktop and web app, in the style of
Vim and Doom Emacs. Its code name is **evil**, and its code lives in
`packages/app/src/ypaseo/evil/`. With it on, plain letters outside text boxes are commands: `j`
and `k` scroll, `SPC` opens a menu of every command by group, `,` opens the keys for what is
focused, and `M-x` runs any command by name. Every surface shows the key that does a thing, so
the keys can be learned while using them.

Paseo's own shortcuts (Cmd+1 to 9, Cmd+W and the rest) keep working in every mode, apart from
Cmd+N, Cmd+M and Cmd+K, which modal keys take (see "Recent places").

## Turning it on

Modal keys are off by default. Any of these turns them on or off, and the choice is kept:

- Settings, page "Chat and panes", switch "Modal keys".
- `SPC t k` (with modal keys on, this turns them off).
- The command center (Cmd+K while modal keys are off): type "modal keys" and pick "Toggle modal
  keys".

A build can make them on by default: set `EXPO_PUBLIC_YPASEO_MODAL_KEYS=on` when building the
app. The build default applies only until the switch is used once; from then on the switch wins.

Modal keys stay off on phone-sized layouts, whatever the switch says.

**With modal keys off**, the app behaves as stock Paseo apart from the global keys (see "Keys
that work in every mode"): `M-x` still opens evil's command palette, listing every command, and
`M-RET` still opens the workspace switcher. They work in text boxes too, so Option+X no longer
types ≈ there. Every other key is stock's. On phone-sized layouts not even these are read.

## The status line

With modal keys on, a 26 px row along the bottom of the window shows, from left to right:

- the **mode badge**: `NORMAL`, `INSERT`, or what is reading keys right now (`LEADER`, `LOCAL`,
  `HINTS`, `M-x`, `HELP`, `KEY?`, `PICK`), or the raw surface (`TERM`, `EDITOR`, `WEB`);
- **where keys act**: the region and the kind of tab, for example `main · agent`, and a pill
  naming the localleader context when one applies (`permission`, `workspace-row`);
- the **count and the keys typed so far**, as keycaps, with the group's name (`3` `g` +go);
- the last **message**, for example `SPC b q is undefined` or `Needs an open workspace`;
- on the right, the **list position** (`4/19`) when a list has the cursor, and a reminder of
  the three keys to start from (`SPC` leader, `,` local, `M-x` commands).

## Modes

- **Normal**: the focus is not in a text box. Plain keys are commands.
- **Insert**: the focus is in a text box (the composer, a search field, a form). Typing is never
  read; only chords with Control or Alt reach the keymap (`C-c`, `M-'`, and the global `M-x` and
  `M-RET`). While a
  picker is open (the composer's `/` and `@` menus, a dialog's search), `C-n` and `C-p` move in
  it. `M-DEL` (Option/Alt+Backspace) deletes backward as in Doom: the blanks before the caret,
  else the line break, else the word or punctuation run, never past the start of the line.
- **Raw**: a terminal, a code editor with its own vim mode on, or the browser tab's page. These
  keep every plain key, Escape included. `C-\ C-n` (Neovim's terminal escape) leaves them for
  Normal mode with the surface selected, and `i` goes back. `M-x` and `M-RET` work here too, so
  a terminal's shell or Emacs no longer gets them. A browser page hands the app only the keys
  the app asks for: with modal keys on, that is `C-\` and `M-x` (the global keys it can name),
  and once `C-\` is typed, `C-n` and `C-g` until the chord ends; with modal keys off, `M-x`
  only. Everything else stays with the page.
- **Dialog**: a stock dialog, sheet, menu or picker is open. `j`/`k` move through it, `RET`
  presses the focused item, `q` closes it, and `f` hints its items.

`i` or `a` goes into the text box of the focused pane. `ESC` leaves it.

**Keys that work in every mode** live in the `:global` keymap, like Doom's `(map! :g ...)`:
`M-x` (commands by name) and `M-RET` (switch workspace, like `SPC RET`). They work in Normal,
Insert, Raw and Dialog mode, and they are the only keys still read with modal keys off. Every
other map ranks above `:global`, so a mode, region or localleader map that binds the same chord
wins: in a dialog, `M-x` is the dialog's own palette. A browser page does not hand `M-RET` to the
app; `M-x` it does. The help views show these keys as "Global": a section in `SPC h b`, a card
in the `?` cheatsheet, a tag in which-key, and "in every mode" in `SPC h k`.

**Pasting in Normal mode** puts the text into the composer and keeps you in Normal: the one
Escape left selected, or else the focused pane's. It goes in at the caret the composer kept. This
is for dictation apps that paste their transcript with Cmd+V (Handy does), which would otherwise
be lost while no text box has focus. Your own Cmd+V does the same. With no composer on screen
(a terminal or file tab) the paste does nothing.

**Going somewhere never changes the mode.** Moving to another tab, pane, workspace or page
(by a key, a picker, the command center, or a click on a sidebar row or a tab) leaves you in
the mode you were in:

- From Normal you stay in Normal. Paseo focuses the new place's composer by itself, sometimes
  seconds later on a workspace that is still loading; evil leaves it again at once and keeps it
  selected, so `i` goes into it.
- From Insert you stay in Insert, in the new place's composer.

Insert starts only when you ask for it: a click into a text box, `Tab` onto one, `i`, `a`,
`/`, a command whose purpose is typing (`c` and the other new-agent, terminal and browser
commands), or a dialog that opens with a field. A key pressed in the moment Paseo focuses a
composer by itself counts as Normal mode, so it is not typed into the box.

## Escape, one step at a time

`ESC` (also `C-g`, and `C-[` outside raw surfaces) backs out one step per press:

1. an open menu, IME composition or stock dialog closes first (they see the key before evil);
2. then evil's own innermost surface: hints, a half-typed key sequence or count, `M-x`, a help
   view, which-key;
3. then the text box: you leave Insert mode, and the box stays **selected** (a dashed outline),
   so `i` returns to it with the caret where it was;
4. then the selection or the list cursor clears;
5. then a voice that is speaking stops, and after it the listening cursor goes (see "Listening");
6. then the page's own Escape (on Settings, it leaves Settings).

**Escape never stops a running agent.** Stop it with `C-c` in the composer (as in a terminal;
with text selected in the box, `C-c` copies instead) or with `, s` in Normal mode.

## The leader: `SPC`

`SPC` opens which-key, a panel above the status line listing what can follow. Groups (shown as
`+name`) open further panels. `DEL` takes back one key, `ESC` cancels. Each group with its most
useful keys:

- `SPC b`, the focused tab: `b` switch to a tab by name, `d` close, `r` rename, `R` reload,
  `n`/`N` next and previous, `m` the tab's menu, `O` close the others, `f` reveal its file in
  the tree.
- `SPC d`, the workspace shown: `f` switch, `r` rename, `p` pin, `a` archive, `u` undo the
  archive, `s` set up, `d` mark it read, `m` its menu, `e` open it in your editor, `x` its
  scripts.
- `SPC f`, files: `f` find a file, `t` the file tree, `e d` open your keymap file.
- `SPC g`, git: `g` the changes, `r` the pull request, `m` the git menu (every action that
  applies, such as merge or pull and push), `c` commit, `p` push, `l` pull.
- `SPC h`, help: `b` every key, `k` describe a key, `f` describe a command, `c` the cheatsheet,
  `s` Paseo's own shortcuts, `r` reload the keymap file, `m` the sidebar's help menu (changelog,
  diagnostics, version).
- `SPC i`, the composer: `i` into it, `s` send, `m` next agent mode, `M` pick a model, `e` next
  effort, `v` dictation, `f` attach a file, `a` insert an agent's ID, `d` insert one from the desk.
  While typing, `@@` offers both kinds in one list, also on a phone. All of them search the
  project and folder as well, below what matches by name.
- `SPC l`, listen: `s` play or stop, `n` at natural speed, `r` once more, `a` ask about the
  word (see "Listening").
- `SPC n`, new: `a` agent, `t` terminal, `b` browser tab, `w` workspace, `W` worktree,
  `s` a workspace a program offers ([workspace starters](ypaseo-workspace-starters.md)).
- `SPC o`, open: `s` Settings, `h` home, `l` sessions, `a` schedules, `p` the file explorer,
  `u` usage, `H` the hosts menu, `P` a plugin's item in the sidebar (Agent desk, for one).
- `SPC p`, projects: `p` open a project, `w` new worktree.
- `SPC s`, search: `s` find in the focused chat, terminal or file, `f` find a file, `w` switch
  workspace.
- `SPC t`, toggles: `b` sidebar, `e` explorer, `f` focus mode, `t` theme, `k` modal keys,
  `d` the sidebar's display preferences (grouping, titles, checks).
- `SPC w` (and `C-w`), panes: `h`/`j`/`k`/`l` move between panes, `v`/`s` split, `c` close,
  `H`/`J`/`K`/`L` move the tab, `1`/`2`/`3` sidebar, main area, explorer, `m` minimize the
  window (desktop app).
- `SPC 1` to `SPC 9`: the workspace in that place in the sidebar.
- `SPC SPC`: find anything. One list of every workspace, the open workspace's tabs, the agents
  of other workspaces, and every command `M-x` runs, each row tagged with its kind. With nothing
  typed, the workspaces you visited most recently come first, then what you picked here recently,
  then the other workspaces. The workspaces always stand in the order `SPC RET` shows them.
- `SPC RET` (and `SPC s w`): switch workspace. The workspaces you visited most recently come
  first (the order `Cmd+N` walks), then the ones you picked here, then the sidebar's order; the
  one you are in is listed but never first. Each row shows its project, branch and, when it has
  one, its status.
- `SPC ,` (and `SPC b b`): switch to a tab of the open workspace by name, the most recently
  visited first.
- `SPC :`, `:` and `M-x`: evil's command palette, commands only.
- These pickers work like `M-x`: words in any order (or initials) narrow the list, `C-n`/`C-p`
  move, `RET` goes, `M-p`/`M-n` walk what you typed before, `ESC` or `C-g` closes and puts
  focus back. Each keeps its own history. A pick keeps the mode you opened it from.
- Run `M-x undo-rewind` in the focused chat to [restore the previous conversation](ypaseo-rewind-undo.md)
  even after sending more messages.
- Paseo's own command center: `M-x` runs it as `stock-command-center`. With modal keys off it
  is on Cmd+K as always.

Short keys for frequent commands, each also in a group: `c` new agent, `p` pin the workspace,
`u` undo an archive, `J`/`K` the next and previous prompt you sent in the focused chat (from
any region, with a count; at the newest or oldest prompt it says so and stays), `C-j`/`C-k` (or
`] w`/`[ w`) next and previous workspace (from any region, with a count, wrapping at the ends,
and scrolling the sidebar to the row), `g t`/`g T` next and previous tab (a count on `g t` picks that tab of the pane as in Vim, `3gt`
the third, past the last the last; on `g T` it steps that many back), `n`/`N` the next workspace that needs attention, `/` find in the focused chat,
terminal or file.

`g` goes places: `g h` home, `g s` Settings, `g l` sessions, `g a` schedules, `g c` changes,
`g e` files, `g p` pull request, `g r` reload the tab. `y` copies: `y p` path, `y b` branch,
`y i` the tab's id, `y r` resume command, `y y` the agent's last reply, `y f` the text of
something picked by hint.

## Moving around

The window has three **regions**: the sidebar (`M-1`), the main area with its split panes
(`M-2`), and the explorer on the right (`M-3`). A thin accent line marks the focused one.

- In a chat, `j`/`k` scroll, `C-d`/`C-u` half a page, `C-f`/`C-b` a page, `g g`/`G` top and
  bottom, `{`/`}` (or `K`/`J` from anywhere) the previous and next prompt you sent, `h`/`l` the pane to the left or right.
  A count on `g g` goes to that prompt of yours instead, counted from the chat's start as Vim
  counts lines: `5gg` is your fifth prompt. A count on `G` counts from your newest prompt: `1G` is
  the latest, `3G` the third-latest. The count covers the whole chat, history not loaded yet
  included; past the far end it goes to the last (or, for `G`, the first) prompt and says how many
  there are.
  Plain `g g` is `1gg` in a chat: your first prompt, loading older history if needed, or the very
  top when the chat's start is already loaded; in a chat without your prompts, or off a chat, it
  scrolls to the top.
- In a list (the sidebar's workspaces, the file tree, the changed files), a **cursor** ring
  marks a row. `j`/`k` move it without opening anything; `g g`/`G` go to the ends, `{`/`}` to
  the next section, `C-d`/`C-u` half a page. `RET`, `o` or `l` opens the row, `m` opens its menu.
  In the file tree, `l` opens a folder and `h` closes it or goes to its parent.
  A click on a row puts the cursor there; a list never scrolls under a click.
- A count before a motion repeats it: `5j` (on `G` and `g g` it picks a prompt instead).
  Counts stop at 999.

### Listening

Replies can hold [text that can be heard](ypaseo-speech.md): lines with a speaker, and cards that
take a sentence apart. These keys work in the focused pane's chat, from any region:

| Normal    | `SPC l …` | In a text box     | What it does                                  |
| --------- | --------- | ----------------- | --------------------------------------------- |
| `s`       | `s`       | `C-s`, `C-l s`    | play the line slowly, or stop                 |
| `S`       | `n`       | `C-l n`           | the same at natural speed                     |
| `.`       | `r`       | `C-;`, `C-l r`    | hear the last thing again, at the same speed  |
| `)` / `(` | `j` / `k` | `C-l j` / `C-l k` | mark the next or previous line                |
| `w` / `b` | `w` / `b` | `C-l w` / `C-l b` | mark the next or previous word of the card    |
| `z a`     | `v`       | `C-l v`           | next part, or open and cover the translation  |
| `z R`     | `t`       | `C-l t`           | show the whole text of a listening card       |
| `m`       | `a`       | `C-l a`           | mark a word to ask about it                   |
|           | `g`       | `C-l g`           | ask for the grammar of the card's sentence    |
| `i`       | `i`       | `C-l i`           | write into the exercise (`i`: the marked one) |
|           | `o`       | `C-l o`           | say the exercise aloud, or stop recording     |
| `f`       | `f`       | `C-l f`           | press a word or anything else by its letters  |
| `F`       |           |                   | mark a word by its letters, or open a menu    |
| `ESC`     | `ESC`     |                   | stop the voice, then drop the mark            |

- The **marked** line or word has an outline, and `s` plays it. With nothing marked, `s` plays the
  lowest line on screen, which at the end of a chat is the newest. A new reply with lines of its
  own takes over from an old mark.
- Marking never plays. `)` and `(` scroll through the chat to find the next line, and take a count.
- From a text box the draft and the caret stay as they are.
- `f` puts letters on everything in the window, `SPC l f` only on what this chat's cards and links
  have, so its letters are shorter. Type the last one with Shift, and the letters stay for the next
  word.
- On a listening card, `w`, `b` and `f` reach covered boxes too. Press `s` to hear a word
  and uncover it, then its meaning. A word cut into parts opens one part per press, from the left,
  then what each part means, then the meaning of the whole word; `f` gives each of them letters.
  `z a` opens the first covered part of the card, and no meaning.
  `z R` leaves meanings and the translation covered.
- `m` asks about a word in your next message. It appears above the text box, and `m` again takes it
  back. At a word or a play link you marked, it acts at once. Otherwise letters appear on every word,
  play link and **Explain grammar** on screen: type one to mark it, or to take its mark back. With
  `Shift` the letters stay for the next one, until `ESC`. Covered words get none.
- `F` marks a word by its letters too, among everything else in the window: `f` presses, `F` holds.
  The letters of `m` are shorter, because only what can be marked gets some.
- In an exercise's text box, `RET` goes on to the next box and from the last one to the message box;
  `S-RET` goes back. `C-l v` opens the next step of its help without leaving the box. After `ESC`,
  `)` and `(` go to the other exercises, `w` and `b` through the words to pick from, and `i` back in.
- `SPC l o` records the marked exercise, or the first one on screen that is not said yet, and ends
  the recording when pressed again. `ESC` gives a running recording up.
- `SPC l g` asks for the grammar too: for the marked card, else for the newest one on screen.
- On Windows and Linux, `C-l` in a text box hides Paseo's Ctrl+L (go to the message box).

### Recent places

A **place** is a workspace together with the tab focused in it. Evil keeps the places you visit
in most-recently-used order, the way a browser can walk its recent tabs, and remembers the last
50 across restarts.

- `Cmd+N` or `[ [` goes to the previous place, `Cmd+M`, `] ]` or `[ ]` back towards the newer
  ones. Each takes a count (`3 [ [`).
- **Quick presses toggle.** `Cmd+N`, let go: you are at the previous place. Again: back where you
  were.
- **Held `Cmd` shows the list.** Keep `Cmd+N` down for a moment, or press `N` or `M` again before
  letting go of `Cmd`, and the recent places show as a list, newest first, scrolled to the marked
  one. From then on nothing opens until you choose:
  - `Cmd+N` moves the mark to the next older place, `Cmd+M` to the next newer one; the arrow keys
    and `Cmd+J` / `Cmd+K` move it too. Hold one to run through the list. The mark stops at the
    ends.
  - Letting go of `Cmd`, `Enter` or a click on a row goes there.
  - `Esc`, or a click beside the list, goes back to where you started.
- **Bracket keys** have no key to hold, so they show no list: pressed within 1.2 s of each other
  they keep walking the same order, and the status line says where you are, such as
  `2/8  my-project · chat`, or `Oldest place` and `Newest place` at the ends. The walk ends at the
  next other key, a click or a pause.
- The place you end on becomes the most recent. Closed tabs and archived workspaces drop out.
- It keeps the mode: from Normal you arrive in Normal, from a composer in Insert you arrive in
  the next composer. `Cmd+N`, `Cmd+M` and `Cmd+K` work in a text box and in a terminal or
  browser page too.
- `Cmd+K` opens a new workspace (Paseo's `Cmd+N`). `SPC SPC` finds what the command center
  found; the command center itself is `stock-command-center` in `M-x`.
  Paseo's own labels follow: while modal keys are on, its shortcuts dialog, tooltips and
  command center show `⌘K` for a new workspace and no key for the command center, and any other
  Paseo shortcut whose key evil takes shows evil's key for the same action, or none when evil
  has no key for it (your `keys.edn` included).
- In the desktop app, Window > Minimize has no `Cmd+M` while modal keys are on, so that `Cmd+M`
  reaches evil; `SPC w m` (or the menu item) minimizes.

## The localleader: `,`

`,` (or `SPC m`) opens the keys for what is focused, listed in which-key with the context's name
(`LOCAL · AGENT`). Where nothing has local keys, the status line says "No local keys here". The
letters mean the same thing everywhere: `m` menu, `r` rename or reload, `o` open, `y` copy, `s`
stop, and a capital `D` for the destructive action, behind its usual confirmation.

- An agent tab: `, s` stop the agent, `, r` reload, `, R` rename, `, t` the transcript, `, b` to
  the bottom, `, d` how messages reach it, `, v` how much of its work the chat shows, `, f`
  how far the chat moves along with a reply, `, m` the tab's menu.
- A permission request: `, y` allow once, `, a` always allow, `, n` deny.
- A question from the agent: `, 1` to `, 9` pick an option, `, o` write an answer.
- A terminal tab: `, R` rename, `, /` find, `, y` copy its id, `, m` the tab's menu, `, D` close.
- A browser tab: `, r` reload, `, H`/`, L` back and forward, `, l` the address bar, `, y` copy
  the address, `, o` open it in the system browser, `, m` the tab's menu, `, D` close.
- A file tab: `, y`/`, Y` copy the path or the relative path, `, f` reveal it in the file tree,
  `, o` open it in its default app, `, O` show it in the file manager, `, /` find,
  `, m` the tab's menu, `, D` close.
- Settings: `, j`/`, k` (or `, n`/`, N`) the next and previous section, `, /` (or `, i`) the
  page's search or first control.
- A workspace row with the cursor on it: `, r` rename, `, p` pin, `, d` mark read or unread,
  `, y` copy its path, `, b` copy its branch, `, x` select, `, D` archive.
- A file tree row: `, r` rename, `, y`/`, Y` copy the path or the relative path, `, v` open to
  the side, `, a` add to the chat, `, e` open in the editor, `, n`/`, N` new file or folder,
  `, c` duplicate, `, D` delete.
- A changed file: `, o` open the file, `, v` open to the side, `, a` add to the chat, `, y`/`, Y`
  copy the path, `, D` revert.

## Hints

Press `f` (or `SPC j`) and type a tag’s letters to click its target. Nearer targets get
shorter labels. The shape and mark tell you what the key will do.

- A blue point with a chevron opens a destination, such as a workspace, tab, link or file.
- A violet speech bubble with a return arrow selects the composer, queues or sends a message.
- A teal capsule with a dot controls dictation, voice or playback. On the words of a word card and
  their parts it is smaller, has no dot and sits in the box, beside the `···` of the meaning.
- An amber square with three bars opens a menu or picker, or chooses an ordinary menu item.
- A heavy rounded red border with a cross closes or dismisses something.
- A red tag with clipped corners and a cross stops, deletes, archives, discards or rewinds.
- A neutral rounded tag covers other actions, including Copy and unrecognized controls.

`F` does what holding does on a phone. A word of a [word card](#listening), a play link and
**Explain grammar** are marked for your next message, or their mark is taken back; their tags are
neutral, and with `Shift` on the last letter the letters stay for the next one. Everything else opens
its context menu, so those tags are amber.

`y f` copies text, so all its tags are neutral. Of a word card it copies the word alone, and nothing
that is still covered.

Type the letters only. As you type, matching tags stay put, the typed letters are underlined and the
remaining targets get outlines. `DEL` takes back a letter. `ESC` cancels.

Tags follow scrolling and resizing. In an open menu or dialog, only its own controls
get tags. You can press `f` while a menu is still fading in.

- Only on what you can see. A target gets a tag when a point inside its visible part (what is
  left of it inside the window and inside every scrolled or clipped box around it) is the
  target itself when clicked there. So nothing scrolled away, collapsed, transparent (the copy
  and rewind buttons that appear only when the pointer is over a message), or covered gets one.
- Not on the chat outline's ticks along the transcript's edge: there is one per prompt, and `J`
  and `K` (or `}` and `{` in a chat) step through the prompts. Not on resize handles, which you drag.
- Follow the short line to the dot on the target when a tag has to move. A row of buttons
  shares a strip of tags above or below when there is room. In tight spaces a tag can
  lose its mark but keeps its shape and letters. If there is no clear space, the key
  stays available even if its tag covers part of the content.
- Everywhere else in the window, from any region: the sidebar's workspace rows, project rows and
  buttons, the explorer's toolbar and its file tree and changed files rows. Targets in the
  focused region get the shorter tags. A workspace row's tag opens it and keeps the mode.

If tags land on nothing you can see, run "Copy hint diagnostics" from `M-x` (no key on purpose)
where it happens and paste the result into a bug report: it lists every clickable element the
hints looked at, what a click at its centre would hit, and why any target was skipped.
For each tag it includes the family, placement and line endpoints. The fallback counts
show how often tags used blank space inside a control, covered text or covered an icon.

## `M-x` and the help views

- `M-x` (also `:` and `SPC :`) lists every command, including those without a key. Words match
  in any order, as do initials (`sr` finds "Split right"). The commands you ran last come
  first. Each row shows its key on the right, or why it cannot run here ("Needs an open
  workspace"). `C-n`/`C-p` move, `RET` runs, `M-p`/`M-n` step through what you typed before. A
  count typed before `M-x` reaches the command.
- `?` opens the cheatsheet: cards with the keys worth learning first. `TAB` switches to every key.
- `SPC h b` (or `SPC ?`) lists every key in force here, most specific first, with a filter (`/`).
- `SPC h k` describes a key: type a key sequence and see what it runs here, and where else it is
  bound.
- `SPC h f` describes a command: its keys, where each works, and whether it can run here.
- `SPC h s` opens Paseo's own shortcuts dialog.

## Your keymap file

On the desktop app, `~/.config/ypaseo/keys.edn` changes the built-in keys (or
`$XDG_CONFIG_HOME/ypaseo/keys.edn` when that variable is set). The app creates the file with
commented examples the first time it reads it, and never overwrites it.
`SPC f e d` opens it in your editor. The app reloads it when you save it; `SPC h r` reloads it
by hand.

The file is one map of named maps, in the EDN format Doom-style tools share. Each entry binds a
chord to a command (`:command-id`), removes a built-in key (`nil`), or names a which-key group
(`"label"`). Find command ids with `SPC h f` or in `M-x`. For example:

```clojure
{:normal {"SPC w d" :pane-close     ; Doom's "delete window"
          "SPC b k" :tab-close      ; Doom's "kill buffer"
          "g s"     nil             ; drop "go to Settings" (SPC o s still works)
          "SPC d"   "workspaces"}   ; rename a which-key group
 :chat   {"C-e" :scroll-down        ; Vim's line scrolling in the transcript
          "C-y" :scroll-up}
 :insert {"M-m" :mode-cycle}        ; chords in a text box need C- or M-
 :global {"C-M-s" :settings}        ; every mode, and with modal keys off; same rule
 :agent  {"x" :agent-stop}          ; , x stops the agent
 :localleader ["SPC m"]}            ; only SPC m starts local keys, freeing ","
```

The named maps, most specific first: `:dialog`; the region maps `:sidebar`, `:chat`, `:tree`,
`:changes`, `:page`; `:normal`; `:insert` and `:raw`; the localleader maps `:agent`,
`:permission`, `:question`, `:terminal-tab`, `:browser-tab`, `:file-tab`, `:settings`,
`:workspace-row`, `:tree-row`, `:changes-row`; and last `:global`, active in every mode and with
modal keys off. Like `:insert`, a `:global` chord must start with Control or Alt.

If any entry is wrong, the app ignores the whole file and keeps the last good keys (the built-in
ones at first). A banner above the status line names the line and the problem; `SPC h x` hides
it until the file changes. The cheatsheet's footer shows the file's path. In the web app there
is no file, and the built-in keys apply.

## Not included yet

- Visual mode (selecting a range of rows with `v`). Paseo's sidebar has its own select mode;
  `, x` on a workspace row starts it.
- A cursor on the rows of a chat transcript. The transcript is virtualized; hints reach what is
  on screen.
- Plain keys inside a browser tab's page: the page keeps them. Only the exit chord leaves it.
  After `C-\` from a page, a plain key goes to the page, and the which-key panel stays until
  `C-n` or `C-g` ends the chord (or a click in the app).
- Phones and tablets: the native apps behave as stock Paseo.
- Hiding the status line on a touch screen with no hardware keyboard. On a tablet-sized web
  layout with modal keys on, the status line shows.
