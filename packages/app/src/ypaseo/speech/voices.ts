// YPaseo fork: see YPASEO.md.
function parts(tag: string): string[] {
  return tag.toLowerCase().replace(/_/g, "-").split("-");
}

export function matchesLanguage(voiceLanguage: string, language: string): boolean {
  return parts(voiceLanguage)[0] === parts(language)[0];
}

interface Voice {
  lang: string;
  localService: boolean;
  default: boolean;
}

/**
 * The best voice for a language. A voice on this device comes before a remote one, which sends the
 * text to its vendor; then the exact region, then the browser's default.
 */
export function pickVoice<T extends Voice>(voices: readonly T[], language: string): T | null {
  const wanted = parts(language).join("-");
  const score = (voice: T) =>
    (voice.localService ? 4 : 0) +
    (parts(voice.lang).join("-") === wanted ? 2 : 0) +
    (voice.default ? 1 : 0);
  let best: T | null = null;
  for (const voice of voices) {
    if (!matchesLanguage(voice.lang, language)) continue;
    if (!best || score(voice) > score(best)) best = voice;
  }
  return best;
}
