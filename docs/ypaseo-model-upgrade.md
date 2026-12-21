# Update agents to latest models

Open **Providers** on the host or run **Update agents to latest models** from
the command center or M-x (`update-agent-models`). The sidebar offer selects
one family. Dismiss it to hide that release on this device for that host and
provider. The manual command starts with every family selected.

The host checks its own Claude and Codex catalogs, including derived providers.
Only versioned models move forward within a family. Floating aliases and bare
GPT versions stay put. A Claude `[1m]` model needs a replacement with at least
a million tokens of context. Unsupported thinking levels use the new default.
Unsupported Fast turns off.

**Saved profiles** and **Scheduled agents** both default to **All** within
the selected families. Choose **None** to leave them alone or **Confirm each**
to review them before applying. Unanswered items stay unchanged. Only active
and paused schedules that create agents qualify. Archived agents never change.

Closed agents keep their activity timestamps and sidebar position. Open agents
use the model picker path. On the next message the new model reads the whole
conversation once because the prompt cache belongs to the old model.

## CLI

Preview the same selection before applying it. Remove `--dry-run` to apply.

```sh
paseo agent upgrade-models --dry-run --provider claude --family opus --family sonnet
paseo agent upgrade-models --family opus --profiles confirm --schedules none
```

Omit the filters for every family on the host. Both options accept `none`,
`confirm` or `all` (default). Confirmation needs an interactive terminal and
defaults to No. For scripts, use `--json` with `none` or `all`. Check the
skipped list and retry after provider switches finish.
