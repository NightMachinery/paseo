import { isWeb } from "@/constants/platform";
import { useMemo, useEffect, useId } from "react";
import { useFetchQueries } from "@/data/query";
import { createAssistantImageFileAcquisition } from "@/assistant-image/file-acquisition";
import {
  persistAttachmentFromBytes,
  resolveAttachmentPreviewUrl,
  releaseAttachmentPreviewUrl,
} from "@/attachments/service";
import { createAssistantImageAcquisitionCache } from "@/assistant-image/acquisition-cache";
import { retainAttachmentForGarbageCollection } from "@/attachments/gc-retention";
import { resolveAssistantImageSource } from "@/utils/assistant-image-source";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import type { AttachmentMetadata } from "@/attachments/types";
import { resolveMarkdownPreviewImageSource } from "./image-source";
import { prepareMarkdownSource, type MarkdownDestinations } from "./source";
import { decodeMarkdownImage, getMarkdownImageStatus } from "./image-decoding";
// YPaseo fork: see YPASEO.md (pictures from the internet).
import { measurePicture } from "@/ypaseo/pictures/measure-picture";
import { useRemotePictures, useShownPictures } from "@/ypaseo/pictures/use-remote-pictures";

const urls = createAssistantImageAcquisitionCache<{ uri: string; attachment: AttachmentMetadata }>({
  capacity: 500,
  onRetain: ({ uri, attachment }) => {
    const release = retainAttachmentForGarbageCollection(attachment.id);
    return () => {
      release();
      void releaseAttachmentPreviewUrl({ attachment, url: uri });
    };
  },
});

export interface MarkdownImageContext {
  client?: Pick<DaemonClient, "readFile"> | null;
  workspaceRoot?: string;
  serverId?: string;
  filePath?: string;
}

export function useMarkdownSource(
  text: string,
  context: MarkdownImageContext,
  links: {
    commandNames?: ReadonlySet<string>;
    forgeReferencePattern?: string;
    destinations?: MarkdownDestinations;
  } = {},
  /** Identity of this occurrence's image acquisitions. Defaults to one per call site. */
  occurrence?: string,
) {
  const ownOccurrence = useId();
  const occurrenceKey = occurrence ?? ownOccurrence;
  const { commandNames, forgeReferencePattern, destinations = "host" } = links;
  const httpsOnly = destinations === "https";
  const workspaceRoot = httpsOnly ? undefined : context.workspaceRoot;
  const prepared = useMemo(
    () =>
      prepareMarkdownSource(text, workspaceRoot, {
        supportsSvg: isWeb,
        sayLabelInUrl: !isWeb, // YPaseo fork: see YPASEO.md.
        commandNames,
        forgeReferencePattern,
        destinations,
      }),
    [text, workspaceRoot, commandNames, forgeReferencePattern, destinations],
  );
  const sources = [...new Set(prepared.images.map((image) => image.source))];
  // Text an agent may have written. What an "https" surface shows was written by other people.
  const remote = useRemotePictures(!httpsOnly);
  const acquisitions = sources.map((source) => {
    if (httpsOnly) return null;
    const resolved = resolveMarkdownPreviewImageSource({
      source,
      markdownPath: context.filePath ?? "",
      workspaceRoot: context.workspaceRoot,
    });
    return createAssistantImageFileAcquisition({
      port: context.client
        ? {
            readFile: (cwd, path) => context.client!.readFile(cwd, path),
            persist: persistAttachmentFromBytes,
          }
        : null,
      resolution: resolved
        ? resolveAssistantImageSource({ source: resolved, workspaceRoot: context.workspaceRoot })
        : null,
      serverId: context.serverId,
      occurrenceKey,
      unavailableMessage: "Image unavailable",
    });
  });
  const results = useFetchQueries(
    acquisitions.map((acquisition, index) => ({
      queryKey: ["markdownImage", acquisition?.key ?? sources[index]],
      // A host that hasn't connected yet has no client. Its images stay pending until it does: the
      // key doesn't change when the client arrives, so a read that already failed would not run
      // again. Markdown with no host has no client to wait for and falls back to its alt text.
      enabled: acquisition !== null && (context.client != null || !context.serverId),
      immutableWhen: () => true,
      dataShape: "value",
      gcTime: 0,
      queryFn: async () => {
        if (!acquisition) throw new Error("No image acquisition");
        return urls.acquire(acquisition.key, async () => {
          const attachment = await acquisition.locate();
          const uri = await resolveAttachmentPreviewUrl(attachment);
          return { attachment, uri };
        });
      },
    })),
  );
  useEffect(() => {
    const releases = results.flatMap((result, index) => {
      const acquisition = acquisitions[index];
      if (!result.data || !acquisition) return [];
      const value = result.data;
      return [urls.acquireRetained(acquisition.key, async () => value).release];
    });
    return () => releases.forEach((release) => release());
  }, [results, acquisitions]);
  const resolved = new Map<string, string>();
  const storedImages = new Map<string, AttachmentMetadata>(); // YPaseo fork: see YPASEO.md (comments on images)
  results.forEach((result, index) => {
    if (!result.data) return;
    resolved.set(sources[index]!, result.data.uri);
    storedImages.set(result.data.uri, result.data.attachment);
  });
  const displayUrls = sources.map((source) => resolved.get(source) ?? remote.urlOf(source));
  const decoded = useFetchQueries(
    displayUrls.map((uri, index) => ({
      queryKey: [
        "markdownImageDecode",
        occurrenceKey,
        uri ?? sources[index],
        remote.tapsOn(sources[index]!),
      ],
      refetchOnReconnect: true,
      enabled: uri !== undefined,
      immutableWhen: () => true,
      dataShape: "value",
      gcTime: 0,
      queryFn: () => {
        if (!uri) throw new Error("No image URL to decode");
        return decodeMarkdownImage(uri, measurePicture);
      },
    })),
  );
  const statuses = sources.map((_source, index) =>
    getMarkdownImageStatus({
      canAcquire: acquisitions[index] !== null,
      url: displayUrls[index],
      acquisitionFailed: results[index].isError,
      decodeFailed: decoded[index].isError,
      decoded: decoded[index].data === true,
    }),
  );
  const unavailableImages = new Set(
    sources.filter((_source, index) => statuses[index] === "unavailable"),
  );
  const pendingImages = new Set(sources.filter((_source, index) => statuses[index] === "pending"));
  for (const source of sources) {
    const url = remote.tappedUrlOf(source);
    if (url !== undefined) resolved.set(source, url);
  }
  const heldImages = prepared.images.map(({ source, alt }, index) =>
    remote.hold(source, alt, index, unavailableImages.has(source)),
  );
  const shown = useShownPictures(
    heldImages.flatMap((held) => held ?? []),
    resolved.values(),
    remote.isHeldBack,
  );
  return {
    markdown: prepared.render(resolved, unavailableImages, pendingImages, heldImages),
    shown,
    linkRecognition: prepared.linkRecognition,
    linkSource: prepared.linkSource,
    storedImages,
    imageSources: Object.fromEntries([...resolved].map(([source, url]) => [url, source])),
  };
}
