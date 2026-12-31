# Workspace starters

A program can put its own row into the project list of the New workspace screen, directly below
**Scratch workspace**. Choosing the row shows the program's items; choosing an item opens a new
workspace in that item's folder, with the agent settings and the first message the program asked
for. It works in the phone, web and desktop apps.

## Register one

Write one JSON file per program into `$PASEO_HOME/workspace-starters/` (usually
`~/.paseo/workspace-starters/`) on the machine that runs the Paseo host:

```json
{
  "title": "Recipes",
  "description": "Cook something with the agent",
  "icon": "cooking-pot",
  "agent": { "provider": "claude", "model": "claude-sonnet-5-6", "modeId": "auto" },
  "items": [
    {
      "title": "Bread",
      "cwd": "~/recipes/bread",
      "usedAt": "2026-12-20T18:30:00Z",
      "prompt": "Let us bake the bread."
    },
    { "title": "Soup", "description": "For a cold day", "cwd": "~/recipes/soup" }
  ]
}
```

The file's name without `.json` is the starter's id. Paseo reads the folder when the New workspace
screen opens and again when its project list opens, so a change needs no restart. Write the file
under another name (not ending in `.json`) and rename it, so that Paseo never reads half of it.
To take the row away, delete the file.

| Field                   | Meaning                                                                   |
| ----------------------- | ------------------------------------------------------------------------- |
| `title`                 | The row's text. Required.                                                 |
| `description`           | Small text beside the title.                                              |
| `icon`                  | A [Lucide](https://lucide.dev/icons) name: `cooking-pot` or `CookingPot`. |
| `agent`                 | Settings for every item, see below.                                       |
| `items`                 | The list, in the order to show it.                                        |
| `command`               | A program that prints the list, instead of `items`.                       |
| `workspaceTitleCommand` | A program that knows what a chat is called now, see [Titles](#titles).    |

Each item:

| Field         | Meaning                                                                                                              |
| ------------- | -------------------------------------------------------------------------------------------------------------------- |
| `title`       | Required.                                                                                                            |
| `cwd`         | The folder to work in, absolute or starting with `~/`. Required. A folder Paseo does not know yet becomes a project. |
| `description` | Small text beside the title.                                                                                         |
| `usedAt`      | An ISO time, shown as "2h ago".                                                                                      |
| `prompt`      | The first message.                                                                                                   |
| `agent`       | This item's own settings. Each field wins over the starter's.                                                        |

`agent` can hold `provider`, `model`, `thinkingOptionId`, `modeId`, `chatDisplay` (how the chat
folds finished work: `full`, `collapseToolCalls` or `collapseTurns`) and `followReply` (whether the
chat [stops at a reply's first line](ypaseo-follow-reply.md): `end`, `start` or `start-below-mine`). `paseo provider ls` and
`paseo provider models` list the values for the provider and model. What neither the item nor the starter sets stays as the New workspace form has it.

## Items from a command

When the list changes by itself, give a command instead of `items`:

```json
{ "title": "Recipes", "command": ["~/recipes/bin/list-recipes", "--json"] }
```

- It is a list of arguments and runs without a shell, in your home directory, as the user the
  host runs as. The first one must be absolute or start with `~/`; the others are passed as they
  are, so `~` in them is not replaced.
- It prints `{"items": [...]}` on standard output, at most 1 MB, within 3 seconds. It runs each
  time a client asks for the list, so keep it quick and free of side effects.
- When it fails, the row stays, and opening it shows the last line the command wrote to standard
  error.

## What choosing an item does

- The workspace is a **Local** one: the agent works in `cwd` itself, not in a copy.
- If nothing is typed in the message box and the item has a `prompt`, the prompt is sent at once.
- If something is typed or attached, it stays as it is and nothing is sent. Only the folder and
  the agent settings change.
- Without a `prompt`, the folder and the settings are filled in and the user writes the message.
- The settings count for this chat only. They do not become the defaults of other workspaces.

## Titles

If an item's `prompt` is sent as it is, the new workspace and its chat are called what the item is
called. No model is asked for a title. A message the user wrote gets its title as in any other
workspace.

An item such as "New recipe" has no real name yet. Your program can give it one later:

```json
{ "title": "Recipes", "workspaceTitleCommand": ["~/recipes/bin/recipe-title"], "items": [] }
```

- After each turn of a chat that was started from an item of this file, the host runs it with one
  more argument: the chat's id, which is `PASEO_AGENT_ID` for the commands of that chat.
- Its first line with text becomes the title of the workspace and of the chat, without control
  characters and cut at 200 characters. When it prints nothing, both keep their titles.
- It runs like `command`: without a shell, in your home directory, for at most 3 seconds. When it
  fails, the titles stay and the reason goes once to the host's log.
- A name the user gives stays. The host changes only a title that it gave itself, also after a
  restart. The workspace and the chat count separately.
- Only the chat that opened the workspace counts, not others the user opens in it.

## Finding it with the keyboard

Typing in the project list finds an item without opening its row first. With
[modal keys](ypaseo-modal-keys.md) on, `SPC n s` (`workspace-starter` in `M-x`) lists the items of
every connected host.

## Opening your list by a link

`paseo://starter/<id>` opens the YPaseo desktop app at the New workspace screen of that computer's
own host, with the starter's list open. It starts the app if it is not running, so a program can
use it for an icon or for the last step of its setup:

```bash
open -a /Applications/YPaseo.app 'paseo://starter/recipes'
```

- Name the app, as above. The official Paseo app uses `paseo://` links too, and does not know this
  one.
- The link only shows the list. The user still chooses the item, since any web page can open a link.
- For an id that has no list, the screen opens and nothing else happens.

[A defaults file](ypaseo-defaults.md) can skip the app's own setup, so that the first start lands
there too.

## When a row is missing

A file Paseo cannot use is skipped, and the reason goes once to the host's log
(`$PASEO_HOME/daemon.log`, "Workspace starter has a problem"). The usual reasons are broken JSON,
a missing `title` or `cwd`, a relative path, or both `items` and `command`. Unknown fields are
ignored. The row belongs to the host whose folder holds the file, so another host must be selected
to see its starters. A host without this feature shows none.
