// YPaseo fork: see YPASEO.md (comments on images). A host that does not know them would drop them
// without a word, so the message stays in the message box instead.
import type { AttachmentMetadata } from "@/attachments/types";

interface HostFeatures {
  features?: { imageComments?: boolean } | null;
}

export function refuseLostComments({
  client,
  images,
}: {
  client: { getLastServerInfoMessage(): HostFeatures | null | undefined };
  images: readonly AttachmentMetadata[] | undefined;
}): void {
  if (!images?.some((image) => image.comments)) return;
  if (client.getLastServerInfoMessage()?.features?.imageComments === true) return;
  throw new Error("This host can't take comments on images yet. Update YPaseo on it.");
}
