// Single namespace for temporary GitHub repos created by Paseo tests.
// Bulk cleanup relies on this prefix being unmistakable — never reuse `paseo-`
// (collides with real repos like `paseo`, `paseo-website`).
export const TEMP_GITHUB_REPO_PREFIX = "paseotmp-";

export function createTempGithubRepoName(category: string): string {
  const rand = Math.random().toString(16).slice(2, 8);
  return `${TEMP_GITHUB_REPO_PREFIX}${category}-${Date.now()}-${rand}`;
}

/**
 * How git signs in to GitHub in a test repository: it asks `gh`, so that the token is in no URL,
 * argument or config file, and never the login keychain, which would put a dialog on the screen
 * for every fetch of a test daemon. The real home folder is named because a test daemon has one
 * of its own, without a login.
 *
 * YPaseo fork: see YPASEO.md (test logins).
 */
export function githubLoginConfig(home: string): [key: string, value: string][] {
  const quotedHome = `'${home.replaceAll("'", "'\\''")}'`;
  return [
    // An empty helper drops the ones of the system's and the user's git config.
    ["credential.helper", ""],
    ["credential.helper", `!HOME=${quotedHome} gh auth git-credential`],
  ];
}

export function githubRepoUrl(fullName: string): string {
  return `https://github.com/${fullName}.git`;
}
