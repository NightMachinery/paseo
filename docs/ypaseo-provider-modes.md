# Which modes a host offers

`modes` in `$PASEO_HOME/config.json` lists the only modes a host offers for a provider:

```json
{ "agents": { "providers": { "codex": { "modes": ["config"] } } } }
```

- The apps show only these modes, and the host refuses to start an agent in another one or to switch
  to it, whoever asks: an app, the CLI, a [workspace starter](ypaseo-workspace-starters.md) or
  another agent.
- Without a chosen mode an agent gets the provider's usual default if it is listed, else the first
  of the list.
- A chat from before the setting stays usable. When it is loaded again in a mode that is not listed,
  it goes on in the default.
- A provider that `extends` this one follows the same list unless it has its own.
- Without the setting nothing changes. The host reads it when it starts.

`paseo provider ls` shows the modes a host offers.

It limits what clients of the host can ask for. It is no protection against somebody who can edit
`config.json` or start Codex by themselves.

## Codex: "As configured"

Paseo's Codex modes each name an approval policy and a sandbox, which replace those of Codex's own
settings. Codex also ignores a permission profile (`default_permissions` in `config.toml`) as soon
as a program names a sandbox. The mode `config`, **As configured**, names neither, so that Codex's
settings hold, including a profile.

- It is offered only when `modes` lists it.
- In a workspace starter it is `"modeId": "config"`.
- Codex keeps what an earlier turn of a chat named. So when a chat is switched to this mode, or
  loaded or rewound in it, the host puts it back under what the settings say at that time.
- `approval_policy`, `sandbox_mode` and `sandbox_workspace_write` in the provider's `options` have
  no effect in this mode: set them in `config.toml`.
- A profile that Codex cannot use, such as one that `config.toml` does not define, makes the chat
  fail with Codex's own message rather than run with other permissions.
