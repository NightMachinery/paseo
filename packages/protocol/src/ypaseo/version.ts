/**
 * YPaseo's own version: one number for the daemon, CLI, desktop and Android apps built from a
 * commit, beside the upstream version in package.json. A greater number is newer.
 * `npm run ypaseo:bump` raises it and notes the change in YPASEO-CHANGELOG.md. app.config.js
 * reads this line too, for the Android version code.
 */
export const Y_VERSION = 31;

export const yVersionLabel = (version: number) => `Y ${version}`;
