# The Y version

YPaseo is built on a version of Paseo (such as 0.19.2) that changes only every few weeks, while
YPaseo itself changes much more often. So YPaseo has a version of its own: **Y**, one whole number
for the daemon, the CLI and the desktop, web and Android apps. It goes up with every build that is
handed out, and a greater number is newer. [The changelog](../YPASEO-CHANGELOG.md) says what each
one brought.

## Where it is shown

- In an app: the **Help** menu at the foot of the sidebar, for the app and for each host
  (`v0.19.2 · Y 24`), and **Settings**, **About**, under YPaseo's name. A host's settings page shows
  the host's, and **Devices** shows it for each connected app.
- `paseo --version` prints `0.19.2 (Y 3)`.
- In the macOS app's `Info.plist`, so a script can ask without starting the app:
  `plutil -extract YPaseoVersion raw /Applications/YPaseo.app/Contents/Info.plist`.
- The Android app's file name, and its version code (1000000 + Y), so Android refuses an older
  build as an update.

## Which version does each app have?

An app tells its version when it connects, and the host remembers it with the time it last saw the
app, for 90 days after that:

```console
$ paseo apps
NAME     PLATFORM  Y         PASEO   SEEN
Phone    android   Y 3       0.19.2  now
Laptop   macos     Y 3       0.19.2  2026-01-05 18:20
Firefox  web       not told  0.19.2  2026-01-02 09:11
```

`paseo apps --json` gives the same with exact times:

```json
[
  {
    "id": "5f0c1b2a9d3e",
    "kind": "app",
    "name": "Phone",
    "platform": "android",
    "yVersion": 3,
    "paseoVersion": "0.19.2",
    "lastSeen": "2026-01-05T17:20:11.000Z",
    "connected": true
  }
]
```

Agents have the tool `list_apps`, which returns `{ "yVersion": 3, "apps": [...] }`: the host's own
version and the same list.

- `yVersion` is null for an app that did not tell one: YPaseo before Y 3, or the official app. Such
  an app may lack `name` and `platform` as well.
- `kind` is `host` for another Paseo host that is linked to this one.
- An app is listed on each host it connects to, so ask the host the user works with.
- An app that was installed again counts as a new one. The old entry stays, not connected, until it
  is 90 days old, so look at `lastSeen` too.

For example, this succeeds when every phone and computer app seen in the last seven days has at
least Y 3:

```bash
paseo apps --json | jq -e '[.[]
  | select(.kind == "app" and .platform != "web")
  | select(.lastSeen[0:19] + "Z" | fromdate > now - 7*86400)]
  | length > 0 and all(.yVersion != null and .yVersion >= 3)'
```
