// YPaseo fork: see YPASEO.md. Discovery runs before the client can check the visible text.
// Count only what is visible on every device. Word boxes are buttons, ignored by chat find.
export function searchableGloss(info: string, content: string): string {
  const fence = info.trim().split(/\s+/)[0]!;
  if (!/^gloss-[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,4}$/i.test(fence)) return content;
  // `hidden`, and every kind of card that a later version adds.
  if (/-[a-z]{5,8}$/i.test(fence)) return "";
  const open = /-open$/i.test(fence);
  const lines: string[] = [];
  let row = 0;
  for (const line of content.split("\n")) {
    const text = line.trim();
    if (!text || /^[#%~&*^+!<>](?!\d)/.test(text)) continue;
    if (text.startsWith("@") || text.startsWith("=")) {
      if (open || text.startsWith("@")) lines.push(text.slice(1).trim());
    } else if (row++ < 2) lines.push(text.replace(/\s*\|\s*/g, " "));
  }
  return lines.join("\n");
}
