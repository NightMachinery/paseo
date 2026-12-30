// YPaseo fork: see YPASEO.md. The chat's host may have a program that corrects the pronunciations a
// model wrote and fills in those it left out (packages/server/src/ypaseo/ipa-check.ts). Until it
// answers, or when it does not, the card shows what the model wrote.
import { useContext, useEffect, useMemo, useState } from "react";
import { useAssistantFileLinkEnvironment } from "@/assistant-file-links/provider";
import { MarkdownStreamingContext } from "@/components/markdown/streaming-context";
import { useFetchQuery } from "@/data/query";
import { useHostFeature } from "@/runtime/host-features";
import { useHostRuntimeClient, useHostRuntimeIsConnected } from "@/runtime/host-runtime";
import { withIpa, type Gloss } from "@getpaseo/protocol/ypaseo/gloss/gloss";

/** A card of a reply still being written is finished once it stays the same for this long. */
const SETTLED_MS = 400;
/** A program registered or removed meanwhile is noticed after this, by the next card. */
const KNOWN_FOR_MS = 60_000;

function useIsSettled(gloss: Gloss): boolean {
  const streaming = useContext(MarkdownStreamingContext);
  const [settled, setSettled] = useState<Gloss | null>(null);
  useEffect(() => {
    if (!streaming) return;
    const timer = setTimeout(() => setSettled(gloss), SETTLED_MS);
    return () => clearTimeout(timer);
  }, [gloss, streaming]);
  return !streaming || settled === gloss;
}

/** What each word is cut into, if any is. */
function partsOf({ words }: Gloss): string[][] | undefined {
  if (words.every(({ pieces }) => pieces.length < 2)) return undefined;
  return words.map(({ pieces }) => (pieces.length > 1 ? pieces : []));
}

/** The card as the host's program has it, and whether its pronunciation is still to come. */
export function useCheckedIpa(
  gloss: Gloss,
  language: string,
): { gloss: Gloss; isIpaComing: boolean } {
  const serverId = useAssistantFileLinkEnvironment().serverId ?? "";
  const client = useHostRuntimeClient(serverId);
  const connected = useHostRuntimeIsConnected(serverId);
  const supported = useHostFeature(serverId, "ipaCheck");
  const canAsk = supported && connected && client !== null && gloss.sentence !== "";
  // Asked with no words, the host only says whether it has a program for the language.
  const { data: known } = useFetchQuery({
    queryKey: ["ypaseo", "ipa-language", serverId, language],
    queryFn: async () => (await client!.checkIpa({ language, words: [], ipa: [] })).ipa !== null,
    enabled: canAsk,
    dataShape: "value",
    staleTimeMs: KNOWN_FOR_MS,
    refetchOnMount: true,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const settled = useIsSettled(gloss);
  // As written: the program then knows which pronunciations stand at their word.
  const cells = useMemo(() => gloss.words.map((word) => word.written ?? word), [gloss]);
  const words = useMemo(() => cells.map(({ word }) => word), [cells]);
  const ipa = useMemo(() => cells.map((cell) => cell.ipa), [cells]);
  const pieces = useMemo(() => partsOf(gloss), [gloss]);
  const { data, isError } = useFetchQuery({
    // By content, so that a card is asked about once, wherever and however often it is shown.
    queryKey: ["ypaseo", "checked-ipa", serverId, language, words, ipa, pieces],
    queryFn: () => client!.checkIpa({ language, words, ipa, pieces }),
    enabled: canAsk && known === true && settled,
    dataShape: "value",
    immutableWhen: (answer) => answer.ipa !== null,
    gcTime: Infinity,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const checked = useMemo(
    () => (data?.ipa ? withIpa(gloss, data.ipa, data.pieces) : gloss),
    [data, gloss],
  );
  return {
    gloss: checked,
    isIpaComing: canAsk && known === true && data === undefined && !isError,
  };
}
