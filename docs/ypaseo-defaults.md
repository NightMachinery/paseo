# The defaults file

Someone who installs the YPaseo desktop app for another person can prepare it with one file,
`~/.config/ypaseo/defaults.json` (or `$XDG_CONFIG_HOME/ypaseo/defaults.json`):

```json
{ "modalKeys": false, "setupDone": true }
```

| Field       | Meaning                                                                                                                             |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `modalKeys` | Whether [modal keys](ypaseo-modal-keys.md) are on until the user chooses in Settings. Without it they are on, as the app was built. |
| `setupDone` | `true` skips the setup that the first start shows.                                                                                  |

Both are optional. What the user chooses in the app wins over the file. The app reads the file when
it opens a window. A missing file changes nothing; a file that cannot be read as this format does
not either, and the app's log says why.

The file is for the desktop app only. The host's own settings are in `$PASEO_HOME/config.json`.
