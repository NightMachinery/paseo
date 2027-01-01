// YPaseo fork: see YPASEO.md (comments on images). A copy, for a message, of an image the chat
// shows straight from its address.
import { persistAttachmentFromBytes, persistAttachmentFromDataUrl } from "@/attachments/service";
import type { AttachmentMetadata } from "@/attachments/types";
import { getFileNameFromPath } from "@/attachments/utils";

export async function storeShownImage(uri: string): Promise<AttachmentMetadata> {
  if (uri.startsWith("data:")) return await persistAttachmentFromDataUrl({ dataUrl: uri });
  const response = await fetch(uri);
  const mimeType = response.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
  if (!response.ok || !mimeType.startsWith("image/")) throw new Error("Not an image");
  return await persistAttachmentFromBytes({
    bytes: new Uint8Array(await response.arrayBuffer()),
    mimeType,
    fileName: getFileNameFromPath(new URL(uri).pathname),
  });
}
