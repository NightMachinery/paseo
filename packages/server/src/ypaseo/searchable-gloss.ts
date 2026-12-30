// YPaseo fork: see YPASEO.md. Discovery runs before the client can check the visible text.
// Count only what is visible on every device. Word boxes are buttons, ignored by chat find.
import { parseGloss, parseGlossFence } from "@getpaseo/protocol/ypaseo/gloss/gloss";

export function searchableGloss(info: string, content: string): string {
  const fence = parseGlossFence(info.trim().split(/\s+/)[0]);
  if (!fence) return content;
  const { language, mode } = fence;
  // `hidden`, the exercises, and every kind of card that a later version adds.
  if (mode !== "plain" && mode !== "quiz" && mode !== "open") return "";
  const { speaker, sentence, ipa, translation } = parseGloss(content, language, mode);
  const shown = [speaker, sentence, ipa, mode === "open" ? translation : ""];
  return shown.filter(Boolean).join("\n");
}
