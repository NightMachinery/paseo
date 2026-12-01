# desktop

Electron desktop app for Paseo.

## Debugging crashes

On macOS, look in `~/Library/Logs/Paseo/`. The startup lines in `main.log`
print the resolved paths. Other platforms use Electron's app log directory
for the additional files.

- `main.log` and `main.old.log` record renderer and child-process exits,
  unresponsive web contents, and main-process exceptions and warnings. A
  `[memory]` line records main and child-process memory at startup and every
  five minutes. Main V8 heap usage above 75% of its limit also logs a warning.
- `chromium.log` records Chromium warnings and errors, including the native
  V8 out-of-memory message on Electron 44.2.0. The active file is checked
  every 30 seconds. When it exceeds 5 MiB, its last 5 MiB move to
  `chromium.log.old` and the active file is truncated.
- `reports/report.*.json` contains Node diagnostic reports with JavaScript
  stack and heap statistics for Node fatal errors and uncaught exceptions.
  On macOS and Linux, `SIGUSR2` requests a report from the main process. The
  first sampled high-heap reading in each episode also writes a report.
  Electron handles native V8 heap OOM before Node can write one, so check
  `chromium.log` and Crashpad after that kind of crash.
- `Crashpad/` under the profile stores local native minidumps. The startup
  message prints its exact path. macOS can also write `.ips` reports in
  `~/Library/Logs/DiagnosticReports/`.

At startup and once a day, Paseo removes desktop logs and Crashpad dumps older
than 30 days, then removes the oldest remaining files until their combined size
is below 200 MB. It preserves active logs and dumps in progress. The cleanup
summary in `main.log` records how many files it removed and how many bytes it
freed.

Review diagnostic artifacts before sharing them. They can contain local paths,
process arguments, or process memory. Node reports omit environment variables
and network interface details, and Crashpad uploads are disabled.
