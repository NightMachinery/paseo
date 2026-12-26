# YPaseo versions

YPaseo has a version of its own, beside the version of Paseo it is built on. It is one number for
the daemon, the CLI and the desktop, web and Android apps, and it goes up with every build that is
handed out: a greater number is newer. An app shows it in Settings, About, and
`paseo apps` lists the version of each app that has connected to a host.

## Y 5 (2026-12-26, Paseo 0.19.2)

- Typing @@ in a message also finds agents by their project and folder.
- The @@ list shows agent-desk's unfinished nodes, on phones too; a switch in Settings leaves them out.

## Y 4 (2026-12-26, Paseo 0.19.2)

- Codex agents run the Paseo tools that only read without an approval check.
- Only the daemon changed; the apps stay at Y 3.

## Y 3 (2026-12-26, Paseo 0.19.2)

- Programs can offer workspaces to start in the New workspace project list ([workspace starters](docs/ypaseo-workspace-starters.md)). `SPC n s` lists them.
- Each app tells its host its Y version; `paseo apps` and the agent tool `list_apps` show them. This is the first version that is told.
- So an app with any version also knows what came just before: the name of who says a card's sentence (`@ Name`), holding a word to ask about it, and the chat display setting of each chat.

## Y 1 (until 2026-12-26, Paseo 0.19.2)

- Everything before the versions were counted. These builds do not tell a host their version. The
  apps called themselves YPaseo 1.0.0.
