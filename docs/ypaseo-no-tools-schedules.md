# Watch a page without giving the model tools

Use a fresh agent for each run. A fixed command fetches the page and the model reads the result as text. It can still be wrong. Keep secrets out of the page and check the answer before acting on it.

Save this as `release.json` on the machine running the CLI.

```json
{
  "type": "object",
  "properties": { "version": { "type": "string" } },
  "required": ["version"],
  "additionalProperties": false
}
```

For example, check the Node.js release page each morning and append the answer to a local log. Create the schedule from the folder that should hold the log.

```sh
paseo schedule create --name "Release watch" --cron "0 9 * * *" \
  --provider claude --no-tools --run-now \
  --before 'curl -fsSL https://nodejs.org/en/download/current' \
  --before-timeout 30 --answer-schema release.json \
  --after-json '["python3","-c","import sys; print(sys.stdin.read(), file=open(\"releases.log\", \"a\"))"]' \
  "Report the current Node.js release version. Use unknown if unclear."
```

Use `paseo schedule ls --json`, `paseo schedule inspect ID` and `paseo schedule logs ID` to check the settings and results.

## In the app

Open **Schedules**, create a schedule, and choose a project and a supported model. Turn on **No tools**. Runs use the project folder. The switch appears on hosts that support this feature.

Enter **Command before** and **Command after** as single lines with quoted arguments. Leave either time limit blank for 120 seconds. Paste the JSON Schema itself into **Answer format**. You need a format only if you use **Command after**.

Look for the **No tools** badge in the list. You can rename the schedule without changing its commands. To remove both commands and the format, switch **No tools** off, confirm, then save.

## Commands and answers

The daemon runs `--before CMD` and `--after CMD` as its own user in the schedule folder. Quotes and backslashes group arguments. There is no shell expansion or pipeline. Use `--before-json` or `--after-json` with a JSON array of strings for exact arguments. Keep credentials out of arguments, which are visible in schedule details. These programs have the daemon user's file and network access. Never execute commands from a model answer.

Each command gets 120 seconds and 512 KiB of combined output. Set `--before-timeout` or `--after-timeout` in seconds with the command. Invalid UTF-8, excess output, timeout or a nonzero exit fails the run. The log shows up to the last 2 KiB of error output. Commands require POSIX process groups.

Empty or whitespace-only `before` output skips the model. Otherwise the prompt marks the fetched text as untrusted. `--answer-schema FILE` requests JSON and validates it on the daemon. Only a matching answer reaches `after` on standard input. Its last 2 KiB of stdout appear alongside the answer.

## Editing and provider support

Use the same flags with `paseo schedule update ID`. Omitted fields survive an edit. To turn tools back on, clear dependencies together.

```sh
paseo schedule update ID --clear-before --clear-after --clear-answer-schema --tools
```

MCP can set `noTools` and `answerSchema`. Use the app or CLI to add or remove commands. Once commands are present, also use the app or CLI to change the prompt, folder, model, provider or answer schema, or to enable tools. MCP also blocks system prompt changes. An agent with shell access can use the CLI directly.

Use local isolation and a new-agent target. Update the daemon if the CLI reports missing support. Claude runs in an empty folder with attachments disabled. A missing initialization report, an unexpected tool or any MCP server fails the run. The only permitted tool is `StructuredOutput`.

An owner can opt a trusted text-only adapter into this feature in `config.json` with `extends: "acp"` and `options: { "noTools": true, "supportsMcpServers": false }`. Paseo denies file, terminal and permission requests and fails on tool activity. The adapter itself must enforce text-only access to its backend. The Codex CLI does not support this mode.
